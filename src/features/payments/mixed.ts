import type { QueryClient, QueryKey } from "@tanstack/react-query"

/** The last finished re-read of a list: its query, and its data's time. */
export type Reread = { key: string; at: number }

/**
 * What to do with pages converted to different currencies (the reporting
 * currency changed between two of them): nothing when they agree, wait
 * while something is loading, read every page again once for data newer
 * than the last finished re-read of this list, and otherwise offer Retry.
 * They are never shown mixed.
 */
export function mixedPages(input: {
  mixed: boolean
  fetching: boolean
  key: string
  dataUpdatedAt: number
  last: Reread | null
}): "show" | "wait" | "reread" | "retry" {
  if (!input.mixed) return "show"
  if (input.fetching) return "wait"
  const tried =
    input.last?.key === input.key && input.last.at >= input.dataUpdatedAt
  return tried ? "retry" : "reread"
}

/**
 * Reads every page of one list again and tells when that finished (new
 * data or an error), by that list's own update counts: null when it was
 * cancelled (the list left the screen) and its old data stands. Never the
 * state of whatever list an observer shows by the time it ends. A read
 * that starts offline waits, paused, and counts once it ends (even if the
 * list left the screen meanwhile: it is still a read of that list).
 */
export async function rereadList(
  client: QueryClient,
  queryKey: QueryKey
): Promise<number | null> {
  const before = client.getQueryState(queryKey)
  await client.refetchQueries({ queryKey, exact: true })
  await settled(client, queryKey)
  const after = client.getQueryState(queryKey)
  if (!after) return null
  const finished =
    after.dataUpdateCount > (before?.dataUpdateCount ?? 0) ||
    after.errorUpdateCount > (before?.errorUpdateCount ?? 0)
  return finished ? after.dataUpdatedAt : null
}

/** Until the query of this key neither fetches nor waits for the network. */
function settled(client: QueryClient, queryKey: QueryKey): Promise<void> {
  const cache = client.getQueryCache()
  const query = cache.find({ queryKey, exact: true })
  if (!query || query.state.fetchStatus === "idle") return Promise.resolve()
  return new Promise((done) => {
    const stop = cache.subscribe((event) => {
      if (
        event.query === query &&
        (event.type === "removed" || query.state.fetchStatus === "idle")
      ) {
        stop()
        done()
      }
    })
  })
}
