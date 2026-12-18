import { useCallback, useMemo } from "react"
import type { Service } from "@shared/domain"
import type { MoneyView, PaymentLine, StatementLine } from "@/lib/api"
import { useLookups, useMoney } from "@/lib/queries"

export type Pending = MoneyView["toRequest"]

/** One row of "not requested yet": a charge with its own refunds folded in. */
export type PendingRow = {
  key: string
  paymentId: string | null
  splitId: string | null
  /** Every pending item behind the row: the charge and its refunds. */
  keys: string[]
  /** In the payer's currency; null when a rate is missing. */
  amountMinor: number | null
  currency: string
  refunds: number
}

export const pendingKey = (p: {
  paymentId: string | null
  splitId: string | null
}) => (p.splitId ? `s:${p.splitId}` : `p:${p.paymentId}`)

const paymentLineOf = (
  lines: Record<string, PaymentLine> | undefined,
  paymentId: string | null
) =>
  paymentId && lines && Object.hasOwn(lines, paymentId)
    ? lines[paymentId]
    : undefined

/**
 * Pending items as rows: a refund whose charge is also waiting joins that
 * charge, so a request never takes the charge without what came back.
 */
export function usePendingRows(pending: Pending): PendingRow[] {
  const money = useMoney()
  const lines = money.data?.paymentLines
  return useMemo(() => {
    const waiting = new Set<string>()
    for (const p of pending) if (p.paymentId) waiting.add(p.paymentId)
    const parentOf = (p: Pending[number]) => {
      const row = paymentLineOf(lines, p.paymentId)
      return row?.kind === "refund" &&
        row.refundOfId &&
        waiting.has(row.refundOfId)
        ? row.refundOfId
        : null
    }
    const out = new Map<string, PendingRow>()
    for (const p of pending) {
      if (parentOf(p)) continue
      const key = pendingKey(p)
      out.set(key, {
        key,
        paymentId: p.paymentId,
        splitId: p.splitId,
        keys: [key],
        amountMinor: p.amountMinor,
        currency: p.currency,
        refunds: 0,
      })
    }
    for (const p of pending) {
      const parent = parentOf(p)
      const row = parent ? out.get(`p:${parent}`) : undefined
      if (!row) continue
      row.keys.push(pendingKey(p))
      row.refunds++
      row.amountMinor =
        row.amountMinor === null || p.amountMinor === null
          ? null
          : row.amountMinor + p.amountMinor
    }
    return [...out.values()]
  }, [pending, lines])
}

export type LineInfo = {
  service: Service | undefined
  title: string
  plan: string | undefined
  date: string | undefined
  account: string | undefined
  original: { amountMinor: number; currency: string } | null
  amountMinor: number | null
}

/** How a requested charge is shown: a subscription payment or a statement line. */
export function useLineInfo(statementLines: Record<string, StatementLine>) {
  const lookups = useLookups()
  const money = useMoney()
  const lines = money.data?.paymentLines
  return useCallback(
    (
      paymentId: string | null,
      splitId: string | null,
      amountMinor: number | null,
      lineCurrency: string
    ): LineInfo => {
      if (splitId) {
        const s = Object.hasOwn(statementLines, splitId)
          ? statementLines[splitId]
          : undefined
        return {
          service: undefined,
          title: s?.description ?? "?",
          plan: undefined,
          date: s?.occurredOn,
          account: s?.account ?? undefined,
          original:
            s && s.currency !== lineCurrency
              ? { amountMinor: -s.amountMinor, currency: s.currency }
              : null,
          amountMinor,
        }
      }
      const r = paymentLineOf(lines, paymentId)
      const account = r ? lookups.accounts.get(r.accountId) : undefined
      const service = account
        ? lookups.services.get(account.serviceId)
        : undefined
      const plan = r?.planId ? lookups.plans.get(r.planId) : undefined
      return {
        service,
        title: service?.name ?? "?",
        plan: plan?.name,
        date: r?.paidOn,
        account: account?.label,
        original:
          r && r.currency !== lineCurrency
            ? { amountMinor: r.amountMinor, currency: r.currency }
            : null,
        amountMinor,
      }
    },
    [statementLines, lines, lookups]
  )
}
