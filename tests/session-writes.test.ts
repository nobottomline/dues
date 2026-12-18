import Database from "better-sqlite3"
import { generateKeyPairSync, randomBytes } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

// Writes from a request whose cookie session a reset ended while the body
// was still arriving, or a slow part of the request outlived it: the ledger,
// tokens, icons and push devices must not be written then. Synthetic people
// and data only.

// The icon download and the statement parse are the slow steps a reset can
// land in; both are held open by the tests that need that.
const iconFetch = vi.hoisted(() => ({
  wait: Promise.resolve(),
  started: () => {},
}))
const brandIconsLoad = vi.hoisted(() => ({
  wait: Promise.resolve(),
  started: () => {},
}))
const statementParse = vi.hoisted(() => ({
  wait: Promise.resolve(),
  started: () => {},
}))

vi.mock("../server/icons", async (load) => {
  const icons = await load<typeof import("../server/icons")>()
  return {
    ...icons,
    loadBrandIcons: async () => {
      brandIconsLoad.started()
      await brandIconsLoad.wait
      return icons.loadBrandIcons()
    },
    fetchSiteIcon: async () => {
      iconFetch.started()
      await iconFetch.wait
      return {
        mime: "image/png",
        data: Buffer.from(
          "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4530000000049454e44ae426082",
          "hex"
        ),
        source: "https://example.com/icon.png",
      }
    },
  }
})

vi.mock("../server/importers", async (load) => {
  const importers = await load<typeof import("../server/importers")>()
  return {
    ...importers,
    parseStatement: async (bytes: Uint8Array) => {
      statementParse.started()
      await statementParse.wait
      return importers.parseStatement(bytes)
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
    endpoint: `https://push.example.com/send/session-writes-${n}`,
    keys: {
      p256dh: raw.toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  }
}

async function start(dir: string) {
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
  try {
    const vapid = loadVapid({
      dataDir: dir,
      baseUrl: "https://dues.example.com",
    })
    const notifier = new Notifier({
      notifications: server.notifications,
      control: server.control,
      workspaces: server.workspaces,
      fx: server.fx,
      vapid,
      channels: null,
      origin: "https://dues.example.com",
    })
    const app: App = createApp({
      control: server.control,
      workspaces: server.workspaces,
      fx: server.fx,
      auth: server.auth,
      setupToken: () => "setup-token",
      notify: {
        notifications: server.notifications,
        notifier,
        publicKey: vapid.publicKey,
        channels: null,
      },
    })
    return { server, app, vapid }
  } catch (error) {
    server.close()
    throw error
  }
}

let ip = 0
function client(app: App) {
  return async (
    path: string,
    init: {
      method?: string
      body?: unknown
      cookie?: string
      headers?: Record<string, string>
    } = {}
  ) => {
    const headers: Record<string, string> = {
      origin: ORIGIN,
      "x-real-ip": `10.8.${(++ip >> 8) % 250}.${ip % 250}`,
      ...init.headers,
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
      text,
      json: text ? parse(text) : null,
    }
  }
}

const cookieOf = (headers: Headers) =>
  headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")

describe("writes after a session ends", () => {
  let ctx: Awaited<ReturnType<typeof start>>
  let call: ReturnType<typeof client>
  let admin = ""
  let ws = ""
  let dir = ""

  const login = async (username: string, password: string) =>
    cookieOf(
      (
        await call("/api/session/password", {
          body: { login: username, password },
        })
      ).headers
    )

  /** Someone new, invited by the admin to the workspace with `role`. */
  async function person(name: string, role: "viewer" | "editor" | "owner") {
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    const password = `${name} password 1234`
    await call("/api/invites/sign-up", {
      body: { token: invite.json.token, name, username: name, password },
    })
    const cookie = await login(name, password)
    const link = await call(`/api/v1/workspaces/${ws}/invites`, {
      cookie: admin,
      body: { role },
    })
    await call("/api/invites/accept", {
      cookie,
      body: { token: link.json.token },
    })
    const me = (await call("/api/v1/me", { cookie })).json
    return { cookie, id: me.user.id as string }
  }

  /**
   * Sends `body` only after `whileWaiting` has run: the server has signed
   * the request in and is reading the body, and the session is ended by the
   * time it arrives.
   */
  async function streamed(
    path: string,
    options: {
      cookie: string
      body: unknown
      headers?: Record<string, string>
      whileWaiting: () => Promise<unknown>
    }
  ) {
    const text = JSON.stringify(options.body)
    let send!: () => void
    const ready = new Promise<void>((resolve) => (send = resolve))
    let reading!: () => void
    const started = new Promise<void>((resolve) => (reading = resolve))
    let sent = false
    const body = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          if (sent) return controller.close()
          reading()
          await ready
          sent = true
          controller.enqueue(new TextEncoder().encode(text))
        },
      },
      new CountQueuingStrategy({ highWaterMark: 0 })
    )
    const pending = ctx.app.request(path, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        cookie: options.cookie,
        "content-type": "application/json",
        // As a browser sends it: the size limit then reads nothing early.
        "content-length": String(Buffer.byteLength(text)),
        "x-real-ip": "10.98.1.1",
        ...options.headers,
      },
      body,
      duplex: "half",
    } as RequestInit)
    await started
    try {
      await options.whileWaiting()
    } finally {
      send()
    }
    return pending
  }

  /** Creates a claim in the test workspace that can be shared. */
  async function aClaim() {
    const party = (
      await call("/api/v1/parties", {
        cookie: admin,
        body: { name: "Share Payer", currency: "USD" },
      })
    ).json
    const account = (
      await call("/api/v1/spending/accounts", {
        cookie: admin,
        body: { name: "Share Cash", kind: "cash", currency: "USD" },
      })
    ).json
    const line = (
      await call("/api/v1/spending/entries", {
        cookie: admin,
        body: {
          accountId: account.id,
          occurredOn: "2025-02-03",
          amountMinor: -120000,
          description: "Shared dinner",
          categoryId: "cat-restaurants",
          reimburseById: party.id,
        },
      })
    ).json
    return (
      await call("/api/v1/claims", {
        cookie: admin,
        body: {
          partyId: party.id,
          currency: "USD",
          requestedOn: "2025-02-04",
          splitIds: [line.splits[0].id],
        },
      })
    ).json as { id: string }
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "dues-session-writes-"))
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
  })

  // Read from the table: tokens.list() hides those of an older generation.
  const tokenNamed = (name: string) =>
    !!ctx.server.workspaces
      .ledger(ws)
      .sqlite.prepare("select 1 from api_tokens where name = ?")
      .get(name)

  afterAll(() => {
    try {
      ctx?.server.close()
    } finally {
      if (dir) rmSync(dir, { recursive: true, force: true })
    }
  })

  it("writes nothing for a ledger write whose session a reset ends", async () => {
    const nora = await person("nora", "editor")
    const name = "Nora's service"
    const key = "nora-reset-write"
    const pending = await streamed("/api/v1/services", {
      cookie: nora.cookie,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body: { name },
      whileWaiting: () =>
        ctx.server.control.resetPassword(nora.id, "nora password 5678"),
    })
    const res = await pending
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: "Signed out" })
    const ledger = ctx.server.workspaces.ledger(ws)
    expect(ledger.store.listServices().some((s) => s.name === name)).toBe(false)
    // A refusal is not kept under the key: a later request may reuse it.
    expect(
      ledger.sqlite
        .prepare("select count(*) from idempotency_keys where key = ?")
        .pluck()
        .get(key)
    ).toBe(0)
  })

  it("mints no token for a request whose session a reset ends", async () => {
    const omar = await person("omar", "editor")
    const name = "omar automation"
    const pending = await streamed("/api/v1/tokens", {
      cookie: omar.cookie,
      headers: { "x-dues-workspace": ws },
      body: { name, scopes: ["read"] },
      whileWaiting: () =>
        ctx.server.control.resetPassword(omar.id, "omar password 5678"),
    })
    const res = await pending
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: "Signed out" })
    expect(tokenNamed(name)).toBe(false)
  })

  it("checks the session again when it starts the token write", async () => {
    const ward = await person("ward", "editor")
    const sqlite = ctx.server.sqlite
    const prepare = sqlite.prepare.bind(sqlite)
    const transaction = sqlite.transaction.bind(sqlite)
    let ended = false
    let intercepted = 0
    const pending = await streamed("/api/v1/tokens", {
      cookie: ward.cookie,
      headers: { "x-dues-workspace": ws },
      body: { name: "ward automation", scopes: ["read"] },
      // The body is in and the arrival check has passed; the session ends
      // just before the token write begins.
      whileWaiting: async () => {
        vi.spyOn(sqlite, "transaction").mockImplementation(((
          write: () => unknown
        ) => {
          intercepted++
          if (!ended) {
            ended = true
            prepare('delete from auth_sessions where "userId" = ?').run(ward.id)
          }
          return transaction(write)
        }) as typeof sqlite.transaction)
      },
    })
    try {
      const res = await pending
      expect(ended).toBe(true)
      // One control transaction attempt: the ledger was free, so the first
      // try was not retried. More would mean a busy retry ran the write
      // again, which is the partial-write case the guarded step prevents.
      expect(intercepted).toBe(1)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: "Signed out" })
    } finally {
      vi.restoreAllMocks()
    }
    expect(tokenNamed("ward automation")).toBe(false)
  })

  it("mints a token only while a reset cannot commit", async () => {
    const sam = await person("sam", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    // The server CLI, say: another process with its own connection.
    const other = new Database(ctx.server.sqlite.name, { timeout: 0 })
    const endSessions = other.prepare(
      'delete from auth_sessions where "userId" = ?'
    )
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    let outcome: "blocked" | "deleted" | undefined
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (
        outcome === undefined &&
        source.startsWith('insert into "api_tokens"')
      ) {
        try {
          endSessions.run(sam.id)
          outcome = "deleted"
        } catch (error) {
          if (
            !(error instanceof Database.SqliteError) ||
            error.code !== "SQLITE_BUSY"
          )
            throw error
          outcome = "blocked"
        }
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    try {
      const res = await call("/api/v1/tokens", {
        cookie: sam.cookie,
        headers: { "x-dues-workspace": ws },
        body: { name: "sam automation", scopes: ["read"] },
      })
      expect(res.status).toBe(201)
      // The reset could not commit between the session check and the write.
      expect(outcome).toBe("blocked")
      // After the write the reset goes through.
      endSessions.run(sam.id)
    } finally {
      spy.mockRestore()
      other.close()
    }
  })

  it("stores no service when a reset lands after the body was read", async () => {
    const tess = await person("tess", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    const clones = vi.spyOn(Request.prototype, "clone")
    let reset = false
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      // The key is about to be stored, after the fingerprint and the
      // arrival check: a reset here must still stop the write.
      if (!reset && source.startsWith("insert into idempotency_keys")) {
        reset = true
        ctx.server.sqlite
          .prepare('delete from auth_sessions where "userId" = ?')
          .run(tess.id)
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    try {
      const res = await call("/api/v1/services", {
        cookie: tess.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": "tess-reset" },
        body: { name: "Tess's service" },
      })
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
      // The fingerprint comes from the bytes already read, not a re-read.
      expect(clones).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
      clones.mockRestore()
    }
    expect(
      ledger.store.listServices().some((s) => s.name === "Tess's service")
    ).toBe(false)
    expect(
      ledger.sqlite
        .prepare("select count(*) from idempotency_keys where key = ?")
        .pluck()
        .get("tess-reset")
    ).toBe(0)
  })

  it("does not remember an import refusal under its key", async () => {
    const uma = await person("uma", "editor")
    let release!: () => void
    statementParse.wait = new Promise<void>((resolve) => (release = resolve))
    let parsed!: () => void
    const parsing = new Promise<void>((resolve) => (parsed = resolve))
    statementParse.started = parsed
    const key = "uma-import-reset"
    const body = {
      fileName: "s.csv",
      data: Buffer.from(
        "Дата;Сумма;Описание\n21.11.2026;-2500,00;Coffee"
      ).toString("base64"),
    }
    try {
      const pending = call("/api/v1/spending/import", {
        cookie: uma.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body,
      })
      await parsing
      await ctx.server.control.resetPassword(uma.id, "uma password 5678")
      release()
      const res = await pending
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      release()
      statementParse.wait = Promise.resolve()
      statementParse.started = () => {}
    }
    // The new session may use the same key: the refusal was not stored.
    const fresh = await login("uma", "uma password 5678")
    const retry = await call("/api/v1/spending/import", {
      cookie: fresh,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body,
    })
    expect(retry.status).toBe(201)
    expect(retry.headers.get("idempotent-replayed")).toBeNull()
  })

  it("stores no fetched icon for a request whose session a reset ends", async () => {
    const { env } = await import("../server/env")
    const rex = await person("rex", "editor")
    const service = (
      await call("/api/v1/services", {
        cookie: admin,
        body: { name: "Rex's site", website: "https://example.com" },
      })
    ).json
    let release!: () => void
    iconFetch.wait = new Promise<void>((resolve) => (release = resolve))
    let started!: () => void
    const fetching = new Promise<void>((resolve) => (started = resolve))
    iconFetch.started = started
    env.fetchIcons = true
    try {
      const pending = call(`/api/v1/services/${service.id}/icon/fetch`, {
        cookie: rex.cookie,
        headers: { "x-dues-workspace": ws },
        body: {},
      })
      await fetching
      await ctx.server.control.resetPassword(rex.id, "rex password 5678")
      release()
      const res = await pending
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      env.fetchIcons = false
      release()
      iconFetch.wait = Promise.resolve()
      iconFetch.started = () => {}
    }
    const ledger = ctx.server.workspaces.ledger(ws)
    expect(
      ledger.store.listServices().find((s) => s.id === service.id)?.icon
    ).toBeNull()
  })

  it("writes no service edit or composed payment when a session ends during loadBrandIcons", async () => {
    const rexCookie1 = await login("rex", "rex password 5678")
    const rexId = (await call("/api/v1/me", { cookie: rexCookie1 })).json.user
      .id as string
    const service = (
      await call("/api/v1/services", {
        cookie: admin,
        body: { name: "Zed Service" },
      })
    ).json
    let release!: () => void
    brandIconsLoad.wait = new Promise<void>((resolve) => (release = resolve))
    let started!: () => void
    const loading = new Promise<void>((resolve) => (started = resolve))
    brandIconsLoad.started = started
    try {
      const pending = call(`/api/v1/services/${service.id}`, {
        method: "PATCH",
        cookie: rexCookie1,
        headers: { "x-dues-workspace": ws },
        body: { name: "Zed Renamed" },
      })
      await loading
      await ctx.server.control.resetPassword(rexId, "rex password 7890")
      release()
      const res = await pending
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      release()
      brandIconsLoad.wait = Promise.resolve()
      brandIconsLoad.started = () => {}
    }
    const ledger = ctx.server.workspaces.ledger(ws)
    expect(
      ledger.store.listServices().find((s) => s.id === service.id)?.name
    ).toBe("Zed Service")

    const rexCookie2 = await login("rex", "rex password 7890")
    let releaseCompose!: () => void
    brandIconsLoad.wait = new Promise<void>(
      (resolve) => (releaseCompose = resolve)
    )
    let startedCompose!: () => void
    const loadingCompose = new Promise<void>(
      (resolve) => (startedCompose = resolve)
    )
    brandIconsLoad.started = startedCompose
    try {
      const pending = call("/api/v1/payments/compose", {
        cookie: rexCookie2,
        headers: { "x-dues-workspace": ws },
        body: {
          service: { id: service.id },
          payment: {
            paidOn: "2026-06-10",
            amountMinor: 50000,
            currency: "RUB",
          },
        },
      })
      await loadingCompose
      await ctx.server.control.resetPassword(rexId, "rex password 9012")
      releaseCompose()
      const res = await pending
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      releaseCompose()
      brandIconsLoad.wait = Promise.resolve()
      brandIconsLoad.started = () => {}
    }
    expect(
      ledger.store.listAccounts().filter((a) => a.serviceId === service.id)
    ).toHaveLength(0)
  })

  it("stores no push device for a request whose session a reset ends", async () => {
    const pia = await person("pia", "editor")
    const pending = await streamed("/api/v1/me/notifications/devices", {
      cookie: pia.cookie,
      body: { ...browserSubscription(1), timeZone: "Europe/Berlin" },
      whileWaiting: () =>
        ctx.server.control.resetPassword(pia.id, "pia password 5678"),
    })
    const res = await pending
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: "Signed out" })
    expect(
      ctx.server.sqlite
        .prepare("select count(*) from push_devices where user_id = ?")
        .pluck()
        .get(pia.id)
    ).toBe(0)
  })

  it("stores no push device for a request whose account is blocked", async () => {
    const pat = await person("pat", "editor")
    const pending = await streamed("/api/v1/me/notifications/devices", {
      cookie: pat.cookie,
      body: { ...browserSubscription(3), timeZone: "Europe/Berlin" },
      // Blocked by a direct write, its session left in place.
      whileWaiting: async () => {
        ctx.server.sqlite
          .prepare('update auth_users set "disabledAt" = ? where id = ?')
          .run(new Date().toISOString(), pat.id)
      },
    })
    const res = await pending
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: "Account is blocked" })
    expect(
      ctx.server.sqlite
        .prepare("select count(*) from push_devices where user_id = ?")
        .pluck()
        .get(pat.id)
    ).toBe(0)
    expect(
      ctx.server.sqlite
        .prepare(
          "select count(*) from notification_prefs where user_id = ? and time_zone = ?"
        )
        .pluck()
        .get(pat.id, "Europe/Berlin")
    ).toBe(0)
  })

  it("refreshes no device for a request whose session ends", async () => {
    const rae = await person("rae", "editor")
    const made = await call("/api/v1/me/notifications/devices", {
      cookie: rae.cookie,
      body: browserSubscription(4),
    })
    expect(made.status).toBe(200)
    const pending = await streamed("/api/v1/me/notifications/devices", {
      cookie: rae.cookie,
      body: {
        ...browserSubscription(4),
        deviceId: made.json.id,
        refresh: true,
      },
      whileWaiting: async () => {
        ctx.server.sqlite
          .prepare('delete from auth_sessions where "userId" = ?')
          .run(rae.id)
      },
    })
    const res = await pending
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: "Signed out" })
  })

  it("does not replay a stored answer after the session ended", async () => {
    const vic = await person("vic", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const key = "vic-replay"
    const body = { name: "Vic's service" }
    const first = await call("/api/v1/services", {
      cookie: vic.cookie,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body,
    })
    expect(first.status).toBe(201)
    // The cleanup before reading the stored answer waits on the ledger: the
    // session ends during that wait.
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    let ended = false
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (!ended && source.startsWith("delete from idempotency_keys")) {
        ended = true
        ctx.server.sqlite
          .prepare('delete from auth_sessions where "userId" = ?')
          .run(vic.id)
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    try {
      const replay = await call("/api/v1/services", {
        cookie: vic.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body,
      })
      expect(ended).toBe(true)
      expect(replay.status).toBe(401)
      expect(replay.json).toEqual({ error: "Signed out" })
      expect(replay.headers.get("idempotent-replayed")).toBeNull()
    } finally {
      spy.mockRestore()
    }
    // The row stays for a fresh session of the same person.
    const fresh = await login("vic", "vic password 1234")
    const again = await call("/api/v1/services", {
      cookie: fresh,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body,
    })
    expect(again.status).toBe(201)
    expect(again.headers.get("idempotent-replayed")).toBe("true")
    expect(
      ledger.store.listServices().filter((s) => s.name === "Vic's service")
    ).toHaveLength(1)
  })

  it("stores no service when the session ends during validation", async () => {
    const wes = await person("wes", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const text = Request.prototype.text
    let ended = false
    // Hono parses and validates JSON asynchronously after the arrival
    // check: end the session right then.
    const spy = vi
      .spyOn(Request.prototype, "text")
      .mockImplementation(function (this: Request) {
        if (
          !ended &&
          this.method === "POST" &&
          this.url.includes("/api/v1/services")
        ) {
          ended = true
          ctx.server.sqlite
            .prepare('delete from auth_sessions where "userId" = ?')
            .run(wes.id)
        }
        return text.call(this)
      })
    const key = "wes-validation"
    try {
      const res = await call("/api/v1/services", {
        cookie: wes.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: { name: "Wes's service" },
      })
      expect(ended).toBe(true)
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      spy.mockRestore()
    }
    expect(
      ledger.store.listServices().some((s) => s.name === "Wes's service")
    ).toBe(false)
    // The reserved key went with the refusal.
    expect(
      ledger.sqlite
        .prepare("select count(*) from idempotency_keys where key = ?")
        .pluck()
        .get(key)
    ).toBe(0)
  })

  it("stores an icon only while a revoke cannot commit", async () => {
    const xena = await person("xena", "editor")
    const service = (
      await call("/api/v1/services", {
        cookie: admin,
        body: { name: "Xena's site", website: "https://example.com" },
      })
    ).json
    const ledger = ctx.server.workspaces.ledger(ws)
    // Another process, with its own connection.
    const other = new Database(ctx.server.sqlite.name, { timeout: 0 })
    const endSessions = other.prepare(
      'delete from auth_sessions where "userId" = ?'
    )
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    let outcome: "blocked" | "deleted" | undefined
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (
        outcome === undefined &&
        source.startsWith('insert into "service_icons"')
      ) {
        try {
          endSessions.run(xena.id)
          outcome = "deleted"
        } catch (error) {
          if (
            !(error instanceof Database.SqliteError) ||
            error.code !== "SQLITE_BUSY"
          )
            throw error
          outcome = "blocked"
        }
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    const { env } = await import("../server/env")
    env.fetchIcons = true
    try {
      const res = await call(`/api/v1/services/${service.id}/icon/fetch`, {
        cookie: xena.cookie,
        headers: { "x-dues-workspace": ws },
        body: {},
      })
      expect(res.status).toBe(200)
      // The reset could not commit between the session check and the write.
      expect(outcome).toBe("blocked")
    } finally {
      env.fetchIcons = false
      spy.mockRestore()
      endSessions.run(xena.id)
      other.close()
    }
    expect(
      ledger.store.listServices().find((s) => s.id === service.id)?.icon
    ).toBe("custom")
  })

  it("mints no share link when the session ends as the link is written", async () => {
    const yara = await person("yara", "editor")
    const claim = await aClaim()
    // The link is made in a control transaction; end the session just as
    // that transaction starts.
    const sqlite = ctx.server.sqlite
    const prepare = sqlite.prepare.bind(sqlite)
    const transaction = sqlite.transaction.bind(sqlite)
    let ended = false
    const pending = await streamed(`/api/v1/claims/${claim.id}/shares`, {
      cookie: yara.cookie,
      headers: { "x-dues-workspace": ws },
      body: {},
      whileWaiting: async () => {
        vi.spyOn(sqlite, "transaction").mockImplementation(((
          write: () => unknown
        ) => {
          if (!ended) {
            ended = true
            prepare('delete from auth_sessions where "userId" = ?').run(yara.id)
          }
          return transaction(write)
        }) as typeof sqlite.transaction)
      },
    })
    try {
      const res = await pending
      expect(ended).toBe(true)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: "Signed out" })
    } finally {
      vi.restoreAllMocks()
    }
    expect(
      (
        await call(`/api/v1/claims/${claim.id}/shares`, {
          cookie: admin,
          headers: { "x-dues-workspace": ws },
        })
      ).json
    ).toHaveLength(0)
  })

  it("mints no workspace invite when the session ends during validation", async () => {
    const zoe = await person("zoe", "owner")
    const before = (
      await call(`/api/v1/workspaces/${ws}/invites`, { cookie: admin })
    ).json.length
    const text = Request.prototype.text
    let ended = false
    const spy = vi
      .spyOn(Request.prototype, "text")
      .mockImplementation(function (this: Request) {
        if (
          !ended &&
          this.method === "POST" &&
          this.url.includes(`/workspaces/${ws}/invites`)
        ) {
          ended = true
          ctx.server.sqlite
            .prepare('delete from auth_sessions where "userId" = ?')
            .run(zoe.id)
        }
        return text.call(this)
      })
    try {
      const res = await call(`/api/v1/workspaces/${ws}/invites`, {
        cookie: zoe.cookie,
        headers: { "x-dues-workspace": ws },
        body: { role: "editor", days: 7 },
      })
      expect(ended).toBe(true)
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      spy.mockRestore()
    }
    const after = (
      await call(`/api/v1/workspaces/${ws}/invites`, { cookie: admin })
    ).json.length
    expect(after).toBe(before)
  })

  it("mints no account invite when the session ends during validation", async () => {
    const abel = await person("abel", "editor")
    await call(`/api/v1/admin/users/${abel.id}`, {
      cookie: admin,
      method: "PATCH",
      body: { role: "admin" },
    })
    const before = (await call("/api/v1/admin/invites", { cookie: admin })).json
      .length
    const text = Request.prototype.text
    let ended = false
    const spy = vi
      .spyOn(Request.prototype, "text")
      .mockImplementation(function (this: Request) {
        if (
          !ended &&
          this.method === "POST" &&
          this.url.includes("/api/v1/admin/invites")
        ) {
          ended = true
          ctx.server.sqlite
            .prepare('delete from auth_sessions where "userId" = ?')
            .run(abel.id)
        }
        return text.call(this)
      })
    try {
      const res = await call("/api/v1/admin/invites", {
        cookie: abel.cookie,
        body: { days: 7 },
      })
      expect(ended).toBe(true)
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      spy.mockRestore()
    }
    const after = (await call("/api/v1/admin/invites", { cookie: admin })).json
      .length
    expect(after).toBe(before)
  })

  it("answers a retryable 503 when the ledger stays locked", async () => {
    const ben = await person("ben", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const other = new Database(ledger.sqlite.name, { timeout: 0 })
    other.exec("begin immediate")
    const started = Date.now()
    try {
      const res = await call("/api/v1/services", {
        cookie: ben.cookie,
        headers: { "x-dues-workspace": ws },
        body: { name: "Ben's service" },
      })
      expect(res.status).toBe(503)
      expect(res.json).toEqual({ error: "The workspace is busy: try again" })
      // Not the full five-second busy timeout under the control lock.
      expect(Date.now() - started).toBeLessThan(2500)
    } finally {
      other.exec("rollback")
      other.close()
    }
    expect(
      ledger.store.listServices().some((s) => s.name === "Ben's service")
    ).toBe(false)
    // Nothing was written, so once the lock is gone the same request works.
    const retry = await call("/api/v1/services", {
      cookie: ben.cookie,
      headers: { "x-dues-workspace": ws },
      body: { name: "Ben's service" },
    })
    expect(retry.status).toBe(201)
  })

  it("keeps a service and its audit entry in one ledger step", async () => {
    const nina = await person("nina", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    // Another process grabs the ledger's write lock the moment the audit
    // entry is about to be written. It must be refused: the service insert
    // and its audit entry are one transaction, not two autocommitted rows
    // a retry could separate.
    const other = new Database(ledger.sqlite.name, { timeout: 0 })
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    let outcome: "blocked" | "locked" | undefined
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (
        outcome === undefined &&
        source.startsWith('insert into "audit_log"')
      ) {
        try {
          other.exec("begin immediate")
          outcome = "locked"
        } catch (error) {
          if (
            !(error instanceof Database.SqliteError) ||
            error.code !== "SQLITE_BUSY"
          )
            throw error
          outcome = "blocked"
        }
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    let id: string | undefined
    try {
      const res = await call("/api/v1/services", {
        cookie: nina.cookie,
        headers: { "x-dues-workspace": ws },
        body: { name: "Nina's service" },
      })
      expect(res.status).toBe(201)
      id = res.json.id
      // The lock could not be taken beside the service insert.
      expect(outcome).toBe("blocked")
    } finally {
      spy.mockRestore()
      try {
        other.exec("rollback")
      } catch {
        // The lock was never taken.
      }
      other.close()
    }
    expect(
      ledger.sqlite
        .prepare(
          `select count(*) from audit_log where entity = 'service' and entity_id = ? and action = 'create'`
        )
        .pluck()
        .get(id)
    ).toBe(1)
    expect(
      ledger.store.listServices().filter((s) => s.name === "Nina's service")
    ).toHaveLength(1)
  })

  it("answers a retryable 503 for an idempotent write on a locked ledger", async () => {
    const eve = await person("eve", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const other = new Database(ledger.sqlite.name, { timeout: 0 })
    other.exec("begin immediate")
    const key = "eve-locked"
    const started = Date.now()
    try {
      // Reserving the key is a ledger write too: it must answer the same
      // 503 in the same short time, not a 500 after the five-second default.
      const res = await call("/api/v1/services", {
        cookie: eve.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: { name: "Eve's service" },
      })
      expect(res.status).toBe(503)
      expect(res.json).toEqual({ error: "The workspace is busy: try again" })
      expect(Date.now() - started).toBeLessThan(2500)
    } finally {
      other.exec("rollback")
      other.close()
    }
    expect(
      ledger.store.listServices().some((s) => s.name === "Eve's service")
    ).toBe(false)
    // No key was reserved: nothing happened, so the same key is free.
    expect(
      ledger.sqlite
        .prepare("select count(*) from idempotency_keys where key = ?")
        .pluck()
        .get(key)
    ).toBe(0)
    const retry = await call("/api/v1/services", {
      cookie: eve.cookie,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body: { name: "Eve's service" },
    })
    expect(retry.status).toBe(201)
    expect(retry.headers.get("idempotent-replayed")).toBeNull()
  })

  it("answers at once when the control database is busy", async () => {
    const dana = await person("dana", "editor")
    const made = await call("/api/v1/tokens", {
      cookie: dana.cookie,
      headers: { "x-dues-workspace": ws },
      body: { name: "dana bot", scopes: ["write"] },
    })
    expect(made.status).toBe(201)
    // Another process holds the control database while it resets someone.
    const other = new Database(ctx.server.sqlite.name, { timeout: 0 })
    other.exec("begin immediate")
    const started = Date.now()
    try {
      // A bearer token keeps the arrival middleware out of the control
      // database, so the only wait is the guarded write's.
      const res = await call("/api/v1/services", {
        headers: { authorization: `Bearer ${made.json.token}` },
        body: { name: "Dana's service" },
      })
      expect(res.status).toBe(503)
      // Named for the database that is busy, not the workspace's ledger.
      expect(res.json).toEqual({ error: "The server is busy: try again" })
      expect(Date.now() - started).toBeLessThan(2500)
    } finally {
      other.exec("rollback")
      other.close()
    }
    expect(
      ctx.server.workspaces
        .ledger(ws)
        .store.listServices()
        .some((s) => s.name === "Dana's service")
    ).toBe(false)
  })

  it("refuses a guarded write while the control connection is in a transaction", async () => {
    const vera = await person("vera", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const sqlite = ctx.server.sqlite
    const key = "vera-open-transaction"
    // Better Auth keeps a transaction open on this connection across an
    // await, and any code may hold one here: a transaction started inside it
    // would be a savepoint, and both access checks would read the snapshot it
    // took before a reset committed.
    sqlite.exec("begin")
    const started = Date.now()
    try {
      const res = await call("/api/v1/services", {
        cookie: vera.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: { name: "Vera's service" },
      })
      expect(res.status).toBe(503)
      expect(res.json).toEqual({ error: "The server is busy: try again" })
      expect(Date.now() - started).toBeLessThan(2500)
    } finally {
      sqlite.exec("rollback")
    }
    expect(
      ledger.store.listServices().some((s) => s.name === "Vera's service")
    ).toBe(false)
    // Nothing was written, so the refusal freed the same key.
    expect(
      ledger.sqlite
        .prepare("select count(*) from idempotency_keys where key = ?")
        .pluck()
        .get(key)
    ).toBe(0)
    const retry = await call("/api/v1/services", {
      cookie: vera.cookie,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body: { name: "Vera's service" },
    })
    expect(retry.status).toBe(201)
  })

  it("writes no party when the session ends while its body is parsed", async () => {
    const faye = await person("faye", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const text = Request.prototype.text
    let ended = false
    // An ordinary data write with no `guarded` around it: parsing is the
    // only await, and the recheck that follows it must stop the write.
    const spy = vi
      .spyOn(Request.prototype, "text")
      .mockImplementation(function (this: Request) {
        if (
          !ended &&
          this.method === "POST" &&
          this.url.endsWith("/api/v1/parties")
        ) {
          ended = true
          ctx.server.sqlite
            .prepare('delete from auth_sessions where "userId" = ?')
            .run(faye.id)
        }
        return text.call(this)
      })
    try {
      const res = await call("/api/v1/parties", {
        cookie: faye.cookie,
        headers: { "x-dues-workspace": ws },
        body: { name: "Faye's payer", currency: "USD" },
      })
      expect(ended).toBe(true)
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      spy.mockRestore()
    }
    expect(
      ledger.store.listParties().some((p) => p.name === "Faye's payer")
    ).toBe(false)
  })

  it("commits no imported lines when the session ends while the statement is parsed", async () => {
    const gina = await person("gina", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const count = () =>
      ledger.sqlite.prepare("select count(*) from entries").pluck().get()
    const before = count()
    let release!: () => void
    statementParse.wait = new Promise<void>((resolve) => (release = resolve))
    let parsed!: () => void
    const parsing = new Promise<void>((resolve) => (parsed = resolve))
    statementParse.started = parsed
    try {
      // No key here: the recheck is the one commitImport makes right before
      // its own transaction, after the parse.
      const pending = call("/api/v1/spending/import", {
        cookie: gina.cookie,
        headers: { "x-dues-workspace": ws },
        body: {
          fileName: "gina.csv",
          data: Buffer.from(
            "Дата;Сумма;Описание\n22.11.2026;-3100,00;Tea"
          ).toString("base64"),
        },
      })
      await parsing
      await ctx.server.control.resetPassword(gina.id, "gina password 5678")
      release()
      const res = await pending
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      release()
      statementParse.wait = Promise.resolve()
      statementParse.started = () => {}
    }
    expect(count()).toBe(before)
  })

  it("mints no invite for an owner whose account is blocked", async () => {
    const hana = await person("hana", "owner")
    const pending = async () =>
      (await call(`/api/v1/workspaces/${ws}/invites`, { cookie: admin })).json
        .length
    const before = await pending()
    const text = Request.prototype.text
    let blocked = false
    // Blocking also deletes the sessions in the same transaction; a direct
    // write of `disabledAt` leaves the session there when the body has been
    // parsed, so the check of the account itself is what refuses it.
    const spy = vi
      .spyOn(Request.prototype, "text")
      .mockImplementation(function (this: Request) {
        if (
          !blocked &&
          this.method === "POST" &&
          this.url.endsWith(`/workspaces/${ws}/invites`)
        ) {
          blocked = true
          ctx.server.sqlite
            .prepare('update auth_users set "disabledAt" = ? where id = ?')
            .run(new Date().toISOString(), hana.id)
        }
        return text.call(this)
      })
    try {
      const res = await call(`/api/v1/workspaces/${ws}/invites`, {
        cookie: hana.cookie,
        headers: { "x-dues-workspace": ws },
        body: { role: "editor", days: 7 },
      })
      expect(blocked).toBe(true)
      expect(res.status).toBe(403)
      expect(res.json).toEqual({ error: "Access was revoked" })
    } finally {
      spy.mockRestore()
    }
    // Unblocking does not bring back a link that was never made.
    ctx.server.sqlite
      .prepare('update auth_users set "disabledAt" = null where id = ?')
      .run(hana.id)
    expect(await pending()).toBe(before)
  })

  it("does not report a committed write as safe to retry without its answer", async () => {
    const iris = await person("iris", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const key = "iris-post-commit"
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    let failed = false
    // The party and its audit entry commit, then reading it back fails: the
    // request ends with a 500 after the row is there.
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (!failed && source.includes('from "parties"')) {
        failed = true
        throw new Error("read-back failed")
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    try {
      const res = await call("/api/v1/parties", {
        cookie: iris.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: { name: "Iris's payer", currency: "USD" },
      })
      expect(failed).toBe(true)
      expect(res.status).toBe(500)
    } finally {
      spy.mockRestore()
    }
    expect(
      ledger.store.listParties().filter((p) => p.name === "Iris's payer")
    ).toHaveLength(1)
    // The key is kept, so a retry is told the outcome is unknown instead of
    // applying the write a second time under the same key.
    const retry = await call("/api/v1/parties", {
      cookie: iris.cookie,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body: { name: "Iris's payer", currency: "USD" },
    })
    expect(retry.status).toBe(409)
    expect(retry.json.error).toMatch(/did not finish/)
    expect(
      ledger.store.listParties().filter((p) => p.name === "Iris's payer")
    ).toHaveLength(1)
  })

  it("says a key stays reserved when the ledger lock outlasts its release", async () => {
    const nate = await person("nate", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const other = new Database(ledger.sqlite.name, { timeout: 0 })
    const key = "nate-stuck-key"
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    let armed = false
    let held = false
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      const statement = prepare(source)
      // The key is reserved when this insert commits; take the ledger lock
      // right then, so it covers the write attempts and the key release.
      if (!armed && source.startsWith("insert into idempotency_keys")) {
        armed = true
        queueMicrotask(() => {
          try {
            other.exec("begin immediate")
            held = true
          } catch {
            // The lock is asserted below; a failure here fails the test.
          }
        })
      }
      return statement
    }) as typeof ledger.sqlite.prepare)
    try {
      const res = await call("/api/v1/services", {
        cookie: nate.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: { name: "Nate's service" },
      })
      expect(held).toBe(true)
      // Not "try again": the key was never freed, so a retry would 409.
      expect(res.status).toBe(409)
      expect(res.json.error).toMatch(/stays reserved/)
    } finally {
      spy.mockRestore()
      try {
        other.exec("rollback")
      } catch {
        // The lock was never taken.
      }
      other.close()
    }
    expect(
      ledger.sqlite
        .prepare("select count(*) from idempotency_keys where key = ?")
        .pluck()
        .get(key)
    ).toBe(1)
    // The same key now reports the unresolved outcome; a new one works.
    const again = await call("/api/v1/services", {
      cookie: nate.cookie,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body: { name: "Nate's service" },
    })
    expect(again.status).toBe(409)
    expect(again.json.error).toMatch(/failed or did not finish/)
    const fresh = await call("/api/v1/services", {
      cookie: nate.cookie,
      headers: { "x-dues-workspace": ws, "idempotency-key": `${key}-2` },
      body: { name: "Nate's service" },
    })
    expect(fresh.status).toBe(201)
    expect(
      ledger.store.listServices().filter((s) => s.name === "Nate's service")
    ).toHaveLength(1)
  })

  it("verifies a fresh token without waiting on a locked ledger", async () => {
    const olga = await person("olga", "editor")
    const made = await call("/api/v1/tokens", {
      cookie: olga.cookie,
      headers: { "x-dues-workspace": ws },
      body: { name: "olga bot", scopes: ["write"] },
    })
    expect(made.status).toBe(201)
    const ledger = ctx.server.workspaces.ledger(ws)
    const other = new Database(ledger.sqlite.name, { timeout: 0 })
    other.exec("begin immediate")
    const started = Date.now()
    try {
      const res = await call("/api/v1/services", {
        headers: { authorization: `Bearer ${made.json.token}` },
        body: { name: "Olga's service" },
      })
      // The unread last-use telemetry must not cost the five-second default
      // or turn the busy ledger into a 500.
      expect(res.status).toBe(503)
      expect(res.json).toEqual({ error: "The workspace is busy: try again" })
      expect(Date.now() - started).toBeLessThan(2500)
    } finally {
      other.exec("rollback")
      other.close()
    }
    expect(
      ledger.store.listServices().some((s) => s.name === "Olga's service")
    ).toBe(false)
    // The token still works, and the use is recorded once the ledger is free.
    const retry = await call("/api/v1/services", {
      headers: { authorization: `Bearer ${made.json.token}` },
      body: { name: "Olga's service" },
    })
    expect(retry.status).toBe(201)
    expect(
      ledger.sqlite
        .prepare("select last_used_at from api_tokens where id = ?")
        .pluck()
        .get(made.json.id)
    ).not.toBeNull()
  })

  it("notes a session as seen without waiting on a locked control database", async () => {
    const quill = await person("quill", "editor")
    const other = new Database(ctx.server.sqlite.name, { timeout: 0 })
    other.exec("begin immediate")
    const started = Date.now()
    try {
      const res = await call("/api/v1/ledger", {
        cookie: quill.cookie,
        // A different client than at sign-in, so the seen-at row is written.
        headers: { "x-dues-client": "touch" },
      })
      expect(res.status).toBe(200)
      // The seen-at telemetry is best effort, not a five-second wait or 500.
      expect(Date.now() - started).toBeLessThan(2500)
    } finally {
      other.exec("rollback")
      other.close()
    }
  })

  it("checks access at the handler after validation has finished", async () => {
    const gabe = await person("gabe", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const control = ctx.server.control
    const live = control.sessionLive.bind(control)
    let calls = 0
    let ended = false
    // The hook's recheck is the second look (the body read is the first);
    // the reset lands after the hook has answered, before the handler.
    const spy = vi
      .spyOn(control, "sessionLive")
      .mockImplementation((id, userId) => {
        calls++
        if (calls === 2)
          queueMicrotask(() => {
            ctx.server.sqlite
              .prepare('delete from auth_sessions where "userId" = ?')
              .run(gabe.id)
            ended = true
          })
        return live(id, userId)
      })
    try {
      const res = await call("/api/v1/parties", {
        cookie: gabe.cookie,
        headers: { "x-dues-workspace": ws },
        body: { name: "Gabe's payer", currency: "USD" },
      })
      expect(ended).toBe(true)
      expect(res.status).toBe(401)
      expect(res.json).toEqual({ error: "Signed out" })
    } finally {
      spy.mockRestore()
    }
    expect(
      ledger.store.listParties().some((p) => p.name === "Gabe's payer")
    ).toBe(false)
  })

  it("answers a missing workspace archived during a retry pause", async () => {
    const me = (await call("/api/v1/me", { cookie: admin })).json
    const doomed = ctx.server.workspaces.create("Doomed", me.user.id)
    const exec = doomed.sqlite.exec.bind(doomed.sqlite)
    let begins = 0
    let archived = false
    // Fail the first ledger BEGIN as busy, then archive the workspace once
    // the control transaction rolls back and guarded() enters its retry pause.
    const spy = vi.spyOn(doomed.sqlite, "exec").mockImplementation(((
      source: string
    ) => {
      if (source.toLowerCase() === "begin immediate") {
        begins++
        if (begins === 1) {
          queueMicrotask(() => {
            ctx.server.workspaces.detach(doomed.id)?.sqlite.close()
            archived = true
          })
          throw new Database.SqliteError("database is locked", "SQLITE_BUSY")
        }
      }
      return exec(source)
    }) as typeof doomed.sqlite.exec)
    try {
      const res = await call("/api/v1/services", {
        cookie: admin,
        headers: { "x-dues-workspace": doomed.id },
        body: { name: "Doomed service" },
      })
      expect(begins).toBe(1)
      expect(archived).toBe(true)
      expect(res.status).toBe(404)
      expect(res.json).toEqual({ error: "Workspace not found" })
    } finally {
      spy.mockRestore()
      if (!archived) ctx.server.workspaces.detach(doomed.id)?.sqlite.close()
    }
  })

  it("answers a missing workspace archived during a key reservation", async () => {
    const me = (await call("/api/v1/me", { cookie: admin })).json
    const doomed = ctx.server.workspaces.create("Doomed keyed", me.user.id)
    const transaction = doomed.sqlite.transaction.bind(doomed.sqlite)
    let attempts = 0
    let archived = false
    // The key is reserved before the write: fail the first attempt as busy and
    // archive the workspace during ledgerStep()'s retry pause so the next
    // attempt finds it gone rather than running a pragma on the closed ledger.
    const txSpy = vi.spyOn(doomed.sqlite, "transaction").mockImplementation(((
      work: () => unknown
    ) => {
      const tx = transaction(work)
      const wrapped = Object.assign(() => tx(), tx) as typeof tx
      wrapped.immediate = (() => {
        attempts++
        if (attempts === 1) {
          queueMicrotask(() => {
            ctx.server.workspaces.detach(doomed.id)?.sqlite.close()
            archived = true
          })
          throw new Database.SqliteError("database is locked", "SQLITE_BUSY")
        }
        return tx.immediate()
      }) as typeof tx.immediate
      return wrapped
    }) as typeof doomed.sqlite.transaction)
    try {
      const res = await call("/api/v1/services", {
        cookie: admin,
        headers: {
          "x-dues-workspace": doomed.id,
          "idempotency-key": "doomed-reservation",
        },
        body: { name: "Doomed keyed service" },
      })
      expect(attempts).toBe(1)
      expect(archived).toBe(true)
      expect(res.status).toBe(404)
      expect(res.json).toEqual({ error: "Workspace not found" })
    } finally {
      txSpy.mockRestore()
      if (!archived) ctx.server.workspaces.detach(doomed.id)?.sqlite.close()
    }
  })

  it("answers a missing workspace archived while storing an answer", async () => {
    const me = (await call("/api/v1/me", { cookie: admin })).json
    const doomed = ctx.server.workspaces.create("Doomed answer", me.user.id)
    const control = ctx.server.sqlite
    const transaction = control.transaction.bind(control)
    const text = Response.prototype.text
    let armed = false
    let committed = false
    let archived = false
    // The write commits, then the workspace is archived before its answer is
    // stored: the guard at the store step must answer 404, not a 500.
    const txSpy = vi.spyOn(control, "transaction").mockImplementation(((
      write: () => unknown
    ) => {
      const tx = transaction(write)
      if (armed) return tx
      armed = true
      const wrapped = Object.assign(() => tx(), tx) as typeof tx
      wrapped.immediate = (() => {
        const result = tx.immediate()
        committed = true
        return result
      }) as typeof tx.immediate
      return wrapped
    }) as typeof control.transaction)
    const textSpy = vi
      .spyOn(Response.prototype, "text")
      .mockImplementation(function (this: Response) {
        if (committed && !archived) {
          archived = true
          ctx.server.workspaces.detach(doomed.id)?.sqlite.close()
        }
        return text.call(this)
      })
    try {
      const res = await call("/api/v1/services", {
        cookie: admin,
        headers: {
          "x-dues-workspace": doomed.id,
          "idempotency-key": "doomed-answer",
        },
        body: { name: "Doomed answer service" },
      })
      expect(archived).toBe(true)
      expect(res.status).toBe(404)
      expect(res.json).toEqual({ error: "Workspace not found" })
    } finally {
      txSpy.mockRestore()
      textSpy.mockRestore()
    }
  })

  it("answers a missing workspace archived while releasing a key", async () => {
    const me = (await call("/api/v1/me", { cookie: admin })).json
    const doomed = ctx.server.workspaces.create("Doomed release", me.user.id)
    const exec = doomed.sqlite.exec.bind(doomed.sqlite)
    const prepare = doomed.sqlite.prepare.bind(doomed.sqlite)
    let armed = false
    let begins = 0
    let detached = false
    // The key reservation is before the write. The write's three attempts are
    // busy; the workspace is archived as the last one fails, so releasing the
    // key must find it gone rather than answer for a workspace that is not.
    const prepareSpy = vi.spyOn(doomed.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      const statement = prepare(source)
      if (!armed && source.startsWith("insert into idempotency_keys"))
        armed = true
      return statement
    }) as typeof doomed.sqlite.prepare)
    const spy = vi.spyOn(doomed.sqlite, "exec").mockImplementation(((
      source: string
    ) => {
      if (armed && source.toLowerCase() === "begin immediate") {
        begins++
        if (begins === 3) {
          // The control transaction rolls back with this failure, so the
          // detach must wait until that has happened.
          queueMicrotask(() => {
            ctx.server.workspaces.detach(doomed.id)
            detached = true
          })
        }
        throw new Database.SqliteError("database is locked", "SQLITE_BUSY")
      }
      return exec(source)
    }) as typeof doomed.sqlite.exec)
    try {
      const res = await call("/api/v1/services", {
        cookie: admin,
        headers: {
          "x-dues-workspace": doomed.id,
          "idempotency-key": "doomed-release",
        },
        body: { name: "Doomed release service" },
      })
      expect(detached).toBe(true)
      expect(res.status).toBe(404)
      expect(res.json).toEqual({ error: "Workspace not found" })
    } finally {
      spy.mockRestore()
      prepareSpy.mockRestore()
      doomed.sqlite.close()
    }
  })

  it("mints no write with a bearer token revoked during the ledger wait", async () => {
    const ledger = ctx.server.workspaces.ledger(ws)
    const made = await call("/api/v1/tokens", {
      cookie: admin,
      headers: { "x-dues-workspace": ws },
      body: { name: "revoked bot", scopes: ["write"] },
    })
    expect(made.status).toBe(201)
    // Another process, with its own connection.
    const other = new Database(ledger.sqlite.name, { timeout: 0 })
    const revoke = other.prepare("delete from api_tokens where id = ?")
    const exec = ledger.sqlite.exec.bind(ledger.sqlite)
    let revoked = false
    // A token lives in the ledger. Revoke it exactly while the guarded write
    // waits to take the ledger lock: the check made before BEGIN is stale.
    const spy = vi.spyOn(ledger.sqlite, "exec").mockImplementation(((
      source: string
    ) => {
      if (!revoked && source.toLowerCase() === "begin immediate") {
        revoked = true
        revoke.run(made.json.id)
      }
      return exec(source)
    }) as typeof ledger.sqlite.exec)
    try {
      const res = await call("/api/v1/services", {
        headers: { authorization: `Bearer ${made.json.token}` },
        body: { name: "Revoked service" },
      })
      expect(revoked).toBe(true)
      expect([401, 403]).toContain(res.status)
    } finally {
      spy.mockRestore()
      other.close()
    }
    expect(
      ledger.store.listServices().some((s) => s.name === "Revoked service")
    ).toBe(false)
  })

  it("keeps a key when the write committed before a busy answer", async () => {
    const jane = await person("jane", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const key = "jane-committed-busy"
    const name = "Jane's service"
    const control = ctx.server.sqlite
    const transaction = control.transaction.bind(control)
    let armed = false
    // Commit both databases, then report the lock busy: the write is applied
    // but the request cannot answer for it.
    const spy = vi.spyOn(control, "transaction").mockImplementation(((
      write: () => unknown
    ) => {
      const tx = transaction(write)
      if (armed) return tx
      armed = true
      const wrapped = Object.assign(() => tx(), tx) as typeof tx
      wrapped.immediate = (() => {
        tx.immediate()
        throw new Database.SqliteError("database is locked", "SQLITE_BUSY")
      }) as typeof tx.immediate
      return wrapped
    }) as typeof control.transaction)
    try {
      const res = await call("/api/v1/services", {
        cookie: jane.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: { name },
      })
      expect(armed).toBe(true)
      // Not a retryable 503: the key must not be released for an applied
      // write, or a retry with it would run the operation again.
      expect(res.status).toBe(500)
      expect(res.json.error).toMatch(/applied/)
      expect(res.json.error).toMatch(/do not repeat/)
      expect(res.json.error).not.toMatch(/retry/i)
    } finally {
      spy.mockRestore()
    }
    expect(
      ledger.store.listServices().filter((s) => s.name === name)
    ).toHaveLength(1)
    const retry = await call("/api/v1/services", {
      cookie: jane.cookie,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body: { name },
    })
    expect(retry.status).toBe(409)
    expect(retry.json.error).toMatch(/failed or did not finish/)
    expect(
      ledger.store.listServices().filter((s) => s.name === name)
    ).toHaveLength(1)
  })

  it("answers applied when the control commit fails after the ledger commit", async () => {
    const kim = await person("kim", "editor")
    const ledger = ctx.server.workspaces.ledger(ws)
    const key = "kim-control-commit"
    const name = "Kim's service"
    const control = ctx.server.sqlite
    const transaction = control.transaction.bind(control)
    let armed = false
    // The ledger commits, then the control COMMIT fails for a reason that is
    // not a busy: the write is still applied, not a generic 500.
    const spy = vi.spyOn(control, "transaction").mockImplementation(((
      write: () => unknown
    ) => {
      const tx = transaction(write)
      if (armed) return tx
      armed = true
      const wrapped = Object.assign(() => tx(), tx) as typeof tx
      wrapped.immediate = (() => {
        tx.immediate()
        throw new Error("control commit failed")
      }) as typeof tx.immediate
      return wrapped
    }) as typeof control.transaction)
    try {
      const res = await call("/api/v1/services", {
        cookie: kim.cookie,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: { name },
      })
      expect(armed).toBe(true)
      expect(res.status).toBe(500)
      expect(res.json.error).toMatch(/applied/)
      expect(res.json.error).toMatch(/do not repeat/)
    } finally {
      spy.mockRestore()
    }
    expect(
      ledger.store.listServices().filter((s) => s.name === name)
    ).toHaveLength(1)
    const retry = await call("/api/v1/services", {
      cookie: kim.cookie,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body: { name },
    })
    expect(retry.status).toBe(409)
    expect(retry.json.error).toMatch(/failed or did not finish/)
    expect(
      ledger.store.listServices().filter((s) => s.name === name)
    ).toHaveLength(1)
  })

  it("answers a refusal as itself when its answer cannot be stored", async () => {
    const ledger = ctx.server.workspaces.ledger(ws)
    const other = new Database(ledger.sqlite.name, { timeout: 0 })
    const key = "refusal-store-busy"
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    let armed = false
    let held = false
    // Take the ledger once the key is reserved, so only storing the answer
    // is busy. The validation refusal wrote nothing, so it must answer 400.
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      const statement = prepare(source)
      if (!armed && source.startsWith("insert into idempotency_keys")) {
        armed = true
        queueMicrotask(() => {
          try {
            other.exec("begin immediate")
            held = true
          } catch {
            // The lock is asserted below; a failure here fails the test.
          }
        })
      }
      return statement
    }) as typeof ledger.sqlite.prepare)
    try {
      const res = await call("/api/v1/services", {
        cookie: admin,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: {},
      })
      expect(held).toBe(true)
      expect(res.status).toBe(400)
      expect(res.json.error).toBe("Invalid input")
    } finally {
      spy.mockRestore()
      try {
        other.exec("rollback")
      } catch {
        // The lock was never taken.
      }
      other.close()
    }
    expect(
      ledger.sqlite
        .prepare("select count(*) from idempotency_keys where key = ?")
        .pluck()
        .get(key)
    ).toBe(1)
    // The key stayed reserved because the lock outlasted its release: the
    // retry is told the outcome is unknown rather than writing again.
    const retry = await call("/api/v1/services", {
      cookie: admin,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body: {},
    })
    expect(retry.status).toBe(409)
    expect(retry.json.error).toMatch(/failed or did not finish/)
  })

  it("releases a refusal's key when its answer cannot be stored", async () => {
    const ledger = ctx.server.workspaces.ledger(ws)
    const key = "refusal-store-released"
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    let failed = false
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (!failed && source.startsWith("update idempotency_keys")) {
        failed = true
        throw new Error("answer store failed")
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    try {
      const res = await call("/api/v1/services", {
        cookie: admin,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: {},
      })
      expect(failed).toBe(true)
      expect(res.status).toBe(400)
      expect(res.json.error).toBe("Invalid input")
    } finally {
      spy.mockRestore()
    }
    // A refusal wrote nothing: the same key is free and repeats the refusal.
    expect(
      ledger.sqlite
        .prepare("select count(*) from idempotency_keys where key = ?")
        .pluck()
        .get(key)
    ).toBe(0)
    const retry = await call("/api/v1/services", {
      cookie: admin,
      headers: { "x-dues-workspace": ws, "idempotency-key": key },
      body: {},
    })
    expect(retry.status).toBe(400)
    expect(retry.headers.get("idempotent-replayed")).toBeNull()
  })

  it("stores no key for a statement preview, which writes nothing", async () => {
    const ledger = ctx.server.workspaces.ledger(ws)
    const key = "preview-read-only"
    const body = {
      fileName: "alfa.csv",
      data: Buffer.from(
        [
          "operationDate,transactionDate,accountName,accountNumber,cardName,cardNumber,merchant,amount,currency,status,category,mcc,type,comment,bonusValue,bonusTitle",
          '06.01.2025,06.01.2025,"Текущий счёт",40800000000000000009,,,"Corner Shop",500,RUR,Выполнен,"Прочие расходы",,Списание,,,',
        ].join("\n"),
        "utf8"
      ).toString("base64"),
    }
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    let touched = false
    // A preview only reads: it must not reach the key tables, and a store
    // that would fail must not turn its answer into "the write was applied".
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (source.includes("idempotency_keys")) {
        touched = true
        if (source.startsWith("update idempotency_keys"))
          throw new Error("answer store failed")
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    try {
      const first = await call("/api/v1/spending/import/preview", {
        cookie: admin,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body,
      })
      expect(first.status).toBe(200)
      expect(first.json.format).toBe("alfa-csv")
      expect(first.json.groups[0].newRows).toBe(1)
      expect(touched).toBe(false)
      expect(first.text).not.toMatch(/applied/)
      // The same key is not a repeat of a write: the preview simply runs.
      const again = await call("/api/v1/spending/import/preview", {
        cookie: admin,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body,
      })
      expect(again.status).toBe(200)
      expect(again.headers.get("idempotent-replayed")).toBeNull()
      expect(again.json.groups).toEqual(first.json.groups)
    } finally {
      spy.mockRestore()
    }
  })

  it("keeps a refusal when the workspace check on its key release is busy", async () => {
    const ledger = ctx.server.workspaces.ledger(ws)
    const key = "refusal-check-busy"
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    const exists = ctx.server.workspaces.exists.bind(ctx.server.workspaces)
    let armed = false
    // Releasing the key fails on the ledger, and the control read that would
    // tell an archived workspace apart is busy too: the refusal must keep
    // its own answer rather than become a generic 500.
    const prepareSpy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (
        source === "delete from idempotency_keys where actor = ? and key = ?"
      ) {
        armed = true
        throw new Error("key release failed")
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    const existsSpy = vi
      .spyOn(ctx.server.workspaces, "exists")
      .mockImplementation((id: string) => {
        if (armed)
          throw new Database.SqliteError("database is locked", "SQLITE_BUSY")
        return exists(id)
      })
    try {
      // A duplicate name is refused with a 409, a status whose key is
      // released before the answer goes back.
      await call("/api/v1/services", {
        cookie: admin,
        headers: { "x-dues-workspace": ws },
        body: { name: "Busy release service" },
      })
      const res = await call("/api/v1/services", {
        cookie: admin,
        headers: { "x-dues-workspace": ws, "idempotency-key": key },
        body: { name: "Busy release service" },
      })
      expect(armed).toBe(true)
      expect(res.status).toBe(409)
      expect(res.json.error).toMatch(/already exists/)
    } finally {
      prepareSpy.mockRestore()
      existsSpy.mockRestore()
    }
  })

  it("still writes for a fresh session and a valid bearer token", async () => {
    const quinn = await person("quinn", "editor")
    // A reset ends the old session; signing in with the new password works.
    await ctx.server.control.resetPassword(quinn.id, "quinn password 5678")
    const fresh = await login("quinn", "quinn password 5678")

    const first = await call("/api/v1/services", {
      cookie: fresh,
      headers: { "x-dues-workspace": ws },
      body: { name: "Quinn's first" },
    })
    expect(first.status).toBe(201)
    expect(
      ctx.server.workspaces
        .ledger(ws)
        .store.listServices()
        .some((s) => s.name === "Quinn's first")
    ).toBe(true)

    const made = await call("/api/v1/tokens", {
      cookie: fresh,
      headers: { "x-dues-workspace": ws },
      body: { name: "quinn bot", scopes: ["write"] },
    })
    expect(made.status).toBe(201)
    const second = await call("/api/v1/services", {
      headers: { authorization: `Bearer ${made.json.token}` },
      body: { name: "Quinn's second" },
    })
    expect(second.status).toBe(201)

    const device = await call("/api/v1/me/notifications/devices", {
      cookie: fresh,
      body: browserSubscription(2),
    })
    expect(device.status).toBe(200)
    expect(
      ctx.server.sqlite
        .prepare("select count(*) from push_devices where user_id = ?")
        .pluck()
        .get(quinn.id)
    ).toBe(1)
  })
})
