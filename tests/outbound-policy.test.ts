import { ReadableStream } from "node:stream/web"
import { fetch, Response } from "undici"
import { afterEach, describe, expect, it, vi } from "vitest"

// Where the server's own outbound requests (icons, push, channels) may go:
// never back to the server itself, names looked up without the threads
// file access and password hashing need. Invented addresses only.

/** A public address this machine pretends to have (hairpin NAT). */
const OWN = "93.184.216.40"

vi.mock("node:os", async (load) => {
  const real = await load<typeof import("node:os")>()
  const networkInterfaces = () => ({
    ...real.networkInterfaces(),
    eth9: [
      {
        address: OWN,
        netmask: "255.255.255.0",
        family: "IPv4",
        mac: "00:00:00:00:00:00",
        internal: false,
        cidr: `${OWN}/24`,
      },
    ],
  })
  return { ...real, default: { ...real, networkInterfaces }, networkInterfaces }
})

const dns = vi.hoisted(() => ({
  answers: new Map<string, { v4?: string[]; v6?: string[] }>(),
  /** Names DNS fails for with this code instead of answering. */
  errors: new Map<string, string>(),
  /** Names DNS never answers for. */
  silent: new Set<string>(),
  options: [] as unknown[],
  asked: [] as string[],
  system: 0,
  systemNames: [] as string[],
  /** While set, system lookups wait for it. */
  hold: null as Promise<void> | null,
}))

vi.mock("node:dns/promises", async (load) => {
  const real = await load<typeof import("node:dns/promises")>()
  const none = () => Object.assign(new Error("ENODATA"), { code: "ENODATA" })
  class Resolver {
    constructor(options: unknown) {
      dns.options.push(options)
    }
    async answer(host: string, family: "v4" | "v6") {
      dns.asked.push(host)
      if (dns.silent.has(host)) return new Promise<never>(() => {})
      const code = dns.errors.get(host)
      if (code) throw Object.assign(new Error(code), { code })
      const list = dns.answers.get(host)?.[family]
      if (!list) throw none()
      return list
    }
    resolve4(host: string) {
      return this.answer(host, "v4")
    }
    resolve6(host: string) {
      return this.answer(host, "v6")
    }
  }
  return { ...real, default: { ...real, Resolver }, Resolver }
})

vi.mock("node:dns", async (load) => {
  const real = await load<typeof import("node:dns")>()
  const lookup = (
    host: string,
    _options: unknown,
    callback: (error: Error | null, list?: unknown) => void
  ) => {
    dns.system++
    dns.systemNames.push(host)
    const answer = () =>
      callback(null, [{ address: "192.168.1.20", family: 4 }])
    if (dns.hold) void dns.hold.then(answer)
    else answer()
  }
  return { ...real, default: { ...real, lookup }, lookup }
})

vi.mock("undici", async (load) => ({
  ...(await load<typeof import("undici")>()),
  fetch: vi.fn(),
}))

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(fetch).mockReset()
  dns.answers.clear()
  dns.errors.clear()
  dns.silent.clear()
  dns.asked.length = 0
  dns.system = 0
  dns.systemNames.length = 0
  dns.hold = null
})

describe("the server's own addresses", () => {
  it("are never public, whatever range they are in", async () => {
    const { isOwnAddress, isPrivateAddress, isPublicAddress } =
      await import("../server/outbound")
    expect(isPrivateAddress(OWN)).toBe(false)
    expect(isOwnAddress(OWN)).toBe(true)
    expect(isPublicAddress(OWN)).toBe(false)
    expect(isPublicAddress("93.184.216.41")).toBe(true)
  })

  it("are reached by a channel only through an entry naming them", async () => {
    const { outbound, parseNetworks } = await import("../server/outbound")
    expect(outbound(parseNetworks("")).check(OWN, 443, "https:")?.reason).toBe(
      "private"
    )
    // A network around the server does not open its ports.
    expect(
      outbound(parseNetworks("93.184.216.0/24")).check(OWN, 8080, "http:")
        ?.reason
    ).toBe("private")
    const exact = outbound(parseNetworks(`${OWN}:8080`))
    expect(exact.check(OWN, 8080, "http:")).toBeNull()
    expect(exact.check(OWN, 22, "http:")?.reason).toBe("private")
  })

  it("are never asked for an icon, by address or by name", async () => {
    const { fetchSiteIcon } = await import("../server/icons")
    dns.answers.set("hairpin.example", { v4: [OWN] })
    await expect(fetchSiteIcon(`https://${OWN}`)).rejects.toThrow(
      /private network/
    )
    await expect(fetchSiteIcon("https://hairpin.example")).rejects.toThrow(
      /private network/
    )
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe("name lookups", () => {
  it("ask DNS directly, with a deadline", async () => {
    const { resolveHost } = await import("../server/outbound")
    dns.answers.set("both.example", {
      v4: ["93.184.216.34"],
      v6: ["2606:2800:220:1::1"],
    })
    expect(await resolveHost("both.example")).toEqual([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1::1", family: 6 },
    ])
    // c-ares waits longer with each try and each server in resolv.conf, so
    // this is a start; resolveHost keeps its own deadline.
    expect(dns.options).toContainEqual({ timeout: 1_000, tries: 2 })
    expect(dns.system).toBe(0)
  })

  it("answer localhost themselves and refuse names nobody knows", async () => {
    const { resolveHost } = await import("../server/outbound")
    expect((await resolveHost("localhost")).map((a) => a.address)).toEqual([
      "127.0.0.1",
      "::1",
    ])
    await expect(resolveHost("nowhere.example")).rejects.toMatchObject({
      code: "ENOTFOUND",
    })
    expect(dns.system).toBe(0)
  })

  it("ask the system only for a home network the admin allowed", async () => {
    const { outbound, parseNetworks, resolveHost } =
      await import("../server/outbound")
    // `/etc/hosts` or mDNS names, for ntfy or Home Assistant at home.
    expect(
      (await resolveHost("nas.local", { system: true })).map((a) => a.address)
    ).toEqual(["192.168.1.20"])
    expect(dns.system).toBe(1)
    await expect(
      outbound(parseNetworks("")).resolve("nas.local")
    ).rejects.toThrow()
    expect(
      await outbound(parseNetworks("192.168.1.20:8123")).resolve("nas.local")
    ).toEqual(["192.168.1.20"])
  })
})

describe("system lookups", () => {
  it("are asked when DNS cannot answer, not only when it says no", async () => {
    const { resolveHost } = await import("../server/outbound")
    for (const code of [
      "ETIMEOUT",
      "ESERVFAIL",
      "ECONNREFUSED",
      "EREFUSED",
      "ENOTFOUND",
    ]) {
      const name = `nas-${code.toLowerCase()}.home.arpa`
      dns.errors.set(name, code)
      expect(
        (await resolveHost(name, { system: true })).map((a) => a.address)
      ).toEqual(["192.168.1.20"])
    }
    expect(dns.system).toBe(5)
    // Without the admin's networks, DNS's answer stands.
    dns.errors.set("down.example", "ESERVFAIL")
    await expect(resolveHost("down.example")).rejects.toMatchObject({
      code: "ESERVFAIL",
    })
    expect(dns.system).toBe(5)
  })

  it("go first for names only the local network knows", async () => {
    const { resolveHost } = await import("../server/outbound")
    await resolveHost("printer.local", { system: true })
    await resolveHost("homeassistant", { system: true })
    expect(dns.systemNames).toEqual(["printer.local", "homeassistant"])
    expect(dns.asked).toEqual([])
  })

  it("leave time for the system when DNS hangs", async () => {
    vi.useFakeTimers()
    const { resolveHost } = await import("../server/outbound")
    dns.silent.add("nas.home.arpa")
    const found = resolveHost("nas.home.arpa", { system: true })
    await vi.advanceTimersByTimeAsync(2_000)
    expect((await found).map((a) => a.address)).toEqual(["192.168.1.20"])
    // Public lookups give up within the same three seconds.
    dns.silent.add("slow.example")
    const slow = resolveHost("slow.example")
    const outcome = expect(slow).rejects.toMatchObject({ code: "ETIMEOUT" })
    await vi.advanceTimersByTimeAsync(3_000)
    await outcome
  })

  it("queue only a few and skip those nobody waits for", async () => {
    vi.useFakeTimers()
    const { resolveHost } = await import("../server/outbound")
    let release!: () => void
    dns.hold = new Promise((resolve) => (release = resolve))
    const lookups = Array.from({ length: 6 }, (_, i) =>
      resolveHost(`host${i}.local`, { system: true }).then(
        () => "found",
        (error: NodeJS.ErrnoException) => error.code
      )
    )
    // One runs, four wait, the sixth is refused at once.
    await vi.advanceTimersByTimeAsync(0)
    expect(await lookups[5]).toBe("EAI_AGAIN")
    expect(dns.systemNames).toEqual(["host0.local"])
    // Every caller gives up after three seconds; the stuck lookup ends later.
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await Promise.all(lookups.slice(0, 5))).toEqual(
      Array(5).fill("ETIMEOUT")
    )
    release()
    await vi.advanceTimersByTimeAsync(0)
    // The four that waited were never started.
    expect(dns.systemNames).toEqual(["host0.local"])
    // And the queue is free again.
    dns.hold = null
    expect(
      (await resolveHost("host6.local", { system: true }))[0].address
    ).toBe("192.168.1.20")
  })

  it("free the places of callers that stopped waiting before their turn", async () => {
    vi.useFakeTimers()
    const { resolveHost } = await import("../server/outbound")
    let release!: () => void
    dns.hold = new Promise((resolve) => (release = resolve))
    const outcome = (name: string) =>
      resolveHost(name, { system: true }).then(
        () => "found",
        (error: NodeJS.ErrnoException) => error.code
      )
    const first = Array.from({ length: 5 }, (_, i) => outcome(`a${i}.local`))
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await Promise.all(first)).toEqual(Array(5).fill("ETIMEOUT"))
    // a0 is still stuck in getaddrinfo and keeps its place; the four that
    // never started have given theirs back.
    const second = Array.from({ length: 5 }, (_, i) => outcome(`b${i}.local`))
    await vi.advanceTimersByTimeAsync(0)
    expect(await second[4]).toBe("EAI_AGAIN")
    dns.hold = null
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(await Promise.all(second.slice(0, 4))).toEqual(
      Array(4).fill("found")
    )
    expect(dns.systemNames).toEqual([
      "a0.local",
      "b0.local",
      "b1.local",
      "b2.local",
      "b3.local",
    ])
  })
})

describe("a request that ran out of time", () => {
  it("is told apart from a network failure, a slow lookup too", async () => {
    const { resolveHost, timedOut } = await import("../server/outbound")
    vi.useFakeTimers()
    dns.silent.add("slow.example")
    const slow = resolveHost("slow.example").catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(3_000)
    const lookup = await slow
    expect(timedOut(lookup)).toBe(true)
    // As fetch reports it: the lookup's error as the cause.
    expect(timedOut(new TypeError("fetch failed", { cause: lookup }))).toBe(
      true
    )
    expect(
      timedOut(
        new TypeError("fetch failed", {
          cause: Object.assign(new Error("refused"), { code: "ECONNREFUSED" }),
        })
      )
    ).toBe(false)
  })
})

describe("icon downloads", () => {
  it("release an answer that sends more than it declared", async () => {
    const { fetchSiteIcon } = await import("../server/icons")
    const cancels: ReturnType<typeof vi.fn>[] = []
    vi.mocked(fetch).mockImplementation(async () => {
      const cancel = vi.fn()
      cancels.push(cancel)
      // No Content-Length, and more than any icon may be.
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new Uint8Array(64 * 1024))
        },
        cancel,
      })
      return new Response(body as never, {
        status: 200,
        headers: { "content-type": "image/png" },
      })
    })
    await expect(fetchSiteIcon("https://93.184.216.34")).rejects.toThrow()
    expect(cancels.length).toBeGreaterThan(1)
    for (const cancel of cancels) expect(cancel).toHaveBeenCalled()
  })
})
