import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { createAuth, migrateAuth, type Auth } from "./auth"
import { adoptPasskeys } from "./sign-ins"
import { Control } from "./control"
import {
  createControlDb,
  optimize,
  runControlMigrations,
  type ControlDb,
  type Db,
} from "./db/client"
import { FxService } from "./fx/sync"
import { logger } from "./logger"
import { Channels } from "./channels/store"
import { Notifications } from "./notifications"
import { loadSecretBox } from "./sealed"
import { assertOpenable, holdDataDir, withDataLock } from "./data-dir"
import { upgradeSingleLedger, Workspaces } from "./workspaces"
import type Database from "better-sqlite3"
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider"

export type Server = {
  sqlite: Database.Database
  db: ControlDb
  auth: Auth
  workspaces: Workspaces
  control: Control
  fx: FxService
  notifications: Notifications
  channels: Channels
  close(): void
}

type OpenOptions = {
  dataDir: string
  migrationsDir: string
  controlMigrationsDir: string
  authSecret: string
  /** DUES_CHANNELS_KEY; else the key file in the data directory. */
  channelsKey?: string
  /** Tests stub the network that OAuth client metadata comes from. */
  fetchClientMetadata?: ClientMetadataResourceFetch
}

/**
 * Opens a data directory: the control database (`dues.db`), the auth
 * tables in it, and the workspace ledgers next to it. Upgrades a
 * single-ledger data directory on the way. Shared by the server, the CLI
 * and the tests, so they all see the same layout.
 */
export async function openServer(options: OpenOptions): Promise<Server> {
  // Every file Dues creates (databases, their WAL, backups) is private to
  // the server's own user, with or without systemd's UMask.
  process.umask(0o077)
  mkdirSync(options.dataDir, { recursive: true, mode: 0o700 })
  // Taken before any database file is opened or made: a restore holds it
  // while it swaps the files, and a process that opened dues.db first would
  // keep a file the restore then moves aside (or make an empty one).
  return withDataLock(options.dataDir, () => open(options))
}

async function open(options: OpenOptions): Promise<Server> {
  assertOpenable(options.dataDir)
  const presence = holdDataDir(options.dataDir)
  let controlDb: ReturnType<typeof createControlDb>
  try {
    controlDb = createControlDb(join(options.dataDir, "dues.db"))
  } catch (error) {
    presence.release()
    throw error
  }
  const { sqlite, db } = controlDb
  let opened: Workspaces | undefined
  const closeControl = () => {
    try {
      sqlite.close()
    } catch (error) {
      logger.warn(
        { error: String(error) },
        "could not close the control database"
      )
      throw error
    }
    presence.release()
  }
  // The ledgers first, then the control database, only once every ledger
  // is closed and the files of deleted ones removed: removing a file checks
  // its registration there. Each failure is logged and thrown, and what
  // failed stays for a caller that calls close() again (tests do); the
  // server process exits after its one call.
  const close = () => {
    opened?.close()
    closeControl()
  }
  let auth: Auth | undefined
  try {
    auth = createAuth(sqlite, options.authSecret, {
      fetchClientMetadata: options.fetchClientMetadata,
    })
    const workspaces = new Workspaces(
      db,
      options.dataDir,
      options.migrationsDir
    )
    opened = workspaces
    // Schema changes and the single-ledger upgrade, under the data lock
    // openServer() holds (the server and the CLI can start together).
    runControlMigrations(db, options.controlMigrationsDir)
    await migrateAuth(auth)
    // Better Auth's plugins finish starting in the background (the OAuth
    // provider seeds its resource table): wait for them here, so a short
    // CLI command does not close the database under them.
    await auth.$context
    upgradeSingleLedger(sqlite, workspaces, (userId) => {
      const row = sqlite
        .prepare("select name from auth_users where id = ?")
        .get(userId) as { name: string } | undefined
      return row?.name?.trim() || "Personal"
    })
    giveUsernames(sqlite)
    adoptPasskeys(sqlite)
    optimize(sqlite)

    const control = new Control(db, sqlite, auth, workspaces)
    const fx = new FxService(db as unknown as Db, () =>
      workspaces.all().map((l) => l.db)
    )
    return {
      sqlite,
      db,
      auth,
      workspaces,
      control,
      fx,
      notifications: new Notifications(db, sqlite),
      // The key is read on first use: a server with channels off (or the
      // demo) neither creates nor needs it.
      channels: new Channels(db, sqlite, () =>
        loadSecretBox(options.dataDir, options.channelsKey)
      ),
      close,
    }
  } catch (error) {
    // A start that fails leaves nothing open behind it, the control
    // database included. Its own error is the one reported. Better Auth
    // finishes starting first, so nothing of it touches a closed database.
    await auth?.$context.catch(() => {})
    try {
      opened?.close()
    } catch {
      // Logged by Workspaces.close().
    }
    try {
      closeControl()
    } catch {
      // Logged by closeControl().
    }
    throw error
  }
}

/**
 * Accounts from before usernames get one from their email (the first owner
 * signed in with a password alone and has `owner@dues.local`, so: "owner").
 */
function giveUsernames(sqlite: Database.Database) {
  const users = sqlite
    .prepare("select id, email from auth_users where username is null")
    .all() as { id: string; email: string }[]
  const taken = new Set(
    (
      sqlite
        .prepare("select username from auth_users where username is not null")
        .all() as { username: string }[]
    ).map((u) => u.username)
  )
  for (const user of users) {
    const base =
      user.email
        .split("@")[0]
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, "")
        .replace(/[._-]{2,}/g, "-")
        .replace(/^[._-]+|[._-]+$/g, "")
        .slice(0, 24)
        .replace(/[._-]+$/, "")
        .padEnd(3, "0") || "user"
    let name = base
    for (let i = 2; taken.has(name); i++) name = `${base}${i}`
    taken.add(name)
    sqlite
      .prepare(
        'update auth_users set username = ?, "displayUsername" = ? where id = ?'
      )
      .run(name, name, user.id)
  }
}
