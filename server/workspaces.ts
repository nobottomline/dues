import { randomUUID } from "node:crypto"
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs"
import { join } from "node:path"
import type Database from "better-sqlite3"
import { asc, eq, getTableName, is } from "drizzle-orm"
import { SQLiteTable } from "drizzle-orm/sqlite-core"
import * as controlSchema from "./db/control-schema"
import type { Hono } from "hono"
import {
  assertNotNewer,
  createDb,
  LEDGER_MIGRATIONS_TABLE,
  lastRecordedMigration,
  latestKnownMigration,
  optimize,
  runMigrations,
  type ControlDb,
  type Db,
} from "./db/client"
import { memberships, workspaces } from "./db/control-schema"
import { withDataLockSync } from "./data-dir"
import { logger } from "./logger"
import { persistentSecret } from "./secrets"
import { SHARE_KEY_FILE, Shares } from "./shares"
import { forgetReads } from "./ledger-reads"
import { SpendingStore } from "./spending"
import { NotFoundError, Store } from "./store"
import { Tokens } from "./tokens"

/** An open workspace ledger and everything that works on it. */
export type Ledger = {
  id: string
  sqlite: Database.Database
  db: Db
  store: Store
  spending: SpendingStore
  tokens: Tokens
  shares: Shares
  api?: Hono
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * A connection to a ledger file: a Ledger once the file is opened and
 * migrated, or the bare connection an open that failed could not close.
 */
type Connection = Pick<Ledger, "id" | "sqlite">

const isLedger = (connection: Connection): connection is Ledger =>
  "store" in connection

/**
 * Workspace ledgers, one SQLite file each under `<data>/workspaces`. A file
 * is opened (and migrated) on first use and kept open. Deleting a workspace
 * archives a consistent copy to `<data>/trash`, which backups prune later.
 */
export class Workspaces {
  /**
   * The one connection to each ledger file, by workspace id. One that fails
   * to close (better-sqlite3 refuses while a statement is still running on
   * it) stays here, also once its workspace is deleted: no second
   * connection to the file is opened while it is, find() checks
   * registration first so it never serves a workspace that is gone, and
   * close() tries it again.
   */
  private open = new Map<string, Connection>()
  /**
   * Connections whose files go once they are closed, if their workspace is
   * not registered then: a deletion already committed and copied to the
   * trash, or a workspace never made.
   */
  private unwanted = new Set<Connection>()
  /**
   * Workspaces whose files are to go but are still on disk: the check of
   * their registration or a removal failed. close() tries again.
   */
  private pending = new Set<string>()
  readonly dir: string
  readonly trash: string
  private shareKeyBytes: Buffer | null = null
  private readonly latestMigrationWhen: number
  private existsStmt: Database.Statement | null = null
  private optimizeTimers = new Map<Database.Database, NodeJS.Timeout>()

  constructor(
    readonly control: ControlDb,
    readonly dataDir: string,
    readonly migrationsDir: string
  ) {
    this.dir = join(dataDir, "workspaces")
    this.trash = join(dataDir, "trash")
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    this.latestMigrationWhen = latestMigrationTime(migrationsDir)
  }

  /**
   * The key share-link tokens are derived with (server/shares.ts), in the
   * data directory next to the ledgers and copied by backups. Read, or
   * made, on first use.
   */
  shareKey(): Buffer {
    this.shareKeyBytes ??= Buffer.from(
      persistentSecret(this.dataDir, SHARE_KEY_FILE, 32),
      "base64url"
    )
    return this.shareKeyBytes
  }

  fileOf(id: string) {
    if (!ID.test(id)) throw new NotFoundError("Workspace not found")
    return join(this.dir, `${id}.db`)
  }

  exists(id: string) {
    if (!ID.test(id)) return false
    this.existsStmt ??= this.control.$client.prepare(
      "select 1 from workspaces where id = ?"
    )
    return !!this.existsStmt.get(id)
  }

  /** The ledger of an existing workspace, or null. */
  find(id: string): Ledger | null {
    // Checked first: a connection kept after its workspace went is not one.
    if (!this.exists(id)) return null
    const cached = this.open.get(id)
    if (cached && isLedger(cached)) return cached
    // What a failed open could not close: closed before the file is opened
    // again (or still refused, so never a second connection).
    if (cached) this.shut(cached)
    // A registered workspace without its file is damage, not an empty
    // ledger: refuse rather than silently start a new one.
    if (!existsSync(this.fileOf(id)))
      throw new Error(`The ledger file of workspace ${id} is missing`)
    const ledger = this.openFile(id)
    this.open.set(id, ledger)
    return ledger
  }

  ledger(id: string): Ledger {
    const ledger = this.find(id)
    if (!ledger) throw new NotFoundError("Workspace not found")
    return ledger
  }

  /** Throws NewerDatabaseError for a ledger a newer version migrated. */
  private needsMigration(sqlite: Database.Database): boolean {
    // Without a readable journal runMigrations() reports the problem.
    if (!this.latestMigrationWhen) return true
    assertNotNewer(sqlite, this.latestMigrationWhen, LEDGER_MIGRATIONS_TABLE)
    const last = lastRecordedMigration(sqlite, LEDGER_MIGRATIONS_TABLE)
    return last === null || last < this.latestMigrationWhen
  }

  /**
   * Opens and migrates a ledger file. A failed open closes its connection
   * like any other (see shut()) and reports its own error.
   */
  private openFile(
    id: string,
    isNew = false,
    report?: { migrated: boolean }
  ): Ledger {
    const file = this.fileOf(id)
    const { sqlite, db } = createDb(file)
    try {
      // Money records: readable by the server's own user only.
      chmodSync(file, 0o600)
      if (isNew) {
        runMigrations(db, this.migrationsDir)
      } else if (this.needsMigration(sqlite)) {
        withDataLockSync(this.dataDir, () =>
          runMigrations(db, this.migrationsDir)
        )
        if (report) report.migrated = true
      }
      const store = new Store(db)
      const spending = new SpendingStore(db, store)
      const ledger: Ledger = {
        id,
        sqlite,
        db,
        store,
        spending,
        tokens: new Tokens(db, id),
        shares: new Shares(db, store, id, () => this.shareKey()),
      }
      const timer = setTimeout(() => {
        this.optimizeTimers.delete(sqlite)
        if (this.open.get(id)?.sqlite === sqlite && sqlite.open) {
          try {
            optimize(sqlite)
          } catch {
            // Best-effort planner refresh; connection may be busy or closing.
          }
        }
      }, 500)
      timer.unref()
      this.optimizeTimers.set(sqlite, timer)
      return ledger
    } catch (error) {
      this.shutQuietly({ id, sqlite }, "a ledger that failed to open")
      throw error
    }
  }

  /**
   * Closes a connection and, if it is unwanted, removes its files. One that
   * fails to close stays (or is put) in `open` for close() to retry; files
   * that fail to go stay pending for close(). Either error is thrown.
   */
  private shut(connection: Connection) {
    this.release(connection)
    if (this.pending.has(connection.id)) this.removeFiles(connection.id)
  }

  /** shut() up to the removal: the files of an unwanted one become pending. */
  private release(connection: Connection) {
    const timer = this.optimizeTimers.get(connection.sqlite)
    if (timer) {
      clearTimeout(timer)
      this.optimizeTimers.delete(connection.sqlite)
    }
    try {
      connection.sqlite.close()
    } catch (error) {
      this.open.set(connection.id, connection)
      throw error
    }
    forgetReads(connection.sqlite)
    if (this.open.get(connection.id) === connection)
      this.open.delete(connection.id)
    if (this.unwanted.delete(connection)) this.pending.add(connection.id)
  }

  /** shut() after another error: a failure is only logged. */
  private shutQuietly(connection: Connection, what: string) {
    try {
      this.shut(connection)
    } catch (error) {
      logger.warn(
        { workspace: connection.id, error: String(error) },
        `could not close ${what}`
      )
    }
  }

  /**
   * Removes the files of a workspace never made: now if nothing has them
   * open, else once close() closes the connection that does.
   */
  private abandon(id: string) {
    const kept = this.open.get(id)
    if (kept) this.unwanted.add(kept)
    else
      try {
        this.removeFiles(id)
      } catch (error) {
        logger.warn(
          { workspace: id, error: String(error) },
          "could not remove the ledger of a workspace never made"
        )
      }
  }

  /**
   * Removes a ledger's files unless its workspace is registered. If the
   * check or a removal fails, the error is thrown and the workspace stays
   * pending for close(); its files stay meanwhile, unregistered and so
   * never opened, listed or backed up.
   */
  private removeFiles(id: string) {
    this.pending.add(id)
    if (!this.exists(id))
      for (const suffix of ["", "-wal", "-shm"])
        rmSync(`${this.fileOf(id)}${suffix}`, { force: true })
    this.pending.delete(id)
  }

  /**
   * For `cli migrate`: opens a ledger, which migrates it, and closes it
   * again, so a server with many workspaces never holds them all open. A
   * ledger that ran a migration gets SQLite's quick check (the rest were
   * checked when they last changed schema, and a check reads every page).
   * Returns whether it migrated; throws on damage.
   */
  check(id: string): boolean {
    if (this.open.has(id)) {
      this.ledger(id)
      return false
    }
    if (!this.exists(id)) throw new NotFoundError("Workspace not found")
    if (!existsSync(this.fileOf(id)))
      throw new Error(`The ledger file of workspace ${id} is missing`)
    const report = { migrated: false }
    const ledger = this.openFile(id, false, report)
    try {
      if (report.migrated) {
        const result = ledger.sqlite.pragma("quick_check", { simple: true })
        if (result !== "ok")
          throw new Error(`Integrity check failed: ${result}`)
      }
    } finally {
      this.shut(ledger)
    }
    return report.migrated
  }

  /** Every workspace, opened. For background jobs (rates, icons, backups). */
  all(): Ledger[] {
    return this.control
      .select({ id: workspaces.id })
      .from(workspaces)
      .orderBy(asc(workspaces.createdAt))
      .all()
      .flatMap((w) => {
        try {
          return [this.ledger(w.id)]
        } catch (error) {
          // One damaged workspace must not stop jobs for everyone else.
          logger.error(
            { workspace: w.id, error: String(error) },
            "workspace cannot be opened"
          )
          return []
        }
      })
  }

  /**
   * Creates the ledger file and the workspace with its first owner. Inside
   * a transaction of the caller's that then rolls back, the caller calls
   * discard(). A process that dies before the workspace is committed leaves
   * the new file unregistered: never opened, listed or backed up.
   */
  create(name: string, ownerId: string, setup?: (ledger: Ledger) => void) {
    const id = randomUUID()
    let ledger: Ledger | undefined
    try {
      ledger = this.openFile(id, true)
      setup?.(ledger)
      this.control.transaction(
        (tx) => {
          tx.insert(workspaces).values({ id, name }).run()
          tx.insert(memberships)
            .values({ workspaceId: id, userId: ownerId, role: "owner" })
            .run()
        },
        { behavior: "immediate" }
      )
    } catch (error) {
      // The creation's own error is the one reported; cleanup is logged.
      if (ledger)
        this.shutQuietly(ledger, "the ledger of a workspace never made")
      this.abandon(id)
      throw error
    }
    this.open.set(id, ledger)
    return ledger
  }

  /**
   * Closes and removes a ledger create() made inside a transaction that
   * rolled back. Never throws: the rollback's own error is the one to
   * report. One that fails to close goes when close() closes it.
   */
  discard(id: string) {
    const connection = this.open.get(id)
    if (connection)
      this.shutQuietly(connection, "the ledger of a workspace never made")
    this.abandon(id)
  }

  /**
   * Forgets the workspace at once (synchronously, so the caller's checks
   * and this happen without anything in between) and returns its
   * connection for archive(). The connection stays the workspace's own
   * until archive() closes it: if the deletion rolls back, it is still the
   * one find() returns.
   */
  detach(id: string): Connection | null {
    const file = this.fileOf(id)
    let connection = this.open.get(id)
    if (!connection && existsSync(file)) {
      connection = this.openFile(id)
      this.open.set(id, connection)
    }
    this.control.delete(workspaces).where(eq(workspaces.id, id)).run()
    return connection ?? null
  }

  /**
   * Whether the deletion detach() made of a workspace is committed, for a
   * caller without a transaction of its own (remove()). Read right after
   * it, before any await: a transaction open later may be anyone's.
   */
  deletionCommitted(id: string) {
    return !this.control.$client.inTransaction && !this.exists(id)
  }

  /**
   * Keeps a consistent copy in the trash (SQLite's backup API, so nothing
   * still in the WAL is lost), then closes the connection and removes the
   * files. Only for a committed deletion (`committed`: the caller's own
   * transaction returned, or deletionCommitted()): for one that could
   * still roll back, it makes the copy and leaves the connection and files
   * as they are. If the connection fails to close or the files fail to go,
   * the error is thrown with the files still on disk, and close() tries
   * again; either way they go only while the workspace is not registered.
   */
  async archive(connection: Connection | null, committed: boolean) {
    if (!connection) return
    const { id, sqlite } = connection
    try {
      mkdirSync(this.trash, { recursive: true, mode: 0o700 })
      const stamp = new Date().toISOString().replace(/[:.]/g, "-")
      await sqlite.backup(join(this.trash, `${id}-${stamp}.db`))
    } catch (error) {
      // No copy: the file stays.
      if (committed)
        this.shutQuietly(connection, "a ledger that failed to archive")
      throw error
    }
    if (!committed) {
      logger.warn(
        { workspace: id },
        "copied a workspace deleted inside a transaction; its file stays"
      )
      return
    }
    this.unwanted.add(connection)
    this.shut(connection)
    logger.info({ workspace: id }, "workspace deleted (copy kept in trash)")
  }

  async remove(id: string) {
    const connection = this.detach(id)
    await this.archive(connection, this.deletionCommitted(id))
  }

  /**
   * Closes every open ledger and removes the files left unwanted. Logs each
   * failure and throws the first; what failed stays for the next close().
   */
  close() {
    let failed = false
    let first: unknown
    const fail = (id: string, error: unknown, what: string) => {
      logger.warn({ workspace: id, error: String(error) }, what)
      if (!failed) first = error
      failed = true
    }
    for (const connection of this.open.values())
      try {
        this.release(connection)
      } catch (error) {
        fail(connection.id, error, "could not close a ledger")
      }
    for (const id of this.pending)
      try {
        this.removeFiles(id)
      } catch (error) {
        fail(id, error, "could not remove an unwanted ledger's files")
      }
    if (failed) throw first
  }
}

/* --------------------------- Single-ledger upgrade --------------------------- */

/**
 * Tables that stay in the control database after the upgrade: every table
 * of the control schema (so a table added later is never dropped as if it
 * were part of the old ledger), plus its migration log.
 */
const CONTROL_TABLES = new Set([
  ...Object.values(controlSchema)
    .filter((value) => is(value, SQLiteTable))
    .map((table) => getTableName(table as SQLiteTable)),
  "__control_migrations",
])

const tablesOf = (db: Database.Database) =>
  (
    db
      .prepare(
        "select name from sqlite_master where type = 'table' and name not like 'sqlite_%'"
      )
      .all() as { name: string }[]
  ).map((t) => t.name)

const countRows = (db: Database.Database, tables: string[]) =>
  Object.fromEntries(
    tables.map((t) => [
      t,
      (db.prepare(`select count(*) as n from "${t}"`).get() as { n: number }).n,
    ])
  )

function latestMigrationTime(migrationsDir: string): number {
  try {
    return latestKnownMigration(migrationsDir)
  } catch {
    return 0
  }
}

/**
 * Before workspaces, the whole ledger lived in `dues.db` next to the auth
 * tables. This moves that ledger into the first workspace's own file, owned
 * by the existing user(s), and leaves `dues.db` as the control database.
 *
 * Crash-safe: the copy is made under a temporary name, checked row by row
 * and synced, then renamed; the ledger tables leave `dues.db` in the same
 * transaction that records the workspace. Until that commits the old layout
 * is intact and a rerun starts over.
 */
export function upgradeSingleLedger(
  sqlite: Database.Database,
  registry: Workspaces,
  ownerName: (userId: string) => string
) {
  // Runs under withDataLock (server/server.ts), so no other process is
  // migrating this directory at the same time.
  {
    if (!tablesOf(sqlite).includes("payments")) return null
    const registered = new Set(
      (
        sqlite.prepare("select id from workspaces").all() as { id: string }[]
      ).map((w) => w.id)
    )
    // Leftovers of an interrupted attempt only; never a registered ledger.
    for (const file of readdirSync(registry.dir)) {
      const id = file.replace(/\.db.*$/, "")
      if (
        file.includes(".upgrading") ||
        (!registered.has(id) && /\.db(-wal|-shm)?$/.test(file))
      )
        rmSync(join(registry.dir, file), { force: true })
    }

    const users = sqlite
      .prepare(
        `select u.id from auth_users u
         where exists (select 1 from auth_accounts a where a."userId" = u.id)
         order by u."createdAt"`
      )
      .all() as { id: string }[]
    const ledgerTables = tablesOf(sqlite).filter(
      (name) => !CONTROL_TABLES.has(name) && !name.startsWith("auth_")
    )
    const expected = countRows(
      sqlite,
      ledgerTables.filter((t) => t !== "__drizzle_migrations")
    )

    const id = randomUUID()
    const temp = join(registry.dir, `${id}.upgrading.db`)
    sqlite.pragma("wal_checkpoint(TRUNCATE)")
    sqlite.prepare("vacuum into ?").run(temp)
    chmodSync(temp, 0o600)

    const { sqlite: copy, db } = createDb(temp)
    try {
      copy.pragma("foreign_keys = OFF")
      for (const name of tablesOf(copy))
        if (name.startsWith("auth_") || CONTROL_TABLES.has(name))
          copy.exec(`drop table "${name}"`)
      runMigrations(db, registry.migrationsDir)
      // Tokens made before accounts had owners act for the first owner, so
      // they die with that person's access like any other token.
      if (users[0])
        copy
          .prepare(
            "update api_tokens set created_by = ? where created_by is null"
          )
          .run(users[0].id)
      const got = countRows(copy, Object.keys(expected))
      for (const [table, n] of Object.entries(expected))
        if (got[table] !== n)
          throw new Error(
            `Upgrade copy differs in ${table}: ${got[table]} != ${n}`
          )
      const check = copy.pragma("integrity_check", { simple: true })
      if (check !== "ok") throw new Error(`Upgrade copy is damaged: ${check}`)
      copy.pragma("wal_checkpoint(TRUNCATE)")
      copy.pragma("journal_mode = DELETE")
      // Rebuild so nothing of the dropped account tables stays on free pages.
      copy.exec("vacuum")
    } catch (error) {
      copy.close()
      rmSync(temp, { force: true })
      throw error
    }
    copy.close()
    const fd = openSync(temp, "r")
    fsyncSync(fd)
    closeSync(fd)
    renameSync(temp, registry.fileOf(id))

    sqlite.pragma("foreign_keys = OFF")
    try {
      sqlite.transaction(() => {
        sqlite
          .prepare("insert into workspaces (id, name) values (?, ?)")
          .run(id, users[0] ? ownerName(users[0].id) : "Personal")
        for (const user of users) {
          sqlite
            .prepare(
              "insert into memberships (workspace_id, user_id, role) values (?, ?, 'owner')"
            )
            .run(id, user.id)
          sqlite
            .prepare("update auth_users set role = 'admin' where id = ?")
            .run(user.id)
        }
        for (const name of ledgerTables) sqlite.exec(`drop table "${name}"`)
      })()
    } finally {
      sqlite.pragma("foreign_keys = ON")
    }
    sqlite.exec("vacuum")
    logger.info(
      { workspace: id, tables: ledgerTables.length },
      "moved the ledger into its own workspace file"
    )
    return id
  }
}
