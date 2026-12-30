/**
 * Calendar-date helpers. All dates in Dues are plain ISO calendar dates
 * (`YYYY-MM-DD`) without a time zone: a payment happens on a day, not at an
 * instant, and the same record must read identically on every device.
 */

export type IsoDate = string

const MONTH_DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** Proleptic Gregorian leap year. */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

/** Days in a calendar month (`month` is 1–12). */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return MONTH_DAYS[month]
}

/** Parse a `YYYY-MM-DD` string into `[year, month, day]` or null on bad syntax. */
function parseIso(value: string): [number, number, number] | null {
  if (
    value.length !== 10 ||
    value.charCodeAt(4) !== 45 ||
    value.charCodeAt(7) !== 45
  )
    return null
  const y0 = value.charCodeAt(0) - 48
  const y1 = value.charCodeAt(1) - 48
  const y2 = value.charCodeAt(2) - 48
  const y3 = value.charCodeAt(3) - 48
  const m0 = value.charCodeAt(5) - 48
  const m1 = value.charCodeAt(6) - 48
  const d0 = value.charCodeAt(8) - 48
  const d1 = value.charCodeAt(9) - 48
  if (
    y0 >>> 0 > 9 ||
    y1 >>> 0 > 9 ||
    y2 >>> 0 > 9 ||
    y3 >>> 0 > 9 ||
    m0 >>> 0 > 9 ||
    m1 >>> 0 > 9 ||
    d0 >>> 0 > 9 ||
    d1 >>> 0 > 9
  )
    return null
  return [y0 * 1000 + y1 * 100 + y2 * 10 + y3, m0 * 10 + m1, d0 * 10 + d1]
}

export function isIsoDate(value: string): value is IsoDate {
  const parsed = parseIso(value)
  if (!parsed) return false
  const [y, m, d] = parsed
  if (y < 1 || m < 1 || m > 12 || d < 1) return false
  return d <= daysInMonth(y, m)
}

function parts(date: IsoDate): [number, number, number] {
  const parsed = parseIso(date)
  if (!parsed) throw new Error(`Invalid ISO date: ${date}`)
  return parsed
}

/** Days since 1970-01-01 (Howard Hinnant's civil-to-days formula). */
function daysFromCivil(y: number, m: number, d: number): number {
  const yr = m <= 2 ? y - 1 : y
  const era = Math.floor(yr / 400)
  const yoe = yr - era * 400
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}

const FIRST_DAY_NUM = -719162 // 0001-01-01
const LAST_DAY_NUM = 2932896 // 9999-12-31

function formatCivil(y: number, m: number, d: number): IsoDate {
  const ys =
    y < 10 ? `000${y}` : y < 100 ? `00${y}` : y < 1000 ? `0${y}` : `${y}`
  const ms = m < 10 ? `0${m}` : `${m}`
  const ds = d < 10 ? `0${d}` : `${d}`
  return `${ys}-${ms}-${ds}`
}

/**
 * The calendar day of a day number since 1970-01-01 (Howard Hinnant's
 * days-to-civil formula), as four-digit years always. Dates past either
 * end of 0001–9999 stay at that end: arithmetic far from any real record
 * (a mistyped year plus a long interval) must not turn into text such as
 * "+010000-01-01" that no date parser reads back.
 */
function civilFromDays(n: number): IsoDate {
  const clamped =
    n < FIRST_DAY_NUM ? FIRST_DAY_NUM : n > LAST_DAY_NUM ? LAST_DAY_NUM : n
  const z = clamped + 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor(
    (doe -
      Math.floor(doe / 1460) +
      Math.floor(doe / 36524) -
      Math.floor(doe / 146096)) /
      365
  )
  const y0 = yoe + era * 400
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1
  const m = mp < 10 ? mp + 3 : mp - 9
  const y = m <= 2 ? y0 + 1 : y0
  return formatCivil(y, m, d)
}

/** Building a formatter costs far more than formatting: one per zone. */
const dayFormatters = new Map<string, Intl.DateTimeFormat>()
const LOCAL_FORMATTER_TTL_MS = 5_000
let localFormatter: Intl.DateTimeFormat | null = null
let localFormatterAt = 0

/**
 * Today (or the day at `at`) in the given IANA time zone (defaults to the
 * runtime's zone).
 */
export function today(timeZone?: string, at = new Date()): IsoDate {
  let formatter: Intl.DateTimeFormat | undefined
  if (timeZone !== undefined) {
    formatter = dayFormatters.get(timeZone)
    if (!formatter) {
      formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
      // Zones in use are few; a bad one throws above and is never kept.
      if (dayFormatters.size >= 64) dayFormatters.clear()
      dayFormatters.set(timeZone, formatter)
    }
  } else {
    // Reused briefly so render loops share one formatter while still
    // adapting if a device changes time zones.
    const now = Date.now()
    if (
      !localFormatter ||
      Math.abs(now - localFormatterAt) >= LOCAL_FORMATTER_TTL_MS
    ) {
      localFormatter = new Intl.DateTimeFormat("en-CA", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
      localFormatterAt = now
    }
    formatter = localFormatter
  }
  return formatter.format(at)
}

/**
 * Day numbers of dates and dates of day numbers, remembered: a ledger
 * reuses a few thousand dates millions of times while it is summarized.
 */
const dayNumbers = new Map<string, number>()
const dates = new Map<number, IsoDate>()
const REMEMBERED = 100_000

/** Days since 1970-01-01 (UTC) of a date: differences are days apart. */
export function dayNumber(date: IsoDate): number {
  let n = dayNumbers.get(date)
  if (n === undefined) {
    const [y, m, d] = parts(date)
    n = daysFromCivil(y, m, d)
    if (dayNumbers.size >= REMEMBERED) dayNumbers.clear()
    dayNumbers.set(date, n)
  }
  return n
}

function dateOf(n: number): IsoDate {
  let date = dates.get(n)
  if (date === undefined) {
    date = civilFromDays(n)
    if (dates.size >= REMEMBERED) dates.clear()
    dates.set(n, date)
  }
  return date
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return dateOf(dayNumber(date) + days)
}

/**
 * Adds calendar months, clamping to the last day of the target month
 * (Jan 31 + 1 month = Feb 28/29), which is how card billing behaves.
 */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const [y, m, d] = parts(date)
  const targetIndex = y * 12 + (m - 1) + months
  const ty = Math.floor(targetIndex / 12)
  if (ty < 1) return "0001-01-01"
  if (ty > 9999) return "9999-12-31"
  const tm = targetIndex - ty * 12 + 1
  const lastDay = daysInMonth(ty, tm)
  return formatCivil(ty, tm, d < lastDay ? d : lastDay)
}

export type IntervalUnit = "day" | "week" | "month" | "year"

export function addInterval(
  date: IsoDate,
  unit: IntervalUnit,
  count: number
): IsoDate {
  switch (unit) {
    case "day":
      return addDays(date, count)
    case "week":
      return addDays(date, count * 7)
    case "month":
      return addMonths(date, count)
    case "year":
      return addMonths(date, count * 12)
  }
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function diffDays(a: IsoDate, b: IsoDate): number {
  return dayNumber(b) - dayNumber(a)
}

/** Length of an interval expressed in months, used for run-rate math. */
export function intervalInMonths(unit: IntervalUnit, count: number): number {
  switch (unit) {
    case "day":
      return (count * 12) / 365.25
    case "week":
      return (count * 7 * 12) / 365.25
    case "month":
      return count
    case "year":
      return count * 12
  }
}

/** `YYYY-MM` bucket for a date. */
export function monthKey(date: IsoDate): string {
  return date.slice(0, 7)
}

/** Inclusive list of month keys between two dates. */
export function monthRange(from: IsoDate, to: IsoDate): string[] {
  const out: string[] = []
  const start = monthKey(from)
  const end = monthKey(to)
  if (start > end) return out
  const [sy, sm] = parts(`${start}-01`)
  let y = sy
  let m = sm
  for (;;) {
    const ys =
      y < 10 ? `000${y}` : y < 100 ? `00${y}` : y < 1000 ? `0${y}` : `${y}`
    const key = m < 10 ? `${ys}-0${m}` : `${ys}-${m}`
    if (key > end) break
    out.push(key)
    if (y === 9999 && m === 12) break
    m += 1
    if (m === 13) {
      m = 1
      y += 1
    }
  }
  return out
}

export function minDate(a: IsoDate, b: IsoDate): IsoDate {
  return a < b ? a : b
}

export function maxDate(a: IsoDate, b: IsoDate): IsoDate {
  return a > b ? a : b
}

/** First recurrence on or after the workspace day, excluding the original debit. */
export function nextDebit(
  day: IsoDate,
  interval: number,
  asOf: IsoDate
): IsoDate {
  return addDays(
    day,
    Math.max(1, Math.ceil(diffDays(day, asOf) / interval)) * interval
  )
}
