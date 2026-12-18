/* Renewal reminders, imported into the generated service worker
 * (vite.config.ts). Messages use the declarative Web Push shape, so Safari
 * can show them even without this script; every other browser shows them
 * here. Every push shows a notification: browsers revoke the subscription
 * of a site that receives pushes silently. */

self.addEventListener("push", (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { notification: { body: event.data ? event.data.text() : "" } }
  }
  const raw = data && typeof data === "object" ? data : {}
  const n =
    raw.notification && typeof raw.notification === "object"
      ? raw.notification
      : raw
  event.waitUntil(
    self.registration.showNotification(n.title || "Dues", {
      body: n.body || "",
      tag: n.tag,
      lang: n.lang,
      icon: "/icon-192.png",
      badge: "/badge-96.png",
      data: { url: n.navigate || n.url || "/" },
    })
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  let url
  try {
    url = new URL(event.notification.data?.url || "/", self.location.origin)
  } catch {
    url = new URL("/", self.location.origin)
  }
  if (url.origin !== self.location.origin)
    url = new URL("/", self.location.origin)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      })
      // Focus only regular SPA app windows (ignore PDF tabs, auth/invite
      // flows, and public /s share pages so clicking a notification never
      // hijacks them).
      const open = windows.find((c) => {
        let winUrl
        try {
          winUrl = new URL(c.url)
        } catch {
          return false
        }
        if (winUrl.origin !== self.location.origin) return false
        const p = winUrl.pathname
        if (
          p === "/s" ||
          p.startsWith("/s/") ||
          p === "/invite" ||
          p.startsWith("/invite/") ||
          p === "/reset-password" ||
          p.startsWith("/reset-password/") ||
          p === "/setup" ||
          p.startsWith("/setup/") ||
          p.startsWith("/api/") ||
          p.startsWith("/print/") ||
          p.endsWith(".pdf")
        )
          return false
        return true
      })
      // An open Dues moves there itself (src/lib/push.ts); otherwise a new
      // window opens on that page.
      if (open) {
        try {
          await open.focus()
          open.postMessage({
            type: "dues:open",
            url: url.pathname + url.search + url.hash,
          })
          return
        } catch {
          // Window closed or refused focus: fall through to openWindow().
        }
      }
      await self.clients.openWindow(url.href)
    })()
  )
})

/* What the app last said about this device (installed, touch screen):
 * written by the page for this worker (src/lib/push.ts), since a worker
 * cannot tell on its own. Null when no page has said yet. */
async function clientHints() {
  try {
    const saved = await caches.match("/__dues/client-hints", {
      cacheName: "dues-device",
    })
    return saved ? await saved.text() : null
  } catch {
    return null
  }
}

async function storedDeviceId() {
  try {
    const saved = await caches.match("/__dues/device-id", {
      cacheName: "dues-device",
    })
    const text = saved ? (await saved.text()).trim() : ""
    return text || undefined
  } catch {
    return undefined
  }
}

/* The browser replaced the subscription (keys rotated or expired): the
 * server moves the device to it, if the device is still on. */
self.addEventListener("pushsubscriptionchange", (event) => {
  const options = event.oldSubscription?.options
  if (!event.newSubscription && !options?.applicationServerKey) return
  event.waitUntil(
    (async () => {
      const subscription =
        event.newSubscription ||
        (await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: options.applicationServerKey,
        }))
      const json = subscription.toJSON()
      const [hints, deviceId] = await Promise.all([
        clientHints(),
        storedDeviceId(),
      ])
      const headers = { "content-type": "application/json" }
      if (hints !== null) headers["x-dues-client"] = hints
      const response = await fetch("/api/v1/me/notifications/devices", {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
          refresh: true,
          replaces: event.oldSubscription?.endpoint,
          deviceId,
        }),
      })
      // Refused (signed out, push turned off on the server): the event
      // fails where the browser shows it; the next start of the app
      // registers the device again (resyncPush).
      if (!response.ok)
        throw new Error(`Push device refresh failed: HTTP ${response.status}`)
    })()
  )
})
