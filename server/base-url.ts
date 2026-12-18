import { webUrl } from "../shared/web-url"
import { logger } from "./logger"

/**
 * The public origin when DUES_BASE_URL is not set. In development the
 * browser opens Vite (`npm run dev`), which proxies the API; a production
 * server is opened directly on its own port.
 */
export function defaultBaseUrl(production: boolean, port: number): string {
  return production ? `http://localhost:${port}` : "http://localhost:5173"
}

/** The upstream repository, the default answer to "where is the source". */
export const UPSTREAM_SOURCE = "https://github.com/nobottomline/dues"

/**
 * An address an admin set: written out with its http(s) scheme, and a web
 * address as people store them (`webUrl`: no user name or password, no
 * control characters), with its scheme and host lowercased.
 */
function adminUrl(name: string, value: string, example: string): string {
  const url = /^https?:\/\//i.test(value.trim()) ? webUrl(value) : null
  if (!url)
    throw new Error(
      `${name}: "${value}" is not an http(s) address without a user name or password, such as ${example}`
    )
  return url
}

/**
 * DUES_BASE_URL, checked at start, or the default for this server. The
 * scheme and host are lowercased and a trailing slash dropped, so
 * `${baseUrl}/path` is one address however it was written: the OAuth
 * issuer and resource are compared exactly, and clients lowercase both.
 */
export function baseUrl(
  value: string | undefined,
  production: boolean,
  port: number
): string {
  if (!value) return defaultBaseUrl(production, port)
  return adminUrl("DUES_BASE_URL", value, "https://dues.example.com").replace(
    /\/+$/,
    ""
  )
}

/**
 * Where the source of the running code is: DUES_SOURCE_URL as the admin
 * set it, else the upstream repository at the release this is (`tag`,
 * when the build is a tagged release), else the repository itself.
 */
export function sourceUrl(value: string | undefined, tag?: string | null) {
  if (value) return adminUrl("DUES_SOURCE_URL", value, UPSTREAM_SOURCE)
  return tag ? `${UPSTREAM_SOURCE}/tree/${tag}` : UPSTREAM_SOURCE
}

/**
 * Explains, in the server log, why a browser's writes are refused when the
 * page was opened at an address other than DUES_BASE_URL: a first run on
 * another port, a LAN address, a proxy in front. The browser only sees
 * "Cross-origin request". Logged at most once per interval, so a page
 * retrying (or another site probing) cannot flood the log.
 */
export function originHint(options: {
  baseUrl: string
  intervalMs?: number
  now?: () => number
  warn?: (fields: Record<string, unknown>, msg: string) => void
}) {
  const expected = new URL(options.baseUrl).origin
  const interval = options.intervalMs ?? 10 * 60_000
  const now = options.now ?? Date.now
  const warn = options.warn ?? logger.warn
  let last = -Infinity
  /** Call with a refused write's method, Origin header and status. */
  return (method: string, origin: string | undefined, status: number) => {
    if (status !== 403 || !origin || origin === "null" || origin === expected)
      return
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") return
    const at = now()
    if (at - last < interval) return
    last = at
    warn(
      { origin, baseUrl: expected },
      `refused a write from ${origin}, which is not DUES_BASE_URL (${expected}). ` +
        `If people open Dues at ${origin}, set DUES_BASE_URL=${origin} and restart.`
    )
  }
}
