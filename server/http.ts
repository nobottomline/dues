import { zValidator } from "@hono/zod-validator"
import { getConnInfo } from "@hono/node-server/conninfo"
import { BlockList, isIP } from "node:net"
import type { Context } from "hono"
import { HTTPException } from "hono/http-exception"
import { z, ZodError } from "zod"
import { env, type ClientIpHeader } from "./env"
import { logger } from "./logger"

export const idParam = z.object({ id: z.string().min(1) })

export const validate = <T extends z.ZodType>(
  target: "json" | "param" | "query",
  schema: T
) =>
  zValidator(target, schema, (result, c) => {
    if (!result.success) {
      return c.json(
        {
          error: "Invalid input",
          issues: z.treeifyError(result.error as unknown as ZodError),
        },
        400
      )
    }
    // Parsing awaits, so a reset, block or sign-out can have committed since
    // the request arrived and was checked. Workspace routes pass `recheck` in
    // their bindings; every other router checks access on its own. Query and
    // parameter validators count too: they are the only input of a delete.
    // Handlers that await more (a download, a parse) check again right before
    // they write.
    if (!["GET", "HEAD"].includes(c.req.method))
      (c.env as { recheck?: () => void } | undefined)?.recheck?.()
  })

/** Rejects cross-site writes: JSON body plus same-origin Origin header. */
export function sameOriginWrites() {
  const allowed = new URL(env.baseUrl).origin
  return async (c: Context, next: () => Promise<void>) => {
    const method = c.req.method
    if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
      const origin = c.req.header("origin")
      if (origin && origin !== allowed)
        throw new HTTPException(403, { message: "Cross-origin request" })
      // POST is the only state-changing method a cross-site form can send
      // without a CORS preflight; insisting on JSON closes that path.
      const type = c.req.header("content-type") ?? ""
      if (
        method === "POST" &&
        !type.trim().toLowerCase().startsWith("application/json")
      ) {
        throw new HTTPException(415, { message: "Expected application/json" })
      }
    }
    await next()
  }
}

/**
 * The client address, for rate limits and the list of signed-in devices.
 *
 * Behind a reverse proxy every connection comes from the proxy, so the
 * client is read from a header the proxy writes, but only when the
 * connection comes from a proxy the admin trusts (DUES_TRUSTED_PROXIES,
 * loopback by default): anyone else could pick a fresh rate-limit bucket
 * by inventing one. Which header is DUES_CLIENT_IP_HEADER:
 *
 * - `x-forwarded-for` (default): each proxy appends the address it got the
 *   request from, after whatever the client sent. Read from the right, the
 *   first address that is not a trusted proxy is the client.
 * - `x-real-ip` or `cf-connecting-ip`: one address, which the proxy (or
 *   Cloudflare) must overwrite, never pass on from the client.
 *
 * docs/reverse-proxy.md shows the settings for nginx, Caddy and
 * Cloudflare Tunnel.
 */
export type ClientIpPolicy = {
  header: ClientIpHeader
  trusted(address: string): boolean
}

/** Loopback plus DUES_TRUSTED_PROXIES; see `parseProxies`. */
const proxies = parseProxies(env.trustedProxies)

const policy: ClientIpPolicy = {
  header: env.clientIpHeader,
  trusted: (address) =>
    isIP(address) > 0 && proxies.check(address, family(address)),
}

const family = (address: string) => (isIP(address) === 6 ? "ipv6" : "ipv4")

/**
 * One spelling per address, since it keys rate limits and is stored with
 * sessions: IPv6 lowercased and compressed, and an IPv4 address carried in
 * IPv6 (`::ffff:203.0.113.5`, `::FFFF:…`, `0:0:0:0:0:ffff:…`,
 * `::ffff:cb00:7105`) as plain IPv4. Anything else is returned as given.
 */
export function canonicalIp(address: string): string {
  if (isIP(address) !== 6) return address
  // A zone id (`fe80::1%eth0`) is not valid in a URL: the address is
  // compressed without it, and the zone, a name of the OS, kept as given.
  const at = address.indexOf("%")
  const zone = at === -1 ? "" : address.slice(at)
  let host: string
  try {
    host = new URL(
      `http://[${at === -1 ? address : address.slice(0, at)}]/`
    ).hostname.slice(1, -1)
  } catch {
    return address.toLowerCase()
  }
  if (zone) return host + zone
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
  if (!mapped) return host
  const high = parseInt(mapped[1], 16)
  const low = parseInt(mapped[2], 16)
  return [high >> 8, high & 255, low >> 8, low & 255].join(".")
}

/**
 * The rate-limit key for a client address: IPv4 as it is, IPv6 by its /64
 * network. One subscriber usually gets a whole /64 and can pick any
 * address in it, so counting single IPv6 addresses would let one client
 * start afresh at will. Better Auth counts its sign-in limits the same way.
 */
export function rateKey(address: string): string {
  const ip = canonicalIp(address)
  if (isIP(ip) !== 6) return ip
  const [head, tail = ""] = ip.split("%")[0].split("::")
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const groups = ip.includes("::")
    ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right]
    : left
  return `${canonicalIp(`${groups.slice(0, 4).join(":")}::`)}/64`
}

/**
 * The addresses requests may come through: loopback always, and the
 * admin's addresses or CIDRs. Anything else in the list stops the server,
 * so a typo cannot quietly leave every client in one bucket.
 */
export function parseProxies(entries: string[]): BlockList {
  const list = new BlockList()
  list.addSubnet("127.0.0.0", 8, "ipv4")
  list.addAddress("::1", "ipv6")
  for (const entry of entries) {
    const [address, prefix, extra] = entry.split("/")
    const kind = isIP(address)
    const max = kind === 6 ? 128 : 32
    const bits = prefix === undefined ? max : Number(prefix)
    if (
      !kind ||
      extra !== undefined ||
      (prefix !== undefined && !/^\d{1,3}$/.test(prefix)) ||
      bits > max
    )
      throw new Error(
        `DUES_TRUSTED_PROXIES: "${entry}" is not an address or network`
      )
    list.addSubnet(address, bits, kind === 6 ? "ipv6" : "ipv4")
  }
  return list
}

/** An address as a proxy writes it: bare, `[v6]:port` or `v4:port`. */
function headerAddress(value: string): string | null {
  let address = value.trim()
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(address)
  if (bracketed) address = bracketed[1]
  else if (/^[\d.]+:\d+$/.test(address))
    address = address.slice(0, address.lastIndexOf(":"))
  return isIP(address) ? canonicalIp(address) : null
}

/**
 * The client behind a connection from `peer`, reading `header` only when
 * the peer is a trusted proxy. Pure, for tests; `clientIp` applies it.
 */
export function clientAddress(
  peer: string,
  header: (name: string) => string | undefined,
  { header: name, trusted }: ClientIpPolicy
): string {
  peer = canonicalIp(peer)
  if (!trusted(peer)) return peer
  const value = header(name)
  if (value === undefined) return peer
  if (name !== "x-forwarded-for") return headerAddress(value) ?? peer
  let client = peer
  const hops = value.split(",")
  for (let i = hops.length - 1; i >= 0; i--) {
    // A malformed entry was not written by a proxy we trust: stop at the
    // last address one of them vouched for.
    const hop = headerAddress(hops[i])
    if (!hop) break
    client = hop
    if (!trusted(hop)) break
  }
  return client
}

let warnedNoHeader = false

/** The socket's address, or null without one (in-process requests). */
function peerAddress(c: Context): string | null {
  try {
    return canonicalIp(getConnInfo(c).remote.address ?? "")
  } catch {
    return null
  }
}

export function clientIp(c: Context): string {
  // Internal in-process dispatches (e.g. MCP tool calls) pass the already-
  // resolved client address via bindings, never via a spoofable header.
  const bound = (c.env as { clientIp?: unknown } | undefined)?.clientIp
  if (typeof bound === "string" && bound) return bound
  const peer = peerAddress(c)
  // Vitest calls the app without a socket, as if through a local proxy.
  const testing = peer === null && Boolean(process.env.VITEST)
  const read = (name: string) => c.req.header(name)
  const address = clientAddress(
    peer ?? "",
    read,
    testing ? { ...policy, trusted: () => true } : policy
  )
  if (
    !warnedNoHeader &&
    peer &&
    address === peer &&
    read(policy.header) === undefined &&
    policy.trusted(peer) &&
    relayed(c)
  ) {
    // A proxy that sends no client header puts everyone behind it in one
    // rate-limit bucket. A request that does not look relayed is someone
    // on this machine: a health check, or a browser at localhost:8790
    // through Docker's published port, which arrives from the bridge
    // gateway, the same trusted address a proxy on the host uses.
    warnedNoHeader = true
    logger.warn(
      { proxy: peer, header: policy.header },
      "a trusted proxy sent no client address header: every client behind it shares one rate limit (docs/reverse-proxy.md)"
    )
  }
  return address || "unknown"
}

const LOCAL = parseProxies([])

/** Headers only a proxy (or a client lying about one) sends. */
const FORWARDING_HEADERS = [
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
  "x-forwarded-server",
  "x-real-ip",
  "cf-connecting-ip",
  "cf-ray",
  "true-client-ip",
  "via",
]

/** Whether a host (`Host` header or URL authority) is this machine's. */
export function localHost(value: string): boolean {
  // A host and port only: `x@127.0.0.1` or `127.0.0.1/…` would parse to a
  // loopback host while naming something else.
  if (/[@/?#\\]/.test(value)) return false
  let host: string
  try {
    host = new URL(`http://${value}`).hostname
  } catch {
    return false
  }
  host = host.replace(/^\[|\]$/g, "")
  return (
    host === "localhost" || (isIP(host) > 0 && LOCAL.check(host, family(host)))
  )
}

/**
 * Whether a request looks relayed by a proxy rather than made here: it
 * names a host other than this machine, carries a forwarding header, comes
 * from a browser page on another host, or speaks HTTP/1.0, which nginx
 * uses towards the app unless told otherwise. A proxy on this machine
 * with nginx's bare `proxy_pass` (Host 127.0.0.1, no headers) shows only
 * the last two; one configured as docs/reverse-proxy.md says shows all.
 */
function relayed(c: Context): boolean {
  if (FORWARDING_HEADERS.some((name) => c.req.header(name) !== undefined))
    return true
  if (!localHost(c.req.header("host") ?? "")) return true
  for (const name of ["origin", "referer"]) {
    const value = c.req.header(name)
    if (value === undefined || value === "null") continue
    try {
      if (!localHost(new URL(value).host)) return true
    } catch {
      return true
    }
  }
  const incoming = (c.env as { incoming?: { httpVersion?: string } })?.incoming
  return incoming?.httpVersion === "1.0"
}

/**
 * A request made on this machine directly, not relayed by a proxy: a
 * loopback connection that `relayed` finds nothing proxied about.
 */
export function fromThisMachine(c: Context): boolean {
  const peer = peerAddress(c)
  if (!peer || !LOCAL.check(peer, family(peer))) return false
  return !relayed(c)
}

/** A copy of the request for Better Auth with a trusted client address. */
export function forAuth(
  c: Context,
  init?: { url?: URL; body?: string; ip?: string }
): Request {
  const headers = new Headers(c.req.raw.headers)
  // Only the address below counts; drop every header that names one.
  headers.delete("x-forwarded-for")
  headers.delete("x-real-ip")
  headers.delete("cf-connecting-ip")
  headers.set("x-dues-client-ip", init?.ip ?? clientIp(c))
  if (init?.body !== undefined) {
    headers.set("content-type", "application/json")
    headers.delete("content-length")
  }
  return new Request(init?.url ?? c.req.raw.url, {
    method: init?.body !== undefined ? "POST" : c.req.raw.method,
    headers,
    body:
      init?.body ??
      (c.req.raw.method === "GET" || c.req.raw.method === "HEAD"
        ? undefined
        : c.req.raw.body),
    // Node's fetch needs duplex for streamed bodies.
    duplex: "half",
  } as RequestInit)
}

/**
 * Fixed-window attempt counts per key (a client address, a token), held in
 * memory and bounded: past `cap` keys, expired windows go first and then
 * the oldest, so a flood of fresh addresses cannot reset everyone's count.
 */
export class AttemptWindow {
  private readonly hits = new Map<string, { count: number; until: number }>()

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly cap = 10_000
  ) {}

  /** Seconds to wait while `key` has used up its attempts, else null. */
  blocked(key: string, now = Date.now()): number | null {
    const entry = this.hits.get(key)
    if (!entry || entry.until <= now || entry.count < this.max) return null
    return Math.max(1, Math.ceil((entry.until - now) / 1000))
  }

  /** Counts an attempt: seconds to wait when it is one too many, else null. */
  hit(key: string, now = Date.now()): number | null {
    const entry = this.hits.get(key)
    if (!entry || entry.until <= now) {
      // Re-inserted, so the map stays ordered by when each window started.
      this.hits.delete(key)
      this.evict(now)
      this.hits.set(key, { count: 1, until: now + this.windowMs })
      return null
    }
    if (++entry.count > this.max)
      return Math.max(1, Math.ceil((entry.until - now) / 1000))
    return null
  }

  get size() {
    return this.hits.size
  }

  private evict(now: number) {
    if (this.hits.size < this.cap) return
    for (const [key, entry] of this.hits) {
      if (entry.until <= now) this.hits.delete(key)
      else break
    }
    for (const key of this.hits.keys()) {
      if (this.hits.size < this.cap) break
      this.hits.delete(key)
    }
  }
}

/** A 429 that says when to come back. */
export function tooMany(c: Context, retryAfter: number, message: string) {
  c.header("retry-after", String(retryAfter))
  return new HTTPException(429, { message })
}

/**
 * A small fixed-window limiter per client address, for public endpoints
 * Better Auth does not cover (setup, invite and reset links).
 */
export function rateLimit(max: number, windowMs: number) {
  const window = new AttemptWindow(max, windowMs)
  return async (c: Context, next: () => Promise<void>) => {
    const wait = window.hit(rateKey(clientIp(c)))
    if (wait !== null)
      throw tooMany(c, wait, "Too many attempts, wait a minute")
    await next()
  }
}

/** Minimal async mutex: callers run one at a time, in arrival order. */
export class Mutex {
  private tail: Promise<void> = Promise.resolve()
  acquire(): Promise<() => void> {
    let release!: () => void
    const next = new Promise<void>((resolve) => (release = resolve))
    const ready = this.tail.then(() => release)
    this.tail = this.tail.then(() => next)
    return ready
  }
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** Whether `If-None-Match` names this ETag (weak comparison, RFC 9110 §13.1.2). */
export function etagMatches(header: string, etag: string): boolean {
  if (header.trim() === "*") return true
  const opaque = etag.replace(/^W\//, "")
  return header
    .split(",")
    .some((tag) => tag.trim().replace(/^W\//, "") === opaque)
}
