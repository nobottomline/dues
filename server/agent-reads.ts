import {
  DUE_SOON_DAYS,
  type AccountStatus,
  type AccountSummary,
  type LedgerRow,
  type Overview,
} from "../shared/analytics"
import { addDays, type IsoDate } from "../shared/dates"
import type { Account, Plan, RenewalMode, Service } from "../shared/domain"
import { needsReview } from "../shared/ledger-reads"
import { minorDigits, toExactDecimal } from "../shared/money"

/**
 * Money as agents read it: the exact decimal first, the currency, and the
 * integer it comes from. Shaped like Shopify's MoneyV2 (`amount` is a
 * decimal string), with `amountMinor` kept for writes that take it.
 */
export type AgentMoney = {
  /** Exact decimal in the currency's own unit: "5000.00" RUB, "1049" JPY. */
  amount: string
  currency: string
  /** The same amount in minor units (cents, kopecks; JPY has none). */
  amountMinor: number
}

export const agentMoney = (minor: number, currency: string): AgentMoney => ({
  amount: toExactDecimal(minor, currency),
  currency,
  amountMinor: minor,
})

/**
 * Plain meanings of every account status, so an agent can say them to a
 * person. The response carries the entries for the statuses it returns.
 */
export const STATUS_MEANINGS: Record<AccountStatus, string> = {
  active: "Paid for today; renews or ends at the end of its period.",
  due_soon: `Paid for today; the next charge is due within ${DUE_SOON_DAYS} days.`,
  grace:
    "The paid period ended and the renewal is not recorded yet, but the service's grace days have not run out: overdue, not lost.",
  scheduled: "Paid for, but the paid period starts later.",
  expired:
    "The paid period ended and no renewal was recorded: lapsed, though it was meant to renew.",
  ended: "The paid period ended and renewal is switched off: cancelled.",
  one_time: "Only one-off purchases or top-ups, no recurring periods.",
  empty: "No payment in effect yet (none recorded, or all void).",
  banned:
    "The service blocked the account; access ended on the day of the ban.",
}

export const ATTENTION_MEANINGS = {
  overdue:
    "A renewal is past due (grace status): record the payment if it was made.",
  due_soon: `The next charge is due within ${DUE_SOON_DAYS} days.`,
  no_rate:
    "No exchange rate for the reporting currency, so `monthly` is unknown.",
  needs_review:
    "Some payments need a look (no plan, no rate, or recorded in another currency than their card): list_payments with account and view=review.",
  archived: "The account is archived in the app but still has paid time.",
} as const

export type AttentionCode = keyof typeof ATTENTION_MEANINGS

export const RENEWAL_MEANINGS: Record<RenewalMode, string> = {
  auto: "charged automatically",
  manual: "paid by hand each period",
  off: "will not renew",
}

/** Statuses `include=current` returns: still paid for, or paid ahead. */
const CURRENT: ReadonlySet<AccountStatus> = new Set([
  "active",
  "due_soon",
  "grace",
  "scheduled",
])

export type AgentSubscription = {
  service: string
  serviceId: string
  /** The account's label (a login, an e-mail, "Family"). */
  account: string
  accountId: string
  plan: string | null
  planId: string | null
  status: AccountStatus
  renewal: RenewalMode
  /** Billing period: "1 month", "3 months", "1 year". */
  interval: string
  /** Paid through this day (exclusive end: the day the next charge falls). */
  coveredUntil: IsoDate | null
  /** The next charge, at the price last paid. */
  nextCharge: (AgentMoney & { dueOn: IsoDate }) | null
  /** Further renewals of other seats or prepaid chains, soonest first. */
  moreCharges?: (AgentMoney & { dueOn: IsoDate })[]
  /** The latest charge of a period, whatever the status. */
  lastCharge: AgentMoney | null
  lastPaidOn: IsoDate | null
  /** Credit left at the service (prepaid top-ups), when it has any. */
  balance?: AgentMoney[]
  /** Monthly equivalent in the reporting currency; null when not running or no rate. */
  monthly: AgentMoney | null
  attention: AttentionCode[]
}

export type AgentSubscriptions = {
  asOf: IsoDate
  reportingCurrency: string
  include: "current" | "all"
  totals: {
    /** Monthly equivalent of the rows returned, in the reporting currency. */
    monthly: AgentMoney
    /** True when some row has no rate, so `monthly` leaves it out. */
    monthlyIncomplete: boolean
    /** Renewals due from today through 30 days, in the reporting currency. */
    dueNext30Days: AgentMoney
    /** True when a renewal in that window has no rate and is left out. */
    dueNext30DaysIncomplete: boolean
    /** Renewals already past due (grace), in the reporting currency. */
    overdue: AgentMoney
    overdueIncomplete: boolean
  }
  /** How many accounts have each status, returned or not. */
  counts: Partial<Record<AccountStatus, number>>
  subscriptions: AgentSubscription[]
  /** What the statuses and attention codes in this answer mean. */
  legend: Record<string, string>
}

/** Every account's row, built once per ledger revision. */
export type SubscriptionRows = {
  asOf: IsoDate
  reportingCurrency: string
  due: { minor: number; incomplete: boolean }
  overdue: { minor: number; incomplete: boolean }
  rows: AgentSubscription[]
}

const intervalText = (account: Account) =>
  `${account.intervalCount} ${account.intervalUnit}${account.intervalCount === 1 ? "" : "s"}`

export function subscriptionRows(input: {
  asOf: IsoDate
  reportingCurrency: string
  overview: Overview
  summaries: AccountSummary[]
  accounts: Map<string, Account>
  services: Map<string, Service>
  plans: Map<string, Plan>
  rowsByAccount: Map<string, LedgerRow[]>
}): SubscriptionRows {
  const { asOf, reportingCurrency, services, plans } = input
  const soon = addDays(asOf, DUE_SOON_DAYS)
  const rows: AgentSubscription[] = []
  for (const s of input.summaries) {
    const account = input.accounts.get(s.accountId)
    if (!account) continue
    const service = services.get(s.serviceId)
    const [next, ...more] = s.renewals
    const charge = (r: (typeof s.renewals)[number]) => ({
      dueOn: r.dueOn,
      ...agentMoney(r.amountMinor, r.currency),
    })
    // Every renewal counts, not only the first: one seat can be overdue
    // while another renews next week.
    const attention: AttentionCode[] = []
    if (s.status === "grace" || s.renewals.some((r) => r.dueOn < asOf))
      attention.push("overdue")
    if (s.renewals.some((r) => r.dueOn >= asOf && r.dueOn <= soon))
      attention.push("due_soon")
    const live =
      s.status === "active" || s.status === "due_soon" || s.status === "grace"
    // A cancelled account still in its paid time has no monthly cost by
    // design (it will not renew); only a renewing one lacks a rate.
    if (live && account.renewal !== "off" && s.monthlyReportingMinor === null)
      attention.push("no_rate")
    if (input.rowsByAccount.get(s.accountId)?.some(needsReview))
      attention.push("needs_review")
    if (account.archivedAt && CURRENT.has(s.status)) attention.push("archived")
    const planId = s.currentPlanId
    rows.push({
      service: service?.name ?? s.serviceId,
      serviceId: s.serviceId,
      account: account.label,
      accountId: account.id,
      plan: planId ? (plans.get(planId)?.name ?? null) : null,
      planId,
      status: s.status,
      renewal: account.renewal,
      interval: intervalText(account),
      coveredUntil: s.coveredUntil,
      nextCharge: next ? charge(next) : null,
      ...(more.length ? { moreCharges: more.map(charge) } : {}),
      lastCharge: s.lastCharge
        ? agentMoney(s.lastCharge.amountMinor, s.lastCharge.currency)
        : null,
      lastPaidOn: s.lastPaidOn,
      ...(s.balance.length
        ? {
            balance: s.balance.map((b) =>
              agentMoney(b.amountMinor, b.currency)
            ),
          }
        : {}),
      monthly:
        s.monthlyReportingMinor === null
          ? null
          : agentMoney(s.monthlyReportingMinor, reportingCurrency),
      attention,
    })
  }
  // Soonest charge first, then the rest by name: the order a person checks.
  rows.sort((a, b) => {
    const da = a.nextCharge?.dueOn
    const db = b.nextCharge?.dueOn
    if (da !== db) return !da ? 1 : !db ? -1 : da < db ? -1 : 1
    return (
      a.service.localeCompare(b.service, "en") ||
      a.account.localeCompare(b.account, "en")
    )
  })
  // Charges ahead (today through 30 days) and charges already past due,
  // apart; a renewal without a rate makes its total incomplete instead of
  // being left out silently.
  let dueMinor = 0
  let dueIncomplete = false
  let overdueMinor = 0
  let overdueIncomplete = false
  for (const u of input.overview.upcoming) {
    const past = u.dueOn < asOf
    if (u.reportingMinor === null) {
      if (past) overdueIncomplete = true
      else dueIncomplete = true
    } else if (past) overdueMinor += u.reportingMinor
    else dueMinor += u.reportingMinor
  }
  return {
    asOf,
    reportingCurrency,
    due: { minor: dueMinor, incomplete: dueIncomplete },
    overdue: { minor: overdueMinor, incomplete: overdueIncomplete },
    rows,
  }
}

/** The answer of GET /subscriptions for one `include`. */
export function agentSubscriptions(
  all: SubscriptionRows,
  include: "current" | "all"
): AgentSubscriptions {
  const counts: Partial<Record<AccountStatus, number>> = {}
  for (const r of all.rows) counts[r.status] = (counts[r.status] ?? 0) + 1
  const subscriptions =
    include === "all"
      ? all.rows
      : all.rows.filter(
          (r) =>
            CURRENT.has(r.status) ||
            // Due today with no grace days: lapsed by the day's rule, but
            // the charge is still ahead of the person.
            (r.nextCharge !== null && r.nextCharge.dueOn >= all.asOf)
        )
  let monthly = 0
  let monthlyIncomplete = false
  const legend: Record<string, string> = {}
  for (const r of subscriptions) {
    if (r.monthly) monthly += r.monthly.amountMinor
    else if (r.attention.includes("no_rate")) monthlyIncomplete = true
    legend[`status.${r.status}`] ??= STATUS_MEANINGS[r.status]
    for (const code of r.attention)
      legend[`attention.${code}`] ??= ATTENTION_MEANINGS[code]
    legend[`renewal.${r.renewal}`] ??= RENEWAL_MEANINGS[r.renewal]
  }
  return {
    asOf: all.asOf,
    reportingCurrency: all.reportingCurrency,
    include,
    totals: {
      monthly: agentMoney(monthly, all.reportingCurrency),
      monthlyIncomplete,
      dueNext30Days: agentMoney(all.due.minor, all.reportingCurrency),
      dueNext30DaysIncomplete: all.due.incomplete,
      overdue: agentMoney(all.overdue.minor, all.reportingCurrency),
      overdueIncomplete: all.overdue.incomplete,
    },
    counts,
    subscriptions,
    legend,
  }
}

/**
 * Names for the ids a page of payments refers to (each account with its
 * service, each plan) and the decimals of its currencies: what turns ids
 * and minor units into something to say, without a second call.
 */
export function pageContext(
  items: readonly LedgerRow[],
  reportingCurrency: string,
  lookup: {
    accounts: Map<string, Account>
    services: Map<string, Service>
    plans: Map<string, Plan>
  }
) {
  const accounts: Record<
    string,
    { account: string; service: string | null; serviceId: string }
  > = Object.create(null)
  const plans: Record<string, string> = Object.create(null)
  const currencyDecimals: Record<string, number> = Object.create(null)
  currencyDecimals[reportingCurrency] = minorDigits(reportingCurrency)
  for (const r of items) {
    currencyDecimals[r.currency] ??= minorDigits(r.currency)
    if (r.faceCurrency)
      currencyDecimals[r.faceCurrency] ??= minorDigits(r.faceCurrency)
    if (r.creditCurrency)
      currencyDecimals[r.creditCurrency] ??= minorDigits(r.creditCurrency)
    const account = lookup.accounts.get(r.accountId)
    if (account && !(account.id in accounts))
      accounts[account.id] = {
        account: account.label,
        service: lookup.services.get(account.serviceId)?.name ?? null,
        serviceId: account.serviceId,
      }
    if (r.planId && !(r.planId in plans)) {
      const plan = lookup.plans.get(r.planId)
      if (plan) plans[plan.id] = plan.name
    }
  }
  return { names: { accounts, plans }, currencyDecimals }
}
