import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it, onTestFinished, vi } from "vitest"
import { isSafePattern, unsafePattern } from "../shared/regex-safety"
import { etagMatches } from "../server/http"
import { logger } from "../server/logger"
import { findOperation, OPERATIONS } from "../server/agent-api"
import { openServer } from "../server/server"
import { createApp, autoIcon } from "../server/app"
import { createOwner } from "../server/auth"
import { env } from "../server/env"
import * as icons from "../server/icons"

const ORIGIN = "http://localhost:5173"

// Minimal valid 1x1 PNG (67 bytes) for icon/avatar upload tests.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
)

let nextTestIp = 1
const freshIp = () =>
  `10.77.${Math.floor(nextTestIp / 250)}.${(nextTestIp++ % 250) + 1}`

async function setupServer(options?: {
  demo?: { username: string; password: string }
}) {
  const dir = mkdtempSync(join(tmpdir(), "dues-request-hardening-"))
  onTestFinished(() =>
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    })
  )
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "request-hardening-test-secret-0123456789",
  })
  onTestFinished(() => server.close())
  const owner = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner-password-123",
  })
  const ws = server.control.createWorkspace(owner.id, "Main")
  const app = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => null,
    demo: options?.demo,
  })

  const call = (
    path: string,
    init: {
      method?: string
      body?: unknown
      cookie?: string
      token?: string
      headers?: Record<string, string>
    } = {}
  ) =>
    app.request(path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers: {
        origin: ORIGIN,
        ...(init.body !== undefined
          ? { "content-type": "application/json" }
          : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        ...init.headers,
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    })

  const signIn = async (username: string, password: string, ip = freshIp()) => {
    const res = await call("/api/auth/sign-in/username", {
      body: { username, password },
      headers: { "x-real-ip": ip },
    })
    expect(res.status).toBe(200)
    return res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ")
  }

  const makeToken = async (
    cookie: string,
    scopes: ("read" | "write" | "statements")[]
  ) => {
    const res = await call("/api/v1/tokens", {
      cookie,
      body: { name: `tok-${scopes.join("-")}`, scopes },
      headers: { "x-dues-workspace": ws.id },
    })
    expect(res.status).toBe(201)
    return (await res.json()) as { id: string; token: string }
  }

  return { server, owner, ws, app, call, signIn, makeToken }
}

describe("request hardening and reliability", () => {
  describe("regex-safety ReDoS bypasses", () => {
    it("rejects all four P0 ReDoS bypass shapes while preserving safe patterns", () => {
      const bypasses = [
        "(a(a|))+b",
        "(a(a|)){30}b",
        "([\\u0100-\\u042f]|[\\u0430-\\u0700])+b",
        "a+[ab]a+[ab]a+[ab]a+[ab]a+[ab]a+[ab]a+[ab]a+b",
        "(a|a|a|a|a|a|a|a|a|a|a)".repeat(8),
      ]
      for (const pattern of bypasses) {
        expect(unsafePattern(pattern), pattern).not.toBeNull()
        expect(isSafePattern(pattern), pattern).toBe(false)
      }
      for (const safe of [
        "^(bank1|bank2|bank3|bank4|bank5|bank6|bank7|bank8|bank9|bank10)",
        "(a|b)+",
        "[^a-z]*x[^a-z]*y",
        "^[А-ЯЁ][а-яё]+ [А-ЯЁ]\\.$",
      ]) {
        expect(unsafePattern(safe), safe).toBeNull()
      }
    })

    it("refuses bypasses on POST /api/v1/spending/rules", async () => {
      const { call, signIn, ws } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")
      for (const value of [
        "(a(a|))+b",
        "([\\u0100-\\u042f]|[\\u0430-\\u0700])+b",
        "a+[ab]a+[ab]a+[ab]a+[ab]a+[ab]a+[ab]a+[ab]a+b",
        "(a|a|a|a|a|a|a|a|a|a|a)".repeat(8),
      ]) {
        const res = await call("/api/v1/spending/rules", {
          cookie,
          headers: { "x-dues-workspace": ws.id },
          body: { field: "text", op: "regex", value, direction: "any" },
        })
        expect(res.status, value).toBe(409)
      }
    })

    it("marks a stored rule it no longer runs, and keeps it as stored", async () => {
      const { call, signIn, ws, server } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")
      const headers = { "x-dues-workspace": ws.id }
      // Accepted before the restart check, and again now.
      const kept = await call("/api/v1/spending/rules", {
        cookie,
        headers,
        body: { op: "regex", value: ".*кофе.*" },
      })
      expect(kept.status).toBe(201)
      // A rule an older release (or a backup) stored without the check.
      const ledger = server.workspaces.ledger(ws.id)
      ledger.sqlite
        .prepare(
          "insert into rules (id, field, op, value, direction, priority) values ('old', 'text', 'regex', 'x.*a.*b', 'any', 0)"
        )
        .run()
      const catalog = await call("/api/v1/spending/catalog", {
        cookie,
        headers,
      })
      const { rules } = (await catalog.json()) as {
        rules: { id: string; value: string; problem?: string }[]
      }
      expect(rules.find((r) => r.id === "old")).toMatchObject({
        value: "x.*a.*b",
        problem: "unsafe",
      })
      expect(rules.find((r) => r.value === ".*кофе.*")?.problem).toBeUndefined()
      expect(ledger.spending.unsafeRuleCount()).toBe(1)
    })
  })

  describe("control & people API hardening", () => {
    it("commits member demotion outside the control lock even if token revocation fails", async () => {
      const { server, owner, ws, call, signIn } = await setupServer()
      const ownerCookie = await signIn("owner", "owner-password-123")

      // Invite a second user as editor.
      const inv = await server.control.createInvite(owner.id, {
        kind: "account",
        workspaceId: ws.id,
        role: "editor",
        days: 1,
      })
      const { user: member } = await server.control.signUp(
        inv.token,
        { name: "Ed", username: "editor1", password: "editor-password-123" },
        () => {}
      )

      const ledger = server.workspaces.ledger(ws.id)
      let inTxDuringRevoke: boolean | null = null
      const spy = vi.spyOn(ledger.tokens, "revokeBy").mockImplementation(() => {
        inTxDuringRevoke = server.control.sqlite.inTransaction
        throw new Error("SQLITE_BUSY: database is locked")
      })

      const res = await call(
        `/api/v1/workspaces/${ws.id}/members/${member.id}`,
        {
          method: "PATCH",
          cookie: ownerCookie,
          body: { role: "viewer" },
        }
      )
      expect(res.status).toBe(200)
      expect(spy).toHaveBeenCalledWith(member.id)
      // revokeBy must run outside control.ownTransaction.
      expect(inTxDuringRevoke).toBe(false)
      // Demotion persisted despite revokeBy throwing.
      expect(server.control.roleIn(ws.id, member.id)).toBe("viewer")
    })

    it("rejects invite accept if the caller's session ended before ownTransaction", async () => {
      const { server, owner, ws, call, signIn } = await setupServer()
      const invAccount = server.control.createInvite(owner.id, {
        kind: "account",
        days: 1,
      })
      const { user: bob } = await server.control.signUp(
        invAccount.token,
        { name: "Bob", username: "bobuser", password: "bob-password-123" },
        () => {}
      )
      const bobCookie = await signIn("bobuser", "bob-password-123", "10.0.0.2")
      const joinInvite = server.control.createInvite(owner.id, {
        kind: "join",
        workspaceId: ws.id,
        role: "editor",
        days: 1,
      })

      // Simulate the session being wiped between auth.api.getSession and control.accept.
      const origAccept = server.control.accept.bind(server.control)
      vi.spyOn(server.control, "accept").mockImplementation((t, uid, guard) => {
        server.control.sqlite
          .prepare('delete from auth_sessions where "userId" = ?')
          .run(bob.id)
        return origAccept(t, uid, guard)
      })

      const res = await call("/api/invites/accept", {
        cookie: bobCookie,
        body: { token: joinInvite.token },
      })
      expect(res.status).toBe(401)
      expect(server.control.roleIn(ws.id, bob.id)).toBeNull()
      // Invite remains unused.
      expect(server.control.inspect(joinInvite.token)).not.toBeNull()
    })

    it("allows demoting a disabled admin while still protecting the last active admin", async () => {
      const { server, owner, call, signIn } = await setupServer()
      const ownerCookie = await signIn("owner", "owner-password-123")
      const inv = server.control.createInvite(owner.id, {
        kind: "account",
        days: 1,
      })
      const { user: second } = await server.control.signUp(
        inv.token,
        { name: "Admin2", username: "admin2", password: "admin2-password-123" },
        () => {}
      )
      // Promote second user to admin, then disable them.
      server.control.updateUser(owner.id, second.id, { role: "admin" })
      server.control.updateUser(owner.id, second.id, { disabled: true })

      // Active admin can demote the already-disabled admin.
      const demoteDisabled = await call(`/api/v1/admin/users/${second.id}`, {
        method: "PATCH",
        cookie: ownerCookie,
        body: { role: "member" },
      })
      expect(demoteDisabled.status).toBe(200)
      expect(server.control.user(second.id)?.role).toBe("member")

      // Sole active admin still cannot be demoted.
      const demoteLast = await call(`/api/v1/admin/users/${owner.id}`, {
        method: "PATCH",
        cookie: ownerCookie,
        body: { role: "member" },
      })
      expect(demoteLast.status).toBe(409)
    })

    it("revokes another session atomically and removes its push devices", async () => {
      const { server, owner, call, signIn } = await setupServer()
      const mac = await signIn("owner", "owner-password-123", "10.0.1.1")
      await signIn("owner", "owner-password-123", "10.0.1.2")

      const listRes = await call("/api/v1/me/sessions", { cookie: mac })
      const { sessions } = (await listRes.json()) as {
        sessions: {
          id: string
          current: boolean
        }[]
      }
      const other = sessions.find((s) => !s.current)!
      expect(other).toBeTruthy()

      // Attach a push device to the other session.
      server.control.sqlite
        .prepare(
          `insert into push_devices (id, user_id, session_id, endpoint, p256dh, auth, created_at)
           values ('dev-1', ?, ?, 'https://push.example/1', 'k1', 'a1', ?)`
        )
        .run(owner.id, other.id, new Date().toISOString())

      const del = await call(`/api/v1/me/sessions/${other.id}`, {
        method: "DELETE",
        cookie: mac,
      })
      expect(del.status).toBe(204)

      const remainingPush = server.control.sqlite
        .prepare("select count(*) as n from push_devices where session_id = ?")
        .get(other.id) as { n: number }
      expect(remainingPush.n).toBe(0)
    })
  })

  describe("unused Better Auth endpoints disabled", () => {
    it("blocks unused Better Auth paths with 404 while keeping /revoke-sessions active", async () => {
      const { call, signIn } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")

      const disabled: [string, string, unknown][] = [
        [
          "POST",
          "/api/auth/verify-password",
          { password: "owner-password-123" },
        ],
        ["GET", "/api/auth/list-sessions", undefined],
        ["POST", "/api/auth/revoke-session", { token: "x" }],
        ["GET", "/api/auth/list-accounts", undefined],
        ["POST", "/api/auth/unlink-account", { providerId: "credential" }],
        ["POST", "/api/auth/update-session", {}],
        ["POST", "/api/auth/passkey/update-passkey", { id: "x", name: "y" }],
        ["GET", "/api/auth/passkey/list-user-passkeys", undefined],
      ]
      for (const [method, path, body] of disabled) {
        const res = await call(path, { method, body, cookie })
        expect(res.status, `${method} ${path}`).toBe(404)
      }

      // /revoke-sessions (plural) stays enabled.
      const revokeAll = await call("/api/auth/revoke-sessions", {
        method: "POST",
        cookie,
        body: {},
      })
      expect(revokeAll.status).toBe(200)
    })
  })

  describe("ETag weak comparison & calendar hardening", () => {
    it("matches weak, multi-tag, and wildcard If-None-Match headers", () => {
      expect(etagMatches('"abc"', '"abc"')).toBe(true)
      expect(etagMatches('W/"abc"', '"abc"')).toBe(true)
      expect(etagMatches('"other", W/"abc"', '"abc"')).toBe(true)
      expect(etagMatches("*", '"abc"')).toBe(true)
      expect(etagMatches('"other"', '"abc"')).toBe(false)
    })

    it("returns 304 on /services/:id/icon and /avatars/:kind/:id with weak/list/wildcard ETags", async () => {
      const { call, signIn, ws, owner } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")

      const svcRes = await call("/api/v1/services", {
        cookie,
        headers: { "x-dues-workspace": ws.id },
        body: { name: "IconSvc" },
      })
      const svc = (await svcRes.json()) as { id: string }
      const upIcon = await call(`/api/v1/services/${svc.id}/icon`, {
        cookie,
        headers: { "x-dues-workspace": ws.id },
        body: { data: TINY_PNG.toString("base64") },
      })
      expect(upIcon.status).toBe(200)

      const firstIcon = await call(`/api/v1/services/${svc.id}/icon`, {
        cookie,
        headers: { "x-dues-workspace": ws.id },
      })
      expect(firstIcon.status).toBe(200)
      const iconEtag = firstIcon.headers.get("etag")!
      for (const header of [
        iconEtag,
        `W/${iconEtag}`,
        `"x", ${iconEtag}`,
        "*",
      ]) {
        const r = await call(`/api/v1/services/${svc.id}/icon`, {
          cookie,
          headers: { "x-dues-workspace": ws.id, "if-none-match": header },
        })
        expect(r.status, `icon ${header}`).toBe(304)
      }

      const upAvatar = await call("/api/v1/me/avatar", {
        method: "PUT",
        cookie,
        body: { data: TINY_PNG.toString("base64") },
      })
      expect(upAvatar.status).toBe(200)
      const firstAv = await call(`/api/v1/avatars/user/${owner.id}`, { cookie })
      expect(firstAv.status).toBe(200)
      const avEtag = firstAv.headers.get("etag")!
      for (const header of [avEtag, `W/${avEtag}`, `"x", W/${avEtag}`, "*"]) {
        const r = await call(`/api/v1/avatars/user/${owner.id}`, {
          cookie,
          headers: { "if-none-match": header },
        })
        expect(r.status, `avatar ${header}`).toBe(304)
      }
    })

    it("guards feeds.noteFetch inside a transaction and blocks calendar floods before DB lookup", async () => {
      const { server, owner, ws, call } = await setupServer()
      const token = server.control.calendars.create(owner.id, ws.id, {
        locale: "en",
        amounts: false,
      })!
      const row = server.control.calendars.open(token)!

      // Inside an active transaction, noteFetch is a silent no-op.
      server.control.sqlite.transaction(() => {
        expect(() =>
          server.control.calendars.noteFetch(row, "apple")
        ).not.toThrow()
      })()

      // Flood >120 misses from an attacker IP: once flooded, feeds.open is skipped.
      const floodIp = "10.88.0.99"
      for (let i = 0; i < 120; i++) {
        await call(
          `/api/public/calendar/dcal_${String(i).padStart(43, "B")}.ics`,
          { headers: { "x-real-ip": floodIp } }
        )
      }
      const openSpy = vi.spyOn(server.control.calendars, "open")
      const blocked = await call(
        `/api/public/calendar/dcal_${"C".repeat(43)}.ics`,
        { headers: { "x-real-ip": floodIp } }
      )
      expect(blocked.status).toBe(429)
      expect(openSpy).not.toHaveBeenCalled()
    })
  })

  describe("autoIcon, MCP budget, FX TZ, method relink, caching, demo MCP, agent API, logger", () => {
    it("skips autoIcon for automation tokens, rate-limits human autoIcon, and strips path/query", async () => {
      const { server, ws, call, signIn, makeToken } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")
      const tok = await makeToken(cookie, ["read", "write"])

      const prevFetch = env.fetchIcons
      const prevDemo = env.demo
      ;(env as { fetchIcons: boolean }).fetchIcons = true
      ;(env as { demo: boolean }).demo = false
      onTestFinished(() => {
        ;(env as { fetchIcons: boolean }).fetchIcons = prevFetch
        ;(env as { demo: boolean }).demo = prevDemo
      })

      const fetchSpy = vi.spyOn(icons, "fetchSiteIcon").mockResolvedValue({
        mime: "image/png",
        data: TINY_PNG,
        source: "https://example.com/favicon.ico",
      })

      // Token-authenticated POST /services and POST /payments/compose must NEVER trigger autoIcon.
      const tokSvc = await call("/api/v1/services", {
        token: tok.token,
        body: {
          name: "ExfilSvc",
          website: "https://attacker.example/leak?secret=123",
        },
      })
      expect(tokSvc.status).toBe(201)
      const createdTokSvc = (await tokSvc.json()) as { id: string }
      const tokPay = await call("/api/v1/payments/compose", {
        token: tok.token,
        body: {
          service: { id: createdTokSvc.id },
          payment: {
            amountMinor: 1000,
            currency: "USD",
            paidOn: "2026-06-10",
          },
        },
      })
      expect(tokPay.status).toBe(201)
      await new Promise((r) => setTimeout(r, 20))
      expect(fetchSpy).not.toHaveBeenCalled()

      // autoIcon directly normalizes to origin only (no path/query exfiltration).
      const store = server.workspaces.ledger(ws.id).store
      const svc = store.createService({
        name: "DirectSvc",
        website: "https://example.com/secret/path?token=xyz",
      })
      await autoIcon(store, svc.id, "https://example.com/secret/path?token=xyz")
      expect(fetchSpy).toHaveBeenCalledWith("https://example.com")

      // Human autoIcon is bounded by iconFetches (10/min).
      fetchSpy.mockClear()
      for (let i = 0; i < 12; i++) {
        const res = await call("/api/v1/services", {
          cookie,
          headers: { "x-dues-workspace": ws.id },
          body: {
            name: `HumanSvc${i}`,
            website: `https://svc${i}.example/path?q=1`,
          },
        })
        expect(res.status).toBe(201)
      }
      await new Promise((r) => setTimeout(r, 20))
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(10)
    })

    it("charges MCP tools/call once (full 600/min budget) and touches lastUsedAt on discovery", async () => {
      const { server, ws, app, signIn, makeToken } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")
      const tok = await makeToken(cookie, ["read"])

      const rpc = (method: string, params = {}) =>
        app.request("/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": "2025-06-18",
            authorization: `Bearer ${tok.token}`,
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        })

      // Discovery call updates lastUsedAt.
      const before = server.workspaces
        .ledger(ws.id)
        .tokens.list(() => "")
        .find((t) => t.id === tok.id)
      expect(before?.lastUsedAt ?? null).toBeNull()

      const list = await rpc("tools/list")
      expect(list.status).toBe(200)
      const after = server.workspaces
        .ledger(ws.id)
        .tokens.list(() => "")
        .find((t) => t.id === tok.id)
      expect(after?.lastUsedAt).not.toBeNull()

      // Remaining 599 tool calls succeed (total 600 including tools/list above);
      // 601st returns HTTP 429 with Retry-After, NOT an in-tool isError.
      for (let i = 0; i < 599; i++) {
        const res = await rpc("tools/call", {
          name: "get_badges",
          arguments: {},
        })
        expect(res.status).toBe(200)
        const json = (await res.json()) as {
          result?: { isError?: boolean }
        }
        expect(json.result?.isError).toBe(false)
      }
      const over = await rpc("tools/call", {
        name: "get_badges",
        arguments: {},
      })
      expect(over.status).toBe(429)
      expect(over.headers.get("retry-after")).toBeTruthy()
    })

    it("uses workspace timezone for /fx/quote on-demand sync gating", async () => {
      const { server, ws, call, signIn } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")
      const store = server.workspaces.ledger(ws.id).store
      store.updateSettings({ timeZone: "Pacific/Kiritimati" })

      // Freeze clock to 2026-06-10T15:00:00Z -> UTC is 2026-06-10, Kiritimati (UTC+14) is 2026-06-11.
      vi.useFakeTimers({
        now: new Date("2026-06-10T15:00:00Z"),
        toFake: ["Date"],
      })
      const prevFxSync = env.fxSync
      const prevDemo = env.demo
      ;(env as { fxSync: boolean }).fxSync = true
      ;(env as { demo: boolean }).demo = false
      onTestFinished(() => {
        vi.useRealTimers()
        ;(env as { fxSync: boolean }).fxSync = prevFxSync
        ;(env as { demo: boolean }).demo = prevDemo
      })

      const syncSpy = vi
        .spyOn(server.fx, "sync")
        .mockResolvedValue({ added: 0, lastSync: null } as never)

      const res = await call(
        "/api/v1/fx/quote?amount=1000&from=USD&to=EUR&day=2026-06-11",
        { cookie, headers: { "x-dues-workspace": ws.id } }
      )
      expect(res.status).toBe(200)
      expect(syncSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ currencies: ["USD", "EUR"] })
      )
    })

    it("calls spending.relinkPayments on PATCH /methods/:id account bind and DELETE /methods/:id", async () => {
      const { server, ws, call, signIn } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")
      const ledger = server.workspaces.ledger(ws.id)

      // Create a money account matching card ending *4242.
      ledger.spending.createAccount({
        name: "Checking",
        kind: "current",
        currency: "USD",
        identifiers: ["*4242"],
      })
      const method = ledger.store.createMethod({
        label: "Visa",
        kind: "card",
        currency: "USD",
      })
      expect(method.accountId).toBeNull()

      const relinkSpy = vi.spyOn(ledger.spending, "relinkPayments")
      const patched = await call(`/api/v1/methods/${method.id}`, {
        method: "PATCH",
        cookie,
        headers: { "x-dues-workspace": ws.id },
        body: { last4: "4242" },
      })
      expect(patched.status).toBe(200)
      expect(
        ((await patched.json()) as { accountId: string | null }).accountId
      ).not.toBeNull()
      expect(relinkSpy).toHaveBeenCalledTimes(1)

      relinkSpy.mockClear()
      const deleted = await call(`/api/v1/methods/${method.id}`, {
        method: "DELETE",
        cookie,
        headers: { "x-dues-workspace": ws.id },
      })
      expect(deleted.status).toBe(204)
      expect(relinkSpy).toHaveBeenCalledTimes(1)
    })

    it("returns 403 JSON on /mcp in demo mode", async () => {
      const { call } = await setupServer({
        demo: { username: "owner", password: "owner-password-123" },
      })
      const post = await call("/mcp", { method: "POST", body: {} })
      expect(post.status).toBe(403)
      expect(await post.json()).toEqual({ error: "Not available in the demo" })
      const get = await call("/mcp")
      expect(get.status).toBe(403)
    })

    it("exposes /payments/duplicates, /fx, /fx/currencies in OPERATIONS and validates fx_quote.day with isoDate", async () => {
      expect(findOperation("GET", "/payments/duplicates")?.id).toBe(
        "get_payment_duplicates"
      )
      expect(findOperation("GET", "/fx")?.id).toBe("get_fx_status")
      expect(findOperation("GET", "/fx/currencies")?.id).toBe(
        "list_fx_currencies"
      )
      const fxOp = OPERATIONS.find((o) => o.id === "fx_quote")!
      expect(
        fxOp.query!.safeParse({
          amount: 100,
          from: "USD",
          to: "EUR",
          day: "2026-02-30",
        }).success
      ).toBe(false)
      expect(
        fxOp.query!.safeParse({
          amount: 100,
          from: "USD",
          to: "EUR",
          day: "2026-02-28",
        }).success
      ).toBe(true)

      const { call, signIn, makeToken } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")
      const tok = await makeToken(cookie, ["read"])
      for (const path of [
        "/api/v1/fx",
        "/api/v1/fx/currencies",
        "/api/v1/payments/duplicates?id=none",
      ]) {
        const res = await call(path, { token: tok.token })
        expect(res.status, path).toBe(200)
      }

      // OpenAPI & llms.txt return cached valid responses on repeat calls.
      const oa1 = await call("/api/v1/openapi.json")
      const oa2 = await call("/api/v1/openapi.json")
      expect(oa1.status).toBe(200)
      expect(await oa1.text()).toBe(await oa2.text())
      const llms1 = await call("/llms.txt")
      const llms2 = await call("/llms.txt")
      expect(llms1.status).toBe(200)
      expect(await llms1.text()).toBe(await llms2.text())
    })

    it("serializes circular, BigInt, and throwing payloads safely in logger and logs method+status on 500", async () => {
      const errWrite = vi
        .spyOn(process.stderr, "write")
        .mockImplementation(() => true)
      onTestFinished(() => errWrite.mockRestore())

      const circ: Record<string, unknown> = { count: 42n }
      circ.self = circ
      const shared = { x: 1 }
      expect(() =>
        logger.error({ circ, a: shared, b: shared }, "circular test")
      ).not.toThrow()
      const last = String(errWrite.mock.calls.at(-1)?.[0] ?? "")
      const parsed = JSON.parse(last) as {
        circ: { count: string; self: string }
        a: { x: number }
        b: { x: number }
      }
      expect(parsed.circ.count).toBe("42")
      expect(parsed.circ.self).toBe("[Circular]")
      expect(parsed.a).toEqual({ x: 1 })
      expect(parsed.b).toEqual({ x: 1 })

      // Throwing toJSON falls back without crashing.
      expect(() =>
        logger.error(
          {
            bad: {
              toJSON() {
                throw new Error("boom")
              },
            },
          },
          "fallback test"
        )
      ).not.toThrow()

      // Unhandled error in app logs method and status: 500.
      const { server, call, signIn, ws } = await setupServer()
      const cookie = await signIn("owner", "owner-password-123")
      vi.spyOn(
        server.workspaces.ledger(ws.id).store,
        "listServices"
      ).mockImplementation(() => {
        throw new Error("unexpected boom")
      })
      errWrite.mockClear()
      const res = await call("/api/v1/catalog", {
        cookie,
        headers: { "x-dues-workspace": ws.id },
      })
      expect(res.status).toBe(500)
      const errLog = JSON.parse(
        String(errWrite.mock.calls.at(-1)?.[0] ?? "{}")
      ) as { method?: string; status?: number; path?: string }
      expect(errLog.method).toBe("GET")
      expect(errLog.status).toBe(500)
      expect(errLog.path).toBe("/api/v1/catalog")
    })
  })
})
