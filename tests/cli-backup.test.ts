import { execFile } from "node:child_process"
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { afterAll, describe, expect, it } from "vitest"
import { createOwner } from "../server/auth"
import { openServer } from "../server/server"
import { serviceInput } from "../shared/domain"

const SECRET = "cli-backup-secret-cli-backup-secret-xx"
const CLI_TIMEOUT = 20_000
const CLI_TEST = { timeout: 30_000 }

const dirs: string[] = []
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function runBackup(dataDir: string, outDir: string) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    execFile(
      process.execPath,
      ["--import", "tsx", "server/cli.ts", "backup", "--out", outDir],
      {
        env: {
          ...process.env,
          DUES_DATA_DIR: dataDir,
          DUES_AUTH_SECRET: SECRET,
          DUES_FX_SYNC: "0",
          DUES_PUSH: "0",
          DUES_FETCH_ICONS: "0",
        },
        timeout: CLI_TIMEOUT,
      },
      (error, stdout, stderr) =>
        error
          ? reject(new Error(stderr || stdout || String(error)))
          : resolve({ stdout, stderr })
    )
  })
}

function verifySqlite(file: string) {
  const db = new Database(file, { readonly: true })
  try {
    expect(db.pragma("quick_check", { simple: true })).toBe("ok")
    expect(db.pragma("journal_mode", { simple: true })).toBe("delete")
  } finally {
    db.close()
  }
}

describe("dues-cli backup", () => {
  it(
    "creates verified SQLite backups, atomically overwrites existing targets, and preserves the old backup on failure",
    async () => {
      process.env.DUES_FX_SYNC = "0"
      process.env.DUES_FETCH_ICONS = "0"
      const dataDir = tempDir("dues-cli-data-")
      const outDir = tempDir("dues-cli-backups-")

      const server = await openServer({
        dataDir,
        migrationsDir: join(process.cwd(), "drizzle"),
        controlMigrationsDir: join(process.cwd(), "drizzle-control"),
        authSecret: SECRET,
      })
      const owner = await createOwner(server.auth, {
        name: "Owner",
        username: "owner",
        password: "owner password 123",
      })
      const ws = server.control.createWorkspace(owner.id, "Home")
      server.workspaces
        .ledger(ws.id)
        .store.createService(serviceInput.parse({ name: "Initial Service" }))
      server.close()

      // First backup: produces verified control + workspace SQLite databases.
      await runBackup(dataDir, outDir)
      const day = new Date().toISOString().slice(0, 10)
      const target = join(outDir, `dues-${day}`)
      const controlCopy = join(target, "dues.db")
      const ledgerCopy = join(target, "workspaces", `${ws.id}.db`)
      expect(existsSync(controlCopy)).toBe(true)
      expect(existsSync(ledgerCopy)).toBe(true)
      verifySqlite(controlCopy)
      verifySqlite(ledgerCopy)
      expect(
        readdirSync(outDir).filter((name) => name.startsWith(".dues-"))
      ).toEqual([])

      // Add a second service, then overwrite the same day's target atomically.
      const reopened = await openServer({
        dataDir,
        migrationsDir: join(process.cwd(), "drizzle"),
        controlMigrationsDir: join(process.cwd(), "drizzle-control"),
        authSecret: SECRET,
      })
      reopened.workspaces
        .ledger(ws.id)
        .store.createService(serviceInput.parse({ name: "Updated Service" }))
      reopened.close()

      await runBackup(dataDir, outDir)
      verifySqlite(controlCopy)
      verifySqlite(ledgerCopy)
      const readNames = (file: string) => {
        const db = new Database(file, { readonly: true })
        try {
          return db
            .prepare("select name from services order by name")
            .pluck()
            .all()
        } finally {
          db.close()
        }
      }
      expect(readNames(ledgerCopy)).toEqual([
        "Initial Service",
        "Updated Service",
      ])
      expect(
        readdirSync(outDir).filter((name) => name.startsWith(".dues-"))
      ).toEqual([])

      // Plant a marker inside the valid backup and provoke a backup failure
      // (missing workspace ledger file): the existing target must remain intact.
      const marker = join(target, "keep-marker.txt")
      writeFileSync(marker, "intact")
      rmSync(join(dataDir, "workspaces", `${ws.id}.db`))
      await expect(runBackup(dataDir, outDir)).rejects.toThrow(/missing/i)

      expect(existsSync(target)).toBe(true)
      expect(existsSync(marker)).toBe(true)
      verifySqlite(controlCopy)
      verifySqlite(ledgerCopy)
      expect(readNames(ledgerCopy)).toEqual([
        "Initial Service",
        "Updated Service",
      ])
      expect(
        readdirSync(outDir).filter((name) => name.startsWith(".dues-"))
      ).toEqual([])
    },
    CLI_TEST.timeout
  )
})
