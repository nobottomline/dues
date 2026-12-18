import {
  InfiniteQueryObserver,
  onlineManager,
  QueryClient,
} from "@tanstack/react-query"
import { describe, expect, it, vi } from "vitest"
import { mixedPages, rereadList } from "../src/features/payments/mixed"

const base = { mixed: true, fetching: false, key: "all", dataUpdatedAt: 100 }

describe("pages in two currencies", () => {
  it("shows pages that agree and waits while anything loads", () => {
    expect(mixedPages({ ...base, mixed: false, last: null })).toBe("show")
    expect(mixedPages({ ...base, fetching: true, last: null })).toBe("wait")
  })

  it("reads them again once, then offers Retry if they still disagree", () => {
    // Mixed pages arrive: read everything again.
    expect(mixedPages({ ...base, last: null })).toBe("reread")
    // That re-read finished with its own (still mixed) data: no loop.
    expect(
      mixedPages({ ...base, dataUpdatedAt: 200, last: { key: "all", at: 200 } })
    ).toBe("retry")
    // It failed: the old data stays, Retry is offered.
    expect(
      mixedPages({ ...base, dataUpdatedAt: 100, last: { key: "all", at: 100 } })
    ).toBe("retry")
    // Newer mixed pages since (a next page, a refresh on focus): again.
    expect(
      mixedPages({ ...base, dataUpdatedAt: 300, last: { key: "all", at: 200 } })
    ).toBe("reread")
  })

  it("counts a re-read only for its own list", () => {
    expect(
      mixedPages({
        ...base,
        key: "refunds",
        dataUpdatedAt: 50,
        last: { key: "all", at: 200 },
      })
    ).toBe("reread")
  })

  it("tells a finished re-read of a list from a cancelled one", async () => {
    const client = new QueryClient()
    const page = (key: string) => ["ledger", "payments", { key }]
    let answer: () => Promise<string> = async () => "first"
    const options = (queryKey: unknown[]) => ({
      queryKey,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        new Promise<string>((done, fail) => {
          signal.addEventListener("abort", () => fail(signal.reason))
          void answer().then(done, fail)
        }),
      initialPageParam: null,
      getNextPageParam: () => null,
      retry: false,
    })
    const observer = new InfiniteQueryObserver(client, options(page("a")))
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() =>
      expect(observer.getCurrentResult().isSuccess).toBe(true)
    )
    // Finished with new data: its time.
    answer = async () => "second"
    const at = await rereadList(client, page("a"))
    expect(at).toBe(client.getQueryState(page("a"))!.dataUpdatedAt)
    // Finished with an error: still finished, old data and time stay.
    answer = async () => Promise.reject(new Error("down"))
    expect(await rereadList(client, page("a"))).toBe(at)
    // The list leaves the screen mid-way (another filter, cached and
    // newer): cancelled, and nothing of the other list counts for it.
    client.setQueryData(page("b"), { pages: ["b"], pageParams: [null] })
    answer = () => new Promise(() => {})
    const pending = rereadList(client, page("a"))
    observer.setOptions(options(page("b")))
    expect(await pending).toBeNull()
    expect(client.getQueryState(page("a"))!.fetchStatus).toBe("idle")
    stop()
  })

  it("waits out a re-read that starts offline", async () => {
    const client = new QueryClient()
    // As the app's provider does: paused queries resume when back online.
    client.mount()
    const list = ["ledger", "payments", {}]
    const observer = new InfiniteQueryObserver(client, {
      queryKey: list,
      queryFn: async () => "first",
      initialPageParam: null,
      getNextPageParam: () => null,
      retry: false,
    })
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() =>
      expect(observer.getCurrentResult().isSuccess).toBe(true)
    )
    onlineManager.setOnline(false)
    try {
      observer.setOptions({
        queryKey: list,
        queryFn: async () => Promise.reject(new Error("down")),
        initialPageParam: null,
        getNextPageParam: () => null,
        retry: false,
      })
      let result: number | null | undefined
      const pending = rereadList(client, list).then((at) => (result = at))
      await new Promise((done) => setTimeout(done, 20))
      // Paused for the network, not over.
      expect(client.getQueryState(list)!.fetchStatus).toBe("paused")
      expect(result).toBeUndefined()
      onlineManager.setOnline(true)
      // It ends in an error: a finished attempt all the same.
      expect(await pending).toBe(client.getQueryState(list)!.dataUpdatedAt)
    } finally {
      onlineManager.setOnline(true)
      stop()
      client.unmount()
    }
  })
})
