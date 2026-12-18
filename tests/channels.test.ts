import { createHmac, generateKeyPairSync, randomBytes } from "node:crypto"
import { createServer, type IncomingMessage, type Server } from "node:http"
import { mkdtempSync, readdirSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inspect } from "node:util"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { addDays, today } from "../shared/dates"
import type { ChannelMessage } from "../server/channels/format"
import type { Outbound } from "../server/outbound"
import type { PeopleEnv } from "../server/people-api"
import type { PushMessage } from "../server/push"

// Deterministic barrier for `slow.dues.test` lookups so race tests never sleep.
const slowDns = vi.hoisted(() => ({
  gate: null as {
    arrived: PromiseWithResolvers<void>
    release: PromiseWithResolvers<void>
  } | null,
}))

function holdSlowDns() {
  const gate = {
    arrived: Promise.withResolvers<void>(),
    release: Promise.withResolvers<void>(),
  }
  slowDns.gate = gate
  return {
    arrived: gate.arrived.promise,
    release: () => {
      gate.release.resolve()
      if (slowDns.gate === gate) slowDns.gate = null
    },
  }
}

// Names the tests resolve: one with a public and a private address, one
// public when a channel is saved and private once the test says it moved
// (rebinding), and one whose answer waits for the test.
const dns = vi.hoisted(() => ({ rebound: false }))
vi.mock("node:dns/promises", async (original) => {
  const real = await original<typeof import("node:dns/promises")>()
  const none = (host: string) =>
    Object.assign(new Error(`queryAaaa ENODATA ${host}`), { code: "ENODATA" })
  class Resolver {
    private readonly real: InstanceType<typeof real.Resolver>
    constructor(options?: ConstructorParameters<typeof real.Resolver>[0]) {
      this.real = new real.Resolver(options)
    }
    async resolve4(host: string): Promise<string[]> {
      if (host === "mixed.dues.test") return ["127.0.0.1", "10.1.2.3"]
      if (host === "rebind.dues.test")
        return [dns.rebound ? "10.1.2.3" : "93.184.216.34"]
      // A resolver that takes its time: other requests happen meanwhile.
      if (host === "slow.dues.test") {
        if (slowDns.gate) {
          const gate = slowDns.gate
          gate.arrived.resolve()
          await gate.release.promise
        }
        return ["127.0.0.1"]
      }
      return this.real.resolve4(host)
    }
    async resolve6(host: string): Promise<string[]> {
      if (host.endsWith(".dues.test")) throw none(host)
      return this.real.resolve6(host)
    }
  }
  return { ...real, default: { ...real, Resolver }, Resolver }
})

// Reminder channels: the formats each one sends, the connector that keeps
// them off private networks, and the digest end to end against a local
// HTTP server standing in for ntfy, Telegram, Home Assistant and a webhook.
// Synthetic people and data only.

const ORIGIN = "http://localhost:5173"
const SECRET = "test-secret-test-secret-test-secret"
const BOT = "123456789:AAH-test_token_value_ABCDEFGHIJKLMNOPQ"

/* --------------------------------- Formats -------------------------------- */

function message(overrides: Partial<ChannelMessage> = {}): ChannelMessage {
  return {
    type: "reminders.digest",
    id: "content-1",
    createdAt: "2026-11-28T09:00:00.000Z",
    day: "2026-11-28",
    locale: "en",
    details: true,
    title: "2 subscriptions need attention",
    body: "Cursor overdue, Claude in 2 days",
    lines: [
      "Cursor — overdue, $20, renewal not recorded",
      "Claude <Team> & Co — in 2 days, $20, renews automatically",
    ],
    moreCount: 0,
    moreText: (n) => `and ${n} more`,
    open: "Open Dues",
    url: "https://dues.example.com/?w=ws",
    urgent: true,
    counts: { total: 2, overdue: 1, today: 0, upcoming: 1 },
    reminders: [],
    ...overrides,
  }
}

describe("channel formats", () => {
  it("signs as the Standard Webhooks reference does", async () => {
    const { sign } = await import("../server/channels/format")
    // The specification's own example (standard-webhooks/libraries tests).
    expect(
      sign(
        "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
        "msg_p5jXN8AQM9LWM0D4loKWxJek",
        1614265330,
        '{"test": 2432232314}'
      )
    ).toBe("v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=")
  })

  it("keeps a webhook's id for the same content, and its details private", async () => {
    const { webhookCall, webhookBody } =
      await import("../server/channels/format")
    const now = new Date("2026-11-28T09:00:00Z")
    const a = webhookCall(
      "https://h.example/x",
      "whsec_AAAA",
      "ch1",
      message(),
      now
    )
    const b = webhookCall(
      "https://h.example/x",
      "whsec_AAAA",
      "ch1",
      message(),
      new Date(now.getTime() + 60_000)
    )
    expect(a.headers["webhook-id"]).toBe(b.headers["webhook-id"])
    expect(a.headers["webhook-timestamp"]).toBe(
      String(Math.floor(now.getTime() / 1000))
    )
    expect(
      webhookCall("https://h.example/x", null, "ch2", message(), now).headers[
        "webhook-id"
      ]
    ).not.toBe(a.headers["webhook-id"])
    const quiet = JSON.parse(
      webhookBody(message({ details: false, lines: [], reminders: undefined }))
    )
    expect(quiet).toMatchObject({ type: "reminders.digest", version: 1 })
    expect(quiet.data).not.toHaveProperty("reminders")
    expect(quiet.data.details).toBe(false)
  })

  it("escapes Telegram HTML and stays inside its limit", async () => {
    const { telegramText } = await import("../server/channels/format")
    const text = telegramText(message())
    expect(text).toContain("<b>2 subscriptions need attention</b>")
    expect(text).toContain("Claude &lt;Team&gt; &amp; Co")
    expect(text).toContain(
      '<a href="https://dues.example.com/?w=ws">Open Dues</a>'
    )
    const long = telegramText(
      message({
        lines: Array.from(
          { length: 50 },
          (_, i) => `Service ${i} ${"x".repeat(120)}`
        ),
        moreCount: 30,
      })
    )
    expect(long.length).toBeLessThanOrEqual(4096)
    expect(long).toMatch(/and \d+ more/)
    expect(long).toContain("Open Dues</a>")
  })

  it("publishes ntfy as JSON with a title, link, tags and priority", async () => {
    const { ntfyCall } = await import("../server/channels/format")
    const call = ntfyCall(
      { server: "https://ntfy.example.com/sub", topic: "dues-x", priority: 2 },
      "tk_secret",
      message({ title: "Продления скоро" })
    )
    expect(call.url.href).toBe("https://ntfy.example.com/sub/")
    expect(call.headers.authorization).toBe("Bearer tk_secret")
    const body = JSON.parse(call.body)
    expect(body).toMatchObject({
      topic: "dues-x",
      title: "Продления скоро",
      click: "https://dues.example.com/?w=ws",
      tags: ["warning"],
      // Overdue is louder than the person's usual priority.
      priority: 4,
    })
    expect(body.message).toContain("• Cursor")
    expect(body).not.toHaveProperty("markdown")
    const basic = ntfyCall(
      { topic: "t", markdown: true },
      "anna:pass",
      message({ urgent: false })
    )
    expect(basic.headers.authorization).toBe(
      `Basic ${Buffer.from("anna:pass").toString("base64")}`
    )
    const md = JSON.parse(basic.body)
    expect(md).toMatchObject({ markdown: true, priority: 3, tags: ["date"] })
    expect(md.message).toContain("- Claude \\<Team\\> & Co")
    const huge = JSON.parse(
      ntfyCall(
        { topic: "t" },
        null,
        message({ lines: Array.from({ length: 50 }, () => "Ж".repeat(200)) })
      ).body
    )
    expect(Buffer.byteLength(huge.message)).toBeLessThanOrEqual(4096)
  })

  it("never prints a credential", async () => {
    const { Secret, redact } = await import("../server/channels/secret")
    expect(
      redact(
        `echo: Basic ${Buffer.from("anna:pass word").toString("base64")}`,
        ["anna:pass word"]
      )
    ).toBe("echo: Basic [secret]")
    const token = new Secret(BOT)
    expect(JSON.stringify({ token })).toBe('{"token":"[secret]"}')
    expect(inspect({ token })).not.toContain("AAH")
    expect(`${token}`).toBe("[secret]")
    expect(
      redact(`https://api.telegram.org/bot${BOT}/sendMessage failed`, [])
    ).not.toContain("AAH")
    const url = "https://hooks.example.com/a b?token=xyz123"
    expect(redact(`posting to ${encodeURIComponent(url)}`, [url])).toBe(
      "posting to [secret]"
    )
    // Cut after redacting, so no part of a secret is left behind.
    expect(
      redact(`${"x".repeat(190)} tk_abcdefghijkl`, ["tk_abcdefghijkl"], 200)
    ).not.toContain("tk_")
  })

  it("seals credentials to their row", async () => {
    const { SecretBox } = await import("../server/sealed")
    const box = new SecretBox(Buffer.alloc(32, 7))
    const sealed = box.seal("tk_value", "channel:a:u")
    expect(sealed).not.toContain("tk_value")
    expect(box.open(sealed, "channel:a:u")).toBe("tk_value")
    expect(box.open(sealed, "channel:b:u")).toBeNull()
    expect(
      new SecretBox(Buffer.alloc(32, 8)).open(sealed, "channel:a:u")
    ).toBeNull()
  })
})

/* ---------------------------- Private networks ---------------------------- */

describe("the outbound connector", () => {
  it("reads an admin's list strictly", async () => {
    const { parseNetworks } = await import("../server/outbound")
    const nets = parseNetworks(
      "192.168.1.10:8123, 10.0.0.0/24, [fd00::5]:80, 127.0.0.1:8080"
    )
    expect(nets.has("192.168.1.10", 8123)).toBe(true)
    expect(nets.has("192.168.1.10", 22)).toBe(false)
    expect(nets.has("10.0.0.77", 22)).toBe(true)
    expect(nets.has("fd00::5", 80)).toBe(true)
    expect(nets.has("127.0.0.1", 8080)).toBe(true)
    expect(nets.has("127.0.0.1", 8790)).toBe(false)
    for (const bad of [
      "nas.local",
      "169.254.169.254",
      "10.0.0.0/40",
      "1.2.3.4:99999",
    ])
      expect(() => parseNetworks(bad)).toThrow(/DUES_CHANNEL_PRIVATE_NETWORKS/)
    // Cloud metadata stays out even inside an allowed network.
    const wide = parseNetworks("100.64.0.0/10, fc00::/7")
    const { outbound } = await import("../server/outbound")
    const out = outbound(wide)
    expect(out.check("100.100.100.200", 80, "http:")?.reason).toBe("private")
    expect(out.check("fd00:ec2::254", 80, "http:")?.reason).toBe("private")
    expect(out.check("100.64.1.1", 80, "http:")).toBeNull()
    // A broad entry never opens the server's own loopback.
    expect(parseNetworks("64.0.0.0/2").has("127.0.0.1", 80)).toBe(false)
  })

  it("refuses what is not allowed, before and while connecting", async () => {
    const { outbound, parseNetworks } = await import("../server/outbound")
    const out = outbound(parseNetworks("127.0.0.1:9"))
    expect(out.check("8.8.8.8", 443, "https:")).toBeNull()
    expect(out.check("8.8.8.8", 80, "http:")?.reason).toBe("insecure")
    expect(out.check("192.168.1.1", 80, "http:")?.reason).toBe("private")
    expect(out.check("127.0.0.1", 10, "http:")?.reason).toBe("private")
    expect(out.check("::ffff:127.0.0.1", 9, "http:")?.reason).toBe("private")
    expect(out.check("169.254.169.254", 80, "http:")?.reason).toBe("private")
    expect(out.check("127.0.0.1", 9, "http:")).toBeNull()
    for (const url of [
      "http://2130706433:10/",
      "http://0x7f.1:10/",
      "http://[::1]:9/",
      "http://169.254.169.254/latest/meta-data",
    ])
      await expect(out.send(new URL(url), { body: "{}" })).rejects.toThrow(
        /private network/
      )
    // A name is checked on every address it resolves to.
    await expect(
      out.send(new URL("http://localhost:9/"), { body: "{}" })
    ).rejects.toThrow()
    await expect(
      out.send(new URL("http://user:pw@example.com/"), { body: "{}" })
    ).rejects.toThrow(/Credentials/)
  })
})

/* -------------------------------- End to end ------------------------------- */

/** A subscription as a browser would make it (a real P-256 key). */
function browserSubscription() {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  const jwk = publicKey.export({ format: "jwk" })
  return {
    endpoint: `https://push.example.com/send/${randomBytes(8).toString("hex")}`,
    keys: {
      p256dh: Buffer.concat([
        Buffer.from([4]),
        Buffer.from(jwk.x!, "base64url"),
        Buffer.from(jwk.y!, "base64url"),
      ]).toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  }
}

type Hit = {
  path: string
  headers: IncomingMessage["headers"]
  body: string
}

/** A stand-in for every service, answering as told. */
function fakeServices() {
  const hits: Hit[] = []
  const answers = new Map<
    string,
    {
      status: number
      headers?: Record<string, string>
      body?: string
      delay?: number
      onHit?: () => void
      hold?: Promise<void>
    }[]
  >()
  const server: Server = createServer((req, res) => {
    let body = ""
    req.on("data", (chunk) => (body += chunk))
    req.on("end", () => {
      const path = req.url ?? "/"
      hits.push({ path, headers: req.headers, body })
      const key = path.replace(/^\/tg\/bot[^/]+/, "/tg")
      const queued = answers.get(key)?.shift()
      if (queued) {
        const send = () => {
          res.writeHead(queued.status, queued.headers)
          res.end(queued.body ?? "")
        }
        queued.onHit?.()
        if (queued.hold) void queued.hold.then(send)
        else if (queued.delay) setTimeout(send, queued.delay)
        else send()
        return
      }
      if (key === "/hang") {
        // The status, then a body that never ends.
        res.writeHead(200)
        res.write("partial")
        return
      }
      if (key === "/redirect") {
        res.writeHead(302, { location: "/followed" })
        res.end()
        return
      }
      if (key === "/tg/getMe") {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(
          JSON.stringify({
            ok: true,
            result: { username: "dues_test_bot", first_name: "Dues" },
          })
        )
        return
      }
      if (key.startsWith("/tg/getUpdates")) {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(
          JSON.stringify({
            ok: true,
            result: [
              {
                update_id: 1,
                message: {
                  text: "private words",
                  chat: { id: 555, type: "private", first_name: "Anna" },
                },
              },
              {
                update_id: 2,
                my_chat_member: {
                  chat: { id: -100777, type: "supergroup", title: "Family" },
                },
              },
            ],
          })
        )
        return
      }
      if (key.startsWith("/tg/")) {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify({ ok: true, result: { message_id: 1 } }))
        return
      }
      res.writeHead(200)
      res.end("ok")
    })
  })
  return {
    hits,
    answer(
      path: string,
      ...list: {
        status: number
        headers?: Record<string, string>
        body?: string
        delay?: number
        onHit?: () => void
        hold?: Promise<void>
      }[]
    ) {
      answers.set(path, [...(answers.get(path) ?? []), ...list])
    },
    async listen() {
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve)
      )
      return (server.address() as { port: number }).port
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

const parse = (text: string) => {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}

function client(app: App) {
  let ip = 0
  return async (
    path: string,
    init: { method?: string; body?: unknown; cookie?: string } = {}
  ) => {
    const headers: Record<string, string> = {
      origin: ORIGIN,
      "x-real-ip": `10.8.0.${++ip % 250}`,
    }
    if (init.body !== undefined) headers["content-type"] = "application/json"
    if (init.cookie) headers.cookie = init.cookie
    const res = await app.request(path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    })
    const text = await res.text()
    return {
      status: res.status,
      headers: res.headers,
      json: text ? parse(text) : null,
      text,
    }
  }
}

const cookieOf = (headers: Headers) =>
  headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")

async function start(
  dir: string,
  options: { demo?: boolean; push?: boolean; port: number }
) {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { Notifier } = await import("../server/notifications")
  const { loadVapid } = await import("../server/push")
  const { outbound, parseNetworks } = await import("../server/outbound")
  const { TELEGRAM_API } = await import("../server/channels/format")
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: SECRET,
  })
  const vapid =
    options.push === false
      ? null
      : loadVapid({ dataDir: dir, baseUrl: "https://dues.example.com" })
  const real = outbound(parseNetworks(`127.0.0.1:${options.port}`))
  // Telegram's API is the local stand-in, through the same checks.
  const out: Outbound = {
    check: real.check,
    resolve: real.resolve,
    send: (url, init) =>
      real.send(
        url.origin === TELEGRAM_API
          ? new URL(
              `http://127.0.0.1:${options.port}/tg${url.pathname}${url.search}`
            )
          : url,
        init
      ),
  }
  const pushes: PushMessage[] = []
  let clock = new Date()
  const channels = { store: server.channels, outbound: out }
  const notifier = new Notifier({
    notifications: server.notifications,
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    vapid,
    channels,
    origin: "https://dues.example.com",
    now: () => clock,
    send: async (_vapid, _to, message) => {
      pushes.push(message)
      return { ok: true }
    },
  })
  const app: App = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => "setup-token",
    demo: options.demo
      ? { username: "demo", password: "demo pass 1234" }
      : undefined,
    notify: {
      notifications: server.notifications,
      notifier,
      publicKey: vapid?.publicKey ?? null,
      channels,
    },
  })
  return {
    server,
    app,
    notifier,
    channels,
    pushes,
    at: (iso: string) => (clock = new Date(iso)),
    now: () => clock,
  }
}

describe("reminder channels", () => {
  const fake = fakeServices()
  let port = 0
  let dir = ""
  let ctx: Awaited<ReturnType<typeof start>>
  let call: ReturnType<typeof client>
  let admin = ""
  const day = today("UTC")
  const at = (offset: number, time = "12:00") =>
    `${addDays(day, offset)}T${time}:00.000Z`
  const ids: Record<string, string> = {}
  let signingSecret = ""
  const hitsOf = (prefix: string) =>
    fake.hits.filter((h) => h.path.startsWith(prefix))

  /** The scenario's day (from today): renewals are due relative to it. */
  let base = 0
  async function subscription(name: string, inDays: number, cookie = admin) {
    const service = (await call("/api/v1/services", { cookie, body: { name } }))
      .json
    const account = (
      await call("/api/v1/accounts", {
        cookie,
        body: { serviceId: service.id, label: "Main", renewal: "auto" },
      })
    ).json
    const end = addDays(day, base + inDays)
    const paid = await call("/api/v1/payments", {
      cookie,
      body: {
        accountId: account.id,
        paidOn: addDays(end, -30),
        periodStart: addDays(end, -30),
        periodEnd: end,
        amountMinor: 2000,
        currency: "USD",
      },
    })
    expect(paid.status).toBe(201)
  }
  const login = async (username: string, password: string) =>
    cookieOf(
      (
        await call("/api/session/password", {
          body: { login: username, password },
        })
      ).headers
    )
  const channel = async (id: string) =>
    (
      await call("/api/v1/me/notifications", { cookie: admin })
    ).json.channels.find((c: { id: string }) => c.id === id)

  beforeAll(async () => {
    port = await fake.listen()
    dir = mkdtempSync(join(tmpdir(), "dues-channels-"))
    ctx = await start(dir, { port })
    call = client(ctx.app)
    await call("/api/setup", {
      body: {
        token: "setup-token",
        name: "Admin",
        username: "admin",
        password: "admin password 123",
        reportingCurrency: "USD",
        timeZone: "UTC",
      },
    })
    admin = await login("admin", "admin password 123")
    // The digest window is three hours from the hour: 11:00 to 14:00 UTC,
    // which every scenario below sends in.
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie: admin,
      body: { hour: 11, timeZone: "UTC" },
    })
    await subscription("Claude", 2)
  })
  afterAll(() => fake.close())

  it("adds a webhook and shows its signing secret once", async () => {
    const res = await call("/api/v1/me/notifications/channels", {
      cookie: admin,
      body: {
        kind: "webhook",
        name: "n8n",
        secrets: { url: `http://127.0.0.1:${port}/hook?token=hook-token-123` },
        timeZone: "UTC",
        locale: "en",
      },
    })
    expect(res.status).toBe(201)
    expect(res.headers.get("cache-control")).toBe("no-store")
    signingSecret = res.json.signingSecret
    expect(signingSecret).toMatch(/^whsec_[A-Za-z0-9+/]{32}$/)
    ids.webhook = res.json.channel.id
    expect(res.json.channel).toMatchObject({
      kind: "webhook",
      enabled: true,
      target: `127.0.0.1:${port}/…`,
      secrets: { url: true, signingSecret: true },
    })
    const listed = await call("/api/v1/me/notifications", { cookie: admin })
    expect(listed.text).not.toContain("hook-token-123")
    expect(listed.text).not.toContain(signingSecret)
    expect(listed.text).not.toContain("/hook")
  })

  it("refuses addresses it may not reach, and malformed settings", async () => {
    const bad = [
      { kind: "webhook", name: "x", secrets: { url: "http://10.0.0.1/hook" } },
      {
        kind: "webhook",
        name: "x",
        secrets: { url: "http://169.254.169.254/" },
      },
      { kind: "webhook", name: "x", secrets: { url: "http://8.8.8.8/hook" } },
      { kind: "webhook", name: "x", secrets: { url: "ftp://example.com/" } },
      {
        kind: "webhook",
        name: "x",
        secrets: { url: "https://a:b@example.com/" },
      },
      {
        kind: "webhook",
        name: "x",
        secrets: {
          url: "https://example.com/",
          signingSecret: "whsec_c2hvcnQ=",
        },
      },
      {
        kind: "homeassistant",
        name: "x",
        secrets: { url: `http://127.0.0.1:${port}/` },
      },
      {
        kind: "telegram",
        name: "x",
        config: { chatId: "1" },
        secrets: { botToken: "123/../getMe" },
      },
      {
        kind: "telegram",
        name: "x",
        config: { chatId: "x y" },
        secrets: { botToken: BOT },
      },
      { kind: "ntfy", name: "x", config: { topic: "no spaces" }, secrets: {} },
      {
        kind: "ntfy",
        name: "x",
        config: { topic: "t" },
        secrets: { token: "a\r\nX-Evil: 1" },
      },
      { kind: "email", name: "x", secrets: {} },
    ]
    for (const body of bad) {
      const res = await call("/api/v1/me/notifications/channels", {
        cookie: admin,
        body,
      })
      expect(res.status, JSON.stringify(body)).toBe(400)
    }
    const lan = await call("/api/v1/me/notifications/channels", {
      cookie: admin,
      body: bad[0],
    })
    expect(lan.json.error).toMatch(/DUES_CHANNEL_PRIVATE_NETWORKS/)
  })

  it("tests a webhook with a signed message that names nothing", async () => {
    const res = await call(
      `/api/v1/me/notifications/channels/${ids.webhook}/test`,
      {
        cookie: admin,
        body: {},
      }
    )
    expect(res.json).toEqual({ ok: true })
    const hit = hitsOf("/hook").at(-1)!
    const id = hit.headers["webhook-id"] as string
    const timestamp = hit.headers["webhook-timestamp"] as string
    const expected = createHmac(
      "sha256",
      Buffer.from(signingSecret.slice(6), "base64")
    )
      .update(`${id}.${timestamp}.${hit.body}`)
      .digest("base64")
    expect(hit.headers["webhook-signature"]).toBe(`v1,${expected}`)
    expect(JSON.parse(hit.body)).toMatchObject({
      type: "channel.test",
      version: 1,
      data: { title: "Dues is connected", details: false },
    })
    // A test leaves the record alone.
    expect((await channel(ids.webhook)).lastSuccessAt).toBeNull()
  })

  it("adds ntfy, Telegram and Home Assistant", async () => {
    const made = async (body: unknown) => {
      const res = await call("/api/v1/me/notifications/channels", {
        cookie: admin,
        body,
      })
      expect(res.status, res.text).toBe(201)
      return res.json.channel
    }
    const ntfy = await made({
      kind: "ntfy",
      name: "Phone",
      config: {
        server: `http://127.0.0.1:${port}/ntfy`,
        topic: "dues-test",
        priority: 3,
      },
      secrets: { token: "tk_ntfytoken123" },
    })
    ids.ntfy = ntfy.id
    expect(ntfy).toMatchObject({
      target: `127.0.0.1:${port}/ntfy/dues-test`,
      secrets: { token: true },
    })
    const tg = await made({
      kind: "telegram",
      name: "Me",
      config: { chatId: "555" },
      secrets: { botToken: BOT },
    })
    ids.telegram = tg.id
    expect(tg).toMatchObject({ target: "555", secrets: { botToken: true } })
    ids.ha = (
      await made({
        kind: "homeassistant",
        name: "Home",
        secrets: { url: `http://127.0.0.1:${port}/api/webhook/dues-1` },
      })
    ).id
    const raw = readFileSync(join(dir, "dues.db"))
    for (const secret of [
      BOT,
      "tk_ntfytoken123",
      "hook-token-123",
      "dues-1",
      signingSecret,
    ])
      expect(raw.includes(Buffer.from(secret))).toBe(false)
  })

  it("finds the Telegram chat without showing what was written", async () => {
    const res = await call("/api/v1/me/notifications/telegram/lookup", {
      cookie: admin,
      body: { channelId: ids.telegram },
    })
    expect(res.json).toEqual({
      ok: true,
      bot: { username: "dues_test_bot", name: "Dues" },
      chats: [
        { id: "-100777", type: "supergroup", title: "Family", username: null },
        { id: "555", type: "private", title: "Anna", username: null },
      ],
    })
    expect(res.text).not.toContain("private words")
    fake.answer("/tg/getMe", {
      status: 401,
      body: JSON.stringify({
        ok: false,
        error_code: 401,
        description: "Unauthorized",
      }),
    })
    expect(
      (
        await call("/api/v1/me/notifications/telegram/lookup", {
          cookie: admin,
          body: { token: BOT },
        })
      ).json
    ).toMatchObject({ ok: false, error: { code: "unauthorized", status: 401 } })
  })

  it("sends one digest to the devices and every channel, once", async () => {
    base = 0
    const device = await call("/api/v1/me/notifications/devices", {
      cookie: admin,
      body: browserSubscription(),
    })
    expect(device.status).toBe(200)
    const before = fake.hits.length
    ctx.at(at(0))
    await ctx.notifier.tick()
    expect(ctx.pushes).toEqual([
      expect.objectContaining({ title: "Claude · in 2 days" }),
    ])
    const hits = fake.hits.slice(before)
    const hook = hits.find((h) => h.path.startsWith("/hook"))!
    const body = JSON.parse(hook.body)
    expect(body).toMatchObject({
      type: "reminders.digest",
      version: 1,
      data: {
        title: "Claude · in 2 days",
        details: true,
        counts: { total: 1, upcoming: 1 },
        reminders: [
          {
            kind: "upcoming",
            service: "Claude",
            account: "Main",
            dueOn: addDays(day, 2),
            daysLeft: 2,
            amount: "20.00",
            amountMinor: 2000,
            currency: "USD",
            renewal: "auto",
          },
        ],
      },
    })
    const ntfy = hits.find((h) => h.path === "/ntfy/")!
    expect(ntfy.headers.authorization).toBe("Bearer tk_ntfytoken123")
    expect(JSON.parse(ntfy.body)).toMatchObject({
      topic: "dues-test",
      title: "Claude · in 2 days",
      tags: ["date"],
    })
    const tg = hits.find((h) => h.path.endsWith("/sendMessage"))!
    expect(tg.path).toBe(`/tg/bot${BOT}/sendMessage`)
    expect(JSON.parse(tg.body)).toMatchObject({
      chat_id: "555",
      parse_mode: "HTML",
    })
    expect(JSON.parse(tg.body).text).toContain("<b>Claude · in 2 days</b>")
    expect(hits.find((h) => h.path === "/api/webhook/dues-1")).toBeTruthy()
    expect(hits).toHaveLength(4)
    expect((await channel(ids.webhook)).lastSuccessAt).toBeTruthy()

    await ctx.notifier.tick()
    ctx.at(at(1))
    await ctx.notifier.tick()
    expect(fake.hits.length).toBe(before + 4)
    expect(ctx.pushes).toHaveLength(1)
  })

  it("retries a channel that missed a digest others took, with the same id", async () => {
    base = 2
    await subscription("Cursor", 3)
    fake.answer("/hook?token=hook-token-123", { status: 503 })
    const before = hitsOf("/hook").length
    ctx.at(at(2))
    await ctx.notifier.tick()
    const missed = hitsOf("/hook").slice(before)
    expect(missed).toHaveLength(1)
    expect((await channel(ids.webhook)).lastError).toEqual({
      code: "server_error",
      status: 503,
    })
    const ntfyCount = hitsOf("/ntfy").length

    ctx.at(at(2, "12:05"))
    await ctx.notifier.tick()
    expect(hitsOf("/hook").length).toBe(before + 1)
    ctx.at(at(2, "12:11"))
    await ctx.notifier.tick()
    const retried = hitsOf("/hook").slice(before)
    expect(retried).toHaveLength(2)
    expect(retried[1].headers["webhook-id"]).toBe(
      retried[0].headers["webhook-id"]
    )
    expect(
      JSON.parse(retried[1].body).data.reminders.map(
        (r: { service: string }) => r.service
      )
    ).toContain("Cursor")
    // The others are not sent it again.
    expect(hitsOf("/ntfy").length).toBe(ntfyCount)
    expect((await channel(ids.webhook)).lastError).toBeNull()
  })

  it("waits as long as a 429 asks", async () => {
    base = 3
    await subscription("Figma", 3)
    fake.answer("/hook?token=hook-token-123", {
      status: 429,
      headers: { "retry-after": "3600" },
    })
    const before = hitsOf("/hook").length
    ctx.at(at(3))
    await ctx.notifier.tick()
    ctx.at(at(3, "12:30"))
    await ctx.notifier.tick()
    expect(hitsOf("/hook").length).toBe(before + 1)
    expect((await channel(ids.webhook)).lastError).toMatchObject({
      code: "rate_limited",
    })
    ctx.at(at(3, "13:01"))
    await ctx.notifier.tick()
    expect(hitsOf("/hook").length).toBe(before + 2)
  })

  it("re-reads settings before a retry: no names once they are off", async () => {
    base = 4
    await subscription("Notion", 3)
    fake.answer("/hook?token=hook-token-123", { status: 500 })
    ctx.at(at(4))
    await ctx.notifier.tick()
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie: admin,
      body: { details: false },
    })
    ctx.at(at(4, "12:11"))
    await ctx.notifier.tick()
    const retried = hitsOf("/hook").at(-1)!
    const body = JSON.parse(retried.body)
    expect(body.data.details).toBe(false)
    expect(body.data).not.toHaveProperty("reminders")
    expect(retried.body).not.toContain("Notion")
    expect(body.data.url).toBe("https://dues.example.com/")
  })

  it("keeps names out of every channel without details", async () => {
    base = 5
    await subscription("Linear", 3)
    const before = fake.hits.length
    ctx.at(at(5))
    await ctx.notifier.tick()
    const hits = fake.hits.slice(before)
    expect(hits.length).toBe(4)
    for (const hit of hits) expect(hit.body).not.toContain("Linear")
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie: admin,
      body: { details: true },
    })
  })

  it("pauses a channel refused for good, and resumes when turned on", async () => {
    base = 6
    await subscription("Raycast", 3)
    fake.answer(`/tg/sendMessage`, {
      status: 401,
      body: JSON.stringify({
        ok: false,
        error_code: 401,
        description: `Unauthorized for bot${BOT}`,
      }),
    })
    const output: string[] = []
    const out = vi
      .spyOn(process.stdout, "write")
      .mockImplementation((chunk) => {
        output.push(String(chunk))
        return true
      })
    const err = vi
      .spyOn(process.stderr, "write")
      .mockImplementation((chunk) => {
        output.push(String(chunk))
        return true
      })
    try {
      ctx.at(at(6))
      await ctx.notifier.tick()
    } finally {
      out.mockRestore()
      err.mockRestore()
    }
    const tg = await channel(ids.telegram)
    expect(tg).toMatchObject({
      pauseReason: "failing",
      lastError: { code: "unauthorized", status: 401 },
    })
    expect(tg.pausedAt).toBeTruthy()
    expect(JSON.stringify(tg)).not.toContain("AAH")
    expect(output.join("")).toContain("channel did not take the digest")
    expect(output.join("")).not.toContain("AAH")

    // Paused: the next digest skips it.
    base = 7
    await subscription("Warp", 3)
    const sends = hitsOf("/tg/").length
    ctx.at(at(7))
    await ctx.notifier.tick()
    expect(hitsOf("/tg/").length).toBe(sends)

    const resumed = await call(
      `/api/v1/me/notifications/channels/${ids.telegram}`,
      {
        method: "PATCH",
        cookie: admin,
        body: { enabled: true },
      }
    )
    // Only turning it on lifts the pause; what went wrong stays visible.
    expect(resumed.json).toMatchObject({
      pausedAt: null,
      pauseReason: null,
      enabled: true,
      lastError: { code: "unauthorized" },
    })
  })

  it("pauses after three refusals in a row that may be a mistake", async () => {
    for (const offset of [8, 9, 10]) {
      base = offset
      await subscription(`Tool ${offset}`, 3)
      fake.answer("/api/webhook/dues-1", { status: 404 })
      ctx.at(at(offset))
      await ctx.notifier.tick()
    }
    expect(await channel(ids.ha)).toMatchObject({
      pauseReason: "failing",
      lastError: { code: "not_found", status: 404 },
      failures: 3,
    })
  })

  it("starts a channel over when it is pointed elsewhere, but keeps it paused", async () => {
    // Renaming, or saving the same settings, changes nothing else.
    const renamed = await call(`/api/v1/me/notifications/channels/${ids.ha}`, {
      method: "PATCH",
      cookie: admin,
      body: { name: "Home (old)", config: {} },
    })
    expect(renamed.json).toMatchObject({
      name: "Home (old)",
      pauseReason: "failing",
      failures: 3,
    })
    const res = await call(`/api/v1/me/notifications/channels/${ids.ha}`, {
      method: "PATCH",
      cookie: admin,
      body: { secrets: { url: `http://127.0.0.1:${port}/api/webhook/dues-2` } },
    })
    expect(res.json).toMatchObject({
      pauseReason: "failing",
      failures: 0,
      lastError: null,
    })
    const on = await call(`/api/v1/me/notifications/channels/${ids.ha}`, {
      method: "PATCH",
      cookie: admin,
      body: { enabled: true },
    })
    expect(on.json).toMatchObject({ pausedAt: null, enabled: true })
    // The signing secret survives a new address, and can be rotated.
    await call(`/api/v1/me/notifications/channels/${ids.webhook}`, {
      method: "PATCH",
      cookie: admin,
      body: {
        secrets: { url: `http://127.0.0.1:${port}/hook?token=hook-token-123` },
      },
    })
    await call(`/api/v1/me/notifications/channels/${ids.webhook}/test`, {
      cookie: admin,
      body: {},
    })
    const hit = hitsOf("/hook").at(-1)!
    const sig = createHmac(
      "sha256",
      Buffer.from(signingSecret.slice(6), "base64")
    )
      .update(
        `${hit.headers["webhook-id"]}.${hit.headers["webhook-timestamp"]}.${hit.body}`
      )
      .digest("base64")
    expect(hit.headers["webhook-signature"]).toBe(`v1,${sig}`)
    const rotated = await call(
      `/api/v1/me/notifications/channels/${ids.webhook}/rotate`,
      {
        cookie: admin,
        body: {},
      }
    )
    expect(rotated.json.signingSecret).toMatch(/^whsec_/)
    expect(rotated.json.signingSecret).not.toBe(signingSecret)
  })

  it("rotates no signing secret after the session ended", async () => {
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    const password = "rotator password 1234"
    await call("/api/invites/sign-up", {
      body: {
        token: invite.json.token,
        name: "rotator",
        username: "rotator",
        password,
      },
    })
    const cookie = await login("rotator", password)
    const me = (await call("/api/v1/me", { cookie })).json
    const made = await call("/api/v1/me/notifications/channels", {
      cookie,
      body: {
        kind: "webhook",
        name: "rotator hook",
        secrets: { url: `http://127.0.0.1:${port}/hook?token=rotate-me` },
        timeZone: "UTC",
        locale: "en",
      },
    })
    expect(made.status).toBe(201)
    const id = made.json.channel.id as string
    const before = ctx.server.channels.secretsOf(me.user.id, id)?.signingSecret
    expect(before).toBe(made.json.signingSecret)

    // The session ends after the request arrived, before the key is written
    // (the write's own check reads the account first, then the session).
    const control = ctx.server.control
    const active = control.isActive.bind(control)
    let ended = false
    const spy = vi.spyOn(control, "isActive").mockImplementation((uid) => {
      if (!ended && uid === me.user.id) {
        ended = true
        ctx.server.sqlite
          .prepare('delete from auth_sessions where "userId" = ?')
          .run(me.user.id)
      }
      return active(uid)
    })
    try {
      const res = await call(`/api/v1/me/notifications/channels/${id}/rotate`, {
        cookie,
        body: {},
      })
      expect(ended).toBe(true)
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      spy.mockRestore()
    }
    expect(ctx.server.channels.secretsOf(me.user.id, id)?.signingSecret).toBe(
      before
    )
  })

  it("never follows a redirect", async () => {
    const res = await call("/api/v1/me/notifications/channels", {
      cookie: admin,
      body: {
        kind: "webhook",
        name: "moved",
        secrets: { url: `http://127.0.0.1:${port}/redirect` },
      },
    })
    const test = await call(
      `/api/v1/me/notifications/channels/${res.json.channel.id}/test`,
      {
        cookie: admin,
        body: {},
      }
    )
    expect(test.json).toMatchObject({
      ok: false,
      permanent: true,
      error: { code: "redirect", status: 302 },
    })
    expect(hitsOf("/followed")).toHaveLength(0)
    await call(`/api/v1/me/notifications/channels/${res.json.channel.id}`, {
      method: "DELETE",
      cookie: admin,
    })
  })

  it("does not reach a port the admin did not list", async () => {
    const res = await call("/api/v1/me/notifications/channels", {
      cookie: admin,
      body: {
        kind: "webhook",
        name: "other port",
        secrets: { url: `http://127.0.0.1:${port + 1}/` },
      },
    })
    expect(res.status).toBe(400)
    // A name that also resolves somewhere not listed is refused when saved…
    const mixed = await call("/api/v1/me/notifications/channels", {
      cookie: admin,
      body: {
        kind: "webhook",
        name: "by name",
        secrets: { url: `http://mixed.dues.test:${port}/hook` },
      },
    })
    expect(mixed.status).toBe(400)
    expect(mixed.json.error).toMatch(/DUES_CHANNEL_PRIVATE_NETWORKS/)
    // …and one that changes its answer after saving, when connecting.
    const rebind = await call("/api/v1/me/notifications/channels", {
      cookie: admin,
      body: {
        kind: "webhook",
        name: "rebinding",
        secrets: { url: `https://rebind.dues.test:${port}/hook` },
      },
    })
    expect(rebind.status).toBe(201)
    dns.rebound = true
    const before = fake.hits.length
    const test = await call(
      `/api/v1/me/notifications/channels/${rebind.json.channel.id}/test`,
      { cookie: admin, body: {} }
    )
    expect(test.json).toMatchObject({
      ok: false,
      permanent: true,
      error: { code: "private_address" },
    })
    expect(fake.hits.length).toBe(before)
    dns.rebound = false
    await call(`/api/v1/me/notifications/channels/${rebind.json.channel.id}`, {
      method: "DELETE",
      cookie: admin,
    })
  })

  it("keeps at most ten channels", async () => {
    const count = (await call("/api/v1/me/notifications", { cookie: admin }))
      .json.channels.length
    for (let i = count; i < 10; i++)
      expect(
        (
          await call("/api/v1/me/notifications/channels", {
            cookie: admin,
            body: {
              kind: "ntfy",
              name: `n${i}`,
              config: {
                server: `http://127.0.0.1:${port}/ntfy`,
                topic: `t${i}`,
              },
              secrets: {},
            },
          })
        ).status
      ).toBe(201)
    const over = await call("/api/v1/me/notifications/channels", {
      cookie: admin,
      body: {
        kind: "ntfy",
        name: "one too many",
        config: { topic: "x" },
        secrets: {},
      },
    })
    expect(over.status).toBe(409)
    for (const c of (await call("/api/v1/me/notifications", { cookie: admin }))
      .json.channels)
      if (/^n\d+$/.test(c.name))
        await call(`/api/v1/me/notifications/channels/${c.id}`, {
          method: "DELETE",
          cookie: admin,
        })
  })

  it("stops for people who are blocked, reset or deleted", async () => {
    base = 11
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    const signUp = await call("/api/invites/sign-up", {
      body: {
        token: invite.json.token,
        name: "Bob",
        username: "bob",
        password: "bob password 1234",
      },
    })
    const bobId = signUp.json.userId
    let bob = await login("bob", "bob password 1234")
    const settings = "/api/v1/me/notifications"
    const made = await call(`${settings}/channels`, {
      cookie: bob,
      body: {
        kind: "webhook",
        name: "bob",
        secrets: { url: `http://127.0.0.1:${port}/bob` },
      },
    })
    expect(made.status).toBe(201)
    const id = made.json.channel.id
    // A workspace of his own, with something due.
    await subscription("Bob's tool", 2, bob)
    await call(settings, {
      method: "PATCH",
      cookie: bob,
      body: { hour: 11, timeZone: "UTC" },
    })

    const calendar = await call(
      `/api/v1/me/calendar/${signUp.json.workspaceId}`,
      {
        cookie: bob,
        body: {},
      }
    )
    expect(calendar.status).toBe(201)
    const feed = new URL(calendar.json.url).pathname
    expect((await call(feed)).status).toBe(200)

    const expired = await login("bob", "bob password 1234")
    const register = (cookie: string) =>
      call(`${settings}/devices`, {
        cookie,
        body: browserSubscription(),
      })
    expect((await register(bob)).status).toBe(200)
    const oldDevice = await register(expired)
    expect(oldDevice.status).toBe(200)
    // A subscription outlives ordinary session expiry, but not a block.
    ctx.server.sqlite
      .prepare(
        `update auth_sessions set "expiresAt" = ? where id =
          (select session_id from push_devices where id = ?)`
      )
      .run(new Date(0).toISOString(), oldDevice.json.id)
    expect(ctx.server.notifications.devices(bobId)).toHaveLength(2)

    const setBlocked = (disabled: boolean) =>
      call(`/api/v1/admin/users/${bobId}`, {
        method: "PATCH",
        cookie: admin,
        body: { disabled },
      })
    // The request authenticates before the block, but finishes reading its
    // body only after Bob is unblocked. That old session must not add a device.
    const reading = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const payload = JSON.stringify(browserSubscription())
    const pending = ctx.app.request(`${settings}/devices`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        cookie: bob,
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(payload)),
      },
      body: new ReadableStream<Uint8Array>(
        {
          async pull(stream) {
            reading.resolve()
            await release.promise
            stream.enqueue(new TextEncoder().encode(payload))
            stream.close()
          },
        },
        { highWaterMark: 0 }
      ),
      duplex: "half",
    } as RequestInit)
    const before = hitsOf("/bob").length
    let pausedAt: string | null | undefined
    try {
      await reading.promise
      expect((await setBlocked(true)).status).toBe(200)
      const paused = ctx.server.channels.get(bobId, id)
      pausedAt = paused?.pausedAt
      expect({
        channel: paused,
        devices: ctx.server.notifications.devices(bobId),
      }).toMatchObject({
        channel: { pausedAt: expect.any(String), pauseReason: "reset" },
        devices: [],
      })
      expect((await call(feed)).status).toBe(404)
      ctx.at(at(11))
      await ctx.notifier.tick()
      expect(hitsOf("/bob")).toHaveLength(before)

      expect((await setBlocked(false)).status).toBe(200)
    } finally {
      release.resolve()
    }
    expect((await pending).status).toBe(401)
    expect((await call(feed)).status).toBe(404)
    expect((await call(settings, { cookie: bob })).status).toBe(401)
    bob = await login("bob", "bob password 1234")
    expect((await call(settings, { cookie: bob })).json).toMatchObject({
      channels: [expect.objectContaining({ pausedAt, pauseReason: "reset" })],
      devices: [],
    })
    await ctx.notifier.tick()
    expect(hitsOf("/bob")).toHaveLength(before)

    const resume = () =>
      call(`${settings}/channels/${id}`, {
        method: "PATCH",
        cookie: bob,
        body: { enabled: true },
      })
    expect((await resume()).json).toMatchObject({
      enabled: true,
      pausedAt: null,
      pauseReason: null,
    })
    await ctx.notifier.tick()
    expect(hitsOf("/bob")).toHaveLength(before + 1)

    // An admin's reset link: his channels stop until he turns them back on.
    const reset = (
      await call(`/api/v1/admin/users/${bobId}/reset`, {
        cookie: admin,
        body: {},
      })
    ).json
    await call("/api/invites/reset", {
      body: { token: reset.token, password: "bob password 5678" },
    })
    bob = await login("bob", "bob password 5678")
    const mine = (await call("/api/v1/me/notifications", { cookie: bob })).json
      .channels
    expect(mine).toEqual([expect.objectContaining({ pauseReason: "reset" })])

    // Signing out everywhere does the same.
    expect((await resume()).status).toBe(200)
    await call("/api/auth/revoke-other-sessions", { cookie: bob, body: {} })
    expect(
      (await call("/api/v1/me/notifications", { cookie: bob })).json.channels[0]
    ).toMatchObject({ pauseReason: "reset" })

    await call(`/api/v1/admin/users/${bobId}`, {
      method: "DELETE",
      cookie: admin,
    })
    expect(
      ctx.server.sqlite
        .prepare(
          "select count(*) as n from notification_channels where user_id = ?"
        )
        .get(bobId)
    ).toEqual({ n: 0 })
  })

  it("keeps channels set up right after a reset", async () => {
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    const signUp = await call("/api/invites/sign-up", {
      body: {
        token: invite.json.token,
        name: "Carol",
        username: "carol",
        password: "carol password 1234",
      },
    })
    expect(signUp.status).toBe(201)
    const userId = signUp.json.userId
    const reset = (
      await call(`/api/v1/admin/users/${userId}/reset`, {
        cookie: admin,
        body: {},
      })
    ).json
    // The clock stands still, so any delayed work a reset might schedule
    // runs only when it is moved on below, after everything here happened.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
    try {
      expect(
        (
          await call("/api/invites/reset", {
            body: { token: reset.token, password: "carol password 5678" },
          })
        ).status
      ).toBe(200)
      const carol = await login("carol", "carol password 5678")
      const added = await call("/api/v1/me/notifications/channels", {
        cookie: carol,
        body: {
          kind: "webhook",
          name: "carol",
          secrets: { url: `http://127.0.0.1:${port}/carol` },
        },
      })
      expect(added.status).toBe(201)

      await vi.advanceTimersByTimeAsync(60_000)
      const mine = await call("/api/v1/me/notifications", { cookie: carol })
      expect(mine.status).toBe(200)
      expect(mine.json.channels).toEqual([
        expect.objectContaining({
          id: added.json.channel.id,
          enabled: true,
          pausedAt: null,
        }),
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it("is out of reach of automation tokens", async () => {
    const ws = (await call("/api/v1/me", { cookie: admin })).json.workspaces[0]
      .id
    const tokenRes = await ctx.app.request("/api/v1/tokens", {
      method: "POST",
      headers: {
        origin: ORIGIN,
        cookie: admin,
        "content-type": "application/json",
        "x-dues-workspace": ws,
      },
      body: JSON.stringify({ name: "bot", scopes: ["write"] }),
    })
    const { token } = (await tokenRes.json()) as { token: string }
    const res = await ctx.app.request("/api/v1/me/notifications/channels", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        kind: "ntfy",
        name: "x",
        config: { topic: "x" },
        secrets: {},
      }),
    })
    expect(res.status).toBe(403)
  })

  it("leaves the key out of the database and in the backup's reach", () => {
    expect(readdirSync(dir)).toContain("channels.key")
  })
})

describe("channel edge cases", () => {
  const fake = fakeServices()
  let port = 0
  let dir = ""
  let ctx: Awaited<ReturnType<typeof start>>
  let call: ReturnType<typeof client>
  let cookie = ""
  const day = today("UTC")
  const at = (offset: number, time = "12:00") =>
    `${addDays(day, offset)}T${time}:00.000Z`
  const hitsOf = (prefix: string) =>
    fake.hits.filter((h) => h.path.startsWith(prefix))
  const channels = async () =>
    (await call("/api/v1/me/notifications", { cookie })).json.channels as {
      id: string
      name: string
      [key: string]: unknown
    }[]
  const make = async (body: unknown) => {
    const res = await call("/api/v1/me/notifications/channels", {
      cookie,
      body,
    })
    expect(res.status, res.text).toBe(201)
    return res.json.channel.id as string
  }
  const drop = async (id: string) =>
    call(`/api/v1/me/notifications/channels/${id}`, {
      method: "DELETE",
      cookie,
    })
  let n = 0
  /** The scenario's day (from today): renewals are due relative to it. */
  let base = 0
  async function due(inDays = 2) {
    const name = `Tool ${++n}`
    const service = (await call("/api/v1/services", { cookie, body: { name } }))
      .json
    const account = (
      await call("/api/v1/accounts", {
        cookie,
        body: { serviceId: service.id, label: "Main", renewal: "auto" },
      })
    ).json
    const end = addDays(day, base + inDays)
    await call("/api/v1/payments", {
      cookie,
      body: {
        accountId: account.id,
        paidOn: addDays(end, -30),
        periodStart: addDays(end, -30),
        periodEnd: end,
        amountMinor: 1500,
        currency: "EUR",
      },
    })
    return name
  }

  beforeAll(async () => {
    port = await fake.listen()
    dir = mkdtempSync(join(tmpdir(), "dues-channels-edge-"))
    ctx = await start(dir, { port, push: false })
    call = client(ctx.app)
    await call("/api/setup", {
      body: {
        token: "setup-token",
        name: "Owner",
        username: "owner",
        password: "owner password 123",
        reportingCurrency: "EUR",
        timeZone: "UTC",
      },
    })
    cookie = cookieOf(
      (
        await call("/api/session/password", {
          body: { login: "owner", password: "owner password 123" },
        })
      ).headers
    )
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie,
      body: { hour: 11, timeZone: "UTC" },
    })
  })
  afterAll(() => fake.close())

  it("answers a malformed address with a reason, not an error", async () => {
    for (const body of [
      {
        kind: "ntfy",
        name: "x",
        config: { server: "ntfy.example.com", topic: "t" },
        secrets: {},
      },
      {
        kind: "homeassistant",
        name: "x",
        secrets: { url: "homeassistant.local" },
      },
      {
        kind: "ntfy",
        name: "x",
        config: { topic: "t" },
        secrets: { token: "tk_…" },
      },
    ]) {
      const res = await call("/api/v1/me/notifications/channels", {
        cookie,
        body,
      })
      expect(res.status, JSON.stringify(body)).toBe(400)
      expect(res.json.error).not.toBe("Invalid input")
    }
  })

  it("keeps the ntfy topic out of the database in the clear", async () => {
    const id = await make({
      kind: "ntfy",
      name: "ntfy",
      config: {
        server: `http://127.0.0.1:${port}/ntfy`,
        topic: "dues-secret-topic-42",
      },
      secrets: { token: "tk_first" },
    })
    expect(
      readFileSync(join(dir, "dues.db")).includes(
        Buffer.from("dues-secret-topic-42")
      )
    ).toBe(false)
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      config: { topic: "dues-secret-topic-42" },
      target: `127.0.0.1:${port}/ntfy/dues-secret-topic-42`,
    })
    // The token does not follow the channel to another server unasked.
    const moved = await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { config: { server: "https://ntfy.example.org" } },
    })
    expect(moved.status).toBe(400)
    expect(moved.json.error).toMatch(/access token again/)
    await drop(id)
  })

  it("clears a Telegram topic", async () => {
    const id = await make({
      kind: "telegram",
      name: "Group",
      config: { chatId: "-1001", threadId: 7 },
      secrets: { botToken: BOT },
    })
    const cleared = await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { config: { chatId: "-1001", threadId: null } },
    })
    expect(cleared.json.config).toEqual({ chatId: "-1001" })
    await call(`/api/v1/me/notifications/channels/${id}/test`, {
      cookie,
      body: {},
    })
    expect(JSON.parse(hitsOf("/tg/").at(-1)!.body)).not.toHaveProperty(
      "message_thread_id"
    )
    await drop(id)
  })

  it("follows a Telegram group that became a supergroup, once", async () => {
    const id = await make({
      kind: "telegram",
      name: "Group",
      config: { chatId: "-42" },
      secrets: { botToken: BOT },
    })
    fake.answer("/tg/sendMessage", {
      status: 400,
      body: JSON.stringify({
        ok: false,
        error_code: 400,
        description:
          "Bad Request: group chat was upgraded to a supergroup chat",
        parameters: { migrate_to_chat_id: -1009 },
      }),
    })
    const test = await call(`/api/v1/me/notifications/channels/${id}/test`, {
      cookie,
      body: {},
    })
    expect(test.json).toEqual({ ok: true })
    const sent = hitsOf("/tg/")
      .slice(-2)
      .map((h) => JSON.parse(h.body).chat_id)
    expect(sent).toEqual(["-42", "-1009"])
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      config: { chatId: "-1009" },
    })
    await drop(id)
  })

  it("gives up for the day when the only channel refuses for good", async () => {
    base = 0
    const id = await make({
      kind: "webhook",
      name: "only",
      secrets: { url: `http://127.0.0.1:${port}/only` },
    })
    await due()
    fake.answer("/only", { status: 404 })
    for (const time of ["12:00", "12:15", "12:40", "14:00"]) {
      ctx.at(at(0, time))
      await ctx.notifier.tick()
    }
    expect(hitsOf("/only")).toHaveLength(1)
    // The next day it is tried again (and goes through).
    ctx.at(at(1))
    await ctx.notifier.tick()
    expect(hitsOf("/only")).toHaveLength(2)
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      failures: 0,
      lastSuccessAt: expect.any(String),
    })
    await drop(id)
  })

  it("waits for Retry-After, then tries at once, when it is the only channel", async () => {
    base = 2
    const id = await make({
      kind: "webhook",
      name: "slow",
      secrets: { url: `http://127.0.0.1:${port}/slow` },
    })
    await due()
    fake.answer("/slow", { status: 429, headers: { "retry-after": "1800" } })
    ctx.at(at(2))
    await ctx.notifier.tick()
    for (const time of ["12:10", "12:25"]) {
      ctx.at(at(2, time))
      await ctx.notifier.tick()
    }
    expect(hitsOf("/slow")).toHaveLength(1)
    ctx.at(at(2, "12:31"))
    await ctx.notifier.tick()
    expect(hitsOf("/slow")).toHaveLength(2)
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      lastSuccessAt: expect.any(String),
    })
    await drop(id)
  })

  it("pauses after a week without a single delivery", async () => {
    const id = await make({
      kind: "webhook",
      name: "down",
      secrets: { url: `http://127.0.0.1:${port}/down` },
    })
    for (const offset of [3, 10]) {
      base = offset
      await due()
      fake.answer(
        "/down",
        ...Array.from({ length: 12 }, () => ({ status: 503 }))
      )
      ctx.at(at(offset))
      await ctx.notifier.tick()
    }
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      pauseReason: "failing",
      lastError: { code: "server_error", status: 503 },
    })
    // Turned back on, its week starts over: one more failure is no pause.
    await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { enabled: true },
    })
    base = 11
    await due()
    fake.answer("/down", { status: 503 })
    ctx.at(at(11))
    await ctx.notifier.tick()
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      pausedAt: null,
      lastError: { code: "server_error" },
    })
    await drop(id)
  })

  it("asks for credentials again when the key no longer opens them", async () => {
    base = 12
    const id = await make({
      kind: "webhook",
      name: "sealed",
      secrets: { url: `http://127.0.0.1:${port}/sealed` },
    })
    // As if channels.key were lost: the row no longer opens.
    ctx.server.sqlite
      .prepare(
        "update notification_channels set secrets = 'v1.AAAA.AAAA.AAAA' where id = ?"
      )
      .run(id)
    const listed = (await channels()).find((c) => c.id === id)!
    expect(listed.secrets).toEqual({ url: false, signingSecret: false })
    expect(
      (
        await call(`/api/v1/me/notifications/channels/${id}/test`, {
          cookie,
          body: {},
        })
      ).json
    ).toMatchObject({ ok: false, error: { code: "secrets_unreadable" } })
    expect(
      (
        await call(`/api/v1/me/notifications/channels/${id}/rotate`, {
          cookie,
          body: {},
        })
      ).status
    ).toBe(409)
    await due()
    ctx.at(at(12))
    await ctx.notifier.tick()
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      pauseReason: "secrets",
    })
    // Entering the address again gives it a new signing secret, shown once.
    const fixed = await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { secrets: { url: `http://127.0.0.1:${port}/sealed` } },
    })
    expect(fixed.json.signingSecret).toMatch(/^whsec_/)
    await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { enabled: true },
    })
    expect(
      (
        await call(`/api/v1/me/notifications/channels/${id}/test`, {
          cookie,
          body: {},
        })
      ).json
    ).toEqual({ ok: true })
    await drop(id)
  })

  it("reads one page of Telegram updates, never with an offset", async () => {
    fake.answer("/tg/getUpdates", {
      status: 200,
      body: JSON.stringify({
        ok: true,
        result: Array.from({ length: 100 }, (_, i) => ({
          update_id: i,
          message: {
            chat: { id: 1000 + i, type: "private", first_name: `P${i}` },
          },
        })),
      }),
    })
    const before = hitsOf("/tg/").length
    const res = await call("/api/v1/me/notifications/telegram/lookup", {
      cookie,
      body: { token: BOT },
    })
    expect(res.json.ok).toBe(true)
    const calls = hitsOf("/tg/")
      .slice(before)
      .map((h) => h.path)
    expect(calls.filter((p) => p.includes("getUpdates"))).toHaveLength(1)
    expect(calls.join()).not.toContain("offset")
  })

  it("decides a webhook by its status, without waiting for the body", async () => {
    const id = await make({
      kind: "webhook",
      name: "hang",
      secrets: { url: `http://127.0.0.1:${port}/hang` },
    })
    const started = Date.now()
    const res = await call(`/api/v1/me/notifications/channels/${id}/test`, {
      cookie,
      body: {},
    })
    expect(res.json).toEqual({ ok: true })
    expect(Date.now() - started).toBeLessThan(5_000)
    await drop(id)
  })

  it("keeps the ntfy topic out of errors", async () => {
    const id = await make({
      kind: "ntfy",
      name: "loud",
      config: {
        server: `http://127.0.0.1:${port}/ntfy`,
        topic: "dues-hidden-name-9",
      },
      secrets: {},
    })
    fake.answer("/ntfy/", {
      status: 400,
      body: JSON.stringify({
        code: 40001,
        http: 400,
        error: "topic dues-hidden-name-9 is invalid",
      }),
    })
    const res = await call(`/api/v1/me/notifications/channels/${id}/test`, {
      cookie,
      body: {},
    })
    expect(res.json).toMatchObject({
      ok: false,
      error: { code: "rejected", status: 400 },
    })
    expect(res.text).not.toContain("dues-hidden-name-9")
    await drop(id)
  })

  it("tries a channel that refused for good once a day, and others go on", async () => {
    base = 20
    const hard = await make({
      kind: "webhook",
      name: "hard",
      secrets: { url: `http://127.0.0.1:${port}/hard` },
    })
    const soft = await make({
      kind: "webhook",
      name: "soft",
      secrets: { url: `http://127.0.0.1:${port}/soft` },
    })
    await due()
    fake.answer("/hard", ...Array.from({ length: 5 }, () => ({ status: 404 })))
    fake.answer("/soft", { status: 503 }, { status: 503 })
    for (const time of ["12:00", "12:11", "12:32"]) {
      ctx.at(at(20, time))
      await ctx.notifier.tick()
    }
    expect(hitsOf("/hard")).toHaveLength(1)
    expect(hitsOf("/soft")).toHaveLength(3)
    expect((await channels()).find((c) => c.id === hard)).toMatchObject({
      pausedAt: null,
      failures: 1,
    })
    await drop(hard)
    await drop(soft)
  })

  it("tries again the same day once the refusing channel is fixed", async () => {
    base = 21
    const id = await make({
      kind: "webhook",
      name: "fixable",
      secrets: { url: `http://127.0.0.1:${port}/broken` },
    })
    await due()
    fake.answer("/broken", { status: 404 })
    ctx.at(at(21))
    await ctx.notifier.tick()
    ctx.at(at(21, "12:20"))
    await ctx.notifier.tick()
    expect(hitsOf("/broken")).toHaveLength(1)
    await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { secrets: { url: `http://127.0.0.1:${port}/fixed` } },
    })
    ctx.at(at(21, "12:25"))
    await ctx.notifier.tick()
    expect(hitsOf("/fixed")).toHaveLength(1)
    await drop(id)
  })

  it("restores an ntfy channel whose key was lost", async () => {
    const id = await make({
      kind: "ntfy",
      name: "lost",
      config: {
        server: `http://127.0.0.1:${port}/ntfy`,
        topic: "dues-lost-topic",
      },
      secrets: {},
    })
    ctx.server.sqlite
      .prepare(
        "update notification_channels set secrets = 'v1.AAAA.AAAA.AAAA' where id = ?"
      )
      .run(id)
    const listed = (await channels()).find((c) => c.id === id)!
    expect(listed).toMatchObject({
      unreadable: true,
      config: { server: `http://127.0.0.1:${port}/ntfy` },
    })
    expect(listed.config).not.toHaveProperty("topic")
    // A token alone would leave the topic behind: the whole is asked for.
    expect(
      (
        await call(`/api/v1/me/notifications/channels/${id}`, {
          method: "PATCH",
          cookie,
          body: { secrets: { token: "tk_new" } },
        })
      ).status
    ).toBe(400)
    const fixed = await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { config: { topic: "dues-new-topic" }, secrets: {} },
    })
    expect(fixed.json).toMatchObject({
      unreadable: false,
      config: { topic: "dues-new-topic" },
    })
    await call(`/api/v1/me/notifications/channels/${id}/test`, {
      cookie,
      body: {},
    })
    expect(JSON.parse(hitsOf("/ntfy/").at(-1)!.body).topic).toBe(
      "dues-new-topic"
    )
    await drop(id)
  })

  it("drops an edit when the channel changed while it was checked", async () => {
    const id = await make({
      kind: "webhook",
      name: "race",
      secrets: { url: `http://127.0.0.1:${port}/race` },
    })
    const gate = holdSlowDns()
    try {
      const edit = call(`/api/v1/me/notifications/channels/${id}`, {
        method: "PATCH",
        cookie,
        body: { secrets: { url: `http://slow.dues.test:${port}/race2` } },
      })
      await gate.arrived
      const rotated = await call(
        `/api/v1/me/notifications/channels/${id}/rotate`,
        {
          cookie,
          body: {},
        }
      )
      expect(rotated.status).toBe(200)
      gate.release()
      expect((await edit).status).toBe(409)
    } finally {
      gate.release()
    }
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      target: `127.0.0.1:${port}/…`,
    })
    await drop(id)
  })

  it("keeps the pause of signing out everywhere against an edit on its way", async () => {
    const id = await make({
      kind: "webhook",
      name: "paused",
      secrets: { url: `http://127.0.0.1:${port}/paused` },
    })
    await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { enabled: false },
    })
    const gate = holdSlowDns()
    try {
      const edit = call(`/api/v1/me/notifications/channels/${id}`, {
        method: "PATCH",
        cookie,
        body: {
          enabled: true,
          secrets: { url: `http://slow.dues.test:${port}/paused` },
        },
      })
      await gate.arrived
      await call("/api/auth/revoke-other-sessions", { cookie, body: {} })
      gate.release()
      expect((await edit).status).toBe(409)
    } finally {
      gate.release()
    }
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      pauseReason: "reset",
    })
    await drop(id)
  })

  it("sends the same day to a channel turned back on after a refusal", async () => {
    base = 22
    const id = await make({
      kind: "telegram",
      name: "blocked",
      config: { chatId: "555" },
      secrets: { botToken: BOT },
    })
    await due()
    fake.answer("/tg/sendMessage", {
      status: 403,
      body: JSON.stringify({
        ok: false,
        error_code: 403,
        description: "Forbidden: bot was blocked by the user",
      }),
    })
    ctx.at(at(22))
    await ctx.notifier.tick()
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      pauseReason: "failing",
      lastError: { code: "forbidden" },
    })
    const before = hitsOf("/tg/").length
    await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { enabled: true },
    })
    ctx.at(at(22, "12:05"))
    await ctx.notifier.tick()
    expect(hitsOf("/tg/").length).toBe(before + 1)
    await drop(id)
  })

  it("leaves out an ntfy error that holds a short topic", async () => {
    const id = await make({
      kind: "ntfy",
      name: "short",
      config: { server: `http://127.0.0.1:${port}/ntfy`, topic: "ab" },
      secrets: {},
    })
    fake.answer("/ntfy/", {
      status: 400,
      body: JSON.stringify({ http: 400, error: "topic ab is reserved" }),
    })
    const res = await call(`/api/v1/me/notifications/channels/${id}/test`, {
      cookie,
      body: {},
    })
    expect(res.json).toEqual({
      ok: false,
      permanent: true,
      error: { code: "rejected", status: 400 },
    })
    await drop(id)
  })

  it("applies an edit only to the revision it was made on", async () => {
    const id = await make({
      kind: "telegram",
      name: "tabs",
      config: { chatId: "1" },
      secrets: { botToken: BOT },
    })
    const opened = (await channels()).find((c) => c.id === id)!
    await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { revision: opened.revision, config: { chatId: "2" } },
    })
    // The other tab still has the first revision.
    const stale = await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { revision: opened.revision, config: { chatId: "3" } },
    })
    expect(stale.status).toBe(409)
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      config: { chatId: "2" },
    })
    await drop(id)
  })

  it("never shows an ntfy error when a credential is too short to cut", async () => {
    const id = await make({
      kind: "ntfy",
      name: "tiny",
      config: {
        server: `http://127.0.0.1:${port}/ntfy`,
        topic: "long-enough-topic",
      },
      secrets: { token: "abc" },
    })
    fake.answer("/ntfy/", {
      status: 401,
      body: JSON.stringify({ http: 401, error: "token abc unknown" }),
    })
    const res = await call(`/api/v1/me/notifications/channels/${id}/test`, {
      cookie,
      body: {},
    })
    expect(res.json).toEqual({
      ok: false,
      permanent: true,
      error: { code: "unauthorized", status: 401 },
    })
    await drop(id)
  })

  it("keeps the backoff when a failing channel asks for a shorter wait", async () => {
    base = 23
    const good = await make({
      kind: "webhook",
      name: "good",
      secrets: { url: `http://127.0.0.1:${port}/good` },
    })
    const busy = await make({
      kind: "webhook",
      name: "busy",
      secrets: { url: `http://127.0.0.1:${port}/busy` },
    })
    await due()
    fake.answer("/busy", { status: 429, headers: { "retry-after": "60" } })
    ctx.at(at(23))
    await ctx.notifier.tick()
    expect(hitsOf("/good")).toHaveLength(1)
    // Its own wait is a minute; the backoff after a failure is ten.
    ctx.at(at(23, "12:05"))
    await ctx.notifier.tick()
    expect(hitsOf("/busy")).toHaveLength(1)
    ctx.at(at(23, "12:11"))
    await ctx.notifier.tick()
    expect(hitsOf("/busy")).toHaveLength(2)
    await drop(good)
    await drop(busy)
  })

  it("follows a channel fixed while its digest was on the way", async () => {
    base = 24
    const good = await make({
      kind: "webhook",
      name: "steady",
      secrets: { url: `http://127.0.0.1:${port}/steady` },
    })
    const moving = await make({
      kind: "webhook",
      name: "moving",
      secrets: { url: `http://127.0.0.1:${port}/old-home` },
    })
    await due()
    const hit = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    fake.answer("/old-home", {
      status: 503,
      onHit: () => hit.resolve(),
      hold: release.promise,
    })
    ctx.at(at(24))
    const pass = ctx.notifier.tick()
    try {
      await hit.promise
      await call(`/api/v1/me/notifications/channels/${moving}`, {
        method: "PATCH",
        cookie,
        body: { secrets: { url: `http://127.0.0.1:${port}/new-home` } },
      })
    } finally {
      release.resolve()
    }
    await pass
    expect(hitsOf("/steady")).toHaveLength(1)
    ctx.at(at(24, "12:11"))
    await ctx.notifier.tick()
    expect(hitsOf("/new-home")).toHaveLength(1)
    await drop(good)
    await drop(moving)
  })

  it("tries again the same day when the only channel was fixed during a refusal", async () => {
    base = 25
    const id = await make({
      kind: "webhook",
      name: "lonely",
      secrets: { url: `http://127.0.0.1:${port}/lonely-old` },
    })
    await due()
    const hit = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    fake.answer("/lonely-old", {
      status: 404,
      onHit: () => hit.resolve(),
      hold: release.promise,
    })
    ctx.at(at(25))
    const pass = ctx.notifier.tick()
    try {
      await hit.promise
      await call(`/api/v1/me/notifications/channels/${id}`, {
        method: "PATCH",
        cookie,
        body: { secrets: { url: `http://127.0.0.1:${port}/lonely-new` } },
      })
    } finally {
      release.resolve()
    }
    await pass
    ctx.at(at(25, "12:05"))
    await ctx.notifier.tick()
    expect(hitsOf("/lonely-new")).toHaveLength(1)
    await drop(id)
  })

  it("owes the digest to a channel fixed during a refusal, while others took it", async () => {
    base = 26
    const good = await make({
      kind: "webhook",
      name: "taker",
      secrets: { url: `http://127.0.0.1:${port}/taker` },
    })
    const moving = await make({
      kind: "webhook",
      name: "refuser",
      secrets: { url: `http://127.0.0.1:${port}/refuser-old` },
    })
    await due()
    const hit = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    fake.answer("/refuser-old", {
      status: 404,
      onHit: () => hit.resolve(),
      hold: release.promise,
    })
    ctx.at(at(26))
    const pass = ctx.notifier.tick()
    try {
      await hit.promise
      await call(`/api/v1/me/notifications/channels/${moving}`, {
        method: "PATCH",
        cookie,
        body: { secrets: { url: `http://127.0.0.1:${port}/refuser-new` } },
      })
    } finally {
      release.resolve()
    }
    await pass
    expect(hitsOf("/taker")).toHaveLength(1)
    ctx.at(at(26, "12:05"))
    await ctx.notifier.tick()
    expect(hitsOf("/refuser-new")).toHaveLength(1)
    await drop(good)
    await drop(moving)
  })

  it("drops a saved ntfy token, and the language follows the app", async () => {
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie,
      body: { hour: 10 },
    })
    const id = await make({
      kind: "ntfy",
      name: "lang",
      config: {
        server: `http://127.0.0.1:${port}/ntfy`,
        topic: "dues-lang-topic",
      },
      secrets: { token: "tk_saved_token" },
      locale: "ru",
    })
    const prefs = (await call("/api/v1/me/notifications", { cookie })).json
      .prefs
    expect(prefs).toMatchObject({ hour: 10, locale: "ru" })
    // Moving to a server without auth: the token is removed explicitly.
    const moved = await call(`/api/v1/me/notifications/channels/${id}`, {
      method: "PATCH",
      cookie,
      body: { config: { server: "https://ntfy.sh" }, secrets: { token: null } },
    })
    expect(moved.status).toBe(200)
    expect(moved.json).toMatchObject({
      secrets: { token: false },
      config: { server: "https://ntfy.sh", topic: "dues-lang-topic" },
    })
    await drop(id)
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie,
      body: { hour: 11, locale: "en" },
    })
  })

  it("pauses channels when other sessions are revoked without a body", async () => {
    const id = await make({
      kind: "webhook",
      name: "bodiless",
      secrets: { url: `http://127.0.0.1:${port}/bodiless` },
    })
    const res = await ctx.app.request("/api/auth/revoke-other-sessions", {
      method: "POST",
      headers: { origin: ORIGIN, cookie, "x-real-ip": "10.7.0.1" },
    })
    expect(res.status).toBe(200)
    expect((await channels()).find((c) => c.id === id)).toMatchObject({
      pauseReason: "reset",
    })
    await drop(id)
  })

  it("refuses an edit whose session ended while it was checked", async () => {
    const id = await make({
      kind: "webhook",
      name: "gone",
      secrets: { url: `http://127.0.0.1:${port}/gone` },
    })
    try {
      // A second session of the same person: the suite keeps its own.
      const signIn = await call("/api/session/password", {
        body: { login: "owner", password: "owner password 123" },
      })
      expect(signIn.status, signIn.text).toBe(200)
      const other = cookieOf(signIn.headers)
      expect(other).not.toBe("")
      const gate = holdSlowDns()
      try {
        const edit = call(`/api/v1/me/notifications/channels/${id}`, {
          method: "PATCH",
          cookie: other,
          body: { secrets: { url: `http://slow.dues.test:${port}/gone2` } },
        })
        await gate.arrived
        await call("/api/auth/sign-out", { cookie: other, body: {} })
        gate.release()
        // Refused by the check after the address, not on the way in.
        const refused = await edit
        expect(refused.status).toBe(401)
        expect(refused.text).toMatch(/Signed out/)
      } finally {
        gate.release()
      }
    } finally {
      await drop(id)
    }
  })

  const ownerId = () =>
    (
      ctx.server.sqlite
        .prepare("select id from auth_users where username = 'owner'")
        .get() as { id: string }
    ).id

  it("refuses an edit whose account was blocked while it was checked", async () => {
    const id = await make({
      kind: "webhook",
      name: "blocked",
      secrets: { url: `http://127.0.0.1:${port}/blocked` },
    })
    const block = ctx.server.sqlite.prepare(
      `update auth_users set "disabledAt" = ? where id = ?`
    )
    try {
      const gate = holdSlowDns()
      try {
        const edit = call(`/api/v1/me/notifications/channels/${id}`, {
          method: "PATCH",
          cookie,
          body: { secrets: { url: `http://slow.dues.test:${port}/blocked2` } },
        })
        await gate.arrived
        // Blocked by a direct write, its session left in place (setDisabled
        // deletes both together): the account check refuses it.
        block.run(new Date().toISOString(), ownerId())
        gate.release()
        const refused = await edit
        // Unblocked at once: the checks below are the same person's requests.
        block.run(null, ownerId())
        expect(refused.status).toBe(403)
        expect(refused.text).toMatch(/Account is blocked/)
        expect((await channels()).find((c) => c.id === id)).toMatchObject({
          target: `127.0.0.1:${port}/…`,
        })
      } finally {
        gate.release()
      }
    } finally {
      block.run(null, ownerId())
      await drop(id)
    }
  })

  it("refuses a channel write that came without a session", async () => {
    const { Hono } = await import("hono")
    const { notificationsApi } = await import("../server/notifications-api")
    const bare = new Hono<PeopleEnv>()
    bare.use("*", async (c, next) => {
      c.set("userId", ownerId())
      await next()
    })
    bare.route(
      "/",
      notificationsApi(ctx.server.control, {
        notifications: ctx.server.notifications,
        notifier: ctx.notifier,
        publicKey: null,
        channels: ctx.channels,
      })
    )
    const before = (await channels()).length
    const res = await bare.request("/channels", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "webhook",
        name: "sessionless",
        secrets: { url: `http://127.0.0.1:${port}/sessionless` },
      }),
    })
    expect(res.status).toBe(401)
    expect((await channels()).length).toBe(before)
  })

  it("rotates no secret for a blocked account or an expired session", async () => {
    const id = await make({
      kind: "webhook",
      name: "rotate guard",
      secrets: { url: `http://127.0.0.1:${port}/rotate-guard` },
    })
    const signIn = await call("/api/session/password", {
      body: { login: "owner", password: "owner password 123" },
    })
    expect(signIn.status, signIn.text).toBe(200)
    const sessionId = (
      ctx.server.sqlite
        .prepare(
          'select id from auth_sessions where "userId" = ? order by "createdAt" desc limit 1'
        )
        .get(ownerId()) as { id: string }
    ).id
    // The state changes after the request was let in: the route's own
    // check is what refuses it.
    const { Hono } = await import("hono")
    const { notificationsApi } = await import("../server/notifications-api")
    const bare = new Hono<PeopleEnv>()
    bare.use("*", async (c, next) => {
      c.set("userId", ownerId())
      c.set("sessionId", sessionId)
      await next()
    })
    bare.route(
      "/",
      notificationsApi(ctx.server.control, {
        notifications: ctx.server.notifications,
        notifier: ctx.notifier,
        publicKey: null,
        channels: ctx.channels,
      })
    )
    const sealed = () =>
      ctx.server.sqlite
        .prepare(
          "select secrets, revision from notification_channels where id = ?"
        )
        .get(id)
    const before = sealed()
    const rotate = () =>
      bare.request(`/channels/${id}/rotate`, { method: "POST" })
    const block = ctx.server.sqlite.prepare(
      `update auth_users set "disabledAt" = ? where id = ?`
    )
    try {
      block.run(new Date().toISOString(), ownerId())
      const blocked = await rotate()
      block.run(null, ownerId())
      expect(blocked.status).toBe(403)
      expect(sealed()).toEqual(before)

      const expires = ctx.server.sqlite.prepare(
        'update auth_sessions set "expiresAt" = ? where id = ?'
      )
      const { expiresAt } = ctx.server.sqlite
        .prepare('select "expiresAt" from auth_sessions where id = ?')
        .get(sessionId) as { expiresAt: string | number }
      const past = Date.now() - 60_000
      expires.run(
        typeof expiresAt === "number" ? past : new Date(past).toISOString(),
        sessionId
      )
      const expired = await rotate()
      expect(expired.status).toBe(401)
      expect(sealed()).toEqual(before)
    } finally {
      block.run(null, ownerId())
      ctx.server.sqlite
        .prepare("delete from auth_sessions where id = ?")
        .run(sessionId)
      await drop(id)
    }
  })

  it("rotates a signing secret only on the revision it read", async () => {
    const id = await make({
      kind: "webhook",
      name: "rotate race",
      secrets: { url: `http://127.0.0.1:${port}/rotate` },
    })
    const sealed = () =>
      ctx.server.sqlite
        .prepare(
          "select secrets, revision from notification_channels where id = ?"
        )
        .get(id) as { secrets: string; revision: number }
    const before = sealed()
    const store = ctx.server.channels as unknown as {
      seal: (...args: unknown[]) => string
    }
    const seal = store.seal.bind(store)
    // Another process (the CLI) changes the channel while it is sealed.
    const spy = vi.spyOn(store, "seal")
    try {
      spy.mockImplementationOnce((...args) => {
        ctx.server.sqlite
          .prepare(
            "update notification_channels set revision = revision + 1 where id = ?"
          )
          .run(id)
        return seal(...args)
      })
      const rotated = await call(
        `/api/v1/me/notifications/channels/${id}/rotate`,
        { cookie, body: {} }
      )
      expect(rotated.status).toBe(409)
      expect(rotated.json).not.toHaveProperty("signingSecret")
      // The other change stands, and the old signing secret with it.
      expect(sealed()).toEqual({
        secrets: before.secrets,
        revision: before.revision + 1,
      })
    } finally {
      spy.mockRestore()
      await drop(id)
    }
  })

  it("does not merge an edit over a change made while it was read", async () => {
    const id = await make({
      kind: "telegram",
      name: "reads",
      config: { chatId: "1" },
      secrets: { botToken: BOT },
    })
    const store = ctx.server.channels
    const secretsOf = store.secretsOf.bind(store)
    // Another process (the CLI) moves the chat between the handler's reads.
    const spy = vi.spyOn(store, "secretsOf")
    try {
      spy.mockImplementationOnce((userId, channelId) => {
        ctx.server.sqlite
          .prepare(
            `update notification_channels set config = '{"chatId":"9"}', revision = revision + 1 where id = ?`
          )
          .run(id)
        return secretsOf(userId, channelId)
      })
      const edit = await call(`/api/v1/me/notifications/channels/${id}`, {
        method: "PATCH",
        cookie,
        body: { config: { threadId: 7 } },
      })
      expect(edit.status).toBe(409)
      expect((await channels()).find((c) => c.id === id)!.config).toEqual({
        chatId: "9",
      })
    } finally {
      spy.mockRestore()
      await drop(id)
    }
  })

  it("keeps a channel whose credentials do not open off until they are entered", async () => {
    const id = await make({
      kind: "webhook",
      name: "locked",
      secrets: { url: `http://127.0.0.1:${port}/locked` },
    })
    const patch = (body: unknown) =>
      call(`/api/v1/me/notifications/channels/${id}`, {
        method: "PATCH",
        cookie,
        body,
      })
    try {
      expect((await patch({ enabled: false })).status).toBe(200)
      ctx.server.sqlite
        .prepare(
          "update notification_channels set secrets = 'v1.AAAA.AAAA.AAAA' where id = ?"
        )
        .run(id)
      const refused = await patch({ enabled: true })
      expect(refused.status).toBe(400)
      expect(refused.text).toMatch(/cannot be read/)
      expect(await patch({ name: "locked", enabled: true })).toMatchObject({
        status: 400,
      })
      // Made on another revision, the conflict comes first: the form reloads.
      const { revision } = (await channels()).find((c) => c.id === id)!
      expect(
        await patch({ revision: (revision as number) + 1, enabled: true })
      ).toMatchObject({ status: 409 })
      // Even when what it changes would not stand against this revision.
      expect(
        await patch({
          revision: (revision as number) + 1,
          secrets: { url: "not an address" },
        })
      ).toMatchObject({ status: 409 })
      // Not through the store either (the CLI, or a key lost meanwhile).
      expect(ctx.server.channels.update(ownerId(), id, { enabled: true })).toBe(
        "unreadable"
      )
      expect((await channels()).find((c) => c.id === id)).toMatchObject({
        enabled: false,
        unreadable: true,
      })
      // Entered again, it may be turned on in the same step.
      const fixed = await patch({
        enabled: true,
        secrets: { url: `http://127.0.0.1:${port}/locked` },
      })
      expect(fixed.status, fixed.text).toBe(200)
      expect(fixed.json).toMatchObject({ enabled: true, unreadable: false })
    } finally {
      await drop(id)
    }
  })
})

describe("channels without push", () => {
  it("work on a server without HTTPS or push", async () => {
    const fake = fakeServices()
    const port = await fake.listen()
    const ctx = await start(mkdtempSync(join(tmpdir(), "dues-channels-np-")), {
      port,
      push: false,
    })
    const call = client(ctx.app)
    await call("/api/setup", {
      body: {
        token: "setup-token",
        name: "Owner",
        username: "owner",
        password: "owner password 123",
        reportingCurrency: "USD",
        timeZone: "UTC",
      },
    })
    const cookie = cookieOf(
      (
        await call("/api/session/password", {
          body: { login: "owner", password: "owner password 123" },
        })
      ).headers
    )
    const settings = (await call("/api/v1/me/notifications", { cookie })).json
    expect(settings).toMatchObject({
      available: true,
      publicKey: null,
      devices: [],
      channels: [],
    })
    expect(
      (
        await call("/api/v1/me/notifications/devices", {
          cookie,
          body: {
            endpoint: "https://x.example/1",
            keys: { p256dh: "a", auth: "b" },
          },
        })
      ).status
    ).toBe(409)
    const made = await call("/api/v1/me/notifications/channels", {
      cookie,
      body: {
        kind: "ntfy",
        name: "Phone",
        config: { server: `http://127.0.0.1:${port}`, topic: "dues" },
        secrets: {},
        timeZone: "Asia/Tokyo",
        locale: "ru",
      },
    })
    expect(made.status).toBe(201)
    // The first channel says where the person is.
    expect(
      (await call("/api/v1/me/notifications", { cookie })).json.prefs
    ).toMatchObject({
      timeZone: "Asia/Tokyo",
      locale: "ru",
    })
    const test = await call(
      `/api/v1/me/notifications/channels/${made.json.channel.id}/test`,
      { cookie, body: {} }
    )
    expect(test.json).toEqual({ ok: true })
    expect(JSON.parse(fake.hits.at(-1)!.body)).toMatchObject({
      topic: "dues",
      title: "Dues подключён",
    })
    // A browser turned on while push was still on here does not count now.
    const me = (await call("/api/v1/me", { cookie })).json.user.id
    ctx.server.sqlite
      .prepare(
        "insert into push_devices (id, user_id, endpoint, p256dh, auth) values ('old', ?, 'https://push.example.com/old', 'k', 'a')"
      )
      .run(me)
    // Opening the app elsewhere moves the zone, while it follows the device.
    const zone = (timeZone: string) =>
      call("/api/v1/me/notifications/zone", { cookie, body: { timeZone } })
    expect((await zone("Europe/Lisbon")).json).toEqual({ changed: true })
    expect(
      (await call("/api/v1/me/notifications", { cookie })).json.prefs
    ).toMatchObject({ timeZone: "Europe/Lisbon", timeZoneAuto: true })
    // A zone the person picked stays.
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie,
      body: { timeZone: "Asia/Tokyo" },
    })
    expect((await zone("Europe/Berlin")).json).toEqual({ changed: false })
    // Without an active channel there is nothing to place.
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie,
      body: { timeZoneAuto: true },
    })
    await call(`/api/v1/me/notifications/channels/${made.json.channel.id}`, {
      method: "PATCH",
      cookie,
      body: { enabled: false },
    })
    expect((await zone("Europe/Berlin")).json).toEqual({ changed: false })
    await fake.close()
  })
})

describe("channels in the demo", () => {
  it("are not offered", async () => {
    const ctx = await start(
      mkdtempSync(join(tmpdir(), "dues-channels-demo-")),
      { demo: true, port: 9 }
    )
    const call = client(ctx.app)
    await call("/api/setup", {
      body: {
        token: "setup-token",
        name: "Demo",
        username: "demo",
        password: "demo pass 1234",
        reportingCurrency: "USD",
      },
    })
    const cookie = cookieOf(
      (await call("/api/demo/session", { body: {} })).headers
    )
    expect((await call("/api/v1/me/notifications", { cookie })).json).toEqual({
      available: false,
    })
    for (const [path, body] of [
      [
        "/api/v1/me/notifications/channels",
        { kind: "ntfy", name: "x", config: { topic: "x" }, secrets: {} },
      ],
      ["/api/v1/me/notifications/telegram/lookup", { token: BOT }],
    ] as const)
      expect((await call(path, { cookie, body })).status).toBe(403)
  })
})
