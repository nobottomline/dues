/**
 * The workspace this tab works in. Kept per tab (sessionStorage), so two
 * tabs can show two workspaces, with the last choice (localStorage) as the
 * starting point for new tabs. Every API request names it in a header.
 */
const KEY = "dues.workspace"

function read(storage: () => Storage): string | null {
  try {
    return storage().getItem(KEY)
  } catch {
    return null
  }
}

let current: string | null =
  read(() => sessionStorage) ?? read(() => localStorage)

export function currentWorkspace(): string | null {
  return current
}

export function rememberWorkspace(id: string) {
  current = id
  for (const storage of [() => sessionStorage, () => localStorage]) {
    try {
      storage().setItem(KEY, id)
    } catch {
      // Private mode: the choice lives for this page only.
    }
  }
}

/** This tab only (a print page opened for a given workspace). */
export function pinWorkspaceToTab(id: string) {
  current = id
  try {
    sessionStorage.setItem(KEY, id)
  } catch {
    // ignore
  }
}

/**
 * Counts the sessions that ended in this tab, so work started before can
 * tell it belongs to one of them, even when the same person signs back in
 * to the same workspace. Every way out ends one: signing out (here or in
 * another tab) forgets the workspace, and a session found revoked, or the
 * sign-in page reached any other way, sends the tab to sign in again. A
 * tab left with no workspace to open forgets it too, which counts as well
 * and is harmless: nothing is picked without a workspace.
 */
let ended = 0

export function endSession() {
  ended++
}

/** The workspace in use, in the session in use. */
export function workspaceSession(): string {
  return `${ended}:${current ?? ""}`
}

export function forgetWorkspace() {
  current = null
  endSession()
  for (const storage of [() => sessionStorage, () => localStorage]) {
    try {
      storage().removeItem(KEY)
    } catch {
      // ignore
    }
  }
}

/** A plain link (download, image) to the API of the workspace in use. */
export function workspaceUrl(path: string) {
  if (!current) return path
  return `${path}${path.includes("?") ? "&" : "?"}w=${encodeURIComponent(current)}`
}

/**
 * Tabs of one browser share a session. When one signs out, or finds the
 * session gone (revoked, expired), the others drop what they show instead
 * of keeping a ledger on screen.
 */
const channel =
  typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel("dues-session")

/**
 * Whose data this page holds: the person of the first profile it read.
 * The cache, the open forms, what is on its way all belong to them; when a
 * profile read shows someone else, the page has to start afresh. Kept for
 * the tab (sessionStorage) too, so a reload, or going back from the
 * sign-in page, still knows whose its address was: a search or a tab of
 * theirs is not opened for someone else. Forgotten only where someone new
 * starts (a sign-in or a sign-up in this tab); handed over when the page
 * starts afresh.
 */
let person: string | null = null

/** On its way to the sign-in page after a sign-out, here or elsewhere. */
let leaving = false

export function isLeaving() {
  return leaving
}

export function noteLeaving() {
  leaving = true
}

const HELD = "dues.held"

function heldBefore(): string | null {
  try {
    return sessionStorage.getItem(HELD)
  } catch {
    // Private mode: the page's memory is all there is.
    return null
  }
}

function keepHeld(id: string | null) {
  try {
    if (id) sessionStorage.setItem(HELD, id)
    else sessionStorage.removeItem(HELD)
  } catch {
    // As above.
  }
}

/** A profile was read; false when it is not the person this page holds. */
export function notePerson(id: string): boolean {
  const holds = person ?? heldBefore()
  if (holds && holds !== id) return false
  // Someone holds the page again (the same person included, signed in
  // again elsewhere): a sign-out before is over.
  leaving = false
  person = id
  keepHeld(id)
  return true
}

/**
 * Someone signs in or up in this tab: whatever it showed before is gone,
 * and a sign-out before it is over.
 */
export function forgetPerson() {
  person = null
  leaving = false
  keepHeld(null)
}

/**
 * The page starts afresh, to hold `next` (who is signed in now) or, with
 * no one known to be, still marked as the person before: going back to
 * one of their pages then is not remembered for whoever signs in next.
 */
export function handOver(next: string | null) {
  const before = person ?? heldBefore()
  person = null
  leaving = false
  keepHeld(next ?? before)
}

/** Whether this tab has shown someone's data, before a reload too. */
export function holdsPerson() {
  return person !== null || heldBefore() !== null
}

type SessionNews =
  | "signed-out"
  /**
   * The session changed: now someone's (`person`), or gone or taken by
   * someone not named here (null).
   */
  | { type: "session"; person: string | null }

export function announceSignOut() {
  leaving = true
  channel?.postMessage("signed-out" satisfies SessionNews)
}

export function onSignOutElsewhere(handler: () => void) {
  if (!channel) return () => {}
  const listen = (event: MessageEvent) => {
    if (event.data === "signed-out") handler()
  }
  channel.addEventListener("message", listen)
  return () => channel.removeEventListener("message", listen)
}

/**
 * The browser's session changed in this tab: found gone (null), or signed
 * in as `who`. Tabs holding someone else's data, or data of a session that
 * is gone, start afresh.
 */
export function announceSession(who: string | null) {
  channel?.postMessage({ type: "session", person: who } satisfies SessionNews)
}

export function onSessionElsewhere(
  handler: (who: string | null, holds: string | null) => void
) {
  if (!channel) return () => {}
  const listen = (event: MessageEvent) => {
    const news = event.data as SessionNews
    if (typeof news === "object" && news?.type === "session")
      // Whom the page holds, or held before a reload.
      handler(news.person, person ?? heldBefore())
  }
  channel.addEventListener("message", listen)
  return () => channel.removeEventListener("message", listen)
}

/**
 * The page to open after signing in (one a notification pointed at). Kept
 * for this tab only, and only paths of this app.
 */
const NEXT = "dues.next"

export function rememberDestination(href: string) {
  try {
    sessionStorage.setItem(NEXT, href)
  } catch {
    // Private mode: the Overview opens instead.
  }
}

export function takeDestination(): string | null {
  try {
    const href = sessionStorage.getItem(NEXT)
    sessionStorage.removeItem(NEXT)
    return href && href.startsWith("/") && !href.startsWith("//") ? href : null
  } catch {
    return null
  }
}
