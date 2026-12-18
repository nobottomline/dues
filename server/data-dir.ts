/**
 * Who may touch a data directory, and when. Two SQLite locks on small files
 * of their own, which the operating system drops when the holder exits,
 * even after a crash, so there is never a stale lock to judge:
 *
 * - `migrate.lock`, the data lock: held exclusively while a process opens
 *   the directory and migrates it, and for the whole of a restore, an
 *   offline backup or `cli migrate`. Everything that opens the directory
 *   takes it before touching any database file.
 * - `in-use.lock`, the presence lock: every process with the directory open
 *   (the server, any CLI command) holds a shared lock on it until it
 *   closes. A process that needs the directory to itself checks that it can
 *   lock it exclusively, which works whatever state `dues.db` is in.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import Database from "better-sqlite3"
import { UPDATE_FAILED_MARKER } from "../shared/update"

const DATA_LOCK = "migrate.lock"
const PRESENCE_LOCK = "in-use.lock"

/**
 * Written by `cli restore` before it moves anything and removed once the
 * databases are back in a consistent state. While it exists nothing opens
 * the directory.
 */
export const RESTORE_MARKER = ".restoring"

const isBusy = (error: unknown) =>
  String((error as { code?: unknown }).code).startsWith("SQLITE_BUSY")

const heldDataLocks = new Set<string>()

function takeDataLock(dataDir: string) {
  const lock = new Database(join(dataDir, DATA_LOCK))
  try {
    lock.pragma("busy_timeout = 30000")
    lock.exec("begin exclusive")
  } catch (error) {
    lock.close()
    if (isBusy(error))
      throw new Error(
        "Another Dues process (a restore, migration or backup) has held this data directory for 30 seconds: try again when it is done",
        { cause: error }
      )
    throw error
  }
  return lock
}

/**
 * Runs `fn` under the data lock: one process at a time opens, migrates,
 * restores or backs up offline. Waits up to 30 s. Re-entrant within a
 * process.
 */
export async function withDataLock<T>(
  dataDir: string,
  fn: () => Promise<T>
): Promise<T> {
  const key = resolve(dataDir)
  if (heldDataLocks.has(key)) return await fn()
  const lock = takeDataLock(dataDir)
  heldDataLocks.add(key)
  try {
    return await fn()
  } finally {
    heldDataLocks.delete(key)
    try {
      lock.exec("rollback")
    } finally {
      lock.close()
    }
  }
}

/** Synchronous counterpart of `withDataLock` for ledger migrations on open. */
export function withDataLockSync<T>(dataDir: string, fn: () => T): T {
  const key = resolve(dataDir)
  if (heldDataLocks.has(key)) return fn()
  const lock = takeDataLock(dataDir)
  heldDataLocks.add(key)
  try {
    return fn()
  } finally {
    heldDataLocks.delete(key)
    try {
      lock.exec("rollback")
    } finally {
      lock.close()
    }
  }
}

/**
 * Marks the directory as open by this process until `release()`: a shared
 * lock that only stops someone who wants the directory to themselves.
 */
export function holdDataDir(dataDir: string): { release(): void } {
  const lock = new Database(join(dataDir, PRESENCE_LOCK))
  try {
    lock.pragma("busy_timeout = 5000")
    // A read transaction keeps SQLite's shared lock on the file.
    lock.exec("begin")
    lock.prepare("select count(*) from sqlite_master").get()
  } catch (error) {
    lock.close()
    throw error
  }
  return {
    release() {
      if (!lock.open) return
      try {
        lock.exec("rollback")
      } finally {
        lock.close()
      }
    },
  }
}

const IN_USE =
  "Dues is using this data directory: stop the server and any other dues-cli command, then try again"

/**
 * Throws unless no other process has the directory open. For a caller
 * holding the data lock (so nothing can open it meanwhile) that is about to
 * change files underneath: restore, an offline backup, `cli migrate`.
 */
export function assertAlone(dataDir: string) {
  const presence = new Database(join(dataDir, PRESENCE_LOCK))
  try {
    presence.pragma("busy_timeout = 0")
    presence.exec("begin exclusive")
    presence.exec("rollback")
  } catch (error) {
    if (isBusy(error)) throw new Error(IN_USE, { cause: error })
    throw error
  } finally {
    presence.close()
  }
  // Versions before the presence lock: they keep dues.db open in WAL mode
  // for their whole life, which holds a shared lock on it. Any other
  // failure (a damaged dues.db, which is when a restore is needed most)
  // is left to the presence lock above.
  const control = join(dataDir, "dues.db")
  if (!existsSync(control)) return
  let db: Database.Database | undefined
  try {
    db = new Database(control, { fileMustExist: true })
    db.pragma("busy_timeout = 0")
    db.pragma("locking_mode = EXCLUSIVE")
    db.exec("begin exclusive")
    db.prepare("select count(*) from sqlite_master").get()
    db.exec("commit")
  } catch (error) {
    if (isBusy(error)) throw new Error(IN_USE, { cause: error })
  } finally {
    try {
      db?.close()
    } catch {
      // Only a probe.
    }
  }
}

/**
 * Refuses a directory nothing should open: one a restore left half done,
 * one an update could not put back (`.update-failed`, written by the
 * updater: its databases may be half migrated), or one whose `dues.db` is
 * gone while ledgers remain (opening it would start an empty server that
 * offers anyone to create its owner). `cli restore` does not ask: it is
 * the way out, and a restore that finishes removes the update marker.
 */
export function assertOpenable(dataDir: string) {
  const failed = join(dataDir, UPDATE_FAILED_MARKER)
  if (existsSync(failed)) {
    let backup = ""
    try {
      const value = (
        JSON.parse(readFileSync(failed, "utf8")) as { backup?: unknown }
      ).backup
      if (typeof value === "string") backup = value
    } catch {
      // The marker alone is enough to refuse.
    }
    throw new Error(
      `An update could not put this data directory back. Restore its backup with "cli restore ${backup || "<backup>"} --yes", which also clears ${failed}`
    )
  }
  const marker = join(dataDir, RESTORE_MARKER)
  if (existsSync(marker)) {
    let replaced: string[] = []
    try {
      replaced =
        (JSON.parse(readFileSync(marker, "utf8")) as { replaced?: string[] })
          .replaced ?? []
    } catch {
      // The marker alone is enough to refuse.
    }
    throw new Error(
      `A restore of this data directory did not finish. Run "cli restore" again, or move back what it set aside${replaced.length ? ` (${replaced.join(", ")})` : ""} and delete ${marker}`
    )
  }
  const workspaces = join(dataDir, "workspaces")
  if (
    !existsSync(join(dataDir, "dues.db")) &&
    existsSync(workspaces) &&
    readdirSync(workspaces).some((name) => name.endsWith(".db"))
  )
    throw new Error(
      `${join(dataDir, "dues.db")} is missing while ${workspaces} holds ledgers: restore a backup with "cli restore" instead of starting on an empty database`
    )
}
