import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { toast } from "@/lib/toast"
import type { LedgerRow } from "@shared/analytics"
import type { Account, Payment } from "@shared/domain"
import { addInterval } from "@shared/dates"
import { hintOf } from "@shared/ledger-reads"
import { nextRenewal } from "@shared/renewal"
import { useI18n } from "@/i18n"
import {
  accountHintsQuery,
  catalogQuery,
  overviewSummaryQuery,
  paymentQuery,
  summaryQuery,
  useLookups,
} from "@/lib/queries"
import { currentWorkspace } from "@/lib/workspace"

export type Prefill = Partial<Payment> & {
  serviceId?: string
  /**
   * The payer a renewal would inherit; the form drops it while that payer
   * funds the budget the charge counts toward on the chosen day.
   */
  inheritedPayerId?: string | null
}
export type OpenOptions = {
  edit?: Payment
  prefill?: Prefill
  /** Mid-cycle plan change: the subscription period this new one replaces. */
  replace?: LedgerRow
}

const DialogContext = createContext<{
  open: (options?: OpenOptions) => void
  /**
   * Resolves once the form's code (and, when given, the account's hints) is
   * here, so an `open` after it shows the form in the same frame. The command
   * menu waits for it before it closes, to hand its scrim straight over.
   */
  prepare: (accountId?: string) => Promise<void>
} | null>(null)

export function usePaymentDialog() {
  const ctx = useContext(DialogContext)
  if (!ctx)
    throw new Error(
      "usePaymentDialog must be used inside PaymentDialogProvider"
    )
  return ctx
}

/**
 * Prefill for renewing `last`: same plan, price, card, payer and budget
 * (the owner edits the price when it changed), with dates from nextRenewal.
 * A period paid from the service's balance is renewed from it again, with
 * no card, payer or budget.
 */
export function renewalPrefill(
  last: Payment,
  account: Account,
  asOf: string
): Prefill {
  return {
    accountId: account.id,
    planId: last.planId,
    kind: "subscription",
    amountMinor: last.amountMinor,
    currency: last.currency,
    // A price in another currency than the card's is renewed as the price;
    // the card's charge is worked out again for the new day.
    faceAmountMinor: last.faceAmountMinor,
    faceCurrency: last.faceCurrency,
    channel: last.channel,
    seats: last.seats,
    ...(last.fromBalance
      ? { fromBalance: true, methodId: null, inheritedPayerId: null }
      : {
          fromBalance: false,
          methodId: last.methodId ?? account.defaultMethodId ?? null,
          inheritedPayerId: last.reimburseById ?? account.reimburseById ?? null,
          budgetId: last.budgetId,
          offBudget: last.offBudget,
        }),
    ...nextRenewal(last, account, asOf),
  }
}

/**
 * Prefill for changing plan mid-cycle: starts on `asOf` (clamped to the
 * replaced period's start) for one billing interval, keeps the price currency,
 * card, payer, budget or balance mode, and leaves the plan blank to pick.
 */
export function planChangePrefill(
  last: LedgerRow,
  account: Account,
  asOf: string
): Prefill {
  const start =
    last.coverStart && asOf < last.coverStart ? last.coverStart : asOf
  return {
    accountId: account.id,
    planId: null,
    kind: "subscription",
    currency: last.faceCurrency ?? last.currency,
    channel: last.channel,
    seats: last.seats,
    paidOn: start,
    periodStart: start,
    periodEnd: addInterval(start, account.intervalUnit, account.intervalCount),
    ...(last.fromBalance
      ? { fromBalance: true, methodId: null, inheritedPayerId: null }
      : {
          fromBalance: false,
          methodId: last.methodId ?? account.defaultMethodId ?? null,
          inheritedPayerId: last.reimburseById ?? account.reimburseById ?? null,
          budgetId: last.budgetId,
          offBudget: last.offBudget,
        }),
  }
}

/** The bank's charge that paid a renewal nobody recorded. */
export type RenewalCharge = {
  day: string
  amountMinor: number
  currency: string
  /** The card to record it with, when it is known to fit the charge. */
  methodId: string | null
  /** The price fits the last plan; otherwise the owner picks the plan. */
  samePlan: boolean
}

/**
 * Prefill for a renewal the bank already charged: dated by the charge, at
 * the bank's figure and card, so saving it matches the statement line.
 */
export function chargedRenewalPrefill(
  last: Payment,
  account: Account,
  charge: RenewalCharge
): Prefill {
  const prefill = renewalPrefill(
    last,
    // Recorded by the day it was paid, also when the service renews itself.
    { ...account, renewal: "manual" },
    charge.day
  )
  return {
    ...prefill,
    planId: charge.samePlan ? prefill.planId : null,
    amountMinor: charge.amountMinor,
    currency: charge.currency,
    faceAmountMinor: null,
    faceCurrency: null,
    fromBalance: false,
    // Another card would be refused, or keep the line from matching.
    methodId: charge.methodId,
  }
}

/** The latest renew or plan-change asked for, across pages: one dialog serves them all. */
let renewAsked = 0

function usePeriodOpener(mode: "renew" | "changePlan") {
  const dialog = usePaymentDialog()
  const lookups = useLookups()
  const client = useQueryClient()
  const router = useRouter()
  const { t } = useI18n()
  // Asked from a page that has gone since: nothing opens over the next one.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  /** Fetches the period and the form, then gives back what opens it. */
  return useCallback(
    async (
      accountId: string,
      paymentId?: string,
      charge?: RenewalCharge
    ): Promise<(() => void) | null> => {
      const account = lookups.accounts.get(accountId)
      const data =
        client.getQueryData(summaryQuery.queryKey) ??
        client.getQueryData(overviewSummaryQuery.queryKey)
      if (!account || !data) return null
      // Only the last action asked for (on any page) opens, only in its
      // workspace and while its page is still there.
      const ask = ++renewAsked
      const workspace = currentWorkspace()
      // The page it was asked on, as shown, with its parameters (one
      // service page serves every service). Asked while leaving it: no.
      const page = router.state.resolvedLocation?.href
      if (router.latestLocation.href !== page) return null
      const row = (id: string | null | undefined) =>
        id
          ? client.query({ ...paymentQuery(id), staleTime: 30_000 })
          : Promise.resolve(null)
      const isPeriod = (r: LedgerRow | null): r is LedgerRow =>
        !!r &&
        r.accountId === accountId &&
        r.kind === "subscription" &&
        r.inEffect &&
        !!r.coverStart &&
        !!r.coverEnd &&
        r.coverEnd > r.coverStart
      // That seat's period when it is one, otherwise the one ending last.
      // The form's code (and the account's hints), fetched alongside; a failed
      // chunk fetch offers a reload.
      const form = dialog.prepare(accountId).then(
        () => true,
        () => {
          if (ask === renewAsked && mounted.current)
            toast.error(t("common.error"), {
              action: {
                label: t("action.reloadPage"),
                onClick: () => window.location.reload(),
              },
            })
          return false
        }
      )
      let last: LedgerRow | null
      try {
        const asked = await row(paymentId)
        if (isPeriod(asked)) {
          last = asked
        } else {
          const hint =
            hintOf(data, accountId) ??
            (await client.query({
              ...accountHintsQuery(accountId),
              staleTime: 30_000,
            }))
          last = await row(hint?.renewFrom)
        }
      } catch {
        // Not knowing the period is not "no period": say so, open nothing.
        if (ask === renewAsked && mounted.current)
          toast.error(t("common.error"))
        return null
      }
      if (
        !(await form) ||
        ask !== renewAsked ||
        !mounted.current ||
        router.latestLocation.href !== page ||
        currentWorkspace() !== workspace
      )
        return null
      if (mode === "changePlan" && isPeriod(last))
        return () =>
          dialog.open({
            replace: last,
            prefill: planChangePrefill(last, account, data.asOf),
          })
      return () =>
        dialog.open({
          prefill: !isPeriod(last)
            ? { accountId }
            : charge
              ? chargedRenewalPrefill(last, account, charge)
              : renewalPrefill(last, account, data.asOf),
        })
    },
    [lookups.accounts, dialog, client, t, router, mode]
  )
}

function usePeriodAction(mode: "renew" | "changePlan") {
  const prepare = usePeriodOpener(mode)
  return useCallback(
    async (accountId: string, paymentId?: string, charge?: RenewalCharge) => {
      ;(await prepare(accountId, paymentId, charge))?.()
    },
    [prepare]
  )
}

/**
 * Opens the payment form to renew an account: the given payment's period
 * when known (one seat of several), otherwise the one ending last. With the
 * bank's charge, the form holds its day, figure and card.
 */
export function useRenew() {
  return usePeriodAction("renew")
}

/**
 * Renewal in two steps, for a caller that waits before the form opens (the
 * command menu keeps itself up meanwhile): what it needs is fetched, then the
 * returned opener shows the form at once. Null when nothing should open.
 */
export function useRenewOpener() {
  return usePeriodOpener("renew")
}

/** Opens the payment form to replace an active subscription with another plan. */
export function useChangePlan() {
  return usePeriodAction("changePlan")
}

/** The dialog's code, fetched on first use (or ahead, once the app is idle). */
const loadPaymentDialog = () => import("./payment-form")
type PaymentDialogComponent = Awaited<
  ReturnType<typeof loadPaymentDialog>
>["PaymentDialog"]

export function PaymentDialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{
    open: boolean
    options: OpenOptions
    key: number
  }>({
    open: false,
    options: {},
    key: 0,
  })
  const [Dialog, setDialog] = useState<PaymentDialogComponent | null>(null)
  const ready = useRef(false)
  const preparing = useRef<Promise<void> | null>(null)
  const asked = useRef(0)
  const alive = useRef(true)
  const client = useQueryClient()
  const { t } = useI18n()
  const show = useCallback((options: OpenOptions) => {
    setState((s) => ({ open: true, options, key: s.key + 1 }))
  }, [])

  const hasHints = useCallback(
    (accountId: string) => {
      const summary = client.getQueryData(summaryQuery.queryKey)
      if (summary && hintOf(summary, accountId)) return true
      const state = client.getQueryState(accountHintsQuery(accountId).queryKey)
      return state?.data !== undefined && !state.isInvalidated
    },
    [client]
  )

  const ensureHints = useCallback(
    (accountId?: string) => {
      if (!accountId || hasHints(accountId)) return Promise.resolve()
      const state = client.getQueryState(accountHintsQuery(accountId).queryKey)
      const fetch = state?.isInvalidated
        ? client.fetchQuery(accountHintsQuery(accountId))
        : client.ensureQueryData(accountHintsQuery(accountId))
      return fetch.then(
        () => undefined,
        () => undefined
      )
    },
    [client, hasHints]
  )

  const targetAccountId = useCallback(
    (options: OpenOptions): string | undefined => {
      // Editing fills every field from the record itself, not account hints.
      if (options.edit) return undefined
      if (options.prefill?.accountId) return options.prefill.accountId
      const serviceId = options.prefill?.serviceId
      if (!serviceId) return undefined
      const catalog = client.getQueryData(catalogQuery.queryKey)
      if (!catalog) return undefined
      let sole: string | undefined
      for (const a of catalog.accounts) {
        if (a.serviceId !== serviceId || a.archivedAt) continue
        if (sole !== undefined) return undefined
        sole = a.id
      }
      return sole
    },
    [client]
  )

  // The first opening waits for the form's code. Mounted already open, the
  // dialog still animates in at its final size (`useEnteringOpen`).
  const loadChunk = useCallback(() => {
    if (ready.current) return Promise.resolve()
    preparing.current ??= loadPaymentDialog().then(
      ({ PaymentDialog }) => {
        setDialog(() => PaymentDialog)
        ready.current = true
      },
      (error: unknown) => {
        // Asked again next time: the network may be back.
        preparing.current = null
        throw error
      }
    )
    return preparing.current
  }, [])

  const prepare = useCallback(
    (accountId?: string) => {
      const chunk = loadChunk()
      if (!accountId) return chunk
      return Promise.all([chunk, ensureHints(accountId)]).then(() => undefined)
    },
    [loadChunk, ensureHints]
  )

  const open = useCallback(
    (options: OpenOptions = {}) => {
      const accountId = targetAccountId(options)
      if (ready.current && (!accountId || hasHints(accountId)))
        return show(options)
      // Only the last ask opens.
      const ask = ++asked.current
      prepare(accountId).then(
        () => {
          if (alive.current && ask === asked.current) show(options)
        },
        () => {
          if (alive.current && ask === asked.current)
            toast.error(t("common.error"), {
              action: {
                label: t("action.reloadPage"),
                onClick: () => window.location.reload(),
              },
            })
        }
      )
    },
    [targetAccountId, hasHints, show, prepare, t]
  )
  // Fetched ahead once the app has settled and is idle, so startup on phones
  // is not contested while the first N still opens at once.
  useEffect(() => {
    alive.current = true
    let idle: number | undefined
    const timer = setTimeout(() => {
      const preload = () => {
        if (!ready.current && !preparing.current)
          void loadPaymentDialog().catch(() => undefined)
      }
      // Safari 15 has no requestIdleCallback.
      if (typeof requestIdleCallback === "function") {
        idle = requestIdleCallback(preload, { timeout: 2_000 })
      } else {
        preload()
      }
    }, PRELOAD_AFTER_MS)
    return () => {
      alive.current = false
      clearTimeout(timer)
      if (idle !== undefined && typeof cancelIdleCallback === "function")
        cancelIdleCallback(idle)
    }
  }, [])
  const value = useMemo(() => ({ open, prepare }), [open, prepare])

  return (
    <DialogContext.Provider value={value}>
      {children}
      {Dialog && (
        <Dialog
          open={state.open}
          options={state.options}
          formKey={state.key}
          onOpenChange={(next) => setState((s) => ({ ...s, open: next }))}
        />
      )}
    </DialogContext.Provider>
  )
}

/** How long after the app shows that the payment form's code is fetched. */
const PRELOAD_AFTER_MS = 5_000
