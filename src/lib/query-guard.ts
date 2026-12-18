import type { QueryClient, QueryFilters } from "@tanstack/react-query"

/**
 * A read that started before a write must not be kept as what the ledger
 * holds after it. Invalidating alone is not enough: a load already in the
 * air answers afterwards and is stored as fresh, and a second write while
 * it flies passes unnoticed, since a query already marked invalid sends no
 * further event.
 *
 * So an invalidation also notes the loads it overtakes and, once each of
 * them answers, marks it invalid again and reads it anew where it is on
 * screen. The load itself is left to finish: cancelling it would fail
 * whoever is waiting on it, including the navigation.
 */
export function guardInvalidations(client: QueryClient) {
  const overtaken = new Set<string>()
  const cache = client.getQueryCache()
  cache.subscribe((event) => {
    // A query thrown away (signing out) answers to nobody: it leaves
    // nothing behind to take up.
    if (event.type === "removed") {
      overtaken.delete(event.query.queryHash)
      return
    }
    if (event.type !== "updated") return
    const query = event.query
    // Once it has answered (or failed), what it holds is from before the
    // write, so nobody may be handed it as current.
    if (query.state.fetchStatus !== "idle") return
    if (!overtaken.delete(query.queryHash)) return
    query.invalidate()
    // A load that failed (offline, the server down) is only marked: reading
    // again at once would fail the same way, and the query's own retry and
    // refetch on reconnect or focus take it up.
    if (query.isActive() && query.state.status !== "error")
      void client.refetchQueries({ queryKey: query.queryKey, exact: true })
  })
  const invalidate = client.invalidateQueries.bind(client)
  client.invalidateQueries = (filters = {}, options = {}) => {
    // Whether the invalidation below starts a fresh load of an active query
    // in the air. Not when it refetches no active query, nor when it waits
    // on the load already flying (cancelRefetch: false) instead of
    // replacing it: that answer predates the write.
    const type = filters.refetchType ?? "active"
    const replaces =
      (type === "active" || type === "all") && options.cancelRefetch !== false
    for (const query of cache.findAll({
      ...(filters as QueryFilters),
      fetchStatus: "fetching",
    }))
      // A load with data on screen is refetched by the invalidation below;
      // one that is a guess, abandoned, or has nothing on screen yet is
      // not, so it is taken up again when it lands.
      if (!replaces || !query.isActive() || query.state.data === undefined)
        overtaken.add(query.queryHash)
    return invalidate(filters, options)
  }
}
