import { execFile, spawn } from "node:child_process"
import { createHash, randomBytes, randomUUID } from "node:crypto"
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
import { once } from "node:events"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

// A password reset, from an admin's link or the CLI, stops the automation
// tokens and pending links the person made, in every workspace, without
// opening a ledger; a colleague's tokens and routine sign-outs leave tokens
// alone. Synthetic people only.

const ORIGIN = "http://localhost:5173"
const SECRET = "reset-tokens-secret-reset-tokens-secret"
// The CLI starts tsx in its own process; a hung one fails the test.
const CLI_TIMEOUT = 20_000
const CLI_TEST = { timeout: 30_000 }
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}

// Fails the next ledger migration, as a full disk would; keeps the control
// connections opened.
const ledgerFault = vi.hoisted(() => ({
  migrate: false,
  controls: [] as { open: boolean }[],
}))

vi.mock("../server/db/client", async (load) => {
  const client = await load<typeof import("../server/db/client")>()
  return {
    ...client,
    createControlDb: (...args: Parameters<typeof client.createControlDb>) => {
      const made = client.createControlDb(...args)
      ledgerFault.controls.push(made.sqlite)
      return made
    },
    runMigrations: (...args: Parameters<typeof client.runMigrations>) => {
      if (ledgerFault.migrate) {
        ledgerFault.migrate = false
        throw new Error("disk I/O error")
      }
      return client.runMigrations(...args)
    },
  }
})

const dirs: string[] = []
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

/** A copy of a migrations folder that stops at `tag`, as an older release. */
function migrationsUpTo(folder: string, tag: string) {
  const source = join(process.cwd(), folder)
  const journal = JSON.parse(
    readFileSync(join(source, "meta", "_journal.json"), "utf8")
  ) as { entries: { tag: string }[] }
  const last = journal.entries.findIndex((entry) => entry.tag === tag)
  expect(last).toBeGreaterThanOrEqual(0)
  const entries = journal.entries.slice(0, last + 1)
  const dir = tempDir("dues-old-migrations-")
  mkdirSync(join(dir, "meta"))
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ ...journal, entries })
  )
  for (const entry of entries)
    copyFileSync(
      join(source, `${entry.tag}.sql`),
      join(dir, `${entry.tag}.sql`)
    )
  return dir
}

async function open(
  dataDir: string,
  migrations = {
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
  }
) {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  return openServer({ dataDir, ...migrations, authSecret: SECRET })
}

async function start(dataDir: string) {
  const { createApp } = await import("../server/app")
  const server = await open(dataDir)
  try {
    const app: App = createApp({
      control: server.control,
      workspaces: server.workspaces,
      fx: server.fx,
      auth: server.auth,
      setupToken: () => null,
    })
    return { server, app, dataDir }
  } catch (error) {
    server.close()
    throw error
  }
}

const childEnv = (dataDir: string) => ({
  ...process.env,
  DUES_DATA_DIR: dataDir,
  DUES_AUTH_SECRET: SECRET,
  DUES_FX_SYNC: "0",
  DUES_PUSH: "0",
})

/** `dues-cli reset-password`, in its own process; resolves to its output. */
const cliReset = (dataDir: string, username: string, password: string) =>
  cli(dataDir, ["reset-password", username], password)

/** A `dues-cli` command in its own process; resolves to its output. */
function cli(dataDir: string, args: string[], input = "") {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      process.execPath,
      ["--import", "tsx", "server/cli.ts", ...args],
      {
        env: childEnv(dataDir),
        timeout: CLI_TIMEOUT,
      },
      (error, stdout, stderr) =>
        error ? reject(new Error(stderr || String(error))) : resolve(stdout)
    )
    child.stdin!.end(input)
  })
}

let ip = 0
function client(app: App) {
  return async (
    path: string,
    init: {
      body?: unknown
      cookie?: string
      token?: string
      workspace?: string
      method?: string
      headers?: Record<string, string>
    } = {}
  ) => {
    const headers: Record<string, string> = {
      "x-real-ip": `10.11.${(++ip >> 8) % 250}.${ip % 250}`,
      ...init.headers,
    }
    if (init.token) headers.authorization = `Bearer ${init.token}`
    else headers.origin = ORIGIN
    if (init.body !== undefined) headers["content-type"] = "application/json"
    if (init.cookie) headers.cookie = init.cookie
    if (init.workspace) headers["x-dues-workspace"] = init.workspace
    const res = await app.request(path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    })
    const text = await res.text()
    let json: unknown
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = text
    }
    return { status: res.status, headers: res.headers, json: json as never }
  }
}

const cookieOf = (headers: Headers) =>
  headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")

const works = { rest: 200, mcp: 200 }
const refused = { rest: 401, mcp: 401 }

/** REST and MCP answers for a token: 200 while it works, 401 after. */
async function reach(app: App, token: string) {
  const call = client(app)
  const rest = (await call("/api/v1/ledger", { token })).status
  const mcp = (
    await app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      }),
    })
  ).status
  return { rest, mcp }
}

/** Runs `work` without the error log a failure it provokes writes. */
async function quietly<T>(work: () => Promise<T>) {
  const { logger } = await import("../server/logger")
  const log = vi.spyOn(logger, "error").mockImplementation(() => {})
  try {
    return await work()
  } finally {
    log.mockRestore()
  }
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe("password reset and automation tokens", () => {
  let ctx: Awaited<ReturnType<typeof start>>
  let call: ReturnType<typeof client>
  let admin = ""

  const login = async (username: string, password: string) => {
    const res = await call("/api/session/password", {
      body: { login: username, password },
    })
    return { status: res.status, cookie: cookieOf(res.headers) }
  }

  /** An account with its own workspace, signed in. */
  async function person(name: string) {
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    const password = `${name} password 1234`
    const made = await call("/api/invites/sign-up", {
      body: {
        token: (invite.json as { token: string }).token,
        name,
        username: name,
        password,
      },
    })
    expect(made.status).toBe(201)
    const { cookie } = await login(name, password)
    const me = (await call("/api/v1/me", { cookie })).json as {
      user: { id: string }
      defaultWorkspaceId: string
    }
    return { name, cookie, id: me.user.id, workspace: me.defaultWorkspaceId }
  }

  async function joinLink(cookie: string, workspace: string) {
    const made = await call(`/api/v1/workspaces/${workspace}/invites`, {
      cookie,
      body: { role: "editor" },
    })
    expect(made.status).toBe(201)
    return (made.json as { token: string }).token
  }

  async function joinWorkspace(
    owner: { cookie: string; workspace: string },
    cookie: string
  ) {
    const token = await joinLink(owner.cookie, owner.workspace)
    expect(
      (await call("/api/invites/accept", { cookie, body: { token } })).status
    ).toBe(200)
  }

  async function mint(cookie: string, workspace: string, name = "agent") {
    const made = await call("/api/v1/tokens", {
      cookie,
      workspace,
      body: { name, scopes: ["read"] },
    })
    expect(made.status).toBe(201)
    return made.json as { id: string; token: string }
  }

  const listed = async (cookie: string, workspace: string) =>
    (
      (await call("/api/v1/tokens", { cookie, workspace })).json as {
        id: string
      }[]
    ).map((t) => t.id)

  const resetLink = async (userId: string, by = admin) => {
    const reset = await call(`/api/v1/admin/users/${userId}/reset`, {
      cookie: by,
      body: {},
    })
    expect(reset.status).toBe(201)
    return (reset.json as { token: string }).token
  }

  const resetBy = async (token: string, password: string) =>
    (await call("/api/invites/reset", { body: { token, password } })).status

  const inspect = async (token: string) =>
    (
      await call("/api/invites/inspect", {
        headers: { "x-invite-token": token },
      })
    ).status

  const pendingLinks = (userId: string) =>
    ctx.server.sqlite
      .prepare(
        `select count(*) from invites where created_by = ? and used_at is null`
      )
      .pluck()
      .get(userId)

  const restart = async (whileDown: () => void) => {
    ctx.server.close()
    whileDown()
    ctx = await start(ctx.dataDir)
    call = client(ctx.app)
  }

  beforeAll(async () => {
    ctx = await start(tempDir("dues-reset-tokens-"))
    call = client(ctx.app)
    const { createOwner } = await import("../server/auth")
    await createOwner(ctx.server.auth, {
      name: "Ada",
      username: "ada",
      password: "ada password 1234",
    })
    admin = (await login("ada", "ada password 1234")).cookie
  })

  afterAll(() => ctx?.server.close())

  it.each([
    ["an admin's link", "eve", "kai"],
    ["the CLI in its own process", "uma", "vic"],
  ] as const)(
    "stops the person's tokens in every workspace after a reset from %s",
    CLI_TEST,
    async (by, name, colleagueName) => {
      const colleague = await person(colleagueName)
      const eve = await person(name)
      await joinWorkspace(colleague, eve.cookie)
      const own = await mint(eve.cookie, eve.workspace)
      const shared = await mint(eve.cookie, colleague.workspace)
      const theirs = await mint(colleague.cookie, colleague.workspace)
      for (const t of [own, shared, theirs])
        expect(await reach(ctx.app, t.token)).toEqual(works)

      const password = `${name} password 5678`
      if (by === "an admin's link") {
        const link = await resetLink(eve.id)
        // The reset stays in the control database: no ledger is opened.
        const ledgers = [
          vi.spyOn(ctx.server.workspaces, "ledger"),
          vi.spyOn(ctx.server.workspaces, "find"),
          vi.spyOn(ctx.server.workspaces, "all"),
        ]
        try {
          expect(await resetBy(link, password)).toBe(200)
          for (const spy of ledgers) expect(spy).not.toHaveBeenCalled()
        } finally {
          for (const spy of ledgers) spy.mockRestore()
        }
      } else {
        const out = await cliReset(ctx.dataDir, name, password)
        expect(out).toContain("Automation tokens and pending links")
      }

      expect(await reach(ctx.app, own.token)).toEqual(refused)
      expect(await reach(ctx.app, shared.token)).toEqual(refused)
      expect(await reach(ctx.app, theirs.token)).toEqual(works)
      // The list shows only what can still work.
      expect(await listed(colleague.cookie, colleague.workspace)).toEqual([
        theirs.id,
      ])

      const fresh = await login(name, password)
      expect(fresh.status).toBe(200)
      expect(await listed(fresh.cookie, eve.workspace)).toEqual([])
      // A stopped token cannot be brought back: not switched on, not given
      // a new secret, even by its maker.
      for (const [path, body] of [
        [`/api/v1/tokens/${own.id}`, { disabled: false }],
        [`/api/v1/tokens/${own.id}`, { scopes: ["read", "write"] }],
        [`/api/v1/tokens/${own.id}/regenerate`, { expiresInDays: 30 }],
      ] as const)
        expect(
          (
            await call(path, {
              cookie: fresh.cookie,
              workspace: eve.workspace,
              method: path.endsWith("regenerate") ? "POST" : "PATCH",
              body,
            })
          ).status,
          path
        ).toBe(404)
      expect(await reach(ctx.app, own.token)).toEqual(refused)
      const after = await mint(fresh.cookie, colleague.workspace)
      expect(await reach(ctx.app, after.token)).toEqual(works)
      // The stale row went when the next token was made there.
      expect(
        ctx.server.workspaces
          .ledger(colleague.workspace)
          .sqlite.prepare("select count(*) from api_tokens where id = ?")
          .pluck()
          .get(shared.id)
      ).toBe(0)
    }
  )

  it("refuses a token minted while a reset was on its way", async () => {
    const rex = await person("rex")
    const ledger = ctx.server.workspaces.ledger(rex.workspace)
    // The server CLI, say: another process with its own connection.
    const other = new Database(ctx.server.sqlite.name, { timeout: 0 })
    const bump = other.prepare(
      `insert into token_generations (user_id, generation) values (?, 'other')
       on conflict (user_id) do update set generation = excluded.generation`
    )
    let blocked: boolean | undefined
    let reset: Promise<void> | undefined
    const prepare = ledger.sqlite.prepare.bind(ledger.sqlite)
    const spy = vi.spyOn(ledger.sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      if (
        blocked === undefined &&
        source.startsWith('insert into "api_tokens"')
      ) {
        // Inside the guarded step, between the access check and the mint:
        // another process cannot move the generation on here...
        try {
          bump.run(rex.id)
          blocked = false
        } catch (error) {
          if (
            !(error instanceof Database.SqliteError) ||
            error.code !== "SQLITE_BUSY"
          )
            throw error
          blocked = true
        }
        // ...and a reset in this process commits only after the mint.
        reset = ctx.server.control.resetPassword(rex.id, "rex password 5678")
      }
      return prepare(source)
    }) as typeof ledger.sqlite.prepare)
    let made: Awaited<ReturnType<typeof call>>
    try {
      made = await call("/api/v1/tokens", {
        cookie: rex.cookie,
        workspace: rex.workspace,
        body: { name: "racing", scopes: ["read"] },
      })
    } finally {
      spy.mockRestore()
      other.close()
    }
    expect(made.status).toBe(201)
    expect(blocked).toBe(true)
    await reset
    expect(
      await reach(ctx.app, (made.json as { token: string }).token)
    ).toEqual(refused)
  })

  it("does not revive tokens when a ledger is restored from before the reset", async () => {
    const ola = await person("ola")
    const kept = await mint(ola.cookie, ola.workspace)
    const ledger = ctx.server.workspaces.ledger(ola.workspace)
    const copy = join(tempDir("dues-ledger-copy-"), "ledger.db")
    await ledger.sqlite.backup(copy)

    expect(await resetBy(await resetLink(ola.id), "ola password 5678")).toBe(
      200
    )
    // The backup goes back over the ledger while the server is down.
    const file = ctx.server.workspaces.fileOf(ola.workspace)
    await restart(() => {
      for (const suffix of ["-wal", "-shm"])
        rmSync(`${file}${suffix}`, { force: true })
      copyFileSync(copy, file)
    })

    expect(await reach(ctx.app, kept.token)).toEqual(refused)
    const fresh = await login("ola", "ola password 5678")
    expect(await listed(fresh.cookie, ola.workspace)).toEqual([])
  })

  it("keeps tokens when someone signs out everywhere or changes their password", async () => {
    const zoe = await person("zoe")
    const { token } = await mint(zoe.cookie, zoe.workspace)
    const other = (await login("zoe", "zoe password 1234")).cookie
    expect(
      (
        await call("/api/auth/revoke-other-sessions", {
          cookie: zoe.cookie,
          body: {},
        })
      ).status
    ).toBe(200)
    expect((await call("/api/v1/me", { cookie: other })).status).toBe(401)
    expect(await reach(ctx.app, token)).toEqual(works)

    const changed = await call("/api/auth/change-password", {
      cookie: zoe.cookie,
      body: {
        currentPassword: "zoe password 1234",
        newPassword: "zoe password 5678",
        revokeOtherSessions: true,
      },
    })
    expect(changed.status).toBe(200)
    expect(await reach(ctx.app, token)).toEqual(works)
  })

  async function asAdmin(name: string) {
    const someone = await person(name)
    expect(
      (
        await call(`/api/v1/admin/users/${someone.id}`, {
          cookie: admin,
          method: "PATCH",
          body: { role: "admin" },
        })
      ).status
    ).toBe(200)
    return someone
  }

  const accountLink = async (cookie: string) => {
    const made = await call("/api/v1/admin/invites", {
      cookie,
      body: { days: 1 },
    })
    expect(made.status).toBe(201)
    return (made.json as { token: string }).token
  }

  it("revokes the pending links the person made, and only theirs", async () => {
    const bea = await asAdmin("bea")
    const member = await person("max")
    const beaLinks = [
      await accountLink(bea.cookie),
      await resetLink(member.id, bea.cookie),
      await joinLink(bea.cookie, bea.workspace),
    ]
    const adaAccount = await accountLink(admin)
    const adaReset = await resetLink(member.id)
    for (const link of [...beaLinks, adaAccount, adaReset])
      expect(await inspect(link)).toBe(200)

    expect(await resetBy(await resetLink(bea.id), "bea password 5678")).toBe(
      200
    )

    for (const link of beaLinks) expect(await inspect(link)).toBe(404)
    expect(pendingLinks(bea.id)).toBe(0)
    expect(await inspect(adaAccount)).toBe(200)
    expect(await inspect(adaReset)).toBe(200)
    // A new password does not bring the old links back.
    expect(await resetBy(beaLinks[1], "max password 5678")).toBe(404)
  })

  /**
   * Holds the next sign-up while it hashes the password, the one step it
   * awaits; `meanwhile` runs there. Resolves to the sign-up's status.
   */
  async function signUpAround(
    link: string,
    username: string,
    meanwhile: () => Promise<void>
  ) {
    const passwords = (await ctx.server.auth.$context).password
    const hash = passwords.hash
    let resume!: () => void
    const hold = new Promise<void>((resolve) => (resume = resolve))
    let hashing!: () => void
    const entered = new Promise<void>((resolve) => (hashing = resolve))
    const spy = vi
      .spyOn(passwords, "hash")
      .mockImplementationOnce(async (password: string) => {
        hashing()
        await hold
        return hash(password)
      })
    let signUp: ReturnType<typeof call> | undefined
    try {
      signUp = call("/api/invites/sign-up", {
        body: {
          token: link,
          name: username,
          username,
          password: `${username} password 1234`,
        },
      })
      await entered
      await meanwhile()
    } finally {
      resume()
      spy.mockRestore()
    }
    return (await signUp!).status
  }

  const accounts = (username: string) =>
    ctx.server.sqlite
      .prepare("select count(*) from auth_users where username = ?")
      .pluck()
      .get(username) as number

  const members = (workspace: string) =>
    ctx.server.sqlite
      .prepare("select user_id from memberships where workspace_id = ?")
      .pluck()
      .all(workspace)

  const userId = (username: string) =>
    ctx.server.sqlite
      .prepare("select id from auth_users where username = ?")
      .pluck()
      .get(username) as string

  /** Memberships of accounts that do not exist. */
  const strays = () =>
    ctx.server.sqlite
      .prepare(
        "select count(*) from memberships where user_id not in (select id from auth_users)"
      )
      .pluck()
      .get()

  const linkRows = (link: string) =>
    ctx.server.sqlite
      .prepare("select count(*) from invites where hash = ?")
      .pluck()
      .get(createHash("sha256").update(link).digest("hex"))

  const ledgerFiles = () => readdirSync(ctx.server.workspaces.dir).sort()
  const openLedgers = () =>
    (ctx.server.workspaces as unknown as { open: Map<string, unknown> }).open
      .size

  const sharedLink = async (maker: { cookie: string; workspace: string }) => {
    const made = await call(`/api/v1/workspaces/${maker.workspace}/invites`, {
      cookie: maker.cookie,
      body: { role: "editor", newAccount: true },
    })
    expect(made.status).toBe(201)
    return (made.json as { token: string }).token
  }

  const signUp = (link: string, username: string) =>
    call("/api/invites/sign-up", {
      body: {
        token: link,
        name: username,
        username,
        password: `${username} password 1234`,
      },
    })

  it.each([
    "reset",
    "blocked",
    "demoted in the workspace",
    "without the workspace",
    "blocked outside the server",
  ] as const)(
    "refuses a sign-up whose link was revoked meanwhile: maker %s",
    async (revoke) => {
      const tag = `${revoke.split(" ")[0]}-${revoke.length}`
      const maker = await asAdmin(`gil-${tag}`)
      if (revoke === "demoted in the workspace") {
        const other = await person(`own-${tag}`)
        await joinWorkspace(maker, other.cookie)
        ctx.server.control.setRole(maker.workspace, maker.id, other.id, "owner")
      }
      if (revoke === "without the workspace")
        ctx.server.control.createWorkspace(maker.id, "Spare")
      const link = await sharedLink(maker)
      const username = `new-${tag}`

      const status = await signUpAround(link, username, async () => {
        // Nothing is made, and the link not spent, before the sign-up
        // commits.
        expect(accounts(username)).toBe(0)
        expect(await inspect(link)).toBe(200)
        if (revoke === "reset")
          expect(
            await resetBy(await resetLink(maker.id), "gil password 5678")
          ).toBe(200)
        else if (revoke === "demoted in the workspace") {
          const other = userId(`own-${tag}`)
          ctx.server.control.setRole(maker.workspace, other, maker.id, "editor")
        } else if (revoke === "without the workspace")
          await ctx.server.control.deleteWorkspace(maker.workspace, maker.id)
        else if (revoke === "blocked outside the server")
          // A restored snapshot, say: nothing revoked the link itself.
          ctx.server.sqlite
            .prepare(`update auth_users set "disabledAt" = ? where id = ?`)
            .run(new Date().toISOString(), maker.id)
        else
          expect(
            (
              await call(`/api/v1/admin/users/${maker.id}`, {
                cookie: admin,
                method: "PATCH",
                body: { disabled: true },
              })
            ).status
          ).toBe(200)
      })

      expect(status).toBe(404)
      expect(accounts(username)).toBe(0)
      expect(strays()).toBe(0)
      expect(await inspect(link)).toBe(404)
      // Revoked links are deleted; one whose maker was blocked behind the
      // server's back stays, unused and refused.
      expect(linkRows(link)).toBe(
        revoke === "blocked outside the server" ? 1 : 0
      )
      // Nothing is left holding the username.
      expect((await signUp(await accountLink(admin), username)).status).toBe(
        201
      )
    }
  )

  it("completes a sign-up whose link still stands", async () => {
    const hal = await asAdmin("hal")
    const link = await sharedLink(hal)
    const status = await signUpAround(link, "ivy", async () => {
      expect(accounts("ivy")).toBe(0)
    })
    expect(status).toBe(201)
    expect(await inspect(link)).toBe(404)
    const ivy = await login("ivy", "ivy password 1234")
    expect(ivy.status).toBe(200)
    expect(members(hal.workspace)).toHaveLength(2)
  })

  it("makes no account and spends no link until the sign-up commits", async () => {
    const link = await accountLink(admin)
    const status = await signUpAround(link, "nel", async () => {
      expect(accounts("nel")).toBe(0)
      expect(await inspect(link)).toBe(200)
      expect(linkRows(link)).toBe(1)
      expect(
        ctx.server.sqlite
          .prepare("select used_by from invites where hash = ?")
          .pluck()
          .get(createHash("sha256").update(link).digest("hex"))
      ).toBeNull()
      expect((await login("nel", "nel password 1234")).status).not.toBe(200)
    })
    expect(status).toBe(201)
    expect((await login("nel", "nel password 1234")).status).toBe(200)
    // Resets and blocks work on it as on anyone else.
    await ctx.server.control.resetPassword(userId("nel"), "nel password 5678")
    expect((await login("nel", "nel password 5678")).status).toBe(200)
  })

  it("keeps the link usable when the username is taken while the password is hashed", async () => {
    const link = await accountLink(admin)
    const status = await signUpAround(link, "oak", async () => {
      expect((await signUp(await accountLink(admin), "oak")).status).toBe(201)
    })
    expect(status).toBe(400)
    expect(accounts("oak")).toBe(1)
    expect(await inspect(link)).toBe(200)
    expect((await signUp(link, "oaf")).status).toBe(201)
  })

  it("gives one account for a link two people use at once", async () => {
    const link = await accountLink(admin)
    const statuses = (
      await Promise.all([signUp(link, "pip"), signUp(link, "poe")])
    ).map((r) => r.status)
    expect(statuses.sort()).toEqual([201, 404])
    expect(accounts("pip") + accounts("poe")).toBe(1)
    expect(strays()).toBe(0)
  })

  it("refuses a sign-up that would join another transaction on the connection", async () => {
    const link = await accountLink(admin)
    const files = ledgerFiles()
    // As a Better Auth request does across its awaits.
    ctx.server.sqlite.exec("begin")
    let refusal: unknown
    try {
      await ctx.server.control.signUp(
        link,
        { name: "Rio", username: "rio", password: "rio password 1234" },
        () => {}
      )
    } catch (error) {
      refusal = error
    } finally {
      ctx.server.sqlite.exec("rollback")
    }
    const { ConflictError } = await import("../server/store")
    expect(refusal).toBeInstanceOf(ConflictError)
    expect(accounts("rio")).toBe(0)
    expect(ledgerFiles()).toEqual(files)
    expect(await inspect(link)).toBe(200)
  })

  it("opens the shared workspace first after a sign-up with its link", async () => {
    const ros = await asAdmin("ros")
    const made = await signUp(await sharedLink(ros), "rue")
    expect(made.status).toBe(201)
    expect((made.json as { workspaceId: string }).workspaceId).toBe(
      ros.workspace
    )
    const { cookie } = await login("rue", "rue password 1234")
    const me = (await call("/api/v1/me", { cookie })).json as {
      defaultWorkspaceId: string
    }
    expect(me.defaultWorkspaceId).toBe(ros.workspace)
  })

  it("removes a new ledger whose file cannot be set up", async () => {
    const files = ledgerFiles()
    const open = openLedgers()
    ledgerFault.migrate = true
    const made = await quietly(() =>
      call("/api/v1/workspaces", { cookie: admin, body: { name: "Broken" } })
    )
    expect(made.status).toBe(500)
    expect(ledgerFiles()).toEqual(files)
    expect(openLedgers()).toBe(open)
  })

  it(
    "leaves no account and the link usable when the process dies mid sign-up",
    CLI_TEST,
    async () => {
      const link = await accountLink(admin)
      const registered = () =>
        new Set(
          ctx.server.sqlite.prepare("select id from workspaces").pluck().all()
        )
      // Another process is killed inside the sign-up's transaction, with the
      // account written and the personal ledger being set up.
      const child = spawn(
        process.execPath,
        [
          "--import",
          "tsx",
          "--input-type=module",
          "-e",
          `
        const { writeSync } = await import("node:fs")
        const { openServer } = await import("./server/server.ts")
        const server = await openServer({
          dataDir: process.env.DUES_DATA_DIR,
          migrationsDir: "drizzle",
          controlMigrationsDir: "drizzle-control",
          authSecret: process.env.DUES_AUTH_SECRET,
        })
        await server.control.signUp(
          process.env.LINK,
          { name: "Sid", username: "sid", password: "sid password 1234" },
          () => {
            writeSync(1, "ready\\n")
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)
          }
        )
        `,
        ],
        {
          env: { ...childEnv(ctx.dataDir), LINK: link },
          stdio: ["ignore", "pipe", "pipe"],
        }
      )
      let output = ""
      child.stderr.on("data", (chunk) => (output += String(chunk)))
      const exited = once(child, "exit")
      await new Promise<void>((resolve, reject) => {
        child.stdout.on("data", (chunk) => {
          if (String(chunk).includes("ready")) resolve()
        })
        void exited.then(() => reject(new Error(output || "exited early")))
      })
      const before = registered()
      child.kill("SIGKILL")
      await exited

      // Nothing to clean up, now or on the next start.
      expect(accounts("sid")).toBe(0)
      expect(strays()).toBe(0)
      expect(registered()).toEqual(before)
      expect(await inspect(link)).toBe(200)
      expect(existsSync(join(ctx.dataDir, "runs"))).toBe(false)
      expect((await signUp(link, "sid")).status).toBe(201)
      expect((await login("sid", "sid password 1234")).status).toBe(200)
    }
  )

  it("removes the new ledger when the sign-up rolls back", async () => {
    const link = await accountLink(admin)
    const files = ledgerFiles()
    const open = openLedgers()
    const touch = vi
      .spyOn(ctx.server.control, "touch")
      .mockImplementationOnce(() => {
        throw new Error("disk I/O error")
      })
    let status: number
    try {
      status = (await quietly(() => signUp(link, "pat"))).status
    } finally {
      touch.mockRestore()
    }
    expect(status).toBe(500)
    expect(accounts("pat")).toBe(0)
    expect(ledgerFiles()).toEqual(files)
    expect(openLedgers()).toBe(open)
    expect(await inspect(link)).toBe(200)
  })

  it("keeps pre-reset tokens hidden after the account is deleted", async () => {
    const colleague = await person("lou")
    const dee = await person("dee")
    await joinWorkspace(colleague, dee.cookie)
    const stale = await mint(dee.cookie, colleague.workspace)
    expect(await resetBy(await resetLink(dee.id), "dee password 5678")).toBe(
      200
    )
    expect(await listed(colleague.cookie, colleague.workspace)).toEqual([])
    // The colleague's ledger is busy, so leaving it cannot delete the token.
    const { Tokens } = await import("../server/tokens")
    const busy = vi
      .spyOn(Tokens.prototype, "revokeBy")
      .mockImplementation(() => {
        throw new Error("database is locked")
      })
    try {
      expect(
        (
          await call(`/api/v1/admin/users/${dee.id}`, {
            cookie: admin,
            method: "DELETE",
          })
        ).status
      ).toBe(204)
      expect(busy).toHaveBeenCalled()
    } finally {
      busy.mockRestore()
    }
    expect(await listed(colleague.cookie, colleague.workspace)).toEqual([])
    expect(await reach(ctx.app, stale.token)).toEqual(refused)
  })
})

/** An account with a token, stored by the release before generations. */
async function previousRelease(dataDir: string) {
  const old = await open(dataDir, {
    migrationsDir: migrationsUpTo("drizzle", "0016_hand_added_lines"),
    controlMigrationsDir: migrationsUpTo("drizzle-control", "0008_channels"),
  })
  try {
    const { createOwner } = await import("../server/auth")
    const user = await createOwner(old.auth, {
      name: "Pia",
      username: "pia",
      password: "pia password 1234",
    })
    const workspace = old.control.createWorkspace(user.id, "Home").id
    const sqlite = old.workspaces.ledger(workspace).sqlite
    expect(
      (sqlite.pragma("table_info(api_tokens)") as { name: string }[]).map(
        (c) => c.name
      )
    ).not.toContain("generation")
    const secret = randomBytes(24).toString("base64url")
    const token = `dues_${workspace}.${secret}`
    sqlite
      .prepare(
        `insert into api_tokens (id, name, prefix, hash, created_by, scopes)
         values (?, 'old agent', ?, ?, ?, 'read')`
      )
      .run(
        randomUUID(),
        `dues_…${secret.slice(0, 4)}`,
        createHash("sha256").update(token).digest("hex"),
        user.id
      )
    return { token, userId: user.id }
  } finally {
    old.close()
  }
}

it("keeps tokens made before generations existed working after the upgrade", async () => {
  const dataDir = tempDir("dues-reset-tokens-upgrade-")
  const { token, userId } = await previousRelease(dataDir)
  const ctx = await start(dataDir)
  try {
    expect(await reach(ctx.app, token)).toEqual(works)
    await ctx.server.control.resetPassword(userId, "pia password 5678")
    expect(await reach(ctx.app, token)).toEqual(refused)
  } finally {
    ctx.server.close()
  }
})

it("closes the databases it opened when a start fails", async () => {
  const dataDir = tempDir("dues-reset-tokens-failed-start-")
  const before = ledgerFault.controls.length
  await expect(
    open(dataDir, {
      migrationsDir: join(process.cwd(), "drizzle"),
      controlMigrationsDir: join(dataDir, "no-migrations"),
    })
  ).rejects.toThrow()
  const opened = ledgerFault.controls.slice(before)
  expect(opened).toHaveLength(1)
  expect(opened[0].open).toBe(false)
})
