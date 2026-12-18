import { formatClientHints } from "@shared/devices"

let cached: string | undefined

/**
 * What the server cannot tell from the user agent: whether Dues runs as
 * the installed app, and whether this is a touch screen (an iPad says it
 * is a Mac). Sent with requests so the account page can name the device.
 */
export function clientHints(): string {
  if (cached !== undefined) return cached
  if (typeof window === "undefined") return ""
  const app =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  cached = formatClientHints({ app, touch: navigator.maxTouchPoints > 1 })
  return cached
}
