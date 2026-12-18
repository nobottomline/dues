import { lookup as systemLookup, type LookupAddress } from "node:dns"
import { Resolver } from "node:dns/promises"
import { BlockList, isIP } from "node:net"
import { networkInterfaces } from "node:os"
import { Agent, fetch as undiciFetch } from "undici"

/**
 * Outbound requests to addresses people type in: notification channels,
 * push services, website icons.
 *
 * A name is resolved by the connector itself and every address it returns
 * is checked when the connection is made, so a DNS answer cannot change
 * between a check and the connect, and a name with one bad address is
 * refused whichever address would be picked. Private networks are refused
 * unless the server's admin lists them (DUES_CHANNEL_PRIVATE_NETWORKS, for
 * channels only), optionally down to a port: one person on a shared server
 * must not be able to make it talk to the rest of the LAN. The server's
 * own addresses count as private, public ones included: a request to its
 * public address comes back in from inside (hairpin NAT) and reaches
 * ports the firewall closes to the internet.
 */

/* ------------------------------ Name lookups ------------------------------ */

/**
 * DNS for outbound requests. `dns.lookup` runs getaddrinfo on libuv's four
 * worker threads, which file access, compression and password hashing
 * share, and gives it no deadline: a handful of slow names would stall
 * sign-ins. This asks DNS servers directly (c-ares, no threads). c-ares
 * retries each configured server with growing waits, so how long it takes
 * depends on resolv.conf; `resolveHost` puts its own deadline on top.
 */
const resolver = new Resolver({ timeout: 1_000, tries: 2 })

/**
 * Every lookup ends within this: the time a channel's save waits for its
 * address check (server/channels/kinds.ts). With system lookups allowed,
 * DNS gets at most `DNS_MS` of it, so the system has a second to answer.
 */
export const LOOKUP_MS = 3_000
const DNS_MS = 2_000

/**
 * System lookups run one at a time (one worker thread at most), and at
 * most this many are queued, the running one included; past that a lookup
 * fails at once instead of queueing work nobody will wait for.
 */
const SYSTEM_QUEUE_MAX = 5
let systemBusy: Promise<unknown> = Promise.resolve()
let systemQueued = 0

const failure = (hostname: string, code: string, message: string) =>
  Object.assign(new Error(`${hostname} ${message}`), { code })
const notFound = (hostname: string) =>
  failure(hostname, "ENOTFOUND", "was not found")
const tooSlow = (hostname: string) =>
  failure(hostname, "ETIMEOUT", "took too long to look up")

/** DNS answers after which the system may still know the name. */
const ASK_SYSTEM = new Set([
  "ENOTFOUND",
  "ENODATA",
  "ETIMEOUT",
  "ESERVFAIL",
  "ECONNREFUSED",
  "EREFUSED",
])

/** Names only the local network knows: mDNS, or a bare host name. */
const localName = (name: string) =>
  !name.includes(".") || name.endsWith(".local")

/** `promise`, or `error()` once `deadline` (a `Date.now()` time) passes. */
function until<T>(
  promise: Promise<T>,
  deadline: number,
  error: () => Error
): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(error()),
        Math.max(0, deadline - Date.now())
      )
      // A deadline alone never keeps the process alive.
      timer.unref()
    }),
  ]).finally(() => clearTimeout(timer))
}

/**
 * The addresses a name resolves to, IPv4 first, within `LOOKUP_MS`.
 * `localhost` is loopback without asking anyone. With `system`, for
 * channels on a home network an admin allowed, a name DNS does not know or
 * cannot answer for is looked up the way the operating system would
 * (`/etc/hosts`, mDNS), and `.local` and single-label names go there
 * directly.
 */
export async function resolveHost(
  hostname: string,
  options: { system?: boolean } = {}
): Promise<LookupAddress[]> {
  const name = hostname.replace(/\.$/, "").toLowerCase()
  if (name === "localhost" || name.endsWith(".localhost"))
    return [
      { address: "127.0.0.1", family: 4 },
      { address: "::1", family: 6 },
    ]
  const started = Date.now()
  const deadline = started + LOOKUP_MS
  if (options.system && localName(name)) return systemResolve(name, deadline)
  let v4: PromiseSettledResult<string[]>
  let v6: PromiseSettledResult<string[]>
  try {
    ;[v4, v6] = await until(
      Promise.allSettled([resolver.resolve4(name), resolver.resolve6(name)]),
      options.system ? started + DNS_MS : deadline,
      () => tooSlow(name)
    )
  } catch (error) {
    if (options.system) return systemResolve(name, deadline)
    throw error
  }
  const found: LookupAddress[] = [
    ...(v4.status === "fulfilled" ? v4.value : []).map((address) => ({
      address,
      family: 4,
    })),
    ...(v6.status === "fulfilled" ? v6.value : []).map((address) => ({
      address,
      family: 6,
    })),
  ]
  if (found.length) return found
  const reason = [v4, v6].find((r) => r.status === "rejected")?.reason as
    NodeJS.ErrnoException | undefined
  const unknown =
    !reason || reason.code === "ENOTFOUND" || reason.code === "ENODATA"
  if (options.system && (!reason?.code || ASK_SYSTEM.has(reason.code)))
    return systemResolve(name, deadline)
  throw unknown ? notFound(name) : reason
}

/**
 * getaddrinfo, one name at a time. A lookup whose caller has stopped
 * waiting by its turn is not started; getaddrinfo itself cannot be
 * stopped once it runs.
 */
function systemResolve(
  name: string,
  deadline: number
): Promise<LookupAddress[]> {
  if (Date.now() >= deadline) return Promise.reject(tooSlow(name))
  if (systemQueued >= SYSTEM_QUEUE_MAX)
    return Promise.reject(
      failure(name, "EAI_AGAIN", "was not looked up: too many lookups waiting")
    )
  // A place in the queue is held until the lookup ends, or, for one that
  // never started, until its caller stops waiting: a stuck getaddrinfo
  // must not keep refusing lookups nobody is waiting behind any more.
  systemQueued++
  let held = true
  let started = false
  const release = () => {
    if (held) systemQueued--
    held = false
  }
  const lookup = systemBusy
    .then(() => {
      if (Date.now() >= deadline) throw tooSlow(name)
      started = true
      return new Promise<LookupAddress[]>((resolve, reject) =>
        systemLookup(name, { all: true }, (error, addresses) =>
          error ? reject(error) : resolve(addresses)
        )
      )
    })
    .finally(release)
  systemBusy = lookup.catch(() => {})
  return until(lookup, deadline, () => {
    if (!started) release()
    return tooSlow(name)
  })
}

/* ----------------------------- Address policy ----------------------------- */

/*
 * Only global unicast addresses are public; every IPv6 form that embeds an
 * IPv4 address (mapped, compatible, NAT64, 6to4, Teredo) is refused
 * outright rather than parsed, so no textual variant can smuggle in a
 * private IPv4 target.
 */
// Separate lists: a BlockList also matches IPv4 against mapped IPv6 rules.
const blocked4 = new BlockList()
const blocked6 = new BlockList()
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked4.addSubnet(net, prefix, "ipv4")
for (const [net, prefix] of [
  ["::", 96],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const)
  blocked6.addSubnet(net, prefix, "ipv6")

/** Whether an address is outside the public internet (or not one at all). */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return blocked4.check(address, "ipv4")
  if (family === 6) return blocked6.check(address, "ipv6")
  return true
}

/** The addresses of this machine's interfaces, re-read every half minute. */
let own: { list: BlockList; until: number } | null = null
const OWN_TTL_MS = 30_000

/** Whether an address is one of this machine's own. */
export function isOwnAddress(address: string): boolean {
  const now = Date.now()
  if (!own || own.until <= now) {
    const list = new BlockList()
    for (const entries of Object.values(networkInterfaces()))
      for (const entry of entries ?? []) {
        // Zone ids (`fe80::1%en0`) are link-local, refused anyway.
        const plain = entry.address.split("%")[0]
        if (isIP(plain))
          list.addAddress(plain, entry.family === "IPv6" ? "ipv6" : "ipv4")
      }
    own = { list, until: now + OWN_TTL_MS }
  }
  const family = isIP(address)
  return family !== 0 && own.list.check(address, family === 6 ? "ipv6" : "ipv4")
}

/** Public and not this machine: where icons and pushes may go. */
export const isPublicAddress = (address: string) =>
  !isPrivateAddress(address) && !isOwnAddress(address)

/** Why an address was refused before anything was sent. */
export class BlockedAddressError extends Error {
  constructor(
    readonly address: string,
    readonly reason: "private" | "insecure" = "private"
  ) {
    super(
      reason === "insecure"
        ? "Plain http is only allowed to private networks the admin allows"
        : "The address is on a private network"
    )
    this.name = "BlockedAddressError"
  }
}

type Lookup = NonNullable<
  ConstructorParameters<typeof Agent>[0]
>["connect"] extends infer C
  ? C extends { lookup?: infer L }
    ? NonNullable<L>
    : never
  : never

/**
 * A connector `lookup` that resolves with `resolveHost` and refuses the
 * connection when `refuse` objects to any address the name has.
 */
export function checkedLookup(
  refuse: (address: string) => Error | null,
  options: { system?: boolean } = {}
): Lookup {
  return (hostname, lookupOptions, callback) => {
    resolveHost(hostname, options).then(
      (list) => {
        let refused: Error | null =
          list.length === 0 ? new BlockedAddressError(hostname) : null
        for (const a of list) refused ??= refuse(a.address)
        if (refused) return callback(refused, "", 4)
        if ((lookupOptions as { all?: boolean }).all)
          return (callback as unknown as (e: null, a: LookupAddress[]) => void)(
            null,
            list
          )
        callback(null, list[0].address, list[0].family)
      },
      (error: Error) => callback(error, "", 4)
    )
  }
}

/**
 * The connector for icon downloads and push services: public addresses
 * only, checked on every address at connect time (no DNS rebinding). TLS
 * still verifies the original hostname.
 */
export const publicOnly = new Agent({
  connect: {
    timeout: 8_000,
    lookup: checkedLookup((address) =>
      isPublicAddress(address) ? null : new BlockedAddressError(address)
    ),
  },
})

const TIMEOUT_MS = 10_000
const MAX_RESPONSE_BYTES = 64 * 1024

/** Never reachable, whatever an admin allows: cloud metadata and kin. */
const NEVER = new BlockList()
NEVER.addSubnet("169.254.0.0", 16, "ipv4")
NEVER.addSubnet("0.0.0.0", 8, "ipv4")
NEVER.addSubnet("224.0.0.0", 4, "ipv4")
NEVER.addSubnet("240.0.0.0", 4, "ipv4")
// Cloud metadata inside ranges an admin might allow (Alibaba in CGNAT
// space, which Tailscale also uses; AWS over IPv6 in ULA space).
NEVER.addAddress("100.100.100.200", "ipv4")
const NEVER6 = new BlockList()
NEVER6.addSubnet("fe80::", 10, "ipv6")
NEVER6.addSubnet("ff00::", 8, "ipv6")
NEVER6.addAddress("::", "ipv6")
NEVER6.addAddress("fd00:ec2::254", "ipv6")
// IPv6 forms that carry an IPv4 address (mapped, compatible, NAT64, 6to4,
// Teredo): the IPv4 rules would be bypassed by the spelling.
for (const [net, prefix] of [
  ["::", 96],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["2002::", 16],
  ["2001::", 32],
] as const)
  NEVER6.addSubnet(net, prefix, "ipv6")

const LOOPBACK = new BlockList()
LOOPBACK.addSubnet("127.0.0.0", 8, "ipv4")
const LOOPBACK6 = new BlockList()
LOOPBACK6.addAddress("::1", "ipv6")

function never(address: string) {
  const family = isIP(address)
  // ::1 sits inside ::/96 (IPv4-compatible) but is plain loopback.
  if (family === 6 && LOOPBACK6.check(address, "ipv6")) return false
  return family === 4
    ? NEVER.check(address, "ipv4")
    : family === 6
      ? NEVER6.check(address, "ipv6")
      : true
}

function loopback(address: string) {
  const family = isIP(address)
  return family === 4
    ? LOOPBACK.check(address, "ipv4")
    : LOOPBACK6.check(address, "ipv6")
}

type Rule = {
  list: BlockList
  family: "ipv4" | "ipv6"
  port: number | null
  loopback: boolean
  /** One address, not a network. */
  single: boolean
}

export type Networks = {
  entries: string[]
  /** Whether a private address (and port) is one the admin allows. */
  has(address: string, port: number): boolean
}

/**
 * Parses an admin's list of private networks: addresses or CIDRs, each
 * optionally with a port, comma separated:
 * `192.168.1.10:8123, 10.0.0.0/24, [fd00::5]:80, 127.0.0.1:8080`.
 * Host names are not accepted (the check is on the address connected to).
 * Loopback is reachable only through an entry inside loopback itself, and
 * the server's other addresses only through an entry naming that address,
 * so a broad entry never opens the server's own ports.
 */
export function parseNetworks(value: string | undefined): Networks {
  const rules: Rule[] = []
  const entries: string[] = []
  for (const raw of (value ?? "").split(/[\s,]+/)) {
    const entry = raw.trim()
    if (!entry) continue
    const match =
      /^\[([0-9a-fA-F:.]+)\](?:\/(\d{1,3}))?(?::(\d{1,5}))?$/.exec(entry) ??
      /^([0-9.]+)(?:\/(\d{1,2}))?(?::(\d{1,5}))?$/.exec(entry) ??
      /^([0-9a-fA-F:]+:[0-9a-fA-F:.]*)(?:\/(\d{1,3}))?$/.exec(entry)
    const address = match?.[1] ?? ""
    const family = isIP(address)
    const max = family === 4 ? 32 : 128
    const prefix = match?.[2] === undefined ? max : Number(match[2])
    const port = match?.[3] === undefined ? null : Number(match[3])
    if (
      !match ||
      !family ||
      prefix > max ||
      (port !== null && (port < 1 || port > 65535)) ||
      never(address)
    )
      throw new Error(
        `DUES_CHANNEL_PRIVATE_NETWORKS: "${entry}" is not an address or network that may be allowed`
      )
    const list = new BlockList()
    const kind = family === 4 ? "ipv4" : "ipv6"
    list.addSubnet(address, prefix, kind)
    rules.push({
      list,
      family: kind,
      port,
      loopback: loopback(address),
      single: prefix === max,
    })
    entries.push(entry)
  }
  return {
    entries,
    has(address, port) {
      const family = isIP(address) === 4 ? "ipv4" : "ipv6"
      const isLoop = loopback(address)
      const self = !isLoop && isOwnAddress(address)
      return rules.some(
        (r) =>
          r.family === family &&
          r.loopback === isLoop &&
          (!self || r.single) &&
          (r.port === null || r.port === port) &&
          r.list.check(address, family)
      )
    },
  }
}

export type OutboundResponse = {
  status: number
  headers: Headers
  /** The start of the body (at most `maxBytes`), for errors and small answers. */
  text: string
}

export type OutboundRequest = {
  method?: "GET" | "POST"
  headers?: Record<string, string>
  body?: string
  /** Default 64 KB; a longer body is cut there. */
  maxBytes?: number
  /** Decide by the status alone; the body is not waited for. */
  skipBody?: boolean
}

export type Outbound = {
  /**
   * Whether an address may be reached at this port over this scheme:
   * public addresses over https (and http: the payload is the person's
   * choice; see `check`), private ones only when listed.
   */
  check(
    address: string,
    port: number,
    protocol: string
  ): BlockedAddressError | null
  /** Sends one request; never follows redirects (the caller sees a 3xx). */
  send(url: URL, init: OutboundRequest): Promise<OutboundResponse>
  /** The addresses a host name has, looked up as `send` would. */
  resolve(hostname: string): Promise<string[]>
}

const portOf = (url: URL) =>
  url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80

export function outbound(networks: Networks): Outbound {
  // Names the admin's home network knows may live outside DNS.
  const system = networks.entries.length > 0
  const check = (address: string, port: number, protocol: string) => {
    if (never(address)) return new BlockedAddressError(address)
    if (isPrivateAddress(address) || isOwnAddress(address)) {
      if (!networks.has(address, port)) return new BlockedAddressError(address)
      return null
    }
    // Reminders carry names and amounts: across the internet, only
    // encrypted. Plain http is for a LAN the admin allowed.
    if (protocol !== "https:")
      return new BlockedAddressError(address, "insecure")
    return null
  }

  return {
    check,
    async resolve(hostname) {
      return (await resolveHost(hostname, { system })).map((a) => a.address)
    },
    async send(url, init) {
      if (url.protocol !== "https:" && url.protocol !== "http:")
        throw new Error("Only http and https addresses are allowed")
      if (url.username || url.password)
        throw new Error("Credentials in the address are not allowed")
      const port = portOf(url)
      // An address written as an IP is connected to without a lookup, so
      // it is checked here, after the URL parser normalised it.
      const literal = url.hostname.replace(/^\[|\]$/g, "")
      if (isIP(literal)) {
        const refused = check(literal, port, url.protocol)
        if (refused) throw refused
      }
      // One connector per request: the rule depends on its port and
      // scheme, and nothing is pooled across people's channels.
      const agent = new Agent({
        connect: {
          timeout: TIMEOUT_MS,
          lookup: checkedLookup(
            (address) => check(address, port, url.protocol),
            { system }
          ),
        },
        headersTimeout: TIMEOUT_MS,
        bodyTimeout: TIMEOUT_MS,
      })
      const limit = init.maxBytes ?? MAX_RESPONSE_BYTES
      try {
        const response = await undiciFetch(url, {
          method: init.method ?? "POST",
          headers: init.headers,
          body: init.body,
          redirect: "manual",
          dispatcher: agent,
          // One deadline for connecting, the answer and its body.
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        let text = ""
        if (response.body && !init.skipBody) {
          const chunks: Buffer[] = []
          let size = 0
          try {
            for await (const chunk of response.body) {
              const buffer = Buffer.from(chunk)
              chunks.push(buffer.subarray(0, limit - size))
              size += buffer.length
              if (size >= limit) break
            }
          } catch {
            // The status is in: an answer cut short is still that answer.
          } finally {
            await response.body.cancel().catch(() => {})
          }
          text = Buffer.concat(chunks).toString("utf8")
        } else await response.body?.cancel().catch(() => {})
        return {
          status: response.status,
          headers: response.headers as unknown as Headers,
          text,
        }
      } finally {
        void agent.close().catch(() => {})
      }
    },
  }
}

/** The refusal behind an error, when an address was refused. */
export function blockedAddress(error: unknown): BlockedAddressError | null {
  for (let e = error; e instanceof Error; e = e.cause)
    if (e instanceof BlockedAddressError) return e
  return null
}

/** Whether a request failed by running out of time, its lookup included. */
export function timedOut(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause)
    if (
      (e as NodeJS.ErrnoException).code === "ETIMEOUT" ||
      e.name === "TimeoutError" ||
      e.name === "AbortError" ||
      e.name === "ConnectTimeoutError" ||
      e.name === "HeadersTimeoutError" ||
      e.name === "BodyTimeoutError"
    )
      return true
  return false
}
