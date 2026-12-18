import { useSyncExternalStore } from "react"

/**
 * Whether the server is away for an update. Every API answer says when an
 * update is under way (`x-dues-update`, server/app.ts), and an admin's own
 * tab knows from the update it watches. When requests then go unanswered,
 * the page says the server is updating, once, instead of a stack of errors
 * (src/components/app/server-updating.tsx; error toasts wait meanwhile).
 */

/** An update heard of longer ago than this no longer explains a silence. */
const HEARD_FOR_MS = 30 * 60_000

let heardAt = 0
let quiet = false
let away = false
const listeners = new Set<() => void>()

function settle() {
  const next = quiet && Date.now() - heardAt < HEARD_FOR_MS
  if (next === away) return
  away = next
  for (const listener of listeners) listener()
}

/**
 * An answer came; `updating` is what it said about an update. One that
 * says none is under way ends the last one heard of: a silence after it is
 * an outage, not an update.
 */
export function noteServerAnswer(updating: boolean) {
  heardAt = updating ? Date.now() : 0
  quiet = false
  settle()
}

/** A request went unanswered (no connection, or a proxy's 502–504). */
export function noteServerQuiet() {
  quiet = true
  settle()
}

/** An admin's tab watching an update in progress. */
export function noteUpdateUnderway() {
  heardAt = Date.now()
  settle()
}

/** The server is away for an update right now. */
export const serverUpdating = () => away

export function subscribeServerUpdating(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useServerUpdating() {
  return useSyncExternalStore(
    subscribeServerUpdating,
    serverUpdating,
    () => false
  )
}
