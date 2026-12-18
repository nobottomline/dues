/**
 * Installing Dues as an app. Chromium browsers offer a prompt the page can
 * show from its own button; Safari has no prompt, only its own menu
 * (Share → Add to Home Screen on iPhone and iPad, File → Add to Dock on a
 * Mac), so the page explains where to tap instead.
 */
import { useSyncExternalStore } from "react"
import { parseDevice } from "@shared/devices"
import { isInstalled } from "./push"

type InstallPrompt = Event & {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

let deferred: InstallPrompt | null = null
let installed = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())

/** Called once at start-up, before the browser fires its event. */
export function captureInstallPrompt() {
  installed = isInstalled()
  // The browser's own install UI stays; this only keeps the event so the
  // page's button can open the same prompt.
  window.addEventListener("beforeinstallprompt", (event) => {
    deferred = event as InstallPrompt
    emit()
  })
  window.addEventListener("appinstalled", () => {
    deferred = null
    installed = true
    emit()
  })
}

export type InstallWay =
  /** Already running as the installed app. */
  | "installed"
  /** The browser's prompt is ready behind a button. */
  | "prompt"
  /** iPhone/iPad: Share → Add to Home Screen. */
  | "ios"
  /** Safari on a Mac: File → Add to Dock. */
  | "mac-safari"
  /** A Chromium browser that has not offered its prompt (yet): its menu. */
  | "menu"
  /** Firefox on a computer, and others: no app install. */
  | "none"

let cachedDeviceWay: InstallWay | null = null

function deviceWay(): InstallWay {
  if (cachedDeviceWay) return cachedDeviceWay
  const device = parseDevice(navigator.userAgent, {
    app: false,
    touch: navigator.maxTouchPoints > 1,
  })
  if (device.platform === "iphone" || device.platform === "ipad")
    cachedDeviceWay = "ios"
  else if (device.platform === "mac" && device.browser === "safari")
    cachedDeviceWay = "mac-safari"
  else if (device.browser === "firefox" && device.kind === "desktop")
    cachedDeviceWay = "none"
  else cachedDeviceWay = "menu"
  return cachedDeviceWay
}

function way(): InstallWay {
  if (installed) return "installed"
  if (deferred) return "prompt"
  return deviceWay()
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useInstall() {
  const current = useSyncExternalStore(subscribe, way, () => "none" as const)
  return {
    way: current,
    /** Opens the browser's install prompt; true when the person accepted. */
    prompt: async () => {
      const event = deferred
      if (!event) return false
      await event.prompt()
      const { outcome } = await event.userChoice
      // A prompt opens once; Chromium fires a fresh event if it may again.
      deferred = null
      emit()
      return outcome === "accepted"
    },
  }
}
