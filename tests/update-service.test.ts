import { generateKeyPairSync, sign } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { keyIdOf, signRelease } from "../server/update/release"
import {
  UpdateRefused,
  UpdateService,
  type UpdateServiceOptions,
} from "../server/update/service"
import type {
  Release,
  SignedRelease,
  UpdateRequest,
  UpdateRun,
} from "../shared/update"

const { publicKey, privateKey } = generateKeyPairSync("ed25519")
const rawKey = publicKey.export({ format: "der", type: "spki" }).subarray(-32)
const keyId = keyIdOf(rawKey)
const keys = { [keyId]: rawKey.toString("base64") }
const signer = { keyId, sign: (m: Buffer) => sign(null, m, privateKey) }

const release = (patch: Partial<Release> = {}): Release => ({
  schema: 1,
  version: "1.3.0",
  publishedAt: "2026-12-18T10:00:00Z",
  security: false,
  minUpgradeFrom: null,
  minNode: 24,
  notes: "- Faster statement imports",
  notesUrl: "https://github.com/example/dues/releases/tag/v1.3.0",
  image: { name: "ghcr.io/example/dues", digest: `sha256:${"a".repeat(64)}` },
  tarballs: {},
  ...patch,
})

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})
function temp() {
  const dir = mkdtempSync(join(tmpdir(), "dues-update-"))
  dirs.push(dir)
  return dir
}

type Served = { status: number; body?: string }

function setup(
  options: Partial<UpdateServiceOptions> & { served?: Served[] } = {}
) {
  const dataDir = options.dataDir ?? temp()
  const stateDir = options.stateDir ?? temp()
  const served = options.served ?? []
  const requests: { url: string; headers: Headers }[] = []
  let clock = Date.parse("2026-12-18T12:00:00Z")
  const fake = (async (url: URL | string, init?: RequestInit) => {
    requests.push({ url: String(url), headers: new Headers(init?.headers) })
    const next = served.shift()
    if (!next) throw new TypeError("fetch failed")
    return new Response(next.body ?? null, { status: next.status })
  }) as typeof fetch
  const service = new UpdateService({
    dataDir,
    stateDir,
    url: "https://example.com/releases/latest/download/dues-release.json",
    enabled: true,
    version: "1.2.0",
    build: "abc-1234567",
    commit: "1234567",
    install: "docker",
    nodeMajor: 24,
    fetch: fake,
    now: () => clock,
    keys,
    ...options,
  })
  return {
    service,
    dataDir,
    stateDir,
    requests,
    served,
    tick: (ms: number) => (clock += ms),
    now: () => clock,
  }
}

const ok = (r: Release | SignedRelease) => ({
  status: 200,
  body: JSON.stringify("payload" in r ? r : signRelease(r, [signer])),
})

function sidecar(stateDir: string, seenAt: string) {
  writeFileSync(
    join(stateDir, "updater.json"),
    JSON.stringify({ protocol: 1, kind: "docker", version: "1.2.0", seenAt })
  )
}

describe("release checks", () => {
  it("offers a newer signed release and sends nothing about the server", async () => {
    const t = setup({ served: [ok(release())] })
    await t.service.check()
    const view = t.service.overview()
    expect(view.available).toMatchObject({
      version: "1.3.0",
      major: false,
      blocked: null,
      notes: "- Faster statement imports",
    })
    expect(view.check).toEqual({
      enabled: true,
      checkedAt: "2026-12-18T12:00:00.000Z",
      error: null,
    })
    expect(t.requests[0].url).not.toContain("?")
    expect(t.requests[0].headers.get("user-agent")).toBe("Dues")
  })

  it("offers nothing for the running version or an older one", async () => {
    for (const version of ["1.2.0", "1.1.9"]) {
      const t = setup({ served: [ok(release({ version }))] })
      await t.service.check()
      expect(t.service.overview().available).toBeNull()
    }
  })

  it("marks a new major version", async () => {
    const t = setup({ served: [ok(release({ version: "2.0.0" }))] })
    await t.service.check()
    expect(t.service.overview().available?.major).toBe(true)
  })

  it("keeps the last good release when a later check fails or does not verify", async () => {
    const forged = signRelease(release({ version: "9.9.9" }), [
      {
        keyId,
        sign: () =>
          sign(
            null,
            Buffer.from("x"),
            generateKeyPairSync("ed25519").privateKey
          ),
      },
    ])
    const t = setup({
      served: [ok(release()), { status: 200, body: JSON.stringify(forged) }],
    })
    await t.service.check()
    await t.service.check()
    expect(t.service.overview().check.error).toBe("invalid")
    expect(t.service.overview().available?.version).toBe("1.3.0")
    await t.service.check() // nothing served: the network is down
    expect(t.service.overview().check.error).toBe("unreachable")
    expect(t.service.overview().available?.version).toBe("1.3.0")
  })

  it("treats a missing release file as nothing new", async () => {
    const t = setup({ served: [{ status: 404 }] })
    await t.service.check()
    expect(t.service.overview().check.error).toBeNull()
    expect(t.service.overview().available).toBeNull()
  })

  it("withdraws an offer once the release file is gone", async () => {
    const t = setup({ served: [ok(release()), { status: 404 }] })
    await t.service.check()
    expect(t.service.overview().available?.version).toBe("1.3.0")
    await t.service.check()
    expect(t.service.overview().available).toBeNull()
  })

  it("follows redirects on https only", async () => {
    const redirect = (location: string) =>
      new Response(null, { status: 302, headers: { location } })
    const body = JSON.stringify(signRelease(release(), [signer]))
    const hops = [
      redirect("https://objects.example.com/asset?sig=1"),
      new Response(body),
    ]
    const followed = setup({
      fetch: (async () => hops.shift()!) as unknown as typeof fetch,
    })
    await followed.service.check()
    expect(followed.service.overview().available?.version).toBe("1.3.0")

    const downgraded = setup({
      fetch: (async () =>
        redirect("http://169.254.169.254/latest")) as unknown as typeof fetch,
    })
    await downgraded.service.check()
    expect(downgraded.service.overview().check.error).toBe("unreachable")
  })

  it("refuses a response larger than any release file", async () => {
    const t = setup({ served: [{ status: 200, body: "x".repeat(300_000) }] })
    await t.service.check()
    expect(t.service.overview().check.error).toBe("unreachable")
  })

  it("remembers the last check across restarts", async () => {
    const t = setup({ served: [ok(release())] })
    await t.service.check()
    const again = setup({ dataDir: t.dataDir, stateDir: t.stateDir })
    expect(again.service.overview().available?.version).toBe("1.3.0")
  })

  it("reads a release from a file for servers without internet", async () => {
    const dir = temp()
    const file = join(dir, "dues-release.json")
    writeFileSync(file, JSON.stringify(signRelease(release(), [signer])))
    const t = setup({ url: `file://${file}` })
    await t.service.check()
    expect(t.service.overview().available?.version).toBe("1.3.0")
  })

  it("throttles checks by hand and refuses them when turned off", async () => {
    const t = setup({ served: [ok(release()), ok(release())] })
    await t.service.checkNow()
    await t.service.checkNow()
    expect(t.requests).toHaveLength(1)
    t.tick(31_000)
    await t.service.checkNow()
    expect(t.requests).toHaveLength(2)
    const off = setup({ enabled: false })
    await expect(off.service.checkNow()).rejects.toThrow(UpdateRefused)
  })
})

describe("update requests", () => {
  async function ready(patch: Partial<Release> = {}, options = {}) {
    const t = setup({ served: [ok(release(patch))], ...options })
    await t.service.check()
    return t
  }

  it("says there is no updater on an install without one", async () => {
    const t = await ready()
    expect(t.service.overview().updater).toBeNull()
    expect(() => t.service.request("admin", "1.3.0")).toThrow(
      /updater is not running/
    )
  })

  it("refuses a sidecar that went quiet", async () => {
    const t = await ready()
    sidecar(t.stateDir, new Date(t.now() - 10 * 60_000).toISOString())
    expect(t.service.overview().updater).toMatchObject({ alive: false })
    expect(() => t.service.request("admin", "1.3.0")).toThrow(UpdateRefused)
  })

  it("hands the signed release to the updater, once", async () => {
    const t = await ready()
    sidecar(t.stateDir, new Date(t.now()).toISOString())
    const id = t.service.request("admin-1", "1.3.0")
    const written = JSON.parse(
      readFileSync(join(t.dataDir, "update", "request.json"), "utf8")
    ) as UpdateRequest
    expect(written).toMatchObject({
      protocol: 1,
      id,
      from: "1.2.0",
      to: "1.3.0",
      requestedBy: "admin-1",
    })
    expect(written.release.signatures[0].keyId).toBe(keyId)
    expect(t.service.overview().requested).toMatchObject({ id, to: "1.3.0" })
    expect(() => t.service.request("admin-1", "1.3.0")).toThrow(
      /already in progress/
    )

    // The updater picks it up: its run replaces the request.
    const run: UpdateRun = {
      protocol: 1,
      id,
      from: "1.2.0",
      to: "1.3.0",
      state: "running",
      step: "migrate",
      error: null,
      backup: "/data/backups/pre-update-1.2.0-to-1.3.0",
      replaced: null,
      startedAt: new Date(t.now()).toISOString(),
      updatedAt: new Date(t.now()).toISOString(),
    }
    writeFileSync(join(t.stateDir, "status.json"), JSON.stringify(run))
    expect(t.service.overview().requested).toBeNull()
    expect(t.service.overview().run).toMatchObject({ state: "running" })
    expect(() => t.service.request("admin-1", "1.3.0")).toThrow(
      /already in progress/
    )
    writeFileSync(
      join(t.stateDir, "status.json"),
      JSON.stringify({ ...run, state: "rolled_back", step: "rollback" })
    )
    expect(t.service.request("admin-1", "1.3.0")).not.toBe(id)
  })

  it("says an update is in progress from the request to the run's end", async () => {
    const t = await ready()
    sidecar(t.stateDir, new Date(t.now()).toISOString())
    expect(t.service.inProgress()).toBe(false)
    const id = t.service.request("admin", "1.3.0")
    expect(t.service.inProgress()).toBe(true)
    const run = (state: UpdateRun["state"]): UpdateRun => ({
      protocol: 1,
      id,
      from: "1.2.0",
      to: "1.3.0",
      state,
      step: "backup",
      error: null,
      backup: null,
      replaced: null,
      startedAt: new Date(t.now()).toISOString(),
      updatedAt: new Date(t.now()).toISOString(),
    })
    writeFileSync(
      join(t.stateDir, "status.json"),
      JSON.stringify(run("running"))
    )
    t.tick(3_000)
    expect(t.service.inProgress()).toBe(true)
    writeFileSync(join(t.stateDir, "status.json"), JSON.stringify(run("done")))
    // Read again only after a moment: every API answer asks.
    expect(t.service.inProgress()).toBe(true)
    t.tick(3_000)
    expect(t.service.inProgress()).toBe(false)
  })

  it("hands a refusal over at once, with the updater's reason", async () => {
    const t = await ready()
    sidecar(t.stateDir, new Date(t.now()).toISOString())
    const id = t.service.request("admin", "1.3.0")
    const at = new Date(t.now()).toISOString()
    writeFileSync(
      join(t.stateDir, "status.json"),
      JSON.stringify({
        protocol: 1,
        id,
        from: "1.2.0",
        to: "1.3.0",
        state: "refused",
        step: "download",
        error: "Not enough free disk space",
        backup: null,
        replaced: null,
        startedAt: at,
        updatedAt: at,
      })
    )
    const view = t.service.overview()
    expect(view.run).toMatchObject({
      state: "refused",
      error: expect.stringMatching(/disk/),
    })
    expect(view.requested).toBeNull()
    t.tick(3_000) // past the two seconds inProgress() trusts its last look
    expect(t.service.inProgress()).toBe(false)
    expect(() => t.service.request("admin", "1.3.0")).not.toThrow()
  })

  it("does not wait on a request the updater answered while finishing an earlier run", async () => {
    const t = await ready()
    sidecar(t.stateDir, new Date(t.now()).toISOString())
    const id = t.service.request("admin", "1.3.0")
    const at = new Date(t.now()).toISOString()
    // The answer went to answered.json; status.json is back on the earlier
    // run the updater is still tidying up after.
    writeFileSync(
      join(t.stateDir, "answered.json"),
      JSON.stringify([
        {
          id,
          state: "refused",
          error:
            "The previous update is still tidying up; try again in a minute",
          at,
        },
      ])
    )
    writeFileSync(
      join(t.stateDir, "status.json"),
      JSON.stringify({
        protocol: 1,
        id: "earlier-run",
        from: "1.1.0",
        to: "1.2.0",
        state: "done",
        step: "health",
        error:
          "Updated to 1.2.0. Tidying up after it is waiting for Docker or systemd",
        backup: null,
        replaced: null,
        startedAt: at,
        updatedAt: at,
      })
    )
    expect(t.service.overview().requested).toBeNull()
    // The page watching this request reads the answer from here.
    expect(t.service.overview().answer).toMatchObject({
      id,
      state: "refused",
      error: expect.stringMatching(/still tidying up/),
    })
    t.tick(3_000)
    expect(t.service.inProgress()).toBe(false)
    expect(() => t.service.request("admin", "1.3.0")).not.toThrow()
  })

  it("lets a request the updater never answered expire", async () => {
    const t = await ready()
    sidecar(t.stateDir, new Date(t.now()).toISOString())
    t.service.request("admin", "1.3.0")
    t.tick(11 * 60_000)
    sidecar(t.stateDir, new Date(t.now()).toISOString())
    expect(t.service.overview().requested).toBeNull()
    expect(() => t.service.request("admin", "1.3.0")).not.toThrow()
  })

  it("stops waiting on a run the updater went silent on", async () => {
    const t = await ready()
    sidecar(t.stateDir, new Date(t.now()).toISOString())
    const at = new Date(t.now() - 6 * 60_000).toISOString()
    writeFileSync(
      join(t.stateDir, "status.json"),
      JSON.stringify({
        protocol: 1,
        id: "old-run",
        from: "1.2.0",
        to: "1.3.0",
        state: "running",
        step: "migrate",
        error: null,
        backup: null,
        replaced: null,
        startedAt: at,
        updatedAt: at,
      })
    )
    expect(t.service.overview().run).toMatchObject({
      state: "failed",
      error: expect.stringMatching(/stopped reporting/),
    })
    expect(() => t.service.request("admin", "1.3.0")).not.toThrow()
  })

  it("refuses a version that is not the one on offer", async () => {
    const t = await ready()
    sidecar(t.stateDir, new Date(t.now()).toISOString())
    expect(() => t.service.request("admin", "1.4.0")).toThrow(/no longer/)
    expect(existsSync(join(t.dataDir, "update", "request.json"))).toBe(false)
  })

  it("blocks a jump past the oldest version allowed to update straight", async () => {
    const t = await ready({ minUpgradeFrom: "1.2.5" })
    sidecar(t.stateDir, new Date(t.now()).toISOString())
    expect(t.service.overview().available?.blocked).toBe("upgrade-path")
    expect(() => t.service.request("admin", "1.3.0")).toThrow(UpdateRefused)
  })

  it("blocks a bare install whose Node is too old, not an image", async () => {
    const bare = await ready({ minNode: 26 }, { install: "systemd" })
    expect(bare.service.overview().available?.blocked).toBe("node")
    const image = await ready({ minNode: 26 }, { install: "docker" })
    expect(image.service.overview().available?.blocked).toBeNull()
  })
})

describe("the Updates API", () => {
  const ORIGIN = "http://localhost:5173"
  type App = { request: (p: string, i?: RequestInit) => Promise<Response> }
  let app: App
  let admin = ""
  let member = ""
  let stateDir = ""

  const login = async (name: string) =>
    (
      await app.request("/api/session/password", {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ login: name, password: `${name} password 1` }),
      })
    ).headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ")

  const call = (path: string, cookie: string, body?: unknown) =>
    app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin: ORIGIN,
        cookie,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  beforeAll(async () => {
    const dir = temp()
    stateDir = temp()
    mkdirSync(stateDir, { recursive: true })
    process.env.DUES_FX_SYNC = "0"
    process.env.DUES_FETCH_ICONS = "0"
    const { openServer } = await import("../server/server")
    const { createApp } = await import("../server/app")
    const { createOwner, createUser } = await import("../server/auth")
    const server = await openServer({
      dataDir: dir,
      migrationsDir: join(process.cwd(), "drizzle"),
      controlMigrationsDir: join(process.cwd(), "drizzle-control"),
      authSecret: "updates-secret-updates-secret-updates",
    })
    await createOwner(server.auth, {
      name: "Avery",
      username: "avery",
      password: "avery password 1",
    })
    await createUser(server.auth, {
      name: "Rowan",
      username: "rowan",
      password: "rowan password 1",
      role: "member",
    })
    const updates = new UpdateService({
      dataDir: dir,
      stateDir,
      url: "https://example.com/dues-release.json",
      enabled: true,
      version: "1.2.0",
      build: "abc-1234567",
      commit: "1234567",
      install: "docker",
      keys,
      fetch: (async () =>
        new Response(
          JSON.stringify(signRelease(release(), [signer]))
        )) as unknown as typeof fetch,
    })
    app = createApp({
      control: server.control,
      workspaces: server.workspaces,
      fx: server.fx,
      auth: server.auth,
      setupToken: () => null,
      updates,
    }) as unknown as App
    admin = await login("avery")
    member = await login("rowan")
  })

  it("shows the running version to admins only", async () => {
    const res = await call("/api/v1/admin/update", admin)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      current: { version: "1.2.0" },
      install: "docker",
      available: null,
    })
    expect((await call("/api/v1/admin/update", member)).status).toBe(403)
    expect((await call("/api/v1/admin/update", "")).status).toBe(401)
  })

  it("checks on request and installs through the updater", async () => {
    const checked = await call("/api/v1/admin/update/check", admin, {})
    expect(checked.status).toBe(200)
    expect((await checked.json()).available.version).toBe("1.3.0")
    expect(
      (await call("/api/v1/admin/update", member, { version: "1.3.0" })).status
    ).toBe(403)
    const noUpdater = await call("/api/v1/admin/update", admin, {
      version: "1.3.0",
    })
    expect(noUpdater.status).toBe(503)
    sidecar(stateDir, new Date().toISOString())
    const started = await call("/api/v1/admin/update", admin, {
      version: "1.3.0",
    })
    expect(started.status).toBe(202)
    expect((await started.json()).requested.to).toBe("1.3.0")
    // Every answer now tells open pages, members' too, that it is updating.
    const read = await call("/api/v1/me", member)
    expect(read.headers.get("x-dues-update")).toBe("running")
  })

  it("refuses a request from another site", async () => {
    const res = await app.request("/api/v1/admin/update/check", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        cookie: admin,
        "content-type": "application/json",
      },
      body: "{}",
    })
    expect(res.status).toBe(403)
  })
})
