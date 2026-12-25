import { addDays, addInterval, diffDays, type IsoDate } from "./dates"
import type { Account, Payment } from "./domain"
import type { CurrencyCode } from "./money"
import { fullyRefundedIds } from "./analytics"

/**
 * Statement lines that look like a renewal nobody recorded.
 *
 * A line becomes a subscription charge by matching a payment in the ledger.
 * When the owner renews and forgets to record it, there is nothing to match,
 * and the bank's label ("digital goods") alone would file the charge under
 * everyday spending. A digital charge of about the usual price, around the
 * day a subscription ran out, is too likely a renewal for that: it waits
 * for the owner instead. It is a guess, so nothing is recorded and no
 * budget is chosen on it.
 */

/** How long before a period ends its renewal may be paid. */
export const RENEWAL_EARLY_DAYS = 7
/** How long after a period ended a renewal is still expected. */
export const RENEWAL_LATE_DAYS = 14
/**
 * How far a renewal's price may be from the last one, either way. Wide
 * enough for a move to the next plan and for resellers' prices.
 */
export const RENEWAL_PRICE_FACTOR = 2
/** Beyond this the price tells of another plan, not of a rate or a reseller. */
const SAME_PLAN_FACTOR = 1.25

/** A digital charge no payment, rule or decision of the owner explains. */
export type UnexplainedLine = {
  id: string
  occurredOn: IsoDate
  /** Money spent, positive. */
  amountMinor: number
  currency: CurrencyCode
  methodId: string | null
}

export type ProbableRenewal = {
  accountId: string
  /** The period it would renew. */
  paymentId: string
  /** The card the bank names on the line. */
  methodId: string | null
  /** Whether the price is close enough to the last one for the same plan. */
  samePlan: boolean
}

type RenewalAccount = Pick<
  Account,
  "id" | "intervalUnit" | "intervalCount" | "renewal" | "banned" | "archivedAt"
>

export function probableRenewals(input: {
  lines: UnexplainedLine[]
  accounts: Iterable<RenewalAccount>
  /** Subscription payments and refunds; others are ignored. */
  payments: Payment[]
  /** The currency a card is charged in, when known. */
  cardCurrency: (methodId: string) => CurrencyCode | null
  convert: (
    amountMinor: number,
    from: CurrencyCode,
    to: CurrencyCode,
    day: IsoDate
  ) => number | null
}): Map<string, ProbableRenewal> {
  const found = new Map<string, ProbableRenewal>()
  if (input.lines.length === 0) return found
  const accounts = new Map<string, RenewalAccount>()
  for (const a of input.accounts)
    if (a.renewal !== "off" && !a.banned && !a.archivedAt) accounts.set(a.id, a)
  const refunded = fullyRefundedIds(input.payments)
  const periods = new Map<string, { payment: Payment; end: IsoDate }[]>()
  for (const p of input.payments) {
    const account = accounts.get(p.accountId)
    if (
      !account ||
      p.kind !== "subscription" ||
      (p.status !== "paid" && p.status !== "pending") ||
      p.duplicateOfId ||
      refunded.has(p.id)
    )
      continue
    const end =
      p.periodEnd ??
      addInterval(
        p.periodStart ?? p.paidOn,
        account.intervalUnit,
        account.intervalCount
      )
    const own = periods.get(p.accountId)
    if (own) own.push({ payment: p, end })
    else periods.set(p.accountId, [{ payment: p, end }])
  }

  const pairs: {
    line: UnexplainedLine
    payment: Payment
    /** How far the price is from the last one, 0 for the same. */
    price: number
    days: number
  }[] = []
  for (const own of periods.values())
    for (const { payment, end } of own) {
      // Renewed from the service's balance, or free: no card is charged.
      if (payment.fromBalance || payment.amountMinor <= 0) continue
      const until = addDays(end, RENEWAL_LATE_DAYS)
      // A later period paid in time is the renewal, recorded.
      if (
        own.some(
          (o) =>
            o.payment !== payment && o.end > end && o.payment.paidOn <= until
        )
      )
        continue
      const card = payment.methodId
        ? input.cardCurrency(payment.methodId)
        : null
      for (const line of input.lines) {
        const days = diffDays(end, line.occurredOn)
        if (days < -RENEWAL_EARLY_DAYS || days > RENEWAL_LATE_DAYS) continue
        // The charge that bought this very period.
        if (line.occurredOn <= payment.paidOn) continue
        // Its card draws on money in another currency.
        if (card && card !== line.currency) continue
        const last = input.convert(
          payment.amountMinor,
          payment.currency,
          line.currency,
          line.occurredOn
        )
        if (!last || last <= 0) continue
        const price = Math.abs(Math.log(line.amountMinor / last))
        if (price > Math.log(RENEWAL_PRICE_FACTOR)) continue
        pairs.push({ line, payment, price, days: Math.abs(days) })
      }
    }

  // One charge renews one period, the closest price first.
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  pairs.sort(
    (a, b) =>
      a.price - b.price ||
      a.days - b.days ||
      compare(a.line.id, b.line.id) ||
      compare(a.payment.id, b.payment.id)
  )
  const taken = new Set<string>()
  for (const { line, payment, price } of pairs) {
    if (found.has(line.id) || taken.has(payment.id)) continue
    taken.add(payment.id)
    found.set(line.id, {
      accountId: payment.accountId,
      paymentId: payment.id,
      methodId: line.methodId,
      samePlan: price <= Math.log(SAME_PLAN_FACTOR),
    })
  }
  return found
}
