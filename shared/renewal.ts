import {
  addInterval,
  addMonths,
  type IntervalUnit,
  type IsoDate,
} from "./dates"
import type { Account, Payment } from "./domain"

/** Whole calendar months from start to end, or null when it is not whole. */
export function wholeMonthsBetween(
  start: IsoDate,
  end: IsoDate
): number | null {
  if (end <= start) return null
  const sy = Number(start.slice(0, 4))
  const sm = Number(start.slice(5, 7))
  const ey = Number(end.slice(0, 4))
  const em = Number(end.slice(5, 7))
  const n = (ey - sy) * 12 + (em - sm)
  return n >= 1 && n <= 120 && addMonths(start, n) === end ? n : null
}

/** Billing interval implied by an explicit period (12 months → 1 year). */
export function intervalFromPeriod(
  start: IsoDate,
  end: IsoDate
): { unit: IntervalUnit; count: number } | null {
  const months = wholeMonthsBetween(start, end)
  if (!months) return null
  return months % 12 === 0
    ? { unit: "year", count: months / 12 }
    : { unit: "month", count: months }
}

/**
 * The renewal that follows a subscription payment, lasting as long as that
 * period did (or one account interval).
 *
 * - Automatic renewals are charged by the service on the day the period
 *   ends, so recording one after the fact still lands on that day.
 * - A manual renewal is paid `today`. Paid early, the new period still
 *   starts when the old one ends; paid late (for example within the
 *   service's grace window), it starts on the payment day, as resellers and
 *   most services restart billing then.
 *
 * The owner can still change the dates in the form.
 */
export function nextRenewal(
  last: Pick<Payment, "paidOn" | "periodStart" | "periodEnd">,
  account: Pick<Account, "intervalUnit" | "intervalCount"> &
    Partial<Pick<Account, "renewal">>,
  today?: IsoDate
): { paidOn: IsoDate; periodStart: IsoDate; periodEnd: IsoDate } {
  const lastStart = last.periodStart ?? last.paidOn
  const lastEnd =
    last.periodEnd ??
    addInterval(lastStart, account.intervalUnit, account.intervalCount)
  // A period exactly one account interval long renews by that interval: a
  // four-week pass from 1 Feb ends on 1 Mar, yet the next one is not a
  // month. Any other length that is whole months keeps its months.
  const explicit =
    last.periodStart &&
    last.periodEnd &&
    last.periodEnd !==
      addInterval(lastStart, account.intervalUnit, account.intervalCount)
      ? wholeMonthsBetween(last.periodStart, last.periodEnd)
      : null
  const manual =
    today !== undefined &&
    account.renewal !== undefined &&
    account.renewal !== "auto"
  const paidOn = manual ? today : lastEnd
  const start = manual && today > lastEnd ? today : lastEnd
  const periodEnd = explicit
    ? addMonths(start, explicit)
    : addInterval(start, account.intervalUnit, account.intervalCount)
  return { paidOn, periodStart: start, periodEnd }
}
