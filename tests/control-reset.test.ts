import Database from "better-sqlite3"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createOwner } from "../server/auth"
import { openServer, type Server } from "../server/server"
import { ConflictError } from "../server/store"

describe("password reset transactions", () => {
  let server: Server
  let userId: string
  let link: { id: string; token: string }
  const newPassword = "new password 5678"

  beforeEach(async ({ onTestFinished }) => {
    const dir = mkdtempSync(join(tmpdir(), "dues-reset-"))
    const opened = await openServer({
      dataDir: dir,
      migrationsDir: join(process.cwd(), "drizzle"),
      controlMigrationsDir: join(process.cwd(), "drizzle-control"),
      authSecret: "test-secret-test-secret-test-secret",
    })
    onTestFinished(() => {
      opened.close()
      rmSync(dir, { recursive: true, force: true })
    })
    server = opened
    const user = await createOwner(server.auth, {
      name: "Admin",
      username: "admin",
      password: "old password 1234",
    })
    userId = user.id
    const auth = await server.auth.$context
    await auth.internalAdapter.createSession(userId)
    link = server.control.createInvite(userId, {
      kind: "reset",
      userId,
      days: 1,
    })
  })

  function state() {
    const sqlite = server.sqlite
    return {
      hash: sqlite
        .prepare(
          `select password from auth_accounts where "userId" = ? and "providerId" = 'credential'`
        )
        .pluck()
        .get(userId) as string,
      sessions: sqlite
        .prepare('select id from auth_sessions where "userId" = ? order by id')
        .pluck()
        .all(userId),
      link: sqlite
        .prepare("select used_at, used_by from invites where id = ?")
        .get(link.id),
    }
  }

  it("reserves the write lock before reading a reset link", async () => {
    const { control, sqlite } = server
    const prepare = sqlite.prepare.bind(sqlite)
    const other = new Database(sqlite.name, { timeout: 0 })
    const write = other.prepare("update auth_users set name = ? where id = ?")
    let writer: "committed" | "blocked" | undefined
    const spy = vi.spyOn(sqlite, "prepare").mockImplementation(((
      source: string
    ) => {
      // The link and user have been read. A competing commit here would
      // make a deferred transaction fail with SQLITE_BUSY_SNAPSHOT.
      if (writer === undefined && source.startsWith('update "invites"')) {
        expect(sqlite.inTransaction).toBe(true)
        try {
          write.run("Updated", userId)
          writer = "committed"
        } catch (error) {
          if (
            !(error instanceof Database.SqliteError) ||
            error.code !== "SQLITE_BUSY"
          )
            throw error
          writer = "blocked"
        }
      }
      return prepare(source)
    }) as typeof sqlite.prepare)
    try {
      await expect(control.resetWith(link.token, newPassword)).resolves.toBe(
        "admin"
      )
      expect(writer).toBe("blocked")
      expect(write.run("Updated", userId).changes).toBe(1)
    } finally {
      spy.mockRestore()
      other.close()
    }
    expect(state().sessions).toEqual([])
    expect(control.inspect(link.token)).toBeNull()
    const auth = await server.auth.$context
    expect(
      await auth.password.verify({ hash: state().hash, password: newPassword })
    ).toBe(true)
  })

  it.each(["resetWith", "resetPassword"] as const)(
    "%s refuses to join an open transaction and can be retried",
    async (method) => {
      const { control, sqlite } = server
      const before = state()
      expect(before.sessions).toHaveLength(1)
      expect(before.link).toEqual({ used_at: null, used_by: null })
      const reset = () =>
        control[method](
          method === "resetWith" ? link.token : userId,
          newPassword
        )
      const pending = reset()
      // Open after reset starts, while it is still awaiting the password hash.
      sqlite.exec("begin immediate")
      try {
        await expect(pending).rejects.toBeInstanceOf(ConflictError)
        expect(sqlite.inTransaction).toBe(true)
        expect(state()).toEqual(before)
      } finally {
        sqlite.exec("rollback")
      }
      expect(state()).toEqual(before)
      if (method === "resetPassword") {
        await reset()
        expect(state().sessions).toEqual([])
        // The account made this link itself, so the reset revoked it.
        expect(state().link).toBeUndefined()
        link = server.control.createInvite(userId, {
          kind: "reset",
          userId,
          days: 1,
        })
      }
      await expect(control.resetWith(link.token, newPassword)).resolves.toBe(
        "admin"
      )
      const after = state()
      expect(after.sessions).toEqual([])
      expect(after.link).toMatchObject({
        used_at: expect.any(String),
        used_by: userId,
      })
      const auth = await server.auth.$context
      expect(
        await auth.password.verify({ hash: after.hash, password: newPassword })
      ).toBe(true)
    }
  )
})
