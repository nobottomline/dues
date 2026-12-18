/**
 * The updater: the only part of Dues that installs a new version. The app
 * writes `<data>/update/request.json`; this process verifies it, installs
 * and reports in DUES_UPDATE_STATE_DIR. docs/architecture.md, "Updates".
 *
 *   updater.mjs docker              the Compose sidecar (runs until stopped)
 *   updater.mjs systemd             one pass, from dues-update.service (root)
 *   updater.mjs systemd-recover     before dues.service starts: ends a run a
 *                                   crash or power cut interrupted
 *   updater.mjs systemd-recover --live
 *                                   the same after dues-update.service died
 *   updater.mjs systemd-local <dir> installs an unpacked release over the
 *                                   active one (deploy/install.sh, root)
 *   updater.mjs register-systemd    announces the systemd updater to the app
 *
 * It must not import server/env.ts: that creates the data directory, which
 * the sidecar only reads and which root must not create.
 */
import { readFileSync } from "node:fs"
import { hostname } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { UpdateState } from "../shared/update"
import { DockerApi } from "./updater/docker-api"
import { DockerDriver } from "./updater/docker"
import { recoverBeforeStart } from "./updater/recover"
import { sidecarLoop } from "./updater/sidecar"
import { readRequestFile, Refusal } from "./updater/request"
import { plainError, Updater, type Log } from "./updater/run"
import { StateDir } from "./updater/state"
import { SystemdDriver, type SystemdPaths } from "./updater/systemd"

const log: Log = (message) =>
  console.log(`${new Date().toISOString()} ${message}`)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The version of this code: package.json beside `server/`. */
function ownVersion(): string {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
  try {
    const { version } = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8")
    )
    return typeof version === "string" ? version : "0.0.0"
  } catch {
    return "0.0.0"
  }
}

const stateDir = new StateDir(
  resolve(process.env.DUES_UPDATE_STATE_DIR || "/var/lib/dues-update")
)

function dockerSocket(): string {
  const host = process.env.DOCKER_HOST
  if (host?.startsWith("unix://")) return host.slice("unix://".length)
  return "/var/run/docker.sock"
}

async function docker() {
  const version = ownVersion()
  const dataDir = resolve(process.env.DUES_DATA_DIR || "/data")
  const api = new DockerApi(dockerSocket())
  const driver = new DockerDriver(api, {
    self: hostname(),
    project: process.env.DUES_UPDATER_PROJECT || undefined,
    service: process.env.DUES_UPDATER_SERVICE || "dues",
    log,
    dataDir,
  })
  const updater = new Updater(stateDir, driver, { log })
  const requestPath = join(dataDir, "update", "request.json")
  stateDir.ensure()
  for (;;) {
    try {
      // Only the API here: mid-update there may be no app container to
      // find, and recovery below is what puts it back.
      log(`Docker API ${await api.negotiate()}`)
      // An updater a newer one replaced waits here to be removed.
      if (await driver.settleHandover()) break
      log("the updater of the new version runs; waiting to be removed")
    } catch (error) {
      log(`waiting for Docker: ${plainError(error)}`)
    }
    await sleep(15_000)
  }
  const lock = async () => {
    for (;;) {
      const unlock = stateDir.lock()
      if (unlock) return unlock
      log("another updater holds the lock; waiting")
      await sleep(10_000)
    }
  }
  let unlock = await lock()
  let beating = true
  const heartbeat = () => {
    if (!beating) return
    try {
      stateDir.writeInfo({
        kind: "docker",
        version,
        seenAt: new Date().toISOString(),
      })
    } catch (error) {
      log(`cannot write updater.json: ${plainError(error)}`)
    }
  }
  heartbeat()
  setInterval(heartbeat, 60_000)
  await driver
    .removePredecessor()
    .catch((error) =>
      log(`removing the previous updater: ${plainError(error)}`)
    )
  let busy = false
  let stopping = false
  let handedOver = false
  const stop = () => {
    stopping = true
    // Mid-update the run finishes (compose gives the updater 60 s) or, if
    // Docker kills it, resumes on the next start; idle, nothing to wait for.
    if (!busy) {
      if (!handedOver) unlock()
      process.exit(0)
    }
  }
  process.on("SIGTERM", stop)
  process.on("SIGINT", stop)

  /** After a finished update, hands over to an updater of the new image. */
  const handOver = async () => {
    const newImage = driver.updatedImage
    driver.updatedImage = null
    if (!newImage) return
    beating = false
    let tookOver: boolean
    try {
      tookOver = await driver.handOver({
        newImage,
        unlock: () => unlock(),
        tryLock: () => {
          const taken = stateDir.lock()
          if (taken) unlock = taken
          return !!taken
        },
        ready: (since) => {
          const info = stateDir.readInfo()
          return (
            !!info &&
            info.version !== version &&
            Date.parse(info.seenAt) >= since
          )
        },
      })
    } catch (error) {
      // Half handed over: Docker restarts this container, and
      // settleHandover puts it back.
      log(plainError(error))
      process.exit(1)
    }
    if (tookOver) {
      handedOver = true
      busy = false
      // The new updater removes this container. Should it die before it
      // does, restart: settleHandover then takes the name back.
      for (;;) {
        await sleep(5_000)
        const alive = await driver.successorRunning().catch(() => true)
        if (!alive) {
          log("the updater of the new version stopped; taking over again")
          process.exit(1)
        }
      }
    }
    beating = true
    heartbeat()
  }

  /** Runs the updater, and after anything that escaped, its recovery. */
  const guarded = async (
    work: () => Promise<UpdateState | null>
  ): Promise<UpdateState | null | undefined> => {
    busy = true
    let state: UpdateState | null | undefined
    try {
      state = await work()
      if (state === "done") await handOver()
    } catch (error) {
      log(`update: ${plainError(error)}`)
      // A run that died half way (a full disk, say) must not stay
      // `running`: bring it to an end now.
      try {
        if ((await updater.recover()) === "done") await handOver()
      } catch (again) {
        log(`recovery: ${plainError(again)}`)
      }
      await sleep(10_000)
    }
    busy = false
    return state
  }

  await guarded(() => updater.recover())
  log(`watching ${requestPath}`)
  const tick = sidecarLoop({
    updater,
    readRequest: () => readRequestFile(requestPath),
    guarded,
  })
  while (!stopping) {
    await tick()
    await sleep(2_000)
  }
  unlock()
  process.exit(0)
}

function systemdPaths(): SystemdPaths {
  return {
    root: resolve(process.env.DUES_UPDATER_ROOT || "/opt/dues"),
    envFile: resolve(process.env.DUES_UPDATER_ENV_FILE || "/etc/dues/dues.env"),
    service: process.env.DUES_UPDATER_UNIT || "dues.service",
    user: process.env.DUES_UPDATER_USER || "dues",
  }
}

/**
 * Announces the systemd updater. The version is the active release's: the
 * updater that acts on the next request runs from it.
 */
async function registerSystemd() {
  const driver = new SystemdDriver(systemdPaths(), { log })
  const version = await driver.runningVersion().catch(() => ownVersion())
  stateDir.ensure()
  stateDir.writeInfo({
    kind: "systemd",
    version,
    seenAt: new Date().toISOString(),
  })
}

/**
 * Brings an interrupted run to a safe end. At boot (and whenever
 * dues.service starts, which requires it) it runs before the server and
 * never starts it; with `--live` (dues-update.service's ExecStopPost after
 * the updater died) it stops and starts the server as a rollback does.
 * Non-zero, so the server does not start, when the run could not be ended
 * or an earlier update left the data half-migrated.
 */
async function systemdRecover(live: boolean) {
  const driver = new SystemdDriver(systemdPaths(), { log, boot: !live })
  const updater = new Updater(stateDir, driver, { log })
  stateDir.ensure()
  return recoverBeforeStart({
    state: stateDir,
    updater,
    dataDir: await driver.dataDir(),
    log,
  })
}

async function systemd(local?: string) {
  const driver = new SystemdDriver(systemdPaths(), { log })
  const updater = new Updater(stateDir, driver, {
    log,
    nodeMajor: Number(process.versions.node.split(".")[0]),
  })
  stateDir.ensure()
  // Another updater (install.sh's, say) may be at work: wait for it rather
  // than drop a fresh request.
  const unlock = await stateDir.lockWithin(local ? 60_000 : 15 * 60_000)
  if (!unlock) {
    console.error("Another update is running; try again when it has finished")
    return 1
  }
  stateDir.writeHolder()
  try {
    let state = await updater.recover()
    if (local) {
      if (state === "running") return 1
      const source = resolve(local)
      const { version } = JSON.parse(
        readFileSync(join(source, "package.json"), "utf8")
      )
      state = await updater.applyLocal(source, String(version))
      log(`update ${state}`)
      return state === "done" && !updater.pending() ? 0 : 1
    }
    // The path unit does not fire for a request written while this runs:
    // look again until the one there has been seen.
    const path = join(await driver.dataDir(), "update", "request.json")
    const { uid } = await driver.account()
    for (let pass = 0; pass < 5; pass++) {
      const bytes = readRequestFile(path, { uid })
      if (!bytes) break
      state = await updater.handle(bytes)
      if (state === null) break
      if (state === "running") return 1
    }
    // A commit or rollback left waiting: ExecStopPost tries again at once.
    return updater.pending() ? 1 : 0
  } finally {
    await registerSystemd().catch((error) => log(plainError(error)))
    stateDir.clearHolder()
    unlock()
  }
}

async function main() {
  // A dropped SSH session (install.sh) must not end an update half way.
  process.stdout.on("error", () => {})
  process.stderr.on("error", () => {})
  const [command, arg] = process.argv.slice(2)
  if (command === "docker") return docker()
  if (command === "systemd") process.exitCode = await systemd()
  else if (command === "systemd-local" && arg)
    process.exitCode = await systemd(arg)
  else if (command === "systemd-recover")
    process.exitCode = await systemdRecover(arg === "--live")
  else if (command === "register-systemd") await registerSystemd()
  else {
    console.error(
      "Usage: updater.mjs docker | systemd | systemd-recover [--live] | systemd-local <release dir> | register-systemd"
    )
    process.exitCode = 2
  }
}

main().catch((error) => {
  console.error(error instanceof Refusal ? error.message : plainError(error))
  process.exitCode = 1
})
