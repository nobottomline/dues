import {
  buildLedger,
  fullyRefundedIds,
  renewalSuccessors,
  type LedgerRow,
} from "./analytics"
import { addDays, diffDays, type IsoDate } from "./dates"
import type { Account, Payment } from "./domain"
import type { CurrencyCode } from "./money"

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
  /** The money account it left. */
  accountId: string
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
  /**
   * The card to record it with: the one the bank names on the line, else
   * the last one when it draws on the line's account. Null when unknown.
   */
  methodId: string | null
  /** Whether the price is close enough to the last one for the same plan. */
  samePlan: boolean
}

type Card = { currency: CurrencyCode | null; accountId: string | null }

export function probableRenewals(input: {
  lines: UnexplainedLine[]
  accounts: Account[]
  /** Subscription payments and their refunds; others are ignored. */
  payments: Payment[]
  card: (methodId: string) => Card | undefined
  convert: (
    amountMinor: number,
    from: CurrencyCode,
    to: CurrencyCode,
    day: IsoDate
  ) => number | null
}): Map<string, ProbableRenewal> {
  const found = new Map<string, ProbableRenewal>()
  if (input.lines.length === 0) return found
  const accounts = new Map(
    input.accounts
      .filter((a) => a.renewal !== "off" && !a.banned && !a.archivedAt)
      .map((a) => [a.id, a])
  )
  const refunded = fullyRefundedIds(input.payments)
  const periods = new Map<string, LedgerRow[]>()
  for (const row of buildLedger(input.payments, accounts, () => null)) {
    if (
      !row.inEffect ||
      row.kind !== "subscription" ||
      !row.coverStart ||
      !row.coverEnd ||
      row.coverEnd <= row.coverStart ||
      refunded.has(row.id)
    )
      continue
    const own = periods.get(row.accountId)
    if (own) own.push(row)
    else periods.set(row.accountId, [row])
  }

  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  const lines = [...input.lines].sort((a, b) =>
    compare(a.occurredOn, b.occurredOn)
  )
  /** The first line on or after a day. */
  const firstFrom = (day: IsoDate) => {
    let lo = 0
    let hi = lines.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (lines[mid].occurredOn < day) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const pairs: {
    line: UnexplainedLine
    period: LedgerRow
    /** How many times dearer or cheaper than the last price, from 1. */
    price: number
    days: number
  }[] = []
  for (const own of periods.values()) {
    own.sort(
      (a, b) =>
        compare(a.coverStart!, b.coverStart!) ||
        compare(a.paidOn, b.paidOn) ||
        compare(a.id, b.id)
    )
    // Each recorded renewal answers for one period: of two seats, the one
    // nobody renewed is still asked about.
    const renewed = renewalSuccessors(own, RENEWAL_LATE_DAYS)
    for (const period of own) {
      // Renewed from the service's balance, or free: no card is charged.
      if (renewed.has(period) || period.fromBalance || period.amountMinor <= 0)
        continue
      const end = period.coverEnd!
      // A week-long pass is not renewed the day after it was bought.
      const early = Math.min(
        RENEWAL_EARLY_DAYS,
        Math.floor(diffDays(period.coverStart!, end) / 2)
      )
      const until = addDays(end, RENEWAL_LATE_DAYS)
      const card = period.methodId ? input.card(period.methodId) : undefined
      for (
        let i = firstFrom(addDays(end, -early));
        i < lines.length && lines[i].occurredOn <= until;
        i++
      ) {
        const line = lines[i]
        // The charge that bought this very period.
        if (line.occurredOn <= period.paidOn) continue
        // Its card draws on money in another currency.
        if (card?.currency && card.currency !== line.currency) continue
        const last = input.convert(
          period.amountMinor,
          period.currency,
          line.currency,
          line.occurredOn
        )
        if (!last || last <= 0 || line.amountMinor <= 0) continue
        const price = Math.max(line.amountMinor / last, last / line.amountMinor)
        if (price > RENEWAL_PRICE_FACTOR) continue
        pairs.push({
          line,
          period,
          price,
          days: Math.abs(diffDays(end, line.occurredOn)),
        })
      }
    }
  }

  // One charge renews one period, the closest price first.
  pairs.sort(
    (a, b) =>
      a.price - b.price ||
      a.days - b.days ||
      compare(a.line.id, b.line.id) ||
      compare(a.period.id, b.period.id)
  )
  const taken = new Set<string>()
  for (const { line, period, price } of pairs) {
    if (found.has(line.id) || taken.has(period.id)) continue
    taken.add(period.id)
    const usual = period.methodId
    found.set(line.id, {
      accountId: period.accountId,
      paymentId: period.id,
      methodId:
        line.methodId ??
        (usual && input.card(usual)?.accountId === line.accountId
          ? usual
          : null),
      samePlan: price <= SAME_PLAN_FACTOR,
    })
  }
  return found
}
