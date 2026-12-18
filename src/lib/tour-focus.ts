import { useSyncExternalStore } from "react"

/**
 * The records a running product tour points at. A step's target has to be
 * one row out of a list the page itself orders, and the step after it opens
 * that row's service, so the tour names the record and each page marks its
 * own row for it. Nothing is marked while no tour runs, so pages carry no
 * anchors of their own.
 */
export type TourFocus = {
  /** The subscription account whose row Subscriptions marks. */
  accountId: string | null
  /** The payer whose block Money marks. */
  partyId: string | null
}

const NONE: TourFocus = { accountId: null, partyId: null }

let focus = NONE
const watchers = new Set<() => void>()

export function setTourFocus(next: Partial<TourFocus> | null) {
  const merged = next ? { ...NONE, ...next } : NONE
  if (merged.accountId === focus.accountId && merged.partyId === focus.partyId)
    return
  focus = merged
  for (const notify of watchers) notify()
}

const subscribe = (notify: () => void) => {
  watchers.add(notify)
  return () => watchers.delete(notify)
}

const read = () => focus

/** What the running tour points at, or nothing. */
export function useTourFocus(): TourFocus {
  return useSyncExternalStore(subscribe, read, read)
}
