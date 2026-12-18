import { existsSync, mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { baseUrl, sourceUrl } from "./base-url"

// `server/env.ts` in development, `dist/server/index.mjs` in a release: in
// both cases the parent directory holds `drizzle/` and the web build.
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const defaultWebDir = existsSync(resolve(appRoot, "web/index.html"))
  ? resolve(appRoot, "web")
  : resolve(appRoot, "dist/web")

function readPort(value: string | undefined, fallback: number): number {
  const port = Number(value ?? fallback)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid port: ${value}`)
  }
  return port
}

/**
 * Where a trusted proxy puts the client's address: appended to
 * X-Forwarded-For (what Caddy does by default, and nginx as configured in
 * docs/reverse-proxy.md), or as the whole of X-Real-IP or CF-Connecting-IP
 * when the proxy, or Cloudflare, overwrites it.
 */
export const CLIENT_IP_HEADERS = [
  "x-forwarded-for",
  "x-real-ip",
  "cf-connecting-ip",
] as const
export type ClientIpHeader = (typeof CLIENT_IP_HEADERS)[number]

function readClientIpHeader(value: string | undefined): ClientIpHeader {
  const name = (value || "x-forwarded-for").trim().toLowerCase()
  if (!(CLIENT_IP_HEADERS as readonly string[]).includes(name))
    throw new Error(
      `DUES_CLIENT_IP_HEADER: "${value}" is not one of ${CLIENT_IP_HEADERS.join(", ")}`
    )
  return name as ClientIpHeader
}

const dataDir = resolve(process.env.DUES_DATA_DIR ?? "./data")
mkdirSync(dataDir, { recursive: true })
const production = process.env.NODE_ENV === "production"
const port = readPort(process.env.DUES_PORT, 8790)

export const env = {
  production,
  host: process.env.DUES_HOST ?? "127.0.0.1",
  port,
  /**
   * Public origin, e.g. https://dues.example.com: what people type in the
   * browser. Writes from any other origin are refused. No trailing slash
   * (see base-url.ts).
   */
  baseUrl: baseUrl(process.env.DUES_BASE_URL, production, port),
  /** False when baseUrl is the guess above; the server warns at start. */
  baseUrlSet: Boolean(process.env.DUES_BASE_URL),
  dataDir,
  databasePath: resolve(dataDir, "dues.db"),
  /** Directory with the built web app (index.html + assets). */
  webDir: resolve(process.env.DUES_WEB_DIR ?? defaultWebDir),
  migrationsDir: resolve(
    process.env.DUES_MIGRATIONS_DIR ?? resolve(appRoot, "drizzle")
  ),
  controlMigrationsDir: resolve(
    process.env.DUES_CONTROL_MIGRATIONS_DIR ??
      resolve(appRoot, "drizzle-control")
  ),
  /** Secret used to sign sessions; generated into the data dir if unset. */
  authSecret: process.env.DUES_AUTH_SECRET,
  /** Set to 0 to disable background exchange-rate downloads (tests, offline). */
  fxSync: process.env.DUES_FX_SYNC !== "0",
  /**
   * Addresses or CIDRs of the reverse proxies in front of the server, whose
   * client address header is believed (server/http.ts). Loopback is always
   * trusted. Example for Docker: DUES_TRUSTED_PROXIES=172.17.0.1
   */
  trustedProxies: (process.env.DUES_TRUSTED_PROXIES ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean),
  /** The header a trusted proxy names the client in; see `CLIENT_IP_HEADERS`. */
  clientIpHeader: readClientIpHeader(process.env.DUES_CLIENT_IP_HEADER),
  /** Set to 0 to never fetch service icons from their websites. */
  fetchIcons: process.env.DUES_FETCH_ICONS !== "0",
  /**
   * A public demo (DUES_DEMO=1): anyone opens it with one button as the
   * demo account (DUES_DEMO_USERNAME / DUES_DEMO_PASSWORD), and actions
   * that would let one visitor affect others beyond the data are off.
   * Pair it with a periodic reset of the data directory.
   */
  demo: process.env.DUES_DEMO === "1",
  /**
   * An offline IP location database (.mmdb: DB-IP City Lite or MaxMind
   * GeoLite2 City), to show roughly where each signed-in device is.
   */
  geoipDb: process.env.DUES_GEOIP_DB || undefined,
  /**
   * Behind Cloudflare: trust its CF-IPCountry / CF-IPCity headers. Only
   * when every request really comes through Cloudflare, or a client could
   * claim any location.
   */
  geoHeaders: process.env.DUES_GEO_HEADERS === "cloudflare",
  /**
   * Renewal reminders by Web Push. On by default: the server creates its
   * own VAPID keys in the data directory and needs outbound HTTPS to the
   * browsers' push services. Set to 0 on servers without internet access.
   */
  push: process.env.DUES_PUSH !== "0",
  /** Shared VAPID keys (several servers behind one address); else generated. */
  vapidPublicKey: process.env.DUES_VAPID_PUBLIC_KEY || undefined,
  vapidPrivateKey: process.env.DUES_VAPID_PRIVATE_KEY || undefined,
  /** Contact for push services (https: or mailto:); defaults to the base URL. */
  vapidSubject: process.env.DUES_VAPID_SUBJECT || undefined,
  /**
   * Reminder channels (ntfy, Telegram, Home Assistant, webhooks). On by
   * default; 0 keeps the server from sending anything to addresses its
   * users type in.
   */
  channels: process.env.DUES_CHANNELS !== "0",
  /**
   * Private networks channels may reach, for ntfy or Home Assistant at
   * home: addresses or CIDRs, each optionally with a port
   * ("192.168.1.10:8123, 10.0.0.0/24"). Empty by default: every person on
   * the server can send there once it is listed, so keep it narrow.
   */
  channelPrivateNetworks:
    process.env.DUES_CHANNEL_PRIVATE_NETWORKS || undefined,
  /**
   * The key that seals channel credentials (32 bytes, base64); else made
   * once in the data directory as channels.key. Several servers sharing
   * one database must share it.
   */
  channelsKey: process.env.DUES_CHANNELS_KEY || undefined,
  /**
   * Where people can get the source of the code this server runs (AGPL
   * section 13), as the admin set it; server/version.ts fills in the
   * default. A modified version must point it at its own source.
   */
  sourceUrl: process.env.DUES_SOURCE_URL
    ? sourceUrl(process.env.DUES_SOURCE_URL)
    : undefined,
  /**
   * Checks once a day whether a newer release is out (a request to GitHub
   * with nothing about this server in it). Set to 0 to never check.
   */
  updateCheck: process.env.DUES_UPDATE_CHECK !== "0",
  /** Where releases are announced: a mirror (https:) or a file (file:). */
  updateUrl:
    process.env.DUES_UPDATE_URL ||
    "https://github.com/nobottomline/dues/releases/latest/download/dues-release.json",
  /**
   * Where the updater reports (updater.json, status.json). The app only
   * reads it; see docs/architecture.md, "Updates".
   */
  updateStateDir: resolve(
    process.env.DUES_UPDATE_STATE_DIR ?? "/var/lib/dues-update"
  ),
  demoUsername: process.env.DUES_DEMO_USERNAME ?? "demo",
  demoPassword: process.env.DUES_DEMO_PASSWORD ?? "",
}
