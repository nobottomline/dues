import {
  appendFileSync,
  chmodSync,
  closeSync,
  constants,
  fchmodSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs"
import { dirname, join } from "node:path"
import Database from "better-sqlite3"
import {
  UPDATE_PROTOCOL,
  type Release,
  type UpdateAnswer,
  type UpdateRun,
  type UpdaterInfo,
  type UpdateStep,
} from "../../shared/update"

/**
 * Writes JSON beside the target and renames it in, so a reader (the app)
 * never sees half a file and a crash leaves either the old or the new one.
 */
export function writeJsonAtomic(path: string, value: unknown, mode: number) {
  const temp = `${path}.${process.pid}.tmp`
  const fd = openSync(
    temp,
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC,
    mode
  )
  try {
    // Explicitly, whatever the umask: the app reads status.json as its
    // own user.
    fchmodSync(fd, mode)
    writeSync(fd, JSON.stringify(value, null, 2) + "\n")
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  renameSync(temp, path)
  // The rename itself reaches the disk only with its directory.
  const dir = openSync(dirname(path), constants.O_RDONLY)
  try {
    fsyncSync(dir)
  } finally {
    closeSync(dir)
  }
}

/** Text written the same way, readable by the app (0644). */
function writeJsonAtomicText(path: string, text: string) {
  const temp = `${path}.${process.pid}.tmp`
  const fd = openSync(
    temp,
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC,
    0o644
  )
  try {
    fchmodSync(fd, 0o644)
    writeSync(fd, text)
  } finally {
    closeSync(fd)
  }
  renameSync(temp, path)
}

const RUN_LOG_MAX = 64 * 1024
const RUN_LOG_KEEP = 48 * 1024

/** A small JSON file, or null when it is missing, too big or not JSON. */
export function readJsonFile(path: string, maxBytes = 1024 * 1024): unknown {
  let text: Buffer
  try {
    text = readFileSync(path)
  } catch {
    return null
  }
  if (text.length > maxBytes) return null
  try {
    return JSON.parse(text.toString("utf8"))
  } catch {
    return null
  }
}

/**
 * What the updater must remember about a run in progress to finish it
 * after a crash: which steps began (and so what a rollback must undo), the
 * backup, and whatever the driver needs (container ids, release paths).
 */
export type Journal = {
  id: string
  from: string
  to: string
  /** Null for `systemd-local`: a release an operator handed over by hand. */
  release: Release | null
  startedAt: string
  reached: UpdateStep[]
  backup: string | null
  /** Where the rollback's restore set the replaced databases aside. */
  replaced?: string | null
  /** Something a person should know about how the run ended. */
  note?: string | null
  /** `done` has been written: retries of the tidy-up never say running. */
  announced?: boolean
  /** Rounds of tidy-up retries given up on so far. */
  tidyRounds?: number
  /** The new version passed its health check: finish forward, not back. */
  healthy: boolean
  /** Set once a rollback starts, so a crash during one resumes it. */
  rollingBack: boolean
  error: string | null
  driver: Record<string, string | boolean | null>
}

const PROCESSED_KEPT = 100

/**
 * The updater's own directory (DUES_UPDATE_STATE_DIR): `status.json` and
 * `updater.json` for the app to read (0644), the run journal, the ids of
 * requests already handled and the lock (0600, the updater's only).
 */
export class StateDir {
  constructor(readonly dir: string) {}

  ensure() {
    mkdirSync(this.dir, { recursive: true, mode: 0o755 })
    // The app reads this directory as another user.
    chmodSync(this.dir, 0o755)
  }

  private path(name: string) {
    return join(this.dir, name)
  }

  /** Starts the run's own log, `last-run.log` (0644, the last run only). */
  startRunLog() {
    writeJsonAtomicText(this.path("last-run.log"), "")
  }

  /**
   * Adds a line to `last-run.log`, keeping its last 48 KB once it passes
   * 64 KB: it outlives the updater container a handover removes.
   */
  appendRunLog(message: string) {
    const path = this.path("last-run.log")
    appendFileSync(path, `${new Date().toISOString()} ${message}\n`, {
      mode: 0o644,
    })
    if (statSync(path).size > RUN_LOG_MAX) {
      const text = readFileSync(path, "utf8")
      const tail = text.slice(-RUN_LOG_KEEP)
      writeJsonAtomicText(path, tail.slice(tail.indexOf("\n") + 1))
    }
  }

  /** Records a request's final answer in answered.json (the last 20). */
  markAnswered(answer: UpdateAnswer) {
    const value = readJsonFile(this.path("answered.json"))
    const list = (Array.isArray(value) ? (value as UpdateAnswer[]) : []).filter(
      (entry) => entry && entry.id !== answer.id
    )
    list.push(answer)
    writeJsonAtomic(this.path("answered.json"), list.slice(-20), 0o644)
  }

  readStatus(): UpdateRun | null {
    return readJsonFile(this.path("status.json")) as UpdateRun | null
  }

  writeStatus(run: UpdateRun) {
    writeJsonAtomic(this.path("status.json"), run, 0o644)
  }

  writeInfo(info: Omit<UpdaterInfo, "protocol">) {
    const value: UpdaterInfo = { protocol: UPDATE_PROTOCOL, ...info }
    writeJsonAtomic(this.path("updater.json"), value, 0o644)
  }

  readInfo(): UpdaterInfo | null {
    return readJsonFile(this.path("updater.json")) as UpdaterInfo | null
  }

  /**
   * Who holds the lock for a run: written by a live updater once it has the
   * lock, so recovery started meanwhile (dues.service pulls it in when the
   * updater starts the server) knows the run is in hands and steps aside.
   */
  writeHolder() {
    writeJsonAtomic(
      this.path("holder.json"),
      { pid: process.pid, at: new Date().toISOString() },
      0o600
    )
  }

  clearHolder() {
    rmSync(this.path("holder.json"), { force: true })
  }

  /** Whether the process named in holder.json is alive. */
  holderAlive(): boolean {
    const holder = readJsonFile(this.path("holder.json")) as {
      pid?: unknown
    } | null
    const pid = holder?.pid
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 1)
      return false
    if (pid === process.pid) return false
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "EPERM"
    }
  }

  readJournal(): Journal | null {
    return readJsonFile(this.path("run.json")) as Journal | null
  }

  writeJournal(journal: Journal) {
    writeJsonAtomic(this.path("run.json"), journal, 0o600)
  }

  clearJournal() {
    rmSync(this.path("run.json"), { force: true })
  }

  processed(): string[] {
    const value = readJsonFile(this.path("processed.json"))
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : []
  }

  /** Remembers a request id so the same request never runs twice. */
  markProcessed(id: string) {
    const ids = this.processed().filter((v) => v !== id)
    ids.push(id)
    writeJsonAtomic(
      this.path("processed.json"),
      ids.slice(-PROCESSED_KEPT),
      0o600
    )
  }

  /**
   * Waits up to `ms` for the lock (see `lock`), or returns null.
   */
  async lockWithin(
    ms: number,
    sleep: (ms: number) => Promise<void> = (wait) =>
      new Promise((resolve) => setTimeout(resolve, wait))
  ): Promise<(() => void) | null> {
    const deadline = Date.now() + ms
    for (;;) {
      const unlock = this.lock()
      if (unlock || Date.now() >= deadline) return unlock
      await sleep(Math.min(1_000, Math.max(0, deadline - Date.now())))
    }
  }

  /**
   * Takes the lock against a second updater on the same state, or returns
   * null while another process holds it. The lock is an exclusive SQLite
   * transaction on a file of its own, as the server's migration lock is:
   * the kernel drops it when the holder exits, crashed or not, so there is
   * never a stale lock to judge.
   */
  lock(): (() => void) | null {
    const path = this.path("lock.db")
    // Root's only: a reader that could open it could also hold a shared
    // lock on it and keep every updater out.
    const fd = openSync(
      path,
      constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW,
      0o600
    )
    try {
      fchmodSync(fd, 0o600)
    } finally {
      closeSync(fd)
    }
    const db = new Database(path)
    try {
      db.pragma("busy_timeout = 0")
      db.exec("begin exclusive")
    } catch {
      db.close()
      return null
    }
    return () => {
      try {
        db.exec("rollback")
      } finally {
        db.close()
      }
    }
  }
}
