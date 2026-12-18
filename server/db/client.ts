import { readFileSync } from "node:fs"
import { join } from "node:path"
import Database from "better-sqlite3"
import { drizzle } from "drizzle-orm/better-sqlite3"
import { migrate } from "drizzle-orm/better-sqlite3/migrator"
import * as controlSchema from "./control-schema"
import * as schema from "./schema"

export type Db = ReturnType<typeof createDb>["db"]
export type ControlDb = ReturnType<typeof createControlDb>["db"]

function openSqlite(path: string, cacheKiB: number) {
  const sqlite = new Database(path)
  try {
    // The first statement is where a file that is not a database fails.
    sqlite.pragma("journal_mode = WAL")
    sqlite.pragma("synchronous = NORMAL")
    sqlite.pragma("foreign_keys = ON")
    sqlite.pragma("busy_timeout = 5000")
    sqlite.pragma("temp_store = MEMORY")
    sqlite.pragma(`cache_size = -${cacheKiB}`)
    sqlite.pragma("journal_size_limit = 67108864")
    try {
      sqlite.pragma("mmap_size = 268435456")
    } catch {
      // Some OS or sandbox environments disallow memory-mapped I/O.
    }
    return sqlite
  } catch (error) {
    try {
      sqlite.close()
    } catch {
      // The setup error is the one to report.
    }
    throw error
  }
}

/**
 * Keeps the query planner's statistics fresh (SQLite's recommendation for
 * long-lived connections): without them it may pick an index that matches
 * almost every row. Cheap; run after opening and from time to time.
 */
export function optimize(sqlite: Database.Database) {
  sqlite.pragma("analysis_limit = 1000")
  sqlite.pragma("optimize = 0x10002")
}

/** A workspace ledger. */
export function createDb(path: string) {
  const sqlite = openSqlite(path, 65536)
  const db = drizzle(sqlite, { schema })
  return { sqlite, db }
}

/** The control database: users, workspaces, memberships, invites, rates. */
export function createControlDb(path: string) {
  const sqlite = openSqlite(path, 16384)
  const db = drizzle(sqlite, { schema: controlSchema })
  return { sqlite, db }
}

export const LEDGER_MIGRATIONS_TABLE = "__drizzle_migrations"
export const CONTROL_MIGRATIONS_TABLE = "__control_migrations"

/**
 * A database with a migration this binary does not have: written by a newer
 * version of Dues. Opening it anyway would run old code on a schema it does
 * not know, so nothing opens it.
 */
export class NewerDatabaseError extends Error {
  constructor(
    /** The database file, for the log. */
    readonly database: string
  ) {
    super(
      "This database was written by a newer version of Dues. Install that version again, or restore the backup taken before the update."
    )
    this.name = "NewerDatabaseError"
  }
}

/** The `when` of the newest migration this binary ships (0 if it has none). */
export function latestKnownMigration(migrationsFolder: string): number {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")
  ) as { entries?: { when: number }[] }
  // The largest, not the last: entries merged from two branches need not
  // be in order.
  return Math.max(0, ...(journal.entries ?? []).map((entry) => entry.when))
}

/** `created_at` of the newest migration a database recorded, or null. */
export function lastRecordedMigration(
  sqlite: Database.Database,
  table: string
): number | null {
  const hasTable = sqlite
    .prepare("select 1 from sqlite_master where type = 'table' and name = ?")
    .get(table)
  if (!hasTable) return null
  const row = sqlite
    .prepare(`select max(created_at) as last from "${table}"`)
    .get() as { last: number | string | null }
  return row.last === null ? null : Number(row.last)
}

/**
 * Refuses a database that recorded a migration newer than the newest one
 * this binary ships. Drizzle applies exactly the journal entries whose
 * `when` is later than the last recorded `created_at`, so this is the
 * complement of its own rule: anything it would silently skip as "already
 * applied" while the schema is in fact ahead. Hashes are not compared: an
 * amended migration file would then lock every existing install out.
 */
export function assertNotNewer(
  sqlite: Database.Database,
  latestKnown: number,
  table: string
) {
  const last = lastRecordedMigration(sqlite, table)
  if (last !== null && last > latestKnown)
    throw new NewerDatabaseError(sqlite.name)
}

/**
 * Runs a migration with SQLite's temporary storage in files rather than
 * memory: building an index over a million rows sorts more than a small
 * container should hold. Where those files go is SQLITE_TMPDIR (`cli
 * migrate` points it into the data directory), else TMPDIR or /tmp.
 */
function withFileTempStore(sqlite: Database.Database, fn: () => void) {
  const before = sqlite.pragma("temp_store", { simple: true }) as number
  sqlite.pragma("temp_store = FILE")
  try {
    fn()
  } finally {
    sqlite.pragma(`temp_store = ${before}`)
  }
}

export function runMigrations(db: Db, migrationsFolder: string) {
  assertNotNewer(
    db.$client,
    latestKnownMigration(migrationsFolder),
    LEDGER_MIGRATIONS_TABLE
  )
  withFileTempStore(db.$client, () => migrate(db, { migrationsFolder }))
}

export function runControlMigrations(db: ControlDb, migrationsFolder: string) {
  assertNotNewer(
    db.$client,
    latestKnownMigration(migrationsFolder),
    CONTROL_MIGRATIONS_TABLE
  )
  withFileTempStore(db.$client, () =>
    migrate(db, { migrationsFolder, migrationsTable: CONTROL_MIGRATIONS_TABLE })
  )
}
