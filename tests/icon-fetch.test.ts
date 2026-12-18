import { ReadableStream } from "node:stream/web"
import { fetch, Response } from "undici"
import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchSiteIcon } from "../server/icons"

vi.mock("undici", async (load) => ({
  ...(await load<typeof import("undici")>()),
  fetch: vi.fn(),
}))

/** A response whose body is never read unless someone pulls it. */
function answer(status: number, headers: Record<string, string> = {}) {
  const cancel = vi.fn()
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new TextEncoder().encode("x".repeat(1024)))
    },
    cancel,
  })
  return { response: new Response(body as never, { status, headers }), cancel }
}

describe("site icon downloads", () => {
  afterEach(() => vi.mocked(fetch).mockReset())

  it("releases the connection of every refused answer", async () => {
    const cancels: ReturnType<typeof vi.fn>[] = []
    vi.mocked(fetch).mockImplementation(async () => {
      const { response, cancel } = answer(404)
      cancels.push(cancel)
      return response
    })
    // A literal public address: no DNS lookup in a test.
    await expect(fetchSiteIcon("https://93.184.216.34")).rejects.toThrow()
    expect(cancels.length).toBeGreaterThan(1)
    for (const cancel of cancels) expect(cancel).toHaveBeenCalled()
  })

  it("releases an answer that declares more than it may send", async () => {
    const cancels: ReturnType<typeof vi.fn>[] = []
    vi.mocked(fetch).mockImplementation(async () => {
      const { response, cancel } = answer(200, {
        "content-length": String(50 * 1024 * 1024),
        "content-type": "image/png",
      })
      cancels.push(cancel)
      return response
    })
    await expect(fetchSiteIcon("https://93.184.216.34")).rejects.toThrow()
    expect(cancels.length).toBeGreaterThan(1)
    for (const cancel of cancels) expect(cancel).toHaveBeenCalled()
  })
})
