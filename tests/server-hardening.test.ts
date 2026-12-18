import { randomBytes, randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { createDb, runMigrations } from "../server/db/client"
import { AttemptWindow } from "../server/http"
import { parseStatement } from "../server/importers"
import { SecretBox } from "../server/sealed"
import { SpendingStore } from "../server/spending"
import { Store } from "../server/store"
import { exportLedger, importLedger, ledgerDocument } from "../server/transfer"
import {
  accountInput,
  partyInput,
  paymentInput,
  serviceInput,
} from "../shared/domain"
import { manualEntryInput, moneyAccountInput } from "../shared/spending"

// Synthetic people and data only.

const ORIGIN = "http://localhost:5173"
const SECRET = "hardening-secret-hardening-secret-xx"
const BAD_TOKEN = "dues_badbadbadbadbadbadbadbadbad"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

async function start() {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const dir = mkdtempSync(join(tmpdir(), "dues-hardening-"))
  dirs.push(dir)
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: SECRET,
  })
  const app: App = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => "setup-token",
  })
  return { server, app }
}

const parse = (text: string) => {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function client(app: App) {
  return async (
    path: string,
    init: {
      method?: string
      body?: unknown
      cookie?: string
      ip?: string
      headers?: Record<string, string>
    } = {}
  ) => {
    const headers: Record<string, string> = { origin: ORIGIN, ...init.headers }
    if (init.body !== undefined && !headers["content-type"])
      headers["content-type"] = "application/json"
    if (init.cookie) headers.cookie = init.cookie
    if (init.ip) headers["x-real-ip"] = init.ip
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

describe("attempt windows", () => {
  it("counts per key and says when to come back", () => {
    const window = new AttemptWindow(2, 60_000)
    expect(window.hit("a", 0)).toBeNull()
    expect(window.hit("a", 1)).toBeNull()
    expect(window.blocked("a", 2)).toBe(60)
    expect(window.hit("a", 30_000)).toBe(30)
    expect(window.blocked("a", 60_000)).toBeNull()
    expect(window.hit("a", 60_000)).toBeNull()
  })

  it("drops expired windows first, then the oldest, never everyone", () => {
    const window = new AttemptWindow(1, 1_000, 3)
    window.hit("old", 0)
    window.hit("busy", 500)
    window.hit("busy", 600)
    window.hit("new", 900)
    // "old" has expired: it goes, and "busy" keeps its count.
    window.hit("fresh", 1_200)
    expect(window.size).toBe(3)
    expect(window.blocked("busy", 1_300)).not.toBeNull()
    // Nothing expired now: the oldest window goes to make room.
    window.hit("later", 1_350)
    expect(window.size).toBe(3)
    expect(window.blocked("busy", 1_400)).toBeNull()
    expect(window.blocked("new", 1_400)).not.toBeNull()
  })
})

describe("sealed values", () => {
  const box = new SecretBox(randomBytes(32))
  const sealed = box.seal("bot-token", "row-1")

  it("opens only the exact shape it sealed", () => {
    expect(box.open(sealed, "row-1")).toBe("bot-token")
    const [version, iv, tag, body] = sealed.split(".")
    const short = Buffer.from(tag, "base64url").subarray(0, 4)
    expect(
      box.open(
        [version, iv, short.toString("base64url"), body].join("."),
        "row-1"
      )
    ).toBeNull()
    expect(box.open(`${sealed}.extra`, "row-1")).toBeNull()
    const longIv = Buffer.concat([
      Buffer.from(iv, "base64url"),
      Buffer.alloc(4),
    ])
    expect(
      box.open(
        [version, longIv.toString("base64url"), tag, body].join("."),
        "row-1"
      )
    ).toBeNull()
  })
})

describe("server hardening", () => {
  let ctx: Awaited<ReturnType<typeof start>>
  let call: ReturnType<typeof client>
  let admin = ""
  let adminId = ""
  let workspace = ""
  let logins = 0

  const login = async (username: string, password: string) =>
    cookieOf(
      (
        await call("/api/session/password", {
          body: { login: username, password },
          ip: `10.2.0.${++logins}`,
        })
      ).headers
    )

  /** A member made from an admin's link, signed in. */
  const person = async (username: string) => {
    const { token } = ctx.server.control.createInvite(adminId, {
      kind: "account",
      days: 1,
    })
    const { user } = await ctx.server.control.signUp(
      token,
      { name: username, username, password: `${username} password 123` },
      () => {}
    )
    return {
      id: user.id,
      cookie: await login(username, `${username} password 123`),
    }
  }

  beforeAll(async () => {
    ctx = await start()
    call = client(ctx.app)
    await call("/api/setup", {
      body: {
        token: "setup-token",
        name: "Admin",
        username: "admin",
        password: "admin password 123",
      },
      ip: "10.3.0.1",
    })
    admin = await login("admin", "admin password 123")
    const me = (await call("/api/v1/me", { cookie: admin })).json
    adminId = me.user.id
    workspace = me.workspaces[0].id
  })

  afterAll(() => ctx.server.close())

  it("keeps the caching a picture, an icon or the templates ask for", async () => {
    const templates = await call("/api/v1/templates", { cookie: admin })
    expect(templates.status).toBe(200)
    expect(templates.headers.get("cache-control")).toBe("private, max-age=3600")
    const me = await call("/api/v1/me", { cookie: admin })
    expect(me.headers.get("cache-control")).toBe("no-store")
  })

  it("accepts JSON whatever the case of its media type", async () => {
    const res = await call("/api/v1/parties", {
      cookie: admin,
      body: { name: "Case Payer", currency: "USD" },
      headers: { "content-type": "Application/JSON; charset=UTF-8" },
    })
    expect(res.status).toBe(201)
  })

  it("limits guesses at the setup token", async () => {
    const statuses: number[] = []
    let last: Awaited<ReturnType<typeof call>> | undefined
    for (let i = 0; i < 11; i++) {
      last = await call("/api/setup", {
        body: { token: "guess", password: "some password 123" },
        ip: "10.4.0.1",
      })
      statuses.push(last.status)
    }
    expect(statuses.slice(0, 10).every((s) => s === 409)).toBe(true)
    expect(statuses[10]).toBe(429)
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0)
  })

  it("stops an address that keeps sending wrong tokens, on REST and MCP", async () => {
    const ledger = ctx.server.workspaces.ledger(workspace)
    const verify = vi.spyOn(ledger.tokens, "verify")
    const bearer = { authorization: `Bearer ${BAD_TOKEN}` }
    for (let i = 0; i < 20; i++)
      expect(
        (await call("/api/v1/services", { headers: bearer, ip: "10.5.0.1" }))
          .status
      ).toBe(401)
    const checked = verify.mock.calls.length
    const refused = await call("/api/v1/services", {
      headers: bearer,
      ip: "10.5.0.1",
    })
    expect(refused.status).toBe(429)
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0)
    const mcp = await call("/mcp", {
      body: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      headers: { ...bearer, accept: "application/json, text/event-stream" },
      ip: "10.5.0.1",
    })
    expect(mcp.status).toBe(429)
    // Refused before any ledger is opened to look the token up.
    expect(verify.mock.calls.length).toBe(checked)
    verify.mockRestore()
    // Another address is not held up by it.
    expect(
      (await call("/api/v1/services", { headers: bearer, ip: "10.5.0.2" }))
        .status
    ).toBe(401)
  })

  it("refuses a month that is not on the calendar", async () => {
    for (const month of ["2026-13", "2026-00", "0026-01", "2026-1"])
      expect(
        (await call(`/api/v1/spending?month=${month}`, { cookie: admin }))
          .status,
        month
      ).toBe(400)
    expect(
      (await call("/api/v1/spending?month=2026-12", { cookie: admin })).status
    ).toBe(200)
  })

  it("moves the internal address with a new username and frees the old one", async () => {
    const ann = await person("ann")
    const renamed = await call("/api/v1/me", {
      method: "PATCH",
      cookie: ann.cookie,
      body: { username: "annika" },
    })
    expect(renamed.status).toBe(200)
    const row = ctx.server.sqlite
      .prepare(
        `select username, "displayUsername" as shown, email from auth_users where id = ?`
      )
      .get(ann.id)
    expect(row).toEqual({
      username: "annika",
      shown: "annika",
      email: "annika@users.dues.local",
    })
    // Someone new may take the old name now.
    const again = await person("ann")
    expect(again.id).not.toBe(ann.id)
    // An address left behind by an older rename still counts as taken.
    ctx.server.sqlite
      .prepare(`update auth_users set username = 'bo' where id = ?`)
      .run(again.id)
    ctx.server.sqlite
      .prepare(
        `update auth_users set email = 'zed@users.dues.local' where id = ?`
      )
      .run(again.id)
    const taken = await call("/api/v1/me", {
      method: "PATCH",
      cookie: ann.cookie,
      body: { username: "zed" },
    })
    expect(taken.status).toBe(400)
    expect(taken.json.error).toBe("This username is taken")
  })

  it("counts an expired session as ended", async () => {
    const cid = await person("cid")
    const control = ctx.server.control
    const session = ctx.server.sqlite
      .prepare(`select id from auth_sessions where "userId" = ? limit 1`)
      .get(cid.id) as { id: string }
    expect(control.sessionLive(session.id, cid.id)).toBe(true)
    expect(control.sessionLive(session.id, adminId)).toBe(false)
    ctx.server.sqlite
      .prepare(`update auth_sessions set "expiresAt" = ? where id = ?`)
      .run(new Date(Date.now() - 1000).toISOString(), session.id)
    expect(control.sessionLive(session.id, cid.id)).toBe(false)
  })

  it("refuses control writes inside a transaction another request holds", async () => {
    const dee = await person("dee")
    const { control, sqlite } = ctx.server
    const { token } = control.createInvite(adminId, {
      kind: "join",
      workspaceId: workspace,
      days: 1,
    })
    sqlite.exec("begin")
    try {
      for (const write of [
        () => control.accept(token, dee.id),
        () => control.setDisabled(adminId, dee.id, true),
        () => control.secureDelivery(dee.id),
        () => control.setServerRole(adminId, dee.id, "admin"),
        () => control.setRole(workspace, adminId, adminId, "owner"),
        () => control.removeMember(workspace, adminId, dee.id),
        () => control.updateProfile(dee.id, { name: "Dee" }),
      ])
        expect(write).toThrow(/Another operation is in progress/)
      const res = await call("/api/v1/admin/invites", {
        cookie: admin,
        body: { days: 1 },
      })
      expect(res.status).toBe(409)
    } finally {
      sqlite.exec("rollback")
    }
    // Nothing above went through.
    expect(control.roleIn(workspace, dee.id)).toBeNull()
    expect(control.isActive(dee.id)).toBe(true)
    expect(control.accept(token, dee.id)).toBe(workspace)
  })

  it("ends a deleted account's sessions and settings before its files go", async () => {
    const eve = await person("eve")
    const { control, sqlite, workspaces } = ctx.server
    control.setTourDone(eve.id, true)
    const archive = vi
      .spyOn(workspaces, "archive")
      .mockRejectedValue(new Error("disk full"))
    try {
      await expect(control.deleteUser(adminId, eve.id)).rejects.toThrow(
        "disk full"
      )
    } finally {
      archive.mockRestore()
    }
    const count = (table: string, column = "user_id") =>
      (
        sqlite
          .prepare(`select count(*) as n from ${table} where ${column} = ?`)
          .get(eve.id) as { n: number }
      ).n
    expect(count("auth_sessions", '"userId"')).toBe(0)
    expect(count("user_prefs")).toBe(0)
    expect(count("push_devices")).toBe(0)
    expect(count("calendar_feeds")).toBe(0)
    expect(count("notification_channels")).toBe(0)
    expect(control.isActive(eve.id)).toBe(false)
    expect((await call("/api/v1/me", { cookie: eve.cookie })).status).toBe(401)
  })

  it("disables Better Auth update-user and change-email routes (404)", async () => {
    const upd = await call("/api/auth/update-user", {
      cookie: admin,
      body: { name: "Renamed" },
    })
    expect(upd.status).toBe(404)
    const email = await call("/api/auth/change-email", {
      cookie: admin,
      body: { newEmail: "new@example.com" },
    })
    expect(email.status).toBe(404)
  })

  it("validates /api/v1/payments/lookup ids (rejects empty or >500 with 400)", async () => {
    expect(
      (await call("/api/v1/payments/lookup", { cookie: admin })).status
    ).toBe(400)
    expect(
      (await call("/api/v1/payments/lookup?id=", { cookie: admin })).status
    ).toBe(400)
    const many = Array.from({ length: 501 }, (_, i) => `id=p${i}`).join("&")
    expect(
      (await call(`/api/v1/payments/lookup?${many}`, { cookie: admin })).status
    ).toBe(400)
  })

  it("never renews the session of a blocked account", async () => {
    const { id, cookie } = await person("renewal")
    const sqlite = ctx.server.control.sqlite
    // A session a day and a half into its thirty: due for renewal.
    const age = () =>
      sqlite
        .prepare('update auth_sessions set "expiresAt" = ? where "userId" = ?')
        .run(new Date(Date.now() + 28.5 * 86_400_000).toISOString(), id)
    age()
    const renewed = await call("/api/v1/me", { cookie })
    expect(renewed.status).toBe(200)
    expect(renewed.headers.getSetCookie().join()).toMatch(/session_token=/)
    // Blocked while the session row is still there (blocking deletes it
    // too; this is the check behind that).
    age()
    sqlite
      .prepare('update auth_users set "disabledAt" = ? where id = ?')
      .run(new Date().toISOString(), id)
    const blocked = await call("/api/v1/me", { cookie })
    expect(blocked.status).toBe(401)
    expect(blocked.headers.getSetCookie()).toEqual([])
  })

  it("answers GET /api/health with 200 { ok: true }", async () => {
    const res = await call("/api/health", { ip: "198.51.100.10" })
    expect(res.status).toBe(200)
    expect(res.json).toEqual({ ok: true })
  })

  it("rate limits random unknown workspace UUIDs in Bearer tokens via scopedTokenFailures", async () => {
    const ip = "198.51.100.77"
    const suffix = "a".repeat(24)
    for (let i = 0; i < 60; i++) {
      const res = await call("/api/v1/ledger", {
        ip,
        headers: {
          authorization: `Bearer dues_${randomUUID()}.${suffix}`,
        },
      })
      expect(res.status).toBe(401)
    }
    const blocked = await call("/api/v1/ledger", {
      ip,
      headers: {
        authorization: `Bearer dues_${randomUUID()}.${suffix}`,
      },
    })
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get("retry-after")).toBeTruthy()
  })
})

describe("ledger reads and backups", () => {
  const migrations = join(process.cwd(), "drizzle")
  const fresh = () => {
    const { db } = createDb(":memory:")
    runMigrations(db, migrations)
    const store = new Store(db)
    return { db, store, spending: new SpendingStore(db, store) }
  }

  it("starts all time no earlier than 1970 whatever year was typed", () => {
    const { spending } = fresh()
    const card = spending.createAccount(
      moneyAccountInput.parse({ name: "Card", currency: "USD" })
    ).id
    spending.addEntry(
      manualEntryInput.parse({
        accountId: card,
        occurredOn: "0026-03-01",
        amountMinor: -500,
        description: "Typo year",
      })
    )
    expect(spending.bounds("2026-12-10").first).toBe("1900-01")
  })

  it("brings a guessed payment link back as a guess, and checks the file's own duplicates", () => {
    const { store, spending, db } = fresh()
    const service = store.createService(serviceInput.parse({ name: "Notes" }))
    const account = store.createAccount(
      accountInput.parse({ serviceId: service.id, label: "Main" })
    )
    const payment = store.createPayment(
      paymentInput.parse({
        accountId: account.id,
        paidOn: "2026-03-02",
        amountMinor: 999,
        currency: "USD",
      })
    )
    const card = spending.createAccount(
      moneyAccountInput.parse({ name: "Card", currency: "USD" })
    ).id
    spending.addEntry(
      manualEntryInput.parse({
        accountId: card,
        occurredOn: "2026-03-02",
        amountMinor: -999,
        description: "NOTES APP",
        purpose: "subscription",
      })
    )
    db.$client
      .prepare("update splits set payment_id = ?, match_doubt = 1")
      .run(payment.id)
    const doc = ledgerDocument.parse(
      JSON.parse(JSON.stringify(exportLedger(store)))
    )
    expect(doc.spending!.entries[0].splits[0].matchDoubt).toBe(true)

    const copy = fresh()
    expect(importLedger(copy.store, doc, { dryRun: false }).errors).toEqual([])
    expect(
      copy.db.$client.prepare("select match_doubt as doubt from splits").get()
    ).toEqual({ doubt: 1 })

    // Two services with one name, two lines paying one payment.
    const twice = structuredClone(doc)
    twice.services.push({ ...twice.services[0], id: "svc-twin" })
    const line = twice.spending!.entries[0]
    twice.spending!.entries.push({
      ...line,
      id: "entry-twin",
      fingerprint: "twin",
      splits: line.splits.map((s) => ({ ...s, id: "split-twin" })),
    })
    const report = importLedger(fresh().store, twice, { dryRun: true })
    expect(report.errors).toContain('Service "Notes" appears twice in the file')
    expect(report.errors).toContain(
      `Entry entry-twin: payment ${payment.id} is already linked to another line`
    )
  })

  it("restores older backups with historical currencies and skips unsafe saved rules at runtime", () => {
    const { store } = fresh()
    const doc = JSON.parse(JSON.stringify(exportLedger(store)))
    doc.settings.reportingCurrency = "BYR"
    doc.spending.rules.push({
      id: "rule-1",
      field: "text",
      op: "regex",
      value: "(a+)+$",
      direction: "any",
      priority: 0,
    })
    const parsed = ledgerDocument.safeParse(doc)
    expect(parsed.success).toBe(true)
    const copy = fresh()
    expect(
      importLedger(copy.store, parsed.data!, { dryRun: false }).errors
    ).toEqual([])
    // Duplicate service id inside the same document is caught in dryRun.
    const dupId = structuredClone(parsed.data!)
    dupId.services.push(
      { id: "svc-dup", name: "Alpha" },
      { id: "svc-dup", name: "Beta" }
    )
    const dupReport = importLedger(fresh().store, dupId, { dryRun: true })
    expect(dupReport.errors).toContain(
      'Service id "svc-dup" appears twice in the file'
    )
  })

  it("agrees between dryRun and commit when a deduplicated entry is referenced by claim_lines or shareOf", () => {
    const target = fresh()
    const payer = target.store.createParty(partyInput.parse({ name: "Alex" }))
    const card = target.spending.createAccount(
      moneyAccountInput.parse({ name: "Card", currency: "USD" })
    )
    const existing = target.spending.addEntry(
      manualEntryInput.parse({
        accountId: card.id,
        occurredOn: "2026-05-01",
        amountMinor: -5000,
        description: "DINNER",
        reimburseById: payer.id,
      })
    )
    const baseDoc = ledgerDocument.parse(
      JSON.parse(JSON.stringify(exportLedger(target.store)))
    )
    const origEntry = baseDoc.spending!.entries.find(
      (e) => e.id === existing.id
    )!

    // Case 1: duplicate entry (new id & split id, same accountId + fingerprint)
    // referenced by a claim_lines entry -> dryRun and commit must report the same error.
    const claimDoc = structuredClone(baseDoc)
    claimDoc.spending!.entries = [
      {
        ...origEntry,
        id: "entry-dup-1",
        splits: [
          {
            ...origEntry.splits[0],
            id: "split-dup-1",
            reimburseById: payer.id,
          },
        ],
      },
    ]
    claimDoc.claims.push({
      id: "claim-dup-1",
      partyId: payer.id,
      currency: "USD",
      requestedOn: "2026-05-02",
      lines: [{ splitId: "split-dup-1", amountMinor: 5000 }],
      settlements: [],
    })
    const dryClaim = importLedger(target.store, claimDoc, { dryRun: true })
    const commitClaim = importLedger(target.store, claimDoc, { dryRun: false })
    expect(dryClaim.errors).toContain(
      "Request claim-dup-1: unknown statement line split-dup-1"
    )
    expect(commitClaim.errors).toEqual(dryClaim.errors)

    // Case 2: new entry with shareOf pointing to a deduplicated entry's skipped split
    // -> both dryRun and commit succeed without error, nulling shareOf on commit.
    const shareDoc = structuredClone(baseDoc)
    shareDoc.spending!.entries = [
      {
        ...origEntry,
        id: "entry-dup-2",
        splits: [{ ...origEntry.splits[0], id: "split-dup-2" }],
      },
      {
        ...origEntry,
        id: "entry-share-2",
        occurredOn: "2026-05-02",
        amountMinor: 2500,
        description: "ALEX SHARE",
        fingerprint: "fp-share-2",
        splits: [
          {
            ...origEntry.splits[0],
            id: "split-share-2",
            amountMinor: 2500,
            purpose: "spend",
            shareOf: "split-dup-2",
            reimburseById: null,
          },
        ],
      },
    ]
    const dryShare = importLedger(target.store, shareDoc, { dryRun: true })
    expect(dryShare.errors).toEqual([])
    const commitShare = importLedger(target.store, shareDoc, { dryRun: false })
    expect(commitShare.errors).toEqual([])
    expect(
      target.db.$client
        .prepare("select share_of as shareOf from splits where id = ?")
        .get("split-share-2")
    ).toEqual({ shareOf: null })
  })

  it("reports cycles in categories.parentId and payments.refundOfId in dryRun", () => {
    const source = fresh()
    const service = source.store.createService(
      serviceInput.parse({ name: "Cloud" })
    )
    const account = source.store.createAccount(
      accountInput.parse({ serviceId: service.id, label: "Main" })
    )
    const doc = ledgerDocument.parse(
      JSON.parse(JSON.stringify(exportLedger(source.store)))
    )
    doc.spending!.categories.push(
      {
        id: "cat-cycle-a",
        name: "Cycle A",
        kind: "expense",
        parentId: "cat-cycle-b",
      },
      {
        id: "cat-cycle-b",
        name: "Cycle B",
        kind: "expense",
        parentId: "cat-cycle-a",
      }
    )
    doc.payments.push(
      {
        id: "pay-cycle-a",
        accountId: account.id,
        kind: "refund",
        status: "paid",
        paidOn: "2026-05-01",
        amountMinor: 1000,
        currency: "USD",
        seats: 1,
        source: "manual",
        offBudget: false,
        fromBalance: false,
        refundOfId: "pay-cycle-b",
      },
      {
        id: "pay-cycle-b",
        accountId: account.id,
        kind: "refund",
        status: "paid",
        paidOn: "2026-05-02",
        amountMinor: 1000,
        currency: "USD",
        seats: 1,
        source: "manual",
        offBudget: false,
        fromBalance: false,
        refundOfId: "pay-cycle-a",
      }
    )
    const report = importLedger(fresh().store, doc, { dryRun: true })
    expect(report.errors).toContain("Category cat-cycle-a: parent cycle")
    expect(report.errors).toContain("Category cat-cycle-b: parent cycle")
    expect(report.errors).toContain("Payment pay-cycle-a: linked payment cycle")
    expect(report.errors).toContain("Payment pay-cycle-b: linked payment cycle")
  })
})

describe("statement files", () => {
  it("skips rows on days that do not exist", async () => {
    const csv = [
      "Date;Debit card number;Debit;Credit;Amount;Description",
      "2025-02-30;1234567812345678;150,00;;150,00;Ghost",
      "2025-03-01;1234567812345678;90,00;;90,00;Coffee",
    ].join("\n")
    const parsed = await parseStatement(new TextEncoder().encode(csv))
    const rows = parsed.groups.flatMap((g) => g.rows)
    expect(rows.map((r) => r.description)).toEqual(["Coffee"])
  })
})
