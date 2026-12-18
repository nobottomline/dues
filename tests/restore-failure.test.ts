import * as fs from "node:fs"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, afterEach, expect, it, vi } from "vitest"

/** Filesystem calls a test makes fail, by the path they act on. */
const inject = vi.hoisted(() => ({
  rename: null as null | ((from: string) => string | null),
  copy: null as null | ((to: string) => string | null),
}))

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>()
  const fail = (code: string) =>
    Object.assign(new Error(`${code}: injected failure`), { code })
  return {
    ...actual,
    renameSync: (from: fs.PathLike, to: fs.PathLike) => {
      const code = inject.rename?.(String(from))
      if (code) throw fail(code)
      return actual.renameSync(from, to)
    },
    copyFileSync: (from: fs.PathLike, to: fs.PathLike, mode?: number) => {
      const code = inject.copy?.(String(to))
      if (code) throw fail(code)
      return actual.copyFileSync(from, to, mode)
    },
  }
})

const { createOwner } = await import("../server/auth")
const { backup, planRestore, restore } = await import("../server/maintenance")
const { openServer } = await import("../server/server")
const { serviceInput } = await import("../shared/domain")

process.env.DUES_FX_SYNC = "0"
process.env.DUES_FETCH_ICONS = "0"

const migrations = {
  migrationsDir: join(process.cwd(), "drizzle"),
  controlMigrationsDir: join(process.cwd(), "drizzle-control"),
}
const dirs: string[] = []

afterEach(() => {
  inject.rename = null
  inject.copy = null
})
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

const open = (dataDir: string) =>
  openServer({ dataDir, ...migrations, authSecret: "restore-failure-secret" })

/** A data directory with one workspace and a backup taken before a change. */
async function prepare() {
  const dataDir = mkdtempSync(join(tmpdir(), "dues-restore-failure-"))
  dirs.push(dataDir)
  const server = await open(dataDir)
  const owner = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 123",
  })
  const { id } = server.control.createWorkspace(owner.id, "Home")
  server.workspaces
    .ledger(id)
    .store.createService(serviceInput.parse({ name: "Before" }))
  server.close()
  const set = await backup(dataDir, { name: "pre-update-test" })
  const later = await open(dataDir)
  later.workspaces
    .ledger(id)
    .store.createService(serviceInput.parse({ name: "After" }))
  later.close()
  return { dataDir, id, set }
}

/** The live data is exactly what it was before the failed restore. */
async function expectUntouched(dataDir: string, id: string) {
  expect(fs.existsSync(join(dataDir, ".restoring"))).toBe(false)
  expect(readdirSync(join(dataDir, "update"))).toEqual([])
  const server = await open(dataDir)
  try {
    expect(
      server.workspaces
        .ledger(id)
        .store.listServices()
        .map((s) => s.name)
        .sort()
    ).toEqual(["After", "Before"])
  } finally {
    server.close()
  }
}

it("moves back only what it moved when setting the ledgers aside fails", async () => {
  const { dataDir, id, set } = await prepare()
  const plan = planRestore(dataDir, set, migrations)
  // dues.db moves aside, then workspaces/ cannot (a mount, a busy file).
  inject.rename = (from) =>
    from === join(dataDir, "workspaces") ? "EBUSY" : null
  await expect(restore(dataDir, plan, () => {})).rejects.toThrow(/EBUSY/)
  inject.rename = null
  await expectUntouched(dataDir, id)
})

it("removes only what it made when copying a ledger in fails", async () => {
  const { dataDir, id, set } = await prepare()
  const plan = planRestore(dataDir, set, migrations)
  inject.copy = (to) => (to.endsWith(`${id}.db`) ? "ENOSPC" : null)
  await expect(restore(dataDir, plan, () => {})).rejects.toThrow(/ENOSPC/)
  inject.copy = null
  await expectUntouched(dataDir, id)
})

it("leaves the marker and names the set aside when putting back fails too", async () => {
  const { dataDir, set } = await prepare()
  const plan = planRestore(dataDir, set, migrations)
  inject.copy = (to) => (to.endsWith("dues.db") ? "ENOSPC" : null)
  inject.rename = (from) =>
    from.includes(`${join("update", "replaced-")}`) ? "EIO" : null
  const error = await restore(dataDir, plan, () => {}).catch((e: Error) => e)
  inject.rename = null
  inject.copy = null
  expect(String(error)).toMatch(
    /ENOSPC.*Putting the previous databases back failed too.*replaced-/
  )
  // Nothing opens the half-restored directory.
  expect(fs.existsSync(join(dataDir, ".restoring"))).toBe(true)
  await expect(open(dataDir)).rejects.toThrow(/did not finish/)
})
