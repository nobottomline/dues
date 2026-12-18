import { execFile } from "node:child_process"
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { afterAll, describe, expect, it } from "vitest"
import { createOwner } from "../server/auth"
import { NewerDatabaseError } from "../server/db/client"
import { openServer, type Server } from "../server/server"
import { serviceInput } from "../shared/domain"

const SECRET = "update-data-secret-update-data-secret"
const MIGRATIONS = join(process.cwd(), "drizzle")
const CONTROL_MIGRATIONS = join(process.cwd(), "drizzle-control")
const CLI_TEST = 60_000
/** A migration from a version of Dues after this one. */
const FUTURE = 4_102_444_800_000

const dirs: string[] = []
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

process.env.DUES_FX_SYNC = "0"
process.env.DUES_FETCH_ICONS = "0"

const open = (dataDir: string, migrationsDir = MIGRATIONS) =>
  openServer({
    dataDir,
    migrationsDir,
    controlMigrationsDir: CONTROL_MIGRATIONS,
    authSecret: SECRET,
  })

/** A data directory with an owner and the given workspaces, closed. */
async function seed(names: string[], migrationsDir = MIGRATIONS) {
  const dataDir = tempDir("dues-update-data-")
  const server = await open(dataDir, migrationsDir)
  const owner = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 123",
  })
  const ids = names.map((name) => {
    const ws = server.control.createWorkspace(owner.id, name)
    server.workspaces
      .ledger(ws.id)
      .store.createService(serviceInput.parse({ name: `${name} service` }))
    return ws.id
  })
  server.close()
  return { dataDir, ids }
}

const ledgerFile = (dataDir: string, id: string) =>
  join(dataDir, "workspaces", `${id}.db`)

/** Records a migration this binary does not have, as a newer Dues would. */
function writeFutureMigration(file: string, table: string) {
  const db = new Database(file)
  try {
    db.prepare(
      `insert into "${table}" (hash, created_at) values ('future', ?)`
    ).run(FUTURE)
  } finally {
    db.close()
  }
}

function serviceNames(file: string) {
  const db = new Database(file, { readonly: true })
  try {
    return db.prepare("select name from services order by name").pluck().all()
  } finally {
    db.close()
  }
}

function migrationCount(file: string) {
  const db = new Database(file, { readonly: true })
  try {
    return db
      .prepare("select count(*) from __drizzle_migrations")
      .pluck()
      .get() as number
  } finally {
    db.close()
  }
}

/** The ledger migrations up to `tag`, as an older version shipped them. */
function olderMigrations(tag: string) {
  const dir = tempDir("dues-older-migrations-")
  const journal = JSON.parse(
    readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8")
  ) as { entries: { tag: string }[] }
  const entries = journal.entries.slice(
    0,
    journal.entries.findIndex((e) => e.tag === tag) + 1
  )
  mkdirSync(join(dir, "meta"))
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ ...journal, entries })
  )
  for (const e of entries)
    copyFileSync(join(MIGRATIONS, `${e.tag}.sql`), join(dir, `${e.tag}.sql`))
  return { dir, count: entries.length }
}

function cli(args: string[], dataDir: string) {
  return new Promise<{ code: number; stdout: string; stderr: string }>(
    (resolve) => {
      execFile(
        process.execPath,
        ["--import", "tsx", "server/cli.ts", ...args],
        {
          env: {
            ...process.env,
            DUES_DATA_DIR: dataDir,
            DUES_AUTH_SECRET: SECRET,
            DUES_FX_SYNC: "0",
            DUES_PUSH: "0",
            DUES_FETCH_ICONS: "0",
          },
          timeout: 30_000,
        },
        (error, stdout, stderr) =>
          resolve({
            code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
            stdout,
            stderr,
          })
      )
    }
  )
}

const lastLine = (text: string) => text.trimEnd().split("\n").at(-1)

describe("databases from a newer version", () => {
  it("takes the newest migration a journal knows, in any order", async () => {
    const { latestKnownMigration } = await import("../server/db/client")
    const dir = tempDir("dues-journal-")
    mkdirSync(join(dir, "meta"))
    writeFileSync(
      join(dir, "meta", "_journal.json"),
      JSON.stringify({
        entries: [
          { tag: "0000_a", when: 100 },
          { tag: "0002_c", when: 300 },
          { tag: "0001_b", when: 200 },
        ],
      })
    )
    expect(latestKnownMigration(dir)).toBe(300)
  })

  it("refuses a control database with a migration this binary lacks", async () => {
    const { dataDir } = await seed([])
    writeFutureMigration(join(dataDir, "dues.db"), "__control_migrations")
    const error = await open(dataDir).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(NewerDatabaseError)
    expect((error as Error).message).toBe(
      "This database was written by a newer version of Dues. Install that version again, or restore the backup taken before the update."
    )
    // Nothing was left open: the file can be locked exclusively.
    const db = new Database(join(dataDir, "dues.db"))
    db.pragma("busy_timeout = 0")
    db.pragma("locking_mode = EXCLUSIVE")
    db.exec("begin exclusive")
    db.exec("rollback")
    db.close()
  })

  it("refuses a newer ledger cleanly, keeps serving others and answers 503 over HTTP", async () => {
    const { dataDir, ids } = await seed(["Newer", "Current"])
    const [newer, current] = ids
    writeFutureMigration(ledgerFile(dataDir, newer), "__drizzle_migrations")
    const server = await open(dataDir)
    try {
      expect(() => server.workspaces.ledger(newer)).toThrow(NewerDatabaseError)
      // Still refused on a second try (no half-open ledger was kept).
      expect(() => server.workspaces.ledger(newer)).toThrow(NewerDatabaseError)
      expect(
        server.workspaces.ledger(current).store.listServices()
      ).toHaveLength(1)

      const { createApp } = await import("../server/app")
      const app = createApp({
        control: server.control,
        workspaces: server.workspaces,
        fx: server.fx,
        auth: server.auth,
        setupToken: () => "setup-token",
      })
      const origin = "http://localhost:5173"
      const signIn = await app.request("/api/session/password", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          login: "owner",
          password: "owner password 123",
        }),
      })
      expect(signIn.status).toBe(200)
      const cookie = signIn.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ")
      const read = (workspace: string) =>
        app.request("/api/v1/catalog", {
          headers: { origin, cookie, "x-dues-workspace": workspace },
        })
      const refused = await read(newer)
      expect(refused.status).toBe(503)
      expect((await refused.json()).error).toMatch(/newer version of Dues/)
      expect((await read(current)).status).toBe(200)
    } finally {
      server.close()
    }
  })

  it("opens databases at this version or older and migrates the older ones", async () => {
    const older = olderMigrations("0025_reference_indexes")
    const { dataDir, ids } = await seed(["Old"], older.dir)
    expect(migrationCount(ledgerFile(dataDir, ids[0]))).toBe(older.count)
    const server = await open(dataDir)
    try {
      expect(
        server.workspaces.ledger(ids[0]).store.listServices()
      ).toHaveLength(1)
    } finally {
      server.close()
    }
    const all = JSON.parse(
      readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8")
    ).entries.length
    expect(migrationCount(ledgerFile(dataDir, ids[0]))).toBe(all)
    // Same version again: opens without change.
    const again = await open(dataDir)
    again.workspaces.ledger(ids[0])
    again.close()
    expect(migrationCount(ledgerFile(dataDir, ids[0]))).toBe(all)
  })
})

describe("restoring a backup it cannot read", () => {
  it.skipIf(process.getuid?.() === 0)(
    "says it cannot read it instead of calling it not a backup",
    async () => {
      const { planRestore } = await import("../server/maintenance")
      const root = mkdtempSync(join(tmpdir(), "dues-restore-eacces-"))
      const backup = join(root, "backup")
      mkdirSync(backup)
      writeFileSync(join(backup, "dues.db"), "")
      chmodSync(backup, 0o000)
      try {
        const migrations = {
          migrationsDir: join(root, "m"),
          controlMigrationsDir: join(root, "c"),
        }
        expect(() =>
          planRestore(join(root, "data"), backup, migrations)
        ).toThrow(
          /Cannot read .*\(EACCES\): run the restore as the user the server runs as/
        )
        expect(() =>
          planRestore(join(root, "data"), join(root, "missing"), migrations)
        ).toThrow(/No backup at/)
      } finally {
        chmodSync(backup, 0o700)
        rmSync(root, { recursive: true, force: true })
      }
    }
  )
})

describe("cli migrate", () => {
  it(
    "migrates every ledger one at a time and reports progress",
    async () => {
      const older = olderMigrations("0025_reference_indexes")
      const { dataDir, ids } = await seed(["One", "Two", "Three"], older.dir)
      const result = await cli(["migrate"], dataDir)
      expect(result.code).toBe(0)
      expect(result.stderr.trim().split("\n")).toEqual([
        "ledger 1/3 migrated",
        "ledger 2/3 migrated",
        "ledger 3/3 migrated",
      ])
      expect(result.stdout.trim()).toBe(
        "Every database is current: 3 of 3 ledgers migrated."
      )
      for (const id of ids)
        expect(migrationCount(ledgerFile(dataDir, id))).toBeGreaterThan(
          older.count
        )
      // SQLite's temporary files went into the data directory, and went.
      expect(existsSync(join(dataDir, "update", "tmp"))).toBe(false)

      const again = await cli(["migrate"], dataDir)
      expect(again.code).toBe(0)
      expect(again.stderr).toContain("ledger 3/3 already up to date")
      expect(again.stdout.trim()).toBe(
        "Every database is current: 0 of 3 ledgers migrated."
      )
    },
    CLI_TEST
  )

  it("closes each ledger after checking it", async () => {
    const older = olderMigrations("0025_reference_indexes")
    const { dataDir, ids } = await seed(["One", "Two"], older.dir)
    const { controlMigrationMark, migrateAll } =
      await import("../server/maintenance")
    const before = controlMigrationMark(dataDir)
    const server: Server = await open(dataDir)
    try {
      const lines: string[] = []
      expect(migrateAll(server, before, (line) => lines.push(line))).toEqual({
        ledgers: 2,
        migrated: 2,
      })
      expect(lines).toEqual(["ledger 1/2 migrated", "ledger 2/2 migrated"])
      // Each file can be locked exclusively: no connection was kept.
      for (const id of ids) {
        const db = new Database(ledgerFile(dataDir, id))
        db.pragma("busy_timeout = 0")
        db.pragma("locking_mode = EXCLUSIVE")
        db.exec("begin exclusive")
        db.exec("rollback")
        db.close()
      }
    } finally {
      server.close()
    }
  })

  it(
    "fails naming the workspace whose ledger cannot be migrated",
    async () => {
      const { dataDir, ids } = await seed(["Fine", "Newer"])
      writeFutureMigration(ledgerFile(dataDir, ids[1]), "__drizzle_migrations")
      const result = await cli(["migrate"], dataDir)
      expect(result.code).not.toBe(0)
      expect(result.stderr).toContain(`Workspace ${ids[1]}:`)
      expect(result.stderr).toContain("newer version of Dues")
      expect(result.stdout).toBe("")

      const control = await seed([])
      writeFutureMigration(
        join(control.dataDir, "dues.db"),
        "__control_migrations"
      )
      const refused = await cli(["migrate"], control.dataDir)
      expect(refused.code).not.toBe(0)
      expect(refused.stderr).toContain("newer version of Dues")
    },
    CLI_TEST
  )

  it(
    "refuses while the server has the data directory open",
    async () => {
      const older = olderMigrations("0025_reference_indexes")
      const { dataDir, ids } = await seed(["Home"], older.dir)
      // An older server still running: a newer binary must not migrate
      // the schema underneath it.
      const server = await open(dataDir, older.dir)
      try {
        const result = await cli(["migrate"], dataDir)
        expect(result.code).not.toBe(0)
        expect(result.stderr).toMatch(/stop the server/)
      } finally {
        server.close()
      }
      expect(migrationCount(ledgerFile(dataDir, ids[0]))).toBe(older.count)
    },
    CLI_TEST
  )
})

describe("cli backup --name", () => {
  it(
    "writes a named set, prints its path, and never replaces or prunes it",
    async () => {
      const { dataDir, ids } = await seed(["Home"])
      const root = join(dataDir, "backups")

      const plain = await cli(["backup"], dataDir)
      expect(plain.code).toBe(0)
      const day = new Date().toISOString().slice(0, 10)
      expect(lastLine(plain.stdout)).toBe(join(root, `dues-${day}`))

      // A named set, old enough that a daily one would be pruned.
      const named = await cli(["backup", "--name", "before-move"], dataDir)
      expect(named.code).toBe(0)
      const set = join(root, "before-move")
      expect(lastLine(named.stdout)).toBe(set)
      expect(serviceNames(join(set, "workspaces", `${ids[0]}.db`))).toEqual([
        "Home service",
      ])
      expect(existsSync(join(set, "auth-secret"))).toBe(false)
      const old = new Date("2020-01-01T00:00:00Z")
      utimesSync(set, old, old)
      mkdirSync(join(root, "dues-2020-01-01"))
      utimesSync(join(root, "dues-2020-01-01"), old, old)

      const again = await cli(["backup", "--name", "before-move"], dataDir)
      expect(again.code).not.toBe(0)
      expect(again.stderr).toMatch(/already exists/)

      expect((await cli(["backup"], dataDir)).code).toBe(0)
      expect(existsSync(set)).toBe(true)
      expect(existsSync(join(root, "dues-2020-01-01"))).toBe(false)
      expect(
        readdirSync(root).filter((name) => name.startsWith(".dues-"))
      ).toEqual([])

      for (const bad of [
        ".",
        "..",
        ".hidden",
        "a/b",
        "dues-2026-01-01",
        "x".repeat(101),
      ]) {
        const refused = await cli(["backup", "--name", bad], dataDir)
        expect(refused.code, bad).not.toBe(0)
        expect(refused.stderr, bad).toMatch(/Invalid backup name/)
      }
    },
    CLI_TEST
  )

  it(
    "keeps the three newest pre-update sets in the default directory",
    async () => {
      const { dataDir } = await seed([])
      const root = join(dataDir, "backups")
      mkdirSync(root)
      // As the updater names them: versions and the run, so a retry after
      // a rollback gets a set of its own.
      const stale = [
        "pre-update-1.0.0-to-1.1.0-0f3a9c21",
        "pre-update-1.0.0-to-1.1.0-7be04d1a",
      ]
      const kept = [
        "pre-update-1.0.0-to-1.1.0-c41d88e0",
        "pre-update-1.1.0-to-1.2.0-19ab2f7e",
      ]
      ;[...stale, ...kept].forEach((name, i) => {
        mkdirSync(join(root, name))
        const at = new Date(Date.UTC(2026, 0, 1 + i))
        utimesSync(join(root, name), at, at)
      })
      // Another name is never pruned, however old.
      mkdirSync(join(root, "manual"))
      utimesSync(join(root, "manual"), new Date(0), new Date(0))

      // Into --out: nothing is pruned.
      const out = tempDir("dues-update-out-")
      for (const name of stale) mkdirSync(join(out, name))
      expect(
        (
          await cli(
            [
              "backup",
              "--out",
              out,
              "--name",
              "pre-update-1.2.0-to-1.3.0-5d0e6a93",
            ],
            dataDir
          )
        ).code
      ).toBe(0)
      expect(existsSync(join(out, stale[0]))).toBe(true)

      const result = await cli(
        ["backup", "--name", "pre-update-1.2.0-to-1.3.0-5d0e6a93"],
        dataDir
      )
      expect(result.code).toBe(0)
      expect(
        readdirSync(root)
          .filter((name) => !name.startsWith("."))
          .sort()
      ).toEqual(
        ["manual", ...kept, "pre-update-1.2.0-to-1.3.0-5d0e6a93"].sort()
      )
    },
    CLI_TEST
  )
})

describe("cli restore", () => {
  it(
    "puts a backup back and keeps what it replaced",
    async () => {
      const { dataDir, ids } = await seed(["Home"])
      const [id] = ids
      const made = await cli(["backup", "--name", "pre-update-test"], dataDir)
      expect(made.code).toBe(0)
      const set = lastLine(made.stdout)!

      // Change after the backup: a service and a key that goes missing.
      const server = await open(dataDir)
      server.workspaces
        .ledger(id)
        .store.createService(serviceInput.parse({ name: "Later service" }))
      server.close()
      writeFileSync(join(set, "share-links.key"), "share-key\n")
      writeFileSync(join(set, "channels.key"), "backup-channel-key\n")
      writeFileSync(join(dataDir, "channels.key"), "live-channel-key\n")
      expect(serviceNames(ledgerFile(dataDir, id))).toEqual([
        "Home service",
        "Later service",
      ])

      // Without --yes it only says what it would do.
      const dry = await cli(["restore", set], dataDir)
      expect(dry.code).toBe(0)
      expect(dry.stdout).toContain(`Would restore dues.db and 1 ledger`)
      expect(dry.stdout).toContain("share-links.key would be copied")
      expect(dry.stdout).not.toContain("channels.key")
      expect(existsSync(join(dataDir, "update"))).toBe(false)
      expect(serviceNames(ledgerFile(dataDir, id))).toHaveLength(2)

      const done = await cli(["restore", set, "--yes"], dataDir)
      expect(done.code, done.stderr).toBe(0)
      const replaced = lastLine(done.stdout)!
      expect(replaced).toMatch(
        new RegExp(`^${join(dataDir, "update", "replaced-")}`)
      )
      expect(done.stderr).toContain("ledger 1/1 restored")

      expect(serviceNames(ledgerFile(dataDir, id))).toEqual(["Home service"])
      expect(serviceNames(join(replaced, "workspaces", `${id}.db`))).toEqual([
        "Home service",
        "Later service",
      ])
      expect(existsSync(join(replaced, "dues.db"))).toBe(true)
      for (const file of [
        join(dataDir, "dues.db"),
        ledgerFile(dataDir, id),
        join(dataDir, "share-links.key"),
      ])
        expect(statSync(file).mode & 0o777).toBe(0o600)
      expect(readFileSync(join(dataDir, "share-links.key"), "utf8")).toBe(
        "share-key\n"
      )
      expect(readFileSync(join(dataDir, "channels.key"), "utf8")).toBe(
        "live-channel-key\n"
      )

      // The restored directory opens and signs in as before.
      const reopened = await open(dataDir)
      try {
        expect(
          reopened.workspaces.ledger(id).store.listServices()
        ).toHaveLength(1)
      } finally {
        reopened.close()
      }
    },
    CLI_TEST
  )

  it(
    "refuses while the server has the data open, and backups it cannot use",
    async () => {
      const { dataDir, ids } = await seed(["Home"])
      const set = lastLine((await cli(["backup"], dataDir)).stdout)!

      const server = await open(dataDir)
      try {
        server.workspaces.ledger(ids[0])
        const busy = await cli(["restore", set, "--yes"], dataDir)
        expect(busy.code).not.toBe(0)
        expect(busy.stderr).toMatch(/stop the server/)
        expect(existsSync(join(dataDir, "update"))).toBe(false)
      } finally {
        server.close()
      }

      const notBackup = await cli(
        ["restore", tempDir("dues-empty-"), "--yes"],
        dataDir
      )
      expect(notBackup.stderr).toMatch(/not a Dues backup/)

      writeFutureMigration(
        join(set, "workspaces", `${ids[0]}.db`),
        "__drizzle_migrations"
      )
      const newer = await cli(["restore", set, "--yes"], dataDir)
      expect(newer.code).not.toBe(0)
      expect(newer.stderr).toMatch(/newer version of Dues/)
      expect(existsSync(join(dataDir, "update"))).toBe(false)
      expect(serviceNames(ledgerFile(dataDir, ids[0]))).toEqual([
        "Home service",
      ])
    },
    CLI_TEST
  )
})

/** Writes to a database and dies before anything checkpoints its WAL. */
function crashWithWal(file: string, sql: string) {
  return new Promise<void>((resolve) => {
    execFile(
      process.execPath,
      [
        "-e",
        `const D = require("better-sqlite3")
         const db = new D(process.argv[1])
         db.pragma("wal_autocheckpoint = 0")
         db.exec(process.argv[2])
         process.kill(process.pid, "SIGKILL")`,
        file,
        sql,
      ],
      () => resolve()
    )
  })
}

describe("cli backup --offline", () => {
  it(
    "refuses while the server runs, then copies whole files with their WAL folded in",
    async () => {
      const { dataDir, ids } = await seed(["Home"])
      const ledger = ledgerFile(dataDir, ids[0])
      const server = await open(dataDir)
      try {
        const busy = await cli(
          ["backup", "--offline", "--name", "pre-update-x"],
          dataDir
        )
        expect(busy.code).not.toBe(0)
        expect(busy.stderr).toMatch(/stop the server/)
      } finally {
        server.close()
      }
      expect(existsSync(join(dataDir, "backups", "pre-update-x"))).toBe(false)

      await crashWithWal(ledger, "update services set name = 'Crashed service'")
      expect(statSync(`${ledger}-wal`).size).toBeGreaterThan(0)

      const made = await cli(
        ["backup", "--offline", "--name", "pre-update-x"],
        dataDir
      )
      expect(made.code, made.stderr).toBe(0)
      const set = lastLine(made.stdout)!
      expect(set).toBe(join(dataDir, "backups", "pre-update-x"))
      const copy = join(set, "workspaces", `${ids[0]}.db`)
      expect(serviceNames(copy)).toEqual(["Crashed service"])
      expect(existsSync(`${copy}-wal`)).toBe(false)
      const db = new Database(copy, { readonly: true })
      try {
        expect(db.pragma("journal_mode", { simple: true })).toBe("delete")
      } finally {
        db.close()
      }
      // The set restores like an online one.
      const restored = await cli(["restore", set, "--yes"], dataDir)
      expect(restored.code, restored.stderr).toBe(0)
    },
    CLI_TEST
  )
})

describe("cli restore, the hard cases", () => {
  it(
    "restores over a damaged dues.db, unless a process still has the directory open",
    async () => {
      const { dataDir, ids } = await seed(["Home"])
      const set = lastLine((await cli(["backup"], dataDir)).stdout)!
      // What a migration that died on a full disk can leave.
      writeFileSync(join(dataDir, "dues.db"), "not a database\n".repeat(512))
      for (const suffix of ["-wal", "-shm"])
        rmSync(join(dataDir, `dues.db${suffix}`), { force: true })

      const { holdDataDir } = await import("../server/data-dir")
      const held = holdDataDir(dataDir)
      try {
        const busy = await cli(["restore", set, "--yes"], dataDir)
        expect(busy.code).not.toBe(0)
        expect(busy.stderr).toMatch(/stop the server/)
      } finally {
        held.release()
      }

      const done = await cli(["restore", set, "--yes"], dataDir)
      expect(done.code, done.stderr).toBe(0)
      const server = await open(dataDir)
      try {
        expect(
          server.workspaces.ledger(ids[0]).store.listServices()
        ).toHaveLength(1)
      } finally {
        server.close()
      }
    },
    CLI_TEST
  )

  it(
    "keeps the two newest sets of replaced databases",
    async () => {
      const { dataDir } = await seed(["Home"])
      const set = lastLine((await cli(["backup"], dataDir)).stdout)!
      const kept: string[] = []
      for (let i = 0; i < 3; i++) {
        const done = await cli(["restore", set, "--yes"], dataDir)
        expect(done.code, done.stderr).toBe(0)
        kept.push(lastLine(done.stdout)!)
      }
      expect(
        readdirSync(join(dataDir, "update"))
          .map((name) => join(dataDir, "update", name))
          .sort()
      ).toEqual(kept.slice(1).sort())
    },
    CLI_TEST
  )
})

describe("opening a data directory", () => {
  it(
    "refuses one a restore left unfinished",
    async () => {
      const { dataDir } = await seed(["Home"])
      writeFileSync(
        join(dataDir, ".restoring"),
        JSON.stringify({
          source: "/backups/x",
          replaced: [join(dataDir, "update", "replaced-x")],
          startedAt: "2026-01-01T00:00:00.000Z",
        })
      )
      await expect(open(dataDir)).rejects.toThrow(
        /restore of this data directory did not finish.*replaced-x/
      )
      const migrate = await cli(["migrate"], dataDir)
      expect(migrate.code).not.toBe(0)
      expect(migrate.stderr).toMatch(/did not finish/)
    },
    CLI_TEST
  )

  it(
    "stays shut after an update that could not put the data back, until a restore",
    async () => {
      const { dataDir } = await seed(["Home"])
      const backupDir = lastLine(
        (await cli(["backup", "--name", "pre-update-test"], dataDir)).stdout
      )!
      writeFileSync(
        join(dataDir, ".update-failed"),
        JSON.stringify({
          id: "x",
          from: "1.0.0",
          to: "1.1.0",
          backup: backupDir,
        })
      )
      await expect(open(dataDir)).rejects.toThrow(
        /could not put this data directory back/
      )
      for (const args of [["migrate"], ["backup", "--offline"], ["users"]]) {
        const refused = await cli(args, dataDir)
        expect(refused.code).not.toBe(0)
        expect(refused.stderr).toContain(backupDir)
      }
      const restored = await cli(["restore", backupDir, "--yes"], dataDir)
      expect(restored.code).toBe(0)
      expect(existsSync(join(dataDir, ".update-failed"))).toBe(false)
      const server = await open(dataDir)
      server.close()
    },
    CLI_TEST
  )

  it("refuses one whose dues.db is gone while ledgers remain, and makes no new one", async () => {
    const { dataDir } = await seed(["Home"])
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(join(dataDir, `dues.db${suffix}`), { force: true })
    await expect(open(dataDir)).rejects.toThrow(/dues\.db is missing/)
    expect(existsSync(join(dataDir, "dues.db"))).toBe(false)
  })

  it(
    "waits for a restore holding the data lock instead of opening files under it",
    async () => {
      // The data a restore is about to put in place, on the same filesystem.
      const source = (await seed(["Restored"])).dataDir
      const dataDir = tempDir("dues-restoring-")
      const { spawn } = await import("node:child_process")
      const child = spawn(
        process.execPath,
        [
          "-e",
          `const D = require("better-sqlite3")
         const { renameSync } = require("node:fs")
         const { join } = require("node:path")
         const [dataDir, source] = process.argv.slice(1)
         const lock = new D(join(dataDir, "migrate.lock"))
         lock.exec("begin exclusive")
         console.log("locked")
         setTimeout(() => {
           renameSync(join(source, "dues.db"), join(dataDir, "dues.db"))
           renameSync(join(source, "workspaces"), join(dataDir, "workspaces"))
           lock.exec("rollback")
           lock.close()
         }, 1000)`,
          dataDir,
          source,
        ],
        { stdio: ["ignore", "pipe", "inherit"] }
      )
      const exited = new Promise((resolve) => child.on("exit", resolve))
      await new Promise<void>((resolve) =>
        child.stdout.on("data", (chunk: Buffer) => {
          if (chunk.toString().includes("locked")) resolve()
        })
      )
      // Opened while the files are being swapped: it must see the restored
      // ones, not an empty dues.db of its own that the swap then unlinks.
      const server = await open(dataDir)
      try {
        expect(
          server.sqlite.prepare("select count(*) from auth_users").pluck().get()
        ).toBe(1)
        expect(
          server.sqlite.prepare("select name from workspaces").pluck().all()
        ).toEqual(["Restored"])
      } finally {
        server.close()
      }
      await exited
    },
    CLI_TEST
  )
})
