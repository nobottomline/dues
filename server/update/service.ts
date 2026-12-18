import { randomUUID } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import { readFile, stat } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  compareVersions,
  parseVersion,
  UPDATE_PROTOCOL,
  type InstallKind,
  type Release,
  type UpdateAnswer,
  type SignedRelease,
  type UpdateOverview,
  type UpdateRequest,
  type UpdateRun,
  type UpdaterInfo,
} from "../../shared/update"
import { logger } from "../logger"
import { verifyRelease } from "./release"

/** The first check waits this long after start, the rest a day apart. */
const FIRST_CHECK_MS = 10 * 60_000
const CHECK_EVERY_MS = 24 * 3_600_000
const CHECK_JITTER_MS = 2 * 3_600_000
/** A check by hand at most this often (an admin pressing Check now). */
const MANUAL_CHECK_MS = 30_000
const FETCH_TIMEOUT_MS = 15_000
const MAX_RELEASE_BYTES = 256 * 1024
const MAX_REDIRECTS = 5
/** A Docker sidecar that has not said it is alive for this long is not. */
const SIDECAR_SILENCE_MS = 3 * 60_000
/**
 * A request the updater never answered stops blocking a new one after
 * this long (an updater that was down when it was written).
 */
const REQUEST_EXPIRES_MS = 10 * 60_000
/**
 * A run still "running" with no word from the updater for this long ended
 * without saying so (the updater or the host died). The updater refreshes
 * the run every minute while a step lasts, so five quiet minutes mean it
 * is gone: the run no longer blocks a new request, and the admin is told
 * to look at the server.
 */
const RUN_SILENCE_MS = 5 * 60_000
/** request.json carries the signed release, notes included. */
const MAX_JSON_BYTES = 512 * 1024
/** How long `inProgress()` trusts its last look at the state files. */
const BUSY_FRESH_MS = 2_000

/** What the last check left behind, in `<data>/update/check.json`. */
type CheckRecord = {
  checkedAt: string
  error: "unreachable" | "invalid" | null
  /** The last release that verified, kept across failed checks. */
  release: SignedRelease | null
}

export class UpdateRefused extends Error {
  constructor(
    readonly status: 400 | 409 | 503,
    message: string
  ) {
    super(message)
  }
}

export type UpdateServiceOptions = {
  dataDir: string
  stateDir: string
  url: string
  enabled: boolean
  version: string
  build: string
  commit: string | null
  install?: InstallKind
  /** Major version of the Node running this (systemd installs keep it). */
  nodeMajor?: number
  fetch?: typeof fetch
  now?: () => number
  keys?: Record<string, string>
}

/**
 * Finds out whether a newer release is out and hands an admin's request to
 * the updater. Never installs anything itself: see docs/architecture.md,
 * "Updates".
 */
export class UpdateService {
  private readonly dir: string
  private record: CheckRecord | null
  /** The verified release in `record`, parsed once. */
  private release: Release | null = null
  private checking: Promise<void> | null = null
  private lastManualCheck = 0
  private busy = { at: Number.NEGATIVE_INFINITY, value: false }
  private timer: NodeJS.Timeout | undefined
  private stopped = false
  private readonly now: () => number
  private readonly install: InstallKind

  constructor(private readonly options: UpdateServiceOptions) {
    this.dir = join(options.dataDir, "update")
    this.now = options.now ?? Date.now
    this.install = options.install ?? detectInstall()
    this.record = this.readRecord()
  }

  /** Checks in the background: first after a while, then about daily. */
  start() {
    if (!this.options.enabled) return
    const schedule = (delay: number) => {
      this.timer = setTimeout(() => {
        void this.check().finally(() => {
          if (!this.stopped)
            schedule(CHECK_EVERY_MS + Math.random() * CHECK_JITTER_MS)
        })
      }, delay)
      this.timer.unref()
    }
    schedule(FIRST_CHECK_MS + Math.random() * FIRST_CHECK_MS)
  }

  stop() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
  }

  /** Checks now (an admin's button), throttled; returns when done. */
  async checkNow(): Promise<void> {
    if (!this.options.enabled)
      throw new UpdateRefused(409, "Update checks are turned off")
    if (this.now() - this.lastManualCheck < MANUAL_CHECK_MS) {
      await this.checking
      return
    }
    this.lastManualCheck = this.now()
    await this.check()
  }

  /** One check at a time; a second caller waits for the first. */
  check(): Promise<void> {
    this.checking ??= this.fetchRelease().finally(() => {
      this.checking = null
    })
    return this.checking
  }

  private async fetchRelease() {
    let error: CheckRecord["error"] = null
    let envelope: SignedRelease | null = this.record?.release ?? null
    try {
      const body = await this.download()
      // No file: nothing is on offer, including a release offered before.
      // Deleting the file is how a bad release is withdrawn, and the file
      // is authoritative the other way too: it never offers a version this
      // server already runs, so an older file can hide an update but never
      // cause a downgrade.
      if (body === null) envelope = null
      else {
        try {
          const parsed: unknown = JSON.parse(body)
          verifyRelease(parsed, this.options.keys)
          envelope = parsed as SignedRelease
        } catch (e) {
          error = "invalid"
          logger.warn(
            { url: this.options.url, error: String(e) },
            "release file did not verify"
          )
        }
      }
    } catch (e) {
      error = "unreachable"
      logger.info(
        { url: this.options.url, error: String(e) },
        "could not check for a new release"
      )
    }
    this.record = {
      checkedAt: new Date(this.now()).toISOString(),
      error,
      release: envelope,
    }
    this.release = null
    this.writeJson("check.json", this.record)
  }

  /** The release file's text, or null when there is none yet (404). */
  private async download(): Promise<string | null> {
    let url = new URL(this.options.url)
    if (url.protocol === "file:") {
      const path = fileURLToPath(url)
      const info = await stat(path)
      if (!info.isFile() || info.size > MAX_RELEASE_BYTES)
        throw new Error("Not a release file")
      return readFile(path, "utf8")
    }
    // Redirects are followed by hand so every hop stays on https: GitHub
    // sends the asset through two of them.
    for (let hop = 0; ; hop++) {
      if (url.protocol !== "https:") throw new Error("Not an https address")
      const response = await (this.options.fetch ?? fetch)(url, {
        redirect: "manual",
        // Nothing about this server: no version, no id, no query.
        headers: { "user-agent": "Dues", accept: "application/json, */*" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
      const location = response.headers.get("location")
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel()
        if (hop >= MAX_REDIRECTS) throw new Error("Too many redirects")
        url = new URL(location, url)
        continue
      }
      if (response.status === 404) {
        await response.body?.cancel()
        return null
      }
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error(`HTTP ${response.status}`)
      }
      return readCapped(response)
    }
  }

  /** The verified release on offer, if it is newer than this version. */
  private offered(): Release | null {
    const envelope = this.record?.release
    if (!envelope) return null
    if (!this.release) {
      try {
        this.release = verifyRelease(envelope, this.options.keys)
      } catch {
        return null
      }
    }
    const current = this.options.version
    if (!parseVersion(current)) return null
    return compareVersions(this.release.version, current) > 0
      ? this.release
      : null
  }

  private blocked(release: Release) {
    const { version } = this.options
    if (
      release.minUpgradeFrom &&
      compareVersions(version, release.minUpgradeFrom) < 0
    )
      return "upgrade-path" as const
    // The image carries its own Node; any other install runs the host's.
    if (
      this.install !== "docker" &&
      (this.options.nodeMajor ?? nodeMajor()) < release.minNode
    )
      return "node" as const
    return null
  }

  overview(): UpdateOverview {
    const { version, build, commit, enabled } = this.options
    const release = this.offered()
    const updater = this.updater()
    const run = this.run()
    const request = this.pendingRequest(run)
    return {
      current: { version, build, commit },
      install: updater?.kind ?? this.install,
      check: {
        enabled,
        checkedAt: this.record?.checkedAt ?? null,
        error: this.record?.error ?? null,
      },
      available: release && {
        version: release.version,
        publishedAt: release.publishedAt,
        security: release.security,
        major:
          parseVersion(release.version)![0] > (parseVersion(version)?.[0] ?? 0),
        notes: release.notes,
        notesUrl: release.notesUrl,
        blocked: this.blocked(release),
        minUpgradeFrom: release.minUpgradeFrom,
        minNode: release.minNode,
      },
      updater,
      requested: request && {
        id: request.id,
        to: request.to,
        requestedAt: request.requestedAt,
      },
      run,
      answer: this.answer(run),
    }
  }

  /**
   * Whether an update was asked for or is running. Every API answer says
   * so (app.ts), so open pages can tell a restart for an update from an
   * outage; the files are read at most every two seconds.
   */
  inProgress(): boolean {
    const now = this.now()
    if (now - this.busy.at < BUSY_FRESH_MS) return this.busy.value
    const run = this.run()
    const value = run?.state === "running" || this.pendingRequest(run) !== null
    this.busy = { at: now, value }
    return value
  }

  /** Asks the updater to install `version`. Returns the request id. */
  request(userId: string, version: string): string {
    const release = this.offered()
    if (!release || release.version !== version)
      throw new UpdateRefused(
        409,
        "This version is no longer the one on offer. Check again."
      )
    if (this.blocked(release))
      throw new UpdateRefused(409, "This version cannot be installed from here")
    const updater = this.updater()
    if (!updater || !updater.alive)
      throw new UpdateRefused(503, "The updater is not running on this server")
    const run = this.run()
    if (run?.state === "running")
      throw new UpdateRefused(409, "An update is already in progress")
    if (this.pendingRequest(run))
      throw new UpdateRefused(409, "An update is already in progress")
    const request: UpdateRequest = {
      protocol: UPDATE_PROTOCOL,
      id: randomUUID(),
      from: this.options.version,
      to: release.version,
      requestedAt: new Date(this.now()).toISOString(),
      requestedBy: userId,
      release: this.record!.release!,
    }
    this.writeJson("request.json", request)
    this.busy = { at: this.now(), value: true }
    logger.info(
      { from: request.from, to: request.to, by: userId, id: request.id },
      "update requested"
    )
    return request.id
  }

  /** The updater's latest run, a silent "running" one reported as failed. */
  private run(): UpdateRun | null {
    const run = this.readState<UpdateRun>("status.json")
    if (!run || !isRun(run)) return null
    const updated = Date.parse(run.updatedAt)
    if (
      run.state === "running" &&
      !(Number.isFinite(updated) && this.now() - updated < RUN_SILENCE_MS)
    )
      return {
        ...run,
        state: "failed",
        error:
          run.error ??
          "The updater stopped reporting during the update. Check the server and the backup it made.",
      }
    return run
  }

  /**
   * The updater's answer to the latest request, when status.json shows
   * another run (it went back to an earlier one that was still tidying up
   * or rolling back when this request was refused).
   */
  private answer(
    run: UpdateRun | null
  ): (UpdateAnswer & { to: string }) | null {
    const request = this.readJson<UpdateRequest>(join(this.dir, "request.json"))
    if (!request || typeof request.id !== "string" || run?.id === request.id)
      return null
    const answered = this.readState<unknown>("answered.json")
    if (!Array.isArray(answered)) return null
    const found = (answered as Partial<UpdateAnswer>[]).findLast(
      (entry) => entry?.id === request.id
    )
    const state = found?.state as string | undefined
    return found && state && state !== "running" && RUN_STATES.has(found.state!)
      ? {
          id: request.id,
          to: request.to,
          state: found.state!,
          error: typeof found.error === "string" ? found.error : null,
          at: typeof found.at === "string" ? found.at : "",
        }
      : null
  }

  /** The request the updater has not reported on yet, while it may still. */
  private pendingRequest(run: UpdateRun | null): UpdateRequest | null {
    const request = this.readJson<UpdateRequest>(join(this.dir, "request.json"))
    if (!request || typeof request.id !== "string") return null
    if (run?.id === request.id) return null
    // Answered already, though status.json has since gone back to an
    // earlier run.
    if (this.answer(run)) return null
    const at = Date.parse(request.requestedAt)
    if (!Number.isFinite(at) || this.now() - at > REQUEST_EXPIRES_MS)
      return null
    return request
  }

  private updater(): UpdateOverview["updater"] {
    const info = this.readState<UpdaterInfo>("updater.json")
    if (
      !info ||
      info.protocol !== UPDATE_PROTOCOL ||
      (info.kind !== "docker" && info.kind !== "systemd") ||
      typeof info.version !== "string"
    )
      return null
    const seen = Date.parse(info.seenAt)
    // A systemd updater runs only when asked; a sidecar reports each minute.
    const alive =
      info.kind === "systemd" ||
      (Number.isFinite(seen) && this.now() - seen < SIDECAR_SILENCE_MS)
    return { kind: info.kind, version: info.version, alive }
  }

  private readRecord(): CheckRecord | null {
    const record = this.readJson<CheckRecord>(join(this.dir, "check.json"))
    return record && typeof record.checkedAt === "string" ? record : null
  }

  private readState<T>(name: string): T | null {
    return this.readJson<T>(join(this.options.stateDir, name))
  }

  private readJson<T>(path: string): T | null {
    try {
      const text = readFileSync(path, "utf8")
      if (text.length > MAX_JSON_BYTES) return null
      const value: unknown = JSON.parse(text)
      return value && typeof value === "object" ? (value as T) : null
    } catch {
      return null
    }
  }

  /** Written aside and renamed in: a reader never sees half a file. */
  private writeJson(name: string, value: unknown) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const path = join(this.dir, name)
    const temp = `${path}.${process.pid}.tmp`
    writeFileSync(temp, JSON.stringify(value), { mode: 0o600 })
    renameSync(temp, path)
  }
}

/** A body read up to the size any release file could have. */
async function readCapped(response: Response): Promise<string> {
  const length = Number(response.headers.get("content-length") ?? 0)
  if (length > MAX_RELEASE_BYTES) {
    await response.body?.cancel()
    throw new Error("Response too large")
  }
  const reader = response.body?.getReader()
  if (!reader) return ""
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_RELEASE_BYTES) {
      await reader.cancel()
      throw new Error("Response too large")
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString("utf8")
}

const RUN_STATES = new Set<UpdateRun["state"]>([
  "running",
  "done",
  "refused",
  "rolled_back",
  "failed",
])

function isRun(value: UpdateRun): boolean {
  return (
    value.protocol === UPDATE_PROTOCOL &&
    typeof value.id === "string" &&
    typeof value.to === "string" &&
    typeof value.from === "string" &&
    RUN_STATES.has(value.state)
  )
}

function nodeMajor() {
  return Number(process.versions.node.split(".")[0])
}

/**
 * The layout deploy/install.sh makes (`<root>/releases/<version>` with
 * `<root>/app` beside it), else a container (Docker's or Podman's marker
 * file); anything else updates by hand. The layout is checked first: a
 * systemd host can itself run in a container. An updater that reports in
 * overrides both (see overview()).
 */
function detectInstall(): InstallKind {
  try {
    const root = realpathSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "..")
    )
    const releases = dirname(root)
    if (
      basename(releases) === "releases" &&
      existsSync(join(dirname(releases), "app"))
    )
      return "systemd"
  } catch {
    // Unknown layout.
  }
  if (existsSync("/.dockerenv") || existsSync("/run/.containerenv"))
    return "docker"
  return "other"
}
