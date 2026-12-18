import { execFileSync } from "node:child_process"
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { signRelease } from "../server/update/release"
import {
  checkUpgrade,
  parseRequest,
  readRequestFile,
  Refusal,
  REQUEST_MAX_BYTES,
} from "../server/updater/request"
import {
  checkDiskSpace,
  databaseBytes,
  withRetries,
} from "../server/updater/preflight"
import { StepRefused, Unavailable } from "../server/updater/errors"
import { recoverBeforeStart } from "../server/updater/recover"
import { sidecarLoop } from "../server/updater/sidecar"
import {
  backupName,
  plainError,
  TIDY_ROUNDS,
  Updater,
  type Driver,
} from "../server/updater/run"
import { exec } from "../server/updater/systemd"
import { StateDir, writeJsonAtomic } from "../server/updater/state"
import type { UpdateRequest, UpdateRun, UpdateStep } from "../shared/update"
import { quiet, release, requestBytes, testKey } from "./updater-helpers"

const key = testKey()
const NOW = Date.parse("2026-12-18T12:00:00Z")

describe("update requests", () => {
  it("accepts a well-formed request with a release signed by a trusted key", () => {
    const rel = release()
    const { request, release: verified } = parseRequest(
      requestBytes(key, rel),
      key.keys
    )
    expect(verified).toEqual(rel)
    expect(request.to).toBe("1.5.0")
  })

  it("refuses a release signed by a key the updater does not trust", () => {
    const stranger = testKey()
    expect(() =>
      parseRequest(requestBytes(stranger, release()), key.keys)
    ).toThrow(/signature/)
  })

  it("refuses a release whose payload was changed after signing", () => {
    const bytes = requestBytes(key, release())
    const json = JSON.parse(bytes.toString())
    const tampered = JSON.parse(
      Buffer.from(json.release.payload, "base64").toString()
    )
    tampered.image.digest = `sha256:${"e".repeat(64)}`
    json.release.payload = Buffer.from(JSON.stringify(tampered)).toString(
      "base64"
    )
    expect(() =>
      parseRequest(Buffer.from(JSON.stringify(json)), key.keys)
    ).toThrow(Refusal)
  })

  it("refuses another protocol, extra fields, bad ids, junk and oversize files", () => {
    const rel = release()
    expect(() =>
      parseRequest(requestBytes(key, rel, { protocol: 2 }), key.keys)
    ).toThrow(/protocol 2/)
    const extra = JSON.parse(requestBytes(key, rel).toString())
    extra.command = "rm -rf /"
    expect(() =>
      parseRequest(Buffer.from(JSON.stringify(extra)), key.keys)
    ).toThrow(/malformed/)
    expect(() =>
      parseRequest(requestBytes(key, rel, { id: "../../etc" }), key.keys)
    ).toThrow(/malformed/)
    expect(() => parseRequest(Buffer.from("{not json"), key.keys)).toThrow(
      /not valid JSON/
    )
    expect(() =>
      parseRequest(Buffer.alloc(REQUEST_MAX_BYTES + 1, 32), key.keys)
    ).toThrow(/too large/)
  })

  it("refuses a request whose version is not the signed one", () => {
    expect(() =>
      parseRequest(requestBytes(key, release(), { to: "9.0.0" }), key.keys)
    ).toThrow(/asks for 9.0.0/)
  })

  const check = (
    overrides: Partial<UpdateRequest>,
    rel = release(),
    running = "1.4.0",
    nodeMajor?: number
  ) => {
    const { request, release: verified } = parseRequest(
      requestBytes(key, rel, overrides, NOW),
      key.keys
    )
    checkUpgrade(request, verified, running, { nodeMajor })
  }

  it("refuses versions that are not newer than the running one", () => {
    expect(() =>
      check({ from: "1.5.0" }, release({ version: "1.5.0" }), "1.5.0")
    ).toThrow(/not newer/)
    expect(() =>
      check({ from: "2.0.0" }, release({ version: "1.5.0" }), "2.0.0")
    ).toThrow(/not newer/)
    expect(() => check({})).not.toThrow()
  })

  it("refuses to skip a required intermediate version", () => {
    expect(() =>
      check({}, release({ minUpgradeFrom: "1.4.1" }), "1.4.0")
    ).toThrow(/needs 1.4.1 or later first/)
    expect(() =>
      check({}, release({ minUpgradeFrom: "1.4.0" }), "1.4.0")
    ).not.toThrow()
  })

  it("refuses a release that needs a newer Node.js (systemd)", () => {
    expect(() => check({}, release({ minNode: 26 }), "1.4.0", 24)).toThrow(
      /Node.js 26/
    )
    expect(() => check({}, release({ minNode: 24 }), "1.4.0", 24)).not.toThrow()
  })

  it("refuses a request made on another version than the one running", () => {
    expect(() => check({ from: "1.3.0" })).toThrow(/made on 1.3.0/)
  })
})

describe("state files", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dues-updater-state-"))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it("writes JSON atomically and readable by the app", () => {
    const path = join(dir, "status.json")
    writeJsonAtomic(path, { a: 1 }, 0o644)
    writeJsonAtomic(path, { a: 2 }, 0o644)
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ a: 2 })
    expect(statSync(path).mode & 0o777).toBe(0o644)
  })

  it("writes state files 0644 and the lock 0600 whatever the umask", () => {
    const old = process.umask(0o077)
    try {
      const state = new StateDir(join(dir, "state"))
      state.ensure()
      state.writeInfo({ kind: "systemd", version: "1.4.0", seenAt: "x" })
      expect(statSync(join(dir, "state")).mode & 0o777).toBe(0o755)
      expect(statSync(join(dir, "state", "updater.json")).mode & 0o777).toBe(
        0o644
      )
      state.lock()!()
      expect(statSync(join(dir, "state", "lock.db")).mode & 0o777).toBe(0o600)
    } finally {
      process.umask(old)
    }
  })

  it("waits a bounded time for a busy lock", async () => {
    const held = new StateDir(dir).lock()!
    const started = Date.now()
    expect(await new StateDir(dir).lockWithin(300)).toBeNull()
    expect(Date.now() - started).toBeGreaterThanOrEqual(250)
    setTimeout(held, 100)
    const taken = await new StateDir(dir).lockWithin(2_000)
    expect(taken).toBeTypeOf("function")
    taken!()
  })

  it("knows whether a live updater holds the run", () => {
    const state = new StateDir(dir)
    expect(state.holderAlive()).toBe(false)
    writeFileSync(join(dir, "holder.json"), JSON.stringify({ pid: 999_999 }))
    expect(state.holderAlive()).toBe(false)
    writeFileSync(
      join(dir, "holder.json"),
      JSON.stringify({ pid: process.ppid })
    )
    expect(state.holderAlive()).toBe(true)
    state.clearHolder()
    expect(state.holderAlive()).toBe(false)
  })

  it("holds a lock against a second updater until the holder lets go", () => {
    const state = new StateDir(dir)
    const unlock = state.lock()
    expect(unlock).toBeTypeOf("function")
    expect(new StateDir(dir).lock()).toBeNull()
    unlock!()
    const again = new StateDir(dir).lock()
    expect(again).toBeTypeOf("function")
    again!()
  })

  it("lets the kernel drop the lock of a process that died", () => {
    // A child takes the lock and is killed without releasing it.
    const script = `
      const Database = require("better-sqlite3")
      const db = new Database(${JSON.stringify(join(dir, "lock.db"))})
      db.exec("begin exclusive")
      process.kill(process.pid, "SIGKILL")
    `
    expect(() =>
      execFileSync(process.execPath, ["-e", script], { stdio: "ignore" })
    ).toThrow()
    const unlock = new StateDir(dir).lock()
    expect(unlock).toBeTypeOf("function")
    unlock!()
  })
})

describe("reading the request file", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dues-updater-request-"))
    mkdirSync(join(dir, "update"))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const path = () => join(dir, "update", "request.json")

  it("reads a plain file", () => {
    writeFileSync(path(), "{}")
    expect(readRequestFile(path())?.toString()).toBe("{}")
  })

  it("ignores a missing file, a link, a FIFO, a directory and an oversized file", () => {
    expect(readRequestFile(path())).toBeNull()
    writeFileSync(join(dir, "secret"), "{}")
    symlinkSync(join(dir, "secret"), path())
    expect(readRequestFile(path())).toBeNull()
    rmSync(path())
    execFileSync("mkfifo", [path()])
    expect(readRequestFile(path())).toBeNull()
    rmSync(path())
    mkdirSync(path())
    expect(readRequestFile(path())).toBeNull()
    rmSync(path(), { recursive: true })
    writeFileSync(path(), Buffer.alloc(REQUEST_MAX_BYTES + 1, 32))
    expect(readRequestFile(path())).toBeNull()
  })

  it("ignores a hard link and a file of another owner", () => {
    writeFileSync(join(dir, "theirs"), "{}")
    linkSync(join(dir, "theirs"), path())
    expect(readRequestFile(path())).toBeNull()
    rmSync(path())
    writeFileSync(path(), "{}")
    const uid = statSync(path()).uid
    expect(readRequestFile(path(), { uid })?.toString()).toBe("{}")
    expect(readRequestFile(path(), { uid: uid + 1 })).toBeNull()
  })

  it("ignores a request whose directory is a link", () => {
    mkdirSync(join(dir, "elsewhere"))
    writeFileSync(join(dir, "elsewhere", "request.json"), "{}")
    rmSync(join(dir, "update"), { recursive: true })
    symlinkSync(join(dir, "elsewhere"), join(dir, "update"))
    expect(readRequestFile(path())).toBeNull()
  })
})

describe("recovery before the server starts", () => {
  let dir: string
  let state: StateDir
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dues-updater-recover-"))
    state = new StateDir(join(dir, "state"))
    state.ensure()
    mkdirSync(join(dir, "data"))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const gate = (updater: Updater, lockWaitMs?: number) =>
    recoverBeforeStart({
      state,
      updater,
      dataDir: join(dir, "data"),
      log: quiet,
      lockWaitMs,
    })

  it("names itself as the holder while it works, so the start it makes is not blocked", async () => {
    let holder: unknown = null
    let inner: number | null = null
    const { driver } = fakeDriver()
    const updater = new Updater(state, driver, { log: quiet })
    // The run it recovers starts dues.service, which runs this again.
    updater.recover = async () => {
      holder = JSON.parse(
        readFileSync(join(dir, "state", "holder.json"), "utf8")
      )
      const other = new StateDir(join(dir, "state"))
      // The inner run is another process: it sees the lock taken and a
      // live holder, and steps aside at once.
      other.holderAlive = () => true
      inner = await recoverBeforeStart({
        state: other,
        updater,
        dataDir: join(dir, "data"),
        log: quiet,
        lockWaitMs: 60_000,
      })
      return "rolled_back"
    }
    expect(await gate(updater)).toBe(0)
    expect(holder).toMatchObject({ pid: process.pid })
    expect(inner).toBe(0)
    expect(existsSync(join(dir, "state", "holder.json"))).toBe(false)
  })

  it("steps aside for a live updater, and refuses one that is not the updater", async () => {
    const { driver, calls } = fakeDriver()
    const updater = new Updater(state, driver, { log: quiet })
    const held = new StateDir(join(dir, "state")).lock()!
    writeFileSync(
      join(dir, "state", "holder.json"),
      JSON.stringify({ pid: process.ppid })
    )
    expect(await gate(updater)).toBe(0)
    rmSync(join(dir, "state", "holder.json"))
    expect(await gate(updater, 100)).toBe(1)
    held()
    expect(calls).toEqual([])
  })

  it("keeps the server down after an update that could not put the data back", async () => {
    const { driver } = fakeDriver()
    writeFileSync(join(dir, "data", ".update-failed"), "{}")
    expect(await gate(new Updater(state, driver, { log: quiet }))).toBe(1)
  })
})

describe("the sidecar's loop", () => {
  it("retries a waiting run a minute after the last attempt ended, not back to back", async () => {
    let clock = 0
    let pending = true
    const attempts: number[] = []
    const updater = {
      pending: () => pending,
      recover: async () => {
        attempts.push(clock)
        clock += 110_000 // a round of rollback backoff
        return "running" as const
      },
      handle: async () => null,
    }
    const tick = sidecarLoop({
      updater,
      readRequest: () => null,
      guarded: (work) => work(),
      now: () => clock,
    })
    clock = 60_000
    await tick()
    for (let i = 0; i < 20; i++) {
      clock += 2_000
      await tick()
    }
    // One attempt at 60 s, ending at 170 s; the next not before 230 s.
    expect(attempts).toEqual([60_000])
    for (let i = 0; i < 20; i++) {
      clock += 2_000
      await tick()
    }
    expect(attempts).toEqual([60_000, 230_000])
    pending = false
  })

  it("does not let a stream of requests put off the retry", async () => {
    let clock = 100_000
    const attempts: number[] = []
    const updater = {
      pending: () => true,
      recover: async () => {
        attempts.push(clock)
        return "running" as const
      },
      // A new request on every pass, each refused.
      handle: async () => "refused" as const,
    }
    const tick = sidecarLoop({
      updater,
      readRequest: () => Buffer.from("{}"),
      guarded: (work) => work(),
      now: () => clock,
    })
    for (clock = 100_000; clock <= 280_000; clock += 2_000) await tick()
    expect(attempts).toEqual([160_000, 220_000, 280_000])
  })
})

describe("preflight", () => {
  it("refuses an update the disk cannot carry", () => {
    const dir = mkdtempSync(join(tmpdir(), "dues-updater-disk-"))
    try {
      writeFileSync(join(dir, "dues.db"), Buffer.alloc(4096))
      expect(databaseBytes(dir)).toBe(4096)
      expect(() => checkDiskSpace(dir)).not.toThrow()
      expect(() =>
        checkDiskSpace(dir, [
          { path: dir, bytes: Number.MAX_SAFE_INTEGER, what: "the release" },
        ])
      ).toThrow(
        /Not enough disk space for the backup and migration and the release/
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("counts only plain database files, never through a link", () => {
    const dir = mkdtempSync(join(tmpdir(), "dues-updater-bytes-"))
    try {
      writeFileSync(join(dir, "dues.db"), Buffer.alloc(1000))
      const elsewhere = mkdtempSync(join(tmpdir(), "dues-updater-else-"))
      writeFileSync(join(elsewhere, "big.db"), Buffer.alloc(5000))
      symlinkSync(join(elsewhere, "big.db"), join(dir, "linked.db"))
      symlinkSync(elsewhere, join(dir, "workspaces"))
      expect(databaseBytes(dir)).toBe(1000)
      rmSync(elsewhere, { recursive: true, force: true })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("keeps the last lines of a long output", async () => {
    const result = await exec(process.execPath, [
      "-e",
      "process.stdout.write('x'.repeat(5*1024*1024)+'\\n/data/backups/last\\n')",
    ])
    expect(result.code).toBe(0)
    expect(result.stdout.trim().split("\n").at(-1)).toBe("/data/backups/last")
    expect(result.stdout.length).toBeLessThanOrEqual(5 * 1024 * 1024)
  })

  it("tries a flaky step again, and gives up after the last attempt", async () => {
    let calls = 0
    const flaky = async () => {
      if (++calls < 3) throw new Error("503")
      return "ok"
    }
    const options = { sleep: async () => {}, log: quiet, what: "The pull" }
    expect(await withRetries(flaky, options)).toBe("ok")
    calls = -10
    await expect(withRetries(flaky, options)).rejects.toThrow("503")
  })
})

type Call = UpdateStep | "commit" | "check" | "afterFailure"

/** A driver that records its steps and fails where it is told to. */
function fakeDriver(
  options: {
    running?: string
    failAt?: Call
    /** The rollback's own failure: a CLI refusal unless said otherwise. */
    rollbackFails?: boolean
    /** Rollbacks that find Docker or systemd away before one goes through. */
    unavailable?: number
    /** Commits that find Docker or systemd away before one goes through. */
    commitUnavailable?: number
    /** A commit that fails for good. */
    commitFails?: boolean
    /** How long each step takes, in real time. */
    stepMs?: number
  } = {}
) {
  const calls: Call[] = []
  const marks: string[] = []
  let unavailable = options.unavailable ?? 0
  let commitUnavailable = options.commitUnavailable ?? 0
  const driver: Driver = {
    kind: "docker",
    retryLater: "the updater keeps trying",
    system: "Docker",
    tidyHelp: () => 'Run "docker rm dues-dues-1-previous"',
    runningVersion: async () => options.running ?? "1.4.0",
    check: () => {},
    download: async () => step("download"),
    stop: async () => step("stop"),
    backup: async () => {
      step("backup")
      return "/data/backups/pre-update-1.4.0-to-1.5.0"
    },
    migrate: async () => stepAsync("migrate"),
    start: async () => step("start"),
    health: async () => step("health"),
    commit: async () => {
      calls.push("commit")
      if (commitUnavailable-- > 0)
        throw new Unavailable("Docker is not reachable: connect ECONNREFUSED")
      if (options.commitFails) throw new Error("no such image")
    },
    rollback: async (run) => {
      calls.push("rollback")
      if (unavailable-- > 0)
        throw new Unavailable("Docker is not reachable: connect ENOENT")
      if (options.rollbackFails) {
        run.journal.driver.dataTouched = true
        throw new StepRefused("restore exited with 1")
      }
      run.journal.replaced = "/data/update/replaced-1"
      run.journal.driver.restored = true
    },
    markFailed: async (_, message) => {
      marks.push(message)
    },
    afterFailure: async () => {
      calls.push("afterFailure")
    },
  }
  async function stepAsync(name: Call) {
    if (options.stepMs) await new Promise((r) => setTimeout(r, options.stepMs))
    step(name)
  }
  function step(name: Call) {
    calls.push(name)
    if (options.failAt === name) throw new Error(`${name} broke\nwith a stack`)
  }
  return { driver, calls, marks }
}

describe("the update run", () => {
  let dir: string
  let state: StateDir
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "dues-updater-run-"))
    state = new StateDir(dir)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const make = (driver: Driver) =>
    new Updater(state, driver, { log: quiet, keys: key.keys, now: () => NOW })
  const bytes = (overrides: Partial<UpdateRequest> = {}) =>
    requestBytes(key, release(), overrides, NOW)

  it("takes every step in order, reports done and cleans up", async () => {
    const { driver, calls } = fakeDriver()
    const statuses: UpdateRun[] = []
    const write = state.writeStatus.bind(state)
    state.writeStatus = (run) => {
      statuses.push(run)
      write(run)
    }
    expect(await make(driver).handle(bytes())).toBe("done")
    expect(calls).toEqual([
      "download",
      "stop",
      "backup",
      "migrate",
      "start",
      "health",
      "commit",
    ])
    const steps = statuses.map((s) => `${s.state}:${s.step}`)
    expect(steps[0]).toBe("running:download")
    expect(steps.at(-1)).toBe("done:health")
    expect(steps).not.toContain("done:start")
    const final = state.readStatus()!
    expect(final).toMatchObject({
      state: "done",
      from: "1.4.0",
      to: "1.5.0",
      error: null,
      backup: "/data/backups/pre-update-1.4.0-to-1.5.0",
    })
    expect(state.readJournal()).toBeNull()
  })

  it("acts on a request once", async () => {
    const { driver, calls } = fakeDriver()
    const updater = make(driver)
    const request = bytes()
    expect(await updater.handle(request)).toBe("done")
    expect(await updater.handle(request)).toBeNull()
    expect(calls.filter((c) => c === "download")).toHaveLength(1)
  })

  it("rolls back when a step fails and says which, in one line", async () => {
    const { driver, calls } = fakeDriver({ failAt: "migrate" })
    expect(await make(driver).handle(bytes())).toBe("rolled_back")
    expect(calls).toEqual(["download", "stop", "backup", "migrate", "rollback"])
    expect(state.readStatus()).toMatchObject({
      state: "rolled_back",
      step: "rollback",
      error: "Migration failed: migrate broke with a stack",
      backup: "/data/backups/pre-update-1.4.0-to-1.5.0",
    })
  })

  it("ends failed, with the backup, when the rollback fails too", async () => {
    const { driver } = fakeDriver({ failAt: "health", rollbackFails: true })
    expect(await make(driver).handle(bytes())).toBe("failed")
    const status = state.readStatus()!
    expect(status.state).toBe("failed")
    expect(status.error).toMatch(
      /^Health check failed: .*Rolling back also failed: restore exited with 1\. The data from before the update is in \/data\/backups\/pre-update-1\.4\.0-to-1\.5\.0$/
    )
    expect(status.backup).toMatch(/pre-update/)
  })

  it("leaves .update-failed when the data may be half-migrated", async () => {
    const { driver, marks } = fakeDriver({
      failAt: "health",
      rollbackFails: true,
    })
    expect(await make(driver).handle(bytes())).toBe("failed")
    expect(marks).toHaveLength(1)
    expect(marks[0]).toMatch(/Rolling back also failed/)
  })

  it("waits out Docker or systemd being away during a rollback", async () => {
    const { driver, calls } = fakeDriver({ failAt: "start", unavailable: 2 })
    const waits: number[] = []
    const updater = new Updater(state, driver, {
      log: quiet,
      keys: key.keys,
      now: () => NOW,
      sleep: async (ms) => {
        waits.push(ms)
      },
    })
    expect(await updater.handle(bytes())).toBe("rolled_back")
    expect(calls.filter((c) => c === "rollback")).toHaveLength(3)
    expect(waits).toEqual([5_000, 15_000])
    expect(state.readStatus()).toMatchObject({
      state: "rolled_back",
      replaced: "/data/update/replaced-1",
    })
  })

  it("keeps the run for the next start when Docker stays away, and blocks new requests", async () => {
    const { driver, calls } = fakeDriver({ failAt: "start", unavailable: 99 })
    const updater = new Updater(state, driver, {
      log: quiet,
      keys: key.keys,
      now: () => NOW,
      sleep: async () => {},
    })
    expect(await updater.handle(bytes())).toBe("running")
    expect(state.readJournal()?.rollingBack).toBe(true)
    expect(state.readStatus()).toMatchObject({
      state: "running",
      step: "rollback",
    })
    expect(state.readStatus()?.error).toMatch(/the updater keeps trying$/)
    // A new request meanwhile hears at once that it has to wait.
    const next = bytes()
    expect(await updater.handle(next)).toBe("refused")
    expect(state.readStatus()).toMatchObject({
      id: JSON.parse(next.toString()).id,
      state: "refused",
      error:
        "The previous update is still being rolled back; try again when it has finished",
    })
    expect(calls.filter((c) => c === "download")).toHaveLength(1)
    expect(state.readJournal()?.rollingBack).toBe(true)
    // Docker is back.
    const { driver: back } = fakeDriver()
    expect(await make(back).recover()).toBe("rolled_back")
    expect(state.readJournal()).toBeNull()
  })

  it("ignores a request nobody waits for any more, leaving the last status", async () => {
    const { driver, calls } = fakeDriver()
    const updater = make(driver)
    expect(await updater.handle(bytes())).toBe("done")
    const before = state.readStatus()
    const stale = bytes({
      requestedAt: new Date(NOW - 11 * 60_000).toISOString(),
    })
    expect(await updater.handle(stale)).toBeNull()
    const future = bytes({
      requestedAt: new Date(NOW + 10 * 60_000).toISOString(),
    })
    expect(await updater.handle(future)).toBeNull()
    expect(state.readStatus()).toEqual(before)
    expect(calls.filter((c) => c === "download")).toHaveLength(1)
    // Seen once is enough: it is not looked at again.
    const id = JSON.parse(stale.toString()).id
    expect(state.processed()).toContain(id)
  })

  it("says a request was picked up before any slow check", async () => {
    let seen: UpdateRun | null = null
    const { driver } = fakeDriver()
    const updater = make({
      ...driver,
      runningVersion: async () => {
        seen = state.readStatus()
        return "1.4.0"
      },
    })
    const request = bytes()
    await updater.handle(request)
    expect(seen).toMatchObject({
      id: JSON.parse(request.toString()).id,
      state: "running",
      step: "download",
      from: "1.4.0",
      to: "1.5.0",
    })
  })

  it("ends a run that died while checking the request, saying nothing changed", async () => {
    state.writeStatus({
      protocol: 1,
      id: "picked-up-then-died",
      from: "1.4.0",
      to: "1.5.0",
      state: "running",
      step: "download",
      error: null,
      backup: null,
      replaced: null,
      startedAt: new Date(NOW).toISOString(),
      updatedAt: new Date(NOW).toISOString(),
    })
    const { driver, calls } = fakeDriver()
    expect(await make(driver).recover()).toBe("refused")
    expect(calls).toEqual([])
    expect(state.readStatus()).toMatchObject({
      state: "refused",
      error: "The updater stopped before the update began; nothing changed",
    })
  })

  it("reports a refusal as refused, without touching anything", async () => {
    const { driver, calls } = fakeDriver({ running: "1.5.0" })
    expect(await make(driver).handle(bytes({ from: "1.5.0" }))).toBe("refused")
    expect(calls).toEqual([])
    expect(state.readStatus()).toMatchObject({
      state: "refused",
      step: "download",
      error: "1.5.0 is not newer than the running 1.5.0",
    })
  })

  it("reports a bad signature against the request's id", async () => {
    const { driver, calls } = fakeDriver()
    const stranger = testKey()
    const request = JSON.parse(bytes().toString())
    request.release = signRelease(release(), [stranger.signer])
    expect(
      await make(driver).handle(Buffer.from(JSON.stringify(request)))
    ).toBe("refused")
    expect(calls).toEqual([])
    expect(state.readStatus()).toMatchObject({
      id: request.id,
      error: "Release signature does not verify",
    })
  })

  const interrupted = (healthy: boolean) => ({
    id: "run-interrupted",
    from: "1.4.0",
    to: "1.5.0",
    release: release(),
    startedAt: new Date(NOW).toISOString(),
    reached: ["download", "stop", "backup", "migrate", "start"].concat(
      healthy ? ["health"] : []
    ) as UpdateStep[],
    backup: "/data/backups/pre-update-1.4.0-to-1.5.0",
    healthy,
    rollingBack: false,
    error: null,
    driver: { dataTouched: true },
  })

  it("finishes a run interrupted mid-way by rolling it back", async () => {
    // The process died inside `start`: the journal and a running status stay.
    state.writeJournal(interrupted(false))
    state.writeStatus({
      protocol: 1,
      id: "run-interrupted",
      from: "1.4.0",
      to: "1.5.0",
      state: "running",
      step: "start",
      error: null,
      backup: "/data/backups/pre-update-1.4.0-to-1.5.0",
      replaced: null,
      startedAt: new Date(NOW).toISOString(),
      updatedAt: new Date(NOW).toISOString(),
    })
    const { driver, calls } = fakeDriver()
    expect(await make(driver).recover()).toBe("rolled_back")
    expect(calls).toEqual(["rollback"])
    expect(state.readStatus()).toMatchObject({
      state: "rolled_back",
      error: "The updater stopped in the middle of the update",
    })
    expect(state.readJournal()).toBeNull()
    // Nothing left to resume.
    expect(await make(driver).recover()).toBeNull()
  })

  it("finishes forward a run interrupted after its health check passed", async () => {
    state.writeJournal(interrupted(true))
    const { driver, calls } = fakeDriver()
    expect(await make(driver).recover()).toBe("done")
    expect(calls).toEqual(["commit"])
    expect(state.readStatus()?.state).toBe("done")
  })

  it("retries what follows a passed health check, and keeps it for the next start", async () => {
    const waits: number[] = []
    const { driver, calls } = fakeDriver({ commitUnavailable: 2 })
    const updater = new Updater(state, driver, {
      log: quiet,
      keys: key.keys,
      now: () => NOW,
      sleep: async (ms) => {
        waits.push(ms)
      },
    })
    expect(await updater.handle(bytes())).toBe("done")
    expect(calls.filter((c) => c === "commit")).toHaveLength(3)
    expect(waits).toEqual([5_000, 15_000])
    expect(state.readStatus()).toMatchObject({ state: "done", error: null })
    expect(state.readJournal()).toBeNull()

    const away = fakeDriver({ commitUnavailable: 99 })
    const later = new Updater(state, away.driver, {
      log: quiet,
      keys: key.keys,
      now: () => NOW,
      sleep: async () => {},
    })
    expect(await later.handle(bytes())).toBe("done")
    expect(state.readStatus()?.state).toBe("done")
    expect(state.readStatus()?.error).toMatch(
      /^Updated to 1.5.0. Tidying up after it is waiting for Docker \(/
    )
    // The journal stays, forward: the next start finishes the tidying up.
    expect(state.readJournal()?.healthy).toBe(true)
    const back = fakeDriver()
    expect(await make(back.driver).recover()).toBe("done")
    expect(back.calls).toEqual(["commit"])
    expect(state.readStatus()).toMatchObject({ state: "done", error: null })
    expect(state.readJournal()).toBeNull()
  })

  it("never says running again once done has been said, and stops after a few rounds", async () => {
    const away = fakeDriver({ commitUnavailable: 999 })
    const states: string[] = []
    const write = state.writeStatus.bind(state)
    state.writeStatus = (run) => {
      states.push(`${run.state}:${run.step}`)
      write(run)
    }
    const updater = new Updater(state, away.driver, {
      log: quiet,
      keys: key.keys,
      now: () => NOW,
      sleep: async () => {},
    })
    expect(await updater.handle(bytes())).toBe("done")
    expect(state.readJournal()?.announced).toBe(true)
    const announcedAt = states.lastIndexOf("done:health")
    // The sidecar retries every minute: the run stays done, the note moves.
    for (let round = 2; round < TIDY_ROUNDS; round++) {
      expect(await updater.recover()).toBe("done")
      expect(state.readJournal()).not.toBeNull()
    }
    expect(states.slice(announcedAt).every((s) => s === "done:health")).toBe(
      true
    )
    // The last round gives up: the update stands, the leftover is noted.
    expect(await updater.recover()).toBe("done")
    expect(state.readJournal()).toBeNull()
    expect(state.readStatus()?.error).toMatch(
      /^Updated to 1.5.0, but tidying up after it failed: Docker is not reachable/
    )
    expect(states.slice(announcedAt).every((s) => s === "done:health")).toBe(
      true
    )
  })

  it("lists every final answer in answered.json for the app", async () => {
    const { driver } = fakeDriver({ running: "1.5.0" })
    const updater = make(driver)
    const first = bytes({ from: "1.5.0" })
    expect(await updater.handle(first)).toBe("refused")
    const answered = JSON.parse(
      readFileSync(join(dir, "answered.json"), "utf8")
    ) as { id: string; state: string }[]
    expect(answered.at(-1)).toMatchObject({
      id: JSON.parse(first.toString()).id,
      state: "refused",
    })
    expect(statSync(join(dir, "answered.json")).mode & 0o777).toBe(0o644)
  })

  it("tells a request that comes while the last update tidies up to try again", async () => {
    const away = fakeDriver({ commitUnavailable: 99 })
    const updater = new Updater(state, away.driver, {
      log: quiet,
      keys: key.keys,
      now: () => NOW,
      sleep: async () => {},
    })
    expect(await updater.handle(bytes())).toBe("done")
    expect(await updater.handle(bytes())).toBe("refused")
    expect(state.readStatus()?.error).toBe(
      "The previous update is still tidying up; try again in a minute"
    )
  })

  it("says done only once what follows the health check has finished", async () => {
    let during: string | undefined
    const { driver } = fakeDriver()
    const updater = make({
      ...driver,
      commit: async () => {
        during = `${state.readStatus()?.state}:${state.readStatus()?.step}`
      },
    })
    expect(await updater.handle(bytes())).toBe("done")
    expect(during).toBe("running:health")
    expect(state.readStatus()).toMatchObject({ state: "done", error: null })
  })

  it("notes a tidying-up failure on the done run instead of failing it", async () => {
    const { driver } = fakeDriver({ commitFails: true })
    expect(await make(driver).handle(bytes())).toBe("done")
    expect(state.readStatus()).toMatchObject({
      state: "done",
      error:
        'Updated to 1.5.0, but tidying up after it failed: no such image. Run "docker rm dues-dues-1-previous"',
    })
    expect(state.readJournal()).toBeNull()
  })

  it("moves updatedAt while a long step runs", async () => {
    const { driver } = fakeDriver({ stepMs: 150 })
    const seen = new Set<string>()
    const write = state.writeStatus.bind(state)
    state.writeStatus = (run) => {
      if (run.state === "running" && run.step === "migrate")
        seen.add(run.updatedAt)
      write(run)
    }
    const updater = new Updater(state, driver, {
      log: quiet,
      keys: key.keys,
      heartbeatMs: 20,
    })
    expect(await updater.handle(requestBytes(key, release()))).toBe("done")
    expect(seen.size).toBeGreaterThan(2)
  })

  it("keeps the run's own log, readable by the app and capped", async () => {
    const { driver } = fakeDriver({ failAt: "migrate" })
    expect(await make(driver).handle(bytes())).toBe("rolled_back")
    const path = join(dir, "last-run.log")
    expect(statSync(path).mode & 0o777).toBe(0o644)
    const text = readFileSync(path, "utf8")
    expect(text).toMatch(/step migrate/)
    expect(text).toMatch(/Migration failed: migrate broke/)
    for (let i = 0; i < 2000; i++) state.appendRunLog("x".repeat(100))
    expect(statSync(path).size).toBeLessThanOrEqual(64 * 1024)
    expect(readFileSync(path, "utf8").split("\n")[0]).toMatch(/^\S+ x+$/)
  })

  it("reads command output line by line as it comes", async () => {
    const lines: string[] = []
    const result = await exec(
      process.execPath,
      [
        "-e",
        "console.log('ledger 1/2 migrated');setTimeout(()=>console.error('ledger 2/2 migrated'),50)",
      ],
      { onLine: (line) => lines.push(line), env: { PATH: "/usr/bin:/bin" } }
    )
    expect(result.code).toBe(0)
    expect(lines).toEqual(["ledger 1/2 migrated", "ledger 2/2 migrated"])
  })

  it("gives every install by hand a backup name of its own", async () => {
    const names: string[] = []
    const { driver } = fakeDriver()
    const updater = make({
      ...driver,
      backup: async (run) => {
        names.push(backupName(run.journal))
        return "/data/backups/x"
      },
    })
    await updater.applyLocal("/tmp/release", "1.5.0")
    await updater.applyLocal("/tmp/release", "1.5.0")
    expect(names).toHaveLength(2)
    expect(names[0]).not.toBe(names[1])
  })

  it("keeps error text to one plain line", () => {
    expect(plainError(new Error("a\n  b\tc"))).toBe("a b c")
    expect(plainError(new Error("x".repeat(900)))).toHaveLength(500)
  })
})
