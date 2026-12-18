/**
 * Money is stored as integer minor units (cents, kopecks) together with an
 * ISO 4217 code. Floating point is only used for exchange-rate conversion,
 * and the result is rounded back to minor units immediately.
 */

export type CurrencyCode = string

/**
 * The largest amount a form, an agent or a backup may write, in minor
 * units: far beyond any real payment, and small enough that sums of many
 * stay exact in a double (below 2^53).
 */
export const MAX_MINOR = 1e15
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER)

/** Currencies offered first in pickers. Any ISO 4217 code is accepted. */
export const COMMON_CURRENCIES: readonly CurrencyCode[] = [
  "USD",
  "EUR",
  "RUB",
  "GBP",
  "CNY",
  "KZT",
  "TRY",
  "UAH",
  "AED",
  "JPY",
  "INR",
  "CHF",
]

const CURRENCY_CODE = /^[A-Z]{3}$/

const digitsCache = new Map<CurrencyCode, number>()

/**
 * The ISO 4217 codes this runtime knows, read once. Without
 * `Intl.supportedValuesOf` (older engines), any well-formed code passes.
 */
let knownCurrencies: Set<string> | null | undefined
function supportedCurrencies(): Set<string> | null {
  if (knownCurrencies === undefined) {
    try {
      knownCurrencies =
        typeof Intl.supportedValuesOf === "function"
          ? new Set(Intl.supportedValuesOf("currency"))
          : null
    } catch {
      knownCurrencies = null
    }
  }
  return knownCurrencies
}

export function isCurrencyCode(value: string): boolean {
  if (!CURRENCY_CODE.test(value)) return false
  const known = supportedCurrencies()
  return known ? known.has(value) : true
}

/** Number of minor-unit digits for a currency (2 for USD, 0 for JPY). */
export function minorDigits(currency: CurrencyCode): number {
  let digits = digitsCache.get(currency)
  if (digits === undefined) {
    digits =
      new Intl.NumberFormat("en", {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    digitsCache.set(currency, digits)
  }
  return digits
}

/**
 * What may stand around an amount: a currency sign or code ("$", "US$",
 * "$US", "USD", "руб.", "zł"), and a sign at either end of it.
 */
const AFFIX = /^(?:\p{L}{1,4}\.?|\p{L}{0,3}\p{Sc}\p{L}{0,3}\.?)?$/u
const SIGN_AT_EDGE = /^[-+]|[-+]$/

/**
 * Groups of a whole number written with thousands separators: Western
 * (1–3 digits, then threes: "1,234,567") or Indian (1–2 digits, then pairs,
 * ending in three: "1,23,456").
 */
const isGrouped = (text: string) => {
  const groups = text.split(/[.,]/)
  const first = groups[0]
  const rest = groups.slice(1)
  if (!rest.length || first.length < 1) return false
  if (first.length <= 3 && rest.every((g) => g.length === 3)) return true
  return (
    rest.length >= 2 &&
    first.length <= 2 &&
    rest[rest.length - 1].length === 3 &&
    rest.slice(0, -1).every((g) => g.length === 2)
  )
}

/**
 * Parses a user-typed amount ("1 873,40", "1873.4", "8 888") into minor
 * units. Accepts both comma and dot as the decimal separator; spaces and
 * apostrophes are treated as grouping. A minus may lead or trail ("-$12.50",
 * "USD-12.50", "12.50-", as statements print it). Returns null for invalid
 * input: anything but a currency sign or code around the number, two
 * separators in a row, or an amount too large to hold exactly.
 */
export function parseAmount(
  input: string,
  currency: CurrencyCode
): number | null {
  // "1e3" must not silently become 13: only digits and separators inside.
  const compact = input
    .trim()
    .replace(/[\s\u00a0\u202f']/g, "")
    .replace(/\u2212/g, "-")
  // The number runs from its first digit (or a separator right before
  // it) to its last (or one right after); "руб." keeps its dot.
  const match = /^(\D*?)([.,]?\d(?:[\d.,]*\d)?[.,]?)(\D*)$/.exec(compact)
  if (!match) return null
  const [, before, body, after] = match
  const signs = `${before}${after}`.match(/[-+]/g) ?? []
  if (signs.length > 1) return null
  if (
    !AFFIX.test(before.replace(SIGN_AT_EDGE, "")) ||
    !AFFIX.test(after.replace(SIGN_AT_EDGE, ""))
  )
    return null
  const negative = signs[0] === "-"
  if (/[.,]{2}/.test(body)) return null
  const separators = body.replace(/\d/g, "")
  const lastSep = Math.max(body.lastIndexOf("."), body.lastIndexOf(","))
  let intPart = body
  let fracPart = ""
  if (lastSep !== -1) {
    const head = body.slice(0, lastSep)
    const tail = body.slice(lastSep + 1)
    const same = [...separators].every((c) => c === separators[0])
    if (same && separators.length > 1) {
      // "1.234.567": a decimal separator cannot repeat, so this is grouping.
      if (!isGrouped(body)) return null
      intPart = body.replace(/[.,]/g, "")
    } else if (
      // A single "9.999" or "1,234" can only group thousands for currencies
      // with fewer than three minor digits.
      same &&
      tail.length === 3 &&
      minorDigits(currency) < 3 &&
      /^[1-9]\d{0,2}$/.test(head)
    ) {
      intPart = head + tail
    } else {
      // The last separator marks the decimals; the others, all one kind
      // and a different one, group the whole part ("1,234.56", "1.234,56").
      const grouping = head.replace(/\d/g, "")
      if (grouping.includes(body[lastSep])) return null
      if (grouping && [...grouping].some((c) => c !== grouping[0])) return null
      if (grouping && !isGrouped(head)) return null
      intPart = head.replace(/[.,]/g, "")
      fracPart = tail
    }
  }
  if (!intPart && !fracPart) return null
  const digits = minorDigits(currency)
  const whole = intPart.replace(/^0+/, "")
  if (whole.length + digits > 17) return null
  const fracDigits = fracPart.slice(0, digits).padEnd(digits, "0")
  let big = BigInt((whole || "0") + fracDigits)
  // Round half away from zero on the first dropped digit.
  if (fracPart.length > digits && fracPart.charCodeAt(digits) >= 53) big += 1n
  if (big > MAX_SAFE_BIGINT) return null
  const value = Number(big)
  if (!Number.isSafeInteger(value)) return null
  return negative && value !== 0 ? -value : value
}

/** Minor units to a plain decimal string suitable for an input field. */
export function toDecimalString(minor: number, currency: CurrencyCode): string {
  const digits = minorDigits(currency)
  const scale = 10 ** digits
  const negative = minor < 0
  const abs = Math.abs(minor)
  const whole = Math.floor(abs / scale)
  const frac = abs % scale
  const fracText =
    digits === 0 || frac === 0
      ? ""
      : `.${String(frac).padStart(digits, "0").replace(/0+$/, "")}`
  return `${negative ? "-" : ""}${whole}${fracText}`
}

/**
 * Minor units as an exact decimal string with every minor digit of the
 * currency, no grouping and no sign of the currency: 500000 RUB is
 * "5000.00", 1049 JPY is "1049", 1500 KWD is "1.500". What agents read next
 * to `amountMinor`, so the scale is never theirs to guess.
 */
export function toExactDecimal(minor: number, currency: CurrencyCode): string {
  if (!Number.isSafeInteger(minor))
    throw new RangeError(`Not an amount in minor units: ${minor}`)
  const digits = minorDigits(currency)
  const negative = minor < 0
  const text = String(Math.abs(minor))
  if (digits === 0) return `${negative ? "-" : ""}${text}`
  const padded = text.padStart(digits + 1, "0")
  return `${negative ? "-" : ""}${padded.slice(0, -digits)}.${padded.slice(-digits)}`
}

/**
 * An amount as a search looks for it: every minor digit kept, as the
 * screen shows them ("18.40", "1840" for yen, "1.840" for dinars), and no
 * grouping. `amountQueryForms` turns a typed query into the same shape.
 */
export function amountSearchText(
  minor: number,
  currency: CurrencyCode
): string {
  const digits = minorDigits(currency)
  const scale = 10 ** digits
  const abs = Math.abs(minor)
  const whole = Math.floor(abs / scale)
  const frac =
    digits === 0 ? "" : `.${String(abs % scale).padStart(digits, "0")}`
  return `${minor < 0 ? "-" : ""}${whole}${frac}`
}

/**
 * What a search query that is a number, written the way some locale
 * shows money, reads as in `amountSearchText`'s shape: "18,40" is
 * "18.40", "€1 234,5" is "1234.5", and "1,234" is either "1234" or
 * "1.234". The query may be any part of an amount ("8,4", "18,"), since
 * search matches substrings. Empty for anything but a number with a
 * currency sign or sign around it.
 */
export function amountQueryForms(query: string): string[] {
  const compact = query
    .trim()
    .replace(/[\s\u00a0\u202f'\u2019]/g, "")
    .replace(/\u2212/g, "-")
  const match = /^[-+]?\p{Sc}*[-+]?([\d.,]*\d[\d.,]*)\p{Sc}*[-+]?$/u.exec(
    compact
  )
  if (!match) return []
  const body = match[1]
  if (/[.,]{2}/.test(body)) return []
  const separators = body.replace(/\d/g, "")
  const plain = body.replace(/[.,]/g, "")
  const forms = new Set<string>()
  if (!separators) forms.add(body)
  else if ([...separators].every((c) => c === separators[0])) {
    if (separators.length > 1) {
      // A decimal separator cannot repeat: these group thousands.
      forms.add(plain)
    } else {
      const at = body.search(/[.,]/)
      forms.add(`${body.slice(0, at)}.${body.slice(at + 1)}`)
      // "1,234" groups thousands in English and is 1.234 in German.
      if (body.length - at - 1 === 3) forms.add(plain)
    }
  } else {
    // The last separator is the decimal one; the others group.
    const at = Math.max(body.lastIndexOf("."), body.lastIndexOf(","))
    forms.add(`${body.slice(0, at).replace(/[.,]/g, "")}.${body.slice(at + 1)}`)
  }
  return [...forms]
}

export function minorToNumber(minor: number, currency: CurrencyCode): number {
  return minor / 10 ** minorDigits(currency)
}

/**
 * Exact decimal representation of a finite positive JS number:
 * `int * 10^exp` with `int >= 0n`.
 */
export function numberToDecimal(value: number): { int: bigint; exp: number } {
  const s = Math.abs(value).toString().toLowerCase()
  const [mantissa, expPart] = s.split("e")
  const exp = expPart ? Number(expPart) : 0
  const dot = mantissa.indexOf(".")
  if (dot === -1) return { int: BigInt(mantissa), exp }
  const fracLen = mantissa.length - dot - 1
  return {
    int: BigInt(mantissa.slice(0, dot) + mantissa.slice(dot + 1)),
    exp: exp - fracLen,
  }
}

/**
 * Exact half-away-from-zero division of non-negative BigInts `num / den`.
 */
export function roundDivHalfAway(num: bigint, den: bigint): bigint {
  return (num * 2n + den) / (2n * den)
}

/**
 * A major-unit number to minor units, half away from zero as conversions
 * round. Computed in exact decimal arithmetic from the number's shortest
 * decimal representation so 1.005 -> 101 and 10000000000.005 -> 1000000000001
 * without IEEE-754 multiplication drift or double-rounding.
 */
export function numberToMinor(value: number, currency: CurrencyCode): number {
  if (!Number.isFinite(value)) throw new RangeError("Amount is out of range")
  if (value === 0) return 0
  const { int, exp } = numberToDecimal(value)
  const shift = exp + minorDigits(currency)
  let rounded: bigint
  if (shift >= 0) {
    // Reject absurdly large exponents before allocating a huge BigInt.
    if (shift > 30) throw new RangeError("Amount is out of range")
    rounded = int * 10n ** BigInt(shift)
  } else {
    const down = -shift
    if (down > 400) rounded = 0n
    else rounded = roundDivHalfAway(int, 10n ** BigInt(down))
  }
  const minor = Number(rounded)
  if (!Number.isSafeInteger(minor))
    throw new RangeError("Amount is out of range")
  return value < 0 && minor !== 0 ? -minor : minor
}

const formatterCache = new Map<string, Intl.NumberFormat>()

export type FormatMoneyOptions = {
  locale?: string
  /** Drop the fractional part when it is zero (9 999 ₽ instead of 9 999,00 ₽). */
  trimZeroFraction?: boolean
  /** Compact notation for chart axes (12K). */
  compact?: boolean
  signDisplay?: Intl.NumberFormatOptions["signDisplay"]
}

export function formatMoney(
  minor: number,
  currency: CurrencyCode,
  options: FormatMoneyOptions = {}
): string {
  const scale = 10 ** minorDigits(currency)
  const major = minor / scale
  return moneyFormatter(major, currency, options).format(major)
}

/** The same text as formatMoney, in parts (sign, currency, digits). */
export function formatMoneyParts(
  minor: number,
  currency: CurrencyCode,
  options: FormatMoneyOptions = {}
): Intl.NumberFormatPart[] {
  const scale = 10 ** minorDigits(currency)
  const major = minor / scale
  return moneyFormatter(major, currency, options).formatToParts(major)
}

function moneyFormatter(
  major: number,
  currency: CurrencyCode,
  options: FormatMoneyOptions
): Intl.NumberFormat {
  const {
    locale,
    trimZeroFraction = true,
    compact = false,
    signDisplay,
  } = options
  const dropZero = trimZeroFraction && Number.isInteger(major)
  const key = `${locale ?? ""}|${currency}|${compact ? 1 : 0}|${dropZero ? 1 : 0}|${signDisplay ?? ""}`
  let formatter = formatterCache.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      notation: compact ? "compact" : "standard",
      maximumFractionDigits: compact ? 1 : undefined,
      minimumFractionDigits: compact || dropZero ? 0 : undefined,
      signDisplay,
    })
    formatterCache.set(key, formatter)
  }
  return formatter
}

/** Symbols by locale and currency: a picker asks for hundreds at once. */
const symbolCache = new Map<string, string>()

export function currencySymbol(
  currency: CurrencyCode,
  locale?: string
): string {
  const key = `${locale ?? ""}|${currency}`
  let symbol = symbolCache.get(key)
  if (symbol === undefined) {
    const part = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find((p) => p.type === "currency")
    symbol = part?.value ?? currency
    if (symbolCache.size >= 2_000) symbolCache.clear()
    symbolCache.set(key, symbol)
  }
  return symbol
}
