import { execFileSync } from "node:child_process"
import { generateKeyPairSync, randomBytes } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { addDays, today } from "../shared/dates"
import { digestSlot } from "../server/notifications"
import type {
  PushMessage,
  PushResult,
  PushSender,
  Subscription,
} from "../server/push"
import type { PeopleEnv } from "../server/people-api"

// Renewal reminders end to end: settings, devices, the daily digest, and
// what stops them. A fake push service records what would be sent.
// Synthetic people and data only.

// A request can wait right after its password matched (a reset races it).
const verification = vi.hoisted(() => ({
  afterMatch: undefined as ((password: string) => Promise<void>) | undefined,
}))
vi.mock("better-auth/crypto", async (load) => {
  const crypto = await load<typeof import("better-auth/crypto")>()
  return {
    ...crypto,
    verifyPassword: async (
      input: Parameters<typeof crypto.verifyPassword>[0]
    ) => {
      const matched = await crypto.verifyPassword(input)
      if (matched) await verification.afterMatch?.(input.password)
      return matched
    },
  }
})

const ORIGIN = "http://localhost:5173"
const SECRET = "test-secret-test-secret-test-secret"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}

const parse = (text: string) => {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** A subscription as a browser would make it (a real P-256 key). */
function browserSubscription(n: number) {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  const jwk = publicKey.export({ format: "jwk" })
  const raw = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(jwk.x!, "base64url"),
    Buffer.from(jwk.y!, "base64url"),
  ])
  return {
    endpoint: `https://push.example.com/send/device-${n}`,
    keys: {
      p256dh: raw.toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  }
}

async function start(
  dir: string,
  options: { demo?: boolean; send?: PushSender } = {}
) {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { Notifier } = await import("../server/notifications")
  const { loadVapid } = await import("../server/push")
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: SECRET,
  })
  const vapid = loadVapid({ dataDir: dir, baseUrl: "https://dues.example.com" })
  const sent: { to: Subscription; message: PushMessage }[] = []
  let answer: PushResult = { ok: true }
  let clock = new Date()
  const notifier = new Notifier({
    notifications: server.notifications,
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    vapid,
    channels: null,
    origin: "https://dues.example.com",
    now: () => clock,
    send: async (vapid, to, message, sendOptions) => {
      sent.push({ to, message })
      return options.send
        ? options.send(vapid, to, message, sendOptions)
        : answer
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
      publicKey: vapid.publicKey,
      channels: null,
    },
  })
  return {
    server,
    app,
    vapid,
    notifier,
    sent,
    answer: (r: PushResult) => (answer = r),
    at: (iso: string) => (clock = new Date(iso)),
  }
}

let clientSubnet = 0

function client(app: App) {
  const subnet = ++clientSubnet
  let ip = 0
  return async (
    path: string,
    init: {
      method?: string
      body?: unknown
      cookie?: string
      workspace?: string
    } = {}
  ) => {
    const headers: Record<string, string> = {
      origin: ORIGIN,
      "x-real-ip": `10.9.${subnet}.${++ip % 250}`,
      "user-agent":
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      "x-dues-client": "app touch",
    }
    if (init.body !== undefined) headers["content-type"] = "application/json"
    if (init.cookie) headers.cookie = init.cookie
    if (init.workspace) headers["x-dues-workspace"] = init.workspace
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
    }
  }
}

const cookieOf = (headers: Headers) =>
  headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")

/** A monthly subscription whose paid period ends on the given day. */
async function addRenewal(
  call: ReturnType<typeof client>,
  admin: string,
  name: string,
  end: string,
  renewal = "auto"
) {
  const service = (
    await call("/api/v1/services", { cookie: admin, body: { name } })
  ).json
  const account = (
    await call("/api/v1/accounts", {
      cookie: admin,
      body: { serviceId: service.id, label: "Main", renewal },
    })
  ).json
  const paid = await call("/api/v1/payments", {
    cookie: admin,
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
  return { service, account, payment: paid.json }
}

describe("renewal reminders", () => {
  let ctx: Awaited<ReturnType<typeof start>>
  let call: ReturnType<typeof client>
  let admin = ""
  let ws = ""
  let dir = ""
  const day = today("UTC")
  const morning = `${day}T10:00:00.000Z`

  const login = async (username: string, password: string) =>
    cookieOf(
      (
        await call("/api/session/password", {
          body: { login: username, password },
        })
      ).headers
    )

  const subscription = (name: string, inDays: number, renewal = "auto") =>
    addRenewal(call, admin, name, addDays(day, inDays), renewal)

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "dues-notify-"))
    ctx = await start(dir)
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
    ws = (await call("/api/v1/me", { cookie: admin })).json.workspaces[0].id
    await subscription("Claude", 2)
    await subscription("Cursor", -1, "manual")
    await subscription("Netflix", 12)
  })

  it("keeps its keys private to the data directory", () => {
    const file = join(dir, "vapid.json")
    expect(existsSync(file)).toBe(true)
    expect(statSync(file).mode & 0o077).toBe(0)
    expect(JSON.parse(readFileSync(file, "utf8")).publicKey).toBe(
      ctx.vapid.publicKey
    )
    expect(ctx.vapid.subject).toBe("https://dues.example.com")
  })

  it("starts with sensible settings and no devices", async () => {
    const res = await call("/api/v1/me/notifications", { cookie: admin })
    expect(res.json).toMatchObject({
      available: true,
      publicKey: ctx.vapid.publicKey,
      prefs: {
        leadDays: 3,
        onTheDay: true,
        overdue: true,
        hour: 9,
        details: true,
      },
      workspaces: [{ id: ws, role: "owner", enabled: true }],
      devices: [],
    })
  })

  it("refuses subscriptions that are not a browser's", async () => {
    const good = browserSubscription(0)
    for (const body of [
      { ...good, endpoint: "http://push.example.com/x" },
      { ...good, keys: { ...good.keys, p256dh: "short" } },
      { ...good, keys: { ...good.keys, auth: "!!" } },
    ])
      expect(
        (
          await call("/api/v1/me/notifications/devices", {
            cookie: admin,
            body,
          })
        ).status
      ).toBe(400)
  })

  it("sends one digest a day, at the person's hour, and never twice", async () => {
    const device = await call("/api/v1/me/notifications/devices", {
      cookie: admin,
      body: { ...browserSubscription(1), timeZone: "UTC", locale: "en" },
    })
    expect(device.status).toBe(200)
    const listed = (await call("/api/v1/me/notifications", { cookie: admin }))
      .json
    expect(listed.devices).toEqual([
      expect.objectContaining({
        id: device.json.id,
        device: expect.objectContaining({ platform: "iphone", app: true }),
      }),
    ])
    expect(JSON.stringify(listed)).not.toContain("push.example.com")

    ctx.at(`${day}T07:00:00.000Z`)
    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(0)

    ctx.at(morning)
    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(1)
    expect(ctx.sent[0].message).toMatchObject({
      title: "2 subscriptions need attention",
      body: "Cursor overdue, Claude in 2 days",
      url: `https://dues.example.com/?w=${ws}`,
      tag: `dues-digest-${day}`,
      lang: "en",
    })

    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(1)

    // A new day: what was said is not said again.
    ctx.at(`${addDays(day, 1)}T12:00:00.000Z`)
    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(1)
  })

  it("persists a new delivery locale and reads it back", async () => {
    const read = () => call("/api/v1/me/notifications", { cookie: admin })
    const patch = (locale: string) =>
      call("/api/v1/me/notifications", {
        method: "PATCH",
        cookie: admin,
        body: { locale },
      })
    const before = (await read()).json.prefs.locale
    try {
      const saved = await patch("pt-BR")
      expect(saved.status).toBe(200)
      expect(saved.json.locale).toBe("pt-BR")
      expect((await read()).json.prefs.locale).toBe("pt-BR")
    } finally {
      await patch(before)
    }
  })

  it("follows changed settings, and a new hour is no second digest", async () => {
    await subscription("Figma", 1)
    const saved = await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie: admin,
      body: { locale: "ru", details: false, hour: 20 },
    })
    expect(saved.json).toMatchObject({ locale: "ru", details: false, hour: 20 })
    // Today's digest went out already.
    ctx.at(`${day}T20:30:00.000Z`)
    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(1)

    const next = addDays(day, 2)
    ctx.at(`${next}T19:00:00.000Z`)
    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(1)
    ctx.at(`${next}T20:30:00.000Z`)
    await ctx.notifier.tick()
    // Two days on: Claude is due that day and Figma's day has passed. In
    // Russian, and without names.
    expect(ctx.sent.at(-1)!.message).toMatchObject({
      title: "Dues",
      body: "2 подписки требуют внимания",
    })
    for (const hour of [0, 23])
      expect(
        (
          await call("/api/v1/me/notifications", {
            method: "PATCH",
            cookie: admin,
            body: { hour },
          })
        ).status
      ).toBe(200)
    for (const hour of [-1, 24, 1.5])
      expect(
        (
          await call("/api/v1/me/notifications", {
            method: "PATCH",
            cookie: admin,
            body: { hour },
          })
        ).status
      ).toBe(400)
  })

  it("does not send hours after the hour, when the server was down at it", async () => {
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie: admin,
      body: { hour: 9 },
    })
    await subscription("Linear", 3)
    const before = ctx.sent.length
    for (const time of ["12:00", "22:30"]) {
      ctx.at(`${addDays(day, 3)}T${time}:00.000Z`)
      await ctx.notifier.tick()
    }
    expect(ctx.sent).toHaveLength(before)
  })

  it("retries a failed digest and drops a device that is gone", async () => {
    const at = addDays(day, 4)
    const before = ctx.sent.length
    ctx.answer({ ok: false, gone: false, error: "503" })
    ctx.at(`${at}T09:00:00.000Z`)
    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(before + 1)
    const failing = (await call("/api/v1/me/notifications", { cookie: admin }))
      .json
    expect(failing.devices[0]).toMatchObject({ failures: 1, lastError: "503" })

    // Not again at once: it backs off.
    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(before + 1)

    ctx.answer({ ok: false, gone: true, error: "410" })
    ctx.at(`${at}T10:00:00.000Z`)
    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(before + 2)
    expect(
      (await call("/api/v1/me/notifications", { cookie: admin })).json.devices
    ).toEqual([])
    ctx.answer({ ok: true })
  })

  it("refuses push addresses given as an IP", async () => {
    const sub = browserSubscription(7)
    for (const endpoint of [
      "https://127.0.0.1/push",
      "https://[::1]/push",
      "https://10.0.0.1:8443/push",
    ])
      expect(
        (
          await call("/api/v1/me/notifications/devices", {
            cookie: admin,
            body: { ...sub, endpoint },
          })
        ).status
      ).toBe(400)
  })

  it("keeps a device current without turning a removed one back on", async () => {
    const sub = browserSubscription(8)
    const id = (
      await call("/api/v1/me/notifications/devices", {
        cookie: admin,
        body: sub,
      })
    ).json.id
    // The browser rotated its subscription: the same device moves to it.
    const rotated = browserSubscription(9)
    const moved = await call("/api/v1/me/notifications/devices", {
      cookie: admin,
      body: { ...rotated, refresh: true, replaces: sub.endpoint },
    })
    expect(moved.json).toEqual({ id })
    await call(`/api/v1/me/notifications/devices/${id}`, {
      method: "DELETE",
      cookie: admin,
    })
    expect(
      (
        await call("/api/v1/me/notifications/devices", {
          cookie: admin,
          body: { ...rotated, refresh: true },
        })
      ).status
    ).toBe(404)
  })

  it("sends a test to one device on request", async () => {
    const id = (
      await call("/api/v1/me/notifications/devices", {
        cookie: admin,
        body: browserSubscription(2),
      })
    ).json.id
    const before = ctx.sent.length
    const res = await call(`/api/v1/me/notifications/devices/${id}/test`, {
      cookie: admin,
      body: {},
    })
    expect(res.json).toEqual({ ok: true })
    expect(ctx.sent.at(-1)!.message).toMatchObject({
      title: "Уведомления работают",
      tag: "dues-test",
    })
    expect(ctx.sent).toHaveLength(before + 1)
  })

  it("stops on a device that signs out, not when a session merely ends", async () => {
    const other = await login("admin", "admin password 123")
    const id = (
      await call("/api/v1/me/notifications/devices", {
        cookie: other,
        body: browserSubscription(3),
      })
    ).json.id
    const ids = () =>
      call("/api/v1/me/notifications", { cookie: admin }).then((r) =>
        r.json.devices.map((d: { id: string }) => d.id)
      )
    expect(await ids()).toContain(id)
    await call("/api/auth/sign-out", { cookie: other, body: {} })
    expect(await ids()).not.toContain(id)
  })

  it("hands a browser over to whoever turns it on last", async () => {
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    await call("/api/invites/sign-up", {
      body: {
        token: invite.json.token,
        name: "Bob",
        username: "bob",
        password: "bob password 1234",
      },
    })
    const bob = await login("bob", "bob password 1234")
    const shared = browserSubscription(4)
    await call("/api/v1/me/notifications/devices", {
      cookie: admin,
      body: shared,
    })
    await call("/api/v1/me/notifications/devices", {
      cookie: bob,
      body: shared,
    })
    const mine = (await call("/api/v1/me/notifications", { cookie: admin }))
      .json
    const his = (await call("/api/v1/me/notifications", { cookie: bob })).json
    expect(his.devices).toHaveLength(1)
    expect(mine.devices.map((d: { id: string }) => d.id)).not.toContain(
      his.devices[0].id
    )
  })

  it("keeps a time zone the person chose", async () => {
    const bob = await login("bob", "bob password 1234")
    await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie: bob,
      body: { timeZone: "Asia/Tokyo" },
    })
    for (const { id } of (
      await call("/api/v1/me/notifications", { cookie: bob })
    ).json.devices)
      await call(`/api/v1/me/notifications/devices/${id}`, {
        method: "DELETE",
        cookie: bob,
      })
    await call("/api/v1/me/notifications/devices", {
      cookie: bob,
      body: { ...browserSubscription(10), timeZone: "Europe/Lisbon" },
    })
    expect(
      (await call("/api/v1/me/notifications", { cookie: bob })).json.prefs
    ).toMatchObject({ timeZone: "Asia/Tokyo", timeZoneAuto: false })
    for (const zone of ["+00:01", "-05:00", "\u221223:59", "Mars/Olympus"])
      expect(
        (
          await call("/api/v1/me/notifications", {
            method: "PATCH",
            cookie: bob,
            body: { timeZone: zone },
          })
        ).status
      ).toBe(400)
  })

  it("follows the device the app was last opened on, until a zone is picked", async () => {
    const bob = await login("bob", "bob password 1234")
    const zone = async () =>
      (await call("/api/v1/me/notifications", { cookie: bob })).json.prefs
    const back = await call("/api/v1/me/notifications", {
      method: "PATCH",
      cookie: bob,
      body: { timeZoneAuto: true, timeZone: "Europe/Lisbon" },
    })
    expect(back.json).toMatchObject({
      timeZone: "Europe/Lisbon",
      timeZoneAuto: true,
    })
    // The app starts on a phone that travelled.
    const sub = browserSubscription(10)
    await call("/api/v1/me/notifications/devices", {
      cookie: bob,
      body: { ...sub, refresh: true, timeZone: "America/New_York" },
    })
    expect(await zone()).toMatchObject({
      timeZone: "America/New_York",
      timeZoneAuto: true,
    })
    // A zone this server does not take changes nothing and refuses nothing.
    for (const odd of ["Etc/Unknown", "\u221223:59"]) {
      const res = await call("/api/v1/me/notifications/devices", {
        cookie: bob,
        body: { ...sub, refresh: true, timeZone: odd },
      })
      expect(res.status).toBe(200)
    }
    expect((await zone()).timeZone).toBe("America/New_York")
  })

  it("stops when an admin's reset link signs every session out", async () => {
    const bob = await login("bob", "bob password 1234")
    const bobId = (await call("/api/v1/me", { cookie: bob })).json.user.id
    await call("/api/v1/me/notifications/devices", {
      cookie: bob,
      body: browserSubscription(11),
    })
    const reset = (
      await call(`/api/v1/admin/users/${bobId}/reset`, {
        cookie: admin,
        body: {},
      })
    ).json
    await call("/api/invites/reset", {
      body: { token: reset.token, password: "bob password 5678" },
    })
    const again = await login("bob", "bob password 5678")
    expect(
      (await call("/api/v1/me/notifications", { cookie: again })).json.devices
    ).toEqual([])
  })

  describe("when the account is secured", () => {
    const password = "secured password 1"
    let n = 100

    /**
     * Someone with this device signed in, a browser on another session that
     * is still signed in, and the browsers a previous holder of the account
     * left behind where no session hook sees them end: one whose session
     * expired, one whose session was already cleaned up, and one turned on
     * before devices recorded their session.
     */
    async function account(username: string) {
      const invite = await call("/api/v1/admin/invites", {
        cookie: admin,
        body: { days: 1 },
      })
      await call("/api/invites/sign-up", {
        body: { token: invite.json.token, name: username, username, password },
      })
      const here = await login(username, password)
      const userId = (await call("/api/v1/me", { cookie: here })).json.user.id
      const mine = (
        await call("/api/v1/me/notifications/devices", {
          cookie: here,
          body: browserSubscription(++n),
        })
      ).json.id as string
      const elsewhere = await login(username, password)
      await call("/api/v1/me/notifications/devices", {
        cookie: elsewhere,
        body: browserSubscription(++n),
      })
      const expired = await login(username, password)
      const stale = (
        await call("/api/v1/me/notifications/devices", {
          cookie: expired,
          body: browserSubscription(++n),
        })
      ).json.id as string
      ctx.server.sqlite
        .prepare(
          `update auth_sessions set "expiresAt" = ? where id = (select session_id from push_devices where id = ?)`
        )
        .run(new Date(Date.now() - 60_000).toISOString(), stale)
      const add = ctx.server.sqlite.prepare(
        "insert into push_devices (id, user_id, session_id, endpoint, p256dh, auth) values (?, ?, ?, ?, 'k', 'a')"
      )
      add.run(
        `${username}-gone`,
        userId,
        "gone",
        `https://push.example.com/${username}-gone`
      )
      add.run(
        `${username}-old`,
        userId,
        null,
        `https://push.example.com/${username}-old`
      )
      expect(devices(userId)).toHaveLength(5)
      return { here, userId, mine, stale }
    }

    const devices = (userId: string) =>
      ctx.server.sqlite
        .prepare(
          "select id, session_id as sessionId from push_devices where user_id = ?"
        )
        .all(userId) as { id: string; sessionId: string | null }[]

    it("stops on every device when the operator resets the password", async () => {
      const { userId } = await account("carol")
      // The CLI is a separate process on the same data directory.
      execFileSync(
        process.execPath,
        [
          join(process.cwd(), "node_modules/tsx/dist/cli.mjs"),
          join(process.cwd(), "server/cli.ts"),
          "reset-password",
          "carol",
        ],
        {
          input: "carol password 5678\n",
          env: {
            ...process.env,
            DUES_DATA_DIR: dir,
            DUES_AUTH_SECRET: SECRET,
            DUES_FX_SYNC: "0",
            DUES_FETCH_ICONS: "0",
          },
          stdio: ["pipe", "ignore", "pipe"],
        }
      )
      expect(devices(userId)).toEqual([])
    }, 30_000)

    it("stops on every device when this one signs out everywhere", async () => {
      const { here, userId } = await account("dave")
      // Someone else's browsers, which this must leave alone.
      await account("dave-neighbour")
      const others = () =>
        ctx.server.sqlite
          .prepare("select id from push_devices where user_id != ?")
          .all(userId)
      const before = others()
      expect(before.length).toBeGreaterThan(0)
      const res = await call("/api/auth/revoke-sessions", {
        cookie: here,
        body: {},
      })
      expect(res.status).toBe(200)
      expect(devices(userId)).toEqual([])
      // Nobody else's browsers.
      expect(others()).toEqual(before)
    })

    it("keeps only this device when it signs out everywhere else", async () => {
      const { here, userId, mine } = await account("erin")
      const res = await call("/api/auth/revoke-other-sessions", {
        cookie: here,
        body: {},
      })
      expect(res.status).toBe(200)
      expect(devices(userId).map((d) => d.id)).toEqual([mine])
      expect(
        (await call("/api/v1/me/notifications", { cookie: here })).json.devices
      ).toMatchObject([{ id: mine }])
    })

    it("keeps only this device through a password change that signs out elsewhere", async () => {
      const { here, userId, mine } = await account("frank")
      // Changing only the password signs nobody out.
      const only = await call("/api/auth/change-password", {
        cookie: here,
        body: { currentPassword: password, newPassword: "frank password 2" },
      })
      expect(only.status).toBe(200)
      expect(devices(userId)).toHaveLength(5)
      const res = await call("/api/auth/change-password", {
        cookie: here,
        body: {
          currentPassword: "frank password 2",
          newPassword: "frank password 3",
          revokeOtherSessions: true,
        },
      })
      expect(res.status).toBe(200)
      const fresh = cookieOf(res.headers)
      const session = ctx.server.sqlite
        .prepare('select id from auth_sessions where "userId" = ?')
        .all(userId) as { id: string }[]
      expect(session).toHaveLength(1)
      expect(devices(userId)).toEqual([{ id: mine, sessionId: session[0].id }])
      expect(
        (await call("/api/v1/me/notifications", { cookie: fresh })).json.devices
      ).toMatchObject([{ id: mine }])
      // The device follows its new session: signing out stops it.
      await call("/api/auth/sign-out", { cookie: fresh, body: {} })
      expect(devices(userId)).toEqual([])
    })

    it("keeps no device for a session that ended in the meantime", async () => {
      const { userId, mine } = await account("grace")
      const session = devices(userId).find((d) => d.id === mine)!.sessionId!
      ctx.server.control.secureDelivery(userId, {
        token: "a token that is gone",
        replaced: session,
      })
      expect(devices(userId)).toEqual([])
      const other = await account("heidi")
      ctx.server.control.secureDelivery(other.userId, { session: "gone" })
      expect(devices(other.userId)).toEqual([])
    })

    it("moves this browser to the new session, unless it was removed meanwhile", async () => {
      /** A password change from `here`, Better Auth's part already done. */
      const change = async (username: string) => {
        const { here, userId, mine } = await account(username)
        const session = devices(userId).find((d) => d.id === mine)!.sessionId!
        await login(username, password)
        const { token } = ctx.server.sqlite
          .prepare(
            'select token from auth_sessions where "userId" = ? order by "createdAt" desc limit 1'
          )
          .get(userId) as { token: string }
        const next = ctx.server.sqlite
          .prepare("select id from auth_sessions where token = ?")
          .get(token) as { id: string }
        const secure = () =>
          ctx.server.control.secureDelivery(userId, {
            token,
            replaced: session,
          })
        return { here, userId, mine, next: next.id, secure }
      }
      // Its session expired during the change, or the hook left it anyway.
      const judy = await change("judy")
      judy.secure()
      expect(devices(judy.userId)).toEqual([
        { id: judy.mine, sessionId: judy.next },
      ])
      // Removed from this device while the passwords were being checked.
      const liam = await change("liam")
      const removed = await call(
        `/api/v1/me/notifications/devices/${liam.mine}`,
        { method: "DELETE", cookie: liam.here }
      )
      expect(removed.status).toBe(204)
      liam.secure()
      expect(devices(liam.userId)).toEqual([])
    })

    it("still stops every other browser when securing fails once", async () => {
      const { here, userId } = await account("kate")
      const secure = vi
        .spyOn(ctx.server.control, "secureDelivery")
        .mockImplementationOnce(() => {
          throw new Error("database is locked")
        })
      const res = await call("/api/auth/revoke-other-sessions", {
        cookie: here,
        body: {},
      })
      secure.mockRestore()
      expect(res.status).toBe(200)
      // Failing closed: this browser goes too, and turns back on.
      expect(devices(userId)).toEqual([])
    })

    it("leaves a previous holder no browser even when securing never finishes", async () => {
      const { here, userId, mine } = await account("mona")
      const secure = vi
        .spyOn(ctx.server.control, "secureDelivery")
        .mockImplementation(() => {
          throw new Error("disk I/O error")
        })
      const res = await call("/api/auth/revoke-other-sessions", {
        cookie: here,
        body: {},
      })
      secure.mockRestore()
      expect(res.status).toBe(500)
      expect(devices(userId).map((d) => d.id)).toEqual([mine])
    })

    it("stops the browsers of every session it ends, expired or not", async () => {
      const { here, userId, stale } = await account("olga")
      // As if that session expired only after the browsers were checked,
      // and securing never finished.
      const checked = vi
        .spyOn(ctx.server.control, "stopBrowsers")
        .mockImplementation(() => {})
      const secure = vi
        .spyOn(ctx.server.control, "secureDelivery")
        .mockImplementation(() => {
          throw new Error("disk I/O error")
        })
      const res = await call("/api/auth/revoke-sessions", {
        cookie: here,
        body: {},
      })
      checked.mockRestore()
      secure.mockRestore()
      expect(res.status).toBe(500)
      expect(devices(userId).map((d) => d.id)).not.toContain(stale)
    })

    it("changes nothing when the current password is wrong", async () => {
      const { here, userId } = await account("pia")
      const before = devices(userId)
      const res = await call("/api/auth/change-password", {
        cookie: here,
        body: {
          currentPassword: "not the password 1",
          newPassword: "pia password 2",
          revokeOtherSessions: true,
        },
      })
      expect(res.status).toBe(400)
      expect(devices(userId)).toEqual(before)
    })

    it("changes nothing when its own session expires on the way", async () => {
      const { here, userId, mine } = await account("quinn")
      const before = devices(userId)
      const session = before.find((d) => d.id === mine)!.sessionId!
      const { auth } = ctx.server
      const original = auth.api.getSession.bind(auth.api)
      const checked = vi
        .spyOn(auth.api, "getSession")
        .mockImplementationOnce(async (...args) => {
          const found = await original(...args)
          // Live for Dues, expired by the time Better Auth looks.
          ctx.server.sqlite
            .prepare(`update auth_sessions set "expiresAt" = ? where id = ?`)
            .run(new Date(Date.now() - 1000).toISOString(), session)
          return found
        })
      const res = await call("/api/auth/revoke-sessions", {
        cookie: here,
        body: {},
      })
      checked.mockRestore()
      expect(res.status).toBe(401)
      expect(devices(userId)).toEqual(before)
    })

    it("stops stranded browsers when nobody else was signed in", async () => {
      const { here, userId, mine } = await account("rosa")
      await call("/api/auth/revoke-other-sessions", { cookie: here, body: {} })
      const add = ctx.server.sqlite.prepare(
        "insert into push_devices (id, user_id, session_id, endpoint, p256dh, auth) values (?, ?, ?, ?, 'k', 'a')"
      )
      add.run("rosa-gone-2", userId, "gone", "https://push.example.com/rosa-2")
      add.run("rosa-old-2", userId, null, "https://push.example.com/rosa-3")
      const secure = vi
        .spyOn(ctx.server.control, "secureDelivery")
        .mockImplementation(() => {
          throw new Error("disk I/O error")
        })
      const res = await call("/api/auth/revoke-other-sessions", {
        cookie: here,
        body: {},
      })
      secure.mockRestore()
      expect(res.status).toBe(500)
      expect(devices(userId).map((d) => d.id)).toEqual([mine])
    })

    it("leaves the browser a password change moves, even once expired", async () => {
      const { userId, mine, stale } = await account("sara")
      const session = devices(userId).find((d) => d.id === mine)!.sessionId!
      ctx.server.sqlite
        .prepare(`update auth_sessions set "expiresAt" = ? where id = ?`)
        .run(new Date(Date.now() - 1000).toISOString(), session)
      ctx.server.control.stopBrowsers(userId, session)
      const left = devices(userId).map((d) => d.id)
      expect(left).toContain(mine)
      expect(left).not.toContain(stale)
    })

    it("stops the browsers before any session ends", async () => {
      const { here, userId, mine } = await account("tara")
      const { control } = ctx.server
      const stop = control.stopBrowsers.bind(control)
      const sessions = () =>
        (
          ctx.server.sqlite
            .prepare(
              'select count(*) as n from auth_sessions where "userId" = ?'
            )
            .get(userId) as { n: number }
        ).n
      const sessionsBefore = sessions()
      let sessionsThen = 0
      const spy = vi
        .spyOn(control, "stopBrowsers")
        .mockImplementation((...args) => {
          // The first call; the cleanup after the answer calls it again.
          sessionsThen ||= sessions()
          stop(...args)
        })
      const res = await call("/api/auth/change-password", {
        cookie: here,
        body: {
          currentPassword: password,
          newPassword: "tara password 2",
          revokeOtherSessions: true,
        },
      })
      spy.mockRestore()
      expect(res.status).toBe(200)
      // Every session was still there; the browsers already were not.
      expect(sessionsThen).toBe(sessionsBefore)
      expect(sessionsBefore).toBeGreaterThan(1)
      expect(devices(userId).map((d) => d.id)).toEqual([mine])
    })

    it("still secures when stopping the browsers fails once", async () => {
      const { here, userId, mine } = await account("uma")
      await call("/api/auth/revoke-other-sessions", { cookie: here, body: {} })
      ctx.server.sqlite
        .prepare(
          "insert into push_devices (id, user_id, session_id, endpoint, p256dh, auth) values ('uma-old-2', ?, null, 'https://push.example.com/uma-2', 'k', 'a')"
        )
        .run(userId)
      const stop = vi
        .spyOn(ctx.server.control, "stopBrowsers")
        .mockImplementationOnce(() => {
          throw new Error("database is locked")
        })
      const res = await call("/api/auth/revoke-other-sessions", {
        cookie: here,
        body: {},
      })
      stop.mockRestore()
      expect(res.status).toBe(200)
      expect(devices(userId).map((d) => d.id)).toEqual([mine])
    })

    it("still stops the browsers when its session expires once accepted", async () => {
      const { here, userId, mine } = await account("vera")
      const session = devices(userId).find((d) => d.id === mine)!.sessionId!
      // Only this session is left, and it expires while the password is
      // checked: after Better Auth accepted the request.
      ctx.server.sqlite
        .prepare('delete from auth_sessions where "userId" = ? and id != ?')
        .run(userId, session)
      const { password: hashing } = await ctx.server.auth.$context
      const verify = hashing.verify.bind(hashing)
      const checked = vi
        .spyOn(hashing, "verify")
        .mockImplementationOnce(async (input) => {
          ctx.server.sqlite
            .prepare(`update auth_sessions set "expiresAt" = ? where id = ?`)
            .run(new Date(Date.now() - 1000).toISOString(), session)
          return verify(input)
        })
      const { control } = ctx.server
      const stop = control.stopBrowsers.bind(control)
      let sessionThen: boolean | undefined
      const stopping = vi
        .spyOn(control, "stopBrowsers")
        .mockImplementation((...args) => {
          sessionThen ??= !!ctx.server.sqlite
            .prepare("select 1 from auth_sessions where id = ?")
            .get(session)
          stop(...args)
        })
      const res = await call("/api/auth/change-password", {
        cookie: here,
        body: {
          currentPassword: password,
          newPassword: "vera password 2",
          revokeOtherSessions: true,
        },
      })
      checked.mockRestore()
      stopping.mockRestore()
      expect(res.status).toBe(200)
      expect(sessionThen).toBe(true)
      expect(devices(userId).map((d) => d.id)).toEqual([mine])
    })

    it("keeps what came after a reset that won over a password change", async () => {
      const { here, userId } = await account("rhea")
      let resume!: () => void
      const canResume = new Promise<void>((resolve) => (resume = resolve))
      let verified!: () => void
      const didVerify = new Promise<void>((resolve) => (verified = resolve))
      verification.afterMatch = async (checked) => {
        if (checked !== password) return
        verification.afterMatch = undefined
        verified()
        await canResume
      }
      const control = ctx.server.control
      const stop = control.stopBrowsers.bind(control)
      const stops: { inTransaction: boolean }[] = []
      const stopping = vi
        .spyOn(control, "stopBrowsers")
        .mockImplementation((...args) => {
          stops.push({ inTransaction: ctx.server.sqlite.inTransaction })
          stop(...args)
        })
      const pending = call("/api/auth/change-password", {
        cookie: here,
        body: {
          currentPassword: password,
          newPassword: "rhea password 2",
          revokeOtherSessions: true,
        },
      })
      // Awaited below, unless an assertion fails first.
      pending.catch(() => {})
      let after: string | undefined
      let fresh: string | undefined
      try {
        await Promise.race([
          didVerify,
          pending.then(() => {
            throw new Error("The change did not wait after the password check")
          }),
        ])
        await control.resetPassword(userId, "rhea password 3")
        // Signed in again with the reset's password, a browser turned on.
        after = await login("rhea", "rhea password 3")
        fresh = (
          await call("/api/v1/me/notifications/devices", {
            cookie: after,
            body: browserSubscription(++n),
          })
        ).json.id as string
        stops.length = 0
      } finally {
        verification.afterMatch = undefined
        resume()
      }
      const stale = await pending
      stopping.mockRestore()
      expect(stale.status).toBe(401)
      expect(stale.headers.getSetCookie()).toEqual([])
      // The losing change got as far as stopping browsers, in Better Auth's
      // transaction, and that went back with it.
      expect(stops).toEqual([{ inTransaction: true }])
      expect(devices(userId).map((d) => d.id)).toEqual([fresh])
      expect((await call("/api/v1/me", { cookie: after })).status).toBe(200)
    })

    it("resets from the CLI only once the new password is hashed", async () => {
      const { userId } = await account("wren")
      const { password: hashing } = await ctx.server.auth.$context
      const hash = hashing.hash.bind(hashing)
      let whileHashing: number | undefined
      const spy = vi
        .spyOn(hashing, "hash")
        .mockImplementationOnce(async (p) => {
          const done = await hash(p)
          // The slow part is over and nothing has changed yet.
          whileHashing = devices(userId).length
          return done
        })
      try {
        await ctx.server.control.resetPassword(userId, "wren password 2")
      } finally {
        spy.mockRestore()
      }
      expect(whileHashing).toBeGreaterThan(0)
      expect(devices(userId)).toEqual([])
    })

    it("changes nothing for a request from another origin", async () => {
      const { here, userId } = await account("nina")
      const before = devices(userId)
      const res = await ctx.app.request("/api/auth/revoke-other-sessions", {
        method: "POST",
        headers: {
          origin: "https://elsewhere.example.com",
          cookie: here,
          "content-type": "application/json",
        },
        body: "{}",
      })
      expect(res.status).toBe(403)
      expect(devices(userId)).toEqual(before)
    })

    it("does not report a browser on that was turned off on the way", async () => {
      const { userId, mine } = await account("xena")
      const row = devices(userId).find((d) => d.id === mine)!
      const sub = browserSubscription(++n)
      const device = {
        userId,
        sessionId: row.sessionId,
        subscription: {
          endpoint: sub.endpoint,
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
        },
        userAgent: null,
        client: null,
      }
      // Looked up, then removed (a sweep, or signed out) before the update.
      ctx.server.sqlite
        .prepare("delete from push_devices where id = ?")
        .run(mine)
      const { NotFoundError } = await import("../server/store")
      expect(() => ctx.server.notifications.updateDevice(mine, device)).toThrow(
        NotFoundError
      )
      expect(devices(userId).map((d) => d.id)).not.toContain(mine)
      // Nor someone else's row, by its id.
      const other = await account("yuri")
      const theirs = devices(other.userId)
      expect(() =>
        ctx.server.notifications.updateDevice(other.mine, device)
      ).toThrow(NotFoundError)
      expect(devices(other.userId)).toEqual(theirs)
      // Still on under another row of this person's: that one is kept.
      ctx.server.sqlite
        .prepare(
          "insert into push_devices (id, user_id, session_id, endpoint, p256dh, auth) values ('xena-twin', ?, ?, ?, 'k', 'a')"
        )
        .run(userId, row.sessionId, sub.endpoint)
      expect(ctx.server.notifications.updateDevice(mine, device)).toBe(
        "xena-twin"
      )
    })

    it("keeps a refreshed browser on when only its current address is known", async () => {
      const { here, userId, mine } = await account("zola")
      const { endpoint } = ctx.server.sqlite
        .prepare("select endpoint from push_devices where id = ?")
        .get(mine) as { endpoint: string }
      const keys = browserSubscription(++n).keys
      // The id and the address the app remembers are gone; the browser's
      // current address is still on.
      const res = await call("/api/v1/me/notifications/devices", {
        cookie: here,
        body: {
          endpoint,
          keys,
          refresh: true,
          deviceId: "00000000-0000-4000-8000-000000000000",
          replaces: "https://push.example.com/send/forgotten",
        },
      })
      expect(res.status).toBe(200)
      expect(res.json.id).toBe(mine)
      // That row took the new keys, and no other row appeared.
      expect(
        ctx.server.sqlite
          .prepare("select p256dh, auth from push_devices where id = ?")
          .get(mine)
      ).toEqual({ p256dh: keys.p256dh, auth: keys.auth })
      expect(
        ctx.server.sqlite
          .prepare("select count(*) as n from push_devices where endpoint = ?")
          .get(endpoint)
      ).toEqual({ n: 1 })
      expect(devices(userId)).toHaveLength(5)
    })

    it("turns no browser on for a session that ended on the way", async () => {
      const { here, userId, mine, stale } = await account("ivan")
      const session = devices(userId).find((d) => d.id === mine)!.sessionId!
      const { SignedOutError } = await import("../server/notifications")
      const sub = browserSubscription(++n)
      const device = {
        userId,
        sessionId: session,
        subscription: {
          endpoint: sub.endpoint,
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
        },
        userAgent: null,
        client: null,
      }
      // A session that expired on the way counts as ended, on file or not.
      const expired = devices(userId).find((d) => d.id === stale)!.sessionId!
      expect(() =>
        ctx.server.notifications.saveDevice({ ...device, sessionId: expired })
      ).toThrow(SignedOutError)
      // The request passed the session check, then the account was secured.
      await call("/api/auth/revoke-sessions", { cookie: here, body: {} })
      expect(() => ctx.server.notifications.saveDevice(device)).toThrow(
        SignedOutError
      )
      ctx.server.sqlite
        .prepare(
          "insert into push_devices (id, user_id, session_id, endpoint, p256dh, auth) values ('ivan-kept', ?, ?, 'https://push.example.com/ivan-kept', 'k', 'a')"
        )
        .run(userId, session)
      expect(() =>
        ctx.server.notifications.updateDevice("ivan-kept", device)
      ).toThrow(SignedOutError)
      expect(devices(userId)).toEqual([{ id: "ivan-kept", sessionId: session }])
    })
  })

  it("leaves viewers out unless they choose, and only their workspaces", async () => {
    const link = await call(`/api/v1/workspaces/${ws}/invites`, {
      cookie: admin,
      body: { role: "viewer" },
    })
    const bob = await login("bob", "bob password 5678")
    await call("/api/invites/accept", {
      cookie: bob,
      body: { token: link.json.token },
    })
    const choices = (await call("/api/v1/me/notifications", { cookie: bob }))
      .json.workspaces
    expect(choices.find((w: { id: string }) => w.id === ws)).toMatchObject({
      role: "viewer",
      enabled: false,
    })
    expect(
      (
        await call(`/api/v1/me/notifications/workspaces/${ws}`, {
          method: "PUT",
          cookie: bob,
          body: { enabled: true },
        })
      ).status
    ).toBe(204)
    const stranger = (await call("/api/v1/me", { cookie: admin })).json
      .workspaces
    expect(
      (
        await call(
          `/api/v1/me/notifications/workspaces/${"00000000-0000-4000-8000-000000000000"}`,
          { method: "PUT", cookie: bob, body: { enabled: true } }
        )
      ).status
    ).toBe(404)
    expect(stranger).toHaveLength(1)
  })

  it("is out of reach of automation tokens", async () => {
    const token = (
      await call("/api/v1/tokens", {
        cookie: admin,
        workspace: ws,
        body: { name: "bot", scopes: ["read"] },
      })
    ).json.token
    const res = await ctx.app.request("/api/v1/me/notifications", {
      headers: { authorization: `Bearer ${token}` },
    })
    expect(res.status).toBe(403)
  })
})

describe("push device limits", () => {
  const path = "/api/v1/me/notifications/devices"
  const day = today("UTC")
  const setup = {
    token: "setup-token",
    name: "Admin",
    username: "admin",
    password: "admin password 123",
    reportingCurrency: "USD",
    timeZone: "UTC",
  }
  let ctx: Awaited<ReturnType<typeof start>>
  let call: ReturnType<typeof client>
  let admin: string
  let pause: Promise<void> | undefined
  let pushResult: PushResult

  const login = async (username: string, password: string) => {
    const res = await call("/api/session/password", {
      body: { login: username, password },
    })
    expect(res.status).toBe(200)
    return cookieOf(res.headers)
  }
  const register = (body: object, cookie = admin) =>
    call(path, { cookie, body })
  const remove = (id: string) =>
    call(`${path}/${id}`, { cookie: admin, method: "DELETE" })
  const list = (cookie = admin) =>
    call("/api/v1/me/notifications", { cookie }).then((r) => r.json.devices)

  beforeEach(async () => {
    pause = undefined
    pushResult = { ok: true }
    ctx = await start(mkdtempSync(join(tmpdir(), "dues-notify-limits-")), {
      send: async () => {
        await pause
        return pushResult
      },
    })
    call = client(ctx.app)
    expect((await call("/api/setup", { body: setup })).status).toBe(200)
    admin = await login(setup.username, setup.password)
    expect(admin).toBeTruthy()
  })

  afterEach(() => ctx?.server.close())

  it("only admits 20 devices but allows renewal and frees a slot on deletion", async () => {
    const sub = browserSubscription(0)
    const first = await register(sub)
    expect(first.status).toBe(200)
    const { id } = first.json
    for (let i = 1; i < 19; i++)
      expect((await register(browserSubscription(i))).status).toBe(200)

    const last = await Promise.all([
      register(browserSubscription(19)),
      register(browserSubscription(20)),
    ])
    expect(last.map((r) => r.status).sort()).toEqual([200, 400])
    expect(last.find((r) => r.status === 400)?.json).toEqual({
      error: "At most 20 push devices. Remove a device to add another.",
    })

    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    const member = { username: "member", password: "member password 123" }
    await call("/api/invites/sign-up", {
      body: { ...member, name: "Member", token: invite.json.token },
    })
    const other = await login(member.username, member.password)
    expect(other).toBeTruthy()
    const shared = browserSubscription(21)
    const owned = await register(shared, other)
    expect(owned.status).toBe(200)
    // A failed takeover does not delete the previous owner's subscription.
    expect((await register(shared)).status).toBe(400)
    expect(await list(other)).toEqual([
      expect.objectContaining({ id: owned.json.id }),
    ])

    const userId = (await call("/api/v1/me", { cookie: admin })).json.user.id
    const saved = () => ctx.server.notifications.subscription(userId, id)
    const keys = browserSubscription(22).keys
    expect((await register({ ...sub, keys })).json).toEqual({ id })
    expect(saved()).toMatchObject({ endpoint: sub.endpoint, ...keys })
    const rotated = browserSubscription(23)
    expect(
      (await register({ ...rotated, refresh: true, replaces: sub.endpoint }))
        .json
    ).toEqual({ id })
    expect(saved()).toMatchObject({
      endpoint: rotated.endpoint,
      ...rotated.keys,
    })
    expect(await list()).toHaveLength(20)

    expect((await remove(id)).status).toBe(204)
    expect((await register(shared)).status).toBe(200)
    expect(await list()).toHaveLength(20)
    expect(await list(other)).toEqual([])
  })

  it("limits registration and test pushes per person across sessions and IPs", async () => {
    const secondSession = await login(setup.username, setup.password)
    expect(secondSession).toBeTruthy()
    const sub = browserSubscription(0)
    let id = ""
    // The client helper uses a different IP on each request.
    for (let i = 0; i < 60; i++) {
      const res = await register(sub, i % 2 ? admin : secondSession)
      expect(res.status).toBe(200)
      id = res.json.id
    }
    expect(await register(sub, secondSession)).toMatchObject({
      status: 429,
      json: { error: "Too many attempts, wait a minute" },
    })

    const test = (cookie: string) =>
      call(`${path}/${id}/test`, { cookie, body: {} })
    for (let i = 0; i < 6; i++)
      expect((await test(i % 2 ? admin : secondSession)).status).toBe(200)
    expect((await test(admin)).status).toBe(429)
    expect(ctx.sent).toHaveLength(6)

    expect((await remove(id)).status).toBe(204)
    for (let i = 0; i < 59; i++) expect((await remove(id)).status).toBe(404)
    expect((await remove(id)).status).toBe(429)
  })

  it("answers an expired session before the device cap", async () => {
    const sub = browserSubscription(0)
    const first = await register(sub)
    expect(first.status).toBe(200)
    for (let i = 1; i < 20; i++)
      expect((await register(browserSubscription(i))).status).toBe(200)
    const userId = (await call("/api/v1/me", { cookie: admin })).json.user.id
    const sessionId = (
      ctx.server.sqlite
        .prepare(
          'select id from auth_sessions where "userId" = ? order by "createdAt" desc limit 1'
        )
        .get(userId) as { id: string }
    ).id
    // The session expires after the request was let in; its row is still
    // there, as Better Auth removes expired rows lazily.
    const { expiresAt } = ctx.server.sqlite
      .prepare('select "expiresAt" from auth_sessions where id = ?')
      .get(sessionId) as { expiresAt: string | number }
    const past = Date.now() - 60_000
    ctx.server.sqlite
      .prepare('update auth_sessions set "expiresAt" = ? where id = ?')
      .run(
        typeof expiresAt === "number" ? past : new Date(past).toISOString(),
        sessionId
      )
    const { Hono } = await import("hono")
    const { notificationsApi } = await import("../server/notifications-api")
    const bare = new Hono<PeopleEnv>()
    bare.use("*", async (c, next) => {
      c.set("userId", userId)
      c.set("sessionId", sessionId)
      await next()
    })
    bare.route(
      "/",
      notificationsApi(ctx.server.control, {
        notifications: ctx.server.notifications,
        notifier: ctx.notifier,
        publicKey: ctx.vapid.publicKey,
        channels: null,
      })
    )
    const post = (body: object) =>
      bare.request("/devices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    const devices = () => ctx.server.notifications.subscriptionsOf(userId)
    const before = devices()
    const prefs = ctx.server.notifications.prefs(userId)

    const added = await post({
      ...browserSubscription(20),
      timeZone: "Asia/Tokyo",
    })
    expect(added.status).toBe(401)
    // A refresh for a browser that is gone meanwhile: signed out, not off.
    ctx.server.notifications.removeDevice(userId, first.json.id)
    const refreshed = await post({
      ...browserSubscription(21),
      refresh: true,
      deviceId: first.json.id,
      replaces: sub.endpoint,
      timeZone: "Asia/Tokyo",
    })
    expect(refreshed.status).toBe(401)
    expect(devices()).toEqual(before.filter((d) => d.id !== first.json.id))
    expect(ctx.server.notifications.prefs(userId)).toEqual(prefs)
  })

  async function registerDevices(cookie = admin) {
    const registered = []
    for (let i = 0; i < 6; i++) {
      const sub = browserSubscription(i)
      const res = await register(sub, cookie)
      expect(res.status).toBe(200)
      registered.push({ id: res.json.id as string, endpoint: sub.endpoint })
    }
    return registered
  }

  async function whileSending(
    change: () => void | Promise<void>,
    time = "09:00:00.000Z"
  ) {
    await addRenewal(call, admin, "Claude", day)
    const { promise, resolve } = Promise.withResolvers<void>()
    pause = promise
    ctx.at(`${day}T${time}`)
    const delivery = ctx.notifier.tick()
    try {
      expect(ctx.sent).toHaveLength(4)
      expect(ctx.sent[0].message.body).toContain("$20")
      await change()
    } finally {
      resolve()
      await delivery
    }
  }

  it("bounds a digest's push fan-out and skips a device removed while queued", async () => {
    const registered = await registerDevices()
    let removed: (typeof registered)[number] | undefined
    await whileSending(async () => {
      removed = registered.find(
        ({ endpoint }) => !ctx.sent.some(({ to }) => to.endpoint === endpoint)
      )
      expect(removed).toBeDefined()
      expect((await remove(removed!.id)).status).toBe(204)
    })

    expect(ctx.sent.map(({ to }) => to.endpoint)).toEqual(
      expect.arrayContaining(
        registered.filter((d) => d !== removed).map((d) => d.endpoint)
      )
    )
    expect(ctx.sent).toHaveLength(5)
  })

  it("does not send a queued digest after workspace access is revoked", async () => {
    const ws = (await call("/api/v1/me", { cookie: admin })).json.workspaces[0]
      .id
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    const member = { username: "member", password: "member password 123" }
    await call("/api/invites/sign-up", {
      body: { ...member, name: "Member", token: invite.json.token },
    })
    const cookie = await login(member.username, member.password)
    const userId = (await call("/api/v1/me", { cookie })).json.user.id
    const link = await call(`/api/v1/workspaces/${ws}/invites`, {
      cookie: admin,
      body: { role: "editor" },
    })
    expect(
      (
        await call("/api/invites/accept", {
          cookie,
          body: { token: link.json.token },
        })
      ).status
    ).toBe(200)
    await registerDevices(cookie)

    await whileSending(async () => {
      expect(
        (
          await call(`/api/v1/workspaces/${ws}/members/${userId}`, {
            cookie: admin,
            method: "DELETE",
          })
        ).status
      ).toBe(204)
    })

    expect(await list(cookie)).toHaveLength(6)
    expect(ctx.sent).toHaveLength(4)
  })

  it("stops queued pushes with details and rebuilds an undelivered digest", async () => {
    await registerDevices()
    await whileSending(async () => {
      pushResult = { ok: false, gone: false, error: "503" }
      expect(
        await call("/api/v1/me/notifications", {
          cookie: admin,
          method: "PATCH",
          body: { details: false },
        })
      ).toMatchObject({ status: 200, json: { details: false } })
    })

    expect(ctx.sent).toHaveLength(4)

    // The old snapshot never made it out. Rebuild it with the current
    // settings on the next pass without waiting for the send backoff.
    pushResult = { ok: true }
    await ctx.notifier.tick()
    expect(ctx.sent).toHaveLength(10)
    for (const { message } of ctx.sent.slice(4)) {
      expect(message.title).not.toContain("Claude")
      expect(message.body).not.toContain("$20")
    }
  })

  it("stops queued pushes when the recipient turns off a workspace's reminders", async () => {
    const ws = (await call("/api/v1/me", { cookie: admin })).json.workspaces[0]
      .id
    await registerDevices()
    await whileSending(async () => {
      expect(
        (
          await call(`/api/v1/me/notifications/workspaces/${ws}`, {
            cookie: admin,
            method: "PUT",
            body: { enabled: false },
          })
        ).status
      ).toBe(204)
    })

    expect(ctx.sent).toHaveLength(4)
  })

  it("does not start another queued push after the recipient's midnight", async () => {
    await registerDevices()
    const userId = (await call("/api/v1/me", { cookie: admin })).json.user.id
    ctx.server.notifications.setPrefs(userId, { hour: 23 })
    await whileSending(() => {
      ctx.at(`${addDays(day, 1)}T00:00:00.000Z`)
    }, "23:59:59.000Z")
    expect(ctx.sent).toHaveLength(4)
  })
})

describe("renewal reminders in the demo", () => {
  it("are not offered", async () => {
    const ctx = await start(mkdtempSync(join(tmpdir(), "dues-notify-demo-")), {
      demo: true,
    })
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
    expect(
      (
        await call("/api/v1/me/notifications/devices", {
          cookie,
          body: browserSubscription(9),
        })
      ).status
    ).toBe(403)
  })
})

describe("the digest window", () => {
  const at = (iso: string) => new Date(iso)
  const digestDay = (now: Date, prefs: { hour: number; timeZone: string }) =>
    digestSlot(now, prefs)?.day ?? null
  it("opens at the hour and closes three hours later", () => {
    const utc = { hour: 9, timeZone: "UTC" }
    expect(digestDay(at("2026-05-04T08:59:00Z"), utc)).toBeNull()
    expect(digestDay(at("2026-05-04T09:00:00Z"), utc)).toBe("2026-05-04")
    expect(digestDay(at("2026-05-04T11:59:00Z"), utc)).toBe("2026-05-04")
    expect(digestDay(at("2026-05-04T12:00:00Z"), utc)).toBeNull()
  })

  it("never carries a late evening digest past midnight", () => {
    const late = { hour: 23, timeZone: "UTC" }
    expect(digestDay(at("2026-05-04T23:30:00Z"), late)).toBe("2026-05-04")
    expect(digestDay(at("2026-05-05T00:30:00Z"), late)).toBeNull()
    expect(
      digestDay(at("2026-05-05T00:10:00Z"), { hour: 0, timeZone: "UTC" })
    ).toBe("2026-05-05")
  })

  it("starts the slot at the hour, however late it is caught up", () => {
    expect(
      digestSlot(at("2026-05-04T11:42:17.250Z"), {
        hour: 9,
        timeZone: "UTC",
      })?.start.toISOString()
    ).toBe("2026-05-04T09:00:00.000Z")
    // Half-hour zones: 09:00 in St. John's is 11:30 UTC.
    expect(
      digestSlot(at("2026-05-04T13:05:00Z"), {
        hour: 9,
        timeZone: "America/St_Johns",
      })?.start.toISOString()
    ).toBe("2026-05-04T11:30:00.000Z")
  })

  it("starts the slot when the hour really began, across clock changes", () => {
    const start = (iso: string, hour: number) =>
      digestSlot(at(iso), {
        hour,
        timeZone: "America/New_York",
      })?.start.toISOString()
    // 8 March 2026 skips 2:00-3:00: 1:00 EST began at 06:00 UTC, and a
    // 2:00 digest begins with 3:00 EDT.
    expect(start("2026-03-08T07:05:00Z", 1)).toBe("2026-03-08T06:00:00.000Z")
    expect(start("2026-03-08T07:05:00Z", 2)).toBe("2026-03-08T07:00:00.000Z")
    // 1 November 2026 repeats 1:00: the first 1:00 counts.
    expect(start("2026-11-01T07:30:00Z", 1)).toBe("2026-11-01T05:00:00.000Z")
    // Chatham goes back from 3:45 to 2:45 on 5 April 2026 and passes 3:00
    // twice; Troll goes back two hours, from 3:00 to 1:00, on 25 October.
    expect(
      digestSlot(at("2026-04-04T15:05:00Z"), {
        hour: 3,
        timeZone: "Pacific/Chatham",
      })?.start.toISOString()
    ).toBe("2026-04-04T13:15:00.000Z")
    expect(
      digestSlot(at("2026-10-25T02:30:00Z"), {
        hour: 2,
        timeZone: "Antarctica/Troll",
      })?.start.toISOString()
    ).toBe("2026-10-25T00:00:00.000Z")
  })

  it("follows the person's zone, daylight saving included", () => {
    const tokyo = { hour: 9, timeZone: "Asia/Tokyo" }
    expect(digestDay(at("2026-05-04T00:30:00Z"), tokyo)).toBe("2026-05-04")
    // New York skips 2:00 on 8 March 2026: the 2:00 digest goes at 3:00.
    const skipped = { hour: 2, timeZone: "America/New_York" }
    expect(digestDay(at("2026-03-08T07:05:00Z"), skipped)).toBe("2026-03-08")
  })
})

describe("sending", () => {
  it("never connects to private addresses", async () => {
    const { sendPush, loadVapid } = await import("../server/push")
    const vapid = loadVapid({
      dataDir: mkdtempSync(join(tmpdir(), "dues-vapid-")),
      baseUrl: "https://dues.example.com",
    })
    const sub = browserSubscription(5).keys
    const message = {
      title: "t",
      body: "b",
      url: "https://x.example/",
      tag: "t",
      lang: "en",
    }
    expect(
      await sendPush(
        vapid,
        { endpoint: "https://127.0.0.1:9/push", ...sub },
        message
      )
    ).toMatchObject({ ok: false, gone: true, error: /name a host/ })
    // A name that resolves to a private address is refused when connecting;
    // the reason goes to the log, not to whoever registered the address.
    const { logger } = await import("../server/logger")
    const log = vi.spyOn(logger, "info").mockImplementation(() => {})
    const local = await sendPush(
      vapid,
      { endpoint: "https://localhost/push", ...sub },
      message
    )
    expect(local).toEqual({
      ok: false,
      gone: false,
      error: "The push service could not be reached",
    })
    expect(JSON.stringify(log.mock.calls)).toMatch(/private network/)
    log.mockRestore()
  })
})
