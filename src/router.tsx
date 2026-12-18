import { urlPath } from "@/lib/url-path"
import { guardInvalidations } from "@/lib/query-guard"
import {
  isCancelledError,
  QueryClient,
  type Query,
} from "@tanstack/react-query"
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  notFound,
  Outlet,
  redirect,
} from "@tanstack/react-router"
import {
  api,
  ApiError,
  clearApiEtagCache,
  noteSignOutElsewhere,
  type Me,
} from "@/lib/api"
import { PageCodeError } from "@/lib/pwa"
import {
  cardTotalsQuery,
  catalogQuery,
  guardWarm,
  keys,
  meQuery,
  moneyOwedQuery,
  moneyQuery,
  operationsQuery,
  overviewSummaryQuery,
  paymentsQuery,
  serviceSummaryQuery,
  spendingCatalogScopedQuery,
  spendingQuery,
  summaryQuery,
  warm,
} from "@/lib/queries"
import { isUpdateAdmin, updateQuery } from "@/lib/update-signal"
import { dropPendingInvite, pendingInvite } from "@/lib/pending-invite"
import { rememberedSpendingCurrency } from "@/lib/spending-currency"
import {
  announceSession,
  currentWorkspace,
  endSession,
  forgetWorkspace,
  rememberDestination,
  takeDestination,
  holdsPerson,
  isLeaving,
  noteLeaving,
  notePerson,
  handOver,
  onSessionElsewhere,
  onSignOutElsewhere,
  rememberWorkspace,
  pinWorkspaceToTab,
} from "@/lib/workspace"
import { NotFound } from "@/pages/not-found"
import { RouteError } from "@/pages/route-error"
import { PagePending } from "@/components/app/page"
import { loadSection } from "@/pages/settings-sections"

/*
 * Search parameters are read by hand rather than with a schema library, so
 * none ships to the browser. A value of the wrong kind reads as absent and
 * unknown keys are dropped, which keeps an edited address from failing.
 */
const UUID =
  /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/
const text = (value: unknown) => (typeof value === "string" ? value : undefined)
function oneOf<const T extends string>(value: unknown, allowed: readonly T[]) {
  return allowed.includes(value as T) ? (value as T) : undefined
}

/**
 * A page's code, loaded on its first visit. A failed load goes to
 * RouteError, which updates only if the server names a newer release
 * (src/lib/pwa.ts). The router would reload once on its own for an error
 * that `isModuleNotFoundError` (@tanstack/router-core) knows by its
 * message, also when Safari cuts the loads of a page being left, taking
 * the person back to it; PageCodeError's message is not one it knows.
 */
function lazyPage<T extends Record<string, unknown>, K extends keyof T>(
  importer: () => Promise<T>,
  name: K
) {
  return lazyRouteComponent(
    () =>
      importer().catch((cause: unknown) => {
        throw new PageCodeError(
          `This page could not be loaded: ${cause instanceof Error ? cause.message : String(cause)}`,
          { cause }
        )
      }),
    name
  )
}

const AppShell = lazyPage(
  () => import("@/components/app/app-shell"),
  "AppShell"
)
const LoginPage = lazyPage(() => import("@/pages/login"), "LoginPage")
const OverviewPage = lazyPage(() => import("@/pages/overview"), "OverviewPage")
const PaymentsPage = lazyPage(() => import("@/pages/payments"), "PaymentsPage")
const SubscriptionsPage = lazyPage(
  () => import("@/pages/subscriptions"),
  "SubscriptionsPage"
)
const ServicePage = lazyPage(() => import("@/pages/service"), "ServicePage")
const SettingsPage = lazyPage(() => import("@/pages/settings"), "SettingsPage")
const SetupPage = lazyPage(() => import("@/pages/setup"), "SetupPage")
const MoneyPage = lazyPage(() => import("@/pages/money"), "MoneyPage")
const SpendingPage = lazyPage(() => import("@/pages/spending"), "SpendingPage")
const ResetPasswordPage = lazyPage(
  () => import("@/pages/reset-password"),
  "ResetPasswordPage"
)
const InvitePage = lazyPage(() => import("@/pages/invite"), "InvitePage")
const OAuthConsentPage = lazyPage(
  () => import("@/pages/oauth-consent"),
  "OAuthConsentPage"
)
const SharedClaimPage = lazyPage(
  () => import("@/pages/shared-claim"),
  "SharedClaimPage"
)

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  },
})
guardInvalidations(queryClient)
// A profile read that shows someone else (signed in in another tab, a
// message missed, a page brought back from the browser's cache): the page
// starts afresh, so nothing read or typed for the person before stays.
// A profile read refused (401) in the background, not by the app's own
// check: the session ended without a word from another tab, so the app
// checks again and goes to sign in.
queryClient.getQueryCache().subscribe((event) => {
  if (event.type !== "updated") return
  if (event.query.queryKey[0] !== meQuery.queryKey[0]) return
  // Started afresh already: an answer for the page being left decides
  // nothing.
  if (restarting) return
  if (event.action.type === "success") {
    const me = event.query.state.data as Me | undefined
    const id = me?.user.id
    if (id && !notePerson(id)) startAfresh(id)
    if (me && me.demo !== undefined) {
      const prev = queryClient.getQueryData<{
        needsSetup: boolean
        demo: boolean
      }>(keys.serverInfo)
      if (!prev || prev.needsSetup !== false || prev.demo !== me.demo)
        queryClient.setQueryData(keys.serverInfo, {
          needsSetup: false,
          demo: me.demo,
        })
    }
  } else if (
    event.action.type === "error" &&
    event.action.error instanceof ApiError &&
    event.action.error.status === 401 &&
    !checking &&
    !isLeaving() &&
    router.state.matches.some((m) => m.routeId === appRoute.id)
  )
    void router.invalidate().catch(() => undefined)
})

/**
 * Loads the app anew at its start, not at the page the person before had
 * open: its address (a search, a tab) is theirs, and would otherwise be
 * handed to whoever signs in next as the place to go back to. An invite
 * being accepted in this tab is not theirs: it was opened signed out, for
 * whoever signs in, and its page names who that is before they join.
 */
function startAfresh(next: string | null) {
  // Anything still on its way belongs to the session before, and the page
  // that loads holds `next`, the person signed in now, if known.
  restarting = true
  endSession()
  clearApiEtagCache()
  handOver(next)
  // Nor a page kept for after signing in: it was kept for the person
  // before, or for no one this page can tell.
  takeDestination()
  const invite = pendingInvite()
  location.replace(invite ? `/invite#${invite}` : "/")
}

/** Started afresh: nothing more is shown until the new page loads. */
let restarting = false

/** The app's own session checks running (their 401 is handled there). */
let checking = 0

/** Timestamp of an immediate 401 redirect from appRoute to /login. */
let recent401At = 0

type RouterContext = { queryClient: QueryClient }

async function signedInPerson(
  client: QueryClient,
  again = true
): Promise<Me | null> {
  try {
    // Reuse fresh data, but recheck after a failed background refresh
    // instead of accepting the old profile of a revoked session.
    return await client.fetchQuery(meQuery)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    // Cut short by a check running beside it that emptied the cache: ask
    // again, once, rather than fail the page; on the way to sign in, it is
    // gone.
    if (isCancelledError(error))
      return again && !isLeaving() ? signedInPerson(client, false) : null
    throw error
  }
}

function Root() {
  return <Outlet />
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Root,
  notFoundComponent: NotFound,
  errorComponent: RouteError,
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  beforeLoad: async ({ context, preload }) => {
    const justRedirected = !preload && Date.now() - recent401At < 1_000
    if (justRedirected) recent401At = 0
    // Setup facts (reusing the handoff from appRoute) and session in parallel.
    const [{ needsSetup }, session] = await Promise.all([
      context.queryClient.fetchQuery({
        queryKey: keys.serverInfo,
        queryFn: api.setupStatus,
        staleTime: 5_000,
      }),
      justRedirected
        ? Promise.resolve(null)
        : context.queryClient.fetchQuery({
            queryKey: keys.session,
            queryFn: api.session,
            staleTime: 0,
          }),
    ])
    if (needsSetup) throw redirect({ to: "/setup" })
    if (session) {
      // A hovered link changes nothing, the saved destination included.
      if (preload) throw redirect({ to: "/" })
      // Signed in elsewhere meanwhile as someone else than this page holds:
      // it starts afresh, at the app's start.
      if (!notePerson(session.user.id)) {
        startAfresh(session.user.id)
        return new Promise<never>(() => {})
      }
      // On to the page that was asked for, or back to an invite being
      // accepted (signed in in another tab meanwhile).
      const next = takeDestination()
      const invite = pendingInvite()
      if (invite) {
        // Back to the invite page, maybe the one still mounted (signed in
        // elsewhere while on the way here): it would not drop the key.
        dropPendingInvite()
        throw redirect({ to: "/invite", hash: invite })
      }
      throw next ? redirect({ href: next }) : redirect({ to: "/" })
    }
    // Reached through a hovered link that found the session gone: nothing
    // changes until the page is really left.
    if (preload) return
    // Reached by going back, too: whatever session this tab had is over,
    // nothing it read waits for whoever signs in next, and the other tabs
    // check theirs.
    endSession()
    clearApiEtagCache()
    context.queryClient.removeQueries({
      predicate: ({ queryKey: [key] }) =>
        key !== keys.serverInfo[0] && key !== keys.session[0],
    })
    announceSession(null)
  },
  component: LoginPage,
})

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/setup",
  beforeLoad: async () => {
    const { needsSetup } = await api.setupStatus()
    if (!needsSetup) throw redirect({ to: "/login" })
  },
  component: SetupPage,
})

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: async ({ context, location, preload }) => {
    if (restarting && !preload) return new Promise<never>(() => {})
    const meState = context.queryClient.getQueryState<Me>(meQuery.queryKey)
    let me: Me | null
    if (
      meState?.data &&
      meState.status === "success" &&
      !meState.isInvalidated &&
      !isLeaving()
    ) {
      // Do not stall child route navigation on a 60 s stale /api/v1/me RTT;
      // revalidate in the background where the queryCache listener handles
      // background 401 -> /login and user swap -> startAfresh.
      me = meState.data
      if (Date.now() - meState.dataUpdatedAt >= 60_000)
        void context.queryClient.fetchQuery(meQuery).catch(() => undefined)
    } else {
      // Cold boot, after sign-out, after bfcache pageshow invalidation, or
      // after a failed background check: validate synchronously.
      checking++
      me = await signedInPerson(context.queryClient).finally(() => checking--)
    }
    // Started afresh meanwhile (another tab told of someone else): the
    // page being left decides nothing more, not even a page to come back to.
    if (restarting && !preload) return new Promise<never>(() => {})
    if (!me) {
      // A link only hovered: its click checks again and leaves the page.
      if (preload) throw redirect({ to: "/login" })
      // Signed out elsewhere or revoked: what was on its way belongs to the
      // session that ended. Leaving now, the tab does not reload on hearing
      // the other tabs find the same.
      endSession()
      clearApiEtagCache()
      noteLeaving()
      // A notification opened a page while signed out: back there after.
      // Not a page this tab showed to someone (its search, its tab), which
      // whoever signs in next would land on.
      if (location.pathname !== "/" && !holdsPerson())
        rememberDestination(location.href)
      // What was read goes with it, and the other tabs load afresh (someone
      // may have signed in there before the sign-in page could tell them),
      // whatever the setup check below answers. The person stays known: a
      // session of someone else found later (on the sign-in page, or going
      // back from it) starts the page afresh.
      context.queryClient.clear()
      announceSession(null)
      recent401At = Date.now()
      const status = await api.setupStatus()
      context.queryClient.setQueryData(keys.serverInfo, status)
      throw redirect({ to: status.needsSetup ? "/setup" : "/login" })
    }
    // Someone else than the page held (signed in elsewhere, then a reload
    // or a step back): not at this address, which was the person's before.
    if (!preload && !notePerson(me.user.id)) {
      startAfresh(me.user.id)
      return new Promise<never>(() => {})
    }
    // Start in a workspace this person can still open (they may have left
    // or been removed since this tab remembered it).
    const id = currentWorkspace()
    if (!id || !me.workspaces.some((w) => w.id === id)) {
      const fallback = me.defaultWorkspaceId ?? me.workspaces[0]?.id
      if (fallback) rememberWorkspace(fallback)
      else forgetWorkspace()
    }
  },
  component: AppShell,
})

/**
 * Requests used to print from here; they are PDFs now. An old link
 * downloads the request's PDF.
 */
const claimPrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/print/claim/$claimId",
  validateSearch: (search: Record<string, unknown>): { w?: string } => ({
    w:
      typeof search.w === "string" && UUID.test(search.w)
        ? search.w
        : undefined,
  }),
  beforeLoad: async ({ context, search, params }) => {
    if (search.w) pinWorkspaceToTab(search.w)
    const me = await signedInPerson(context.queryClient)
    // Started afresh meanwhile: not on to an address of the person before.
    if (restarting) return new Promise<never>(() => {})
    if (!me) throw redirect({ to: "/login" })
    window.location.replace(
      search.w
        ? urlPath`/api/v1/claims/${params.claimId}/pdf?w=${search.w}`
        : urlPath`/api/v1/claims/${params.claimId}/pdf`
    )
  },
  component: () => null,
})

/** An invite or password-reset link: works signed in or out. */
const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invite",
  component: InvitePage,
})

/**
 * An app asking to connect over OAuth (server/oauth.ts): sign in first, as
 * anywhere else, and back here to consent. An error Better Auth sends here
 * needs no session. The public demo has no OAuth: not found there.
 */
const oauthConsentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/oauth/consent",
  beforeLoad: async ({ context, location, preload }) => {
    const { demo } = await context.queryClient.fetchQuery({
      queryKey: keys.serverInfo,
      queryFn: api.setupStatus,
      staleTime: 5_000,
    })
    if (demo) throw notFound()
    if (new URLSearchParams(location.searchStr).has("error")) return
    const session = await context.queryClient.fetchQuery({
      queryKey: keys.session,
      queryFn: api.session,
      staleTime: 0,
    })
    if (session || preload) return
    rememberDestination(location.href)
    throw redirect({ to: "/login" })
  },
  component: OAuthConsentPage,
})

/** A password-reset link from a server admin: works signed out. */
const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  component: ResetPasswordPage,
})

/** A payback request opened from a share link: public and read-only. */
const sharedClaimRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/s",
  loader: ({ context }) => {
    if (typeof window === "undefined" || window.location.hash.length <= 1)
      return
    const token = window.location.hash.slice(1)
    void context.queryClient.prefetchQuery({
      queryKey: ["shared-claim", token],
      queryFn: () => api.publicClaim(token),
      retry: 1,
    })
  },
  component: SharedClaimPage,
})

/*
 * Each page's data is loaded before it shows (on hover or focus of a link,
 * otherwise on the click), so a page never opens on a placeholder that
 * turns into something else a moment later. Data already in the cache is
 * used at once and refreshed in the background; see warm().
 */
const overviewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  loader: ({ context, abortController, preload }) =>
    warm(
      context.queryClient,
      { signal: abortController.signal, preload },
      overviewSummaryQuery,
      catalogQuery,
      moneyOwedQuery
    ),
  component: OverviewPage,
})

export type PaymentsSearch = {
  q?: string
  service?: string
  account?: string
  kind?: "subscription" | "one_time" | "top_up" | "refund"
  view?: "all" | "review" | "excluded"
}

/** The payments page's address; a value of the wrong kind is dropped. */
export const paymentsSearch = (
  search: Record<string, unknown>
): PaymentsSearch => ({
  q: text(search.q),
  service: text(search.service),
  account: text(search.account),
  kind: oneOf(search.kind, [
    "subscription",
    "one_time",
    "top_up",
    "refund",
  ] as const),
  view: oneOf(search.view, ["all", "review", "excluded"] as const),
})

/**
 * Whether an address is the given page, as the router matches it: with or
 * without a trailing slash, in any case.
 */
export const isPage = (pathname: string, page: string) => {
  const clean = (path: string) =>
    (path.replace(/\/+$/, "") || "/").toLowerCase()
  return clean(pathname) === clean(page)
}

/** Longest search the server takes. */
export const PAYMENTS_QUERY_MAX = 120

/** What the payments list asks the server for, from the page's address. */
export function paymentsFilter(search: PaymentsSearch, q = search.q) {
  return {
    q: q?.trim().slice(0, PAYMENTS_QUERY_MAX) || undefined,
    service: search.service,
    account: search.account,
    kind: search.kind,
    view: search.view,
  }
}

const paymentsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/payments",
  validateSearch: paymentsSearch,
  // Entering the page waits for its first page of results. Filtering and
  // typing on it do not: the list keeps its rows while the next ones load.
  shouldReload: ({ cause }) => cause !== "stay",
  loader: ({ context, location, abortController, preload }) => {
    const search = paymentsSearch(location.search)
    return warm(
      context.queryClient,
      { signal: abortController.signal, preload },
      overviewSummaryQuery,
      catalogQuery,
      paymentsQuery(paymentsFilter(search))
    )
  },
  component: PaymentsPage,
})

const subscriptionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/subscriptions",
  loader: ({ context, abortController, preload }) =>
    warm(
      context.queryClient,
      { signal: abortController.signal, preload },
      summaryQuery,
      catalogQuery
    ),
  component: SubscriptionsPage,
})

export const serviceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/services/$serviceId",
  loader: ({ context, params, abortController, preload }) =>
    warm(
      context.queryClient,
      { signal: abortController.signal, preload },
      serviceSummaryQuery(params.serviceId),
      catalogQuery
    ),
  component: ServicePage,
})

export type MoneySearch = { tab?: "reimbursements" | "methods" }
export const moneySearch = (search: Record<string, unknown>): MoneySearch => ({
  tab: oneOf(search.tab, ["reimbursements", "methods"] as const),
})

const spendingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/spending",
  // The page opens on the current month in the currency last looked at
  // here (else the default), with the month's lines below, both asked for
  // at once.
  loader: ({ context, abortController, preload }) =>
    warm(
      context.queryClient,
      { signal: abortController.signal, preload },
      spendingQuery(undefined, rememberedSpendingCurrency()),
      operationsQuery({
        range: "month",
        filter: "all",
        category: null,
        q: "",
      }),
      spendingCatalogScopedQuery,
      catalogQuery,
      moneyOwedQuery,
      overviewSummaryQuery
    ),
  component: SpendingPage,
})
const moneyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/money",
  validateSearch: moneySearch,
  // Entering waits for the open tab's data; switching tabs does not (the
  // other tab shows its own loading the first time).
  shouldReload: ({ cause }) => cause !== "stay",
  loader: ({ context, location, abortController, preload }) =>
    moneySearch(location.search).tab === "methods"
      ? warm(
          context.queryClient,
          { signal: abortController.signal, preload },
          cardTotalsQuery,
          catalogQuery
        )
      : warm(
          context.queryClient,
          { signal: abortController.signal, preload },
          summaryQuery,
          catalogQuery,
          moneyQuery
        ),
  component: MoneyPage,
})

const SETTINGS_SECTIONS = [
  "general",
  "notifications",
  "workspace",
  "server",
  "appearance",
  "statements",
  "data",
  "api",
  "security",
  "about",
] as const
export type SettingsSearch = {
  section?: (typeof SETTINGS_SECTIONS)[number]
}
export const settingsSearch = (
  search: Record<string, unknown>
): SettingsSearch => ({ section: oneOf(search.section, SETTINGS_SECTIONS) })

const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/settings",
  validateSearch: settingsSearch,
  // The section's code with the page's data, so it opens whole.
  loader: ({ context, location, abortController, preload }) =>
    Promise.all([
      warm(
        context.queryClient,
        { signal: abortController.signal, preload },
        catalogQuery
      ),
      guardWarm(
        abortController.signal,
        loadSection(settingsSearch(location.search).section)
      ),
      // Server admins: the Updates block at the top of the server section.
      settingsSearch(location.search).section === "server" &&
        isUpdateAdmin(context.queryClient.getQueryData<Me>(keys.me)) &&
        warm(
          context.queryClient,
          { signal: abortController.signal, preload },
          updateQuery
        ),
    ]),
  component: SettingsPage,
})

const routeTree = rootRoute.addChildren([
  loginRoute,
  setupRoute,
  claimPrintRoute,
  sharedClaimRoute,
  inviteRoute,
  resetPasswordRoute,
  oauthConsentRoute,
  appRoute.addChildren([
    overviewRoute,
    spendingRoute,
    paymentsRoute,
    subscriptionsRoute,
    moneyRoute,
    serviceRoute,
    settingsRoute,
  ]),
])

export const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  // The query cache decides what is fresh; the router always asks it.
  defaultPreloadStaleTime: 0,
  // Back on a page whose data is gone (another workspace, an evicted
  // cache), wait for it as on first entry instead of rendering without it.
  defaultStaleReloadMode: "blocking",
  defaultPendingMinMs: 0,
  // A slow load keeps the current page (with the progress bar in the
  // header) for up to a second before the target's own placeholder shows.
  defaultPendingComponent: PagePending,
  scrollRestoration: true,
})

/**
 * On the way into the app (from the sign-in page, or a first load), where
 * what loads is the signed-in person's data.
 */
const entering = () =>
  router.state.status === "pending" &&
  router
    .matchRoutes(router.state.location)
    .some((m) => m.routeId === appRoute.id)

/** In the app: the page shows the signed-in person's data. */
const inApp = () => router.state.matches.some((m) => m.routeId === appRoute.id)

/**
 * Outside the app (a public page, the sign-in page): nothing of the person
 * is on screen, and their profile is read anew on the way back in, where
 * the person is checked. A page that names who is signed in (an invite)
 * reads it again. A read on its way is left to finish, since a move to the
 * sign-in page may wait for it and a cancelled one would fail the move,
 * and the page reads once more after it: it may have been answered before
 * the change.
 */
const idle = (query: Query) => query.state.fetchStatus === "idle"
function sessionChangedOutside(dropProfile: boolean) {
  if (dropProfile)
    queryClient.removeQueries({ queryKey: meQuery.queryKey, predicate: idle })
  const late = queryClient.isFetching({ queryKey: keys.session }) > 0
  void queryClient
    .invalidateQueries({ queryKey: keys.session }, { cancelRefetch: false })
    .then(() =>
      late ? queryClient.invalidateQueries({ queryKey: keys.session }) : null
    )
    .catch(() => undefined)
}

/**
 * Signed out in another tab: stop showing anything private here too. A
 * session another tab found gone (revoked, expired), or a sign-in there as
 * someone else, loads this tab afresh: nothing it read or typed for the
 * person before, a form left open included, outlives it, and the load goes
 * to sign in or opens the app as whoever is signed in now. Heard from the
 * first load on, not once the page has drawn: a message that comes while
 * its first profile read is on its way counts too.
 */
if (typeof window !== "undefined") {
  onSignOutElsewhere(() => {
    // Started afresh already: the page that loads checks for itself.
    if (restarting) return
    noteSignOutElsewhere()
    forgetWorkspace()
    clearApiEtagCache()
    // A page that shows no one's data (the public payer page, an invite, a
    // password reset, the sign-in page) stays where it is. What it does not
    // read itself goes, since it may be what the app read for the person.
    if (!inApp() && !entering()) {
      queryClient.removeQueries({ type: "inactive", predicate: idle })
      sessionChangedOutside(true)
      return
    }
    queryClient.clear()
    noteLeaving()
    void router.navigate({ to: "/login" })
  })
  onSessionElsewhere((who, holds) => {
    if (restarting) return
    // On the way into the app with someone's profile read or on its way:
    // what loads may be theirs, so another person, or none, starts afresh
    // rather than let it show.
    if (entering() && !isLeaving() && who !== holds) {
      startAfresh(who)
      return
    }
    if (!inApp()) {
      sessionChangedOutside(!who || who !== holds)
      return
    }
    // On its way to sign in already: a reload would bring back the page
    // being left. The same person signed in again: nothing to drop. No
    // one's data shown yet: its own check is on its way.
    if (isLeaving() || !holds || (who && who === holds)) return
    startAfresh(who)
  })
  // A page the browser brings back from its cache reads the profile
  // again: the session may have ended or changed hands meanwhile.
  const shown = (event: PageTransitionEvent) => {
    if (event.persisted)
      void queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
  }
  window.addEventListener("pageshow", shown)
}

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
