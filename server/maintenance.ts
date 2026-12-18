/**
 * Data-directory operations the CLI runs next to the files rather than
 * through the app: backups, the migrate step of an update, and putting a
 * backup back. docs/architecture.md, "Updates", says how the updater
 * strings them together.
 */
import { UPDATE_FAILED_MARKER } from "../shared/update"
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  copyFileSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { join, resolve } from "node:path"
import Database from "better-sqlite3"
import {
  assertNotNewer,
  CONTROL_MIGRATIONS_TABLE,
  LEDGER_MIGRATIONS_TABLE,
  lastRecordedMigration,
  latestKnownMigration,
  NewerDatabaseError,
} from "./db/client"
import {
  assertAlone,
  assertOpenable,
  holdDataDir,
  RESTORE_MARKER,
  withDataLock,
} from "./data-dir"
import { CHANNEL_KEY_FILE } from "./sealed"
import type { Server } from "./server"
import { SHARE_KEY_FILE } from "./shares"

/** The file the auth secret lives in when DUES_AUTH_SECRET is not set. */
export const AUTH_SECRET_FILE = "auth-secret"

/**
 * Keys in the data directory a backup carries next to the databases:
 * - `vapid.json`: browsers subscribed to these push keys, so a restore
 *   without them leaves every device silent until turned on again;
 * - the channel key: without it every channel asks for its token again;
 * - the share-link key: links already sent keep working, but can no longer
 *   be copied again;
 * - the auth secret (unless DUES_AUTH_SECRET sets it): without it everyone
 *   is signed out.
 */
const KEY_FILES = [
  "vapid.json",
  CHANNEL_KEY_FILE,
  SHARE_KEY_FILE,
  AUTH_SECRET_FILE,
]

const WORKSPACE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Daily sets `cli backup` writes, and prunes after 30 days. */
const DAILY = /^dues-\d{4}-\d{2}-\d{2}(\.db)?$/
const BACKUP_NAME = /^[A-Za-z0-9._-]{1,100}$/

/** Named sets the updater writes; the newest few are kept. */
export const PRE_UPDATE_PREFIX = "pre-update-"
const PRE_UPDATE_KEPT = 3

/**
 * A name for `backup --name`. Never one a daily set could have (those are
 * pruned) or a hidden one (sets are built under hidden names).
 */
export function checkBackupName(name: string) {
  if (!BACKUP_NAME.test(name) || name.startsWith(".") || DAILY.test(name))
    throw new Error(
      `Invalid backup name "${name}": use up to 100 letters, digits, dots, dashes and underscores, not starting with a dot and not in the dues-YYYY-MM-DD form of daily backups`
    )
}

/** Serializes overlapping backups in the same destination directory. */
async function withBackupLock<T>(
  root: string,
  fn: () => Promise<T>
): Promise<T> {
  const lock = new Database(join(root, ".backup.lock"))
  try {
    lock.pragma("busy_timeout = 30000")
    lock.exec("begin exclusive")
    try {
      return await fn()
    } finally {
      lock.exec("rollback")
    }
  } finally {
    lock.close()
  }
}

/** SQLite's quick check on a closed file; throws with `what` on damage. */
function quickCheck(file: string, what: string) {
  const db = new Database(file, { readonly: true, fileMustExist: true })
  try {
    const check = db.pragma("quick_check", { simple: true })
    if (check !== "ok")
      throw new Error(`Integrity check failed for ${what}: ${check}`)
  } finally {
    db.close()
  }
}

/** Makes a copy durable: its bytes, then its directory entry. */
function fsyncPath(path: string) {
  const fd = openSync(path, "r")
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

const ENTRIES_REPLACED = ["dues.db", "dues.db-wal", "dues.db-shm", "workspaces"]

/**
 * Folds a live database's WAL into the file, for an offline copy. Nothing
 * else has the directory open (assertAlone), so the checkpoint is complete.
 */
function checkpoint(file: string) {
  const wal = `${file}-wal`
  if (!existsSync(wal) || statSync(wal).size === 0) return
  const db = new Database(file, { fileMustExist: true })
  try {
    db.pragma("busy_timeout = 5000")
    const [result] = db.pragma("wal_checkpoint(TRUNCATE)") as {
      busy: number
    }[]
    if (result?.busy) throw new Error(`Could not checkpoint ${file}`)
  } finally {
    db.close()
  }
}

/** Copies a closed file, sharing its blocks where the filesystem can. */
function cloneFile(from: string, to: string) {
  copyFileSync(
    from,
    to,
    fsConstants.COPYFILE_EXCL | fsConstants.COPYFILE_FICLONE
  )
}

/**
 * Turns a fresh copy into a self-contained file (no WAL), checks it once
 * and makes it durable.
 */
function sealCopy(file: string, what: string) {
  const db = new Database(file)
  try {
    db.pragma("journal_mode = DELETE")
    const check = db.pragma("quick_check", { simple: true })
    if (check !== "ok")
      throw new Error(`Backup integrity check failed for ${what}: ${check}`)
  } finally {
    db.close()
  }
  fsyncPath(file)
}

type BackupOptions = {
  outDir?: string | null
  name?: string | null
  offline?: boolean
}

/**
 * Writes a backup set into `<root>/dues-<day>`, or `<root>/<name>` with a
 * name, and returns its path. `root` is `--out` or `<data>/backups`.
 *
 * Online (the default, for daily backups next to a running server): SQLite's
 * online backup of every database, without opening the server, running
 * migrations or `PRAGMA optimize`, so pre-upgrade state is kept and nothing
 * races a running server's DDL. Offline (for the updater, refused unless
 * nothing else has the directory open): each WAL is checkpointed and the
 * files are copied whole, as reflinks where the filesystem has them. Either
 * way the set is built aside, each copy checked once and synced, and
 * published with one rename.
 *
 * Only when writing to the default directory: daily sets and
 * `<data>/trash` copies older than 30 days are pruned, and a new
 * `pre-update-*` set keeps the newest three of its kind. Other named sets
 * are never pruned.
 */
export async function backup(
  dataDir: string,
  options: BackupOptions = {}
): Promise<string> {
  if (options.name) checkBackupName(options.name)
  process.umask(0o077)
  const controlPath = join(dataDir, "dues.db")
  if (!existsSync(controlPath))
    throw new Error(`No database found at ${controlPath}`)
  if (options.offline)
    return withDataLock(dataDir, async () => {
      assertOpenable(dataDir)
      assertAlone(dataDir)
      return writeBackup(dataDir, options)
    })
  // Opened like any other process (after the data lock, so never in the
  // middle of a restore or `cli migrate`), and seen as open meanwhile.
  const presence = await withDataLock(dataDir, async () => {
    assertOpenable(dataDir)
    return holdDataDir(dataDir)
  })
  try {
    return await writeBackup(dataDir, options)
  } finally {
    presence.release()
  }
}

async function writeBackup(
  dataDir: string,
  { outDir, name, offline }: BackupOptions
): Promise<string> {
  const controlPath = join(dataDir, "dues.db")
  const root = outDir ? resolve(outDir) : join(dataDir, "backups")
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const day = new Date().toISOString().slice(0, 10)
  const target = join(root, name ?? `dues-${day}`)
  const refuseExisting = () => {
    if (name && existsSync(target))
      throw new Error(`A backup named ${name} already exists at ${target}`)
  }
  refuseExisting()

  const copyDatabase = async (from: string, to: string) => {
    if (offline) {
      checkpoint(from)
      cloneFile(from, to)
      return
    }
    const live = new Database(from, { fileMustExist: true })
    try {
      live.pragma("busy_timeout = 5000")
      await live.backup(to)
    } finally {
      live.close()
    }
  }

  await withBackupLock(root, async () => {
    // Recover or sweep what a killed backup left: the previous daily set
    // moved aside for a swap, or a set still being built (nothing else
    // builds here while this process holds the lock).
    for (const entry of readdirSync(root)) {
      const prev = /^\.(dues-\d{4}-\d{2}-\d{2})-prev-\d+$/.exec(entry)
      const stale = join(root, entry)
      if (prev) {
        const original = join(root, prev[1])
        if (!existsSync(original)) {
          try {
            renameSync(stale, original)
            continue
          } catch {
            // Fall through and remove if restore fails.
          }
        }
        rmSync(stale, { recursive: true, force: true })
      } else if (/^\.dues-(partial|\d{4}-\d{2}-\d{2})-\d+$/.test(entry))
        rmSync(stale, { recursive: true, force: true })
    }
    refuseExisting()

    // Built aside and published whole: a set where dues.db names a workspace
    // without its file never appears. A workspace deleted mid-way restarts it.
    for (let attempt = 1; ; attempt++) {
      const temp = join(root, `.dues-partial-${process.pid}`)
      rmSync(temp, { recursive: true, force: true })
      const tempWorkspaces = join(temp, "workspaces")
      mkdirSync(tempWorkspaces, { recursive: true, mode: 0o700 })
      try {
        const controlCopy = join(temp, "dues.db")
        await copyDatabase(controlPath, controlCopy)
        sealCopy(controlCopy, "dues.db")
        const copy = new Database(controlCopy, { readonly: true })
        let ids: string[]
        try {
          ids = workspaceIds(copy)
        } finally {
          copy.close()
        }
        let complete = true
        for (const id of ids) {
          if (!WORKSPACE_ID.test(id))
            throw new Error(`Invalid workspace id in dues.db: ${id}`)
          const wsPath = join(dataDir, "workspaces", `${id}.db`)
          if (!existsSync(wsPath)) {
            const live = new Database(controlPath, { fileMustExist: true })
            let stillRegistered = false
            try {
              live.pragma("busy_timeout = 5000")
              stillRegistered = !!live
                .prepare("select 1 from workspaces where id = ?")
                .get(id)
            } finally {
              live.close()
            }
            if (stillRegistered)
              throw new Error(`The ledger file of workspace ${id} is missing`)
            complete = false
            break
          }
          const file = join(tempWorkspaces, `${id}.db`)
          await copyDatabase(wsPath, file)
          sealCopy(file, `workspace ${id}`)
        }
        if (complete) {
          for (const key of KEY_FILES) {
            const path = join(dataDir, key)
            if (!existsSync(path)) continue
            copyFileSync(path, join(temp, key))
            fsyncPath(join(temp, key))
          }
          fsyncPath(tempWorkspaces)
          fsyncPath(temp)

          if (name) {
            // A named set is never replaced (checked again under the lock:
            // renaming onto an empty directory would succeed).
            refuseExisting()
            renameSync(temp, target)
            fsyncPath(root)
            break
          }
          // Atomic swap: keep the existing daily backup aside until the verified
          // replacement is in place, restoring it if the final rename fails.
          const prev = join(root, `.dues-${day}-prev-${process.pid}`)
          rmSync(prev, { recursive: true, force: true })
          const hadTarget = existsSync(target)
          if (hadTarget) renameSync(target, prev)
          try {
            renameSync(temp, target)
          } catch (error) {
            if (hadTarget && !existsSync(target) && existsSync(prev)) {
              try {
                renameSync(prev, target)
              } catch {
                // Report the original swap failure.
              }
            }
            throw error
          }
          fsyncPath(root)
          if (hadTarget) rmSync(prev, { recursive: true, force: true })
          break
        }
      } catch (error) {
        rmSync(temp, { recursive: true, force: true })
        throw error
      }
      rmSync(temp, { recursive: true, force: true })
      if (attempt >= 3)
        throw new Error("Workspaces kept changing: backup not made")
    }
    if (!outDir) {
      const cutoff = Date.now() - 30 * 86_400_000
      for (const entry of readdirSync(root)) {
        const path = join(root, entry)
        if (DAILY.test(entry) && statSync(path).mtimeMs < cutoff)
          rmSync(path, { recursive: true, force: true })
      }
      const trash = join(dataDir, "trash")
      if (existsSync(trash)) {
        for (const entry of readdirSync(trash)) {
          const path = join(trash, entry)
          if (statSync(path).mtimeMs < cutoff)
            rmSync(path, { recursive: true, force: true })
        }
      }
      if (name?.startsWith(PRE_UPDATE_PREFIX)) {
        const older = readdirSync(root, { withFileTypes: true })
          .filter(
            (e) =>
              e.isDirectory() &&
              e.name.startsWith(PRE_UPDATE_PREFIX) &&
              e.name !== name
          )
          .map((e) => ({
            path: join(root, e.name),
            at: statSync(join(root, e.name)).mtimeMs,
          }))
          .sort((a, b) => b.at - a.at)
        for (const { path } of older.slice(PRE_UPDATE_KEPT - 1))
          rmSync(path, { recursive: true, force: true })
      }
    }
  })
  return target
}

/** Workspace ids registered in a control database (none before workspaces). */
function workspaceIds(control: Database.Database): string[] {
  const hasWorkspaces = !!control
    .prepare(
      "select 1 from sqlite_master where type = 'table' and name = 'workspaces'"
    )
    .get()
  return hasWorkspaces
    ? (control.prepare("select id from workspaces").pluck().all() as string[])
    : []
}

/** The control database's newest recorded migration, read without migrating. */
export function controlMigrationMark(dataDir: string): number | null {
  const file = join(dataDir, "dues.db")
  if (!existsSync(file)) return null
  const db = new Database(file, { readonly: true, fileMustExist: true })
  try {
    return lastRecordedMigration(db, CONTROL_MIGRATIONS_TABLE)
  } finally {
    db.close()
  }
}

/**
 * The migrate step of an update, on a data directory this process opened
 * alone (cli.ts: under the data lock, after assertAlone(); openServer
 * migrated the control database and the auth tables). Opens every
 * registered ledger, which migrates it, and closes it again. What ran a
 * migration gets SQLite's quick check, the control database only if its
 * newest recorded migration moved from `controlBefore`. Stops at the first
 * failure, naming the workspace.
 */
export function migrateAll(
  server: Server,
  controlBefore: number | null,
  progress: (line: string) => void
): { ledgers: number; migrated: number } {
  if (
    lastRecordedMigration(server.sqlite, CONTROL_MIGRATIONS_TABLE) !==
    controlBefore
  ) {
    const check = server.sqlite.pragma("quick_check", { simple: true })
    if (check !== "ok")
      throw new Error(`Integrity check failed for dues.db: ${check}`)
  }
  const ids = server.sqlite
    .prepare("select id from workspaces order by created_at, id")
    .pluck()
    .all() as string[]
  let migrated = 0
  ids.forEach((id, i) => {
    let ran: boolean
    try {
      ran = server.workspaces.check(id)
    } catch (error) {
      throw new Error(
        `Workspace ${id}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      )
    }
    if (ran) migrated++
    progress(
      `ledger ${i + 1}/${ids.length} ${ran ? "migrated" : "already up to date"}`
    )
  })
  return { ledgers: ids.length, migrated }
}

export type RestorePlan = {
  source: string
  workspaces: string[]
  /** What of the current data is moved aside (names in the data directory). */
  replaces: string[]
  /** Key files the backup carries and the data directory lacks. */
  keys: string[]
}

/**
 * What restore() would do. Checks what is cheap to check in the backup
 * (its files are there, none is newer than this binary, none has a live
 * WAL beside it); restore() runs SQLite's quick check once, on each copy.
 */
export function planRestore(
  dataDir: string,
  backupDir: string,
  migrations: { migrationsDir: string; controlMigrationsDir: string }
): RestorePlan {
  const source = resolve(backupDir)
  if (source === resolve(dataDir))
    throw new Error("That is the data directory itself, not a backup of it")
  // A backup the restoring user may not read is that, not a missing one.
  try {
    readdirSync(source)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === "EACCES" || code === "EPERM")
      throw new Error(
        `Cannot read ${source} (${code}): run the restore as the user the server runs as, or make the backup readable to it`,
        { cause: error }
      )
    throw new Error(`No backup at ${source}`, { cause: error })
  }
  const control = join(source, "dues.db")
  if (!existsSync(control))
    throw new Error(`No dues.db in ${source}: not a Dues backup`)
  const notSelfContained = (file: string) => {
    const wal = `${file}-wal`
    if (existsSync(wal) && statSync(wal).size > 0)
      throw new Error(
        `${wal} exists: ${source} looks like a live data directory, not a backup. Make one with "cli backup" and restore that`
      )
  }
  notSelfContained(control)

  const latestControl = latestKnownMigration(migrations.controlMigrationsDir)
  const latestLedger = latestKnownMigration(migrations.migrationsDir)
  const newer = (error: unknown) =>
    error instanceof NewerDatabaseError
      ? new Error(
          `${error.database} was written by a newer version of Dues: restore this backup with that version`
        )
      : error
  let ids: string[]
  const db = new Database(control, { readonly: true })
  try {
    assertNotNewer(db, latestControl, CONTROL_MIGRATIONS_TABLE)
    ids = workspaceIds(db)
  } catch (error) {
    throw newer(error)
  } finally {
    db.close()
  }
  for (const id of ids) {
    if (!WORKSPACE_ID.test(id))
      throw new Error(`Invalid workspace id in the backup's dues.db: ${id}`)
    const file = join(source, "workspaces", `${id}.db`)
    if (!existsSync(file))
      throw new Error(`The backup has no ledger for workspace ${id}`)
    notSelfContained(file)
    const ledger = new Database(file, { readonly: true })
    try {
      assertNotNewer(ledger, latestLedger, LEDGER_MIGRATIONS_TABLE)
    } catch (error) {
      throw newer(error)
    } finally {
      ledger.close()
    }
  }
  return {
    source,
    workspaces: ids,
    replaces: ENTRIES_REPLACED.filter((entry) =>
      existsSync(join(dataDir, entry))
    ),
    keys: KEY_FILES.filter(
      (key) => existsSync(join(source, key)) && !existsSync(join(dataDir, key))
    ),
  }
}

type RestoreMarker = { source: string; replaced: string[]; startedAt: string }

function readMarker(path: string): RestoreMarker | null {
  if (!existsSync(path)) return null
  try {
    const marker = JSON.parse(readFileSync(path, "utf8")) as RestoreMarker
    if (Array.isArray(marker.replaced)) return marker
  } catch {
    // Unreadable: still an unfinished restore, with nothing to name.
  }
  return { source: "", replaced: [], startedAt: "" }
}

function writeMarker(dataDir: string, marker: RestoreMarker) {
  const path = join(dataDir, RESTORE_MARKER)
  const temp = `${path}.${process.pid}`
  writeFileSync(temp, JSON.stringify(marker, null, 2) + "\n", { mode: 0o600 })
  fsyncPath(temp)
  renameSync(temp, path)
  fsyncPath(dataDir)
}

/** `<data>/update/replaced-*` sets restore() keeps. */
const REPLACED_KEPT = 2

/**
 * Puts a backup in place of the data directory's databases, with nothing
 * else using the directory: it holds the data lock throughout (a starting
 * server or CLI waits for it before opening any file) and refuses while
 * another process has the directory open.
 *
 * It writes `<data>/.restoring` first, so nothing opens a half-restored
 * directory even after a crash; moves the current `dues.db` with its WAL
 * and `workspaces/` to `<data>/update/replaced-<time>/` (renames within one
 * filesystem, checked first, so cheap at any size); copies the backup's
 * databases in, private to this user, synced and checked; and copies key
 * files only where the data directory lacks them. On a failure it removes
 * only what it created and moves back only what it moved. Keeps the two
 * newest replaced sets (and any an unfinished earlier restore names).
 * Returns the directory with what was replaced.
 */
export async function restore(
  dataDir: string,
  plan: RestorePlan,
  progress: (line: string) => void
): Promise<string> {
  process.umask(0o077)
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  return withDataLock(dataDir, async () => {
    assertAlone(dataDir)
    const updateDir = join(dataDir, "update")
    mkdirSync(updateDir, { recursive: true, mode: 0o700 })
    const stamp = new Date().toISOString().replace(/[:.]/g, "-")
    const replaced = join(updateDir, `replaced-${stamp}`)
    mkdirSync(replaced, { mode: 0o700 })

    const present = ENTRIES_REPLACED.filter((entry) =>
      existsSync(join(dataDir, entry))
    )
    const device = statSync(replaced).dev
    const elsewhere = present.find(
      (entry) => lstatSync(join(dataDir, entry)).dev !== device
    )
    if (elsewhere) {
      rmdirSync(replaced)
      throw new Error(
        `${join(dataDir, elsewhere)} is on another filesystem than ${updateDir}, so restore cannot set it aside. Move it out of the data directory yourself and run restore again`
      )
    }

    const markerPath = join(dataDir, RESTORE_MARKER)
    const earlier = readMarker(markerPath)
    writeMarker(dataDir, {
      source: plan.source,
      replaced: [...(earlier?.replaced ?? []), replaced],
      startedAt: new Date().toISOString(),
    })

    /** What this restore moved aside, and what it made in their place. */
    const moved: string[] = []
    const created: string[] = []
    const create = (entry: string) => {
      const path = join(dataDir, entry)
      if (existsSync(path)) throw new Error(`${path} appeared while restoring`)
      created.push(entry)
      return path
    }
    const putBack = () => {
      for (const entry of [...created].reverse()) {
        rmSync(join(dataDir, entry), { recursive: true, force: true })
        // Anything SQLite made beside a database this restore created.
        if (entry === "dues.db")
          for (const suffix of ["-wal", "-shm"])
            if (!moved.includes(`dues.db${suffix}`))
              rmSync(join(dataDir, `dues.db${suffix}`), { force: true })
      }
      for (const entry of [...moved].reverse()) {
        const to = join(dataDir, entry)
        if (existsSync(to)) throw new Error(`${to} is in the way`)
        renameSync(join(replaced, entry), to)
      }
      rmdirSync(replaced)
      if (earlier) writeMarker(dataDir, earlier)
      else rmSync(markerPath, { force: true })
    }

    try {
      for (const entry of present) {
        renameSync(join(dataDir, entry), join(replaced, entry))
        moved.push(entry)
      }
      if (moved.length) progress(`moved the current databases to ${replaced}`)

      const copyIn = (from: string, to: string, what: string) => {
        cloneFile(from, to)
        chmodSync(to, 0o600)
        fsyncPath(to)
        quickCheck(to, what)
      }
      const workspacesDir = create("workspaces")
      mkdirSync(workspacesDir, { mode: 0o700 })
      copyIn(join(plan.source, "dues.db"), create("dues.db"), "dues.db")
      plan.workspaces.forEach((id, i) => {
        copyIn(
          join(plan.source, "workspaces", `${id}.db`),
          join(workspacesDir, `${id}.db`),
          `workspace ${id}`
        )
        progress(`ledger ${i + 1}/${plan.workspaces.length} restored`)
      })
      for (const key of plan.keys) {
        if (existsSync(join(dataDir, key))) continue
        const to = create(key)
        cloneFile(join(plan.source, key), to)
        chmodSync(to, 0o600)
        fsyncPath(to)
      }
      fsyncPath(workspacesDir)
      fsyncPath(dataDir)
    } catch (error) {
      try {
        putBack()
      } catch (undo) {
        throw new Error(
          `${error instanceof Error ? error.message : String(error)}. Putting the previous databases back failed too (${undo instanceof Error ? undo.message : String(undo)}); what was moved is in ${replaced}`,
          { cause: undo }
        )
      }
      throw error
    }
    rmSync(markerPath, { force: true })
    // The databases are a consistent set again: whatever an update that
    // could not finish left behind no longer stands in the way.
    rmSync(join(dataDir, UPDATE_FAILED_MARKER), { force: true })
    fsyncPath(dataDir)

    const keep = new Set([replaced, ...(earlier?.replaced ?? [])])
    readdirSync(updateDir)
      .filter((entry) => entry.startsWith("replaced-"))
      .sort()
      .reverse()
      .slice(REPLACED_KEPT)
      .map((entry) => join(updateDir, entry))
      .filter((path) => !keep.has(path))
      .forEach((path) => rmSync(path, { recursive: true, force: true }))
    return replaced
  })
}
