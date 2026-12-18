import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { describe, expect, it } from "vitest"
import { guardInvalidations } from "../src/lib/query-guard"

/** A response the test answers when it wants to. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

const client = () => {
  const c = new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, retry: false } },
  })
  guardInvalidations(c)
  return c
}

/** Waits for what the guard does once an overtaken load has answered. */
const settle = () => new Promise((r) => setTimeout(r, 20))

describe("a read overtaken by a write", () => {
  it("is never handed to the next reader as current", async () => {
    const c = client()
    const key = ["spending", "view", "2026-11"]
    const before = deferred<string>()
    // A guess at the next period reads the ledger...
    const guess = c.prefetchQuery({
      queryKey: key,
      queryFn: () => before.promise,
    })
    // ...a write lands, and only then does the read answer.
    await c.invalidateQueries({ queryKey: ["spending"] })
    before.resolve("before the write")
    await guess
    await settle()
    expect(c.getQueryCache().find({ queryKey: key })!.isStale()).toBe(true)
    // Whoever opens that period reads it again, after the write.
    const observer = new QueryObserver(c, {
      queryKey: key,
      queryFn: () => Promise.resolve("after the write"),
    })
    const seen = deferred<string>()
    const stop = observer.subscribe(
      (r) => r.data === "after the write" && seen.resolve(r.data)
    )
    expect(await seen.promise).toBe("after the write")
    stop()
  })

  it("is taken up again when a second write lands while it flies", async () => {
    const c = client()
    const key = ["spending", "view", "2026-11"]
    // A write already marked it invalid while nothing was loading, so a
    // later invalidation sends no event of its own.
    c.setQueryData(key, "old")
    await c.invalidateQueries({ queryKey: ["spending"] })
    const late = deferred<string>()
    const guess = c.prefetchQuery({
      queryKey: key,
      queryFn: () => late.promise,
      staleTime: 0,
    })
    await c.invalidateQueries({ queryKey: ["spending"] })
    late.resolve("read before the second write")
    await guess
    await settle()
    expect(c.getQueryCache().find({ queryKey: key })!.isStale()).toBe(true)
  })

  it("is read again at once where it is on screen with nothing yet", async () => {
    const c = client()
    const key = ["spending", "view", "2026-10"]
    let calls = 0
    const first = deferred<string>()
    const observer = new QueryObserver(c, {
      queryKey: key,
      queryFn: () =>
        ++calls === 1 ? first.promise : Promise.resolve("after the write"),
    })
    const stop = observer.subscribe(() => {})
    // The period is opening, nothing of it on screen, when a write lands.
    // The write's own refetch waits on the read it overtook, as in the app.
    const written = c.invalidateQueries({ queryKey: ["spending"] })
    first.resolve("read before the write")
    await written
    await settle()
    expect(c.getQueryData(key)).toBe("after the write")
    expect(calls).toBe(2)
    stop()
  })

  it("leaves a load with data on screen to the invalidation's own refetch", async () => {
    const c = client()
    const key = ["spending", "view", "2026-12"]
    let calls = 0
    const observer = new QueryObserver(c, {
      queryKey: key,
      queryFn: () => Promise.resolve(`answer ${++calls}`),
    })
    const first = deferred<void>()
    const stop = observer.subscribe((r) => r.data && first.resolve())
    await first.promise
    await c.invalidateQueries({ queryKey: ["spending"] })
    await settle()
    expect(calls).toBe(2)
    expect(c.getQueryData(key)).toBe("answer 2")
    stop()
  })

  it("forgets a read thrown away before it answered", async () => {
    const c = client()
    const key = ["spending", "view", "2026-09"]
    const late = deferred<string>()
    const guess = c.prefetchQuery({
      queryKey: key,
      queryFn: () => late.promise,
    })
    await c.invalidateQueries({ queryKey: ["spending"] })
    // Signing out empties the cache while the read is still in the air.
    c.clear()
    late.resolve("before the write")
    await guess
    await settle()
    // Whoever asks for that address next reads it once, for themselves.
    let calls = 0
    await c.fetchQuery({
      queryKey: key,
      queryFn: () => Promise.resolve(`answer ${++calls}`),
    })
    await settle()
    expect(calls).toBe(1)
    expect(c.getQueryCache().find({ queryKey: key })!.isStale()).toBe(false)
  })

  it("does not read again at once a load that failed", async () => {
    const c = client()
    const key = ["spending", "view", "2026-08"]
    let calls = 0
    const first = deferred<string>()
    const observer = new QueryObserver(c, {
      queryKey: key,
      queryFn: () =>
        ++calls === 1
          ? first.promise.then(() => Promise.reject(new Error("offline")))
          : Promise.resolve("after the write"),
    })
    const stop = observer.subscribe(() => {})
    const written = c.invalidateQueries({ queryKey: ["spending"] })
    first.resolve("")
    await written.catch(() => undefined)
    await settle()
    // Marked, so whoever reads it next asks again, but not asked again by
    // the guard while the network is still down.
    expect(calls).toBe(1)
    expect(c.getQueryCache().find({ queryKey: key })!.isStale()).toBe(true)
    stop()
  })

  it.each([
    ["refetches nothing", { refetchType: "none" as const }, {}],
    ["waits on the load in the air", {}, { cancelRefetch: false }],
  ])(
    "takes up a load on screen when the invalidation %s",
    async (_, filters, options) => {
      const c = client()
      const key = ["spending", "view", "2026-07"]
      let calls = 0
      const second = deferred<string>()
      const observer = new QueryObserver(c, {
        queryKey: key,
        queryFn: () =>
          ++calls === 1
            ? Promise.resolve("first")
            : calls === 2
              ? second.promise
              : Promise.resolve("after the write"),
      })
      const shown = deferred<void>()
      const stop = observer.subscribe((r) => r.data && shown.resolve())
      await shown.promise
      // A refresh is in the air, data on screen, when a write lands.
      const refreshing = observer.refetch()
      const written = c.invalidateQueries(
        { queryKey: ["spending"], ...filters },
        options
      )
      second.resolve("read before the write")
      await Promise.all([refreshing, written])
      await settle()
      expect(c.getQueryData(key)).toBe("after the write")
      expect(calls).toBe(3)
      stop()
    }
  )

  it("never fails the read it overtook, so navigation survives a write", async () => {
    const c = client()
    const answer = deferred<string>()
    // The router reads the profile with no observer on it.
    const loading = c.fetchQuery({
      queryKey: ["me"],
      queryFn: () => answer.promise,
    })
    const written = c.invalidateQueries()
    answer.resolve("the person")
    await written
    await expect(loading).resolves.toBe("the person")
  })
})
