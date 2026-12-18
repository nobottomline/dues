import { useSyncExternalStore } from "react"

/**
 * The update an admin started or opened in this tab, kept in session
 * storage so a reload (the new release taking over, the tab coming back
 * from the background) goes on watching it, and the "what's new" note the
 * reloaded page shows once. The watching itself is in
 * src/features/update/update-center.tsx, which the app shell loads only
 * while there is something here.
 */

export type UpdateWatch = {
  /** The request's id: the run that answers it carries the same. */
  id: string
  from: string
  to: string
  /** The server's release before the update, to tell the new one apart. */
  build: string
  notes: string
  notesUrl: string
}

export type WhatsNew = {
  to: string
  notes: string
  notesUrl: string
  /**
   * What the updater could not tidy up after installing (a restart policy
   * or a backup timer to put back): carried across the reload so the admin
   * reads it in the new version, not for the moment before it.
   */
  note?: string | null
}

const WATCH = "dues.update.watch"
const NEWS = "dues.update.whatsNew"

type State = { watch: UpdateWatch | null; open: boolean; news: WhatsNew | null }

function read<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Without storage the watch lasts as long as the page.
  }
}

let state: State | null = null
const listeners = new Set<() => void>()

function current(): State {
  if (!state) {
    const watch = read<UpdateWatch>(WATCH)
    const news = read<WhatsNew>(NEWS)
    // Said once: a later reload does not say it again.
    if (news) write(NEWS, null)
    // Reloaded while it runs: the progress shows again.
    state = { watch, open: watch !== null, news }
  }
  return state
}

function set(next: Partial<State>) {
  state = { ...current(), ...next }
  if ("watch" in next) write(WATCH, state.watch)
  for (const listener of listeners) listener()
}

/** Starts watching `watch` (or the one already watched) and shows it. */
export function showUpdate(watch?: UpdateWatch) {
  set(watch ? { watch, open: true } : { open: true })
}

/** The progress dialog closed: the watch goes on behind it. */
export function hideUpdate() {
  set({ open: false })
}

/** The run is over and its outcome was shown. */
export function endUpdate() {
  set({ watch: null, open: false })
}

/** What is new in the version just installed, or null once it was read. */
export function noteWhatsNew(news: WhatsNew | null) {
  set({ news })
}

/**
 * Done, and the page is about to reload into the new release: the next
 * page says what is new and watches nothing. This page keeps showing the
 * finished run until it goes.
 */
export function reloadForNews(news: WhatsNew) {
  write(NEWS, news)
  write(WATCH, null)
}

export function useUpdateWatch(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    current,
    current
  )
}
