import type { IsoDate } from "./dates"
import type { CurrencyCode } from "./money"

/** What a card spent in one currency. Positive is money out. */
export type CardMoney = {
  currency: CurrencyCode
  monthMinor: number
  allMinor: number
  count: number
}

export type CardTotal = {
  methodId: string
  /** The card's own currency, when it has one. */
  currency: CurrencyCode | null
  /**
   * Spending per currency it was recorded in, the card's own first. A card
   * with a currency normally has that one only; the rest are records that
   * name a price where the card's charge belongs.
   */
  spent: CardMoney[]
  /** All of it in the reporting currency, each at its day's rate. */
  reporting: { monthMinor: number; allMinor: number; incomplete: boolean }
  /** Payments on the card recorded in another currency than the card's. */
  offCurrency: number
  lastOn: IsoDate | null
}

export type CardPayment = {
  id: string
  methodId: string | null
  kind: string
  /** Paid and not a duplicate: money that left. */
  counts: boolean
  /** Recorded in another currency than its card's (see `LedgerRow`). */
  offCard?: boolean
  currency: CurrencyCode
  amountMinor: number
  paidOn: IsoDate
  /** Amount in the reporting currency at the payment-day rate (see `LedgerRow`). */
  reportingMinor?: number | null
}

/**
 * Posted statement or hand-added lines paid with a card, summed per day
 * and currency. `minor` is signed as the lines are: spending negative,
 * refunds positive.
 */
export type CardLines = {
  methodId: string
  currency: CurrencyCode
  day: IsoDate
  minor: number
  count: number
}

type Convert = (
  amountMinor: number,
  currency: CurrencyCode,
  day: IsoDate
) => number | null

function signedReporting(p: CardPayment): number | null | undefined {
  if (p.reportingMinor === undefined) return undefined
  if (p.reportingMinor === null) return null
  if (p.kind !== "refund") return p.reportingMinor
  return p.reportingMinor === 0 ? 0 : -p.reportingMinor
}

/**
 * What each card spent, in the currency it was charged in. The bank's line
 * is the truth: a payment linked to a posted line paid with a card counts
 * through that line, on that line's card, so nothing is counted twice; a
 * payment no such line explains counts on its own card.
 */
export function cardTotals(input: {
  methods: { id: string; currency: CurrencyCode | null }[]
  payments: CardPayment[]
  lines: CardLines[]
  /** Payments a posted line paid with a card already counts. */
  explained: Set<string>
  /** `YYYY-MM` of today in the workspace. */
  month: string
  convert: Convert
}): CardTotal[] {
  const totals = new Map<
    string,
    { total: CardTotal; byCurrency: Map<CurrencyCode, CardMoney> }
  >()
  for (const m of input.methods)
    totals.set(m.id, {
      total: {
        methodId: m.id,
        currency: m.currency,
        spent: [],
        reporting: { monthMinor: 0, allMinor: 0, incomplete: false },
        offCurrency: 0,
        lastOn: null,
      },
      byCurrency: new Map(),
    })
  const add = (
    entry: { total: CardTotal; byCurrency: Map<CurrencyCode, CardMoney> },
    currency: CurrencyCode,
    day: IsoDate,
    minor: number,
    count: number,
    precomputedReported?: number | null
  ) => {
    const t = entry.total
    let bucket = entry.byCurrency.get(currency)
    if (!bucket) {
      bucket = { currency, monthMinor: 0, allMinor: 0, count: 0 }
      entry.byCurrency.set(currency, bucket)
      t.spent.push(bucket)
    }
    const thisMonth = day.startsWith(input.month)
    bucket.allMinor += minor
    bucket.count += count
    if (thisMonth) bucket.monthMinor += minor
    const reported =
      precomputedReported !== undefined
        ? precomputedReported
        : input.convert(minor, currency, day)
    if (reported === null) t.reporting.incomplete = true
    else {
      t.reporting.allMinor += reported
      if (thisMonth) t.reporting.monthMinor += reported
    }
    if (!t.lastOn || day > t.lastOn) t.lastOn = day
  }
  for (const p of input.payments) {
    const entry = p.methodId ? totals.get(p.methodId) : undefined
    if (!entry) continue
    // The same records "Needs review" lists, counted or not yet.
    if (p.offCard) entry.total.offCurrency += 1
    if (!p.counts || input.explained.has(p.id)) continue
    add(
      entry,
      p.currency,
      p.paidOn,
      p.kind === "refund" ? -p.amountMinor : p.amountMinor,
      1,
      signedReporting(p)
    )
  }
  for (const l of input.lines) {
    const entry = totals.get(l.methodId)
    if (entry) add(entry, l.currency, l.day, -l.minor, l.count)
  }
  const out: CardTotal[] = []
  for (const { total: t } of totals.values()) {
    t.spent.sort(
      (a, b) =>
        Number(b.currency === t.currency) - Number(a.currency === t.currency) ||
        b.allMinor - a.allMinor ||
        a.currency.localeCompare(b.currency)
    )
    out.push(t)
  }
  return out
}

/**
 * Payments recorded without a card, in the reporting currency: those a
 * posted line paid with a card already counts are on that card instead.
 */
export function unassignedTotal(input: {
  payments: CardPayment[]
  explained: Set<string>
  month: string
  /** To the reporting currency at the day's rate; null without a rate. */
  convert: Convert
}): {
  monthMinor: number
  allMinor: number
  count: number
  incomplete: boolean
} {
  const total = { monthMinor: 0, allMinor: 0, count: 0, incomplete: false }
  for (const p of input.payments) {
    if (p.methodId || !p.counts || input.explained.has(p.id)) continue
    const precomputed = signedReporting(p)
    const reported =
      precomputed !== undefined
        ? precomputed
        : input.convert(
            p.kind === "refund" ? -p.amountMinor : p.amountMinor,
            p.currency,
            p.paidOn
          )
    total.count += 1
    if (reported === null) {
      total.incomplete = true
      continue
    }
    total.allMinor += reported
    if (p.paidOn.startsWith(input.month)) total.monthMinor += reported
  }
  return total
}
