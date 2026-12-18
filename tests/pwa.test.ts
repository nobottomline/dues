import { isModuleNotFoundError } from "@tanstack/router-core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The release checks of src/lib/pwa.ts, in a stand-in browser: only what
// the module touches.
let reload: ReturnType<typeof vi.fn>
let fetch: ReturnType<typeof vi.fn>
/** What the module listens for on `window`, by event. */
let on: Map<string, (event: Event) => void>

/** A server answer naming `build` as its release. */
const answer = (build: string) =>
  new Response(null, { headers: { "x-dues-build": build } })

async function load() {
  vi.resetModules()
  const store = new Map<string, string>()
  reload = vi.fn()
  fetch = vi.fn()
  on = new Map()
  vi.stubEnv("DEV", false)
  vi.stubGlobal("fetch", fetch)
  vi.stubGlobal("navigator", { onLine: true })
  vi.stubGlobal("HTMLElement", class {})
  vi.stubGlobal("document", {
    visibilityState: "visible",
    activeElement: null,
    addEventListener: () => {},
    querySelector: () => null,
  })
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  })
  vi.stubGlobal("window", {
    location: { reload },
    addEventListener: (type: string, fn: (event: Event) => void) =>
      on.set(type, fn),
  })
  return import("../src/lib/pwa")
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("checkServer", () => {
  let pwa: Awaited<ReturnType<typeof load>>
  beforeEach(async () => (pwa = await load()))

  it("is true only when this answer names a newer release", async () => {
    fetch.mockResolvedValueOnce(answer(__DUES_BUILD__))
    expect(await pwa.checkServer()).toBe(false)
    fetch.mockResolvedValueOnce(answer("0-older"))
    expect(await pwa.checkServer()).toBe(false)
    fetch.mockResolvedValueOnce(answer("zzzzzzzzz-newer"))
    expect(await pwa.checkServer()).toBe(true)
  })

  it("is false for a cut check, though an update is known", async () => {
    fetch.mockResolvedValueOnce(answer("zzzzzzzzz-newer"))
    await pwa.checkServer()
    expect(pwa.outdated()).toBe(true)
    // Safari cuts a leaving page's loads: a failure there must not reload
    // it and pull the person back.
    fetch.mockRejectedValueOnce(new TypeError("Load failed"))
    expect(await pwa.checkServer()).toBe(false)
    fetch.mockResolvedValueOnce(answer(__DUES_BUILD__))
    expect(await pwa.checkServer()).toBe(false)
  })
})

describe("a chunk that failed to load", () => {
  let pwa: Awaited<ReturnType<typeof load>>
  beforeEach(async () => {
    vi.useFakeTimers()
    vi.stubGlobal("setInterval", () => 0)
    pwa = await load()
    pwa.setupUpdates()
    // Someone is using the page: a known update waits for a quiet moment.
    on.get("keydown")!(new Event("keydown"))
    fetch.mockResolvedValueOnce(answer("zzzzzzzzz-newer"))
    await pwa.checkServer()
    expect(pwa.outdated()).toBe(true)
  })
  afterEach(() => vi.useRealTimers())

  const fail = async () => {
    on.get("vite:preloadError")!(new Event("vite:preloadError"))
    await vi.runAllTimersAsync()
  }

  it("does not reload when the check is cut short", async () => {
    fetch.mockRejectedValueOnce(new TypeError("Load failed"))
    await fail()
    expect(reload).not.toHaveBeenCalled()
  })

  it("takes the newer release the server names now, once", async () => {
    fetch.mockResolvedValue(answer("zzzzzzzzz-newer"))
    await fail()
    await fail()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe("PageCodeError", () => {
  // src/router.tsx renames a page's failed import so the router does not
  // reload on its own (a Safari page being left would be pulled back).
  it("is not an error the router reloads for", async () => {
    const { PageCodeError } = await load()
    const cause = new TypeError("Importing a module script failed.")
    expect(isModuleNotFoundError(cause)).toBe(true)
    const error = new PageCodeError(
      `This page could not be loaded: ${cause.message}`,
      { cause }
    )
    expect(isModuleNotFoundError(error)).toBe(false)
    expect(error.name).toBe("PageCodeError")
  })
})
