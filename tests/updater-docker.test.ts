import { spawn } from "node:child_process"
import { createServer, type IncomingMessage, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { networkInterfaces, tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { DockerApi, demuxLines } from "../server/updater/docker-api"
import {
  DockerDriver,
  HEALTH_SCRIPT,
  ownConfig,
} from "../server/updater/docker"
import { Updater, type RunContext } from "../server/updater/run"
import { StateDir } from "../server/updater/state"
import { quiet, release, requestBytes, tar, testKey } from "./updater-helpers"

const key = testKey()
const OLD = `sha256:${"0".repeat(64)}`
const NEW = `sha256:${"1".repeat(64)}`
const DIGEST = `sha256:${"d".repeat(64)}`
const APP_ID = "a".repeat(64)
const SELF_ID = "c".repeat(64)
const REPO = "ghcr.io/example/dues"

type Container = {
  Id: string
  Name: string
  Image: string
  RestartCount: number
  Config: Record<string, unknown> & {
    Image: string
    Cmd?: string[]
    Labels?: Record<string, string>
  }
  HostConfig: Record<string, unknown>
  NetworkSettings: { Networks: Record<string, { Aliases?: string[] }> }
  Mounts?: { Type: string; Destination: string; Name?: string }[]
  State: { Running: boolean; StartedAt: string; ExitCode: number }
  exit?: number
  logs?: string
}
type Image = {
  Id: string
  version: string
  Config: {
    Env: string[]
    Labels: Record<string, string>
    [k: string]: unknown
  }
}

function imageConfig(version: string, node: string) {
  return {
    Env: [
      "PATH=/usr/local/bin:/usr/bin:/bin",
      `NODE_VERSION=${node}`,
      "NODE_ENV=production",
      "DUES_PORT=8790",
      "DUES_DATA_DIR=/data",
    ],
    Cmd: ["node", "server/index.mjs"],
    Entrypoint: ["docker-entrypoint.sh"],
    WorkingDir: "/app",
    User: "node",
    Volumes: { "/data": {} },
    ExposedPorts: { "8790/tcp": {} },
    Labels: { "org.opencontainers.image.version": version },
  }
}

/**
 * Enough of the Docker Engine API, on a unix socket, to run an update
 * against: one Compose project with the app and the updater, images by
 * reference, one-off containers that "run" the CLI, and exec for health.
 */
class FakeDocker {
  calls: string[] = []
  marks: { name: string; content: string; image: string }[] = []
  policies: { id: string; policy: unknown }[] = []
  created: Record<string, unknown>[] = []
  connected: { network: string; body: unknown }[] = []
  cli: { cmd: string[]; image: string; host: Record<string, unknown> }[] = []
  images = new Map<string, Image>()
  refs = new Map<string, string>()
  containers = new Map<string, Container>()
  server: Server
  private seq = 0
  private execs = new Map<string, { container: string; cmd: string[] }>()

  constructor(
    readonly socket: string,
    readonly scenario: {
      pullError?: string
      migrateFails?: boolean
      newUnhealthy?: boolean
      newCrashes?: boolean
      /** Pulls that fail inside the stream before one goes through. */
      flakyPulls?: number
      /** The new version's health answer has no version in it. */
      noVersion?: boolean
      /** The image reference the app was created from. */
      ref?: string
      /** /data lives in an anonymous volume (the image's VOLUME). */
      anonymousData?: boolean
      /** Backups that find the data directory still in use. */
      busy?: number
      restoreFails?: boolean
      /** The app on Docker's default bridge, not a Compose network. */
      defaultBridge?: boolean
      /** The old version's health answer predates the version field. */
      oldNoVersion?: boolean
    } = {}
  ) {
    this.images.set(OLD, {
      Id: OLD,
      version: "1.4.0",
      Config: imageConfig("1.4.0", "24.1.0"),
    })
    const ref = scenario.ref ?? `${REPO}:latest`
    this.refs.set(ref, OLD)
    const image = this.images.get(OLD)!
    this.containers.set(APP_ID, {
      Id: APP_ID,
      Name: "/dues-dues-1",
      Image: OLD,
      RestartCount: 0,
      Config: {
        ...structuredClone(image.Config),
        Image: ref,
        Hostname: APP_ID.slice(0, 12),
        Env: [...image.Config.Env, "DUES_BASE_URL=https://dues.example.com"],
        Labels: {
          ...image.Config.Labels,
          "com.docker.compose.project": "dues",
          "com.docker.compose.service": "dues",
          "com.docker.compose.image": OLD,
        },
      },
      Mounts: [
        scenario.anonymousData
          ? { Type: "volume", Name: "f".repeat(64), Destination: "/data" }
          : { Type: "bind", Destination: "/data" },
        {
          Type: "volume",
          Name: "dues_update-state",
          Destination: "/var/lib/dues-update",
        },
      ],
      HostConfig: {
        Binds: scenario.anonymousData ? [] : ["/srv/dues/data:/data:rw"],
        Mounts: [
          {
            Type: "volume",
            Source: "dues_update-state",
            Target: "/var/lib/dues-update",
            ReadOnly: true,
          },
        ],
        ReadonlyRootfs: true,
        CapDrop: ["ALL"],
        SecurityOpt: ["no-new-privileges:true"],
        Init: true,
        Memory: 805306368,
        NetworkMode: scenario.defaultBridge ? "default" : "dues_default",
        PortBindings: {
          "8790/tcp": [{ HostIp: "127.0.0.1", HostPort: "8790" }],
        },
        RestartPolicy: { Name: "unless-stopped" },
      },
      NetworkSettings: {
        Networks: scenario.defaultBridge
          ? { bridge: { Aliases: null as unknown as string[] } }
          : {
              dues_default: {
                Aliases: ["dues-dues-1", "dues", APP_ID.slice(0, 12)],
              },
              proxy: { Aliases: ["dues"] },
            },
      },
      State: { Running: true, StartedAt: "2026-12-01T00:00:00Z", ExitCode: 0 },
    })
    this.containers.set(SELF_ID, {
      Id: SELF_ID,
      Name: "/dues-updater-1",
      Image: OLD,
      RestartCount: 0,
      Config: {
        ...structuredClone(image.Config),
        Image: `${REPO}:latest`,
        Hostname: SELF_ID.slice(0, 12),
        Cmd: ["node", "server/updater.mjs", "docker"],
        User: "root",
        Labels: {
          ...image.Config.Labels,
          "com.docker.compose.project": "dues",
          "com.docker.compose.service": "updater",
          "com.docker.compose.image": OLD,
        },
      },
      HostConfig: {
        NetworkMode: "none",
        Binds: [
          "/var/run/docker.sock:/var/run/docker.sock:rw",
          "/srv/dues/data:/data:ro",
        ],
        CapDrop: ["ALL"],
        CapAdd: ["DAC_READ_SEARCH"],
        RestartPolicy: { Name: "unless-stopped" },
      },
      NetworkSettings: { Networks: { none: {} } },
      State: { Running: true, StartedAt: "2026-12-01T00:00:00Z", ExitCode: 0 },
    })
    this.server = createServer((req, res) => {
      const parts: Buffer[] = []
      req.on("data", (c: Buffer) => parts.push(c))
      req.on("end", () => {
        const text = Buffer.concat(parts).toString()
        try {
          this.route(req, text ? JSON.parse(text) : undefined, res)
        } catch (error) {
          const status = (error as { status?: number }).status ?? 500
          res.writeHead(status, { "Content-Type": "application/json" })
          res.end(JSON.stringify({ message: (error as Error).message }))
        }
      })
    })
  }

  listen() {
    return new Promise<void>((resolve) =>
      this.server.listen(this.socket, resolve)
    )
  }

  close() {
    return new Promise<void>((resolve) => this.server.close(() => resolve()))
  }

  find(ref: string): Container | undefined {
    const name = ref.replace(/^\//, "")
    for (const c of this.containers.values())
      if (c.Id === ref || c.Id.startsWith(ref) || c.Name === `/${name}`)
        return c
    return undefined
  }

  byName(name: string) {
    return [...this.containers.values()].find((c) => c.Name === `/${name}`)
  }

  private image(ref: string) {
    return this.images.get(this.refs.get(ref) ?? ref)
  }

  private fail(status: number, message: string): never {
    throw Object.assign(new Error(message), { status })
  }

  private json(
    res: import("node:http").ServerResponse,
    value: unknown,
    status = 200
  ) {
    res.writeHead(status, { "Content-Type": "application/json" })
    res.end(value === undefined ? "" : JSON.stringify(value))
  }

  private route(
    req: IncomingMessage,
    body: Record<string, unknown> | undefined,
    res: import("node:http").ServerResponse
  ) {
    const url = new URL(req.url!, "http://docker")
    const q = url.searchParams
    const method = req.method!
    if (url.pathname === "/version")
      return this.json(res, { ApiVersion: "1.45" })
    const m = /^\/v1\.45(\/.*)$/.exec(url.pathname)
    if (!m) this.fail(400, `unversioned ${url.pathname}`)
    const path = decodeURIComponent(m[1])
    this.calls.push(`${method} ${path}`)
    let r: RegExpExecArray | null
    const container = (id: string) =>
      this.find(id) ?? this.fail(404, `No such container: ${id}`)

    if (method === "GET" && path === "/containers/json") {
      const labels: string[] = JSON.parse(q.get("filters")!).label
      return this.json(
        res,
        [...this.containers.values()]
          .filter((c) =>
            labels.every((l) => {
              const [k, v] = l.split("=")
              return v === undefined
                ? k in (c.Config.Labels ?? {})
                : c.Config.Labels?.[k] === v
            })
          )
          .map((c) => ({ Id: c.Id, Names: [c.Name] }))
      )
    }
    if ((r = /^\/containers\/([^/]+)\/json$/.exec(path)) && method === "GET")
      return this.json(res, container(r[1]))
    if (
      (r = /^\/containers\/([^/]+)\/archive$/.exec(path)) &&
      method === "GET"
    ) {
      const c = container(r[1])
      expect(q.get("path")).toBe("/app/package.json")
      res.writeHead(200, { "Content-Type": "application/x-tar" })
      return res.end(
        tar([
          {
            path: "package.json",
            content: JSON.stringify({
              version: this.images.get(c.Image)!.version,
            }),
          },
        ])
      )
    }
    if (method === "POST" && path === "/images/create") {
      expect(q.get("fromImage")).toBe(REPO)
      expect(q.get("tag")).toBe(DIGEST)
      res.writeHead(200, { "Content-Type": "application/json" })
      res.write('{"status":"Pulling from example/dues"}\n')
      if (this.scenario.flakyPulls && this.scenario.flakyPulls-- > 0) {
        res.write('{"error":"received unexpected HTTP status: 502"}\n')
        return res.end()
      }
      if (this.scenario.pullError) {
        res.write(
          JSON.stringify({
            errorDetail: { message: this.scenario.pullError },
            error: this.scenario.pullError,
          }) + "\n"
        )
        return res.end()
      }
      this.images.set(NEW, {
        Id: NEW,
        version: "1.5.0",
        Config: imageConfig("1.5.0", "24.9.0"),
      })
      this.refs.set(`${REPO}@${DIGEST}`, NEW)
      return res.end('{"status":"Downloaded newer image"}')
    }
    if ((r = /^\/images\/(.+)\/json$/.exec(path)) && method === "GET")
      return this.json(res, this.image(r[1]) ?? this.fail(404, "No such image"))
    if ((r = /^\/images\/(.+)\/tag$/.exec(path)) && method === "POST") {
      const image = this.image(r[1]) ?? this.fail(404, "No such image")
      this.refs.set(`${q.get("repo")}:${q.get("tag")}`, image.Id)
      return this.json(res, undefined, 201)
    }
    if (
      (r = /^\/containers\/([^/]+)\/update$/.exec(path)) &&
      method === "POST"
    ) {
      const c = container(r[1])
      c.HostConfig = { ...c.HostConfig, ...(body as object) }
      this.policies.push({ id: c.Id, policy: body!.RestartPolicy })
      return this.json(res, { Warnings: [] })
    }
    if ((r = /^\/containers\/([^/]+)\/stop$/.exec(path)) && method === "POST") {
      const c = container(r[1])
      if (!c.State.Running) return this.json(res, undefined, 304)
      c.State.Running = false
      return this.json(res, undefined, 204)
    }
    if (
      (r = /^\/containers\/([^/]+)\/rename$/.exec(path)) &&
      method === "POST"
    ) {
      const c = container(r[1])
      if (this.byName(q.get("name")!)) this.fail(409, "name in use")
      c.Name = `/${q.get("name")}`
      return this.json(res, undefined, 204)
    }
    if (method === "POST" && path === "/containers/create") {
      const name = q.get("name")!
      if (this.byName(name)) this.fail(409, `Conflict: ${name} is in use`)
      const image =
        this.image(body!.Image as string) ?? this.fail(404, "No such image")
      this.created.push({ name, ...body })
      const id = `${++this.seq}`.padStart(64, "f")
      const endpoints =
        (
          body!.NetworkingConfig as
            | { EndpointsConfig?: Record<string, { Aliases?: string[] }> }
            | undefined
        )?.EndpointsConfig ?? {}
      this.containers.set(id, {
        Id: id,
        Name: `/${name}`,
        Image: image.Id,
        RestartCount: 0,
        Config: {
          ...image.Config,
          ...(body as object),
          Env: [...image.Config.Env, ...((body!.Env as string[]) ?? [])],
          Labels: {
            ...image.Config.Labels,
            ...(body!.Labels as Record<string, string> | undefined),
          },
          Image: body!.Image as string,
        },
        HostConfig: (body!.HostConfig as Record<string, unknown>) ?? {},
        NetworkSettings: { Networks: { ...endpoints } },
        State: { Running: false, StartedAt: "", ExitCode: 0 },
      })
      return this.json(res, { Id: id, Warnings: [] }, 201)
    }
    if (
      (r = /^\/networks\/([^/]+)\/connect$/.exec(path)) &&
      method === "POST"
    ) {
      this.connected.push({ network: r[1], body })
      return this.json(res, undefined, 200)
    }
    if (
      (r = /^\/containers\/([^/]+)\/start$/.exec(path)) &&
      method === "POST"
    ) {
      const c = container(r[1])
      if (c.State.Running) return this.json(res, undefined, 304)
      const image = this.images.get(c.Image)!
      const cmd = c.Config.Cmd ?? []
      if (cmd[0] === "node" && cmd[1] === "-e") {
        // The failed-update marker, written by a one-off of the old image.
        this.marks.push({ name: cmd[3], content: cmd[4], image: c.Image })
        c.exit = 0
        return this.json(res, undefined, 204)
      }
      if (cmd[1] === "server/cli.mjs") {
        // A one-off: it runs to completion at once.
        this.cli.push({ cmd: cmd.slice(2), image: c.Image, host: c.HostConfig })
        const verb = cmd[2]
        if (
          verb === "backup" &&
          this.scenario.busy &&
          this.scenario.busy-- > 0
        ) {
          c.exit = 1
          c.logs =
            "Dues is using this data directory: stop the server and any other dues-cli command, then try again\n"
        } else if (verb === "backup") {
          c.exit = 0
          c.logs = `/data/backups/${cmd[cmd.indexOf("--name") + 1]}\n`
        } else if (verb === "migrate" && this.scenario.migrateFails) {
          c.exit = 1
          c.logs = "Ledger ws-1 did not migrate: no such column\n"
        } else if (verb === "restore" && this.scenario.restoreFails) {
          c.exit = 1
          c.logs = "Restore refused: the backup is damaged\n"
        } else if (verb === "restore") {
          c.exit = 0
          c.logs = "/data/update/replaced-20261218T000000Z\n"
        } else c.exit = 0
        return this.json(res, undefined, 204)
      }
      c.State = {
        Running: !(this.scenario.newCrashes && image.Id === NEW),
        StartedAt: new Date().toISOString(),
        ExitCode: this.scenario.newCrashes && image.Id === NEW ? 1 : 0,
      }
      return this.json(res, undefined, 204)
    }
    if ((r = /^\/containers\/([^/]+)\/wait$/.exec(path)) && method === "POST")
      return this.json(res, { StatusCode: container(r[1]).exit ?? 0 })
    if ((r = /^\/containers\/([^/]+)\/logs$/.exec(path)) && method === "GET") {
      const c = container(r[1])
      const data = Buffer.from(c.logs ?? "")
      const head = Buffer.alloc(8)
      head[0] = c.exit ? 2 : 1
      head.writeUInt32BE(data.length, 4)
      res.writeHead(200, {
        "Content-Type": "application/vnd.docker.multiplexed-stream",
      })
      return res.end(Buffer.concat([head, data]))
    }
    if ((r = /^\/containers\/([^/]+)$/.exec(path)) && method === "DELETE") {
      const c = container(r[1])
      if (c.State.Running && q.get("force") !== "true")
        this.fail(409, "running")
      this.containers.delete(c.Id)
      return this.json(res, undefined, 204)
    }
    if ((r = /^\/containers\/([^/]+)\/exec$/.exec(path)) && method === "POST") {
      const c = container(r[1])
      if (!c.State.Running) this.fail(409, "container is not running")
      const id = `exec${++this.seq}`
      this.execs.set(id, { container: c.Id, cmd: body!.Cmd as string[] })
      return this.json(res, { Id: id }, 201)
    }
    if (/^\/exec\/[^/]+\/start$/.test(path) && method === "POST")
      return this.json(res, undefined, 200)
    if ((r = /^\/exec\/([^/]+)\/json$/.exec(path)) && method === "GET") {
      const exec = this.execs.get(r[1])!
      expect(exec.cmd.slice(0, 3)).toEqual(["node", "-e", HEALTH_SCRIPT])
      const c = container(exec.container)
      const image = this.images.get(c.Image)!
      const unhealthy = this.scenario.newUnhealthy && image.Id === NEW
      const reported =
        (this.scenario.noVersion && image.Id === NEW) ||
        (this.scenario.oldNoVersion && image.Id === OLD)
          ? undefined
          : image.version
      const loose = exec.cmd[4] === "loose"
      const code = unhealthy
        ? 1
        : reported === exec.cmd[3] || (loose && reported === undefined)
          ? 0
          : 3
      return this.json(res, { Running: false, ExitCode: code })
    }
    this.fail(404, `fake has no ${method} ${path}`)
  }
}

describe("the health script run inside the container", () => {
  const run = (env: Record<string, string>, args: string[], cwd: string) =>
    new Promise<number>((resolve) => {
      const child = spawn(process.execPath, ["-e", HEALTH_SCRIPT, ...args], {
        env: { ...process.env, ...env },
        cwd,
        stdio: "ignore",
      })
      child.on("exit", (code) => resolve(code ?? 1))
    })

  it("asks for the version over loopback, and the build id elsewhere", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dues-health-"))
    mkdirSync(join(dir, "web"))
    writeFileSync(join(dir, "web", "build.json"), '{"build":"b-1.5.0"}')
    const seen: string[] = []
    const server = createServer((req, res) => {
      seen.push(`${req.headers.host} ${req.url}`)
      res.setHeader("content-type", "application/json")
      res.end(
        req.url === "/api/build"
          ? '{"build":"b-1.5.0"}'
          : '{"ok":true,"version":"1.5.0"}'
      )
    })
    const other = createServer((req, res) => {
      res.setHeader("content-type", "application/json")
      // Not loopback: the server would not show its version here.
      res.end(req.url === "/api/build" ? '{"build":"b-1.5.0"}' : '{"ok":true}')
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const port = String((server.address() as AddressInfo).port)
    try {
      for (const host of ["", "0.0.0.0", "127.0.0.1", "[127.0.0.1]"])
        expect(
          await run({ DUES_HOST: host, DUES_PORT: port }, ["1.5.0"], dir)
        ).toBe(0)
      expect(
        await run({ DUES_HOST: "", DUES_PORT: port }, ["1.6.0"], dir)
      ).toBe(3)
      expect(seen.every((s) => s.startsWith("127.0.0.1:"))).toBe(true)
      expect(await run({ DUES_HOST: "", DUES_PORT: "1" }, ["1.5.0"], dir)).toBe(
        1
      )
      // A server bound to one other address: its build id against ours.
      const lan = Object.values(networkInterfaces())
        .flat()
        .find((i) => i && i.family === "IPv4" && !i.internal)?.address
      if (lan) {
        await new Promise<void>((resolve) => other.listen(0, lan, resolve))
        const at = String((other.address() as AddressInfo).port)
        const env = { DUES_HOST: lan, DUES_PORT: at }
        expect(await run(env, ["1.5.0"], dir)).toBe(0)
        writeFileSync(join(dir, "web", "build.json"), '{"build":"b-1.4.0"}')
        expect(await run(env, ["1.5.0"], dir)).toBe(3)
        expect(await run(env, ["1.5.0", "loose"], dir)).toBe(0)
      }
    } finally {
      server.close()
      other.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("reading a data container's output as it comes", () => {
  it("splits Docker's frames into lines, across chunks", async () => {
    const frame = (stream: number, text: string) => {
      const data = Buffer.from(text)
      const head = Buffer.alloc(8)
      head[0] = stream
      head.writeUInt32BE(data.length, 4)
      return Buffer.concat([head, data])
    }
    const all = Buffer.concat([
      frame(2, "ledger 1/2 migr"),
      frame(2, "ated\nledger 2/2 migrated\n"),
      frame(1, "/data/backups/x"),
    ])
    const chunks = Array.from({ length: Math.ceil(all.length / 5) }, (_, i) =>
      all.subarray(i * 5, i * 5 + 5)
    )
    const lines: string[] = []
    const out = await demuxLines(
      (async function* () {
        yield* chunks
      })(),
      (line, stream) => lines.push(`${stream}: ${line}`)
    )
    expect(lines).toEqual([
      "stderr: ledger 1/2 migrated",
      "stderr: ledger 2/2 migrated",
      "stdout: /data/backups/x",
    ])
    expect(out.stdout).toBe("/data/backups/x")
  })
})

describe("the Docker driver", () => {
  let dir: string
  let docker: FakeDocker
  let state: StateDir

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dd-"))
    state = new StateDir(join(dir, "state"))
    state.ensure()
  })
  afterEach(async () => {
    await docker?.close()
    rmSync(dir, { recursive: true, force: true })
  })

  async function setup(
    scenario: ConstructorParameters<typeof FakeDocker>[1] = {}
  ) {
    docker = new FakeDocker(join(dir, "d.sock"), scenario)
    await docker.listen()
    const driver = driverFor(SELF_ID.slice(0, 12))
    const updater = new Updater(state, driver, { log: quiet, keys: key.keys })
    return { driver, updater }
  }

  function driverFor(self: string) {
    return new DockerDriver(new DockerApi(docker.socket), {
      self,
      service: "dues",
      log: quiet,
      timings: {
        healthTimeoutMs: 30,
        handoverMs: 50,
        settleMs: 0,
        settlePollMs: 1,
        pollMs: 1,
        sleep: async () => {},
      },
    })
  }

  const request = () =>
    requestBytes(key, release({ image: { name: REPO, digest: DIGEST } }), {
      id: "a1b2c3d4-0000-4000-8000-000000000000",
    })

  it("reads the running version out of the app container", async () => {
    const { driver } = await setup()
    expect(await driver.runningVersion()).toBe("1.4.0")
  })

  it("updates: pull, stop, backup with the old image, migrate with the new, recreate", async () => {
    const { updater } = await setup()
    expect(await updater.handle(request())).toBe("done")
    expect(state.readStatus()).toMatchObject({
      state: "done",
      from: "1.4.0",
      to: "1.5.0",
      backup: "/data/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4",
    })
    // Data steps ran in throwaway containers of the right image, offline,
    // with the app's mounts and no ports.
    expect(docker.cli.map((c) => [c.cmd.join(" "), c.image])).toEqual([
      ["backup --offline --name pre-update-1.4.0-to-1.5.0-a1b2c3d4", OLD],
      ["migrate", NEW],
    ])
    for (const { host } of docker.cli) {
      expect(host.NetworkMode).toBe("none")
      expect(host.PortBindings).toBeUndefined()
      expect(host.RestartPolicy).toBeUndefined()
      expect(host.Binds).toEqual(["/srv/dues/data:/data:rw"])
      expect(host.ReadonlyRootfs).toBe(true)
      expect(host.CapDrop).toEqual(["ALL"])
    }
    // The app container was recreated from its own configuration.
    const app = docker.byName("dues-dues-1")!
    expect(app.Image).toBe(NEW)
    expect(app.State.Running).toBe(true)
    expect(docker.refs.get(`${REPO}:latest`)).toBe(NEW)
    const create = docker.created.find((c) => c.name === "dues-dues-1")!
    expect(create.Image).toBe(`${REPO}:latest`)
    expect(create.Env).toEqual(["DUES_BASE_URL=https://dues.example.com"])
    expect(create.Labels).toEqual({
      "com.docker.compose.project": "dues",
      "com.docker.compose.service": "dues",
      "com.docker.compose.image": NEW,
    })
    expect(create).not.toHaveProperty("Hostname")
    expect(create).not.toHaveProperty("Cmd")
    expect(create).not.toHaveProperty("User")
    expect((create.HostConfig as Record<string, unknown>).PortBindings).toEqual(
      {
        "8790/tcp": [{ HostIp: "127.0.0.1", HostPort: "8790" }],
      }
    )
    expect(create.NetworkingConfig).toEqual({
      EndpointsConfig: { dues_default: { Aliases: ["dues-dues-1", "dues"] } },
    })
    expect(docker.connected).toEqual([
      {
        network: "proxy",
        body: { Container: app.Id, EndpointConfig: { Aliases: ["dues"] } },
      },
    ])
    // The previous container is gone once the new one passed.
    expect(docker.find(APP_ID)).toBeUndefined()
    expect(docker.byName("dues-dues-1-previous")).toBeUndefined()
    expect([...docker.containers.values()].map((c) => c.Name).sort()).toEqual([
      "/dues-dues-1",
      "/dues-updater-1",
    ])
  })

  it("stops nothing when the pull fails inside its progress stream", async () => {
    const { updater } = await setup({ pullError: "manifest unknown" })
    expect(await updater.handle(request())).toBe("rolled_back")
    expect(state.readStatus()?.error).toBe("Download failed: manifest unknown")
    expect(docker.calls.some((c) => c.endsWith("/stop"))).toBe(false)
    expect(docker.find(APP_ID)!.State.Running).toBe(true)
  })

  it("restores the backup with the old image when the migration fails", async () => {
    const { updater } = await setup({ migrateFails: true })
    expect(await updater.handle(request())).toBe("rolled_back")
    expect(state.readStatus()).toMatchObject({
      state: "rolled_back",
      error: "Migration failed: Ledger ws-1 did not migrate: no such column",
    })
    expect(docker.cli.map((c) => [c.cmd.join(" "), c.image])).toEqual([
      ["backup --offline --name pre-update-1.4.0-to-1.5.0-a1b2c3d4", OLD],
      ["migrate", NEW],
      ["restore /data/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4 --yes", OLD],
    ])
    const app = docker.find(APP_ID)!
    expect(app.Name).toBe("/dues-dues-1")
    expect(app.State.Running).toBe(true)
    expect(docker.refs.get(`${REPO}:latest`)).toBe(OLD)
  })

  it.each([
    ["does not answer", { newUnhealthy: true }, /did not answer in time/],
    [
      "exits at once",
      { newCrashes: true },
      /the server stopped \(exit code 1\)/,
    ],
  ])(
    "puts the old container and data back when the new one %s",
    async (_, scenario, message) => {
      const { updater } = await setup(scenario)
      expect(await updater.handle(request())).toBe("rolled_back")
      expect(state.readStatus()?.error).toMatch(message)
      expect(docker.cli.at(-1)!.cmd[0]).toBe("restore")
      expect(docker.cli.at(-1)!.image).toBe(OLD)
      const app = docker.byName("dues-dues-1")!
      expect(app.Id).toBe(APP_ID)
      expect(app.State.Running).toBe(true)
      expect(docker.refs.get(`${REPO}:latest`)).toBe(OLD)
      expect([...docker.containers.values()].map((c) => c.Name).sort()).toEqual(
        ["/dues-dues-1", "/dues-updater-1"]
      )
    }
  )

  /** An updater that got as far as starting the new version, then died. */
  async function diedAfterStart(driver: DockerDriver) {
    const journal = {
      id: "a1b2c3d4-crashed",
      from: "1.4.0",
      to: "1.5.0",
      release: release({ image: { name: REPO, digest: DIGEST } }),
      startedAt: new Date().toISOString(),
      reached: [] as never[],
      backup: null as string | null,
      healthy: false,
      rollingBack: false,
      error: null,
      driver: {},
    }
    const run: RunContext = {
      journal,
      save: () => state.writeJournal(journal),
      log: quiet,
    }
    await driver.download(run)
    await driver.stop(run)
    journal.backup = await driver.backup(run)
    await driver.migrate(run)
    await driver.start(run)
    run.save()
  }

  it("rolls back onto a container someone made by hand meanwhile", async () => {
    const { driver } = await setup()
    await diedAfterStart(driver)
    // `docker compose up -d` by hand: both of ours gone, a fresh container
    // of the (re-tagged) old image in their place, already running.
    const created = docker.byName("dues-dues-1")!.Id
    docker.containers.delete(APP_ID)
    docker.containers.delete(created)
    const hand = "8".repeat(64)
    docker.containers.set(hand, {
      Id: hand,
      Name: "/dues-dues-1",
      Image: OLD,
      RestartCount: 0,
      Config: {
        Image: `${REPO}:latest`,
        Labels: {
          "com.docker.compose.project": "dues",
          "com.docker.compose.service": "dues",
        },
      },
      HostConfig: { RestartPolicy: { Name: "unless-stopped" } },
      NetworkSettings: { Networks: {} },
      State: { Running: true, StartedAt: "x", ExitCode: 0 },
    })
    const updater = new Updater(state, driver, { log: quiet, keys: key.keys })
    expect(await updater.recover()).toBe("rolled_back")
    expect(state.readStatus()?.error).toMatch(
      /replaced outside the updater; the server runs again in the one that replaced it$/
    )
    // It was stopped for the restore, then started again.
    expect(docker.cli.at(-1)!.cmd[0]).toBe("restore")
    expect(docker.find(hand)!.State.Running).toBe(true)
    expect(docker.policies.at(-1)).toEqual({
      id: hand,
      policy: { Name: "unless-stopped" },
    })
  })

  it("does not start a container of another image that took the app's name", async () => {
    const { driver } = await setup()
    await diedAfterStart(driver)
    const created = docker.byName("dues-dues-1")!.Id
    docker.containers.delete(APP_ID)
    docker.containers.delete(created)
    const stranger = "7".repeat(64)
    docker.images.set("sha256:" + "7".repeat(64), {
      Id: "sha256:" + "7".repeat(64),
      version: "9.9.9",
      Config: imageConfig("9.9.9", "24.1.0"),
    })
    docker.containers.set(stranger, {
      Id: stranger,
      Name: "/dues-dues-1",
      Image: "sha256:" + "7".repeat(64),
      RestartCount: 0,
      Config: { Image: "someone/else" },
      HostConfig: { RestartPolicy: { Name: "always" } },
      NetworkSettings: { Networks: {} },
      State: { Running: true, StartedAt: "x", ExitCode: 0 },
    })
    const updater = new Updater(state, driver, { log: quiet, keys: key.keys })
    expect(await updater.recover()).toBe("failed")
    expect(state.readStatus()?.error).toMatch(
      /a container of another image took the app's name \(dues-dues-1\) during the rollback/
    )
    // Stopped, and not to come back on its own over half-migrated data.
    expect(docker.find(stranger)!.State.Running).toBe(false)
    expect(docker.find(stranger)!.HostConfig.RestartPolicy).toEqual({
      Name: "no",
    })
    expect(docker.cli.some((c) => c.cmd[0] === "restore")).toBe(false)
  })

  it("makes the old container again from its saved configuration when it is gone", async () => {
    const { driver } = await setup()
    await diedAfterStart(driver)
    const created = docker.byName("dues-dues-1")!.Id
    docker.containers.delete(APP_ID)
    docker.containers.delete(created)
    const updater = new Updater(state, driver, { log: quiet, keys: key.keys })
    expect(await updater.recover()).toBe("rolled_back")
    expect(state.readStatus()?.error).toMatch(
      /made it again from its configuration$/
    )
    const app = docker.byName("dues-dues-1")!
    expect(app.Image).toBe(OLD)
    expect(app.State.Running).toBe(true)
    expect(app.HostConfig.RestartPolicy).toEqual({ Name: "unless-stopped" })
    expect(app.HostConfig.PortBindings).toEqual({
      "8790/tcp": [{ HostIp: "127.0.0.1", HostPort: "8790" }],
    })
  })

  it("finishes a rollback after the updater died with the new container up", async () => {
    const { driver } = await setup()
    // Steps taken by an updater that then died: the journal survived.
    const journal = {
      id: "a1b2c3d4-crashed",
      from: "1.4.0",
      to: "1.5.0",
      release: release({ image: { name: REPO, digest: DIGEST } }),
      startedAt: new Date().toISOString(),
      reached: [] as never[],
      backup: null as string | null,
      healthy: false,
      rollingBack: false,
      error: null,
      driver: {},
    }
    const run: RunContext = {
      journal,
      save: () => state.writeJournal(journal),
      log: quiet,
    }
    await driver.download(run)
    await driver.stop(run)
    journal.backup = await driver.backup(run)
    await driver.migrate(run)
    await driver.start(run)
    run.save()
    expect(docker.byName("dues-dues-1-previous")?.Id).toBe(APP_ID)

    // A fresh updater on the same state and the same Docker.
    const updater = new Updater(state, driver, { log: quiet, keys: key.keys })
    expect(await updater.recover()).toBe("rolled_back")
    expect(state.readStatus()).toMatchObject({
      id: "a1b2c3d4-crashed",
      state: "rolled_back",
      error: "The updater stopped in the middle of the update",
    })
    expect(docker.cli.at(-1)!.cmd).toEqual([
      "restore",
      "/data/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4",
      "--yes",
    ])
    const app = docker.byName("dues-dues-1")!
    expect(app.Id).toBe(APP_ID)
    expect(app.State.Running).toBe(true)
    expect(docker.refs.get(`${REPO}:latest`)).toBe(OLD)
    expect(docker.containers.size).toBe(2)
  })

  it.each([
    [
      "an exact version",
      { ref: `${REPO}:1.4.0` },
      /runs ghcr.io\/example\/dues:1.4.0, which the updater does not move; to update, change its image to ghcr.io\/example\/dues:latest \(or :1.5\)/,
    ],
    [
      "a digest",
      { ref: `${REPO}@${DIGEST}` },
      /which the updater does not move/,
    ],
    [
      "a minor line the release leaves",
      { ref: `${REPO}:1.4` },
      /which the updater does not move/,
    ],
    [
      "a major tag releases do not publish",
      { ref: `${REPO}:1` },
      /which the updater does not move/,
    ],
    [
      "an anonymous data volume",
      { anonymousData: true },
      /keeps \/data in an anonymous volume/,
    ],
  ])(
    "refuses an app pinned to %s before anything stops",
    async (_, scenario, message) => {
      const { updater } = await setup(scenario)
      expect(await updater.handle(request())).toBe("refused")
      expect(state.readStatus()).toMatchObject({
        state: "refused",
        step: "download",
      })
      expect(state.readStatus()?.error).toMatch(message)
      expect(
        docker.calls.some((c) => c.startsWith("POST /images/create"))
      ).toBe(false)
      expect(docker.find(APP_ID)!.State.Running).toBe(true)
    }
  )

  it("moves a minor line that the release stays on", async () => {
    const { updater } = await setup({ ref: `${REPO}:1.5` })
    expect(await updater.handle(request())).toBe("done")
    expect(docker.refs.get(`${REPO}:1.5`)).toBe(NEW)
  })

  it("tries a pull again when the registry fails mid-stream", async () => {
    const { updater } = await setup({ flakyPulls: 2 })
    expect(await updater.handle(request())).toBe("done")
    expect(
      docker.calls.filter((c) => c === "POST /images/create")
    ).toHaveLength(3)
  })

  it("rolls back a new version that does not say which version it is", async () => {
    const { updater } = await setup({ noVersion: true })
    expect(await updater.handle(request())).toBe("rolled_back")
    expect(state.readStatus()?.error).toBe(
      "Health check failed: the server does not report version 1.5.0"
    )
    expect(docker.byName("dues-dues-1")!.Id).toBe(APP_ID)
  })

  it("stops a data container the dead updater left running before restoring", async () => {
    const { driver } = await setup({ migrateFails: true })
    const journal = {
      id: "a1b2c3d4-leftover",
      from: "1.4.0",
      to: "1.5.0",
      release: release({ image: { name: REPO, digest: DIGEST } }),
      startedAt: new Date().toISOString(),
      reached: [] as never[],
      backup: null as string | null,
      healthy: false,
      rollingBack: false,
      error: null,
      driver: {},
    }
    const run: RunContext = {
      journal,
      save: () => state.writeJournal(journal),
      log: quiet,
    }
    await driver.download(run)
    await driver.stop(run)
    journal.backup = await driver.backup(run)
    journal.driver = { ...journal.driver, dataTouched: true }
    run.save()
    // The migration container the updater started before it died.
    docker.containers.set("e".repeat(64), {
      Id: "e".repeat(64),
      Name: "/dues-dues-1-update-migrate",
      Image: NEW,
      RestartCount: 0,
      Config: {
        Image: NEW,
        Cmd: ["node", "server/cli.mjs", "migrate"],
        Labels: { "dev.dues.updater.run": journal.id },
      },
      HostConfig: {},
      NetworkSettings: { Networks: {} },
      State: { Running: true, StartedAt: "", ExitCode: 0 },
    })
    const updater = new Updater(state, driver, { log: quiet, keys: key.keys })
    expect(await updater.recover()).toBe("rolled_back")
    const removal = docker.calls.indexOf(`DELETE /containers/${"e".repeat(64)}`)
    const restore = docker.calls.findIndex(
      (c, i) => i > removal && c === "POST /containers/create"
    )
    expect(removal).toBeGreaterThan(-1)
    expect(restore).toBeGreaterThan(removal)
    expect(docker.cli.at(-1)!.cmd[0]).toBe("restore")
    expect(docker.find("e".repeat(64))).toBeUndefined()
  })

  it("hands over to an updater of the new image, which removes the old one", async () => {
    const { driver, updater } = await setup()
    expect(await updater.handle(request())).toBe("done")
    expect(driver.updatedImage).toBe(NEW)
    const events: string[] = []
    const tookOver = await driver.handOver({
      newImage: NEW,
      unlock: () => events.push("unlock"),
      tryLock: () => {
        events.push("tryLock")
        return true
      },
      ready: () => true,
    })
    expect(tookOver).toBe(true)
    expect(events).toEqual(["unlock"])
    const old = docker.find(SELF_ID)!
    expect(old.Name).toBe("/dues-updater-1-previous")
    const successor = docker.byName("dues-updater-1")!
    expect(successor.Image).toBe(NEW)
    expect(successor.State.Running).toBe(true)
    const create = docker.created.find((c) => c.name === "dues-updater-1")!
    expect(create).toMatchObject({
      Image: `${REPO}:latest`,
      Cmd: ["node", "server/updater.mjs", "docker"],
      User: "root",
      HostConfig: { NetworkMode: "none", CapAdd: ["DAC_READ_SEARCH"] },
    })
    expect(
      (create.Labels as Record<string, string>)["com.docker.compose.image"]
    ).toBe(NEW)
    // The new updater, once it holds the lock, removes the one it replaced.
    await driverFor(successor.Id).removePredecessor()
    expect(docker.find(SELF_ID)).toBeUndefined()
  })

  it("keeps the old updater when the new one does not come up", async () => {
    const { driver, updater } = await setup()
    expect(await updater.handle(request())).toBe("done")
    const events: string[] = []
    const tookOver = await driver.handOver({
      newImage: NEW,
      unlock: () => events.push("unlock"),
      tryLock: () => {
        events.push("tryLock")
        return true
      },
      ready: () => false,
    })
    expect(tookOver).toBe(false)
    expect(events).toEqual(["unlock", "tryLock"])
    expect(docker.find(SELF_ID)!.Name).toBe("/dues-updater-1")
    expect(
      [...docker.containers.values()].filter((c) => c.Name.includes("updater"))
    ).toHaveLength(1)
  })

  it("lets an updater left as -previous wait for its successor or take its name back", async () => {
    const { driver } = await setup()
    docker.find(SELF_ID)!.Name = "/dues-updater-1-previous"
    // No successor: it takes its name back and carries on.
    expect(await driver.settleHandover()).toBe(true)
    expect(docker.find(SELF_ID)!.Name).toBe("/dues-updater-1")
  })

  it("waits for the data directory to be let go before backing up", async () => {
    const { updater } = await setup({ busy: 2 })
    expect(await updater.handle(request())).toBe("done")
    expect(docker.cli.filter((c) => c.cmd[0] === "backup")).toHaveLength(3)
  })

  it("rolls back to a previous version whose health answer has no version", async () => {
    const { updater } = await setup({ migrateFails: true, oldNoVersion: true })
    expect(await updater.handle(request())).toBe("rolled_back")
    expect(docker.byName("dues-dues-1")!.State.Running).toBe(true)
  })

  it("clears a -previous an earlier update could not remove", async () => {
    const { updater } = await setup()
    const leftover = "6".repeat(64)
    docker.containers.set(leftover, {
      Id: leftover,
      Name: "/dues-dues-1-previous",
      Image: OLD,
      RestartCount: 0,
      Config: {
        Image: `${REPO}:latest`,
        Labels: {
          "com.docker.compose.project": "dues",
          "com.docker.compose.service": "dues",
        },
      },
      HostConfig: { RestartPolicy: { Name: "no" } },
      NetworkSettings: { Networks: {} },
      State: { Running: false, StartedAt: "", ExitCode: 0 },
    })
    expect(await updater.handle(request())).toBe("done")
    expect(docker.find(leftover)).toBeUndefined()
    expect(docker.byName("dues-dues-1")!.Image).toBe(NEW)
  })

  it("turns the restart policy off while it works and back on the container that runs", async () => {
    const { updater } = await setup()
    expect(await updater.handle(request())).toBe("done")
    const app = docker.byName("dues-dues-1")!
    expect(docker.policies).toEqual([
      { id: APP_ID, policy: { Name: "no" } },
      { id: app.Id, policy: { Name: "unless-stopped" } },
    ])
    expect(app.HostConfig.RestartPolicy).toEqual({ Name: "unless-stopped" })
  })

  it("puts the restart policy back on the old container after a rollback, and says where the replaced data went", async () => {
    const { updater } = await setup({ migrateFails: true })
    expect(await updater.handle(request())).toBe("rolled_back")
    expect(docker.policies.at(-1)).toEqual({
      id: APP_ID,
      policy: { Name: "unless-stopped" },
    })
    expect(state.readStatus()?.replaced).toBe(
      "/data/update/replaced-20261218T000000Z"
    )
  })

  it("ends failed, leaves .update-failed and keeps the app down when the restore refuses", async () => {
    const { updater } = await setup({ migrateFails: true, restoreFails: true })
    expect(await updater.handle(request())).toBe("failed")
    expect(state.readStatus()?.error).toMatch(
      /Rolling back also failed: Restore refused: the backup is damaged/
    )
    expect(docker.marks).toHaveLength(1)
    expect(docker.marks[0]).toMatchObject({
      name: ".update-failed",
      image: OLD,
    })
    expect(JSON.parse(docker.marks[0].content)).toMatchObject({
      from: "1.4.0",
      to: "1.5.0",
      backup: "/data/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4",
    })
    const app = docker.find(APP_ID)!
    expect(app.State.Running).toBe(false)
    expect(app.HostConfig.RestartPolicy).toEqual({ Name: "no" })
    // Under its own name: `docker compose up` (and the next update) find it.
    expect(app.Name).toBe("/dues-dues-1")
    expect(docker.byName("dues-dues-1-previous")).toBeUndefined()
    expect(state.readJournal()).toBeNull()
  })

  it("gives data containers no entrypoint override and labels them with the run", async () => {
    const { updater } = await setup()
    expect(await updater.handle(request())).toBe("done")
    const oneOff = docker.created.find(
      (c) => c.name === "dues-dues-1-update-backup"
    )!
    expect(oneOff).not.toHaveProperty("Entrypoint")
    // Logs it can read back whatever the daemon's default driver.
    expect((oneOff.HostConfig as Record<string, unknown>).LogConfig).toEqual({
      Type: "json-file",
      Config: {},
    })
    expect(oneOff.Labels).toEqual({
      "dev.dues.updater.run": "a1b2c3d4-0000-4000-8000-000000000000",
      "dev.dues.updater.project": "dues",
    })
  })

  it("recreates a container on Docker's default bridge without joining it twice", async () => {
    const { updater } = await setup({ defaultBridge: true })
    expect(await updater.handle(request())).toBe("done")
    expect(docker.connected).toEqual([])
    const create = docker.created.find((c) => c.name === "dues-dues-1")!
    expect(create.NetworkingConfig).toBeUndefined()
  })

  it("leaves another run's or another install's containers alone", async () => {
    const { updater } = await setup({ migrateFails: true })
    const foreign = "9".repeat(64)
    docker.containers.set(foreign, {
      Id: foreign,
      Name: "/other-dues-1-update-migrate",
      Image: OLD,
      RestartCount: 0,
      Config: {
        Image: OLD,
        Labels: { "dev.dues.updater.run": "someone-else" },
      },
      HostConfig: {},
      NetworkSettings: { Networks: {} },
      State: { Running: true, StartedAt: "", ExitCode: 0 },
    })
    expect(await updater.handle(request())).toBe("rolled_back")
    expect(docker.find(foreign)).toBeDefined()
  })

  it("lets a new updater that took the lock keep it at the deadline", async () => {
    const { driver, updater } = await setup()
    expect(await updater.handle(request())).toBe("done")
    const tookOver = await driver.handOver({
      newImage: NEW,
      unlock: () => {},
      // The new one holds it: this one cannot take it back.
      tryLock: () => false,
      ready: () => false,
    })
    expect(tookOver).toBe(true)
    expect(docker.byName("dues-updater-1")!.Image).toBe(NEW)
    expect(docker.find(SELF_ID)!.Name).toBe("/dues-updater-1-previous")
  })

  it.each([
    ['{"Name":""}', false],
    ['{"Name":"no"}', false],
    ['{"Name":"always"}', true],
  ])(
    "suggests a restart policy only when there was one: %s",
    async (policy, hint) => {
      const { driver } = await setup()
      const help = driver.tidyHelp({
        journal: {
          driver: { name: "dues-dues-1", restartPolicy: policy },
        } as never,
        save: () => {},
        log: quiet,
      })
      expect(help).toMatch(/docker rm dues-dues-1-previous/)
      expect(help.includes("docker update --restart")).toBe(hint)
      expect(help).not.toMatch(/--restart {2}/)
    }
  )

  it("keeps only the container's own settings, not its image's", () => {
    const image = { Id: OLD, Config: imageConfig("1.4.0", "24.1.0") }
    const own = ownConfig(
      {
        Id: APP_ID,
        Name: "/x",
        Image: OLD,
        Config: {
          ...imageConfig("1.4.0", "24.1.0"),
          Image: "x",
          User: "1000:1000",
          Env: [...image.Config.Env, "A=1"],
          Hostname: "dues-host",
        },
        HostConfig: {},
        State: { Running: true },
      },
      image
    )
    expect(own).toEqual({
      User: "1000:1000",
      Hostname: "dues-host",
      Env: ["A=1"],
      Labels: {},
    })
  })
})
