import {
  addDays,
  addInterval,
  addMonths,
  diffDays,
  intervalInMonths,
  monthKey,
  monthRange,
  type IsoDate,
} from "./dates"
import {
  countsTowardTotals,
  inEffect,
  signedAmount,
  type Account,
  type Payment,
  type Plan,
  type Service,
} from "./domain"
import type { CurrencyCode } from "./money"
import { wholeMonthsBetween } from "./renewal"

/** Days before renewal when an account is flagged as due soon. */
export const DUE_SOON_DAYS = 7
/**
 * Days a service usually keeps access after a paid period ends, unless the
 * service sets its own. Paying within it continues the subscription, and
 * periods closer than this read as one (resellers often activate a day or
 * two late).
 */
export const DEFAULT_GRACE_DAYS = 3
const AVG_DAYS_PER_MONTH = 30.436875
/** A payment made this many days before another one ends renews it. */
const RENEWAL_WINDOW_DAYS = 7

export type Converter = (
  amountMinor: number,
  currency: CurrencyCode,
  day: IsoDate
) => number | null

export type LedgerRow = Payment & {
  /** Amount in the reporting currency at the payment-day rate, if known. */
  reportingMinor: number | null
  /** Paid and not a duplicate: it buys its period (see `inEffect`). */
  inEffect: boolean
  /** It is spending in the totals (see `countsTowardTotals`). */
  counts: boolean
  /**
   * Paid with a card that has its own currency, yet recorded in another:
   * the price was written where the card's charge belongs.
   */
  offCard?: boolean
  /** Effective coverage window (derived when not stored). */
  coverStart: IsoDate | null
  coverEnd: IsoDate | null
}

export type AccountStatus =
  | "active"
  | "banned"
  | "scheduled"
  | "due_soon"
  /** The period ended but the service's grace window is still open. */
  | "grace"
  | "expired"
  | "ended"
  | "one_time"
  | "empty"

/** Statuses of an account the owner is still paying for. */
export function isLive(status: AccountStatus): boolean {
  return status === "active" || status === "due_soon" || status === "grace"
}

export type PlanSegment = {
  planId: string | null
  start: IsoDate
  /** Exclusive end: the day the next renewal would be due. */
  end: IsoDate
  seats: number
  payments: number
}

export type Renewal = {
  /** The payment whose period this renewal continues. */
  paymentId: string
  dueOn: IsoDate
  amountMinor: number
  currency: CurrencyCode
  planId: string | null
}

export type PlanChange = {
  on: IsoDate
  fromPlanId: string | null
  toPlanId: string | null
  direction: "upgrade" | "downgrade" | "switch"
}

export type AccountSummary = {
  accountId: string
  serviceId: string
  status: AccountStatus
  currentPlanId: string | null
  firstPaidOn: IsoDate | null
  lastPaidOn: IsoDate | null
  coveredUntil: IsoDate | null
  /** Next expected charge when the account is set to renew. */
  nextDueOn: IsoDate | null
  /** Every live seat or subscription that will renew, earliest first. */
  renewals: Renewal[]
  lastCharge: { amountMinor: number; currency: CurrencyCode } | null
  totalReportingMinor: number
  incomplete: boolean
  paymentCount: number
  /**
   * Credit left at the service, per currency: top-ups (at their face value
   * when they were bought in another currency) less what was paid from
   * them. Empty when the account never used a balance.
   */
  balance: { currency: CurrencyCode; amountMinor: number }[]
  /** Monthly equivalent of the current renewal, in reporting currency. */
  monthlyReportingMinor: number | null
  segments: PlanSegment[]
  changes: PlanChange[]
}

export type MonthlyPoint = {
  month: string
  totalMinor: number
  byService: Record<string, number>
}

export type ServiceTotal = {
  serviceId: string
  totalMinor: number
  share: number
  paymentCount: number
  activeAccounts: number
}

export type Overview = {
  reportingCurrency: CurrencyCode
  asOf: IsoDate
  incompleteCount: number
  kpis: {
    thisMonthMinor: number
    lastMonthMinor: number
    yearToDateMinor: number
    last12MonthsMinor: number
    allTimeMinor: number
    monthlyRunRateMinor: number
    activeAccounts: number
    activeServices: number
    dueNext30DaysMinor: number
  }
  monthly: MonthlyPoint[]
  services: ServiceTotal[]
  upcoming: {
    accountId: string
    paymentId: string
    serviceId: string
    dueOn: IsoDate
    amountMinor: number
    currency: CurrencyCode
    reportingMinor: number | null
  }[]
}

/** Coverage of a payment: stored period, or one billing interval from paidOn. */
export function coverage(
  payment: Pick<Payment, "kind" | "paidOn" | "periodStart" | "periodEnd">,
  account: Pick<Account, "intervalUnit" | "intervalCount"> &
    Partial<Pick<Account, "banned" | "bannedOn">>
): { start: IsoDate; end: IsoDate } | null {
  if (payment.kind !== "subscription") return null
  const start = payment.periodStart ?? payment.paidOn
  let end =
    payment.periodEnd ??
    addInterval(start, account.intervalUnit, account.intervalCount)
  // A ban ends access early; the remaining paid time is lost. A period
  // that starts on or after the ban gives no access at all.
  if (account.banned && account.bannedOn && account.bannedOn < end) {
    end = account.bannedOn > start ? account.bannedOn : start
  }
  return { start, end }
}

export function buildLedger(
  payments: Payment[],
  accounts: Map<string, Account>,
  convert: Converter
): LedgerRow[] {
  return payments.map((p) => {
    const account = accounts.get(p.accountId)
    const cover =
      account && (p.status === "paid" || p.status === "pending")
        ? coverage(p, account)
        : null
    return {
      ...p,
      reportingMinor: convert(p.amountMinor, p.currency, p.paidOn),
      inEffect: inEffect(p),
      counts: countsTowardTotals(p),
      coverStart: cover?.start ?? null,
      coverEnd: cover?.end ?? null,
    }
  })
}

function rankOf(plans: Map<string, Plan>, id: string | null): number | null {
  if (!id) return null
  return plans.get(id)?.rank ?? null
}

/**
 * Subscription rows with a coverage window, by its start, then by when they
 * were paid and their id: a total order, so the chains come out the same
 * whatever order the rows arrive in (seats with one period, say).
 */
function coveredRows(subs: LedgerRow[]): LedgerRow[] {
  const out: LedgerRow[] = []
  for (const r of subs) {
    if (r.coverStart && r.coverEnd && r.coverEnd > r.coverStart) out.push(r)
  }
  if (out.length <= 1) return out
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return out.sort(
    (a, b) =>
      cmp(a.coverStart!, b.coverStart!) ||
      cmp(a.paidOn, b.paidOn) ||
      cmp(a.id, b.id)
  )
}

/**
 * Renewal chains: a payment is renewed by a later one that starts within
 * RENEWAL_WINDOW_DAYS of its end (or after it, up to `gap` days late). Each
 * successor renews at most one predecessor, preferring the same plan, so a
 * pool of seats is not collapsed by one renewal; a different plan at
 * renewal is an upgrade or downgrade of that seat.
 */
export function renewalSuccessors(
  covered: LedgerRow[],
  gap: number
): Map<LedgerRow, LedgerRow> {
  const successor = new Map<LedgerRow, LedgerRow>()
  if (covered.length <= 1) return successor
  // A predecessor r of o started before o and ends within
  // [o.start - gap, o.start + window]. The preferred one shares o's plan,
  // then ends first, then comes first: the first available row of that
  // range in o's plan's index sorted by (end, position), else in the index
  // of all rows. Rows join the indexes once they started before the period
  // being renewed (periods come by start) and leave when taken, so no row
  // is looked at in vain twice, however many share a day.
  const all = new EndIndex(
    covered,
    covered.map((_, i) => i)
  )
  const byPlan = new Map<string | null, EndIndex>()
  const members = new Map<string | null, number[]>()
  covered.forEach((r, i) => {
    const list = members.get(r.planId)
    if (list) list.push(i)
    else members.set(r.planId, [i])
  })
  for (const [plan, rows] of members)
    byPlan.set(plan, new EndIndex(covered, rows))
  let started = 0
  for (const o of covered) {
    while (
      started < covered.length &&
      covered[started].coverStart! < o.coverStart!
    ) {
      all.add(started)
      byPlan.get(covered[started].planId)!.add(started)
      started++
    }
    const from = addDays(o.coverStart!, -gap)
    const to = addDays(o.coverStart!, RENEWAL_WINDOW_DAYS)
    const best = byPlan.get(o.planId)!.first(from, to) ?? all.first(from, to)
    if (best === undefined) continue
    successor.set(covered[best], o)
    all.take(best)
    byPlan.get(covered[best].planId)!.take(best)
  }
  return successor
}

/**
 * Rows sorted by end date (then position), each available or not: a bit
 * per slot and a bit per non-empty word, so the next available slot is a
 * few word reads away however many unavailable ones lie between.
 */
class EndIndex {
  private rows: number[]
  private ends: string[]
  private slot = new Map<number, number>()
  private bits: Uint32Array
  private words: Uint32Array

  constructor(covered: LedgerRow[], rows: number[]) {
    this.rows = [...rows].sort((a, b) =>
      covered[a].coverEnd! < covered[b].coverEnd!
        ? -1
        : covered[a].coverEnd! > covered[b].coverEnd!
          ? 1
          : a - b
    )
    this.ends = this.rows.map((i) => covered[i].coverEnd!)
    this.rows.forEach((row, k) => this.slot.set(row, k))
    this.bits = new Uint32Array((this.rows.length >> 5) + 1)
    this.words = new Uint32Array((this.bits.length >> 5) + 1)
  }

  add(row: number) {
    const k = this.slot.get(row)!
    this.bits[k >> 5] |= 1 << (k & 31)
    this.words[k >> 10] |= 1 << ((k >> 5) & 31)
  }

  take(row: number) {
    const k = this.slot.get(row)!
    const w = k >> 5
    this.bits[w] &= ~(1 << (k & 31))
    if (this.bits[w] === 0) this.words[w >> 5] &= ~(1 << (w & 31))
  }

  /** The first available row ending within [from, to], if any. */
  first(from: string, to: string): number | undefined {
    const k = this.next(lowerBound(this.ends, from))
    return k !== -1 && this.ends[k] <= to ? this.rows[k] : undefined
  }

  /** The first available slot at or after k, or -1. */
  private next(k: number): number {
    const w = k >> 5
    if (w >= this.bits.length) return -1
    const here = this.bits[w] & fromBit(k & 31)
    if (here !== 0) return (w << 5) + lowestBit(here)
    let s = (w + 1) >> 5
    if (s >= this.words.length) return -1
    let summary = this.words[s] & fromBit((w + 1) & 31)
    for (;;) {
      if (summary !== 0) {
        const word = (s << 5) + lowestBit(summary)
        return (word << 5) + lowestBit(this.bits[word])
      }
      if (++s >= this.words.length) return -1
      summary = this.words[s]
    }
  }
}

/** A mask of bits `bit` and above. */
const fromBit = (bit: number) => ~((1 << bit) - 1)
/** Position of the lowest set bit of a non-zero word. */
const lowestBit = (word: number) => 31 - Math.clz32(word & -word)

/** First index whose value is at least `value` (sorted ascending). */
function lowerBound(sorted: string[], value: string): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid] < value) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** First index whose value is greater than `value` (sorted ascending). */
function upperBound(sorted: string[], value: string): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid] <= value) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** A renewal that was recorded: `next` continued `previous`. */
export type RenewedLink = {
  /** The payment whose period was renewed; its renewal was due on `dueOn`. */
  previous: LedgerRow
  dueOn: IsoDate
  next: LedgerRow
}

/**
 * The renewals of an account that were recorded, by the same chain rule
 * the Overview uses: the renewal that was due on `dueOn` is the one that
 * `next` fulfilled. A calendar keeps it on its day instead of letting it
 * vanish when the payment is recorded.
 */
export function renewedLinks(
  accountId: string,
  rows: LedgerRow[],
  graceDays: number = DEFAULT_GRACE_DAYS
): RenewedLink[] {
  const effective = rows.filter((r) => r.accountId === accountId && r.inEffect)
  const refunded = fullyRefundedIds(effective)
  const covered = coveredRows(
    effective.filter((r) => r.kind === "subscription" && !refunded.has(r.id))
  )
  return [...renewalSuccessors(covered, graceDays)].map(([previous, next]) => ({
    previous,
    dueOn: previous.coverEnd!,
    next,
  }))
}

type PlanCluster = {
  planId: string | null
  start: IsoDate
  end: IsoDate
  members: LedgerRow[]
}

/**
 * Coverage on one plan that is continuous (within `gap` days) or overlaps,
 * merged: each period joins the latest cluster of its plan that reaches
 * it. Periods come by start, so a cluster that ends too early for one
 * period ends too early for every later one and is never looked at again.
 */
export function planClusters(covered: LedgerRow[], gap: number): PlanCluster[] {
  const clusters: PlanCluster[] = []
  if (covered.length === 0) return clusters
  const open = new Map<string | null, PlanCluster[]>()
  for (const r of covered) {
    const reach = addDays(r.coverStart!, -gap)
    const own = open.get(r.planId) ?? []
    open.set(r.planId, own)
    while (own.length && own[own.length - 1].end < reach) own.pop()
    const target = own.at(-1)
    if (target) {
      if (r.coverEnd! > target.end) target.end = r.coverEnd!
      target.members.push(r)
    } else {
      const cluster = {
        planId: r.planId,
        start: r.coverStart!,
        end: r.coverEnd!,
        members: [r],
      }
      clusters.push(cluster)
      own.push(cluster)
    }
  }
  return clusters
}

export function summarizeAccount(
  account: Account,
  rows: LedgerRow[],
  plans: Map<string, Plan>,
  asOf: IsoDate,
  convertNow: (amountMinor: number, currency: CurrencyCode) => number | null,
  graceDays: number = DEFAULT_GRACE_DAYS
): AccountSummary {
  // A renewal paid within the grace window continues the subscription; with
  // no grace, periods must touch.
  const gap = graceDays
  const own: LedgerRow[] = []
  for (const r of rows) if (r.accountId === account.id) own.push(r)
  if (own.length > 1)
    own.sort((a, b) => (a.paidOn < b.paidOn ? -1 : a.paidOn > b.paidOn ? 1 : 0))
  // What took effect buys periods and sets prices; what counts is spending.
  // They differ by the charges paid from the service's balance.
  const effective: LedgerRow[] = []
  const subs: LedgerRow[] = []
  let total = 0
  let incomplete = false
  let hasRefunds = false
  let hasBalanceActivity = false
  for (const r of own) {
    if (!r.inEffect) continue
    effective.push(r)
    if (r.counts) {
      if (r.reportingMinor === null) incomplete = true
      else total += r.kind === "refund" ? -r.reportingMinor : r.reportingMinor
    }
    if (r.kind === "subscription") subs.push(r)
    else if (r.kind === "refund") hasRefunds = true
    else if (r.kind === "top_up") hasBalanceActivity = true
    if (r.fromBalance) hasBalanceActivity = true
  }

  if (subs.length === 0) {
    const status: AccountStatus = account.banned
      ? "banned"
      : own.length === 0 || effective.length === 0
        ? "empty"
        : "one_time"
    return {
      accountId: account.id,
      serviceId: account.serviceId,
      status,
      currentPlanId: null,
      firstPaidOn: effective[0]?.paidOn ?? null,
      lastPaidOn: effective[effective.length - 1]?.paidOn ?? null,
      coveredUntil: null,
      nextDueOn: null,
      renewals: [],
      lastCharge: null,
      totalReportingMinor: total,
      incomplete,
      paymentCount: effective.length,
      balance: hasBalanceActivity ? serviceBalance(effective) : [],
      monthlyReportingMinor: null,
      segments: [],
      changes: [],
    }
  }

  // Plan segments: merge continuous or overlapping coverage on the same plan.
  // Subscriptions refunded in full give no coverage and never renew.
  const covered = hasRefunds
    ? (() => {
        const refunded = fullyRefundedIds(effective)
        return coveredRows(subs.filter((r) => !refunded.has(r.id)))
      })()
    : coveredRows(subs)

  const lastSub = subs[subs.length - 1] ?? null

  if (covered.length <= 1) {
    const r = covered[0] ?? null
    if (!r) {
      const status: AccountStatus = account.banned
        ? "banned"
        : account.renewal === "off"
          ? "ended"
          : "expired"
      return {
        accountId: account.id,
        serviceId: account.serviceId,
        status,
        currentPlanId: null,
        firstPaidOn: effective[0]?.paidOn ?? null,
        lastPaidOn: effective[effective.length - 1]?.paidOn ?? null,
        coveredUntil: null,
        nextDueOn: null,
        renewals: [],
        lastCharge: lastSub
          ? { amountMinor: lastSub.amountMinor, currency: lastSub.currency }
          : null,
        totalReportingMinor: total,
        incomplete,
        paymentCount: effective.length,
        balance: hasBalanceActivity ? serviceBalance(effective) : [],
        monthlyReportingMinor: null,
        segments: [],
        changes: [],
      }
    }
    const start = r.coverStart!
    const end = r.coverEnd!
    const coversNow = start <= asOf && end > asOf
    const inGrace =
      graceDays > 0 && end <= asOf && addDays(end, graceDays) > asOf
    const hasChain = end >= asOf || inGrace
    let status: AccountStatus
    if (account.banned) status = "banned"
    else if (coversNow) {
      status =
        account.renewal !== "off" && diffDays(asOf, end) <= DUE_SOON_DAYS
          ? "due_soon"
          : "active"
    } else if (account.renewal !== "off" && inGrace) status = "grace"
    else if (end > asOf) status = "scheduled"
    else status = account.renewal === "off" ? "ended" : "expired"

    const live = isLive(status)
    const renewing = account.renewal !== "off" && !account.banned
    let monthly: number | null = null
    const renewals: Renewal[] = []
    if (renewing) {
      if (live) monthly = 0
      if (hasChain) {
        renewals.push({
          paymentId: r.id,
          dueOn: end,
          amountMinor: r.amountMinor,
          currency: r.currency,
          planId: r.planId,
        })
        if (live && (coversNow || inGrace)) {
          const price = convertNow(r.amountMinor, r.currency)
          const months =
            r.periodStart && r.periodEnd && r.periodStart < r.periodEnd
              ? periodInMonths(r.periodStart, r.periodEnd)
              : intervalInMonths(account.intervalUnit, account.intervalCount)
          monthly = price === null ? null : Math.round(price / months)
        }
      }
    }
    return {
      accountId: account.id,
      serviceId: account.serviceId,
      status,
      currentPlanId: r.planId,
      firstPaidOn: effective[0]?.paidOn ?? null,
      lastPaidOn: effective[effective.length - 1]?.paidOn ?? null,
      coveredUntil: end,
      nextDueOn: renewals[0]?.dueOn ?? null,
      renewals,
      lastCharge: lastSub
        ? { amountMinor: lastSub.amountMinor, currency: lastSub.currency }
        : null,
      totalReportingMinor: total,
      incomplete,
      paymentCount: effective.length,
      balance: hasBalanceActivity ? serviceBalance(effective) : [],
      monthlyReportingMinor: monthly,
      segments: [
        {
          planId: r.planId,
          start,
          end,
          seats: Math.max(r.seats, 1),
          payments: 1,
        },
      ],
      changes: [],
    }
  }

  const clusters = planClusters(covered, gap)
  const segments: PlanSegment[] = clusters.map((c) => ({
    planId: c.planId,
    start: c.start,
    end: c.end,
    seats: maxConcurrentSeats(c.members),
    payments: c.members.length,
  }))

  const changes: PlanChange[] = []
  for (let i = 1; i < segments.length; i++) {
    const prev = segments[i - 1]
    const next = segments[i]
    if (prev.planId === next.planId) continue
    const a = rankOf(plans, prev.planId)
    const b = rankOf(plans, next.planId)
    changes.push({
      on: next.start,
      fromPlanId: prev.planId,
      toPlanId: next.planId,
      direction:
        a !== null && b !== null && a !== b
          ? b > a
            ? "upgrade"
            : "downgrade"
          : "switch",
    })
  }

  const coveredUntil = covered.reduce<IsoDate | null>(
    (max, r) => (max === null || r.coverEnd! > max ? r.coverEnd! : max),
    null
  )

  const successor = renewalSuccessors(covered, gap)
  const coversNow = (r: LedgerRow) =>
    r.coverStart! <= asOf && r.coverEnd! > asOf
  const predecessor = new Map<LedgerRow, LedgerRow>()
  for (const [prev, next] of successor) predecessor.set(next, prev)
  // Unrenewed tails of every chain, including ones that ended within the
  // grace window (an overdue renewal). A chain is running when any link
  // covers today; `now` is that link, whose price is today's cost.
  const inGrace = (end: IsoDate) =>
    graceDays > 0 && end <= asOf && addDays(end, graceDays) > asOf
  // A tail that ends today is due today even without a grace window: it
  // stays an upcoming renewal for the day (it covers nothing, so the
  // status does not change).
  const chains = covered
    .filter(
      (r) => !successor.has(r) && (r.coverEnd! >= asOf || inGrace(r.coverEnd!))
    )
    .map((tail) => {
      // `lapsed` is a link that ended within grace while the next one has
      // not started (overdue, or a prepaid period that begins later).
      let link: LedgerRow | undefined = tail
      let now: LedgerRow | null = null
      let lapsed: LedgerRow | null = null
      while (link) {
        if (coversNow(link)) {
          now = link
          break
        }
        if (!lapsed && inGrace(link.coverEnd!)) lapsed = link
        link = predecessor.get(link)
      }
      return { tail, now, lapsed: now ? null : lapsed }
    })
  const current =
    covered
      .filter(coversNow)
      .reduce<LedgerRow | null>(
        (a, b) => (!a || b.coverStart! > a.coverStart! ? b : a),
        null
      ) ??
    covered.reduce<LedgerRow | null>(
      (a, b) => (!a || b.coverStart! >= a.coverStart! ? b : a),
      null
    )

  let status: AccountStatus
  if (account.banned) status = "banned"
  else if (own.length === 0) status = "empty"
  else if (subs.length === 0) status = effective.length ? "one_time" : "empty"
  else if (covered.some(coversNow)) {
    const firstDue = chains
      .filter((c) => c.now)
      .reduce<IsoDate | null>(
        (m, c) => (m === null || c.tail.coverEnd! < m ? c.tail.coverEnd! : m),
        null
      )
    status =
      account.renewal !== "off" &&
      firstDue &&
      diffDays(asOf, firstDue) <= DUE_SOON_DAYS
        ? "due_soon"
        : "active"
  } else if (account.renewal !== "off" && chains.some((c) => c.lapsed))
    status = "grace"
  // Paid for, but the coverage has not started yet.
  else if (coveredUntil && coveredUntil > asOf) status = "scheduled"
  else status = account.renewal === "off" ? "ended" : "expired"

  const live = isLive(status)
  const renewing = account.renewal !== "off" && !account.banned
  let monthly: number | null = null
  const renewals: Renewal[] = []
  if (renewing) {
    // Upcoming renewals include prepaid chains that start later; the
    // run-rate only counts chains that are running today.
    if (live) monthly = 0
    for (const { tail, now, lapsed } of chains) {
      renewals.push({
        paymentId: tail.id,
        dueOn: tail.coverEnd!,
        amountMinor: tail.amountMinor,
        currency: tail.currency,
        planId: tail.planId,
      })
      // A seat in its grace window still counts at its last price.
      const r = now ?? lapsed
      if (!live || !r) continue
      const price = convertNow(r.amountMinor, r.currency)
      // A stored period that ends before it starts says nothing of length.
      const months =
        r.periodStart && r.periodEnd && r.periodStart < r.periodEnd
          ? periodInMonths(r.periodStart, r.periodEnd)
          : intervalInMonths(account.intervalUnit, account.intervalCount)
      if (price === null) monthly = null
      else if (monthly !== null) monthly += Math.round(price / months)
    }
    renewals.sort((a, b) =>
      a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0
    )
  }

  return {
    accountId: account.id,
    serviceId: account.serviceId,
    status,
    currentPlanId: current?.planId ?? null,
    firstPaidOn: effective[0]?.paidOn ?? null,
    lastPaidOn: effective[effective.length - 1]?.paidOn ?? null,
    coveredUntil,
    nextDueOn: renewals[0]?.dueOn ?? null,
    renewals,
    lastCharge: lastSub
      ? { amountMinor: lastSub.amountMinor, currency: lastSub.currency }
      : null,
    totalReportingMinor: total,
    incomplete,
    paymentCount: effective.length,
    balance: hasBalanceActivity ? serviceBalance(effective) : [],
    monthlyReportingMinor: monthly,
    segments,
    changes,
  }
}

export function buildOverview(input: {
  services: Service[]
  accounts: Account[]
  ledger: LedgerRow[]
  summaries: AccountSummary[]
  reportingCurrency: CurrencyCode
  asOf: IsoDate
  convertNow: (amountMinor: number, currency: CurrencyCode) => number | null
}): Overview {
  const { ledger, summaries, asOf } = input
  const counted = ledger.filter((r) => r.counts)
  const accountService = new Map(input.accounts.map((a) => [a.id, a.serviceId]))

  const thisMonth = monthKey(asOf)
  const lastMonth = monthKey(addDays(`${thisMonth}-01`, -1))
  const yearPrefix = asOf.slice(0, 4)
  const firstMonthOf12 = monthKey(addMonths(`${thisMonth}-01`, -11))

  const kpis = {
    thisMonthMinor: 0,
    lastMonthMinor: 0,
    yearToDateMinor: 0,
    last12MonthsMinor: 0,
    allTimeMinor: 0,
    monthlyRunRateMinor: 0,
    activeAccounts: 0,
    activeServices: 0,
    dueNext30DaysMinor: 0,
  }

  const monthlyMap = new Map<string, MonthlyPoint>()
  const serviceTotals = new Map<string, ServiceTotal>()
  let incompleteCount = 0
  let firstDay: IsoDate | null = null

  for (const r of counted) {
    if (r.reportingMinor === null) {
      incompleteCount += 1
      continue
    }
    const value = signedAmount({ kind: r.kind, amountMinor: r.reportingMinor })
    const m = monthKey(r.paidOn)
    const serviceId = accountService.get(r.accountId) ?? "unknown"
    if (!firstDay || r.paidOn < firstDay) firstDay = r.paidOn
    kpis.allTimeMinor += value
    if (m === lastMonth) kpis.lastMonthMinor += value
    // Current-month and year-to-date KPIs agree with the monthly chart:
    // every payment in this calendar month counts toward both.
    if (m === thisMonth) kpis.thisMonthMinor += value
    if (r.paidOn.startsWith(yearPrefix) && m <= thisMonth)
      kpis.yearToDateMinor += value
    if (m >= firstMonthOf12 && m <= thisMonth) kpis.last12MonthsMinor += value

    const point = monthlyMap.get(m) ?? {
      month: m,
      totalMinor: 0,
      byService: {},
    }
    point.totalMinor += value
    point.byService[serviceId] = (point.byService[serviceId] ?? 0) + value
    monthlyMap.set(m, point)

    const st = serviceTotals.get(serviceId) ?? {
      serviceId,
      totalMinor: 0,
      share: 0,
      paymentCount: 0,
      activeAccounts: 0,
    }
    st.totalMinor += value
    st.paymentCount += 1
    serviceTotals.set(serviceId, st)
  }

  const chartStart =
    firstDay && firstDay < "1900-01-01" ? "1900-01-01" : firstDay
  const monthly: MonthlyPoint[] = chartStart
    ? monthRange(chartStart, asOf).map(
        (m) => monthlyMap.get(m) ?? { month: m, totalMinor: 0, byService: {} }
      )
    : []

  const activeServiceIds = new Set<string>()
  const upcoming: Overview["upcoming"] = []
  const horizon = addDays(asOf, 30)
  for (const s of summaries) {
    const live = isLive(s.status)
    if (live) {
      kpis.activeAccounts += 1
      activeServiceIds.add(s.serviceId)
      // A service paid only in currencies without a rate still runs.
      let st = serviceTotals.get(s.serviceId)
      if (!st)
        serviceTotals.set(
          s.serviceId,
          (st = {
            serviceId: s.serviceId,
            totalMinor: 0,
            share: 0,
            paymentCount: 0,
            activeAccounts: 0,
          })
        )
      st.activeAccounts += 1
      if (s.monthlyReportingMinor)
        kpis.monthlyRunRateMinor += s.monthlyReportingMinor
    }
    for (const r of s.renewals) {
      if (r.dueOn > horizon) continue
      const reportingMinor = input.convertNow(r.amountMinor, r.currency)
      upcoming.push({
        accountId: s.accountId,
        paymentId: r.paymentId,
        serviceId: s.serviceId,
        dueOn: r.dueOn,
        amountMinor: r.amountMinor,
        currency: r.currency,
        reportingMinor,
      })
      if (reportingMinor) kpis.dueNext30DaysMinor += reportingMinor
    }
  }
  kpis.activeServices = activeServiceIds.size
  upcoming.sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0))

  // Shares of what was spent: a service refunded more than it cost has
  // none, and the rest still add up to one.
  const spent = [...serviceTotals.values()].reduce(
    (sum, s) => sum + Math.max(s.totalMinor, 0),
    0
  )
  const services = [...serviceTotals.values()]
    .map((s) => ({
      ...s,
      share: spent > 0 && s.totalMinor > 0 ? s.totalMinor / spent : 0,
    }))
    .sort((a, b) => b.totalMinor - a.totalMinor)

  return {
    reportingCurrency: input.reportingCurrency,
    asOf,
    incompleteCount,
    kpis,
    monthly,
    services,
    upcoming,
  }
}

/**
 * Payments whose paid refunds cover their full amount (in the recorded
 * currency, or in the merchant's face currency when the card was charged
 * in another). A fully refunded subscription no longer covers its period.
 */
export function fullyRefundedIds(rows: readonly Payment[]): Set<string> {
  let anyRefund = false
  for (const r of rows) {
    if (r.kind === "refund" && r.refundOfId && inEffect(r)) {
      anyRefund = true
      break
    }
  }
  if (!anyRefund) return new Set()
  const byId = new Map(rows.map((r) => [r.id, r]))
  const inAmount = new Map<string, number>()
  const inFace = new Map<string, number>()
  for (const r of rows) {
    if (r.kind !== "refund" || !r.refundOfId || !inEffect(r)) continue
    const target = byId.get(r.refundOfId)
    if (!target) continue
    if (r.currency === target.currency)
      inAmount.set(target.id, (inAmount.get(target.id) ?? 0) + r.amountMinor)
    if (target.faceCurrency) {
      const face =
        r.faceCurrency === target.faceCurrency
          ? r.faceAmountMinor
          : r.currency === target.faceCurrency
            ? r.amountMinor
            : null
      if (face != null)
        inFace.set(target.id, (inFace.get(target.id) ?? 0) + face)
    }
  }
  const out = new Set<string>()
  for (const p of rows) {
    if (
      (p.amountMinor > 0 && (inAmount.get(p.id) ?? 0) >= p.amountMinor) ||
      (p.faceAmountMinor != null &&
        p.faceAmountMinor > 0 &&
        (inFace.get(p.id) ?? 0) >= p.faceAmountMinor)
    )
      out.add(p.id)
  }
  return out
}

/**
 * Credit kept at the service, per currency, since a balance held in dollars
 * cannot be told in roubles without a rate it never had.
 *
 * A top-up adds what the service credited: its credit when the service kept
 * part of the charge, else its face value when bought in another currency,
 * else its amount. Charges paid from the balance take theirs; a refund
 * returned to the balance adds back. A refund of a top-up to the card takes
 * back the same share of that credit as the share of the charge it returns
 * (all of it at most), so a refunded $12.92 that credited $10 removes $10.
 */
function serviceBalance(
  rows: LedgerRow[]
): { currency: CurrencyCode; amountMinor: number }[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const sums = new Map<CurrencyCode, number>()
  const add = (currency: CurrencyCode, amount: number) =>
    sums.set(currency, (sums.get(currency) ?? 0) + amount)
  const money = (r: LedgerRow) => ({
    currency: r.faceCurrency ?? r.currency,
    amountMinor: r.faceAmountMinor ?? r.amountMinor,
  })
  // Refunds of one top-up add up before its credit is taken back, so
  // parts that make the whole return all of it, never more.
  const returned = new Map<string, number>()
  let used = false
  for (const r of rows) {
    if (r.kind === "top_up") {
      used = true
      const credit = topUpCredit(r)
      add(credit.currency, credit.amountMinor)
    } else if (r.fromBalance) {
      used = true
      const m = money(r)
      add(m.currency, r.kind === "refund" ? m.amountMinor : -m.amountMinor)
    } else if (r.kind === "refund" && r.refundOfId) {
      const topUp = byId.get(r.refundOfId)
      if (topUp?.kind !== "top_up") continue
      const share = refundShare(r, topUp)
      if (share === null) {
        // Nothing to compare it with: it takes back what it says it returns.
        const m = money(r)
        add(m.currency, -m.amountMinor)
      } else returned.set(topUp.id, (returned.get(topUp.id) ?? 0) + share)
    }
  }
  for (const [id, share] of returned) {
    const credit = topUpCredit(byId.get(id)!)
    add(credit.currency, -Math.round(credit.amountMinor * Math.min(share, 1)))
  }
  if (!used) return []
  return [...sums]
    .map(([currency, amountMinor]) => ({ currency, amountMinor }))
    .sort((a, b) => (a.currency < b.currency ? -1 : 1))
}

/** What a top-up added to the service's balance. */
export function topUpCredit(
  r: Pick<
    Payment,
    | "amountMinor"
    | "currency"
    | "faceAmountMinor"
    | "faceCurrency"
    | "creditAmountMinor"
    | "creditCurrency"
  >
): { currency: CurrencyCode; amountMinor: number } {
  if (r.creditAmountMinor != null && r.creditCurrency)
    return { currency: r.creditCurrency, amountMinor: r.creditAmountMinor }
  if (r.faceAmountMinor != null && r.faceCurrency)
    return { currency: r.faceCurrency, amountMinor: r.faceAmountMinor }
  return { currency: r.currency, amountMinor: r.amountMinor }
}

/**
 * The share of a top-up's charge a refund returns, compared in a currency
 * both carry: the price's first, since a card in another currency returns
 * it at that day's rate; else the card's. Null when they share none.
 */
function refundShare(refund: LedgerRow, topUp: LedgerRow): number | null {
  const sides = (r: LedgerRow) =>
    [
      ...(r.faceCurrency && r.faceAmountMinor != null
        ? [[r.faceCurrency, r.faceAmountMinor]]
        : []),
      [r.currency, r.amountMinor],
    ] as [CurrencyCode, number][]
  for (const [currency, paid] of sides(topUp)) {
    if (paid <= 0) continue
    const back = sides(refund).find(([c]) => c === currency)
    if (back) return back[1] / paid
  }
  return null
}

/** Peak number of seats paid for at the same time within a group of payments. */
export function maxConcurrentSeats(rows: LedgerRow[]): number {
  if (rows.length === 0) return 1
  if (rows.length === 1)
    return rows[0].coverStart! < rows[0].coverEnd!
      ? Math.max(rows[0].seats, 1)
      : 1
  const starts = rows.map((r) => r.coverStart!).sort()
  const events: [IsoDate, number][] = []
  for (const r of rows) {
    // A renewal paid shortly before expiry replaces the seat, not adds one:
    // the seat ends where the first such renewal starts.
    const opens = addDays(r.coverEnd!, -RENEWAL_WINDOW_DAYS)
    const next =
      starts[
        opens > r.coverStart!
          ? lowerBound(starts, opens)
          : upperBound(starts, r.coverStart!)
      ]
    const end = next !== undefined && next < r.coverEnd! ? next : r.coverEnd!
    events.push([r.coverStart!, r.seats])
    events.push([end, -r.seats])
  }
  // Ends sort before starts on the same day: a renewal is not an extra seat.
  events.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]))
  let current = 0
  let peak = 0
  for (const [, delta] of events) {
    current += delta
    peak = Math.max(peak, current)
  }
  return Math.max(peak, 1)
}

/** Calendar months when the period is a whole number of them, else by days. */
function periodInMonths(start: IsoDate, end: IsoDate): number {
  const months = wholeMonthsBetween(start, end)
  if (months !== null) return months
  // At least a day: a one-day pass is a thirtieth of a month, not a tenth.
  return Math.max(diffDays(start, end), 1) / AVG_DAYS_PER_MONTH
}
