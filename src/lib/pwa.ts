import { modalOpen, OPEN_MODAL } from "./dialogs"

const CHECK_EVERY_MS = 15 * 60 * 1000
/** Right after the page opened, an update is taken at once (nothing to lose). */
const FRESH_MS = 15_000
const RUNNING = __DUES_BUILD__

let registration: ServiceWorkerRegistration | undefined
let pending = false
let target = ""
let touched = false
/**
 * Where a field was typed into since the last page change, so a draft may
 * be open: in a dialog (gone once it closes) or on the page itself.
 */
let edited: "dialog" | "page" | null = null

/** The release a reload was last made from, and when (a key of its own:
 * older releases stored something else under "dues.update.attempt"). */
const RELOADED_FROM = "dues.update.reloadedFrom"
/** A reload that brought back the same release is retried after this long
 * (the network may have failed it), never sooner: nothing can loop. */
const RETRY_AFTER_MS = 10 * 60 * 1000

export function attempted(): boolean {
  try {
    const [release, at] = (sessionStorage.getItem(RELOADED_FROM) ?? "").split(
      " "
    )
    return release === RUNNING && Date.now() - Number(at) < RETRY_AFTER_MS
  } catch {
    return false
  }
}

/**
 * Reloads into the newer release. Pages always come from the network
 * (vite.config.ts), so a plain reload is enough; the worker stays, and the
 * app keeps opening offline.
 */
export function updateNow(options: { force?: boolean } = {}) {
  // Offline, a reload would only bring back this release's offline copy.
  if (!navigator.onLine || attempted() || (!options.force && !quiet()))
    return false
  try {
    sessionStorage.setItem(RELOADED_FROM, `${RUNNING} ${Date.now()}`)
  } catch {
    // Without the mark a reload could not tell it already tried: the
    // person reloads by hand instead of the page risking a loop.
    return false
  }
  window.location.reload()
  return true
}

/** Build ids start with the build time in base 36; newer builds sort later. */
function builtAt(id: string): number | null {
  const head = id.split("-")[0]
  const value = Number.parseInt(head, 36)
  return /^[0-9a-z]+$/.test(head) && Number.isFinite(value) ? value : null
}

/** Whether the server runs a newer release than this page. */
export const outdated = () => target !== ""

/**
 * Nothing would be lost by reloading now: no open dialog, no field in use,
 * and nothing typed on this page that a reload would throw away.
 */
function quiet() {
  const modal = modalOpen()
  // The dialog typed into has closed: its draft was saved or dropped.
  if (edited === "dialog" && !modal) edited = null
  if (edited || modal) return false
  const active = document.activeElement
  return !(
    active instanceof HTMLElement &&
    (active.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName))
  )
}

/**
 * A newer release is out. It is taken without asking: at once if the page
 * has just opened, otherwise at the next moment that interrupts nothing
 * (moving to another page, or the tab going to the background).
 */
function scheduleUpdate() {
  if (pending) return
  pending = true
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") updateNow()
  })
  if (!touched && performance.now() < FRESH_MS) updateNow()
}

/**
 * Called with the release id the server reports on every API response. A
 * different id means this page runs older code than the server, however
 * it got here (an offline copy, a long-open tab). True if it names a newer
 * release.
 */
export function noteServerBuild(build: string | null): boolean {
  if (!build || build === "dev" || import.meta.env.DEV || build === RUNNING)
    return false
  // During a deploy the old server can briefly answer a page that already
  // runs the new release; only a newer server build means "update".
  const server = builtAt(build)
  const running = builtAt(RUNNING)
  if (server !== null && running !== null && server <= running) return false
  target = build
  scheduleUpdate()
  // A tab that stays in the background gets no new "hidden" event; a later
  // check (say, once an earlier reload may be retried) takes it from here.
  if (document.visibilityState === "hidden") updateNow()
  return true
}

/**
 * Moving to another page is the natural moment to load the new release:
 * the reload lands on the page that was asked for anyway.
 */
export function updateOnNavigation(router: {
  subscribe: (
    event: "onResolved",
    fn: (e: {
      pathChanged: boolean
      fromLocation?: { searchStr?: string }
      toLocation?: { searchStr?: string }
    }) => void
  ) => () => void
}) {
  const sectionOf = (searchStr?: string) =>
    searchStr ? new URLSearchParams(searchStr).get("section") : null
  router.subscribe("onResolved", (e) => {
    const sectionChanged =
      sectionOf(e.fromLocation?.searchStr) !==
      sectionOf(e.toLocation?.searchStr)
    if (!e.pathChanged && !sectionChanged) return
    // The page or section with the draft is gone; whatever was typed went with it.
    edited = null
    if (outdated()) updateNow()
  })
}

/** AbortSignal.timeout(), which Safari only has from 16. */
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms)
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms)
  return controller.signal
}

/**
 * Asks the server which release it runs. True only if this answer names a
 * newer one: what a failed load acts on. Safari cuts every load of a page
 * being left while its scripts still run, this check included, so the
 * failure does not reload the page and pull the person back to it, even if
 * an update was known before. Left open: the check answering before the
 * leaving navigation lands, while a newer release really is out.
 */
export async function checkServer(): Promise<boolean> {
  if (!navigator.onLine) return false
  try {
    const response = await fetch("/api/build", {
      cache: "no-store",
      credentials: "same-origin",
      signal: timeoutSignal(5_000),
    })
    return noteServerBuild(response.headers.get("x-dues-build"))
  } catch {
    /* offline or server restarting; the next check will tell */
    return false
  }
}

/**
 * A page's code failed to load (src/router.tsx). Trying again reloads: a
 * browser may keep a failed module failed for the life of the page.
 */
export class PageCodeError extends Error {
  override name = "PageCodeError"
}

/**
 * Typing marks a draft, except in a search or filter of the page: what it
 * holds is no work of the person's, and a reload keeps or forgets it
 * harmlessly. Typing in a dialog leaves a draft only while it is open.
 */
function noteInput(event: Event) {
  const field = event.target as Element | null
  if (typeof field?.closest !== "function") return
  if (field.closest(OPEN_MODAL)) {
    if (edited !== "page") edited = "dialog"
  } else if (
    !field.closest('[type="search"], [role="searchbox"], [role="combobox"]')
  )
    edited = "page"
}

function clearPageEdit(event: Event) {
  const target = event.target as Element | null
  if (typeof target?.closest === "function" && target.closest(OPEN_MODAL))
    return
  if (edited === "page") edited = null
}

/**
 * Keeps open and installed copies current without asking anything of the
 * person: pages load from the network (src/../vite.config.ts), releases are
 * checked on start, every 15 minutes and when the app returns to the
 * foreground, and a newer one is loaded at a quiet moment.
 */
export function setupUpdates() {
  if (import.meta.env.DEV) return
  for (const event of ["pointerdown", "keydown"])
    window.addEventListener(event, () => (touched = true), {
      once: true,
      capture: true,
    })
  document.addEventListener("input", noteInput, { capture: true })
  document.addEventListener("submit", clearPageEdit, { capture: true })
  document.addEventListener("reset", clearPageEdit, { capture: true })
  // A chunk failed to load. Either a newer release replaced it on the
  // server, or the load was cut short: the network dropped, or the page is
  // being left. The error goes on either way, to whoever imported the
  // chunk (a page shows src/pages/route-error.tsx).
  window.addEventListener("vite:preloadError", () => {
    void checkServer().then((newer) => newer && updateNow())
  })
  const check = () => {
    void checkServer()
    if (navigator.onLine) void registration?.update().catch(() => {})
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check()
  })
  setInterval(check, CHECK_EVERY_MS)

  const onLoad = (run: () => void) => {
    if (document.readyState === "complete") run()
    else window.addEventListener("load", run, { once: true })
  }
  onLoad(() => void checkServer())

  if (!("serviceWorker" in navigator)) return
  onLoad(async () => {
    try {
      registration = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
        updateViaCache: "none",
      })
    } catch {
      /* the app works without a service worker */
    }
  })
}
