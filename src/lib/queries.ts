import {
  infiniteQueryOptions,
  onlineManager,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query"
import type { LedgerRow } from "@shared/analytics"
import type { Budget } from "@shared/budgets"
import type {
  Account,
  Party,
  PaymentMethod,
  Plan,
  Service,
} from "@shared/domain"
import { useCallback } from "react"
import { toast } from "@/lib/toast"
import { useI18n } from "@/i18n"
import {
  api,
  ApiError,
  clearApiEtagCache,
  type Catalog,
  type Me,
  type OperationsFilter,
  type PaymentsFilter,
  type PaymentsPage,
} from "./api"
import {
  AbandonedWrite,
  rereadAfter,
  useErrorText,
  type ErrorCopy,
} from "./errors"
import {
  currentWorkspace,
  rememberWorkspace,
  workspaceSession,
} from "./workspace"

export const keys = {
  session: ["session"] as const,
  me: ["me"] as const,
  serverInfo: ["server-info"] as const,
  catalog: ["catalog"] as const,
  ledger: ["ledger"] as const,
  serviceSummaries: ["ledger", "service"] as const,
  accountHints: ["ledger", "hints"] as const,
  money: ["money"] as const,
  moneyOwed: ["money", "owed"] as const,
  cardTotals: ["money", "cards"] as const,
  spending: ["spending"] as const,
  badges: ["spending", "badges"] as const,
  notifications: ["notifications"] as const,
  calendar: ["calendar"] as const,
  /** Mutation key: the person's reminder settings being saved. */
  notificationPrefs: ["notifications", "prefs"] as const,
}

export const meQuery = queryOptions({
  queryKey: keys.me,
  queryFn: ({ signal }) => api.me(signal),
  staleTime: 60_000,
  retry: (failures, error) =>
    failures < 1 && !(error instanceof ApiError && error.status === 401),
})

/** The signed-in person, their workspaces, and the one this tab is in. */
export function useMe() {
  const query = useQuery(meQuery)
  const id = currentWorkspace()
  const workspace =
    query.data?.workspaces.find((w) => w.id === id) ??
    query.data?.workspaces[0] ??
    null
  return { ...query, workspace, role: workspace?.role ?? null }
}

/** Server facts the UI adapts to (first run, public demo). */
export function useServerInfo() {
  const client = useQueryClient()
  const me = client.getQueryData<Me>(keys.me)
  const fromMe =
    me?.demo !== undefined ? { needsSetup: false, demo: me.demo } : undefined
  return useQuery({
    queryKey: keys.serverInfo,
    queryFn: api.setupStatus,
    staleTime: Infinity,
    initialData: fromMe,
    enabled: fromMe === undefined,
  })
}

/** Whether this person may change things in the open workspace. */
export function useCanEdit() {
  const { role } = useMe()
  // Unknown (loading, or just switched workspace) means no: a control must
  // never flash for someone who turns out to be a viewer.
  return role === "owner" || role === "editor"
}

/**
 * Opens another workspace in this tab. Every cached view belonged to the
 * old one, so the cache is dropped, not just refreshed.
 */
export function useSwitchWorkspace() {
  const client = useQueryClient()
  const { t } = useI18n()
  return (id: string): boolean => {
    if (id === currentWorkspace()) return false
    // A write still on its way (a bulk edit, an import) belongs to the
    // workspace it started in: let it finish first.
    if (client.isMutating() > 0) {
      toast.info(t("workspace.waitForSave"))
      return false
    }
    rememberWorkspace(id)
    clearApiEtagCache()
    void api.openWorkspace(id).catch(() => undefined)
    void client.resetQueries({
      predicate: (q) => !ACROSS_WORKSPACES.has(q.queryKey[0] as string),
    })
    // The profile lists every workspace with the person's role there, so
    // the one opened shows its controls at once (no "View only" while it
    // loads); it is read again in the background.
    void client.invalidateQueries({ queryKey: keys.me })
    return true
  }
}

/**
 * Reads that belong to the person or the server, not to a workspace: kept
 * when another workspace opens.
 */
const ACROSS_WORKSPACES = new Set<string>([
  keys.session[0],
  keys.me[0],
  "passkeys",
  "server-info",
  "server-update",
  "templates",
])

export const PASSKEYS_KEY = ["passkeys"] as const

export function usePasskeys(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: PASSKEYS_KEY,
    queryFn: api.passkeys,
    enabled: options?.enabled,
  })
}

export function useAddPasskey() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const client = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { passkeys } = await import("./auth-client")
      return passkeys.add()
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: PASSKEYS_KEY })
      toast.success(t("security.passkeyAdded"))
    },
    onError: (error) => {
      // Closing the system sheet is not an error worth a toast.
      if (
        error instanceof Error &&
        /cancel|abort|not allowed/i.test(error.message)
      )
        return
      toast.error(errorText(error, { fallback: "security.passkeyAddFailed" }))
    },
  })
}

/*
 * Query options shared by the pages and the route loaders that warm them,
 * so a loader fills exactly the cache entry the page then reads.
 */

export const catalogQuery = queryOptions({
  queryKey: keys.catalog,
  queryFn: ({ signal }) => api.catalog(signal),
  structuralSharing: false,
})

export function useCatalog() {
  return useQuery(catalogQuery)
}

/** Subscriptions, totals and form hints, without the payments themselves. */
export const summaryQuery = queryOptions({
  queryKey: [...keys.ledger, "summary"],
  queryFn: ({ signal }) => api.ledgerSummary({ slim: true, signal }),
  structuralSharing: false,
})

export function useLedgerSummary() {
  return useQuery(summaryQuery)
}

/** Compact Overview & Payments summary (~20 KB, no per-account arrays). */
export const overviewSummaryQuery = queryOptions({
  queryKey: [...keys.ledger, "overview"],
  queryFn: ({ signal }) => api.ledgerSummary({ scope: "overview", signal }),
  structuralSharing: false,
})

export function useOverviewSummary() {
  return useQuery(overviewSummaryQuery)
}

/** Full account summaries and form hints for a single service. */
export function serviceSummaryQuery(serviceId: string) {
  return queryOptions({
    queryKey: [...keys.serviceSummaries, serviceId],
    queryFn: ({ signal }) => api.serviceSummary(serviceId, signal),
    structuralSharing: false,
  })
}

export function useServiceSummary(serviceId: string) {
  return useQuery({ ...serviceSummaryQuery(serviceId), enabled: !!serviceId })
}

/** Payment-form defaults for a single account, fetched on demand. */
export function accountHintsQuery(accountId: string) {
  return queryOptions({
    queryKey: [...keys.accountHints, accountId],
    queryFn: ({ signal }) => api.accountHints(accountId, signal),
    structuralSharing: false,
  })
}

export function useAccountHints(accountId: string | null | undefined) {
  return useQuery({
    ...accountHintsQuery(accountId ?? ""),
    enabled: !!accountId,
  })
}

const paymentPages = [...keys.ledger, "payments"] as const

/**
 * Deleted payments leave the loaded pages at once, with the count. Month
 * totals are kept but marked outdated in every list: deleting a record
 * can bring its duplicates (any month, any filter) back into the totals.
 * Run before the write's invalidation, so the lists still refresh (in the
 * background, see useWrite) and lose the mark.
 */
export function dropFromPaymentPages(client: QueryClient, ids: string[]) {
  const gone = new Set(ids)
  client.setQueriesData<InfiniteData<PaymentsPage>>(
    { queryKey: paymentPages },
    (data) => {
      if (!data) return data
      // The count is exact where the deleted rows were loaded; elsewhere
      // it stays until the list is read again.
      const removed = data.pages.reduce(
        (n, p) => n + p.items.filter((r) => gone.has(r.id)).length,
        0
      )
      return {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.filter((r) => !gone.has(r.id)),
          total: page.total - removed,
          months: page.months?.map((m) => ({ ...m, outdated: true })),
        })),
      }
    }
  )
}

/** Payments a page at a time, filtered and searched by the server. */
export function paymentsQuery(filter: PaymentsFilter) {
  return infiniteQueryOptions({
    queryKey: [...paymentPages, filter],
    queryFn: ({ pageParam, signal }) =>
      api.payments(filter, pageParam, 100, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    structuralSharing: false,
  })
}

/*
 * Payments by id. Every row on screen asks for its own; the asks of one
 * tick (and one workspace session) go to the server as one request.
 */
type PaymentWaiter = {
  id: string
  resolve: (row: LedgerRow | null) => void
  reject: (error: unknown) => void
  signal?: AbortSignal
  aborted: boolean
  cleanup?: () => void
}
type PaymentBatch = {
  place: string
  waiters: PaymentWaiter[]
  controller: AbortController | null
}
const pendingBatches = new Map<string, PaymentBatch>()

function abortError() {
  return new DOMException("The operation was aborted.", "AbortError")
}

function loadPayment(
  id: string,
  signal?: AbortSignal
): Promise<LedgerRow | null> {
  if (signal?.aborted) return Promise.reject(abortError())
  const place = workspaceSession()
  return new Promise((resolve, reject) => {
    let batch = pendingBatches.get(place)
    const isNew = !batch
    if (!batch) {
      batch = { place, waiters: [], controller: null }
      pendingBatches.set(place, batch)
    }
    const currentBatch = batch
    const waiter: PaymentWaiter = {
      id,
      resolve,
      reject,
      signal,
      aborted: false,
    }
    if (signal) {
      const onAbort = () => {
        waiter.aborted = true
        waiter.cleanup = undefined
        reject(abortError())
        if (
          currentBatch.controller &&
          currentBatch.waiters.every((w) => w.aborted)
        )
          currentBatch.controller.abort()
      }
      signal.addEventListener("abort", onAbort, { once: true })
      waiter.cleanup = () => signal.removeEventListener("abort", onAbort)
    }
    currentBatch.waiters.push(waiter)
    if (!isNew) return
    queueMicrotask(() => {
      pendingBatches.delete(place)
      const active = currentBatch.waiters.filter((w) => !w.aborted)
      if (!active.length) return
      if (workspaceSession() !== place) {
        for (const w of active) {
          w.cleanup?.()
          w.reject(abortError())
        }
        return
      }
      const controller = new AbortController()
      currentBatch.controller = controller
      const ids = [...new Set(active.map((w) => w.id))]
      const chunks: string[][] = []
      // ~40 bytes an id: well inside a proxy's 8 KB request line.
      for (let i = 0; i < ids.length; i += 100)
        chunks.push(ids.slice(i, i + 100))
      Promise.all(
        chunks.map((chunk) => api.paymentsByIds(chunk, controller.signal))
      )
        .then((pages) => {
          const found = new Map(pages.flat().map((r) => [r.id, r]))
          const samePlace = workspaceSession() === place
          for (const w of active) {
            w.cleanup?.()
            if (w.aborted) continue
            if (!samePlace) w.reject(abortError())
            else w.resolve(found.get(w.id) ?? null)
          }
        })
        .catch((error) => {
          for (const w of active) {
            w.cleanup?.()
            if (!w.aborted) w.reject(error)
          }
        })
    })
  })
}

export function paymentQuery(id: string) {
  return queryOptions({
    queryKey: [...keys.ledger, "payment", id],
    queryFn: ({ signal }) => loadPayment(id, signal),
  })
}

/** One payment record (data null when it is gone), loaded with its neighbours. */
export function usePaymentQuery(id: string | null | undefined) {
  return useQuery({ ...paymentQuery(id ?? ""), enabled: !!id })
}

export function spendingQuery(
  month?: string,
  currency?: string,
  range: "month" | "year" | "all" = "month"
) {
  return queryOptions({
    queryKey: [...keys.spending, "view", month ?? "", currency ?? "", range],
    queryFn: ({ signal }) =>
      api.spending(month, currency, range, { slim: true, signal }),
    structuralSharing: false,
  })
}

/** Every page of lines of one period, however they are filtered. */
export const operationsOf = (params: {
  month?: string
  range: "month" | "year" | "all"
}) =>
  [...keys.spending, "operations", params.month ?? "", params.range] as const

/**
 * Statement lines of a period, a page at a time, filtered by the server.
 * The period is the one asked for (no month: the current one), like the
 * view's, so both load side by side.
 */
export function operationsQuery(params: {
  month?: string
  range: "month" | "year" | "all"
  filter: OperationsFilter
  category: string | null
  q: string
}) {
  return infiniteQueryOptions({
    queryKey: [
      ...operationsOf(params),
      params.filter,
      params.category ?? "",
      params.q,
    ],
    queryFn: ({ pageParam, signal }) =>
      api.operations({ ...params, cursor: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    structuralSharing: false,
  })
}

export function useSpending(
  month?: string,
  currency?: string,
  range: "month" | "year" | "all" = "month"
) {
  return useQuery({
    ...spendingQuery(month, currency, range),
    placeholderData: (previous) => previous,
    // Lines wait for rates still downloading: look again until they land.
    refetchInterval: (query) =>
      query.state.data?.ratesLoading ? 2_000 : false,
  })
}

/** Navigation counters (refreshed with every write, like other views). */
export function useBadges() {
  return useQuery({
    queryKey: keys.badges,
    queryFn: ({ signal }) => api.badges(signal),
    staleTime: 30_000,
  })
}

export const spendingCatalogQuery = queryOptions({
  queryKey: [...keys.spending, "catalog"],
  queryFn: ({ signal }) => api.spendingCatalog(signal),
  structuralSharing: false,
})

export function useSpendingCatalog() {
  return useQuery(spendingCatalogQuery)
}

/** Accounts and categories only, without statement rules or import history. */
export const spendingCatalogScopedQuery = queryOptions({
  queryKey: [...keys.spending, "catalog", "spending"],
  queryFn: ({ signal }) => api.spendingCatalog({ scope: "spending", signal }),
  structuralSharing: false,
})

export function useSpendingCatalogScoped() {
  return useQuery(spendingCatalogScopedQuery)
}

type Lookups = {
  services: Map<string, Service>
  plans: Map<string, Plan>
  accounts: Map<string, Account>
  methods: Map<string, PaymentMethod>
  parties: Map<string, Party>
  budgets: Map<string, Budget>
  accountsByService: Map<string, Account[]>
  plansByService: Map<string, Plan[]>
  planStrengthById: Map<string, number>
  catalog: Catalog | undefined
}

const EMPTY_LOOKUPS: Lookups = {
  services: new Map(),
  plans: new Map(),
  accounts: new Map(),
  methods: new Map(),
  parties: new Map(),
  budgets: new Map(),
  accountsByService: new Map(),
  plansByService: new Map(),
  planStrengthById: new Map(),
  catalog: undefined,
}

const lookupsCache = new WeakMap<Catalog, Lookups>()

function buildLookups(catalog: Catalog | undefined): Lookups {
  if (!catalog) return EMPTY_LOOKUPS
  const cached = lookupsCache.get(catalog)
  if (cached) return cached

  const services = new Map<string, Service>()
  for (let i = 0; i < catalog.services.length; i++) {
    const s = catalog.services[i]
    services.set(s.id, s)
  }

  const plans = new Map<string, Plan>()
  const plansByService = new Map<string, Plan[]>()
  for (let i = 0; i < catalog.plans.length; i++) {
    const p = catalog.plans[i]
    plans.set(p.id, p)
    let list = plansByService.get(p.serviceId)
    if (!list) plansByService.set(p.serviceId, (list = []))
    list.push(p)
  }

  // Matches tierStrength() in src/components/app/plan-timeline.tsx in O(P).
  const planStrengthById = new Map<string, number>()
  for (const list of plansByService.values()) {
    const rankSet = new Set<number>()
    for (let i = 0; i < list.length; i++) rankSet.add(list[i].rank)
    if (rankSet.size <= 1) {
      for (let i = 0; i < list.length; i++)
        planStrengthById.set(list[i].id, 0.85)
    } else {
      const ranks = [...rankSet].sort((a, b) => a - b)
      const rankIndex = new Map<number, number>()
      for (let i = 0; i < ranks.length; i++) rankIndex.set(ranks[i], i)
      const denom = ranks.length - 1
      for (let i = 0; i < list.length; i++) {
        const p = list[i]
        planStrengthById.set(p.id, 0.4 + 0.6 * (rankIndex.get(p.rank)! / denom))
      }
    }
  }

  const accounts = new Map<string, Account>()
  const accountsByService = new Map<string, Account[]>()
  for (let i = 0; i < catalog.accounts.length; i++) {
    const a = catalog.accounts[i]
    accounts.set(a.id, a)
    let list = accountsByService.get(a.serviceId)
    if (!list) accountsByService.set(a.serviceId, (list = []))
    list.push(a)
  }

  const methods = new Map<string, PaymentMethod>()
  for (let i = 0; i < catalog.methods.length; i++) {
    const m = catalog.methods[i]
    methods.set(m.id, m)
  }

  const parties = new Map<string, Party>()
  for (let i = 0; i < catalog.parties.length; i++) {
    const p = catalog.parties[i]
    parties.set(p.id, p)
  }

  const budgets = new Map<string, Budget>()
  for (let i = 0; i < catalog.budgets.length; i++) {
    const b = catalog.budgets[i]
    budgets.set(b.id, b)
  }

  const built: Lookups = {
    services,
    plans,
    accounts,
    methods,
    parties,
    budgets,
    accountsByService,
    plansByService,
    planStrengthById,
    catalog,
  }
  lookupsCache.set(catalog, built)
  return built
}

/** Lookup maps over the catalog, shared per catalog revision via WeakMap. */
export function useLookups(): Lookups {
  const { data } = useCatalog()
  return buildLookups(data)
}

/**
 * Who will pay each renewal back: the renewed payment's payer, otherwise
 * the account's default, unless that payer funds the budget the renewal
 * will count toward on its day. The renewal form (renewalPrefill) applies
 * the same rule.
 */
export function useRenewalPayers(payersMap?: Record<string, string>) {
  const { data } = useQuery({
    ...summaryQuery,
    enabled: payersMap === undefined,
  })
  const map = payersMap ?? data?.payers
  return useCallback(
    (u: { paymentId: string }) =>
      map && Object.hasOwn(map, u.paymentId) ? map[u.paymentId] : null,
    [map]
  )
}

/**
 * Wraps a write: on success refreshes every derived view (the ledger is
 * recomputed server-side), on failure says why in the reader's language.
 */
export function useWrite<TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  options: {
    success?: string | ((result: TResult) => string)
    /** Cache edits that show the write at once, before views refresh. */
    applied?: (result: TResult, args: TArgs) => void
    /**
     * What a failure means for this write (see describeError); null when
     * the screen says it itself.
     */
    failed?: ErrorCopy | ((error: unknown) => ErrorCopy | null)
    /**
     * More than one request writes: any failure may follow a step that was
     * written, so the views are read again whatever it was.
     */
    steps?: "several"
  } = {}
) {
  const client = useQueryClient()
  const errorText = useErrorText()
  return useMutation({
    mutationFn: fn,
    // Where the write was made: an answer that comes back in another
    // workspace or session (someone else signed in meanwhile) neither edits
    // the cache nor says anything there.
    onMutate: () => ({ place: workspaceSession() }),
    onSuccess: async (result, args, made) => {
      if (made && workspaceSession() !== made.place) return
      options.applied?.(result, args)
      // Pages of payments, operations, and the match-review queue refresh in
      // the background: someone deep in a list would otherwise wait for every
      // scrolled page or secondary queue before a write finishes.
      void client.invalidateQueries({ queryKey: paymentPages })
      void client.invalidateQueries({
        queryKey: [...keys.spending, "operations"],
      })
      void client.invalidateQueries({
        queryKey: [...keys.spending, "review"],
      })
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.me }),
        client.invalidateQueries({ queryKey: keys.catalog }),
        client.invalidateQueries({
          queryKey: keys.ledger,
          predicate: (q) => q.queryKey[1] !== paymentPages[1],
        }),
        client.invalidateQueries({ queryKey: keys.money }),
        client.invalidateQueries({
          queryKey: keys.spending,
          predicate: (q) =>
            q.queryKey[1] !== "operations" && q.queryKey[1] !== "review",
        }),
      ])
      // Ended while the views refreshed: nothing is said there either.
      if (made && workspaceSession() !== made.place) return
      const message =
        typeof options.success === "function"
          ? options.success(result)
          : options.success
      if (message) toast.success(message)
    },
    onError: (error, _args, made) => {
      if (error instanceof AbandonedWrite) return
      if (made && workspaceSession() !== made.place) return
      const copy =
        typeof options.failed === "function"
          ? options.failed(error)
          : options.failed
      if (copy !== null) toast.error(errorText(error, copy))
      // Read again only what may have changed: a write whose outcome is
      // unknown, one of several steps, or a refusal saying the records
      // changed meanwhile. A plain refusal wrote nothing, and the heavy
      // views stay as they are; a form that needs a list as it is now after
      // its own refusal (a name taken, a currency changed) reads it itself.
      if (options.steps !== "several" && !rereadAfter(error)) return
      void Promise.all([
        client.invalidateQueries({ queryKey: keys.catalog }),
        client.invalidateQueries({ queryKey: keys.ledger }),
        client.invalidateQueries({ queryKey: keys.money }),
        client.invalidateQueries({ queryKey: keys.spending }),
      ])
    },
  })
}

/** Popular-service templates (static per release, cached for the session). */
export function useTemplates() {
  return useQuery({
    queryKey: ["templates"],
    queryFn: api.templates,
    staleTime: Infinity,
  })
}

export const moneyQuery = queryOptions({
  queryKey: keys.money,
  queryFn: ({ signal }) => api.money(signal),
  structuralSharing: false,
})

export function useMoney() {
  return useQuery(moneyQuery)
}

/** Lightweight per-party outstanding totals for Overview and Spending. */
export const moneyOwedQuery = queryOptions({
  queryKey: keys.moneyOwed,
  queryFn: ({ signal }) => api.moneyOwed(signal),
  structuralSharing: false,
})

export function useMoneyOwed() {
  return useQuery(moneyOwedQuery)
}

/** What each card spent, in its own currency. */
export const cardTotalsQuery = queryOptions({
  queryKey: keys.cardTotals,
  queryFn: ({ signal }) => api.cardTotals(signal),
  structuralSharing: false,
})

export function useCardTotals() {
  return useQuery(cardTotalsQuery)
}

/**
 * Fills the cache entries a page reads before the page shows: data already
 * there (even old) is used at once and refreshed in the background. A
 * failed load is not retried here and an offline or abandoned one is not
 * waited for: navigation never hangs on it, and the page shows its own
 * error or retry.
 */
export const WARM_TIMEOUT_MS = 8_000

/** Guards a route-loader preload with the same abort, offline and timeout cap as warm(). */
export async function guardWarm(
  signal: AbortSignal | undefined,
  task: Promise<unknown>
) {
  if (!onlineManager.isOnline() || signal?.aborted) {
    void task.catch(() => undefined)
    return
  }
  let stop = () => {}
  const stopped = new Promise<void>((resolve) => (stop = resolve))
  signal?.addEventListener("abort", stop, { once: true })
  const unsubscribe = onlineManager.subscribe((online) => {
    if (!online) stop()
  })
  const timer = setTimeout(stop, WARM_TIMEOUT_MS)
  try {
    await Promise.race([stopped, task.catch(() => undefined)])
  } finally {
    clearTimeout(timer)
    unsubscribe()
    signal?.removeEventListener("abort", stop)
  }
}

export async function warm(
  client: QueryClient,
  signalOrOpts:
    AbortSignal | { signal?: AbortSignal; preload?: boolean } | undefined,
  ...queries: { queryKey: QueryKey; initialPageParam?: unknown }[]
) {
  const signal =
    signalOrOpts && "aborted" in signalOrOpts
      ? signalOrOpts
      : signalOrOpts?.signal
  const preload =
    signalOrOpts && !("aborted" in signalOrOpts)
      ? Boolean(signalOrOpts.preload)
      : false
  if (!onlineManager.isOnline() || signal?.aborted) return

  const missing: typeof queries = []
  for (const options of queries) {
    const state = client.getQueryState(options.queryKey)
    if (state?.data !== undefined) {
      // Cached: return with zero wait. On intent preload, refresh stale entries
      // in the background so the subsequent click lands on fresh data.
      if (preload && state.fetchStatus !== "fetching") {
        if ("initialPageParam" in options) {
          void client.prefetchInfiniteQuery({
            ...(options as Parameters<QueryClient["prefetchInfiniteQuery"]>[0]),
            retry: false,
          })
        } else {
          void client.prefetchQuery({
            ...(options as Parameters<QueryClient["prefetchQuery"]>[0]),
            retry: false,
          })
        }
      }
      continue
    }
    missing.push(options)
  }
  if (missing.length === 0) return

  let stop = () => {}
  const stopped = new Promise<void>((resolve) => (stop = resolve))
  signal?.addEventListener("abort", stop, { once: true })
  const unsubscribe = onlineManager.subscribe((online) => {
    if (!online) stop()
  })
  // A connection that neither answers nor fails (a captive portal, a stuck
  // proxy) holds the navigation no longer than this; the page then shows
  // its own loading.
  const timer = setTimeout(stop, WARM_TIMEOUT_MS)
  try {
    await Promise.race([
      stopped,
      Promise.all(
        missing.map((options) =>
          ("initialPageParam" in options
            ? client.infiniteQuery({
                ...(options as Parameters<QueryClient["infiniteQuery"]>[0]),
                staleTime: "static",
                retry: false,
              })
            : client.query({
                ...(options as Parameters<QueryClient["query"]>[0]),
                staleTime: "static",
                retry: false,
              })
          ).catch(() => undefined)
        )
      ),
    ])
  } finally {
    clearTimeout(timer)
    unsubscribe()
    signal?.removeEventListener("abort", stop)
  }
}
