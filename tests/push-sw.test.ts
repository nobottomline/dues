import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { runInNewContext } from "node:vm"
import { describe, expect, it, vi } from "vitest"

const SCRIPT = readFileSync(resolve(process.cwd(), "public/push-sw.js"), "utf8")

type Listener = (event: Record<string, unknown>) => void

function loadPushSw(overrides?: {
  origin?: string
  windows?: Array<{
    url: string
    focus: ReturnType<typeof vi.fn>
    postMessage: ReturnType<typeof vi.fn>
  }>
  hints?: string | null
  deviceId?: string | null
  fetchImpl?: ReturnType<typeof vi.fn>
  subscribeImpl?: ReturnType<typeof vi.fn>
}) {
  const listeners = new Map<string, Listener>()
  const showNotification = vi.fn().mockResolvedValue(undefined)
  const openWindow = vi.fn().mockResolvedValue(null)
  const matchAll = vi.fn().mockResolvedValue(overrides?.windows ?? [])
  const subscribe =
    overrides?.subscribeImpl ??
    vi.fn().mockResolvedValue({
      toJSON: () => ({
        endpoint: "https://push.example/resubscribed",
        keys: { p256dh: "k1", auth: "a1" },
      }),
    })
  const fetchMock =
    overrides?.fetchImpl ?? vi.fn().mockResolvedValue({ ok: true, status: 204 })
  const cachesMatch = vi.fn().mockImplementation((key: string) => {
    if (key === "/__dues/client-hints" && overrides?.hints != null)
      return Promise.resolve({ text: () => Promise.resolve(overrides.hints) })
    if (key === "/__dues/device-id" && overrides?.deviceId != null)
      return Promise.resolve({
        text: () => Promise.resolve(overrides.deviceId),
      })
    return Promise.resolve(undefined)
  })

  const selfObj = {
    location: { origin: overrides?.origin ?? "https://dues.example" },
    addEventListener: (type: string, fn: Listener) => {
      listeners.set(type, fn)
    },
    registration: {
      showNotification,
      pushManager: { subscribe },
    },
    clients: {
      matchAll,
      openWindow,
    },
  }

  runInNewContext(SCRIPT, {
    self: selfObj,
    URL,
    fetch: fetchMock,
    caches: { match: cachesMatch },
  })

  const dispatch = async (type: string, event: Record<string, unknown>) => {
    const fn = listeners.get(type)
    if (!fn) throw new Error(`No listener for ${type}`)
    const pending: Promise<unknown>[] = []
    fn({
      ...event,
      waitUntil: (p: Promise<unknown>) => {
        pending.push(p)
      },
    })
    await Promise.all(pending)
    return pending.length
  }

  return {
    dispatch,
    showNotification,
    openWindow,
    matchAll,
    subscribe,
    fetchMock,
    cachesMatch,
  }
}

describe("public/push-sw.js — push", () => {
  it("shows declarative notification payloads", async () => {
    const sw = loadPushSw()
    await sw.dispatch("push", {
      data: {
        json: () => ({
          notification: {
            title: "Netflix",
            body: "Renews tomorrow",
            tag: "sub-1",
            lang: "en",
            navigate: "/subscriptions",
          },
        }),
      },
    })
    expect(sw.showNotification).toHaveBeenCalledWith("Netflix", {
      body: "Renews tomorrow",
      tag: "sub-1",
      lang: "en",
      icon: "/icon-192.png",
      badge: "/badge-96.png",
      data: { url: "/subscriptions" },
    })
  })

  it.each([
    null,
    42,
    "hello",
    true,
    { notification: null },
    { notification: "bad" },
  ])("does not throw when event.data.json() returns %j", async (payload) => {
    const sw = loadPushSw()
    await sw.dispatch("push", {
      data: { json: () => payload },
    })
    expect(sw.showNotification).toHaveBeenCalledWith(
      "Dues",
      expect.objectContaining({
        body: "",
        data: { url: "/" },
      })
    )
  })

  it("falls back to plain text on malformed JSON", async () => {
    const sw = loadPushSw()
    await sw.dispatch("push", {
      data: {
        json: () => {
          throw new SyntaxError("bad json")
        },
        text: () => "Plain text reminder",
      },
    })
    expect(sw.showNotification).toHaveBeenCalledWith(
      "Dues",
      expect.objectContaining({
        body: "Plain text reminder",
        data: { url: "/" },
      })
    )
  })
})

describe("public/push-sw.js — notificationclick", () => {
  const makeWindow = (url: string, focusImpl?: () => Promise<void>) => ({
    url,
    focus: vi.fn(focusImpl ?? (() => Promise.resolve())),
    postMessage: vi.fn(),
  })

  it("sanitizes cross-origin and invalid notification URLs to /", async () => {
    const sw = loadPushSw()
    const close = vi.fn()
    await sw.dispatch("notificationclick", {
      notification: { close, data: { url: "https://evil.example/phish" } },
    })
    expect(close).toHaveBeenCalled()
    expect(sw.openWindow).toHaveBeenCalledWith("https://dues.example/")

    sw.openWindow.mockClear()
    await sw.dispatch("notificationclick", {
      notification: { close, data: { url: "http://[" } },
    })
    expect(sw.openWindow).toHaveBeenCalledWith("https://dues.example/")
  })

  it("ignores /invite, /reset-password, /setup, /s, /api/, /print/, and .pdf tabs", async () => {
    const ignored = [
      makeWindow("https://dues.example/invite#secret"),
      makeWindow("https://dues.example/invite/token"),
      makeWindow("https://dues.example/reset-password#tok"),
      makeWindow("https://dues.example/reset-password/step"),
      makeWindow("https://dues.example/setup"),
      makeWindow("https://dues.example/setup/owner"),
      makeWindow("https://dues.example/s"),
      makeWindow("https://dues.example/s/public-id"),
      makeWindow("https://dues.example/api/v1/export"),
      makeWindow("https://dues.example/print/summary"),
      makeWindow("https://dues.example/files/statement.pdf"),
      makeWindow("https://other.example/payments"),
    ]
    const sw = loadPushSw({ windows: ignored })
    await sw.dispatch("notificationclick", {
      notification: { close: vi.fn(), data: { url: "/payments?view=review" } },
    })
    for (const win of ignored) {
      expect(win.focus).not.toHaveBeenCalled()
      expect(win.postMessage).not.toHaveBeenCalled()
    }
    expect(sw.openWindow).toHaveBeenCalledWith(
      "https://dues.example/payments?view=review"
    )
  })

  it("focuses an open SPA tab and posts dues:open", async () => {
    const appWin = makeWindow("https://dues.example/spending")
    const inviteWin = makeWindow("https://dues.example/invite#secret")
    const sw = loadPushSw({ windows: [inviteWin, appWin] })
    await sw.dispatch("notificationclick", {
      notification: { close: vi.fn(), data: { url: "/payments?a=1#top" } },
    })
    expect(inviteWin.focus).not.toHaveBeenCalled()
    expect(appWin.focus).toHaveBeenCalledTimes(1)
    expect(appWin.postMessage).toHaveBeenCalledWith({
      type: "dues:open",
      url: "/payments?a=1#top",
    })
    expect(sw.openWindow).not.toHaveBeenCalled()
  })

  it("falls through to openWindow when open.focus() rejects", async () => {
    const closingWin = makeWindow("https://dues.example/", () =>
      Promise.reject(new Error("window closing"))
    )
    const sw = loadPushSw({ windows: [closingWin] })
    await sw.dispatch("notificationclick", {
      notification: { close: vi.fn(), data: { url: "/money" } },
    })
    expect(closingWin.focus).toHaveBeenCalledTimes(1)
    expect(closingWin.postMessage).not.toHaveBeenCalled()
    expect(sw.openWindow).toHaveBeenCalledWith("https://dues.example/money")
  })
})

describe("public/push-sw.js — pushsubscriptionchange", () => {
  it("uses event.newSubscription even when event.oldSubscription is null and sends stored deviceId", async () => {
    const sw = loadPushSw({
      hints: "standalone;touch",
      deviceId: "dev-saved-123",
    })
    const waited = await sw.dispatch("pushsubscriptionchange", {
      oldSubscription: null,
      newSubscription: {
        toJSON: () => ({
          endpoint: "https://push.example/rotated",
          keys: { p256dh: "new-p256dh", auth: "new-auth" },
        }),
      },
    })
    expect(waited).toBe(1)
    expect(sw.subscribe).not.toHaveBeenCalled()
    expect(sw.fetchMock).toHaveBeenCalledWith(
      "/api/v1/me/notifications/devices",
      {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-dues-client": "standalone;touch",
        },
        body: JSON.stringify({
          endpoint: "https://push.example/rotated",
          keys: { p256dh: "new-p256dh", auth: "new-auth" },
          refresh: true,
          deviceId: "dev-saved-123",
        }),
      }
    )
  })

  it("resubscribes from oldSubscription when newSubscription is absent", async () => {
    const key = new Uint8Array([1, 2, 3])
    const sw = loadPushSw()
    await sw.dispatch("pushsubscriptionchange", {
      oldSubscription: {
        endpoint: "https://push.example/old",
        options: { applicationServerKey: key },
      },
      newSubscription: null,
    })
    expect(sw.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: key,
    })
    expect(sw.fetchMock).toHaveBeenCalledWith(
      "/api/v1/me/notifications/devices",
      expect.objectContaining({
        body: JSON.stringify({
          endpoint: "https://push.example/resubscribed",
          keys: { p256dh: "k1", auth: "a1" },
          refresh: true,
          replaces: "https://push.example/old",
        }),
      })
    )
  })

  it("exits early when neither newSubscription nor applicationServerKey is available", async () => {
    const sw = loadPushSw()
    const waited = await sw.dispatch("pushsubscriptionchange", {
      oldSubscription: null,
      newSubscription: null,
    })
    expect(waited).toBe(0)
    expect(sw.subscribe).not.toHaveBeenCalled()
    expect(sw.fetchMock).not.toHaveBeenCalled()
  })
})
