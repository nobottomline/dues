import type { AccountSummary, LedgerRow, Overview } from "./analytics"
import type { PaymentKind } from "./domain"

/**
 * What the app reads about subscriptions, without the payments themselves:
 * a ledger of any size loads the same few hundred kilobytes. Payments come
 * in pages (PaymentsPage) and by id.
 */
export type LedgerSummary = {
  reportingCurrency: string
  asOf: string
  summaries: AccountSummary[]
  overview: Overview
  /** Every payment record, counted or not (an empty ledger has none). */
  paymentCount: number
  /** The latest records, newest first, as the Overview lists them. */
  recent: LedgerRow[]
  /** Channels used so far, most recent first. */
  channels: string[]
  /** Currencies payments were made in. */
  currencies: string[]
  /** Counted totals per payment method (`null`: no method recorded). */
  methods: MethodTotal[]
  /** What the payment form fills in for an account, by account id. */
  hints: Record<string, AccountHints>
  /**
   * Who pays each upcoming renewal back, by the id of the payment being
   * renewed: that payment's payer, otherwise the account's default, unless
   * that payer funds the budget the renewal will count toward on its day.
   */
  payers: Record<string, string>
  /** Compact 14-day upcoming renewal summary (populated on `?scope=overview`). */
  soonRenewals?: {
    count: number
    /** When all 14-day renewals share one currency, that currency; else null. */
    currency: string | null
    /** Sum in `currency` when all share one currency, else 0. */
    nativeMinor: number
    /** Sum in `reportingCurrency`. */
    reportingMinor: number
    /** True if any 14-day renewal lacks a reporting rate. */
    hasUnpriced: boolean
  }
}

/**
 * An account's hints. Ids come from imports too, so an id like
 * "constructor" must never read an inherited property.
 */
export function hintOf(
  summary: Pick<LedgerSummary, "hints">,
  accountId: string
): AccountHints | undefined {
  return Object.hasOwn(summary.hints, accountId)
    ? summary.hints[accountId]
    : undefined
}

export type MethodTotal = {
  methodId: string | null
  /** In the reporting currency: this calendar month, and all time. */
  monthMinor: number
  allMinor: number
  count: number
}

export type AccountHints = {
  /** The payment a renewal continues: the period that ends last. */
  renewFrom: string | null
  /** The latest paid record of each kind: what a new one starts from. */
  byKind: Partial<
    Record<
      PaymentKind,
      {
        planId: string | null
        amountMinor: number
        currency: string
        /** The merchant's price when the card was charged in another currency. */
        faceAmountMinor?: number | null
        faceCurrency?: string | null
        /** A top-up's credit when the service kept part of the charge. */
        creditAmountMinor?: number | null
        creditCurrency?: string | null
        channel: string | null
        /** Paid from the service's balance, not by card. */
        fromBalance?: boolean
      }
    >
  >
  /** How the latest paid record was paid, who pays it back, its budget. */
  methodId: string | null
  reimburseById: string | null
  budgetId: string | null
  offBudget: boolean
}

export type PaymentsView = "all" | "review" | "excluded"

export type PaymentsFilter = {
  q?: string
  service?: string
  account?: string
  kind?: PaymentKind
  view?: PaymentsView
  /** Paid records that a refund can point at (not refunds themselves). */
  refundable?: boolean
}

export type PaymentsMonth = {
  month: string
  count: number
  /** Counted records in the reporting currency; refunds subtract. */
  totalMinor: number
  /** Set by the app after a write, until the list is read again. */
  outdated?: boolean
}

export type PaymentsPage = {
  /** The reporting currency the items' converted amounts are in. */
  currency: string
  items: LedgerRow[]
  /** Pass back as `cursor` for the next page; null on the last one. */
  next: string | null
  /** Records matching the filter. */
  total: number
  /** Every month of the matching records (first page only). */
  months?: PaymentsMonth[]
}

/**
 * A record to look at again: a subscription without a plan, one that
 * counts but has no rate for its day, or one recorded in another currency
 * than the card it was paid with.
 */
export function needsReview(r: LedgerRow): boolean {
  return (
    (r.kind === "subscription" && !r.planId && r.status === "paid") ||
    (r.counts && r.reportingMinor === null) ||
    !!r.offCard
  )
}

/** A counted record's effect on totals in the reporting currency. */
export function countedReporting(r: LedgerRow): number | null {
  if (!r.counts || r.reportingMinor === null) return null
  return r.kind === "refund" ? -r.reportingMinor : r.reportingMinor
}
