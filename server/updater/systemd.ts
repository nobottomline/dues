import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
} from "node:fs/promises"
import { join, resolve } from "node:path"
import { pipeline } from "node:stream/promises"
import { createGunzip } from "node:zlib"
import {
  compareVersions,
  parseVersion,
  UPDATE_FAILED_MARKER,
  type Release,
  type ReleaseTarget,
} from "../../shared/update"
import { StepRefused, Unavailable } from "./errors"
import {
  checkDataSettled,
  checkDiskSpace,
  whileInUse,
  withRetries,
} from "./preflight"
import { Refusal } from "./request"
import {
  backupName,
  failedMarker,
  type Driver,
  type Log,
  type RunContext,
} from "./run"
import { extractTar } from "./tar"

/**
 * The systemd driver, for the layout deploy/install.sh makes:
 *
 *   <root>/node                  Node.js
 *   <root>/releases/<version>    one directory per release, root-owned
 *   <root>/app -> releases/...   the active one, run by dues.service
 *   <root>/updater -> releases/… the release whose updater runs the units:
 *                                the last one that passed, so recovery
 *                                never runs code an update has not proven
 *   /etc/dues/dues.env           the server's environment
 *
 * It runs as root (dues-update.service), and every data step (backup,
 * migrate, restore) as the service user with the server's environment.
 */

export type ExecResult = { code: number; stdout: string; stderr: string }
export type Exec = (
  command: string,
  args: string[],
  options?: {
    cwd?: string
    env?: Record<string, string>
    uid?: number
    gid?: number
    timeoutMs?: number
    /** Every complete line of either output, as it comes. */
    onLine?: (line: string) => void
  }
) => Promise<ExecResult>

/**
 * Runs a command, never through a shell, and keeps the last 4 MB of each
 * output: its last lines are what count.
 */
export const exec: Exec = (command, args, options = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? { PATH: "/usr/sbin:/usr/bin:/sbin:/bin" },
      uid: options.uid,
      gid: options.gid,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: options.timeoutMs ?? 60_000,
      killSignal: "SIGTERM",
    })
    const out: Buffer[] = []
    const err: Buffer[] = []
    const keep = (parts: Buffer[]) => {
      let size = 0
      let partial = ""
      return (chunk: Buffer) => {
        if (options.onLine) {
          const lines = (partial + chunk.toString("utf8")).split("\n")
          partial = lines.pop() ?? ""
          for (const line of lines) if (line.trim()) options.onLine(line)
        }
        parts.push(chunk)
        size += chunk.length
        while (size - parts[0].length >= 4 * 1024 * 1024)
          size -= parts.shift()!.length
      }
    }
    child.stdout.on("data", keep(out))
    child.stderr.on("data", keep(err))
    child.on("error", reject)
    child.on("close", (code, signal) =>
      resolve({
        code: code ?? (signal ? 128 : 1),
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      })
    )
  })

/** `KEY=value` lines as systemd's EnvironmentFile= reads them (the plain cases). */
export function parseEnvFile(text: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (!line || line.startsWith("#") || line.startsWith(";")) continue
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    let value = line.slice(eq + 1).trim()
    if (
      value.length >= 2 &&
      (value[0] === '"' || value[0] === "'") &&
      value.at(-1) === value[0]
    )
      value = value.slice(1, -1)
    env[key] = value
  }
  return env
}

export function currentTarget(): ReleaseTarget | null {
  if (process.platform !== "linux") return null
  if (process.arch === "x64") return "linux-x64"
  if (process.arch === "arm64") return "linux-arm64"
  return null
}

export type SystemdPaths = {
  /** `/opt/dues` */
  root: string
  /** `/etc/dues/dues.env` */
  envFile: string
  /** `dues.service` */
  service: string
  /** `dues` */
  user: string
  /** `dues-backup.timer`: paused while an update runs. */
  backupTimer?: string
  /** `dues-backup.service` */
  backupService?: string
}

export type SystemdTimings = {
  healthTimeoutMs: number
  settleMs: number
  pollMs: number
  settlePollMs: number
  sleep: (ms: number) => Promise<void>
}

const DEFAULT_TIMINGS: SystemdTimings = {
  healthTimeoutMs: 120_000,
  settleMs: 8_000,
  pollMs: 250,
  settlePollMs: 1_000,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** Releases kept on disk, the active one included. */
const KEEP_RELEASES = 3
/**
 * One data step at most. With the download's three attempts of 20 minutes,
 * a backup, a migration and a restore stay under dues-update.service's
 * TimeoutStartSec=5h.
 */
const CLI_TIMEOUT_MS = 60 * 60_000
const DOWNLOAD_TIMEOUT_MS = 20 * 60_000
const MAX_REDIRECTS = 5

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

export class SystemdDriver implements Driver {
  readonly kind = "systemd" as const
  readonly system = "systemd"
  readonly retryLater =
    "it tries again the next time the server starts or an update is requested"

  constructor(
    private readonly paths: SystemdPaths,
    private readonly deps: {
      log: Log
      exec?: Exec
      fetch?: typeof fetch
      target?: ReleaseTarget | null
      timings?: SystemdTimings
      /**
       * At boot, before dues.service (dues-update-recover.service): the
       * server is not running and starts once this exits, so a rollback
       * neither stops nor starts it (a start from here would wait on the
       * boot's own start job, which waits on this).
       */
      boot?: boolean
    }
  ) {}

  private get timings() {
    return this.deps.timings ?? DEFAULT_TIMINGS
  }

  private run(...args: Parameters<Exec>) {
    return (this.deps.exec ?? exec)(...args)
  }

  private get releasesDir() {
    return join(this.paths.root, "releases")
  }

  private get appLink() {
    return join(this.paths.root, "app")
  }

  private get updaterLink() {
    return join(this.paths.root, "updater")
  }

  async serverEnv(): Promise<Record<string, string>> {
    return parseEnvFile(await readFile(this.paths.envFile, "utf8"))
  }

  /** Where the server keeps its data, as dues.service is told. */
  async dataDir(): Promise<string> {
    return (await this.serverEnv()).DUES_DATA_DIR || "/var/lib/dues"
  }

  async runningVersion(): Promise<string> {
    const json = JSON.parse(
      await readFile(join(this.appLink, "package.json"), "utf8")
    ) as { version?: unknown }
    if (typeof json.version !== "string" || !parseVersion(json.version))
      throw new Error("The active release does not say which version it is")
    return json.version
  }

  async check(release: Release | null) {
    const dataDir = await this.dataDir()
    checkDataSettled(dataDir)
    if (!release) {
      // `systemd-local`: the release is already on this disk.
      checkDiskSpace(dataDir)
      return
    }
    const target =
      this.deps.target === undefined ? currentTarget() : this.deps.target
    const artifact = target ? release.tarballs[target] : undefined
    if (!artifact)
      throw new Refusal(
        `${release.version} has no release for this server (${target ?? `${process.platform}-${process.arch}`})`
      )
    // The tarball, unpacked beside it (a release is about four times its
    // archive), and the margin a rollback needs.
    checkDiskSpace(dataDir, [
      {
        path: this.paths.root,
        bytes: artifact.size * 5 + 64 * 1024 * 1024,
        what: "the new release",
      },
    ])
  }

  private staging(run: RunContext) {
    return join(this.paths.root, "staging", run.journal.id)
  }

  /** Remembers where things stood before anything changes. */
  private async remember(run: RunContext) {
    const d = run.journal.driver
    if (d.previous) return
    const previous = await this.activeTarget()
    if (!previous) throw new Error(`${this.appLink} is not a link to a release`)
    d.previous = previous
    d.release = join(this.releasesDir, run.journal.to)
    run.save()
  }

  async download(run: RunContext) {
    await this.remember(run)
    const staging = this.staging(run)
    await rm(staging, { recursive: true, force: true })
    await mkdir(staging, { recursive: true, mode: 0o700 })
    const unpacked = join(staging, "release")
    await mkdir(unpacked, { mode: 0o755 })
    const source = str(run.journal.driver.source)
    if (source) {
      // `systemd-local`: a release an operator unpacked and handed over.
      await copyTree(source, unpacked)
    } else {
      const target =
        this.deps.target === undefined ? currentTarget() : this.deps.target
      const artifact = target
        ? run.journal.release?.tarballs[target]
        : undefined
      if (!artifact) throw new Error("no release for this server")
      const file = join(staging, "release.tar.gz")
      await withRetries(
        () =>
          this.fetchVerified(
            artifact.url,
            artifact.sha256,
            artifact.size,
            file
          ),
        { sleep: this.timings.sleep, log: run.log, what: "The download" }
      )
      // Releases hold `dues-<version>/…`: exactly that one directory.
      await extractTar(createReadStream(file).pipe(createGunzip()), unpacked, {
        limits: { maxBytes: 2 * 1024 ** 3, maxEntries: 50_000 },
        root: `dues-${run.journal.to}`,
      })
      await rm(file, { force: true })
    }
    let version: unknown
    try {
      version = JSON.parse(
        await readFile(join(unpacked, "package.json"), "utf8")
      ).version
      await lstat(join(unpacked, "server", "index.mjs"))
      await lstat(join(unpacked, "server", "cli.mjs"))
    } catch {
      throw new Error("the release does not hold a Dues server")
    }
    if (version !== run.journal.to)
      throw new Error(
        `the release is ${String(version)}, not ${run.journal.to}`
      )
    await chmod(unpacked, 0o755)
    const final = str(run.journal.driver.release)!
    if ((await this.activeTarget()) === final)
      throw new Error(`${run.journal.to} is already the active release`)
    await rm(final, { recursive: true, force: true })
    await mkdir(this.releasesDir, { recursive: true, mode: 0o755 })
    // Whatever the umask: the service user reads the releases.
    await chmod(this.releasesDir, 0o755)
    await rename(unpacked, final)
    run.journal.driver.installed = true
    run.save()
  }

  private async fetchVerified(
    url: string,
    sha256: string,
    size: number,
    file: string
  ) {
    const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
    // Redirects are followed by hand so every hop stays on https: GitHub
    // sends a release asset through two of them.
    let address = new URL(url)
    let response: Response
    for (let hop = 0; ; hop++) {
      if (address.protocol !== "https:")
        throw new Error("the download left https")
      response = await (this.deps.fetch ?? fetch)(address, {
        redirect: "manual",
        headers: { "user-agent": "Dues" },
        signal,
      })
      const location = response.headers.get("location")
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel()
        if (hop >= MAX_REDIRECTS) throw new Error("too many redirects")
        address = new URL(location, address)
        continue
      }
      break
    }
    if (!response.ok || !response.body)
      throw new Error(`the download answered ${response.status}`)
    const declared = Number(response.headers.get("content-length") ?? NaN)
    if (Number.isFinite(declared) && declared !== size)
      throw new Error("the download is not the size the release names")
    const hash = createHash("sha256")
    let received = 0
    const out = createWriteStream(file, { mode: 0o600 })
    await pipeline(
      response.body as unknown as AsyncIterable<Uint8Array>,
      async function* (source: AsyncIterable<Uint8Array>) {
        for await (const chunk of source) {
          received += chunk.length
          if (received > size)
            throw new Error("the download is larger than the release names")
          hash.update(chunk)
          yield chunk
        }
      },
      out
    )
    if (received !== size)
      throw new Error("the download is not the size the release names")
    if (hash.digest("hex") !== sha256)
      throw new Error("the download does not match the release's checksum")
  }

  /** The release `app` points at, as an absolute path. */
  private async activeTarget(): Promise<string | null> {
    try {
      return resolve(this.paths.root, await readlink(this.appLink))
    } catch {
      return null
    }
  }

  private async systemctl(...args: string[]) {
    let result: Awaited<ReturnType<Exec>>
    try {
      result = await this.run("systemctl", args, { timeoutMs: 120_000 })
    } catch (error) {
      throw new Unavailable(
        `systemctl ${args.join(" ")}: ${(error as Error).message}`,
        {
          cause: error,
        }
      )
    }
    // systemd not answering (or a job that timed out) may pass; a
    // rollback waits for it.
    if (result.code !== 0)
      throw new Unavailable(
        `systemctl ${args.join(" ")}: ${result.stderr.trim() || `exit code ${result.code}`}`
      )
    return result.stdout
  }

  private get backupTimer() {
    return this.paths.backupTimer ?? "dues-backup.timer"
  }

  /**
   * Pauses the daily backup (its timer and a run in progress) so it does
   * not take the data from under the update; it resumes after.
   */
  private async pauseBackups(run: RunContext) {
    const d = run.journal.driver
    if (d.backupTimer === undefined) {
      // Enabled, not merely active: a timer an earlier run could not start
      // again is still one the operator wants, and is resumed after this.
      const state = await this.run("systemctl", [
        "is-enabled",
        this.backupTimer,
      ])
      // `enabled-runtime` too (enabled until the next boot); `linked` only
      // says where the unit file lives, not that it is on.
      d.backupTimer = ["enabled", "enabled-runtime"].includes(
        state.stdout.trim()
      )
      run.save()
    }
    if (!d.backupTimer) return
    await this.systemctl(
      "stop",
      this.backupTimer,
      this.paths.backupService ?? "dues-backup.service"
    )
  }

  /**
   * Starts the backup timer again if the run had paused it. Without waiting
   * for the job, so it is safe from inside a start of dues.service too
   * (recovery runs before every one, not only at boot).
   */
  private async resumeBackups(run: RunContext) {
    if (run.journal.driver.backupTimer)
      await this.systemctl("start", "--no-block", this.backupTimer)
  }

  async stop(run: RunContext) {
    await this.pauseBackups(run)
    run.journal.driver.stopped = true
    run.save()
    await this.systemctl("stop", this.paths.service)
  }

  /** The service user's uid and gid. */
  async account(): Promise<{ uid: number; gid: number }> {
    const uid = await this.run("id", ["-u", this.paths.user])
    const gid = await this.run("id", ["-g", this.paths.user])
    const u = Number(uid.stdout.trim())
    const g = Number(gid.stdout.trim())
    if (
      uid.code !== 0 ||
      gid.code !== 0 ||
      !Number.isInteger(u) ||
      !Number.isInteger(g)
    )
      throw new Error(`there is no user ${this.paths.user}`)
    if (u === 0) throw new Error(`${this.paths.user} must not be root`)
    return { uid: u, gid: g }
  }

  /** `node server/cli.mjs …` of a release, as the service user. */
  private cli(release: string, args: string[], run: RunContext) {
    return whileInUse(() => this.cliOnce(release, args, run), {
      sleep: this.timings.sleep,
      log: run.log,
    })
  }

  private async cliOnce(release: string, args: string[], run: RunContext) {
    const env = {
      PATH: "/usr/bin:/bin",
      ...(await this.serverEnv()),
      NODE_ENV: "production",
    }
    const result = await this.run(
      join(this.paths.root, "node", "bin", "node"),
      [join(release, "server", "cli.mjs"), ...args],
      {
        cwd: release,
        env,
        ...(await this.account()),
        timeoutMs: CLI_TIMEOUT_MS,
        // As it comes: `journalctl -f` follows a long migration.
        onLine: (line) => run.log(`${args[0]}: ${line}`),
      }
    )
    if (result.code !== 0)
      throw new StepRefused(
        result.stderr.trim().split("\n").at(-1) ||
          result.stdout.trim().split("\n").at(-1) ||
          `exit code ${result.code}`
      )
    return result.stdout
  }

  /**
   * The release whose CLI backs up and restores. The previous one's, as a
   * rule: it knows its own data. A release from before in-app updates has
   * no `backup --offline --name` or `restore`; then the new release's CLI
   * does both, which only copies files and migrates nothing.
   */
  private async dataRelease(run: RunContext): Promise<string> {
    const d = run.journal.driver
    if (str(d.dataRelease)) return str(d.dataRelease)!
    const previous = str(d.previous)!
    let cli = ""
    try {
      cli = await readFile(join(previous, "server", "cli.mjs"), "utf8")
    } catch {
      // No CLI there at all: the new one it is.
    }
    const capable =
      /["'`]--offline["'`]/.test(cli) && /["'`]restore["'`]/.test(cli)
    d.dataRelease = capable ? previous : str(d.release)!
    if (!capable)
      run.log(
        "the running release has no backup --offline or restore; the new release's CLI takes the backup"
      )
    run.save()
    return str(d.dataRelease)!
  }

  async backup(run: RunContext): Promise<string> {
    const stdout = await this.cli(
      await this.dataRelease(run),
      // Offline: the server is stopped, so the CLI may copy the files whole.
      ["backup", "--offline", "--name", backupName(run.journal)],
      run
    )
    const dir = stdout.trim().split("\n").at(-1)?.trim() ?? ""
    if (!dir.startsWith("/"))
      throw new Error("the backup did not say where it went")
    return dir
  }

  async migrate(run: RunContext) {
    run.journal.driver.dataTouched = true
    run.save()
    await this.cli(str(run.journal.driver.release)!, ["migrate"], run)
  }

  /** Points a link at a release in one rename, so it is never missing. */
  private async point(target: string, link = this.appLink) {
    const temp = `${link}.new`
    await rm(temp, { force: true })
    await symlink(target, temp)
    await rename(temp, link)
  }

  async start(run: RunContext) {
    run.journal.driver.switched = true
    run.save()
    await this.point(str(run.journal.driver.release)!)
    await this.systemctl("start", this.paths.service)
  }

  private async serviceState() {
    const out = await this.systemctl(
      "show",
      this.paths.service,
      "--property=ActiveState,MainPID,NRestarts"
    )
    const props = parseEnvFile(out)
    return {
      active: props.ActiveState === "active",
      pid: props.MainPID ?? "",
      restarts: props.NRestarts ?? "",
    }
  }

  /**
   * 0 healthy, 3 wrong version, 1 not answering (yet). The server shows its
   * version only to a request from its own machine (loopback peer and
   * Host, no proxy headers): asked over loopback when it listens there.
   * Bound to one other address, it is asked `/api/build` instead, whose
   * build id must be the one in `release`'s `web/build.json`. `loose`
   * accepts an answer without a version or build: the previous version
   * after a rollback may predate it.
   */
  private async probe(
    version: string,
    loose: boolean,
    release: string | null
  ): Promise<number> {
    const env = await this.serverEnv()
    const host = (env.DUES_HOST || "").replace(/^\[|\]$/g, "")
    const port = env.DUES_PORT || "8790"
    // Rewritten only when the server listens on every address; a
    // loopback name or address of its own is asked as it is.
    const loopback =
      !host || host === "0.0.0.0"
        ? "127.0.0.1"
        : host === "::" || host === "::1"
          ? "[::1]"
          : host === "localhost" || host.startsWith("127.")
            ? host
            : null
    const ask = async (url: string) => {
      const response = await (this.deps.fetch ?? fetch)(url, {
        signal: AbortSignal.timeout(4000),
        redirect: "error",
      })
      if (!response.ok) return null
      return (await response.json().catch(() => ({}))) as Record<
        string,
        unknown
      >
    }
    try {
      if (loopback) {
        const body = await ask(`http://${loopback}:${port}/api/health?detail=1`)
        if (!body) return 1
        return body.version === version || (loose && body.version === undefined)
          ? 0
          : 3
      }
      const body = await ask(
        `http://${host.includes(":") ? `[${host}]` : host}:${port}/api/build`
      )
      if (!body) return 1
      if (loose) return 0
      const mine = release ? await readBuild(release) : null
      return mine && body.build === mine ? 0 : 3
    } catch {
      return 1
    }
  }

  private async waitHealthy(
    version: string,
    release: string | null,
    loose = false
  ) {
    const { healthTimeoutMs, settleMs, pollMs, settlePollMs, sleep } =
      this.timings
    const deadline = Date.now() + healthTimeoutMs
    let first: Awaited<ReturnType<SystemdDriver["serviceState"]>>
    for (;;) {
      first = await this.serviceState()
      const code = first.active ? await this.probe(version, loose, release) : 1
      if (code === 3)
        throw new Error(`the server does not report version ${version}`)
      if (code === 0) break
      if (Date.now() > deadline)
        throw new Error("the server did not answer in time")
      await sleep(pollMs)
    }
    for (let waited = 0; waited < settleMs; waited += settlePollMs) {
      await sleep(settlePollMs)
      const later = await this.serviceState()
      if (
        !later.active ||
        later.pid !== first.pid ||
        later.restarts !== first.restarts
      )
        throw new Error("the server restarted after it first answered")
    }
    if ((await this.probe(version, loose, release)) !== 0)
      throw new Error("the server stopped answering")
  }

  async health(run: RunContext) {
    await this.waitHealthy(run.journal.to, str(run.journal.driver.release))
  }

  async commit(run: RunContext) {
    // The release passed: from now on its updater runs the units.
    await this.point(str(run.journal.driver.release)!, this.updaterLink)
    await this.resumeBackups(run)
    await rm(this.staging(run), { recursive: true, force: true })
    await this.prune()
  }

  /**
   * Keeps the newest releases (the active one always). Only directories
   * named as versions are touched: anything else there is the operator's.
   */
  async prune() {
    const active = await this.activeTarget()
    let updater: string | null = null
    try {
      updater = resolve(this.paths.root, await readlink(this.updaterLink))
    } catch {
      // No updater link: an install from before it.
    }
    const names = (await readdir(this.releasesDir)).filter(
      (n) => parseVersion(n) !== null
    )
    names.sort((a, b) => compareVersions(b, a))
    let kept = names.filter((n) => join(this.releasesDir, n) === active).length
    for (const name of names) {
      const dir = join(this.releasesDir, name)
      if (dir === active || dir === updater) continue
      if (kept < KEEP_RELEASES) {
        kept++
        continue
      }
      await rm(dir, { recursive: true, force: true })
    }
  }

  async rollback(run: RunContext) {
    const d = run.journal.driver
    const previous = str(d.previous)
    // Nothing had changed before the active release was known.
    if (!previous) return
    const manage = (d.stopped || d.switched) && !this.deps.boot
    if (manage) await this.systemctl("stop", this.paths.service)
    if ((await this.activeTarget()) !== previous) await this.point(previous)
    if (d.dataTouched && !d.restored) {
      const backup = run.journal.backup
      if (!backup) throw new Error("no backup to restore the data from")
      const stdout = await this.cli(
        str(d.dataRelease) ?? previous,
        ["restore", backup, "--yes"],
        run
      )
      run.journal.replaced = stdout.trim().split("\n").at(-1)?.trim() || null
      d.restored = true
      run.save()
    }
    if (manage) {
      await this.systemctl("start", this.paths.service)
      await this.waitHealthy(run.journal.from, previous, true)
    }
    // The data and release are back; a timer that will not start is for
    // the log, not a reason to roll back again.
    await this.resumeBackups(run).catch((error: Error) =>
      run.log(`could not start ${this.backupTimer} again: ${error.message}`)
    )
    const release = str(d.release)
    if (d.installed && release && release !== previous)
      await rm(release, { recursive: true, force: true })
    await rm(this.staging(run), { recursive: true, force: true })
  }

  /** What a person does about a tidy-up the updater gave up on. */
  tidyHelp(run: RunContext): string {
    const release = str(run.journal.driver.release) ?? "the new release"
    return `Run "systemctl start ${this.backupTimer}" and point ${this.updaterLink} at ${release} ("ln -sfn ${release} ${this.updaterLink}")`
  }

  /**
   * After a run ended `failed`: the daily backup timer runs again (with
   * `.update-failed` there its backup refuses to open the data, which is
   * right; once a person has restored, it works again without anyone
   * having to remember the timer), and the new release and the staging
   * directory go, unless the new release is still the active one.
   */
  async afterFailure(run: RunContext) {
    await this.resumeBackups(run).catch((error: Error) =>
      run.log(`could not start ${this.backupTimer} again: ${error.message}`)
    )
    const release = str(run.journal.driver.release)
    if (
      run.journal.driver.installed &&
      release &&
      !this.keepsNewRelease(run) &&
      (await this.activeTarget()) !== release
    )
      await rm(release, { recursive: true, force: true })
    await rm(this.staging(run), { recursive: true, force: true })
  }

  /**
   * The data was migrated and not restored: the new release is the other
   * way out (running it on the migrated data), so it stays.
   */
  private keepsNewRelease(run: RunContext): boolean {
    const d = run.journal.driver
    return !!(d.installed && d.dataTouched && !d.restored && str(d.release))
  }

  failureHelp(run: RunContext): string | null {
    return this.keepsNewRelease(run)
      ? `The new release stays in ${str(run.journal.driver.release)}: pointing ${this.appLink} at it runs ${run.journal.to} on the migrated data instead`
      : null
  }

  /**
   * Leaves `.update-failed` in the data directory, as the service user (the
   * directory is theirs, and root here may not write into it).
   */
  async markFailed(run: RunContext, message: string) {
    const release = str(run.journal.driver.previous)
    if (!release) return
    const path = join(await this.dataDir(), UPDATE_FAILED_MARKER)
    const result = await this.run(
      join(this.paths.root, "node", "bin", "node"),
      [
        "-e",
        "require('fs').writeFileSync(process.argv[1],process.argv[2],{mode:0o600})",
        path,
        failedMarker(run.journal, message),
      ],
      { cwd: release, ...(await this.account()), timeoutMs: 60_000 }
    )
    if (result.code !== 0)
      throw new Error(result.stderr.trim() || `exit code ${result.code}`)
  }
}

/** A release's build id, from its `web/build.json`. */
async function readBuild(release: string): Promise<string | null> {
  try {
    const { build } = JSON.parse(
      await readFile(join(release, "web", "build.json"), "utf8")
    ) as { build?: unknown }
    return typeof build === "string" ? build : null
  } catch {
    return null
  }
}

/**
 * Copies a release an operator unpacked, refusing anything but plain files
 * and directories, with the same modes an extracted tarball gets.
 */
export async function copyTree(from: string, to: string) {
  for (const name of await readdir(from)) {
    const source = join(from, name)
    const target = join(to, name)
    const info = await lstat(source)
    if (info.isDirectory()) {
      await mkdir(target, { mode: 0o755 })
      await chmod(target, 0o755)
      await copyTree(source, target)
    } else if (info.isFile()) {
      await copyFile(source, target)
      await chmod(target, info.mode & 0o111 ? 0o755 : 0o644)
    } else {
      throw new Error(`the release holds something other than files: ${name}`)
    }
  }
}
