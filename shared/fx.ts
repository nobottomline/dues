import { diffDays, type IsoDate } from "./dates"
import {
  minorDigits,
  numberToDecimal,
  roundDivHalfAway,
  type CurrencyCode,
} from "./money"

/** Rates older than this relative to the requested day are not trusted. */
const MAX_LOOKBACK_DAYS = 14

const PIVOTS = { cbr: "RUB", ecb: "EUR" } as const
export type RateSource = keyof typeof PIVOTS

export type RateRow = {
  source: RateSource
  day: IsoDate
  currency: CurrencyCode
  perUnit: number
}

export type Conversion = {
  amountMinor: number
  /** Multiplier applied to the major-unit amount. */
  rate: number
  source: RateSource | "identity"
  /** Day of the rate actually used (may precede the requested day). */
  rateDay: IsoDate | null
}

type Decimal = { int: bigint; exp: number }

const ONE_DECIMAL: Decimal = { int: 1n, exp: 0 }
const FACTOR_CACHE_MAX = 50_000

type CachedFactor = {
  numScale: bigint
  denScale: bigint
  rate: number
  source: RateSource
  rateDay: IsoDate | null
}

/**
 * In-memory view of the `fx_rates` table with "latest rate on or before day"
 * lookups. The table is small (a few rows per currency per business day), so
 * holding it in memory keeps every aggregation synchronous and fast.
 */
export class RateTable {
  private series = new Map<
    string,
    { days: IsoDate[]; values: number[]; decimals: Decimal[] }
  >()
  private factorCache = new Map<string, CachedFactor | null>()

  constructor(rows: Iterable<RateRow> = []) {
    this.addAll(rows)
  }

  addAll(rows: Iterable<RateRow>) {
    this.factorCache.clear()
    const touched = new Set<string>()
    const prevLengths = new Map<string, number>()
    for (const row of rows) {
      // A rate of zero, below it or not a number converts nothing truthfully.
      if (!Number.isFinite(row.perUnit) || row.perUnit <= 0) continue
      const key = `${row.source}:${row.currency}`
      let s = this.series.get(key)
      if (!s) {
        s = { days: [], values: [], decimals: [] }
        this.series.set(key, s)
      }
      if (!prevLengths.has(key)) prevLengths.set(key, s.decimals.length)
      s.days.push(row.day)
      s.values.push(row.perUnit)
      touched.add(key)
    }
    for (const key of touched) {
      const s = this.series.get(key)!
      const prevLen = prevLengths.get(key) ?? 0
      const order = s.days
        .map((_, i) => i)
        .sort((a, b) =>
          s.days[a] < s.days[b] ? -1 : s.days[a] > s.days[b] ? 1 : b - a
        )
      const days: IsoDate[] = []
      const values: number[] = []
      const decimals: Decimal[] = []
      for (const i of order) {
        if (days.length && days[days.length - 1] === s.days[i]) continue
        days.push(s.days[i])
        values.push(s.values[i])
        decimals.push(
          i < prevLen ? s.decimals[i] : numberToDecimal(s.values[i])
        )
      }
      this.series.set(key, { days, values, decimals })
    }
  }

  /**
   * Currencies whose rates reach to within the trusted lookback of `day`,
   * with each source's pivot once it has a series: what amounts of that
   * day can be converted into.
   */
  currentCurrencies(day: IsoDate): Set<CurrencyCode> {
    const out = new Set<CurrencyCode>()
    for (const [key, s] of this.series) {
      const [source, currency] = key.split(":") as [RateSource, CurrencyCode]
      // Only a rate on or before the day, within the lookback, converts it:
      // a series that starts after the day does not.
      if (s.days.length === 0 || !this.perUnit(source, currency, day)) continue
      out.add(currency)
      out.add(PIVOTS[source])
    }
    return out
  }

  has(source: RateSource, currency: CurrencyCode): boolean {
    return (
      currency === PIVOTS[source] || this.series.has(`${source}:${currency}`)
    )
  }

  lastDay(source: RateSource, currency: CurrencyCode): IsoDate | null {
    const s = this.series.get(`${source}:${currency}`)
    return s ? s.days[s.days.length - 1] : null
  }

  firstDay(source: RateSource, currency: CurrencyCode): IsoDate | null {
    const s = this.series.get(`${source}:${currency}`)
    return s ? s.days[0] : null
  }

  private lookupPoint(
    source: RateSource,
    currency: CurrencyCode,
    day: IsoDate,
    allowStale = false
  ): { value: number; decimal: Decimal; day: IsoDate | null } | null {
    if (currency === PIVOTS[source])
      return { value: 1, decimal: ONE_DECIMAL, day: null }
    const s = this.series.get(`${source}:${currency}`)
    if (!s) return null
    // Binary search for the last day <= requested day.
    let lo = 0
    let hi = s.days.length - 1
    let found = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (s.days[mid] <= day) {
        found = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    if (found === -1) {
      // The day precedes every stored rate. Using a later rate would be a
      // guess, so only forward-looking callers (allowStale) get one.
      return allowStale
        ? { value: s.values[0], decimal: s.decimals[0], day: s.days[0] }
        : null
    }
    const stale = diffDays(s.days[found], day) > MAX_LOOKBACK_DAYS
    if (stale && !allowStale) return null
    const value = s.values[found]
    if (!Number.isFinite(value) || value <= 0) return null
    return { value, decimal: s.decimals[found], day: s.days[found] }
  }

  /** Value of one unit of `currency` in the source's pivot, on `day`. */
  perUnit(
    source: RateSource,
    currency: CurrencyCode,
    day: IsoDate,
    allowStale = false
  ): { value: number; day: IsoDate | null } | null {
    const point = this.lookupPoint(source, currency, day, allowStale)
    return point ? { value: point.value, day: point.day } : null
  }

  private buildFactor(
    source: RateSource,
    from: CurrencyCode,
    to: CurrencyCode,
    day: IsoDate,
    allowStale: boolean
  ): CachedFactor | null {
    const a = this.lookupPoint(source, from, day, allowStale)
    const b = this.lookupPoint(source, to, day, allowStale)
    if (!a || !b) return null
    const rate = a.value / b.value
    if (!Number.isFinite(rate) || a.value <= 0 || b.value <= 0) return null
    const shift = minorDigits(to) - minorDigits(from)
    const da = a.decimal
    const db = b.decimal
    const netExp = da.exp - db.exp + shift
    if (Math.abs(netExp) > 400) return null
    const numScale = netExp >= 0 ? da.int * 10n ** BigInt(netExp) : da.int
    const denScale = netExp >= 0 ? db.int : db.int * 10n ** BigInt(-netExp)
    const rateDay =
      a.day && b.day ? (a.day > b.day ? a.day : b.day) : (a.day ?? b.day)
    return { numScale, denScale, rate, source, rateDay }
  }

  private resolveFactor(
    from: CurrencyCode,
    to: CurrencyCode,
    day: IsoDate,
    allowStale: boolean
  ): CachedFactor | null {
    const first: RateSource = from === "RUB" || to === "RUB" ? "cbr" : "ecb"
    const second: RateSource = first === "cbr" ? "ecb" : "cbr"
    return (
      this.buildFactor(first, from, to, day, allowStale) ??
      this.buildFactor(second, from, to, day, allowStale)
    )
  }

  /**
   * Converts minor units between currencies using the reference rate of
   * `day`. Pairs involving RUB (or currencies the ECB does not publish) go
   * through CBR; everything else through the ECB. Returns null when no
   * trustworthy rate exists, so callers can flag incomplete totals instead
   * of silently showing a wrong number.
   */
  convert(
    amountMinor: number,
    from: CurrencyCode,
    to: CurrencyCode,
    day: IsoDate,
    allowStale = false
  ): Conversion | null {
    if (from === to) {
      return { amountMinor, rate: 1, source: "identity", rateDay: null }
    }
    const absMinor = Math.abs(amountMinor)
    if (!Number.isSafeInteger(absMinor)) return null
    const key = `${from}:${to}:${day}:${allowStale ? 1 : 0}`
    let factor = this.factorCache.get(key)
    if (factor === undefined) {
      factor = this.resolveFactor(from, to, day, allowStale)
      if (this.factorCache.size >= FACTOR_CACHE_MAX) this.factorCache.clear()
      this.factorCache.set(key, factor)
    }
    if (!factor) return null
    // Exact decimal rational conversion: |amountMinor| * (a / b) * 10^shift,
    // rounded half away from zero without float multiplication drift or
    // double-rounding at any safe-integer magnitude.
    const rounded = Number(
      roundDivHalfAway(BigInt(absMinor) * factor.numScale, factor.denScale)
    )
    if (!Number.isSafeInteger(rounded)) {
      const first: RateSource = from === "RUB" || to === "RUB" ? "cbr" : "ecb"
      if (factor.source !== first) return null
      const fallback: RateSource = first === "cbr" ? "ecb" : "cbr"
      const alt = this.buildFactor(fallback, from, to, day, allowStale)
      if (!alt) return null
      const altRounded = Number(
        roundDivHalfAway(BigInt(absMinor) * alt.numScale, alt.denScale)
      )
      if (!Number.isSafeInteger(altRounded)) return null
      return {
        amountMinor:
          amountMinor < 0 && altRounded !== 0 ? -altRounded : altRounded,
        rate: alt.rate,
        source: alt.source,
        rateDay: alt.rateDay,
      }
    }
    return {
      amountMinor: amountMinor < 0 && rounded !== 0 ? -rounded : rounded,
      rate: factor.rate,
      source: factor.source,
      rateDay: factor.rateDay,
    }
  }
}
