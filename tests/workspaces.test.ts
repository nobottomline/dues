import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"

// Several people on one server: isolation, roles, invites, and the upgrade
// from a single-ledger data directory. Synthetic people and data only.

const ORIGIN = "http://localhost:5173"
const parse = (text: string) => {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
const SECRET = "test-secret-test-secret-test-secret"
const LEGACY_TOKEN = "dues_legacyLegacyLegacyLegacyLegacy"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}

async function start(dir: string) {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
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

function client(app: App) {
  return async (
    path: string,
    init: {
      method?: string
      body?: unknown
      cookie?: string
      workspace?: string
      headers?: Record<string, string>
    } = {}
  ) => {
    const headers: Record<string, string> = { origin: ORIGIN, ...init.headers }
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

describe("workspaces", () => {
  let call: ReturnType<typeof client>
  let ctx: Awaited<ReturnType<typeof start>>
  let admin = ""
  let adminWs = ""
  let ann = ""
  let annWs = ""
  let annId = ""
  let logins = 0

  const login = async (username: string, password: string) =>
    cookieOf(
      (
        await call("/api/session/password", {
          body: { login: username, password },
          // Sign-in is rate limited per address; tests sign in a lot.
          headers: { "x-real-ip": `10.1.0.${++logins}` },
        })
      ).headers
    )

  beforeAll(async () => {
    ctx = await start(mkdtempSync(join(tmpdir(), "dues-ws-")))
    call = client(ctx.app)
    await call("/api/setup", {
      body: {
        token: "setup-token",
        name: "Admin",
        username: "admin",
        password: "admin password 123",
        reportingCurrency: "RUB",
      },
    })
    admin = await login("admin", "admin password 123")
    const me = (await call("/api/v1/me", { cookie: admin })).json
    expect(me.user).toMatchObject({ username: "admin", role: "admin" })
    expect(me.workspaces).toHaveLength(1)
    adminWs = me.workspaces[0].id
    await call("/api/v1/services", {
      cookie: admin,
      body: { name: "Admin Only Service" },
    })
  })

  it("lets an admin invite someone new, who gets a separate ledger", async () => {
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 7 },
    })
    expect(invite.status).toBe(201)
    const token = invite.json.token
    expect(
      (
        await call("/api/invites/inspect", {
          headers: { "x-invite-token": token },
        })
      ).json
    ).toMatchObject({ kind: "account", invitedBy: "Admin" })

    const signUp = await call("/api/invites/sign-up", {
      body: {
        token,
        name: "Ann",
        username: "Ann",
        password: "ann password 1234",
      },
    })
    expect(signUp.status).toBe(201)
    ann = cookieOf(signUp.headers)
    expect(ann).toContain("dues")
    // The link works once.
    expect(
      (
        await call("/api/invites/sign-up", {
          body: {
            token,
            name: "X",
            username: "xx1",
            password: "x password 12345",
          },
        })
      ).status
    ).toBe(404)

    const me = (await call("/api/v1/me", { cookie: ann })).json
    expect(me.user).toMatchObject({ username: "ann", role: "member" })
    annId = me.user.id
    annWs = me.workspaces[0].id
    expect(annWs).not.toBe(adminWs)
    // Starts with the inviter's currency, and none of their data.
    const catalog = (await call("/api/v1/catalog", { cookie: ann })).json
    expect(catalog.settings.reportingCurrency).toBe("RUB")
    expect(catalog.services).toEqual([])
    // Cannot reach the admin's workspace by naming it.
    expect(
      (await call("/api/v1/catalog", { cookie: ann, workspace: adminWs }))
        .status
    ).toBe(404)
    // Two accounts now: the password alone is no longer enough.
    expect(
      (
        await call("/api/session/password", {
          body: { password: "ann password 1234" },
        })
      ).status
    ).toBe(401)
    // Whether a username is taken is not public.
    expect(
      (
        await call("/api/auth/is-username-available", {
          body: { username: "ann" },
        })
      ).status
    ).toBe(404)
    expect(await login("ann", "ann password 1234")).toContain("dues")
    expect(await login("nobody", "ann password 1234")).toBe("")
  })

  it("keeps server administration for admins", async () => {
    expect((await call("/api/v1/admin/users", { cookie: ann })).status).toBe(
      403
    )
    expect(
      (await call("/api/v1/admin/invites", { cookie: ann, body: { days: 1 } }))
        .status
    ).toBe(403)
    // A workspace owner cannot mint account links either.
    expect(
      (
        await call(`/api/v1/workspaces/${annWs}/invites`, {
          cookie: ann,
          body: { newAccount: true },
        })
      ).status
    ).toBe(403)
    const users = (await call("/api/v1/admin/users", { cookie: admin })).json
    expect(users.map((u: { username: string }) => u.username)).toEqual([
      "admin",
      "ann",
    ])
    // The only admin cannot step down.
    const adminId = users[0].id
    expect(
      (
        await call(`/api/v1/admin/users/${adminId}`, {
          method: "PATCH",
          cookie: admin,
          body: { role: "member" },
        })
      ).status
    ).toBe(409)
  })

  it("shares a workspace by role: viewer reads, editor writes, owner manages", async () => {
    const link = await call(`/api/v1/workspaces/${adminWs}/invites`, {
      cookie: admin,
      body: { role: "viewer" },
    })
    expect(link.status).toBe(201)
    // Someone without an account cannot use a join link to make one.
    expect(
      (
        await call("/api/invites/sign-up", {
          body: {
            token: link.json.token,
            name: "Y",
            username: "yyy",
            password: "y password 12345",
          },
        })
      ).status
    ).toBe(404)
    // Pressed for someone else than the browser's session now holds:
    // refused, and the link stays for the one signed in.
    expect(
      (
        await call("/api/invites/accept", {
          cookie: ann,
          body: { token: link.json.token, as: "someone-else" },
        })
      ).status
    ).toBe(409)
    const joined = await call("/api/invites/accept", {
      cookie: ann,
      body: { token: link.json.token },
    })
    expect(joined.json.workspaceId).toBe(adminWs)

    const asViewer = { cookie: ann, workspace: adminWs }
    const seen = (await call("/api/v1/catalog", asViewer)).json
    expect(seen.services.map((s: { name: string }) => s.name)).toEqual([
      "Admin Only Service",
    ])
    expect(
      (await call("/api/v1/services", { ...asViewer, body: { name: "Nope" } }))
        .status
    ).toBe(403)
    // A viewer cannot manage people.
    expect(
      (
        await call(`/api/v1/workspaces/${adminWs}/members/${annId}`, {
          ...asViewer,
          method: "PATCH",
          body: { role: "owner" },
        })
      ).status
    ).toBe(403)

    await call(`/api/v1/workspaces/${adminWs}/members/${annId}`, {
      cookie: admin,
      method: "PATCH",
      body: { role: "editor" },
    })
    expect(
      (
        await call("/api/v1/services", {
          ...asViewer,
          body: { name: "Shared" },
        })
      ).status
    ).toBe(201)
    // Still not an owner: cannot rename or invite.
    expect(
      (
        await call(`/api/v1/workspaces/${adminWs}`, {
          ...asViewer,
          method: "PATCH",
          body: { name: "Mine now" },
        })
      ).status
    ).toBe(403)

    // An editor's automation token works in that workspace...
    const token = (
      await call("/api/v1/tokens", { ...asViewer, body: { name: "Phone" } })
    ).json.token
    expect(token.startsWith(`dues_${adminWs}.`)).toBe(true)
    const viaToken = () =>
      ctx.app.request("/api/v1/spending/accounts", {
        headers: { authorization: `Bearer ${token}` },
      })
    expect((await viaToken()).status).toBe(200)

    // The token acts as its maker. Another editor may switch it off or
    // delete it, but only the maker may widen it, rename it, give it a new
    // secret or switch it back on.
    const tokenId = (
      (await call("/api/v1/tokens", asViewer)).json as {
        id: string
        name: string
      }[]
    ).find((t) => t.name === "Phone")!.id
    const asAdmin = { cookie: admin, workspace: adminWs }
    const patch = (who: typeof asAdmin, body: unknown) =>
      call(`/api/v1/tokens/${tokenId}`, { ...who, method: "PATCH", body })
    expect((await patch(asAdmin, { disabled: true })).status).toBe(200)
    expect((await viaToken()).status).toBe(401)
    for (const body of [
      { disabled: false },
      { name: "Mine" },
      { scopes: ["read", "write"] },
      { disabled: true, name: "Mine" },
    ])
      expect((await patch(asAdmin, body)).status, JSON.stringify(body)).toBe(
        403
      )
    expect(
      (
        await call(`/api/v1/tokens/${tokenId}/regenerate`, {
          ...asAdmin,
          body: { expiresInDays: 30 },
        })
      ).status
    ).toBe(403)
    expect((await patch(asViewer, { disabled: false })).status).toBe(200)
    expect((await viaToken()).status).toBe(200)

    // ...until they lose edit rights.
    await call(`/api/v1/workspaces/${adminWs}/members/${annId}`, {
      cookie: admin,
      method: "PATCH",
      body: { role: "viewer" },
    })
    expect((await viaToken()).status).toBe(401)

    const members = (
      await call(`/api/v1/workspaces/${adminWs}/members`, { cookie: admin })
    ).json
    expect(members.map((m: { role: string }) => m.role)).toEqual([
      "owner",
      "viewer",
    ])
  })

  it("names the workspace in plain links, and still checks membership", async () => {
    // Ann is a viewer of the admin's workspace at this point.
    const res = await ctx.app.request(`/api/v1/export?w=${adminWs}`, {
      headers: { cookie: ann },
    })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-dues-workspace")).toBe(adminWs)
    expect(res.headers.get("x-dues-role")).toBe("viewer")
    const outsider = await call("/api/v1/workspaces", {
      cookie: admin,
      body: { name: "Admin private" },
    })
    expect(
      (
        await ctx.app.request(`/api/v1/export?w=${outsider.json.id}`, {
          headers: { cookie: ann },
        })
      ).status
    ).toBe(404)
    // A viewer cannot write with any method.
    for (const method of ["PUT", "PATCH", "DELETE"])
      expect(
        (
          await call("/api/v1/themes/x", {
            cookie: ann,
            workspace: adminWs,
            method,
            body: {},
          })
        ).status
      ).toBe(403)
    await call(`/api/v1/workspaces/${outsider.json.id}`, {
      cookie: admin,
      method: "DELETE",
    })
  })

  it("keeps pictures to people who share a workspace", async () => {
    const png =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
    const mine = await call("/api/v1/me/avatar", {
      cookie: ann,
      method: "PUT",
      body: { data: png },
    })
    expect(mine.status).toBe(200)
    expect(
      (await call("/api/v1/me", { cookie: ann })).json.user.avatar
    ).toBeTruthy()
    // Not an image: refused by its bytes.
    expect(
      (
        await call("/api/v1/me/avatar", {
          cookie: ann,
          method: "PUT",
          body: { data: Buffer.from("<svg onload=x>").toString("base64") },
        })
      ).status
    ).toBe(415)
    // A small file that decodes into a huge bitmap is refused too.
    const bomb = Buffer.from(png, "base64")
    bomb.writeUInt32BE(5000, 16)
    bomb.writeUInt32BE(5000, 20)
    expect(
      (
        await call("/api/v1/me/avatar", {
          cookie: ann,
          method: "PUT",
          body: { data: bomb.toString("base64") },
        })
      ).status
    ).toBe(413)
    // The admin shares a workspace with Ann (she is a viewer there).
    const seen = await ctx.app.request(`/api/v1/avatars/user/${annId}`, {
      headers: { cookie: admin },
    })
    expect(seen.status).toBe(200)
    expect(seen.headers.get("content-type")).toBe("image/png")
    // Only owners change a workspace's picture; members can see it.
    expect(
      (
        await call(`/api/v1/workspaces/${adminWs}/avatar`, {
          cookie: ann,
          method: "PUT",
          body: { data: png },
        })
      ).status
    ).toBe(403)
    await call(`/api/v1/workspaces/${adminWs}/avatar`, {
      cookie: admin,
      method: "PUT",
      body: { data: png },
    })
    expect(
      (
        await ctx.app.request(`/api/v1/avatars/workspace/${adminWs}`, {
          headers: { cookie: ann },
        })
      ).status
    ).toBe(200)
    expect(
      (
        await ctx.app.request(`/api/v1/avatars/workspace/${annWs}`, {
          headers: { cookie: admin },
        })
      ).status
    ).toBe(404)
    await call("/api/v1/me/avatar", { cookie: ann, method: "DELETE" })
    expect(
      (
        await ctx.app.request(`/api/v1/avatars/user/${annId}`, {
          headers: { cookie: admin },
        })
      ).status
    ).toBe(404)
  })

  it("lets a link die with its maker's rights", async () => {
    // Ann owns her workspace and makes a join link, then an admin...
    const link = (
      await call(`/api/v1/workspaces/${annWs}/invites`, {
        cookie: ann,
        body: { role: "owner" },
      })
    ).json.token
    const inspect = () =>
      call("/api/invites/inspect", { headers: { "x-invite-token": link } })
    expect((await inspect()).status).toBe(200)
    // ...blocks Ann: her links stop working.
    await call(`/api/v1/admin/users/${annId}`, {
      cookie: admin,
      method: "PATCH",
      body: { disabled: true },
    })
    expect((await inspect()).status).toBe(404)
    expect(
      (
        await call("/api/invites/accept", {
          cookie: admin,
          body: { token: link },
        })
      ).status
    ).toBe(404)
    await call(`/api/v1/admin/users/${annId}`, {
      cookie: admin,
      method: "PATCH",
      body: { disabled: false },
    })
    ann = await login("ann", "ann password 1234")
    // Getting the rights back does not bring old links back.
    expect((await inspect()).status).toBe(404)
  })

  it("refuses usernames that cannot sign in", async () => {
    for (const bad of ["ann.", "a..b", ".ann", "an", "Ann Smith"]) {
      const invite = (
        await call("/api/v1/admin/invites", { cookie: admin, body: {} })
      ).json.token
      expect(
        (
          await call("/api/invites/sign-up", {
            body: {
              token: invite,
              name: "X",
              username: bad,
              password: "x password 12345",
            },
          })
        ).status
      ).toBe(400)
    }
  })

  it("always keeps an owner and lets people leave", async () => {
    const adminId = (await call("/api/v1/me", { cookie: admin })).json.user.id
    expect(
      (
        await call(`/api/v1/workspaces/${adminWs}/members/${adminId}`, {
          cookie: admin,
          method: "PATCH",
          body: { role: "editor" },
        })
      ).status
    ).toBe(409)
    expect(
      (
        await call(`/api/v1/workspaces/${adminWs}/members/${adminId}`, {
          cookie: admin,
          method: "DELETE",
        })
      ).status
    ).toBe(409)
    // Ann leaves on her own.
    expect(
      (
        await call(`/api/v1/workspaces/${adminWs}/members/${annId}`, {
          cookie: ann,
          method: "DELETE",
        })
      ).status
    ).toBe(204)
    expect(
      (await call("/api/v1/catalog", { cookie: ann, workspace: adminWs }))
        .status
    ).toBe(404)
    // Cannot delete her only workspace.
    expect(
      (
        await call(`/api/v1/workspaces/${annWs}`, {
          cookie: ann,
          method: "DELETE",
        })
      ).status
    ).toBe(409)
  })

  it("creates, renames and deletes a workspace", async () => {
    const made = await call("/api/v1/workspaces", {
      cookie: ann,
      body: { name: "Trip" },
    })
    expect(made.status).toBe(201)
    const id = made.json.id
    await call(`/api/v1/workspaces/${id}`, {
      cookie: ann,
      method: "PATCH",
      body: { name: "Trip 2026" },
    })
    const names = (
      await call("/api/v1/me", { cookie: ann })
    ).json.workspaces.map((w: { name: string }) => w.name)
    expect(names).toEqual(["Ann", "Trip 2026"])
    expect(
      (
        await call(`/api/v1/workspaces/${id}`, {
          cookie: ann,
          method: "DELETE",
        })
      ).status
    ).toBe(204)
    expect(existsSync(ctx.server.workspaces.fileOf(id))).toBe(false)
    expect(
      readdirSync(ctx.server.workspaces.trash).some((f) => f.startsWith(id))
    ).toBe(true)
  })

  it("blocks, resets and deletes accounts", async () => {
    // Ann solely owns a workspace the admin is in: she cannot be blocked.
    const shared = (
      await call("/api/v1/workspaces", {
        cookie: ann,
        body: { name: "Shared" },
      })
    ).json.id
    const join = (
      await call(`/api/v1/workspaces/${shared}/invites`, {
        cookie: ann,
        body: { role: "editor" },
      })
    ).json.token
    await call("/api/invites/accept", { cookie: admin, body: { token: join } })
    expect(
      (
        await call(`/api/v1/admin/users/${annId}`, {
          cookie: admin,
          method: "PATCH",
          body: { disabled: true },
        })
      ).status
    ).toBe(409)
    await call(`/api/v1/workspaces/${shared}`, {
      cookie: ann,
      method: "DELETE",
    })
    await call(`/api/v1/admin/users/${annId}`, {
      cookie: admin,
      method: "PATCH",
      body: { disabled: true },
    })
    expect((await call("/api/v1/me", { cookie: ann })).status).toBe(401)
    expect(await login("ann", "ann password 1234")).toBe("")
    await call(`/api/v1/admin/users/${annId}`, {
      cookie: admin,
      method: "PATCH",
      body: { disabled: false },
    })

    const reset = (
      await call(`/api/v1/admin/users/${annId}/reset`, {
        cookie: admin,
        body: {},
      })
    ).json
    expect(
      (
        await call("/api/invites/inspect", {
          headers: { "x-invite-token": reset.token },
        })
      ).json
    ).toMatchObject({ kind: "reset", username: "ann" })
    expect(
      (
        await call("/api/invites/reset", {
          body: { token: reset.token, password: "new ann password 1" },
        })
      ).json
    ).toEqual({ username: "ann" })
    expect(await login("ann", "ann password 1234")).toBe("")
    expect(await login("ann", "new ann password 1")).toContain("dues")

    expect(
      (
        await call(`/api/v1/admin/users/${annId}`, {
          cookie: admin,
          method: "DELETE",
        })
      ).status
    ).toBe(204)
    expect(ctx.server.workspaces.exists(annWs)).toBe(false)
    expect(
      (await call("/api/v1/admin/users", { cookie: admin })).json
    ).toHaveLength(1)
  })
})

describe("upgrade from a single ledger", () => {
  it("moves the ledger into the first workspace, owned by the existing account", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dues-legacy-"))
    // Build the old layout: ledger tables and auth tables in one dues.db.
    {
      const { createDb, runMigrations } = await import("../server/db/client")
      const { createAuth, migrateAuth } = await import("../server/auth")
      const { Store } = await import("../server/store")
      const { sqlite, db } = createDb(join(dir, "dues.db"))
      runMigrations(db, join(process.cwd(), "drizzle"))
      const auth = createAuth(sqlite, SECRET)
      await migrateAuth(auth)
      const authCtx = await auth.$context
      const user = await authCtx.internalAdapter.createUser(
        {
          email: "owner@dues.local",
          name: "Old Owner",
          emailVerified: true,
        },
        { method: "email-password" }
      )
      await authCtx.internalAdapter.linkAccount({
        userId: user.id,
        providerId: "credential",
        accountId: user.id,
        password: await authCtx.password.hash("legacy password 1"),
      })
      const { Tokens } = await import("../server/tokens")
      const { createHash } = await import("node:crypto")
      db.insert((await import("../server/db/schema")).apiTokens)
        .values({
          id: "legacy-token",
          name: "Shortcut",
          prefix: "dues_abcd",
          hash: createHash("sha256").update(LEGACY_TOKEN).digest("hex"),
        })
        .run()
      expect(Tokens).toBeTypeOf("function")
      const store = new Store(db)
      store.createService({ name: "Legacy Service" })
      store.updateSettings({ reportingCurrency: "RUB" })
      sqlite.close()
    }

    const { app, server } = await start(dir)
    const call = client(app)
    const tables = (
      server.sqlite
        .prepare("select name from sqlite_master where type = 'table'")
        .all() as { name: string }[]
    ).map((t) => t.name)
    expect(tables).not.toContain("payments")
    expect(tables).toContain("workspaces")

    // The password alone still works while there is one account.
    const res = await call("/api/session/password", {
      body: { password: "legacy password 1" },
      // Sign-in rate limits are per client address.
      headers: { "x-real-ip": "10.0.0.9" },
    })
    expect(res.status).toBe(200)
    const cookie = cookieOf(res.headers)
    const me = (await call("/api/v1/me", { cookie })).json
    expect(me.user).toMatchObject({ username: "owner", role: "admin" })
    expect(me.workspaces).toEqual([
      expect.objectContaining({ name: "Old Owner", role: "owner" }),
    ])
    const catalog = (await call("/api/v1/catalog", { cookie })).json
    expect(catalog.services.map((s: { name: string }) => s.name)).toEqual([
      "Legacy Service",
    ])
    expect(catalog.settings.reportingCurrency).toBe("RUB")
    // A token from before still works, now acting for the first owner.
    expect(
      (
        await app.request("/api/v1/spending/accounts", {
          headers: { authorization: `Bearer ${LEGACY_TOKEN}` },
        })
      ).status
    ).toBe(200)
    server.close()

    // Opening again changes nothing.
    const again = await start(dir)
    expect(
      readdirSync(join(dir, "workspaces")).filter((f) => f.endsWith(".db"))
    ).toHaveLength(1)
    again.server.close()
  })

  it("upgrades a genuine 0008 single-ledger DB without leaking control tables into the workspace DB", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dues-legacy-0008-"))
    const partialMigrations = mkdtempSync(join(tmpdir(), "dues-mig-0008-"))
    try {
      const fullDir = join(process.cwd(), "drizzle")
      const journal = JSON.parse(
        readFileSync(join(fullDir, "meta/_journal.json"), "utf8")
      ) as {
        version: string
        dialect: string
        entries: {
          idx: number
          tag: string
          when: number
          version: string
          breakpoints: boolean
        }[]
      }
      const upTo0008 = journal.entries.filter((e) => e.idx <= 8)
      mkdirSync(join(partialMigrations, "meta"), { recursive: true })
      writeFileSync(
        join(partialMigrations, "meta/_journal.json"),
        JSON.stringify({ ...journal, entries: upTo0008 })
      )
      for (const e of upTo0008)
        copyFileSync(
          join(fullDir, `${e.tag}.sql`),
          join(partialMigrations, `${e.tag}.sql`)
        )

      const { createDb, runMigrations } = await import("../server/db/client")
      const { createAuth, migrateAuth } = await import("../server/auth")
      const { createHash } = await import("node:crypto")
      const { sqlite, db } = createDb(join(dir, "dues.db"))
      runMigrations(db, partialMigrations)
      const auth = createAuth(sqlite, SECRET)
      await migrateAuth(auth)
      const authCtx = await auth.$context
      const user = await authCtx.internalAdapter.createUser(
        {
          email: "owner@dues.local",
          name: "Vintage Owner",
          emailVerified: true,
        },
        { method: "email-password" }
      )
      await authCtx.internalAdapter.linkAccount({
        userId: user.id,
        providerId: "credential",
        accountId: user.id,
        password: await authCtx.password.hash("vintage password 1"),
      })
      sqlite
        .prepare(
          "insert into services (id, name, category) values ('svc-0008', 'Vintage Cloud', 'cloud')"
        )
        .run()
      sqlite
        .prepare(
          "insert into api_tokens (id, name, prefix, hash) values ('tok-0008', 'Old Token', 'dues_vint', ?)"
        )
        .run(createHash("sha256").update(LEGACY_TOKEN).digest("hex"))
      sqlite.close()

      const { server } = await start(dir)
      try {
        const wsFiles = readdirSync(join(dir, "workspaces")).filter((f) =>
          f.endsWith(".db")
        )
        expect(wsFiles).toHaveLength(1)
        const wsId = wsFiles[0].replace(/\.db$/, "")
        const ledger = server.workspaces.ledger(wsId)
        expect(ledger.store.listServices().map((s) => s.name)).toEqual([
          "Vintage Cloud",
        ])

        const wsTables = (
          ledger.sqlite
            .prepare(
              "select name from sqlite_master where type = 'table' and name not like 'sqlite_%'"
            )
            .all() as { name: string }[]
        ).map((t) => t.name)

        // None of the control-plane or Better Auth tables may leak into the workspace DB.
        const controlOnly = [
          "workspaces",
          "memberships",
          "invites",
          "avatars",
          "user_prefs",
          "token_generations",
          "session_details",
          "passkey_details",
          "push_devices",
          "notification_prefs",
          "notification_workspaces",
          "notification_log",
          "notification_channels",
          "calendar_feeds",
          "__control_migrations",
        ]
        for (const name of controlOnly) expect(wsTables).not.toContain(name)
        expect(wsTables.filter((n) => n.startsWith("auth_"))).toEqual([])
        // Upgraded workspace DB has post-0008 schema tables (e.g. budgets, paybacks).
        expect(wsTables).toContain("budgets")
        expect(wsTables).toContain("paybacks")
        // Pre-0009 token was adopted by the first owner during upgrade.
        const tokenOwner = ledger.sqlite
          .prepare("select created_by from api_tokens where id = 'tok-0008'")
          .pluck()
          .get()
        expect(tokenOwner).toBe(user.id)
      } finally {
        server.close()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
      rmSync(partialMigrations, { recursive: true, force: true })
    }
  })
})

describe("first account on a ledger made from the CLI", () => {
  it("takes over the existing ledger instead of starting an empty one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dues-orphan-"))
    {
      const { createDb, runMigrations } = await import("../server/db/client")
      const { Store } = await import("../server/store")
      const { sqlite, db } = createDb(join(dir, "dues.db"))
      runMigrations(db, join(process.cwd(), "drizzle"))
      new Store(db).createService({ name: "From CLI" })
      sqlite.close()
    }
    const { app, server } = await start(dir)
    const call = client(app)
    expect(
      (
        await call("/api/setup", {
          body: {
            token: "setup-token",
            name: "First",
            username: "first",
            password: "first password 1",
          },
        })
      ).status
    ).toBe(200)
    const cookie = cookieOf(
      (
        await call("/api/session/password", {
          body: { login: "first", password: "first password 1" },
          headers: { "x-real-ip": "10.2.0.1" },
        })
      ).headers
    )
    const me = (await call("/api/v1/me", { cookie })).json
    expect(me.workspaces).toHaveLength(1)
    const catalog = (await call("/api/v1/catalog", { cookie })).json
    expect(catalog.services.map((s: { name: string }) => s.name)).toEqual([
      "From CLI",
    ])
    server.close()
  })
})
