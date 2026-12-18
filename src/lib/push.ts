/**
 * Web Push in this browser: whether it can receive reminders, turning them
 * on and off, and keeping the server's copy of the subscription current.
 * The server sends; the service worker (public/push-sw.js) shows.
 */
import { parseDevice } from "@shared/devices"
import type { Locale } from "@shared/locales"
import { api, ApiError } from "./api"
import { clientHints } from "./client-hints"
import {
  currentWorkspace,
  rememberDestination,
  rememberWorkspace,
} from "./workspace"

export type PushState =
  /** Not on https: browsers allow push only in a secure context. */
  | "insecure"
  /** iPhone/iPad in a browser tab: push needs the Home Screen app. */
  | "install"
  /** This browser has no Web Push at all. */
  | "unsupported"
  /** Blocked in the browser or system settings. */
  | "denied"
  | "off"
  | "on"

/** Which device this browser is, by the server's id; and for whom. */
const STORED = "dues.push"
type Stored = { userId: string; deviceId: string }

function stored(): Stored | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORED) ?? "null")
    return value && typeof value.userId === "string" ? value : null
  } catch {
    return null
  }
}
function store(value: Stored | null) {
  try {
    if (value) localStorage.setItem(STORED, JSON.stringify(value))
    else localStorage.removeItem(STORED)
  } catch {
    /* private mode: the server still knows the device */
  }
  handDeviceIdToWorker(value?.deviceId ?? null)
}

export function isInstalled() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  )
}

export function isAppleMobile() {
  const platform = parseDevice(navigator.userAgent, {
    app: false,
    touch: navigator.maxTouchPoints > 1,
  }).platform
  return platform === "iphone" || platform === "ipad"
}

const supported = () =>
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window

/** What this browser can do, before looking at a subscription. */
export function pushCapability(): Exclude<PushState, "off" | "on"> | null {
  if (!window.isSecureContext) return "insecure"
  // Safari on iOS has the API only inside the Home Screen app.
  if (isAppleMobile() && !isInstalled()) return "install"
  if (!supported()) return "unsupported"
  if (Notification.permission === "denied") return "denied"
  return null
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null
  const existing = await navigator.serviceWorker.getRegistration()
  if (existing) return existing
  // Registered once the page has loaded (src/lib/pwa.ts).
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
  ])
}

async function subscription() {
  const reg = await registration()
  return reg ? reg.pushManager.getSubscription() : null
}

/** The device id of this browser when it gets this person's reminders. */
export async function thisDevice(userId: string): Promise<string | null> {
  if (pushCapability() || Notification.permission !== "granted") return null
  const sub = await subscription().catch(() => null)
  const mine = stored()
  return sub && mine?.userId === userId ? mine.deviceId : null
}

function keyBytes(base64url: string) {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/")
  const raw = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

function sameKey(sub: PushSubscription, publicKey: string) {
  const current = sub.options?.applicationServerKey
  if (!current) return true
  const a = new Uint8Array(current)
  const b = keyBytes(publicKey)
  return a.length === b.length && a.every((v, i) => v === b[i])
}

async function register(
  sub: PushSubscription,
  userId: string,
  locale: Locale,
  refresh?: { replaces?: string; deviceId?: string }
) {
  const json = sub.toJSON()
  const { id } = await api.addPushDevice({
    endpoint: json.endpoint!,
    keys: { p256dh: json.keys!.p256dh, auth: json.keys!.auth },
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale,
    ...(refresh ? { refresh: true, ...refresh } : {}),
  })
  store({ userId, deviceId: id })
  handHintsToWorker()
  return id
}

/**
 * Leaves this page's client hints where the service worker reads them
 * (public/push-sw.js): it renews a rotated subscription on its own, and
 * cannot tell an installed app or a touch screen itself.
 */
function handHintsToWorker() {
  if (typeof caches === "undefined") return
  void caches
    .open("dues-device")
    .then((cache) =>
      cache.put("/__dues/client-hints", new Response(clientHints()))
    )
    .catch(() => undefined)
}

function handDeviceIdToWorker(deviceId: string | null) {
  if (typeof caches === "undefined") return
  void caches
    .open("dues-device")
    .then(async (cache) => {
      if (deviceId) await cache.put("/__dues/device-id", new Response(deviceId))
      else await cache.delete("/__dues/device-id")
    })
    .catch(() => undefined)
}

/**
 * Turns reminders on for this browser. Must run from a click: browsers
 * show the permission prompt only for one.
 */
export async function enablePush(
  userId: string,
  publicKey: string,
  locale: Locale
): Promise<string> {
  const reg = await registration()
  if (!reg) throw new Error("The app is still starting. Try again in a moment.")
  let sub = await reg.pushManager.getSubscription()
  if (sub && !sameKey(sub, publicKey)) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  })
  return register(sub, userId, locale)
}

/** Turns reminders off here (and on the server, when it knows the device). */
export async function disablePush(deviceId?: string | null) {
  const sub = await subscription().catch(() => null)
  await sub?.unsubscribe().catch(() => false)
  store(null)
  if (deviceId) await api.removePushDevice(deviceId).catch(() => undefined)
}

/**
 * Before signing out: this browser stops getting the person's reminders.
 * The server drops the device when the session ends (server/auth.ts).
 */
export async function forgetPushHere() {
  if (!stored()) return
  const sub = await subscription().catch(() => null)
  await sub?.unsubscribe().catch(() => false)
  store(null)
}

/**
 * On every start of the signed-in app: browsers rotate subscriptions, and
 * the server forgets a device whose session was ended elsewhere. A browser
 * turned on by someone else gets nothing more for them.
 */
export async function resyncPush(
  userId: string,
  publicKey: string,
  locale: Locale
) {
  if (pushCapability() || Notification.permission !== "granted") return
  const mine = stored()
  if (!mine) return
  let sub = await subscription().catch(() => null)
  if (mine.userId !== userId) {
    await sub?.unsubscribe().catch(() => false)
    store(null)
    return
  }
  if (!sub) {
    store(null)
    return
  }
  // The server has new keys (moved, restored without vapid.json): the old
  // subscription can never be delivered to. Permission is already given.
  let replaces: string | undefined
  if (!sameKey(sub, publicKey)) {
    replaces = sub.endpoint
    await sub.unsubscribe().catch(() => false)
    const reg = await registration()
    sub =
      (await reg?.pushManager
        .subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(publicKey),
        })
        .catch(() => null)) ?? null
    if (!sub) {
      store(null)
      return
    }
  }
  try {
    await register(sub, userId, locale, { replaces, deviceId: mine.deviceId })
  } catch (error) {
    // Turned off or removed elsewhere, or someone else turned this browser
    // on since: off here too until turned on again. The browser's own
    // subscription stays (it may be theirs now).
    if (
      error instanceof ApiError &&
      (error.status === 404 || error.status === 409)
    )
      store(null)
  }
}

/**
 * A notification tapped while Dues is open: the worker asks this page to
 * go there (public/push-sw.js), in the workspace it names.
 */
export function onNotificationOpen(
  navigate: (path: string) => void,
  /** The session, fresh from the server, through the app's own cache. */
  signedIn: () => Promise<boolean>
) {
  if (!("serviceWorker" in navigator)) return
  navigator.serviceWorker.addEventListener("message", async (event) => {
    const data = event.data as { type?: string; url?: string } | null
    if (data?.type !== "dues:open" || typeof data.url !== "string") return
    const url = new URL(data.url, location.origin)
    if (url.origin !== location.origin) return
    const workspace = takeWorkspaceParam(url)
    const path = url.pathname + url.search + url.hash
    // A tab left open for long may hold a session the server has ended:
    // sign in first, then land on that page.
    if (!(await signedIn().catch(() => false))) {
      if (workspace) rememberWorkspace(workspace)
      rememberDestination(path)
      location.assign("/login")
      return
    }
    // Another workspace: load the page afresh in it, nothing cached from
    // this one may show.
    if (workspace && workspace !== currentWorkspace()) {
      rememberWorkspace(workspace)
      location.assign(path)
      return
    }
    navigate(path)
  })
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Removes `?w=` from a URL, returning the workspace id it named. */
function takeWorkspaceParam(url: URL): string | null {
  const id = url.searchParams.get("w")
  url.searchParams.delete("w")
  return id && UUID.test(id) ? id : null
}

/**
 * A page opened from a notification names its workspace in `?w=`: open
 * that one (the app checks membership before using it) and tidy the URL.
 * Print pages keep their own handling.
 */
export function adoptWorkspaceFromUrl(replace: (path: string) => void) {
  if (location.pathname.startsWith("/print/")) return
  const url = new URL(location.href)
  const workspace = takeWorkspaceParam(url)
  if (!workspace) return
  rememberWorkspace(workspace)
  replace(url.pathname + url.search + url.hash)
}

/** Whether this browser was turned on for someone (checked on start). */
export const hasLocalPush = () => stored() !== null
