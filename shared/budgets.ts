import { z } from "zod"
import { schema } from "./schema"
import {
  addDays,
  daysInMonth,
  isIsoDate,
  monthKey,
  type IsoDate,
} from "./dates"
import { currencyCode, isoDate } from "./domain"
import { MAX_MINOR, type CurrencyCode } from "./money"
import type { ProbableRenewal } from "./probable-renewals"
import type { Entry, Split } from "./spending"

/**
 * Budgets: monthly amounts someone sets aside for a kind of spending
 * (an allowance for everyday spending, a sum for subscriptions).
 *
 * A budget's rule (scope and charge currencies) is its identity and holds
 * for every month; its amount is dated, so a raise from December leaves
 * November as it was. Each charge counts toward at most one budget: the
 * one the owner assigned it to, otherwise the single budget whose rule
 * takes it. Charges someone pays back separately, and charges the owner
 * left out, count toward none.
 *
 * A budget's month is a period: it starts on the day of the month its
 * amount row names (the 1st unless the money comes later) and ends on the
 * day it names for that, or else the day before the next month's period
 * starts. Moving December's start to the 7th stretches November's period
 * to the 6th: until the new money arrives, spending comes out of the old.
 * A period that ends before the next one starts leaves the days between to
 * no budget, which is what money running out looks like.
 */

export const BUDGET_SCOPES = [
  "everyday",
  "subscriptions",
  "all",
  "manual",
] as const
export type BudgetScope = (typeof BUDGET_SCOPES)[number]

export const monthString = schema(() =>
  z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
)

export type BudgetAmount = {
  /** `YYYY-MM`; the amount holds until the next row. */
  fromMonth: string
  /**
   * The day of the month each period starts on, from this month until the
   * next row (clamped to short months). A pause starts on it too.
   */
  startDay: number
  /** Whether the start is the row's own, rather than the row before's. */
  ownStart?: boolean
  /** Null pauses the budget from this month. */
  amountMinor: number | null
}

export type BudgetMonthEnd = {
  /** `YYYY-MM`. */
  month: string
  endsOn: IsoDate
}

export type Budget = {
  id: string
  name: string | null
  partyId: string | null
  scope: BudgetScope
  /** Charge currencies the automatic rule takes; empty means any. */
  currencies: CurrencyCode[]
  currency: CurrencyCode
  /** Ascending by month. */
  amounts: BudgetAmount[]
  /**
   * Months whose period ends before the next one starts, ascending: that
   * month's money ran out. Each belongs to its month alone.
   */
  ends: BudgetMonthEnd[]
  createdAt: string
}

/** The row that governs a month: the last one from it or before. */
function rowIn(budget: Budget, month: string): BudgetAmount | null {
  const amounts = budget.amounts
  let lo = 0
  let hi = amounts.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (amounts[mid].fromMonth <= month) {
      found = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return found === -1 ? null : amounts[found]
}

/** The budget's amount in a month, or null when it is not active then. */
export function amountIn(budget: Budget, month: string): number | null {
  return rowIn(budget, month)?.amountMinor ?? null
}

/** The first month the budget is active, if any. */
export function firstMonth(budget: Budget): string | null {
  return budget.amounts.find((a) => a.amountMinor !== null)?.fromMonth ?? null
}

function monthParts(month: string): [number, number] {
  return [Number(month.slice(0, 4)), Number(month.slice(5, 7))]
}

function formatMonth(year: number, month: number): string {
  const ys =
    year < 10
      ? `000${year}`
      : year < 100
        ? `00${year}`
        : year < 1000
          ? `0${year}`
          : `${year}`
  return month < 10 ? `${ys}-0${month}` : `${ys}-${month}`
}

/** `day` of `month`, or its last day when the month is shorter. */
export function clampDay(month: string, day: number): IsoDate {
  const [y, m] = monthParts(month)
  const last = daysInMonth(y, m)
  const clamped = day < 1 ? 1 : day > last ? last : day
  return clamped < 10 ? `${month}-0${clamped}` : `${month}-${clamped}`
}

/** The day a month's period starts (or the budget pauses) on. */
export function periodStart(budget: Budget, month: string): IsoDate {
  return clampDay(month, rowIn(budget, month)?.startDay ?? 1)
}

/**
 * The day a month's period ends on: the date that month's own row names,
 * else the day before the next period starts. Never past that day and
 * never before the period starts, so periods never overlap however the
 * rows were written.
 */
export function periodEnd(budget: Budget, month: string): IsoDate {
  const following = nextMonth(month)
  const until: IsoDate =
    following <= month
      ? "9999-12-31"
      : addDays(periodStart(budget, following), -1)
  const endsOn = budget.ends.find((e) => e.month === month)?.endsOn
  if (!endsOn || endsOn >= until) return until
  const from = periodStart(budget, month)
  return endsOn < from ? from : endsOn
}

/** One period of a budget: the month it belongs to and its days. */
export type BudgetPeriod = {
  month: string
  from: IsoDate
  /** The last day, inclusive. */
  to: IsoDate
  amountMinor: number
}

/**
 * Whether the budget bears on a month: it has a period of its own there,
 * or the month before had one that was to run into it (it starts late, or
 * its end came before a stop later than the 1st). A charge those periods
 * do not cover is the owner's to place, so it is listed rather than
 * quietly left out; a budget stopped from the 1st is simply over.
 */
export function runsInMonth(budget: Budget, month: string): boolean {
  if (amountIn(budget, month) !== null) return true
  const before = previousMonth(month)
  return (
    amountIn(budget, before) !== null &&
    addDays(periodStart(budget, month), -1) >= `${month}-01`
  )
}

/** The budget's period of a month, or null when it is not active then. */
export function periodOf(budget: Budget, month: string): BudgetPeriod | null {
  const amountMinor = amountIn(budget, month)
  if (amountMinor === null) return null
  return {
    month,
    from: periodStart(budget, month),
    to: periodEnd(budget, month),
    amountMinor,
  }
}

/**
 * The period a day falls in, or null when no period covers it: the budget
 * is not active, or its period of those days ended early. A period starts
 * in its own month, so a day belongs to its month's period or, before that
 * one starts, to the month before's.
 */
export function periodAt(budget: Budget, day: IsoDate): BudgetPeriod | null {
  if (!isIsoDate(day)) return null
  const month = monthKey(day)
  const period = periodOf(
    budget,
    day >= periodStart(budget, month) ? month : previousMonth(month)
  )
  return period && day >= period.from && day <= period.to ? period : null
}

/**
 * Active spans as [from, until) days; `until` null is open-ended. A row
 * counts from the day its months start to the next row, whatever days its
 * periods leave out: two budgets of the same kind that take turns inside a
 * month are refused rather than silently sharing one.
 */
function activeSpans(
  budget: Budget
): { from: IsoDate; until: IsoDate | null }[] {
  const spans: { from: IsoDate; until: IsoDate | null }[] = []
  budget.amounts.forEach((row, i) => {
    if (row.amountMinor === null) return
    const from = clampDay(row.fromMonth, row.startDay)
    const next = budget.amounts[i + 1]
    const until = next ? clampDay(next.fromMonth, next.startDay) : null
    const last = spans.at(-1)
    if (last && last.until === from) last.until = until
    else spans.push({ from, until })
  })
  return spans
}

/** Whether both rules could take the same charge. */
export function rulesOverlap(
  a: Pick<Budget, "scope" | "currencies">,
  b: Pick<Budget, "scope" | "currencies">
): boolean {
  if (a.scope === "manual" || b.scope === "manual") return false
  if (a.scope !== "all" && b.scope !== "all" && a.scope !== b.scope)
    return false
  if (a.currencies.length === 0 || b.currencies.length === 0) return true
  return a.currencies.some((c) => b.currencies.includes(c))
}

/** The first day both budgets are active with overlapping rules. */
export function overlapDay(a: Budget, b: Budget): IsoDate | null {
  if (!rulesOverlap(a, b)) return null
  for (const x of activeSpans(a))
    for (const y of activeSpans(b)) {
      const from = x.from > y.from ? x.from : y.from
      const until =
        x.until === null
          ? y.until
          : y.until === null
            ? x.until
            : x.until < y.until
              ? x.until
              : y.until
      if (until === null || from < until) return from
    }
  return null
}

/** A pair of budgets that would both take some charge, if any. */
export function findOverlap(
  list: Budget[]
): { a: Budget; b: Budget; day: IsoDate } | null {
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const day = overlapDay(list[i], list[j])
      if (day) return { a: list[i], b: list[j], day }
    }
  return null
}

/* ------------------------------ Resolution ----------------------------- */

/**
 * What kind of charge it is for the rules: everyday spending, a
 * subscription, or another ledger payment (a top-up, a one-time purchase)
 * that counts only where the owner assigns it.
 */
export type ChargeKind = "everyday" | "subscription" | "other" | "refund"

/** The owner's decisions about a charge. */
export type ChargeDecision = {
  budgetId: string | null
  offBudget: boolean
  /** Someone pays it back separately. */
  reimburseById: string | null
}

export type Resolution =
  | { status: "budget"; budget: Budget }
  | { status: "leftOut" }
  | { status: "paidBack" }
  | { status: "outside" }

/** Whether a rule takes a kind of charge on its own. */
function takes(scope: BudgetScope, kind: ChargeKind) {
  // A refund of nothing the ledger knows counts only where it is assigned.
  if (kind === "refund") return false
  if (scope === "all") return true
  if (scope === "everyday") return kind === "everyday"
  if (scope === "subscriptions") return kind === "subscription"
  return false
}

/**
 * How the rules below look budgets up. A month of budgets asks about the
 * same few budgets and days for every charge, so it passes remembered ones
 * (`budgetLookup`).
 */
export type BudgetLookup = {
  periodAt: (budget: Budget, day: IsoDate) => BudgetPeriod | null
  budget: (id: string) => Budget | undefined
  /** Pre-filtered budgets matching a charge's kind and currency, in order. */
  candidates?: (kind: ChargeKind, currency: CurrencyCode) => readonly Budget[]
}

const EMPTY_BUDGETS: readonly Budget[] = []

type BudgetIndex = {
  ends: Map<string, IsoDate> | null
  starts: Map<string, IsoDate>
  periods: Map<string, BudgetPeriod | null>
  days: Map<IsoDate, BudgetPeriod | null>
  runs: Map<string, boolean>
}

/**
 * Lookups over a fixed list of budgets: by id, and each budget's period of
 * a day and whether it runs in a month, computed once each.
 */
export function budgetLookup(budgets: Budget[]): BudgetLookup & {
  runsInMonth: (budget: Budget, month: string) => boolean
  periodOf: (budget: Budget, month: string) => BudgetPeriod | null
} {
  const byId = new Map<string, Budget>()
  const indices = new Map<Budget, BudgetIndex>()
  const byKind: Record<Exclude<ChargeKind, "refund">, Budget[]> = {
    everyday: [],
    subscription: [],
    other: [],
  }
  const indexOf = (b: Budget): BudgetIndex => {
    let idx = indices.get(b)
    if (!idx) {
      let ends: Map<string, IsoDate> | null = null
      if (b.ends.length > 0) {
        ends = new Map()
        for (const e of b.ends)
          if (!ends.has(e.month)) ends.set(e.month, e.endsOn)
      }
      idx = {
        ends,
        starts: new Map(),
        periods: new Map(),
        days: new Map(),
        runs: new Map(),
      }
      indices.set(b, idx)
    }
    return idx
  }
  for (const b of budgets) {
    if (!byId.has(b.id)) byId.set(b.id, b)
    indexOf(b)
    if (b.scope === "all") {
      byKind.everyday.push(b)
      byKind.subscription.push(b)
      byKind.other.push(b)
    } else if (b.scope === "everyday") {
      byKind.everyday.push(b)
    } else if (b.scope === "subscriptions") {
      byKind.subscription.push(b)
    }
  }
  const startOf = (b: Budget, idx: BudgetIndex, month: string): IsoDate => {
    let start = idx.starts.get(month)
    if (start === undefined) {
      start = clampDay(month, rowIn(b, month)?.startDay ?? 1)
      idx.starts.set(month, start)
    }
    return start
  }
  const periodForMonth = (
    b: Budget,
    idx: BudgetIndex,
    month: string
  ): BudgetPeriod | null => {
    let period = idx.periods.get(month)
    if (period === undefined) {
      const row = rowIn(b, month)
      if (!row || row.amountMinor === null) {
        period = null
      } else {
        const from = startOf(b, idx, month)
        const following = nextMonth(month)
        const until: IsoDate =
          following <= month
            ? "9999-12-31"
            : addDays(startOf(b, idx, following), -1)
        const endsOn = idx.ends?.get(month)
        const to =
          !endsOn || endsOn >= until ? until : endsOn < from ? from : endsOn
        period = { month, from, to, amountMinor: row.amountMinor }
      }
      idx.periods.set(month, period)
    }
    return period
  }
  const candidateCache = new Map<string, readonly Budget[]>()
  return {
    budget: (id) => byId.get(id),
    candidates: (kind, currency) => {
      if (kind === "refund") return EMPTY_BUDGETS
      const pool = byKind[kind]
      if (pool.length === 0) return EMPTY_BUDGETS
      const key = `${kind}|${currency}`
      let list = candidateCache.get(key)
      if (!list) {
        list = pool.filter(
          (b) => b.currencies.length === 0 || b.currencies.includes(currency)
        )
        candidateCache.set(key, list)
      }
      return list
    },
    periodOf: (budget, month) => periodForMonth(budget, indexOf(budget), month),
    periodAt: (budget, day) => {
      const idx = indexOf(budget)
      let period = idx.days.get(day)
      if (period === undefined) {
        if (!isIsoDate(day)) {
          period = null
        } else {
          const month = monthKey(day)
          const targetMonth =
            day >= startOf(budget, idx, month) ? month : previousMonth(month)
          const p = periodForMonth(budget, idx, targetMonth)
          period = p && day >= p.from && day <= p.to ? p : null
        }
        idx.days.set(day, period)
      }
      return period
    },
    runsInMonth: (budget, month) => {
      const idx = indexOf(budget)
      let running = idx.runs.get(month)
      if (running === undefined) {
        if (amountIn(budget, month) !== null) {
          running = true
        } else {
          const before = previousMonth(month)
          running =
            amountIn(budget, before) !== null &&
            addDays(startOf(budget, idx, month), -1) >= `${month}-01`
        }
        idx.runs.set(month, running)
      }
      return running
    },
  }
}

const directLookup = (budgets: Budget[]): BudgetLookup => ({
  periodAt,
  budget: (id) => budgets.find((x) => x.id === id),
})

/** The budget whose rule takes a charge on its day, if any. */
export function autoBudget(
  budgets: Budget[],
  charge: { day: IsoDate; currency: CurrencyCode; kind: ChargeKind },
  lookup: BudgetLookup = directLookup(budgets)
): Budget | null {
  if (charge.kind === "refund") return null
  if (lookup.candidates) {
    for (const b of lookup.candidates(charge.kind, charge.currency)) {
      if (lookup.periodAt(b, charge.day)) return b
    }
    return null
  }
  for (const b of budgets) {
    if (!takes(b.scope, charge.kind)) continue
    if (b.currencies.length && !b.currencies.includes(charge.currency)) continue
    if (!lookup.periodAt(b, charge.day)) continue
    return b
  }
  return null
}

/** Where a charge counts, given the owner's decisions. */
export function resolveCharge(
  budgets: Budget[],
  charge: {
    day: IsoDate
    currency: CurrencyCode
    kind: ChargeKind
    decision: ChargeDecision
  },
  lookup: BudgetLookup = directLookup(budgets)
): Resolution {
  const d = charge.decision
  if (d.offBudget) return { status: "leftOut" }
  if (d.reimburseById) return { status: "paidBack" }
  if (d.budgetId) {
    const b = lookup.budget(d.budgetId)
    return b && lookup.periodAt(b, charge.day)
      ? { status: "budget", budget: b }
      : { status: "outside" }
  }
  const b = autoBudget(budgets, charge, lookup)
  return b ? { status: "budget", budget: b } : { status: "outside" }
}

/**
 * The payer a new charge inherits (from the renewed payment or the
 * account), unless that payer funds the budget the charge counts toward:
 * then the money already came through the budget and asking for it again
 * would count it twice.
 */
export function inheritedPayer(
  budgets: Budget[],
  payer: string | null,
  charge: {
    day: IsoDate
    currency: CurrencyCode
    kind: string
    budgetId?: string | null
    offBudget?: boolean
  },
  lookup: BudgetLookup = directLookup(budgets)
): string | null {
  if (!payer || charge.kind === "refund") return payer
  const r = resolveCharge(
    budgets,
    {
      day: charge.day,
      currency: charge.currency,
      kind: ledgerKind(charge.kind),
      decision: {
        budgetId: charge.budgetId ?? null,
        offBudget: charge.offBudget ?? false,
        reimburseById: null,
      },
    },
    lookup
  )
  return r.status === "budget" && r.budget.partyId === payer ? null : payer
}

export function ledgerKind(kind: string): ChargeKind {
  return kind === "subscription" ? "subscription" : "other"
}

/* ------------------------------ A month -------------------------------- */

/** The fields of a ledger payment the month needs. */
export type BudgetPayment = {
  id: string
  paidOn: IsoDate
  amountMinor: number
  currency: CurrencyCode
  kind: string
  status: string
  duplicateOfId: string | null
  /** Paid from the service's balance: its top-up was the charge. */
  fromBalance: boolean
  refundOfId: string | null
  reimburseById: string | null
  budgetId: string | null
  offBudget: boolean
  title: string
}

export type OutsideCharge = {
  /** The statement line of a matched payment, which may hold a pick too. */
  lineId: string | null
  /** A budget it was assigned to that is not active on its day. */
  budgetId: string | null
  /** What to assign: the ledger payment, or else the statement line. */
  target: "payment" | "entry"
  id: string
  day: IsoDate
  title: string
  /** Positive is spending, negative a refund. */
  amountMinor: number
  currency: CurrencyCode
  kind: ChargeKind
  /**
   * The subscription this statement line probably renews, though no
   * payment records it: the charge waits for the owner instead of counting
   * as everyday spending.
   */
  renews: ProbableRenewal | null
}

export type BudgetItem = Pick<
  OutsideCharge,
  "target" | "id" | "day" | "title" | "amountMinor" | "currency" | "kind"
> & { valueMinor: number | null }
export type BudgetPage = { items: BudgetItem[]; next: number | null }

export type BudgetUsage = {
  budget: Budget
  /** The period shown: the running one in the current month. */
  period: BudgetPeriod
  amountMinor: number
  /** Spending net of refunds, in the budget's currency. */
  spentMinor: number
  count: number
  /** Charges without an exchange rate: the total is incomplete. */
  missingRates: number
}

export type BudgetMonth = {
  month: string
  usage: BudgetUsage[]
  outside: OutsideCharge[]
  leftOut: number
  paidBack: number
  /** Allowance income from the budgets' payers, in its own currency. */
  received: { partyId: string; currency: CurrencyCode; minor: number }[]
}

type Convert = (
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  day: IsoDate
) => number | null

const decisionOf = (
  x: { budgetId: string | null; offBudget: boolean },
  reimburseById: string | null
): ChargeDecision => ({
  budgetId: x.budgetId,
  offBudget: x.offBudget,
  reimburseById,
})

const explicit = (x: { budgetId: string | null; offBudget: boolean }) =>
  x.offBudget || x.budgetId !== null

type Charge = {
  /** The day the rules decide by: a refund's is the charge it returns. */
  day: IsoDate
  currency: CurrencyCode
  kind: ChargeKind
  decision: ChargeDecision
  /** The budget the charge's own records assign (not one it follows). */
  assigned: string | null
}

/** The posted statement line that paid a ledger payment. */
export type PaymentLine = {
  occurredOn: IsoDate
  currency: CurrencyCode
  budgetId: string | null
  offBudget: boolean
  reimburseById: string | null
}

/** How far a refund is followed back to the charge it returns. */
export const REFUND_HOPS = 4

const MASK_ANY = 1
const MASK_EVERYDAY = 2
const MASK_SUBSCRIPTION = 4
const MASK_OTHER = 8
const MASK_ALL = MASK_ANY | MASK_EVERYDAY | MASK_SUBSCRIPTION | MASK_OTHER

function budgetMask(scope: BudgetScope): number {
  switch (scope) {
    case "all":
    case "manual":
      return MASK_ALL
    case "everyday":
      return MASK_ANY | MASK_EVERYDAY
    case "subscriptions":
      return MASK_ANY | MASK_SUBSCRIPTION
  }
}

function kindBit(kind: ChargeKind): number {
  switch (kind) {
    case "refund":
      return MASK_ANY
    case "everyday":
      return MASK_EVERYDAY
    case "subscription":
      return MASK_SUBSCRIPTION
    case "other":
      return MASK_OTHER
  }
}

/**
 * The period of each budget a month shows: the one running today in the
 * current month (November's while December's money is still to come),
 * otherwise the month's own.
 */
export function shownPeriods(
  budgets: Budget[],
  month: string,
  today: IsoDate,
  lookup?: BudgetLookup & {
    periodOf?: (budget: Budget, month: string) => BudgetPeriod | null
  }
): Map<string, BudgetPeriod> {
  const day = monthKey(today) === month ? today : clampDay(month, 31)
  const shown = new Map<string, BudgetPeriod>()
  for (const b of budgets) {
    const p =
      (lookup ? lookup.periodAt(b, day) : periodAt(b, day)) ??
      (lookup?.periodOf ? lookup.periodOf(b, month) : periodOf(b, month))
    if (p) shown.set(b.id, p)
  }
  return shown
}

function windowFromShown(
  month: string,
  shown: Map<string, BudgetPeriod>
): { from: IsoDate; to: IsoDate } {
  let from = `${month}-01`
  let to = clampDay(month, 31)
  for (const p of shown.values()) {
    if (p.from < from) from = p.from
    if (p.to > to) to = p.to
  }
  return { from, to }
}

/**
 * The days a month of budgets reads: the calendar month, for what counted
 * toward none, and the whole of every period it shows.
 */
export function budgetWindow(
  budgets: Budget[],
  month: string,
  today: IsoDate
): { from: IsoDate; to: IsoDate } {
  return windowFromShown(month, shownPeriods(budgets, month, today))
}

/**
 * One month of budgets: how much each took, and what counted toward none.
 *
 * Each budget shows one period (`shownPeriods`), with every charge in its
 * days, also those of the months around it. What counted toward none, was
 * left out or is paid back is the calendar month's own.
 *
 * A charge is a posted statement split (spend, fee, subscription, refund)
 * or a paid ledger payment no posted line was matched to (`allocated`, the
 * same set the month totals use, so nothing counts twice). A matched charge
 * belongs to its line: the line's day and the currency the money left in.
 *
 * Decisions: the payment's, then its line's; someone paying it back always
 * keeps it out. A refund follows the charge it returns (the ledger
 * refund's `refundOfId`, a friend's share's bill) unless the owner decided
 * about the refund itself, and counts in that budget's period of its own
 * day, if the budget runs then. A refund of nothing known counts only where
 * it is assigned. A line that looks like a renewal nobody recorded counts
 * nowhere until the owner records it or picks a budget, unless one budget
 * takes it either way.
 */
export function budgetMonth(input: {
  onItem?: (budgetId: string, item: BudgetItem) => void
  month: string
  budgets: Budget[]
  today: IsoDate
  /** Statement lines of the window (`budgetWindow`). */
  entries: Entry[]
  /** Ledger payments: those of the window and any a line or refund links to. */
  payments: Map<string, BudgetPayment>
  allocated: Set<string>
  /** The posted line that paid a payment, from any month. */
  line: (paymentId: string) => PaymentLine | null
  /** A bill split a friend's share pays part of, from any month. */
  bill: (splitId: string) => { entry: Entry; split: Split } | null
  /** Undecided lines that look like unrecorded renewals, by line id. */
  renewals?: Map<string, ProbableRenewal>
  convert: Convert
}): BudgetMonth {
  const { month, budgets } = input
  // Every charge asks about the same budgets and days: remembered here.
  const lookup = budgetLookup(budgets)
  const shown = shownPeriods(budgets, month, input.today, lookup)
  const window = windowFromShown(month, shown)
  const inWindow = (day: IsoDate) => day >= window.from && day <= window.to
  let monthRunMask = 0
  // The payers of the budgets this month runs, whichever period each is
  // in today: what came in is the calendar month's.
  const payers = new Set<string>()
  const notRunningThisMonth: Budget[] = []
  for (const b of budgets) {
    if (lookup.runsInMonth(b, month)) {
      monthRunMask |= budgetMask(b.scope)
      if (b.partyId) payers.add(b.partyId)
    } else {
      notRunningThisMonth.push(b)
    }
  }
  const dayMasks = new Map<IsoDate, number>()
  const maskForDay = (day: IsoDate): number => {
    let mask = dayMasks.get(day)
    if (mask === undefined) {
      mask = monthRunMask
      if (mask !== MASK_ALL) {
        for (const b of notRunningThisMonth) {
          if (lookup.periodAt(b, day)) {
            mask |= budgetMask(b.scope)
            if (mask === MASK_ALL) break
          }
        }
      }
      dayMasks.set(day, mask)
    }
    return mask
  }
  const otherMonthMasks = new Map<string, number>()
  const maskForOtherMonth = (otherMonth: string): number => {
    let mask = otherMonthMasks.get(otherMonth)
    if (mask === undefined) {
      mask = 0
      for (const b of notRunningThisMonth) {
        if (lookup.runsInMonth(b, otherMonth)) {
          mask |= budgetMask(b.scope)
          if (mask === MASK_ALL) break
        }
      }
      otherMonthMasks.set(otherMonth, mask)
    }
    return mask
  }
  const usage = new Map<string, BudgetUsage>(
    budgets.flatMap((b) => {
      const period = shown.get(b.id)
      return period
        ? [
            [
              b.id,
              {
                budget: b,
                period,
                amountMinor: period.amountMinor,
                spentMinor: 0,
                count: 0,
                missingRates: 0,
              },
            ] as const,
          ]
        : []
    })
  )
  const outside: OutsideCharge[] = []
  let leftOut = 0
  let paidBack = 0

  /** A payment as paid by a line (or by nothing the ledger knows). */
  const lineCharge = (
    p: BudgetPayment,
    line: PaymentLine | null,
    depth: number
  ): Charge => {
    // A refund of a charge that counts returns to that charge's budget
    // and has its payer as it is now (the refund's own copy was taken when
    // it was written); the refund line's own payer counts too.
    const original =
      p.kind === "refund" && p.refundOfId && depth < REFUND_HOPS
        ? input.payments.get(p.refundOfId)
        : undefined
    const base =
      original &&
      original.status === "paid" &&
      !original.duplicateOfId &&
      !original.fromBalance
        ? paymentCharge(original, depth + 1)
        : null
    const payer = base
      ? (base.decision.reimburseById ?? line?.reimburseById ?? null)
      : (p.reimburseById ?? line?.reimburseById ?? null)
    const own = explicit(p) ? p : line && explicit(line) ? line : null
    if (base && !own)
      return {
        ...base,
        decision: { ...base.decision, reimburseById: payer },
        assigned: null,
      }
    return {
      day: line?.occurredOn ?? p.paidOn,
      currency: line?.currency ?? p.currency,
      kind: p.kind === "refund" ? "refund" : ledgerKind(p.kind),
      decision: decisionOf(own ?? p, payer),
      assigned: own?.budgetId ?? null,
    }
  }
  const paymentCharge = (p: BudgetPayment, depth = 0): Charge =>
    lineCharge(p, input.allocated.has(p.id) ? input.line(p.id) : null, depth)
  const asLine = (entry: Entry, split: Split): PaymentLine => ({
    occurredOn: entry.occurredOn,
    currency: entry.currency,
    budgetId: entry.budgetId,
    offBudget: entry.offBudget,
    reimburseById: split.reimburseById,
  })
  /** A statement split as a charge, through its payment when matched. */
  const splitCharge = (entry: Entry, split: Split): Charge => {
    const linked = split.paymentId
      ? input.payments.get(split.paymentId)
      : undefined
    if (linked) return lineCharge(linked, asLine(entry, split), 0)
    return {
      day: entry.occurredOn,
      currency: entry.currency,
      kind: split.purpose === "subscription" ? "subscription" : "everyday",
      decision: decisionOf(entry, split.reimburseById),
      assigned: entry.budgetId,
    }
  }

  /** One budget takes everyday spending and subscriptions alike. */
  const sameBudgetEitherWay = (charge: Charge) => {
    const everyday = autoBudget(budgets, charge, lookup)
    return (
      everyday !== null &&
      everyday ===
        autoBudget(budgets, { ...charge, kind: "subscription" }, lookup)
    )
  }

  const count = (
    charge: Charge,
    money: { amountMinor: number; currency: CurrencyCode; day: IsoDate },
    target: Omit<
      OutsideCharge,
      "amountMinor" | "currency" | "day" | "kind" | "budgetId" | "renews"
    >,
    renews: ProbableRenewal | null = null
  ) => {
    // The month's own charges are listed; the rest only add to a period.
    const own = monthKey(money.day) === month
    const r: Resolution =
      renews &&
      !explicit(charge.decision) &&
      !charge.decision.reimburseById &&
      !sameBudgetEitherWay(charge)
        ? { status: "outside" }
        : resolveCharge(budgets, charge, lookup)
    if (r.status === "leftOut") return void (own && (leftOut += 1))
    if (r.status === "paidBack") return void (own && (paidBack += 1))
    // A refund follows its charge's budget into the period of its own day.
    const period =
      r.status === "budget" ? lookup.periodAt(r.budget, money.day) : null
    if (r.status !== "budget" || !period) {
      if (!own) return
      // Worth a look only when a budget of this month could take it (one
      // running that day or over some day of the month, by its kind or by
      // taking what the owner assigns), or it was assigned to a budget
      // that is not active then. A month with an everyday allowance alone
      // lists no subscriptions. A budget that stopped partway through the
      // month leaves the days it no longer covers here, whatever day the
      // month is read on, rather than losing them.
      // A refund that follows a charge looks where that charge was too:
      // one listed here leaves its refund listed, not lost.
      let could =
        r.status === "budget" ||
        charge.assigned !== null ||
        // A refund that follows a charge assigned to a budget goes where
        // that charge went, here too.
        charge.decision.budgetId !== null
      if (!could) {
        // A probable renewal is a subscription budget's business too.
        const bit = kindBit(charge.kind) | (renews ? MASK_SUBSCRIPTION : 0)
        if ((maskForDay(money.day) & bit) !== 0) {
          could = true
        } else {
          const chargeMonth = monthKey(charge.day)
          if (
            chargeMonth !== month &&
            (maskForOtherMonth(chargeMonth) & bit) !== 0
          )
            could = true
        }
      }
      if (could)
        outside.push({
          ...target,
          budgetId: charge.assigned,
          day: money.day,
          amountMinor: money.amountMinor,
          currency: money.currency,
          kind: charge.kind,
          renews,
        })
      return
    }
    // Counted in another period: that month shows it.
    const u = usage.get(r.budget.id)
    if (!u || u.period.month !== period.month) return
    u.count += 1
    const value = input.convert(
      money.amountMinor,
      money.currency,
      u.budget.currency,
      money.day
    )
    input.onItem?.(u.budget.id, {
      ...target,
      ...money,
      kind: charge.kind,
      valueMinor: value,
    })
    if (value === null) u.missingRates += 1
    else u.spentMinor += value
  }

  const received = new Map<string, number>()

  for (const entry of input.entries) {
    if (entry.state !== "posted" || !inWindow(entry.occurredOn)) continue
    for (const split of entry.splits) {
      if (split.purpose === "income") {
        if (
          monthKey(entry.occurredOn) === month &&
          split.partyId &&
          payers.has(split.partyId) &&
          split.categoryId === "cat-allowance"
        ) {
          const key = `${split.partyId}|${entry.currency}`
          received.set(key, (received.get(key) ?? 0) + split.amountMinor)
        }
        continue
      }
      if (
        split.purpose !== "spend" &&
        split.purpose !== "fee" &&
        split.purpose !== "subscription" &&
        split.purpose !== "refund"
      )
        continue
      const money = {
        amountMinor: -split.amountMinor,
        currency: entry.currency,
        day: entry.occurredOn,
      }
      const linked = split.paymentId
        ? input.payments.get(split.paymentId)
        : undefined
      const target = linked
        ? {
            target: "payment" as const,
            id: linked.id,
            lineId: entry.id,
            title: linked.title,
          }
        : {
            target: "entry" as const,
            id: entry.id,
            lineId: null,
            title: entry.title,
          }
      // A friend's share follows the bill it pays part of.
      const bill =
        !linked &&
        split.purpose === "refund" &&
        split.shareOf &&
        !explicit(entry)
          ? input.bill(split.shareOf)
          : null
      count(
        bill
          ? { ...splitCharge(bill.entry, bill.split), assigned: null }
          : splitCharge(entry, split),
        money,
        target,
        linked ? null : (input.renewals?.get(entry.id) ?? null)
      )
    }
  }

  for (const p of input.payments.values()) {
    if (
      !inWindow(p.paidOn) ||
      p.status !== "paid" ||
      p.duplicateOfId ||
      p.fromBalance ||
      input.allocated.has(p.id)
    )
      continue
    count(
      paymentCharge(p),
      {
        amountMinor: p.kind === "refund" ? -p.amountMinor : p.amountMinor,
        currency: p.currency,
        day: p.paidOn,
      },
      { target: "payment", id: p.id, lineId: null, title: p.title }
    )
  }

  // Probable renewals first: they have an answer ready, and a long list is
  // cut short on the page.
  outside.sort(
    (a, b) =>
      Number(b.renews !== null) - Number(a.renews !== null) ||
      (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)
  )
  return {
    month,
    usage: [...usage.values()],
    outside,
    leftOut,
    paidBack,
    received: [...received].map(([key, minor]) => {
      // The currency is the last part: a payer's id may hold the separator.
      const at = key.lastIndexOf("|")
      return {
        partyId: key.slice(0, at),
        currency: key.slice(at + 1),
        minor,
      }
    }),
  }
}

/** The month before `YYYY-MM`. */
export function previousMonth(month: string): string {
  const [y, m] = monthParts(month)
  if (m > 1) return formatMonth(y, m - 1)
  if (y <= 1) return "0001-01"
  return formatMonth(y - 1, 12)
}

/** The month after `YYYY-MM`. */
export function nextMonth(month: string): string {
  const [y, m] = monthParts(month)
  if (m < 12) return formatMonth(y, m + 1)
  if (y >= 9999) return "9999-12"
  return formatMonth(y + 1, 1)
}

/* -------------------------------- Input -------------------------------- */

const currency = currencyCode

export const budgetRule = schema(() =>
  z.object({
    name: z.string().trim().max(60).nullable().optional(),
    partyId: z.string().min(1).nullable().optional(),
    scope: z.enum(BUDGET_SCOPES),
    currencies: z.array(currency).max(20).optional(),
    currency,
  })
)

/** The day of the month periods start on; short months use their last. */
export const startDay = schema(() => z.number().int().min(1).max(31))
/** The day a month's period ends; null runs it until the next one starts. */
export const endsOn = isoDate

export const budgetInput = schema(() =>
  budgetRule.extend({
    amountMinor: z.number().int().positive().max(MAX_MINOR),
    fromMonth: monthString,
    /** Left out, the month follows whatever comes to stand before it. */
    startDay: startDay.optional(),
    /** The day its first month's period ends, if before the next starts. */
    endsOn: endsOn.nullable().optional(),
  })
)

export const budgetPatch = schema(() => budgetRule.partial())

export const budgetAmountInput = schema(() =>
  z.object({
    fromMonth: monthString,
    /**
     * Left out, it stays as it was for that month (or the month before).
     * A pause ignores it: it starts where the period it ends started.
     */
    startDay: startDay.optional(),
    /** Null pauses the budget from that month. */
    amountMinor: z.number().int().positive().max(MAX_MINOR).nullable(),
  })
)

/** As many months as a backup carries amounts for. */
export const MAX_BUDGET_ENDS = 1200

export const budgetEndInput = schema(() =>
  z.object({
    month: monthString,
    /** Null runs the month's period until the next one starts. */
    endsOn: endsOn.nullable(),
  })
)

/** A month's amount and start, and its end, written together. */
export const budgetMonthInput = schema(() =>
  z
    .object({
      amount: budgetAmountInput.optional(),
      end: budgetEndInput.optional(),
    })
    .refine((x) => x.amount || x.end, "Name an amount, an end or both")
    .refine(
      (x) => !x.amount || !x.end || x.amount.fromMonth === x.end.month,
      "The amount and the end are for the same month"
    )
)

export const budgetAssignment = schema(() =>
  z.object({
    budgetId: z.string().min(1).nullable(),
    offBudget: z.boolean(),
  })
)

export type BudgetAssignment = z.output<typeof budgetAssignment>
