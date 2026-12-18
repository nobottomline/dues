import { createHash } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { Readable } from "node:stream"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Updater } from "../server/updater/run"
import { StateDir } from "../server/updater/state"
import {
  parseEnvFile,
  SystemdDriver,
  type Exec,
} from "../server/updater/systemd"
import { extractTar, readTarFile, TarError } from "../server/updater/tar"
import type { Release } from "../shared/update"
import {
  quiet,
  release,
  releaseFiles,
  requestBytes,
  tar,
  tarGz,
  testKey,
  type TarInput,
} from "./updater-helpers"

const key = testKey()
const RUN_ID = "a1b2c3d4-0000-4000-8000-000000000000"

describe("tar reading", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dues-updater-tar-"))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const extract = (entries: TarInput[]) =>
    extractTar(Readable.from([tar(entries)]), join(dir, "out"))

  it("unpacks files and directories with fixed modes, long names included", async () => {
    mkdirSync(join(dir, "out"))
    const long = `web/assets/${"a".repeat(120)}.js`
    await extract([
      { path: "./package.json", content: '{"version":"1.5.0"}', mode: 0o600 },
      { path: "server/", type: "dir", mode: 0o700 },
      { path: "server/cli.mjs", content: "x", mode: 0o700 },
      { path: long, content: "y" },
    ])
    const out = join(dir, "out")
    expect(readFileSync(join(out, "package.json"), "utf8")).toContain("1.5.0")
    expect(statSync(join(out, "package.json")).mode & 0o777).toBe(0o644)
    expect(statSync(join(out, "server")).mode & 0o777).toBe(0o755)
    expect(statSync(join(out, "server/cli.mjs")).mode & 0o777).toBe(0o755)
    expect(readFileSync(join(out, long), "utf8")).toBe("y")
  })

  it.each<[string, TarInput, RegExp]>([
    [
      "a symbolic link",
      { path: "x", type: "symlink", link: "/etc/passwd" },
      /symbolic link/,
    ],
    [
      "a hard link",
      { path: "x", type: "hardlink", link: "package.json" },
      /hard link/,
    ],
    ["a device", { path: "x", type: "char" }, /device/],
    ["a FIFO", { path: "x", type: "fifo" }, /FIFO/],
    [
      "an absolute path",
      { path: "/etc/cron.d/x", content: "x" },
      /Unsafe path/,
    ],
    ["a parent path", { path: "server/../../x", content: "x" }, /Unsafe path/],
    [
      "a long parent path",
      { path: `${"../".repeat(40)}etc/x`, content: "x" },
      /Unsafe path/,
    ],
  ])("refuses %s", async (_, entry, message) => {
    mkdirSync(join(dir, "out"))
    await expect(
      extract([{ path: "package.json", content: "{}" }, entry])
    ).rejects.toThrow(message)
    expect(existsSync(join(dir, "x"))).toBe(false)
    expect(existsSync(join(dir, "etc"))).toBe(false)
  })

  it("refuses a file that appears twice", async () => {
    mkdirSync(join(dir, "out"))
    await expect(
      extract([
        { path: "a", content: "1" },
        { path: "a", content: "2" },
      ])
    ).rejects.toThrow(/EEXIST/)
  })

  it("refuses a truncated archive and a broken header", async () => {
    mkdirSync(join(dir, "out"))
    const whole = tar([{ path: "a", content: "x".repeat(2000) }])
    await expect(
      extractTar(Readable.from([whole.subarray(0, 1024)]), join(dir, "out"))
    ).rejects.toThrow(/truncated/)
    const broken = Buffer.from(whole)
    broken[0] ^= 1
    await expect(readTarFile(Readable.from([broken]))).rejects.toBeInstanceOf(
      TarError
    )
  })

  it("reads one file out of an archive, whatever the chunking", async () => {
    const archive = tar([
      { path: "package.json", content: '{"version":"1.4.0"}' },
    ])
    const chunks = Array.from(
      { length: Math.ceil(archive.length / 7) },
      (_, i) => archive.subarray(i * 7, i * 7 + 7)
    )
    expect((await readTarFile(Readable.from(chunks))).toString()).toBe(
      '{"version":"1.4.0"}'
    )
  })
})

describe("systemd environment file", () => {
  it("reads systemd's plain KEY=value lines", () => {
    expect(
      parseEnvFile(
        '# comment\nDUES_PORT=8790\nDUES_BASE_URL="https://dues.example.com"\n\nbad line\n'
      )
    ).toEqual({ DUES_PORT: "8790", DUES_BASE_URL: "https://dues.example.com" })
  })
})

/**
 * A host for the systemd driver: /opt/dues, /etc/dues/dues.env and the
 * data directory in a temp dir, with systemctl, `id`, the CLI and the
 * network faked.
 */
function host(options: {
  tarball?: Buffer
  migrateFails?: boolean
  unhealthy?: boolean
  checksum?: string
  /** Downloads that answer 503 before one goes through. */
  flaky?: number
  /** The new version answers its health check without saying which it is. */
  noVersion?: boolean
  /** The old version's health answer predates the version field. */
  oldNoVersion?: boolean
  /** Backups that find the data directory still in use. */
  busy?: number
  restoreFails?: boolean
  /** The download answers with a redirect to this address first. */
  redirect?: string
  /** DUES_HOST: the address the server is bound to. */
  host?: string
  /** The running release predates `backup --offline` and `restore`. */
  legacy?: boolean
  /** What `systemctl is-enabled dues-backup.timer` says. */
  timerState?: string
}) {
  const base = mkdtempSync(join(tmpdir(), "dues-updater-systemd-"))
  const root = join(base, "opt")
  const data = join(base, "data")
  const envFile = join(base, "dues.env")
  mkdirSync(join(root, "node", "bin"), { recursive: true })
  mkdirSync(join(data, "update"), { recursive: true })
  for (const version of ["1.1.0", "1.2.0", "1.3.0", "1.4.0"]) {
    const dir = join(root, "releases", version)
    mkdirSync(join(dir, "server"), { recursive: true })
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version }))
    // A CLI that knows the maintenance commands, unless this is a release
    // from before them.
    writeFileSync(
      join(dir, "server", "cli.mjs"),
      options.legacy ? '"backup","--out"' : '"backup","--offline","restore"'
    )
    mkdirSync(join(dir, "web"))
    writeFileSync(
      join(dir, "web", "build.json"),
      JSON.stringify({ build: `b-${version}` })
    )
  }
  mkdirSync(join(root, "releases", "hand-built"))
  symlinkSync(join(root, "releases", "1.4.0"), join(root, "app"))
  symlinkSync(join(root, "releases", "1.4.0"), join(root, "updater"))
  writeFileSync(
    envFile,
    `DUES_DATA_DIR=${data}\nDUES_PORT=18790\nDUES_HOST=${options.host ?? "0.0.0.0"}\n`
  )
  const tarball = options.tarball ?? tarGz(releaseFiles("1.5.0"))
  const rel: Release = release({
    tarballs: {
      "linux-x64": {
        url: "https://downloads.example.com/dues-1.5.0-linux-x64.tar.gz",
        sha256:
          options.checksum ??
          createHash("sha256").update(tarball).digest("hex"),
        size: tarball.length,
      },
    },
  })
  const calls: string[] = []
  let busy = options.busy ?? 0
  let active = false
  let pid = 100
  const running = () =>
    JSON.parse(readFileSync(join(root, "app", "package.json"), "utf8"))
      .version as string
  const exec: Exec = async (command, args, opts = {}) => {
    if (command === "systemctl") {
      const [verb] = args
      if (verb === "show")
        return {
          code: 0,
          stdout: `ActiveState=${active ? "active" : "inactive"}\nMainPID=${active ? pid : 0}\nNRestarts=0\n`,
          stderr: "",
        }
      if (verb === "is-enabled")
        return {
          code: 0,
          stdout: `${options.timerState ?? "enabled"}\n`,
          stderr: "",
        }
      if (!args.includes("dues.service")) {
        calls.push(`systemctl ${args.join(" ")}`)
        return { code: 0, stdout: "", stderr: "" }
      }
      calls.push(`systemctl ${verb}`)
      if (verb === "start") {
        active = true
        pid++
      }
      if (verb === "stop") active = false
      return { code: 0, stdout: "", stderr: "" }
    }
    if (command === "id") return { code: 0, stdout: "1001\n", stderr: "" }
    if (command === join(root, "node", "bin", "node") && args[0] === "-e") {
      // The failed-update marker, written as the service user.
      expect(opts.uid).toBe(1001)
      writeFileSync(args[2], args[3])
      calls.push(`mark ${basename(args[2])}`)
      return { code: 0, stdout: "", stderr: "" }
    }
    if (command === join(root, "node", "bin", "node")) {
      const [cli, verb, ...rest] = args
      const release = basename(opts.cwd ?? "")
      expect(cli).toBe(join(opts.cwd!, "server", "cli.mjs"))
      expect(opts.uid).toBe(1001)
      expect(opts.env?.DUES_DATA_DIR).toBe(data)
      expect(opts.env?.NODE_ENV).toBe("production")
      expect(active).toBe(false)
      calls.push(
        `cli ${verb} @${release}${rest.length ? ` ${rest.join(" ")}` : ""}`
      )
      if (verb === "backup" && busy-- > 0)
        return {
          code: 1,
          stdout: "",
          stderr:
            "Dues is using this data directory: stop the server and any other dues-cli command, then try again\n",
        }
      if (verb === "backup")
        return {
          code: 0,
          stdout: `${data}/backups/${rest[rest.indexOf("--name") + 1]}\n`,
          stderr: "",
        }
      if (verb === "restore" && options.restoreFails)
        return {
          code: 1,
          stdout: "",
          stderr: "Restore refused: an interrupted restore left .restoring\n",
        }
      if (verb === "restore")
        return {
          code: 0,
          stdout: `${data}/update/replaced-20261218T000000Z\n`,
          stderr: "",
        }
      if (verb === "migrate" && options.migrateFails)
        return { code: 1, stdout: "", stderr: "Ledger ws-1: no such column\n" }
      return { code: 0, stdout: "", stderr: "" }
    }
    throw new Error(`unexpected command ${command}`)
  }
  let flaky = options.flaky ?? 0
  const fakeFetch = (async (url: string | URL) => {
    const href = String(url)
    if (href === rel.tarballs["linux-x64"]!.url && options.redirect)
      return new Response(null, {
        status: 302,
        headers: { location: options.redirect },
      })
    if (options.redirect && href === options.redirect)
      return new Response(new Uint8Array(tarball), {
        headers: { "content-length": String(tarball.length) },
      })
    if (href === rel.tarballs["linux-x64"]!.url && flaky-- > 0)
      return new Response("busy", { status: 503 })
    if (href === rel.tarballs["linux-x64"]!.url)
      return new Response(new Uint8Array(tarball), {
        headers: { "content-length": String(tarball.length) },
      })
    if (options.host && href === `http://${options.host}:18790/api/build`) {
      if (!active) throw new Error("ECONNREFUSED")
      return Response.json({ build: `b-${running()}` })
    }
    if (href === "http://127.0.0.1:18790/api/health?detail=1") {
      if (!active) throw new Error("ECONNREFUSED")
      const version = running()
      if (options.unhealthy && version === "1.5.0")
        return new Response("{}", { status: 500 })
      if (options.noVersion && version === "1.5.0")
        return Response.json({ ok: true })
      if (options.oldNoVersion && version === "1.4.0")
        return Response.json({ ok: true })
      return Response.json({ ok: true, version })
    }
    throw new Error(`unexpected fetch ${href}`)
  }) as typeof fetch
  const makeDriver = (boot = false) =>
    new SystemdDriver(
      { root, envFile, service: "dues.service", user: "dues" },
      {
        log: quiet,
        exec,
        fetch: fakeFetch,
        target: "linux-x64",
        boot,
        timings: {
          healthTimeoutMs: 50,
          settleMs: 0,
          settlePollMs: 1,
          pollMs: 1,
          sleep: async () => {},
        },
      }
    )
  const driver = makeDriver()
  active = true
  const state = new StateDir(join(base, "state"))
  state.ensure()
  const updater = new Updater(state, driver, {
    log: quiet,
    keys: key.keys,
    nodeMajor: 24,
  })
  return {
    base,
    root,
    data,
    rel,
    calls,
    state,
    updater,
    driver,
    makeDriver,
    running,
    active: () => active,
    setActive: (value: boolean) => {
      active = value
    },
    releases: () => readdirSync(join(root, "releases")).sort(),
  }
}

describe("the systemd driver", () => {
  const hosts: string[] = []
  const make = (options: Parameters<typeof host>[0] = {}) => {
    const h = host(options)
    hosts.push(h.base)
    return h
  }
  afterEach(() => {
    for (const dir of hosts.splice(0))
      rmSync(dir, { recursive: true, force: true })
  })

  it("installs a release: download, stop, backup, migrate, switch, start, check", async () => {
    const h = make()
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("done")
    expect(h.calls).toEqual([
      "systemctl stop dues-backup.timer dues-backup.service",
      "systemctl stop",
      "cli backup @1.4.0 --offline --name pre-update-1.4.0-to-1.5.0-a1b2c3d4",
      "cli migrate @1.5.0",
      "systemctl start",
      "systemctl start --no-block dues-backup.timer",
    ])
    expect(readlinkSync(join(h.root, "app"))).toBe(
      join(h.root, "releases", "1.5.0")
    )
    // The release that passed now runs the updater units.
    expect(readlinkSync(join(h.root, "updater"))).toBe(
      join(h.root, "releases", "1.5.0")
    )
    expect(h.running()).toBe("1.5.0")
    const cli = join(h.root, "releases", "1.5.0", "server", "cli.mjs")
    expect(statSync(cli).mode & 0o777).toBe(0o755)
    // Three versions kept, the operator's own directory untouched.
    expect(h.releases()).toEqual(["1.3.0", "1.4.0", "1.5.0", "hand-built"])
    expect(existsSync(join(h.root, "staging"))).toBe(true)
    expect(readdirSync(join(h.root, "staging"))).toEqual([])
    expect(h.state.readStatus()).toMatchObject({
      state: "done",
      backup: `${h.data}/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4`,
    })
  })

  it("rolls back without stopping anything when the download does not match", async () => {
    const h = make({ checksum: "f".repeat(64) })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.calls).toEqual([])
    expect(h.state.readStatus()?.error).toBe(
      "Download failed: the download does not match the release's checksum"
    )
    expect(h.running()).toBe("1.4.0")
    expect(h.releases()).not.toContain("1.5.0")
  })

  it("refuses a tarball with a link in it before anything stops", async () => {
    const h = make({
      tarball: tarGz([
        ...releaseFiles("1.5.0"),
        { path: "server/evil", type: "symlink", link: "/etc/shadow" },
      ]),
    })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.state.readStatus()?.error).toMatch(/symbolic link: not allowed/)
    expect(h.calls).toEqual([])
    expect(h.releases()).not.toContain("1.5.0")
  })

  it("refuses a tarball that escapes its directory", async () => {
    const h = make({
      tarball: tarGz([
        ...releaseFiles("1.5.0"),
        { path: "../../../escaped", content: "x" },
      ]),
    })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.state.readStatus()?.error).toMatch(/Unsafe path/)
    expect(existsSync(join(h.base, "escaped"))).toBe(false)
    expect(existsSync(join(h.root, "escaped"))).toBe(false)
  })

  it("refuses a tarball that is another version than signed", async () => {
    const h = make({ tarball: tarGz(releaseFiles("1.6.0", "dues-1.5.0")) })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.state.readStatus()?.error).toMatch(/the release is 1.6.0/)
  })

  it("restores the backup with the old version when the migration fails", async () => {
    const h = make({ migrateFails: true })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.calls).toEqual([
      "systemctl stop dues-backup.timer dues-backup.service",
      "systemctl stop",
      "cli backup @1.4.0 --offline --name pre-update-1.4.0-to-1.5.0-a1b2c3d4",
      "cli migrate @1.5.0",
      "systemctl stop",
      `cli restore @1.4.0 ${h.data}/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4 --yes`,
      "systemctl start",
      "systemctl start --no-block dues-backup.timer",
    ])
    expect(readlinkSync(join(h.root, "updater"))).toBe(
      join(h.root, "releases", "1.4.0")
    )
    expect(h.running()).toBe("1.4.0")
    expect(h.active()).toBe(true)
    expect(h.releases()).not.toContain("1.5.0")
    expect(h.state.readStatus()).toMatchObject({
      state: "rolled_back",
      error: "Migration failed: Ledger ws-1: no such column",
      replaced: `${h.data}/update/replaced-20261218T000000Z`,
    })
  })

  it("switches back and restores when the new version fails its health check", async () => {
    const h = make({ unhealthy: true })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.calls.slice(-4)).toEqual([
      "systemctl stop",
      `cli restore @1.4.0 ${h.data}/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4 --yes`,
      "systemctl start",
      "systemctl start --no-block dues-backup.timer",
    ])
    expect(readlinkSync(join(h.root, "app"))).toBe(
      join(h.root, "releases", "1.4.0")
    )
    expect(h.state.readStatus()?.error).toBe(
      "Health check failed: the server did not answer in time"
    )
  })

  it("tries a download again when the server is busy", async () => {
    const h = make({ flaky: 2 })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("done")
  })

  it("refuses a tarball that is not one dues-<version> directory", async () => {
    const h = make({ tarball: tarGz(releaseFiles("1.5.0", null)) })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.state.readStatus()?.error).toMatch(
      /Archive entry outside dues-1.5.0\/: package.json/
    )
    expect(h.calls).toEqual([])
  })

  it("rolls back a new version that does not say which version it is", async () => {
    const h = make({ noVersion: true })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.state.readStatus()?.error).toBe(
      "Health check failed: the server does not report version 1.5.0"
    )
    expect(h.running()).toBe("1.4.0")
  })

  it("finishes a run a power cut interrupted before the server starts at boot", async () => {
    const h = make({ migrateFails: true })
    // What a run left behind when the power went during the new start:
    // the release switched, the data migrated, the journal on disk.
    const release = join(h.root, "releases", "1.5.0")
    mkdirSync(release)
    writeFileSync(join(release, "package.json"), '{"version":"1.5.0"}')
    rmSync(join(h.root, "app"))
    symlinkSync(release, join(h.root, "app"))
    const backup = `${h.data}/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4`
    h.state.writeJournal({
      id: RUN_ID,
      from: "1.4.0",
      to: "1.5.0",
      release: h.rel,
      startedAt: new Date().toISOString(),
      reached: ["download", "stop", "backup", "migrate", "start"],
      backup,
      healthy: false,
      rollingBack: false,
      error: null,
      driver: {
        previous: join(h.root, "releases", "1.4.0"),
        release,
        installed: true,
        stopped: true,
        dataTouched: true,
        switched: true,
        backupTimer: true,
      },
    })
    h.setActive(false)
    const boot = new Updater(h.state, h.makeDriver(true), { log: quiet })
    expect(await boot.recover()).toBe("rolled_back")
    // No systemctl from inside the boot: dues.service starts after this.
    // The backup timer is started again without waiting on its job.
    expect(h.calls).toEqual([
      `cli restore @1.4.0 ${backup} --yes`,
      "systemctl start --no-block dues-backup.timer",
    ])
    expect(h.running()).toBe("1.4.0")
    expect(h.releases()).not.toContain("1.5.0")
    expect(h.state.readStatus()).toMatchObject({ state: "rolled_back" })
  })

  it("waits for the data directory to be let go before backing up", async () => {
    const h = make({ busy: 2 })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("done")
    expect(h.calls.filter((c) => c.startsWith("cli backup"))).toHaveLength(3)
  })

  it("rolls back to a previous version whose health answer has no version", async () => {
    const h = make({ migrateFails: true, oldNoVersion: true })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.active()).toBe(true)
  })

  it("refuses to start on data an interrupted restore left behind", async () => {
    const h = make()
    writeFileSync(join(h.data, ".restoring"), "")
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("refused")
    expect(h.state.readStatus()?.error).toMatch(/An interrupted restore left/)
    expect(h.calls).toEqual([])
  })

  it("ends failed, server stopped, when the restore itself fails", async () => {
    const h = make({ migrateFails: true, restoreFails: true })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("failed")
    const status = h.state.readStatus()!
    expect(status.error).toMatch(
      /^Migration failed: .*Rolling back also failed: .*The data from before the update is in .*pre-update-1.4.0-to-1.5.0-a1b2c3d4\. The new release stays in .*1\.5\.0: pointing .*app at it runs 1\.5\.0 on the migrated data instead$/
    )
    expect(h.active()).toBe(false)
    expect(h.calls.slice(-3)).toEqual([
      `cli restore @1.4.0 ${h.data}/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4 --yes`,
      "mark .update-failed",
      // The daily backup timer comes back (its backup refuses the data
      // while .update-failed is there) and staging goes; the new release
      // stays, the other way out with the data migrated.
      "systemctl start --no-block dues-backup.timer",
    ])
    expect(h.releases()).toContain("1.5.0")
    expect(readdirSync(join(h.root, "staging"))).toEqual([])
    // The marker says how far it got, and keeps the next update off it.
    const marker = JSON.parse(
      readFileSync(join(h.data, ".update-failed"), "utf8")
    )
    expect(marker).toMatchObject({ from: "1.4.0", to: "1.5.0" })
    expect(marker.backup).toMatch(/pre-update-1.4.0-to-1.5.0-a1b2c3d4$/)
    expect(
      await h.updater.handle(
        requestBytes(key, h.rel, { id: "b2b2b2b2-0000-4000-8000-000000000000" })
      )
    ).toBe("refused")
    expect(h.state.readStatus()?.error).toMatch(/An earlier update could not/)
  })

  it("checks a server bound to another address by its build id", async () => {
    const h = make({ host: "10.0.0.5" })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("done")
  })

  it("backs up and restores with the new release's CLI when the running one predates them", async () => {
    const h = make({ legacy: true, migrateFails: true })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("rolled_back")
    expect(h.calls.filter((c) => c.startsWith("cli "))).toEqual([
      "cli backup @1.5.0 --offline --name pre-update-1.4.0-to-1.5.0-a1b2c3d4",
      "cli migrate @1.5.0",
      `cli restore @1.5.0 ${h.data}/backups/pre-update-1.4.0-to-1.5.0-a1b2c3d4 --yes`,
    ])
    expect(h.running()).toBe("1.4.0")
    expect(h.releases()).not.toContain("1.5.0")
  })

  it.each([
    ["enabled-runtime", true],
    ["linked", false],
    ["disabled", false],
  ])("resumes a backup timer that is %s: %s", async (timerState, resumed) => {
    const h = make({ timerState })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("done")
    expect(
      h.calls.includes("systemctl start --no-block dues-backup.timer")
    ).toBe(resumed)
  })

  it("follows redirects only over https", async () => {
    const h = make({ redirect: "https://objects.example.com/blob" })
    expect(
      await h.updater.handle(requestBytes(key, h.rel, { id: RUN_ID }))
    ).toBe("done")
    const insecure = make({ redirect: "http://objects.example.com/blob" })
    expect(
      await insecure.updater.handle(
        requestBytes(key, insecure.rel, { id: RUN_ID })
      )
    ).toBe("rolled_back")
    expect(insecure.state.readStatus()?.error).toBe(
      "Download failed: the download left https"
    )
    expect(insecure.calls).toEqual([])
  })

  it("refuses a release for another architecture or a newer Node", async () => {
    const h = make()
    const arm = release({
      tarballs: { "linux-arm64": h.rel.tarballs["linux-x64"] },
    })
    expect(await h.updater.handle(requestBytes(key, arm))).toBe("refused")
    expect(h.state.readStatus()?.error).toMatch(/no release for this server/)
    const newer = { ...h.rel, minNode: 26 }
    expect(await h.updater.handle(requestBytes(key, newer))).toBe("refused")
    expect(h.state.readStatus()?.error).toMatch(/needs Node.js 26/)
    expect(h.calls).toEqual([])
  })

  it("installs a release an operator unpacked by hand", async () => {
    const h = make()
    const source = join(h.base, "unpacked")
    mkdirSync(source)
    await extractTar(Readable.from([tar(releaseFiles("1.5.0"))]), source, {
      root: "dues-1.5.0",
    })
    expect(await h.updater.applyLocal(source, "1.5.0")).toBe("done")
    expect(h.running()).toBe("1.5.0")
    await expect(h.updater.applyLocal(source, "1.5.0")).rejects.toThrow(
      /not newer/
    )
  })
})
