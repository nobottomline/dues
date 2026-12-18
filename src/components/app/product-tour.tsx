import type { Placement } from "@floating-ui/dom"
import { useQueryClient } from "@tanstack/react-query"
import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { isLive, type AccountSummary } from "@shared/analytics"
import type { LedgerSummary } from "@shared/ledger-reads"
import { toast } from "@/lib/toast"
import { ChunkBoundary } from "@/components/app/chunk-boundary"
import { Logo } from "@/components/app/logo"
import { usePaymentDialog } from "@/components/app/payment-dialog"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api, type Catalog, type MoneyView } from "@/lib/api"
import { lazyComponent } from "@/lib/lazy-component"
import {
  catalogQuery,
  keys,
  moneyQuery,
  spendingCatalogScopedQuery,
  summaryQuery,
  useCanEdit,
  useMe,
  useServerInfo,
} from "@/lib/queries"
import { setTourFocus } from "@/lib/tour-focus"
import { workspaceSession } from "@/lib/workspace"
import { isPage } from "@/router"

/**
 * The product tour: a short walk through this ledger, on the screens it
 * really lives on. Each step opens a page, lifts one section out of the
 * dimmed app and says the one thing that section is easy to misread; the
 * button that leads on names where it goes.
 *
 * It is offered once (a small card they can skip); finishing or skipping is
 * remembered on the server, so it does not come back on another device.
 * The public demo remembers per browser instead (its account is shared).
 * It can be taken again from Settings.
 */

/** Where a step happens. */
type Where =
  | { to: "/" | "/spending" | "/subscriptions" | "/money" }
  | { to: "/services/$serviceId"; serviceId: string }

export type Step = {
  id: string
  where: Where
  /** `data-tour` anchors, first visible wins. */
  targets: string[]
  /** Anchors on a phone, where a page-wide band would be cut off. */
  narrow?: string[]
  /**
   * Anchors for a screen that cannot hold the one above and the card both:
   * the smallest part of the section the step still means something about.
   */
  compact?: string[]
  title: MessageKey
  body: MessageKey
  /** Where the card sits beside its target on a wide screen. */
  placement?: Placement
  /** The button that leads on, naming its destination. */
  lead: MessageKey
  /** The same button on a card too narrow for that name. */
  leadShort?: MessageKey
  /** Name of the service the lead button opens, for its label. */
  leadName?: string
  /** The last step of a first-use walk hands over to a real action. */
  handoff?: "payment"
}

const Spotlight = lazyComponent(() =>
  import("./tour-spotlight").then((m) => m.Spotlight)
)

/**
 * How long the walk waits for what it cannot do without: the plan and the
 * step's own code when it starts, a step's page as it moves on. Past that
 * it says so and ends, rather than leaving the app dimmed over nothing.
 */
const WAIT_LIMIT_MS = 12_000

/** The pathname a step is shown at. */
export const stepPath = (step: Step) =>
  step.where.to === "/services/$serviceId"
    ? `/services/${step.where.serviceId}`
    : step.where.to

/** What the router needs to fill the step's address. */
const routeParams = (step: Step) =>
  step.where.to === "/services/$serviceId"
    ? { serviceId: step.where.serviceId }
    : undefined

/**
 * What the button leading to `step` says. Every destination has a short
 * form as well, for a card with no room for the name of the page it opens.
 */
const destination = (
  step: Step
): Pick<Step, "lead" | "leadShort" | "leadName"> => {
  const short = { leadShort: "tour.go.next" } as const
  switch (step.where.to) {
    case "/":
      return { lead: "tour.go.overview", ...short }
    case "/spending":
      return { lead: "tour.go.spending", ...short }
    case "/subscriptions":
      return { lead: "tour.go.subscriptions", ...short }
    case "/money":
      return { lead: "tour.go.money", ...short }
    case "/services/$serviceId":
      return { lead: "tour.go.service", leadName: step.leadName, ...short }
  }
}

/**
 * The walk through this ledger. Only sections that hold something are
 * visited, so no step ever points at an empty screen: an empty ledger gets
 * one first-use step instead, which hands an editor into their first
 * payment, and a ledger with only part of the picture (no statements yet,
 * nothing owed) gets the steps it has.
 */
function planTour(input: {
  summary: LedgerSummary
  catalog: Catalog
  money: MoneyView
  spendingAccounts: number
  canEdit: boolean
}) {
  const { summary, catalog, money, spendingAccounts, canEdit } = input
  const populated = summary.paymentCount > 0

  // The subscription the walk drills into: one that is running, with a next
  // charge and the most history behind it. Archived accounts are out: both
  // pages leave them off by default, so no step could point at one.
  const archived = new Set(
    catalog.accounts.filter((a) => a.archivedAt).map((a) => a.id)
  )
  // One pass, not a sort: only the first of them is ever walked, and ties
  // keep the order the ledger reads them in.
  let live: AccountSummary | undefined
  if (populated)
    for (const s of summary.summaries)
      if (
        isLive(s.status) &&
        !archived.has(s.accountId) &&
        (!live || compareForTour(s, live) < 0)
      )
        live = s
  const serviceId = live?.serviceId
  const service = serviceId
    ? catalog.services.find((s) => s.id === serviceId)
    : undefined

  // The payer the walk ends on: whoever has the most still to come, counted
  // in records rather than money, which no sum can mix across currencies.
  const open = new Map<string, number>()
  // Which of the two figures beside a payer's name their money is actually
  // in, so a screen with room for only one of them does not mark a zero.
  const waiting = new Set<string>()
  const note = (partyId: string) =>
    open.set(partyId, (open.get(partyId) ?? 0) + 1)
  for (const claim of money.claims)
    if (claim.outstandingMinor > 0) note(claim.partyId)
  for (const pending of money.toRequest) {
    note(pending.partyId)
    waiting.add(pending.partyId)
  }
  // Looked up by id rather than searched for, and taken in one pass: the
  // first payer with the most to come, counted in the order above.
  const parties = new Map(money.parties.map((p) => [p.id, p]))
  let payer: MoneyView["parties"][number] | undefined
  let most = 0
  for (const [partyId, count] of open)
    if (count > most) {
      const party = parties.get(partyId)
      if (party) {
        payer = party
        most = count
      }
    }

  const steps: Step[] = []
  steps.push(
    populated
      ? {
          id: "month",
          where: { to: "/" },
          targets: ["overview-month"],
          narrow: ["overview-month-figure"],
          compact: ["overview-month-amount"],
          title: "tour.month.title",
          body: "tour.month.body",
          placement: "bottom-start",
          lead: "tour.finish",
        }
      : {
          id: "first",
          where: { to: "/" },
          targets: ["ledger-empty"],
          title: "tour.first.title",
          // A viewer cannot record anything, so they are told what this
          // ledger will show them instead of how to fill it, and the walk
          // simply ends. An editor is handed straight into the first
          // payment the step talks about.
          body: canEdit ? "tour.first.body" : "tour.first.viewerBody",
          placement: "bottom",
          lead: "tour.finish",
          handoff: canEdit ? "payment" : undefined,
        }
  )
  if (spendingAccounts > 0)
    steps.push({
      id: "spend",
      where: { to: "/spending" },
      targets: ["spending-total"],
      narrow: ["spending-total-figure"],
      compact: ["spending-total-amount"],
      title: "tour.spend.title",
      body: "tour.spend.body",
      placement: "bottom-start",
      lead: "tour.finish",
    })
  if (live && service) {
    steps.push({
      id: "subs",
      where: { to: "/subscriptions" },
      targets: ["subs-live"],
      // The row holds the name, the status and the cost beside the
      // timeline, and stacks them all on a phone. A screen with no room
      // for that and a card both keeps the timeline, which is the one
      // thing this step talks about.
      compact: ["subs-timeline"],
      title: "tour.subs.title",
      body: "tour.subs.body",
      placement: "bottom-start",
      lead: "tour.finish",
    })
    steps.push({
      id: "service",
      where: { to: "/services/$serviceId", serviceId: service.id },
      // The same account the step before marked, on its own page: the row
      // carries the status, the renewal setting and the next charge the
      // step talks about. The timeline is the fallback for a row the page
      // does not show (an account archived since the walk was planned).
      targets: ["service-account", "service-timeline"],
      // No next charge means no date on the row, and the step says what
      // the row really shows rather than promising one.
      title: live.nextDueOn ? "tour.service.title" : "tour.service.noDueTitle",
      body: live.nextDueOn ? "tour.service.body" : "tour.service.noDueBody",
      placement: "bottom-start",
      lead: "tour.finish",
      leadName: service.name,
    })
  }
  if (payer)
    steps.push({
      id: "owed",
      where: { to: "/money" },
      targets: ["money-owed"],
      // On a screen with room for one figure rather than the whole row,
      // the one this payer's money is in: what is waiting to be requested
      // where there is any, and what is already owed where there is not.
      compact: waiting.has(payer.id)
        ? ["money-to-request", "money-owed-amount"]
        : ["money-owed-amount", "money-to-request"],
      title: "tour.owed.title",
      body: "tour.owed.body",
      placement: "bottom-start",
      lead: "tour.finish",
    })

  // Each button names the step it leads to; the last one closes, or hands
  // the person into the action its screen is about.
  const walk: Step[] = steps.map((step, i) => {
    const next = steps[i + 1]
    if (next) return { ...step, ...destination(next) }
    return step.handoff === "payment"
      ? { ...step, lead: "action.addPayment", leadShort: "action.addPayment" }
      : { ...step, lead: "tour.finish", leadShort: "tour.finishShort" }
  })

  return {
    steps: walk,
    focus: {
      accountId: live?.accountId ?? null,
      partyId: payer?.id ?? null,
    },
  }
}

/** A next charge first, then the longest history. */
const compareForTour = (a: AccountSummary, b: AccountSummary) =>
  Number(!!b.nextDueOn) - Number(!!a.nextDueOn) ||
  b.segments.length - a.segments.length ||
  b.paymentCount - a.paymentCount ||
  (b.lastPaidOn ?? "").localeCompare(a.lastPaidOn ?? "")

// The browser's own memory: the demo's shared account has no server-side
// flag, and for everyone else it covers a save that failed (sent again on
// the next visit). Keys are per account.
const localKey = (userId: string, demo: boolean) =>
  demo ? "dues.tour.done.demo" : `dues.tour.done.${userId}`
const readLocal = (key: string) => {
  try {
    return localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}
const writeLocal = (key: string) => {
  try {
    localStorage.setItem(key, "1")
  } catch {
    /* storage unavailable */
  }
}

// Settings asks for the tour again through this, saying where focus goes
// back to afterwards.
const starters = new Set<(from: HTMLElement | null) => void>()
export const startTour = () => {
  const from =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  starters.forEach((start) => start(from))
}

/**
 * Where the person stood when the tour started, to be put back. The walk
 * takes that page off screen, so what had focus is remembered by its id as
 * well as by the element: the element itself does not survive.
 */
type Origin = {
  href: string
  x: number
  y: number
  focus: HTMLElement | null
  focusId: string | null
}

/**
 * Puts the page back as the tour found it, once the page it returned to has
 * drawn: its scroll, and the control the tour was started from.
 */
function putBack(back: Origin | null, restore: boolean) {
  let frames = 0
  const tick = () => {
    const el = back?.focus?.isConnected
      ? back.focus
      : back?.focusId
        ? document.getElementById(back.focusId)
        : null
    // The page the walk left is drawn again a frame or two after the
    // address goes back; its control is waited for, briefly.
    if (frames++ < 12 && !el && (back?.focusId || frames < 2)) {
      requestAnimationFrame(tick)
      return
    }
    if (restore && back) window.scrollTo(back.x, back.y)
    // Neither reach moves the page: the scroll just put back is the one the
    // tour found, not wherever the control it focuses happens to sit.
    if (el) el.focus({ preventScroll: true })
    else document.getElementById("main-content")?.focus({ preventScroll: true })
  }
  requestAnimationFrame(tick)
}

/**
 * Puts the app out of reach for as long as the walk stands over it: no
 * clicks through the window, no focus, nothing for screen readers, and none
 * of the app's own shortcuts (N, ⌘K) behind the dim. Held once for the whole
 * walk, from the moment it starts being planned, so the app never comes back
 * to life for a frame between two steps. Safari 15.4 lacks `inert`, so it is
 * paired with aria-hidden and pointer-events: none.
 */
function holdApp() {
  const app = document.getElementById("root")
  if (!app) return () => {}
  const prevAriaHidden = app.getAttribute("aria-hidden")
  const prevPointerEvents = app.style.pointerEvents
  app.inert = true
  app.setAttribute("aria-hidden", "true")
  app.style.pointerEvents = "none"
  return () => {
    app.inert = false
    if (prevAriaHidden === null) app.removeAttribute("aria-hidden")
    else app.setAttribute("aria-hidden", prevAriaHidden)
    app.style.pointerEvents = prevPointerEvents
  }
}

type ManualStart = { origin: Origin; seq: number }

/**
 * Lightweight gate mounted in AppShell: returning users with `tourDoneAt` set
 * never subscribe to `useRouterState` and never read `localStorage` on render.
 */
export function ProductTour() {
  const me = useMe()
  const info = useServerInfo()
  const client = useQueryClient()
  const router = useRouter()
  const [manual, setManual] = useState<ManualStart | null>(null)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const [storageTick, setStorageTick] = useState(0)

  const demo = info.data?.demo === true
  const userId = me.data?.user.id
  const serverDone = !!me.data?.tourDoneAt
  const mightOffer = !!me.data && !!info.data && (demo || !serverDone)
  const key = userId && mightOffer ? localKey(userId, demo) : null

  useEffect(() => {
    const start = (from: HTMLElement | null) => {
      setManual((prev) => ({
        origin: {
          href: router.state.location.href,
          x: window.scrollX,
          y: window.scrollY,
          focus: from,
          focusId: from?.id || null,
        },
        seq: (prev?.seq ?? 0) + 1,
      }))
    }
    starters.add(start)
    return () => {
      starters.delete(start)
    }
  }, [router])

  // Another tab of the demo finished it: stop offering it here too.
  useEffect(() => {
    if (!mightOffer) return
    const sync = (e: StorageEvent) => {
      if (e.key?.startsWith("dues.tour.done")) setStorageTick((n) => n + 1)
    }
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [mightOffer])

  const seenHere = useMemo(() => {
    void storageTick
    if (!key) return false
    return dismissedKey === key || readLocal(key)
  }, [key, dismissedKey, storageTick])

  // A save that did not reach the server last time is sent again.
  useEffect(() => {
    if (demo || !userId || serverDone || !seenHere) return
    void api
      .setTour(true)
      .then(() => client.invalidateQueries({ queryKey: keys.me }))
      .catch(() => undefined)
  }, [client, demo, userId, serverDone, seenHere])

  const canOffer = mightOffer && !seenHere
  if (!manual && !canOffer) return null

  return (
    <ProductTourRunner
      key={`${userId ?? "anon"}:${manual?.seq ?? 0}`}
      demo={demo}
      storageKey={userId ? localKey(userId, demo) : null}
      canOffer={canOffer}
      initialOrigin={manual?.origin ?? null}
      autoStart={manual !== null}
      onDismissLocal={setDismissedKey}
      onEnd={() => setManual(null)}
    />
  )
}

function ProductTourRunner({
  demo,
  storageKey: key,
  canOffer,
  initialOrigin,
  autoStart,
  onDismissLocal,
  onEnd,
}: {
  demo: boolean
  storageKey: string | null
  canOffer: boolean
  initialOrigin: Origin | null
  autoStart: boolean
  onDismissLocal: (key: string) => void
  onEnd: () => void
}) {
  const { t } = useI18n()
  const client = useQueryClient()
  const canEdit = useCanEdit()
  const payment = usePaymentDialog()
  const navigate = useNavigate()
  const router = useRouter()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const settled = useRouterState({ select: (s) => s.status === "idle" })
  // "auto": offer it if this person has not seen it; "off": dismissed.
  const [mode, setMode] = useState<"auto" | "off" | "opening" | "tour">(
    autoStart ? "opening" : "auto"
  )
  const [steps, setSteps] = useState<Step[]>([])
  const [index, setIndex] = useState(0)
  const origin = useRef<Origin | null>(initialOrigin)
  const phase =
    mode === "tour" || mode === "opening"
      ? mode
      : mode === "auto" && canOffer
        ? "invite"
        : "off"

  // The pathname the step on screen belongs to. A move away from it, once
  // the step has arrived, is the person's own (a swipe back, the browser's
  // buttons), and ends the tour where they went rather than pulling them
  // back.
  const expected = useRef<string | null>(null)
  const arrived = useRef(false)

  // From the moment the walk starts being planned until it ends, including
  // the beats where a step's page is still on its way.
  const standing = phase === "opening" || phase === "tour"
  useEffect(() => (standing ? holdApp() : undefined), [standing])

  useEffect(() => {
    return () => {
      // The shell going away (another workspace, signing out) takes the
      // walk with it: no page stays marked for a tour that is not running.
      setTourFocus(null)
    }
  }, [])

  /**
   * Builds the walk from what this ledger holds. Everything it reads is
   * what the pages it opens read anyway (the overview's own loader fills
   * most of it), so the tour adds no reads of its own beyond the page it
   * is about to show.
   */
  const open = useCallback(async () => {
    const [summary, catalog, money, spending] = await Promise.all([
      client.ensureQueryData(summaryQuery),
      client.ensureQueryData(catalogQuery),
      client.ensureQueryData(moneyQuery),
      client.ensureQueryData(spendingCatalogScopedQuery),
    ])
    return planTour({
      summary,
      catalog,
      money,
      spendingAccounts: spending.accounts.length,
      canEdit,
    })
  }, [canEdit, client])

  /**
   * Ends the walk without marking it as seen, so the offer stands on the
   * next visit: a page that never arrives, code that will not load, a
   * workspace swapped under it. The person is left where they stand, with a
   * way to take the walk again.
   */
  const abandon = useCallback(
    (say: "quietly" | "error") => {
      setMode("off")
      setSteps([])
      setTourFocus(null)
      expected.current = null
      arrived.current = false
      origin.current = null
      onEnd()
      if (say === "error")
        toast.error(t("common.error"), {
          action: { label: t("common.retry"), onClick: () => startTour() },
        })
    },
    [onEnd, t]
  )

  /**
   * Ends the walk, and remembers it as taken. "back" puts the page the tour
   * started from back as it was; "stay" leaves the person where they are,
   * which is what their own step out of the walk wants; "handoff" leaves
   * them there and keeps its hands off focus, which the action it handed
   * them into takes for itself.
   */
  const close = useCallback(
    (how: "back" | "stay" | "handoff") => {
      setMode("off")
      setSteps([])
      setTourFocus(null)
      expected.current = null
      arrived.current = false
      if (key) {
        writeLocal(key)
        onDismissLocal(key)
      }
      onEnd()
      if (!demo)
        void api
          .setTour(true)
          .then(() => client.invalidateQueries({ queryKey: keys.me }))
          .catch(() => undefined)
      const back = origin.current
      origin.current = null
      // Handed over to an action: the person stays on the screen it belongs
      // to, with their place in history untouched either way.
      const home =
        how === "back" && back && back.href !== router.state.location.href
          ? navigate({
              href: back.href,
              replace: true,
              resetScroll: false,
            }).catch(() => undefined)
          : Promise.resolve()
      // Focus goes back where the tour was started from, or to the page.
      // A handover is left alone: the dialog it opens takes focus a beat
      // later, and nothing here may reach past it.
      if (how !== "handoff")
        void home.then(() =>
          putBack(how === "back" ? back : null, how === "back")
        )
    },
    [client, demo, key, navigate, onDismissLocal, onEnd, router]
  )

  // Starting: the walk is planned, and the step's own code fetched beside
  // it, before the first step shows. Its length then never changes under the
  // person and the first step is not a second wait. Escape calls it off, and
  // a plan that never arrives does not hold the app dimmed for ever.
  useEffect(() => {
    if (mode !== "opening") return
    let alive = true
    const session = workspaceSession()
    const timer = setTimeout(() => {
      if (!alive) return
      alive = false
      abandon("error")
    }, WAIT_LIMIT_MS)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
        alive = false
        close("back")
        return
      }
      // The app behind the dim is out of reach, so its own shortcuts are
      // too: N or ⌘K here would open a dialog over a walk still on its
      // way. Tab, Enter and Space reach nothing and are left alone, so a
      // keyboard is never trapped.
      if (!["Tab", "Enter", " "].includes(e.key)) e.stopPropagation()
    }
    // The browser's own back while the walk is being planned: the person is
    // on their way out, so the plan is dropped where they landed rather
    // than opening its first page on top of them. Nothing is marked as
    // taken, so the offer stands on their next visit.
    const leave = () => {
      alive = false
      abandon("quietly")
    }
    window.addEventListener("popstate", leave)
    window.addEventListener("keydown", onKey, { capture: true })
    void Promise.all([open(), Spotlight.preload()]).then(
      ([plan]) => {
        if (!alive) return
        // A workspace or a session swapped while it was being planned: the
        // walk belongs to a ledger that is no longer on screen.
        if (session !== workspaceSession()) {
          abandon("quietly")
          return
        }
        if (plan.steps.length === 0) {
          close("back")
          return
        }
        setTourFocus(plan.focus)
        setSteps(plan.steps)
        setIndex(0)
        setMode("tour")
      },
      () => {
        // Nothing to walk through without the ledger, or without the step's
        // code: say so and leave the offer for the next visit.
        if (alive) abandon("error")
      }
    )
    return () => {
      alive = false
      clearTimeout(timer)
      window.removeEventListener("popstate", leave)
      window.removeEventListener("keydown", onKey, { capture: true })
    }
  }, [abandon, close, mode, open])

  const step = mode === "tour" ? steps[Math.min(index, steps.length - 1)] : null

  /**
   * Whether the step's page is still on its way. Until the router has
   * settled there, the step is about a section of a page that is not on
   * screen: the app stays dimmed and whole, with nothing cut out of it, so
   * no window from the step before is left over a page it does not belong
   * to and no step is read against the wrong screen.
   */
  const pending = !!step && !(settled && isPage(path, stepPath(step)))

  // The step's own page, put in place of the current address so the walk
  // leaves no trail in history.
  useEffect(() => {
    if (!step) return
    const to = stepPath(step)
    expected.current = to
    arrived.current = isPage(router.state.location.pathname, to)
    if (arrived.current) return
    let alive = true
    void navigate({
      to: step.where.to as "/",
      params: routeParams(step) as never,
      search: {} as never,
      replace: true,
      resetScroll: false,
    }).catch(() => {
      // The page refused to open (its code or its data): the walk cannot
      // stand on a page that is not there.
      if (alive) abandon("error")
    })
    return () => {
      alive = false
    }
  }, [abandon, navigate, router, step])

  // A page that never arrives: the walk says so and ends rather than
  // leaving the app dimmed over a step nobody can read.
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(() => abandon("error"), WAIT_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [abandon, pending])

  // The browser's own back or forward while a step's page is still on its
  // way: the person is on their way out, so the walk ends where they land
  // instead of pulling them onto a page they stepped away from. Once a step
  // has arrived, the watch on the address below does the same.
  useEffect(() => {
    if (!step) return
    const leave = () => {
      if (!arrived.current) close("stay")
    }
    window.addEventListener("popstate", leave)
    return () => window.removeEventListener("popstate", leave)
  }, [close, step])

  // The next step's page and data, while this one is being read: the move
  // is then a frame, not a wait on a chunk.
  useEffect(() => {
    if (!step) return
    const next = steps[index + 1]
    if (!next) return
    const timer = setTimeout(() => {
      void router
        .preloadRoute({
          to: next.where.to as "/",
          params: routeParams(next) as never,
          search: {} as never,
        })
        .catch(() => undefined)
    }, 200)
    return () => clearTimeout(timer)
  }, [index, router, step, steps])

  // Left the step's page without the tour: it ends there.
  useEffect(() => {
    if (!step || !settled) return
    const to = expected.current
    if (!to) return
    if (isPage(path, to)) {
      arrived.current = true
      return
    }
    if (arrived.current) close("stay")
  }, [close, path, settled, step])

  if (phase === "invite")
    return (
      <Invite
        onStart={() => {
          origin.current = {
            href: router.state.location.href,
            x: window.scrollX,
            y: window.scrollY,
            focus: null,
            focusId: null,
          }
          setIndex(0)
          setMode("opening")
        }}
        onSkip={() => close("back")}
      />
    )
  // Planning the walk: the app dims at once, so the tour visibly begins
  // however it was started, and the step that follows carries that same dim
  // on without a break.
  if (phase === "opening") return <Preparing />
  if (step) {
    const safeIndex = Math.min(index, steps.length - 1)
    const last = safeIndex === steps.length - 1
    return (
      <ChunkBoundary
        onError={() => {
          setMode("off")
          setSteps([])
          setTourFocus(null)
          toast.error(t("common.error"), {
            action: {
              label: t("action.reloadPage"),
              onClick: () => window.location.reload(),
            },
          })
        }}
      >
        <Spotlight
          step={step}
          pending={pending}
          index={safeIndex}
          total={steps.length}
          lead={t(step.lead, step.leadName ? { name: step.leadName } : {})}
          leadShort={t(step.leadShort ?? step.lead)}
          onPrev={() => setIndex(Math.max(0, safeIndex - 1))}
          onNext={() => {
            if (!last) {
              setIndex(safeIndex + 1)
              return
            }
            // The last step of a first-use walk hands the person into the
            // action it is about. The walk is wound up first, so the form
            // opens over the page rather than over a tour on its way out.
            if (step.handoff === "payment") {
              close("handoff")
              payment.open()
              return
            }
            close("back")
          }}
          onClose={() => close("back")}
          // The section the step is about never appeared: the page it is on
          // failed to load it, or the row is gone. Rather than stand a card
          // over an app nobody can reach, the walk gives the app back, so
          // the page's own way out of the error is a press away.
          onMissing={() => abandon("error")}
        />
      </ChunkBoundary>
    )
  }
  return null
}

/**
 * The app dimmed while the walk is planned. The step's own glass takes over
 * this dim where it leaves off, so the two never cross-fade.
 */
function Preparing() {
  return createPortal(
    <div
      aria-hidden
      // It holds the page as any modal does, and says so, so nothing the
      // app offers behind it acts while it stands (OPEN_MODAL,
      // src/lib/dialogs.ts).
      data-page-held=""
      className="fixed inset-0 z-[70] bg-scrim backdrop-blur-[3px] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:[--tw-animation-duration:200ms]"
    />,
    document.body
  )
}

function Invite({
  onStart,
  onSkip,
}: {
  onStart: () => void
  onSkip: () => void
}) {
  const { t } = useI18n()
  return createPortal(
    <div
      role="dialog"
      // An offer beside the page, not a modal: the app's shortcuts still
      // work and nothing waits for it (OPEN_MODAL, src/lib/dialogs.ts).
      // Over the page's own bars, under every modal's scrim (z-50), so a
      // dialog or search dims it with the rest of the page. In the tour's
      // own material, since it stands over a page nothing has dimmed.
      data-nonmodal=""
      aria-labelledby="tour-invite-title"
      className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))] z-45 rounded-2xl glass-tour p-4 text-popover-foreground motion-safe:animate-in motion-safe:duration-300 motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-3 sm:left-auto sm:w-[360px] md:right-6 md:bottom-6"
    >
      <div className="flex items-start gap-3">
        <Logo className="size-9 shrink-0" />
        <div className="min-w-0">
          <p
            id="tour-invite-title"
            className="text-[15px] font-semibold tracking-[-0.01em]"
          >
            {t("tour.invite.title")}
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {t("tour.invite.body")}
          </p>
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onSkip}>
          {t("tour.skip")}
        </Button>
        <Button size="sm" onClick={onStart}>
          {t("tour.start")}
        </Button>
      </div>
    </div>,
    document.body
  )
}
