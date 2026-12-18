import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { afterAll, expect, it, vi } from "vitest"

// A start that fails leaves no SQLite connection open, even one that failed
// while being set up.

// Every connection opened, to check it was closed.
const connections = vi.hoisted(() => [] as { open: boolean; name: string }[])

vi.mock("better-sqlite3", async (load) => {
  const { default: Database } = await load<{
    default: typeof import("better-sqlite3")
  }>()
  class Recorded extends Database {
    constructor(...args: ConstructorParameters<typeof Database>) {
      super(...args)
      connections.push(this as unknown as { open: boolean; name: string })
    }
  }
  return { default: Recorded }
})

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

async function open(
  dataDir: string,
  controlMigrationsDir = join(process.cwd(), "drizzle-control")
) {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  return openServer({
    dataDir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir,
    authSecret: "open-server-secret-open-server-secret-x",
  })
}

const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "dues-open-server-"))
  dirs.push(dir)
  return dir
}

it("closes the control database when it is not a SQLite file", async () => {
  const dataDir = tempDir()
  const file = join(dataDir, "dues.db")
  writeFileSync(file, "not a database\n".repeat(512))
  const before = connections.length

  await expect(open(dataDir)).rejects.toThrow(/not a database/)
  // Locks on the data directory come and go; one connection was dues.db.
  const failed = connections.slice(before).filter((c) => c.name === file)
  expect(failed).toHaveLength(1)
  expect(failed[0].open).toBe(false)
  expect(connections.slice(before).every((c) => !c.open)).toBe(true)

  // Once the file is replaced, the same directory starts.
  rmSync(file)
  const server = await open(dataDir)
  server.close()
  expect(connections.slice(before).every((c) => !c.open)).toBe(true)
})

// Pins the order of a failed start: ledgers first, then the control database.
it("reports the start's own error and closes the control database when a ledger close fails", async () => {
  const dataDir = tempDir()
  const { Workspaces } = await import("../server/workspaces")
  const close = vi
    .spyOn(Workspaces.prototype, "close")
    .mockImplementation(() => {
      throw new Error("close failed")
    })
  const before = connections.length
  let closes: number
  try {
    await expect(open(dataDir, join(dataDir, "no-migrations"))).rejects.toThrow(
      /no-migrations|meta\/_journal/
    )
    closes = close.mock.calls.length
  } finally {
    close.mockRestore()
  }
  expect(closes).toBe(1)
  const failed = connections.slice(before)
  expect(failed.length).toBeGreaterThan(0)
  expect(failed.every((c) => !c.open)).toBe(true)
})

it("closes a ledger whose opening fails after migrating, and opens it once the cause is gone", async () => {
  const server = await open(tempDir())
  try {
    const { workspaces } = server
    const id = workspaces.create("Ledger", "someone").id
    workspaces.close()
    // A ledger that refuses the default categories fails in SpendingStore,
    // after the migrations.
    const raw = new Database(workspaces.fileOf(id))
    raw.exec(
      "create trigger refuse before insert on categories begin select raise(abort, 'categories refused'); end"
    )
    raw.close()

    const before = connections.length
    for (let attempt = 0; attempt < 3; attempt++)
      expect(() => workspaces.ledger(id)).toThrow(/categories refused/)
    const failed = connections.slice(before)
    expect(failed).toHaveLength(3)
    expect(failed.every((c) => !c.open)).toBe(true)

    const fix = new Database(workspaces.fileOf(id))
    fix.exec("drop trigger refuse")
    fix.close()
    expect(workspaces.ledger(id).sqlite.open).toBe(true)
  } finally {
    server.close()
  }
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("reports the open error, not the cleanup's, when a new ledger cannot be made", async () => {
  const server = await open(tempDir())
  const { workspaces } = server
  const before = connections.length
  chmodSync(workspaces.dir, 0o000)
  try {
    expect(() => workspaces.create("Ledger", "someone")).toThrow(
      /unable to open database file/
    )
  } finally {
    chmodSync(workspaces.dir, 0o700)
    server.close()
  }
  expect(connections.slice(before).every((c) => !c.open)).toBe(true)
})

it("closes every ledger when one close fails, and that one on the next close", async () => {
  const server = await open(tempDir())
  const { workspaces } = server
  const first = workspaces.create("First", "someone")
  const second = workspaces.create("Second", "someone")
  // better-sqlite3 refuses to close a connection with a statement running.
  const running = first.sqlite.prepare("select * from categories").iterate()
  running.next()
  try {
    expect(() => workspaces.close()).toThrow(/busy/)
    expect(second.sqlite.open).toBe(false)
    expect(first.sqlite.open).toBe(true)
    // Still the workspace's ledger; the closed one opens again.
    expect(workspaces.ledger(first.id)).toBe(first)
    expect(workspaces.ledger(second.id)).not.toBe(second)
  } finally {
    running.return?.()
  }
  server.close()
  expect(first.sqlite.open).toBe(false)
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("opens no second connection to a ledger that failed to close", async () => {
  const server = await open(tempDir())
  const { workspaces } = server
  const ledger = workspaces.create("Ledger", "someone")
  const file = workspaces.fileOf(ledger.id)
  const running = ledger.sqlite.prepare("select * from categories").iterate()
  running.next()
  const before = connections.length
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      expect(() => workspaces.close()).toThrow(/busy/)
      expect(workspaces.ledger(ledger.id)).toBe(ledger)
    }
    expect(connections.length).toBe(before)
    // Deleting it while the statement runs leaves the file in place.
    await expect(workspaces.remove(ledger.id)).rejects.toThrow(/busy/)
    expect(existsSync(file)).toBe(true)
    expect(connections.length).toBe(before)
  } finally {
    running.return?.()
  }
  server.close()
  expect(ledger.sqlite.open).toBe(false)
  // Deleted and copied to the trash: the files go once it closes.
  expect(existsSync(file)).toBe(false)
  expect(readdirSync(workspaces.trash)).toHaveLength(1)
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("opens no second connection while a rolled-back deletion is archived", async () => {
  const server = await open(tempDir())
  const { workspaces } = server
  const ledger = workspaces.create("Ledger", "someone")
  const file = workspaces.fileOf(ledger.id)
  const running = ledger.sqlite.prepare("select * from categories").iterate()
  running.next()
  const before = connections.length
  let removing: Promise<void> | undefined
  try {
    expect(() =>
      workspaces.control.transaction(() => {
        removing = workspaces.remove(ledger.id)
        throw new Error("rolled back")
      })
    ).toThrow("rolled back")
    // Back while the copy is made: served by its one connection.
    expect(workspaces.ledger(ledger.id)).toBe(ledger)
    await removing
    expect(connections.length).toBe(before)
    expect(existsSync(file)).toBe(true)
    // The connection that cannot close is still tracked.
    expect(() => workspaces.close()).toThrow(/busy/)
    expect(workspaces.ledger(ledger.id)).toBe(ledger)
    // A committed deletion now: still running, so the file stays.
    await expect(workspaces.remove(ledger.id)).rejects.toThrow(/busy/)
    expect(workspaces.exists(ledger.id)).toBe(false)
    expect(existsSync(file)).toBe(true)
    expect(connections.length).toBe(before)
  } finally {
    running.return?.()
  }
  server.close()
  expect(ledger.sqlite.open).toBe(false)
  expect(existsSync(file)).toBe(false)
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("keeps the file of a workspace whose deletion rolled back while its ledger could not close", async () => {
  const server = await open(tempDir())
  const { workspaces } = server
  const ledger = workspaces.create("Ledger", "someone")
  const file = workspaces.fileOf(ledger.id)
  const running = ledger.sqlite.prepare("select * from categories").iterate()
  running.next()
  let removing: Promise<void> | undefined
  try {
    expect(() =>
      workspaces.control.transaction(() => {
        removing = workspaces.remove(ledger.id)
        throw new Error("rolled back")
      })
    ).toThrow("rolled back")
    // Called inside a transaction: copied, but nothing closed or removed.
    await removing
    expect(workspaces.exists(ledger.id)).toBe(true)
    expect(workspaces.ledger(ledger.id)).toBe(ledger)
  } finally {
    running.return?.()
  }
  workspaces.close()
  expect(ledger.sqlite.open).toBe(false)
  // Still registered, so its file must stay and open again.
  expect(existsSync(file)).toBe(true)
  expect(workspaces.ledger(ledger.id).sqlite.open).toBe(true)
  server.close()
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("keeps the control database open until the ledgers close, and retries each on the next close", async () => {
  const server = await open(tempDir())
  const ledger = server.workspaces.create("Ledger", "someone")
  const inLedger = ledger.sqlite.prepare("select * from categories").iterate()
  inLedger.next()
  const inControl = server.sqlite.prepare("select * from workspaces").iterate()
  inControl.next()
  const ledgerClose = vi.spyOn(ledger.sqlite, "close")
  const controlClose = vi.spyOn(server.sqlite, "close")
  try {
    let thrown: unknown
    try {
      server.close()
    } catch (error) {
      thrown = error
    }
    // The ledger's failure; the control database is not tried yet.
    expect(ledgerClose.mock.results[0]).toEqual({
      type: "throw",
      value: thrown,
    })
    expect(thrown).toBeInstanceOf(TypeError)
    expect(controlClose).not.toHaveBeenCalled()
    expect(ledger.sqlite.open).toBe(true)
    expect(server.sqlite.open).toBe(true)
    // Still running: the same failure again, nothing lost.
    expect(() => server.close()).toThrow(/busy/)
    expect(controlClose).not.toHaveBeenCalled()
    // The ledger closes; the control database still refuses.
    inLedger.return?.()
    expect(() => server.close()).toThrow(/busy/)
    expect(ledger.sqlite.open).toBe(false)
    expect(server.sqlite.open).toBe(true)
  } finally {
    inLedger.return?.()
    inControl.return?.()
    ledgerClose.mockRestore()
    controlClose.mockRestore()
  }
  server.close()
  expect(ledger.sqlite.open).toBe(false)
  expect(server.sqlite.open).toBe(false)
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("removes a deleted ledger's file on the close after one that failed", async () => {
  const server = await open(tempDir())
  const { workspaces } = server
  const ledger = workspaces.create("Ledger", "someone")
  const file = workspaces.fileOf(ledger.id)
  const running = ledger.sqlite.prepare("select * from categories").iterate()
  running.next()
  try {
    // Deleted and copied, but the connection cannot close yet.
    await expect(workspaces.remove(ledger.id)).rejects.toThrow(/busy/)
    expect(() => server.close()).toThrow(/busy/)
    expect(server.sqlite.open).toBe(true)
    expect(existsSync(file)).toBe(true)
  } finally {
    running.return?.()
  }
  server.close()
  expect(ledger.sqlite.open).toBe(false)
  expect(existsSync(file)).toBe(false)
  expect(readdirSync(workspaces.trash)).toHaveLength(1)
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("removes a deleted ledger's file on a later close when its registration could not be checked", async () => {
  const server = await open(tempDir())
  const { workspaces } = server
  const ledger = workspaces.create("Ledger", "someone")
  const file = workspaces.fileOf(ledger.id)
  const running = ledger.sqlite.prepare("select * from categories").iterate()
  running.next()
  try {
    await expect(workspaces.remove(ledger.id)).rejects.toThrow(/busy/)
  } finally {
    running.return?.()
  }
  // The ledger closes, but the control database fails the check.
  const exists = vi.spyOn(workspaces, "exists").mockImplementation(() => {
    throw new Error("disk I/O error")
  })
  try {
    expect(() => server.close()).toThrow("disk I/O error")
    expect(ledger.sqlite.open).toBe(false)
    expect(server.sqlite.open).toBe(true)
    expect(existsSync(file)).toBe(true)
  } finally {
    exists.mockRestore()
  }
  server.close()
  expect(existsSync(file)).toBe(false)
  expect(server.sqlite.open).toBe(false)
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("reports a deleted ledger's file that cannot be removed, and removes it on a later close", async () => {
  const server = await open(tempDir())
  const { control, workspaces } = server
  const { createOwner } = await import("../server/auth")
  const admin = await createOwner(server.auth, {
    name: "Admin",
    password: "admin password 1234",
  })
  control.createWorkspace(admin.id, "First")
  const spare = control.createWorkspace(admin.id, "Spare")
  const ledger = workspaces.ledger(spare.id)
  const file = workspaces.fileOf(spare.id)
  chmodSync(workspaces.dir, 0o500)
  try {
    await expect(control.deleteWorkspace(spare.id, admin.id)).rejects.toThrow(
      /EACCES/
    )
    expect(workspaces.exists(spare.id)).toBe(false)
    expect(ledger.sqlite.open).toBe(false)
    expect(existsSync(file)).toBe(true)
    expect(readdirSync(workspaces.trash)).toHaveLength(1)
  } finally {
    chmodSync(workspaces.dir, 0o700)
  }
  server.close()
  expect(existsSync(file)).toBe(false)
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("archives deleted workspaces without reading their registration between the commit and the copy", async () => {
  const server = await open(tempDir())
  const { control, workspaces } = server
  const { createOwner } = await import("../server/auth")
  const admin = await createOwner(server.auth, {
    name: "Admin",
    password: "admin password 1234",
  })
  control.createWorkspace(admin.id, "First")
  const spare = control.createWorkspace(admin.id, "Spare").id
  const { token } = control.createInvite(admin.id, { kind: "account", days: 1 })
  const { user, workspaceId: personal } = await control.signUp(
    token,
    { name: "Ned", username: "ned", password: "ned password 1234" },
    () => {}
  )
  const second = control.createWorkspace(user.id, "Second").id
  // Any read of a deleted workspace's registration after the commit and
  // before its own copy completes would fail, as a busy or failing control
  // database would: the deletion must not need one, or it would stop
  // before the copy with the deletion committed. Each workspace's window
  // closes only once its ledger's backup has finished.
  const exists = workspaces.exists.bind(workspaces)
  const copied = new Set<string>()
  const spies: { mockRestore(): void }[] = [
    vi.spyOn(workspaces, "exists").mockImplementation((id) => {
      const registered = exists(id)
      if (
        !registered &&
        !copied.has(id) &&
        !server.sqlite.inTransaction &&
        [spare, personal, second].includes(id)
      )
        throw new Error("disk I/O error")
      return registered
    }),
  ]
  const deleted = async (ids: string[], deleting: () => Promise<void>) => {
    const ledgers = ids.map((id) => workspaces.ledger(id))
    for (const [i, id] of ids.entries()) {
      const backup = ledgers[i].sqlite.backup.bind(ledgers[i].sqlite)
      spies.push(
        vi
          .spyOn(ledgers[i].sqlite, "backup")
          .mockImplementation(async (...args) => {
            const result = await backup(...args)
            copied.add(id)
            return result
          })
      )
    }
    await deleting()
    for (const [i, id] of ids.entries()) {
      expect(copied.has(id)).toBe(true)
      expect(workspaces.exists(id)).toBe(false)
      expect(ledgers[i].sqlite.open).toBe(false)
      expect(existsSync(workspaces.fileOf(id))).toBe(false)
      expect(readdirSync(workspaces.trash).some((f) => f.startsWith(id))).toBe(
        true
      )
    }
  }
  try {
    await deleted([spare], () => control.deleteWorkspace(spare, admin.id))
    await deleted([personal, second], () =>
      control.deleteUser(admin.id, user.id)
    )
  } finally {
    for (const spy of spies) spy.mockRestore()
  }
  expect(control.user(user.id)).toBeFalsy()
  server.close()
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("reports a failed registration check after the commit, and removes the deleted ledger on a later close", async () => {
  const server = await open(tempDir())
  const { control, workspaces } = server
  const { createOwner } = await import("../server/auth")
  const admin = await createOwner(server.auth, {
    name: "Admin",
    password: "admin password 1234",
  })
  control.createWorkspace(admin.id, "First")
  const spare = control.createWorkspace(admin.id, "Spare").id
  const { token } = control.createInvite(admin.id, { kind: "account", days: 1 })
  const { user, workspaceId: personal } = await control.signUp(
    token,
    { name: "Ned", username: "ned", password: "ned password 1234" },
    () => {}
  )
  const second = control.createWorkspace(user.id, "Second").id
  // The first check of a deleted workspace after the commit fails once,
  // wherever it happens (here, as archive() removes the files).
  const exists = workspaces.exists.bind(workspaces)
  let failed: string | undefined
  const spy = vi.spyOn(workspaces, "exists").mockImplementation((id) => {
    const registered = exists(id)
    if (
      !registered &&
      !failed &&
      !server.sqlite.inTransaction &&
      [spare, personal, second].includes(id)
    ) {
      failed = id
      throw new Error("disk I/O error")
    }
    return registered
  })
  const files: string[] = []
  const rejected = async (ids: string[], deleting: () => Promise<void>) => {
    failed = undefined
    const ledgers = ids.map((id) => workspaces.ledger(id))
    await expect(deleting()).rejects.toThrow("disk I/O error")
    // The first workspace archived failed the check: copied and closed,
    // with its file left for close().
    const id = failed
    if (!id) throw new Error("no registration check failed")
    expect(workspaces.exists(id)).toBe(false)
    expect(ledgers[ids.indexOf(id)].sqlite.open).toBe(false)
    expect(existsSync(workspaces.fileOf(id))).toBe(true)
    expect(readdirSync(workspaces.trash).some((f) => f.startsWith(id))).toBe(
      true
    )
    for (const other of ids) expect(workspaces.exists(other)).toBe(false)
    files.push(workspaces.fileOf(id))
  }
  try {
    await rejected([spare], () => control.deleteWorkspace(spare, admin.id))
    await rejected([personal, second], () =>
      control.deleteUser(admin.id, user.id)
    )
  } finally {
    spy.mockRestore()
  }
  server.close()
  for (const file of files) expect(existsSync(file)).toBe(false)
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("keeps a sign-up's own error when its new ledger cannot close, and removes the ledger once it does", async () => {
  const dataDir = tempDir()
  const server = await open(dataDir)
  const { control, workspaces } = server
  const { createOwner } = await import("../server/auth")
  const admin = await createOwner(server.auth, {
    name: "Admin",
    password: "admin password 1234",
  })
  const { token } = control.createInvite(admin.id, { kind: "account", days: 1 })
  const before = new Set(readdirSync(workspaces.dir))
  let made: Database.Database | undefined
  let running: IterableIterator<unknown> | undefined
  // The ledger is made and keeps a statement running; then the sign-up
  // fails and rolls back.
  const touch = vi.spyOn(control, "touch").mockImplementation(() => {
    throw new Error("sign-up failed")
  })
  try {
    await expect(
      control.signUp(
        token,
        { name: "Ned", username: "ned", password: "ned password 1234" },
        (ledger) => {
          made = ledger.sqlite
          running = ledger.sqlite.prepare("select * from categories").iterate()
          running.next()
        }
      )
    ).rejects.toThrow("sign-up failed")
  } finally {
    touch.mockRestore()
  }
  const added = () =>
    readdirSync(workspaces.dir).filter((name) => !before.has(name))
  // Not closed, so not removed; never registered, so never served.
  expect(made?.open).toBe(true)
  const kept = added()
  expect(kept.length).toBeGreaterThan(0)
  const id = kept[0].replace(/\.db.*$/, "")
  expect(workspaces.exists(id)).toBe(false)
  expect(() => workspaces.ledger(id)).toThrow(/not found/)

  running?.return?.()
  server.close()
  expect(made?.open).toBe(false)
  expect(added()).toEqual([])
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("closes a detached ledger and keeps its file when it cannot be archived", async () => {
  const server = await open(tempDir())
  const { workspaces } = server
  const ledger = workspaces.create("Ledger", "someone")
  // A file where the trash directory should be.
  writeFileSync(workspaces.trash, "")
  await expect(workspaces.remove(ledger.id)).rejects.toThrow(/EEXIST|ENOTDIR/)
  expect(ledger.sqlite.open).toBe(false)
  expect(existsSync(workspaces.fileOf(ledger.id))).toBe(true)
  server.close()
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("refuses to delete a workspace or an account inside another transaction", async () => {
  const server = await open(tempDir())
  const { control, workspaces } = server
  const { createOwner } = await import("../server/auth")
  const admin = await createOwner(server.auth, {
    name: "Admin",
    password: "admin password 1234",
  })
  control.createWorkspace(admin.id, "First")
  const spare = control.createWorkspace(admin.id, "Spare")
  const { token } = control.createInvite(admin.id, { kind: "account", days: 1 })
  const { user, workspaceId: personal } = await control.signUp(
    token,
    { name: "Ned", username: "ned", password: "ned password 1234" },
    () => {}
  )
  // As a Better Auth request keeps one open across awaits; it rolls back
  // while the deletion would be copying the file.
  const insideRollback = async (deleting: () => Promise<void>, id: string) => {
    server.sqlite.exec("begin")
    const deleted = deleting()
    server.sqlite.exec("rollback")
    await expect(deleted).rejects.toThrow(/Another operation is in progress/)
    expect(workspaces.exists(id)).toBe(true)
    expect(existsSync(workspaces.fileOf(id))).toBe(true)
    expect(workspaces.ledger(id).sqlite.open).toBe(true)
  }
  await insideRollback(
    () => control.deleteWorkspace(spare.id, admin.id),
    spare.id
  )
  await insideRollback(() => control.deleteUser(admin.id, user.id), personal)
  expect(control.user(user.id)?.disabledAt ?? null).toBeNull()
  server.close()
  expect(connections.every((c) => !c.open)).toBe(true)
})

it("removes every workspace of a deleted account when a transaction opens between the copies", async () => {
  const server = await open(tempDir())
  const { control, workspaces } = server
  const { createOwner } = await import("../server/auth")
  const admin = await createOwner(server.auth, {
    name: "Admin",
    password: "admin password 1234",
  })
  const { token } = control.createInvite(admin.id, { kind: "account", days: 1 })
  const { user, workspaceId: personal } = await control.signUp(
    token,
    { name: "Ned", username: "ned", password: "ned password 1234" },
    () => {}
  )
  const second = control.createWorkspace(user.id, "Second").id
  const ids = [personal, second]
  const ledgers = ids.map((id) => workspaces.ledger(id))
  // Another request opens a transaction while the first copy is made and
  // ends it once the second copy starts.
  let copies = 0
  const backups = ledgers.map((ledger) => {
    const backup = ledger.sqlite.backup.bind(ledger.sqlite)
    return vi.spyOn(ledger.sqlite, "backup").mockImplementation((...args) => {
      if (copies++ === 0) server.sqlite.exec("begin")
      else server.sqlite.exec("commit")
      return backup(...args)
    })
  })
  try {
    await control.deleteUser(admin.id, user.id)
  } finally {
    for (const backup of backups) backup.mockRestore()
  }
  expect(copies).toBe(2)
  expect(control.user(user.id)).toBeFalsy()
  for (const [i, id] of ids.entries()) {
    expect(workspaces.exists(id)).toBe(false)
    expect(ledgers[i].sqlite.open).toBe(false)
    expect(existsSync(workspaces.fileOf(id))).toBe(false)
  }
  expect(readdirSync(workspaces.trash)).toHaveLength(2)
  server.close()
  expect(connections.every((c) => !c.open)).toBe(true)
})
