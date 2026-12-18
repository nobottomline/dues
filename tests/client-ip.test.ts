import { request } from "node:http"
import { type AddressInfo, connect } from "node:net"
import { serve } from "@hono/node-server"
import { Hono, type Context } from "hono"
import { describe, expect, it, vi } from "vitest"
import {
  canonicalIp,
  clientAddress,
  clientIp,
  type ClientIpPolicy,
  forAuth,
  fromThisMachine,
  localHost,
  parseProxies,
  rateKey,
  rateLimit,
} from "../server/http"
import { logger } from "../server/logger"

// Which client a request counts as, for rate limits: what a proxy in front
// says only when the connection comes from one the admin trusts, and never
// what the client says about itself. Invented addresses only.

const policy = (
  header: ClientIpPolicy["header"],
  proxies: string[] = []
): ClientIpPolicy => {
  const list = parseProxies(proxies)
  return {
    header,
    trusted: (a) => list.check(a, a.includes(":") ? "ipv6" : "ipv4"),
  }
}

const from =
  (headers: Record<string, string>) =>
  (name: string): string | undefined =>
    headers[name]

describe("the client behind a proxy", () => {
  const forwarded = policy("x-forwarded-for", ["10.0.0.0/8"])

  it("believes no header from a connection that is not a trusted proxy", () => {
    const spoofed = from({
      "x-forwarded-for": "198.51.100.1",
      "x-real-ip": "198.51.100.2",
    })
    expect(clientAddress("203.0.113.9", spoofed, forwarded)).toBe("203.0.113.9")
  })

  it("reads X-Forwarded-For from the right, past trusted proxies", () => {
    // The client wrote the first entry itself; the proxies appended theirs.
    expect(
      clientAddress(
        "127.0.0.1",
        from({ "x-forwarded-for": "198.51.100.66, 203.0.113.5" }),
        forwarded
      )
    ).toBe("203.0.113.5")
    expect(
      clientAddress(
        "10.0.0.3",
        from({ "x-forwarded-for": "198.51.100.66, 203.0.113.5, 10.0.0.2" }),
        forwarded
      )
    ).toBe("203.0.113.5")
    // Every hop trusted: the client is on the trusted network itself.
    expect(
      clientAddress(
        "10.0.0.3",
        from({ "x-forwarded-for": "10.0.0.5,10.0.0.2" }),
        forwarded
      )
    ).toBe("10.0.0.5")
  })

  it("stops at an entry no trusted proxy would write", () => {
    expect(
      clientAddress(
        "127.0.0.1",
        from({ "x-forwarded-for": "not-an-ip, 203.0.113.5" }),
        forwarded
      )
    ).toBe("203.0.113.5")
    expect(
      clientAddress(
        "127.0.0.1",
        from({ "x-forwarded-for": "203.0.113.5, unknown" }),
        forwarded
      )
    ).toBe("127.0.0.1")
  })

  it("reads the forms proxies write addresses in", () => {
    for (const [written, address] of [
      ["[2001:db8::7]:443", "2001:db8::7"],
      ["203.0.113.5:51234", "203.0.113.5"],
      ["::ffff:203.0.113.5", "203.0.113.5"],
      [" 2001:db8::8 ", "2001:db8::8"],
    ])
      expect(
        clientAddress("::1", from({ "x-forwarded-for": written }), forwarded)
      ).toBe(address)
  })

  it("ignores X-Real-IP unless the admin chose it", () => {
    // Caddy and cloudflared pass a client's own X-Real-IP through.
    const headers = from({
      "x-real-ip": "198.51.100.66",
      "x-forwarded-for": "203.0.113.5",
    })
    expect(clientAddress("127.0.0.1", headers, forwarded)).toBe("203.0.113.5")
    expect(clientAddress("127.0.0.1", headers, policy("x-real-ip"))).toBe(
      "198.51.100.66"
    )
    expect(
      clientAddress(
        "127.0.0.1",
        from({ "x-real-ip": "nonsense" }),
        policy("x-real-ip")
      )
    ).toBe("127.0.0.1")
  })

  it("reads CF-Connecting-IP when the admin chose it", () => {
    const headers = from({
      "cf-connecting-ip": "2001:db8::9",
      "x-forwarded-for": "198.51.100.66",
    })
    expect(
      clientAddress("127.0.0.1", headers, policy("cf-connecting-ip"))
    ).toBe("2001:db8::9")
    expect(
      clientAddress("192.0.2.4", headers, policy("cf-connecting-ip"))
    ).toBe("192.0.2.4")
  })

  it("spells every address one way, the connection's too", () => {
    const v4 = "203.0.113.5"
    for (const written of [
      "::ffff:203.0.113.5",
      "::FFFF:203.0.113.5",
      "0:0:0:0:0:ffff:203.0.113.5",
      "::ffff:cb00:7105",
      "::FFFF:CB00:7105",
    ]) {
      expect(canonicalIp(written)).toBe(v4)
      // A client straight from the internet, and one named by a proxy.
      expect(clientAddress(written, from({}), forwarded)).toBe(v4)
      expect(
        clientAddress("::1", from({ "x-forwarded-for": written }), forwarded)
      ).toBe(v4)
    }
    expect(canonicalIp("2001:DB8:0:0::0:1")).toBe("2001:db8::1")
    expect(clientAddress("2001:DB8::0:1", from({}), forwarded)).toBe(
      "2001:db8::1"
    )
    // A trusted proxy written in capitals is still that proxy.
    expect(
      clientAddress(
        "::FFFF:10.0.0.3",
        from({ "x-forwarded-for": "198.51.100.7" }),
        forwarded
      )
    ).toBe("198.51.100.7")
    expect(canonicalIp("198.51.100.7")).toBe("198.51.100.7")
    expect(canonicalIp("unknown")).toBe("unknown")
    // A zoned link-local address is compressed too; its zone stays.
    expect(canonicalIp("FE80:0:0:0::1%eth0")).toBe("fe80::1%eth0")
    expect(canonicalIp("fe80::0:1%en0")).toBe(canonicalIp("FE80::1%en0"))
  })

  it("counts IPv6 clients by their /64 network", () => {
    expect(rateKey("198.51.100.7")).toBe("198.51.100.7")
    expect(rateKey("::ffff:198.51.100.7")).toBe("198.51.100.7")
    expect(rateKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(
      "2001:db8:1:2::/64"
    )
    expect(rateKey("2001:DB8:1:2::9")).toBe("2001:db8:1:2::/64")
    expect(rateKey("2001:db8::1")).toBe("2001:db8::/64")
    expect(rateKey("::1")).toBe("::/64")
    expect(rateKey("2001:db8:1:3::9")).not.toBe(rateKey("2001:db8:1:2::9"))
  })

  // Vitest runs the server with DUES_CLIENT_IP_HEADER=x-real-ip
  // (vite.config.ts), and its requests come from no socket, as if relayed.
  it("limits one IPv6 network however many addresses it uses", async () => {
    const app = new Hono()
    app.onError((error, c) =>
      c.text("", (error as { status?: 429 }).status ?? 500)
    )
    app.get("/", rateLimit(2, 60_000), (c) => c.text("ok"))
    const statuses = []
    for (const suffix of ["1", "2", "3"])
      statuses.push(
        (
          await app.request("/", {
            headers: { "x-real-ip": `2001:db8:5:6::${suffix}` },
          })
        ).status
      )
    expect(statuses).toEqual([200, 200, 429])
    // Another network has its own count.
    expect(
      (
        await app.request("/", {
          headers: { "x-real-ip": "2001:db8:5:7::1" },
        })
      ).status
    ).toBe(200)
  })

  it("passes Better Auth only the address it worked out", async () => {
    const app = new Hono()
    let seen: Headers | null = null
    app.post("/", (c) => {
      seen = forAuth(c as Context).headers
      return c.text("ok")
    })
    await app.request("/", {
      method: "POST",
      body: "{}",
      headers: {
        "x-real-ip": "203.0.113.5",
        "x-forwarded-for": "198.51.100.1",
        "cf-connecting-ip": "198.51.100.2",
      },
    })
    expect(seen!.get("x-dues-client-ip")).toBe("203.0.113.5")
    expect(seen!.has("x-forwarded-for")).toBe(false)
    expect(seen!.has("x-real-ip")).toBe(false)
    expect(seen!.has("cf-connecting-ip")).toBe(false)
  })

  it("counts a proxy that names no client as the client", () => {
    expect(clientAddress("10.0.0.3", from({}), forwarded)).toBe("10.0.0.3")
  })

  it("refuses a trusted proxy list it cannot read", () => {
    for (const bad of ["localhost", "10.0.0.0/40", "10.0.0.0/8/1", "10.0.0"])
      expect(() => parseProxies([bad])).toThrow(/DUES_TRUSTED_PROXIES/)
    const list = parseProxies(["172.16.0.0/12", "fd00::/8", "192.0.2.10"])
    expect(list.check("172.18.0.1", "ipv4")).toBe(true)
    expect(list.check("fd00::1", "ipv6")).toBe(true)
    expect(list.check("192.0.2.10", "ipv4")).toBe(true)
    expect(list.check("192.0.2.11", "ipv4")).toBe(false)
    // Loopback always.
    expect(list.check("127.0.0.2", "ipv4")).toBe(true)
    expect(list.check("::1", "ipv6")).toBe(true)
  })
})

describe("requests from this machine", () => {
  /** Serves `handler` on loopback and sends `raw` HTTP to it. */
  async function serveOnce(
    handler: (c: Context) => string,
    send: (port: number) => Promise<string>
  ) {
    const app = new Hono()
    app.get("/", (c) => c.text(handler(c)))
    const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 })
    await new Promise((resolve) => server.once("listening", resolve))
    const { port } = server.address() as AddressInfo
    try {
      return await send(port)
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  }

  const get = (port: number, headers: Record<string, string>) =>
    new Promise<string>((resolve, reject) => {
      const req = request(
        { host: "127.0.0.1", port, path: "/", headers },
        (res) => {
          let body = ""
          res.on("data", (chunk) => (body += chunk))
          res.on("end", () => resolve(body))
        }
      )
      req.on("error", reject)
      req.end()
    })

  const ask = (headers: Record<string, string>) =>
    serveOnce(
      (c) => String(fromThisMachine(c)),
      (port) => get(port, headers)
    )

  it("are loopback connections to a loopback name, not relayed", async () => {
    expect(await ask({ host: "127.0.0.1:8790" })).toBe("true")
    expect(await ask({ host: "localhost:8790" })).toBe("true")
    expect(await ask({ host: "[::1]:8790" })).toBe("true")
    // A browser on this machine.
    expect(
      await ask({ host: "localhost:8790", origin: "http://localhost:8790" })
    ).toBe("true")
  })

  it("include the updater's health check, a plain fetch over loopback", async () => {
    // server/updater/docker.ts (HEALTH_SCRIPT) and systemd.ts ask
    // /api/health?detail=1 this way and need the version it then reports.
    expect(
      await serveOnce(
        (c) => String(fromThisMachine(c)),
        (port) =>
          fetch(`http://127.0.0.1:${port}/`, {
            signal: AbortSignal.timeout(4000),
            redirect: "error",
          }).then((res) => res.text())
      )
    ).toBe("true")
  })

  it("are not what a proxy on this machine relays", async () => {
    // A proxy names the public host, or says whom it relays for.
    expect(await ask({ host: "dues.example.com" })).toBe("false")
    // A host that only parses to loopback names something else. The HTTP
    // server refuses most of these before the app sees them; the check
    // does not rely on it.
    for (const host of [
      "x@127.0.0.1",
      "dues.example.com@localhost:8790",
      "127.0.0.1/x",
      "127.0.0.1?x",
      "127.0.0.1#x",
      "127.0.0.1\\x",
    ]) {
      expect(localHost(host), host).toBe(false)
      expect(await ask({ host }), host).not.toBe("true")
    }
    expect(localHost("127.0.0.1:8790")).toBe(true)
    expect(localHost("[::1]:8790")).toBe(true)
    for (const [name, value] of [
      ["x-forwarded-for", "203.0.113.5"],
      ["forwarded", "for=203.0.113.5"],
      ["cf-connecting-ip", "203.0.113.5"],
      ["x-forwarded-proto", "https"],
      ["x-forwarded-host", "dues.example.com"],
      ["via", "1.1 proxy"],
    ])
      expect(await ask({ host: "127.0.0.1:8790", [name]: value })).toBe("false")
    // nginx's bare proxy_pass keeps Host 127.0.0.1, but a browser page
    // behind it names its own address.
    expect(
      await ask({
        host: "127.0.0.1:8790",
        origin: "https://dues.example.com",
      })
    ).toBe("false")
    expect(
      await ask({
        host: "127.0.0.1:8790",
        referer: "https://dues.example.com/settings",
      })
    ).toBe("false")
  })

  it("are not HTTP/1.0, which nginx speaks to the app by default", async () => {
    const answer = await serveOnce(
      (c) => String(fromThisMachine(c)),
      (port) =>
        new Promise<string>((resolve, reject) => {
          const socket = connect(port, "127.0.0.1", () =>
            socket.write("GET / HTTP/1.0\r\nHost: 127.0.0.1:8790\r\n\r\n")
          )
          let data = ""
          socket.on("data", (chunk) => (data += chunk))
          socket.on("end", () => resolve(data.split("\r\n\r\n")[1] ?? ""))
          socket.on("error", reject)
        })
    )
    expect(answer).toBe("false")
  })

  it("warn once when a proxy on this machine names no client", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {})
    try {
      // This machine itself: no warning.
      await serveOnce(
        (c) => clientIp(c),
        (port) => get(port, { host: "127.0.0.1:8790" })
      )
      expect(warn).not.toHaveBeenCalled()
      // A local proxy that sends the public host but no X-Forwarded-For.
      for (let i = 0; i < 2; i++)
        expect(
          await serveOnce(
            (c) => clientIp(c),
            (port) => get(port, { host: "dues.example.com" })
          )
        ).toBe("127.0.0.1")
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0][1])).toMatch(/no client address header/)
    } finally {
      warn.mockRestore()
    }
  })
})
