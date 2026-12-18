import { execFile } from "node:child_process"
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

// A password reset removes the account's passkeys, and a passkey sign-in or
// registration still in flight loses to it. Synthetic people only.

const ORIGIN = "http://localhost:5173"
const SECRET = "reset-passkeys-secret-reset-passkeys"
// The CLI starts tsx in its own process; a hung one fails the test.
const CLI_TIMEOUT = 20_000
const CLI_TEST = { timeout: 30_000 }
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}

async function start(dataDir: string) {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const open = () =>
    openServer({
      dataDir,
      migrationsDir: join(process.cwd(), "drizzle"),
      controlMigrationsDir: join(process.cwd(), "drizzle-control"),
      authSecret: SECRET,
    })
  const server = await open()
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

/** `dues-cli reset-password`, in its own process. */
function cliReset(dataDir: string, username: string, password: string) {
  return new Promise<void>((resolve, reject) => {
    const child = execFile(
      process.execPath,
      ["--import", "tsx", "server/cli.ts", "reset-password", username],
      {
        env: {
          ...process.env,
          DUES_DATA_DIR: dataDir,
          DUES_AUTH_SECRET: SECRET,
          DUES_FX_SYNC: "0",
          DUES_PUSH: "0",
        },
        timeout: CLI_TIMEOUT,
      },
      (error, _stdout, stderr) =>
        error ? reject(new Error(stderr || String(error))) : resolve()
    )
    child.stdin!.end(password)
  })
}

let ip = 0
function client(app: App) {
  return async (
    path: string,
    init: { body?: unknown; cookie?: string } = {}
  ) => {
    const headers: Record<string, string> = {
      origin: ORIGIN,
      "x-real-ip": `10.9.${(++ip >> 8) % 250}.${ip % 250}`,
    }
    if (init.body !== undefined) headers["content-type"] = "application/json"
    if (init.cookie) headers.cookie = init.cookie
    const res = await app.request(path, {
      method: init.body !== undefined ? "POST" : "GET",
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

/** Just enough CBOR for a WebAuthn attestation object. */
function cbor(value: number | string | Buffer | Map<unknown, unknown>): Buffer {
  const head = (major: number, n: number) =>
    n < 24
      ? Buffer.from([(major << 5) | n])
      : n < 256
        ? Buffer.from([(major << 5) | 24, n])
        : Buffer.from([(major << 5) | 25, n >> 8, n & 255])
  if (typeof value === "number")
    return value >= 0 ? head(0, value) : head(1, -1 - value)
  if (typeof value === "string") {
    const bytes = Buffer.from(value)
    return Buffer.concat([head(3, bytes.length), bytes])
  }
  if (Buffer.isBuffer(value))
    return Buffer.concat([head(2, value.length), value])
  return Buffer.concat([
    head(5, value.size),
    ...[...value].flatMap(([k, v]) => [cbor(k as never), cbor(v as never)]),
  ])
}

const sha256 = (data: string | Buffer) =>
  createHash("sha256").update(data).digest()

type Authenticator = { id: string; key: KeyObject; count: number }

/** A software authenticator's answer to a registration (no attestation). */
function attestation(challenge: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  })
  const jwk = publicKey.export({ format: "jwk" })
  const credentialId = randomBytes(16)
  const cose = cbor(
    new Map<number, number | Buffer>([
      [1, 2], // EC2
      [3, -7], // ES256
      [-1, 1], // P-256
      [-2, Buffer.from(jwk.x!, "base64url")],
      [-3, Buffer.from(jwk.y!, "base64url")],
    ])
  )
  const length = Buffer.alloc(2)
  length.writeUInt16BE(credentialId.length)
  const authData = Buffer.concat([
    sha256(new URL(ORIGIN).hostname),
    Buffer.from([0x45]), // user present, verified, credential attached
    Buffer.alloc(4), // sign count
    Buffer.alloc(16), // AAGUID
    length,
    credentialId,
    cose,
  ])
  const id = credentialId.toString("base64url")
  const authenticator: Authenticator = { id, key: privateKey, count: 0 }
  return {
    authenticator,
    response: {
      id,
      rawId: id,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        clientDataJSON: Buffer.from(
          JSON.stringify({ type: "webauthn.create", challenge, origin: ORIGIN })
        ).toString("base64url"),
        attestationObject: cbor(
          new Map<string, string | Buffer | Map<unknown, unknown>>([
            ["fmt", "none"],
            ["attStmt", new Map()],
            ["authData", authData],
          ])
        ).toString("base64url"),
        transports: ["internal"],
      },
    },
  }
}

/** The same authenticator's answer to a sign-in. */
function assertion(authenticator: Authenticator, challenge: string) {
  const count = Buffer.alloc(4)
  count.writeUInt32BE(++authenticator.count)
  const authData = Buffer.concat([
    sha256(new URL(ORIGIN).hostname),
    Buffer.from([0x05]), // user present, verified
    count,
  ])
  const clientData = Buffer.from(
    JSON.stringify({ type: "webauthn.get", challenge, origin: ORIGIN })
  )
  return {
    id: authenticator.id,
    rawId: authenticator.id,
    type: "public-key",
    clientExtensionResults: {},
    response: {
      clientDataJSON: clientData.toString("base64url"),
      authenticatorData: authData.toString("base64url"),
      signature: sign(
        "sha256",
        Buffer.concat([authData, sha256(clientData)]),
        authenticator.key
      ).toString("base64url"),
    },
  }
}

describe("password reset and passkeys", () => {
  let ctx: Awaited<ReturnType<typeof start>>
  let call: ReturnType<typeof client>
  let admin = ""

  const login = async (username: string, password: string) => {
    const res = await call("/api/session/password", {
      body: { login: username, password },
    })
    return { status: res.status, cookie: cookieOf(res.headers) }
  }

  async function person(name: string) {
    const invite = await call("/api/v1/admin/invites", {
      cookie: admin,
      body: { days: 1 },
    })
    const password = `${name} password 1234`
    await call("/api/invites/sign-up", {
      body: {
        token: (invite.json as { token: string }).token,
        name,
        username: name,
        password,
      },
    })
    const { cookie } = await login(name, password)
    const me = (await call("/api/v1/me", { cookie })).json as {
      user: { id: string }
    }
    return { cookie, id: me.user.id }
  }

  /** Registration options; the challenge comes back as a cookie. */
  async function registerOptions(cookie: string) {
    const options = await call("/api/auth/passkey/generate-register-options", {
      cookie,
    })
    expect(options.status).toBe(200)
    return {
      challenge: (options.json as { challenge: string }).challenge,
      cookie: cookieOf(options.headers),
    }
  }

  /** Registers a passkey with a software authenticator. */
  async function register(cookie: string, options?: { cookie?: string }) {
    const asked = await registerOptions(cookie)
    const { authenticator, response } = attestation(asked.challenge)
    const res = await call("/api/auth/passkey/verify-registration", {
      cookie: `${options?.cookie ?? cookie}; ${asked.cookie}`,
      body: { response },
    })
    return { ...res, authenticator }
  }

  /** Signs in with a passkey; the session cookie, if any, comes back. */
  async function passkeySignIn(authenticator: Authenticator) {
    const options = await call(
      "/api/auth/passkey/generate-authenticate-options"
    )
    expect(options.status).toBe(200)
    const res = await call("/api/auth/passkey/verify-authentication", {
      cookie: cookieOf(options.headers),
      body: {
        response: assertion(
          authenticator,
          (options.json as { challenge: string }).challenge
        ),
      },
    })
    return { ...res, cookie: cookieOf(res.headers) }
  }

  const listed = async (cookie: string) =>
    (
      (await call("/api/v1/me/passkeys", { cookie })).json as {
        passkeys: unknown[]
      }
    ).passkeys

  const stored = (userId: string) => ({
    passkeys: ctx.server.sqlite
      .prepare(`select count(*) from auth_passkeys where "userId" = ?`)
      .pluck()
      .get(userId),
    details: ctx.server.sqlite
      .prepare(`select count(*) from passkey_details where user_id = ?`)
      .pluck()
      .get(userId),
  })

  const resetLink = async (userId: string) => {
    const reset = await call(`/api/v1/admin/users/${userId}/reset`, {
      cookie: admin,
      body: {},
    })
    expect(reset.status).toBe(201)
    return (reset.json as { token: string }).token
  }

  /** A reset through a link (this process) or the CLI (its own process). */
  async function resetter(by: "a reset link" | "the CLI", name: string) {
    const id = (
      ctx.server.sqlite
        .prepare(`select id from auth_users where username = ?`)
        .get(name) as { id: string }
    ).id
    const password = `${name} password 5678`
    const token = by === "a reset link" ? await resetLink(id) : null
    return {
      password,
      reset: () =>
        token
          ? ctx.server.control.resetWith(token, password)
          : cliReset(ctx.dataDir, name, password),
    }
  }

  let dataDir = ""
  beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), "dues-reset-passkeys-"))
    ctx = await start(dataDir)
    call = client(ctx.app)
    const { createOwner } = await import("../server/auth")
    await createOwner(ctx.server.auth, {
      name: "Ada",
      username: "ada",
      password: "ada password 1234",
    })
    admin = (await login("ada", "ada password 1234")).cookie
  })

  afterAll(() => {
    ctx?.server.close()
    if (dataDir) rmSync(dataDir, { recursive: true, force: true })
  })

  it("removes passkeys on a reset link", async () => {
    const mia = await person("mia")
    const added = await register(mia.cookie)
    expect(added.status).toBe(200)
    expect(stored(mia.id)).toEqual({ passkeys: 1, details: 1 })
    expect(await listed(mia.cookie)).toHaveLength(1)

    const token = await resetLink(mia.id)
    expect(
      (
        await call("/api/invites/reset", {
          body: { token, password: "mia password 5678" },
        })
      ).status
    ).toBe(200)
    expect(stored(mia.id)).toEqual({ passkeys: 0, details: 0 })
    expect((await login("mia", "mia password 1234")).status).toBe(401)
    const fresh = await login("mia", "mia password 5678")
    expect(fresh.status).toBe(200)
    expect(await listed(fresh.cookie)).toEqual([])
    // The removed passkey no longer signs in.
    const gone = await passkeySignIn(added.authenticator)
    expect(gone.status).toBe(401)
    expect(gone.json).toMatchObject({ code: "PASSKEY_NOT_FOUND" })
  })

  it("removes passkeys on a reset from the server CLI", CLI_TEST, async () => {
    const noa = await person("noa")
    const now = new Date().toISOString()
    ctx.server.sqlite
      .prepare(
        `insert into auth_passkeys (id, name, "publicKey", "userId", "credentialID",
           counter, "deviceType", "backedUp", transports, "createdAt", aaguid)
         values ('pk-noa', null, 'key', ?, 'cred-noa', 0, 'multiDevice', 1,
           'internal', ?, null)`
      )
      .run(noa.id, now)
    ctx.server.sqlite
      .prepare(
        `insert into passkey_details (passkey_id, user_id, created_user_agent)
         values ('pk-noa', ?, 'Mozilla/5.0')`
      )
      .run(noa.id)
    expect(await listed(noa.cookie)).toHaveLength(1)

    await cliReset(ctx.dataDir, "noa", "noa password 5678")
    expect(stored(noa.id)).toEqual({ passkeys: 0, details: 0 })
    const fresh = await login("noa", "noa password 5678")
    expect(fresh.status).toBe(200)
    expect(await listed(fresh.cookie)).toEqual([])
  })

  it("signs in with a passkey on the connection that guards registrations", async () => {
    const lea = await person("lea")
    const added = await register(lea.cookie)
    expect(added.status).toBe(200)
    const signedIn = await passkeySignIn(added.authenticator)
    expect(signedIn.status).toBe(200)
    expect((await call("/api/v1/me", { cookie: signedIn.cookie })).status).toBe(
      200
    )
    expect(
      ctx.server.sqlite
        .prepare(
          `select method, passkey_id is not null as known from session_details
           where user_id = ? order by created_at desc limit 1`
        )
        .get(lea.id)
    ).toEqual({ method: "passkey", known: 1 })
  })

  it.each(["a reset link", "the CLI"] as const)(
    "refuses a passkey sign-in that %s overtakes",
    async (by) => {
      const name = by === "a reset link" ? "kai" : "uma"
      const someone = await person(name)
      const added = await register(someone.cookie)
      expect(added.status).toBe(200)
      const { password, reset } = await resetter(by, name)
      const adapter = (await ctx.server.auth.$context).adapter
      const update = adapter.update
      let done = false
      // The assertion is verified; its counter is written next, then the
      // session.
      adapter.update = (async (...args: Parameters<typeof adapter.update>) => {
        if (args[0].model === "passkey" && !done) {
          await reset()
          done = true
        }
        return update.apply(adapter, args)
      }) as typeof adapter.update
      try {
        const signedIn = await passkeySignIn(added.authenticator)
        expect(done).toBe(true)
        expect(signedIn.status).toBe(401)
        expect(signedIn.json).toMatchObject({ code: "PASSKEY_NOT_FOUND" })
        expect(signedIn.headers.getSetCookie()).toEqual([])
      } finally {
        adapter.update = update
      }
      expect(
        ctx.server.sqlite
          .prepare(`select count(*) from auth_sessions where "userId" = ?`)
          .pluck()
          .get(someone.id)
      ).toBe(0)
      expect(stored(someone.id)).toEqual({ passkeys: 0, details: 0 })
      expect((await login(name, password)).status).toBe(200)
    },
    CLI_TEST.timeout
  )

  it("refuses a passkey sign-in whose verified passkey was replaced", async () => {
    const ren = await person("ren")
    const added = await register(ren.cookie)
    expect(added.status).toBe(200)
    const sessions = () =>
      ctx.server.sqlite
        .prepare(`select count(*) from auth_sessions where "userId" = ?`)
        .pluck()
        .get(ren.id)
    const before = sessions()
    // Another process removes the passkey the assertion was verified with
    // and stores a new one under the same credential ID, after the counter
    // update and before the session is checked.
    const other = new Database(ctx.server.sqlite.name)
    const adapter = (await ctx.server.auth.$context).adapter
    const update = adapter.update
    let replaced = false
    adapter.update = (async (...args: Parameters<typeof adapter.update>) => {
      const result = await update.apply(adapter, args)
      if (args[0].model === "passkey" && !replaced) {
        other.transaction(() => {
          const row = other
            .prepare(`select * from auth_passkeys where "userId" = ?`)
            .get(ren.id) as Record<string, unknown>
          other.prepare(`delete from auth_passkeys where id = ?`).run(row.id)
          other
            .prepare(
              `insert into auth_passkeys (id, name, "publicKey", "userId",
                 "credentialID", counter, "deviceType", "backedUp",
                 transports, "createdAt", aaguid)
               values ('pk-ren-new', null, ?, ?, ?, 0, 'singleDevice', 0,
                 'internal', ?, null)`
            )
            .run(row.publicKey, ren.id, row.credentialID, row.createdAt)
        })()
        replaced = true
      }
      return result
    }) as typeof adapter.update
    try {
      const signedIn = await passkeySignIn(added.authenticator)
      expect(replaced).toBe(true)
      expect(signedIn.status).toBe(401)
      expect(signedIn.json).toMatchObject({ code: "PASSKEY_NOT_FOUND" })
      expect(signedIn.headers.getSetCookie()).toEqual([])
    } finally {
      adapter.update = update
      other.close()
    }
    expect(sessions()).toBe(before)
  })

  it("refuses a passkey sign-in whose passkey was replaced before its counter update", async () => {
    const max = await person("max")
    const added = await register(max.cookie)
    expect(added.status).toBe(200)
    const sessions = () =>
      ctx.server.sqlite
        .prepare(`select count(*) from auth_sessions where "userId" = ?`)
        .pluck()
        .get(max.id)
    const before = sessions()
    // Another process removes the passkey once the plugin has read it and
    // stores a new one under the same credential ID, so the counter update
    // finds no row.
    const other = new Database(ctx.server.sqlite.name)
    const adapter = (await ctx.server.auth.$context).adapter
    const findOne = adapter.findOne
    let replaced = false
    adapter.findOne = async (...args) => {
      const result = await findOne.apply(adapter, args)
      if (args[0].model === "passkey" && !replaced) {
        other.transaction(() => {
          const row = other
            .prepare(`select * from auth_passkeys where "userId" = ?`)
            .get(max.id) as Record<string, unknown>
          other.prepare(`delete from auth_passkeys where id = ?`).run(row.id)
          other
            .prepare(
              `insert into auth_passkeys (id, name, "publicKey", "userId",
                 "credentialID", counter, "deviceType", "backedUp",
                 transports, "createdAt", aaguid)
               values ('pk-max-new', null, ?, ?, ?, 0, 'singleDevice', 0,
                 'internal', ?, null)`
            )
            .run(row.publicKey, max.id, row.credentialID, row.createdAt)
        })()
        replaced = true
      }
      return result as never
    }
    try {
      const signedIn = await passkeySignIn(added.authenticator)
      expect(replaced).toBe(true)
      expect(signedIn.status).toBe(401)
      expect(signedIn.json).toMatchObject({ code: "PASSKEY_NOT_FOUND" })
      expect(signedIn.headers.getSetCookie()).toEqual([])
    } finally {
      adapter.findOne = findOne
      other.close()
    }
    expect(sessions()).toBe(before)
  })

  it("notes the passkey row a sign-in verified, not another with its credential ID", async () => {
    const liv = await person("liv")
    const added = await register(liv.cookie)
    expect(added.status).toBe(200)
    const verified = ctx.server.sqlite
      .prepare(`select * from auth_passkeys where "userId" = ?`)
      .get(liv.id) as Record<string, unknown>
    ctx.server.sqlite
      .prepare(
        `insert into auth_passkeys (id, name, "publicKey", "userId",
           "credentialID", counter, "deviceType", "backedUp", transports,
           "createdAt", aaguid)
         values ('pk-liv-twin', null, 'key', ?, ?, 0, 'singleDevice', 0,
           'internal', ?, null)`
      )
      .run(liv.id, verified.credentialID, new Date().toISOString())
    const signedIn = await passkeySignIn(added.authenticator)
    expect(signedIn.status).toBe(200)
    const used = (id: string) =>
      ctx.server.sqlite
        .prepare(
          `select p.counter, d.last_used_at is not null as used
           from auth_passkeys p
           left join passkey_details d on d.passkey_id = p.id
           where p.id = ?`
        )
        .get(id)
    expect(used(verified.id as string)).toEqual({ counter: 1, used: 1 })
    expect(used("pk-liv-twin")).toEqual({ counter: 0, used: 0 })
    expect(
      ctx.server.sqlite
        .prepare(
          `select passkey_id from session_details
           where user_id = ? and method = 'passkey'`
        )
        .pluck()
        .all(liv.id)
    ).toEqual([verified.id])
  })

  it("starts no session with a passkey registration", async () => {
    const tia = await person("tia")
    const { password, reset } = await resetter("a reset link", "tia")
    const adapter = (await ctx.server.auth.$context).internalAdapter
    const createSession = adapter.createSession
    let done = false
    // With createSession the plugin stores the passkey and the session in
    // one transaction; a reset in this process would run inside it, after
    // the insert and before the session.
    adapter.createSession = async (...args) => {
      if (!done) {
        await reset()
        done = true
      }
      return createSession.apply(adapter, args)
    }
    try {
      const asked = await registerOptions(tia.cookie)
      const added = await call("/api/auth/passkey/verify-registration", {
        cookie: `${tia.cookie}; ${asked.cookie}`,
        body: {
          response: attestation(asked.challenge).response,
          createSession: true,
        },
      })
      expect(added.status).toBe(400)
      expect(added.json).toMatchObject({ code: "SESSION_NOT_STARTED" })
      expect(added.headers.getSetCookie()).toEqual([])
      expect(done).toBe(false)
    } finally {
      adapter.createSession = createSession
    }
    expect(stored(tia.id)).toEqual({ passkeys: 0, details: 0 })
    await reset()
    expect(
      ctx.server.sqlite
        .prepare(`select count(*) from auth_sessions where "userId" = ?`)
        .pluck()
        .get(tia.id)
    ).toBe(0)
    expect((await login("tia", password)).status).toBe(200)
  })

  it.each(["a reset link", "the CLI"] as const)(
    "refuses a passkey whose session %s ended mid-registration",
    async (by) => {
      const name = by === "a reset link" ? "ora" : "pia"
      const someone = await person(name)
      const { password, reset } = await resetter(by, name)
      // A migration that rebuilds the table drops the trigger; it comes back.
      ctx.server.sqlite.exec(
        `drop trigger if exists temp.passkey_needs_session`
      )
      const adapter = (await ctx.server.auth.$context).internalAdapter
      const consume = adapter.consumeVerificationValue
      let done = false
      // Past the session check, before the WebAuthn response is verified
      // and the passkey stored.
      adapter.consumeVerificationValue = async (...args) => {
        const value = await consume.apply(adapter, args)
        await reset()
        done = true
        return value
      }
      try {
        const added = await register(someone.cookie)
        expect(done).toBe(true)
        expect(added.status).toBe(401)
        expect(added.json).toMatchObject({ code: "SESSION_ENDED" })
        expect(added.headers.getSetCookie()).toEqual([])
      } finally {
        adapter.consumeVerificationValue = consume
      }
      expect(stored(someone.id)).toEqual({ passkeys: 0, details: 0 })
      const fresh = await login(name, password)
      expect(fresh.status).toBe(200)
      expect(await listed(fresh.cookie)).toEqual([])
      // A session that still exists registers as before.
      expect((await register(fresh.cookie)).status).toBe(200)
      expect(stored(someone.id)).toEqual({ passkeys: 1, details: 1 })
    },
    CLI_TEST.timeout
  )

  it("refuses a registration challenge that outlived its session", async () => {
    const eva = await person("eva")
    const { password, reset } = await resetter("a reset link", "eva")
    const asked = await registerOptions(eva.cookie)
    await reset()
    const fresh = await login("eva", password)
    expect(fresh.status).toBe(200)
    const added = await call("/api/auth/passkey/verify-registration", {
      cookie: `${fresh.cookie}; ${asked.cookie}`,
      body: { response: attestation(asked.challenge).response },
    })
    expect(added.status).toBe(401)
    expect(added.json).toMatchObject({ code: "SESSION_ENDED" })
    expect(stored(eva.id)).toEqual({ passkeys: 0, details: 0 })
  })

  it("keeps no registration challenge without a session", async () => {
    const before = ctx.server.auth.options.databaseHooks?.verification?.create
      ?.before as (verification: unknown, context: unknown) => Promise<unknown>
    await expect(
      before(
        { identifier: "challenge", value: JSON.stringify({}) },
        {
          path: "/passkey/generate-register-options",
          context: { session: null },
        }
      )
    ).rejects.toMatchObject({ statusCode: 401 })
  })

  it("registers passkeys only through the guarded handler", async () => {
    const ivy = await person("ivy")
    const asked = await registerOptions(ivy.cookie)
    await expect(
      ctx.server.auth.api.verifyPasskeyRegistration({
        body: { response: attestation(asked.challenge).response as never },
        headers: new Headers({
          origin: ORIGIN,
          cookie: `${ivy.cookie}; ${asked.cookie}`,
        }),
      })
    ).rejects.toMatchObject({ statusCode: 401 })
    expect(stored(ivy.id)).toEqual({ passkeys: 0, details: 0 })
  })

  it("answers other failures of a registration as they are", async () => {
    const ian = await person("ian")
    const adapter = (await ctx.server.auth.$context).adapter
    const create = adapter.create
    // The session ends and the insert fails, but not by the trigger.
    adapter.create = (async (...args: Parameters<typeof adapter.create>) => {
      if (args[0].model !== "passkey") return create.apply(adapter, args)
      ctx.server.sqlite
        .prepare(`delete from auth_sessions where "userId" = ?`)
        .run(ian.id)
      throw new Error("disk I/O error")
    }) as typeof adapter.create
    try {
      expect((await register(ian.cookie)).status).toBe(500)
    } finally {
      adapter.create = create
    }
  })

  it.each(["registered", "signed in with"] as const)(
    "keeps no details of a passkey removed while it is %s",
    async (how) => {
      const name = how === "registered" ? "ula" : "zoe"
      const someone = await person(name)
      ctx.server.sqlite
        .prepare(
          `insert into auth_passkeys (id, name, "publicKey", "userId", "credentialID",
             counter, "deviceType", "backedUp", transports, "createdAt", aaguid)
           values (?, null, 'key', ?, ?, 0, 'multiDevice', 1, 'internal', ?, null)`
        )
        .run(`pk-${name}`, someone.id, `cred-${name}`, new Date().toISOString())
      // A reset from the CLI commits just before the details are written.
      const cli = new Database(ctx.server.sqlite.name)
      const sqlite = new Proxy(ctx.server.sqlite, {
        get(target, key) {
          if (key === "prepare")
            return (sql: string) => {
              if (sql.includes("insert into passkey_details"))
                cli
                  .prepare(`delete from auth_passkeys where "userId" = ?`)
                  .run(someone.id)
              return target.prepare(sql)
            }
          const value = Reflect.get(target, key) as unknown
          return typeof value === "function" ? value.bind(target) : value
        },
      })
      try {
        if (how === "registered") {
          const { SignIns } = await import("../server/sign-ins")
          new SignIns(sqlite, ctx.server.auth).registered(
            `pk-${name}`,
            "Mozilla/5.0",
            { app: false, touch: false },
            "handle"
          )
        } else {
          const { recordSessionStart } = await import("../server/sign-ins")
          recordSessionStart(
            sqlite,
            { id: `session-${name}`, userId: someone.id },
            {
              path: "/passkey/verify-authentication",
              body: { response: { id: `cred-${name}`, response: {} } },
            },
            `pk-${name}`
          )
        }
      } finally {
        cli.close()
      }
      expect(stored(someone.id)).toEqual({ passkeys: 0, details: 0 })
    }
  )
})
