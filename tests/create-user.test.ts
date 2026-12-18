import Database from "better-sqlite3"
import { describe, expect, it } from "vitest"
import {
  createAuth,
  createUser,
  insertUser,
  migrateAuth,
  prepareUser,
  UserInputError,
} from "../server/auth"

// Accounts are written with SQL, in one transaction with whatever else they
// need; Better Auth must read them as its own. Synthetic people only.

const SECRET = "create-user-secret-create-user-secret-x"

async function fresh() {
  const sqlite = new Database(":memory:")
  const auth = createAuth(sqlite, SECRET)
  await migrateAuth(auth)
  return { sqlite, auth }
}

/** Column name to SQLite storage class, of the only row of `table`. */
const shape = (sqlite: Database.Database, table: string, userId: string) => {
  const key = table === "auth_users" ? "id" : '"userId"'
  const row = sqlite
    .prepare(`select * from ${table} where ${key} = ?`)
    .get(userId) as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      value === null ? "null" : typeof value,
    ])
  )
}

describe("createUser", () => {
  it("writes an account as Better Auth's own adapter does", async () => {
    const { sqlite, auth } = await fresh()
    const ctx = await auth.$context
    const theirs = await ctx.internalAdapter.createUser(
      {
        email: "ref@users.dues.local",
        name: "Ref",
        emailVerified: true,
        username: "ref",
        displayUsername: "ref",
        role: "member",
      },
      { method: "admin" } as never
    )
    await ctx.internalAdapter.linkAccount({
      userId: theirs.id,
      providerId: "credential",
      accountId: theirs.id,
      password: await ctx.password.hash("ref password 1234"),
    })
    const ours = await createUser(auth, {
      name: "Ann",
      username: "Ann",
      password: "ann password 1234",
      role: "member",
    })

    for (const table of ["auth_users", "auth_accounts"])
      expect(shape(sqlite, table, ours.id)).toEqual(
        shape(sqlite, table, theirs.id)
      )
    expect(ours.id).toMatch(/^[A-Za-z0-9]{32}$/)
    const user = await ctx.internalAdapter.findUserById(ours.id)
    expect(user).toMatchObject({
      name: "Ann",
      email: "ann@users.dues.local",
      emailVerified: true,
      username: "ann",
      displayUsername: "ann",
      role: "member",
    })
    expect(user?.createdAt).toBeInstanceOf(Date)
    const signedIn = await auth.api.signInUsername({
      body: { username: "ann", password: "ann password 1234" },
    })
    expect(signedIn?.user.id).toBe(ours.id)
  })

  it("refuses a username taken while the password was hashed", async () => {
    const { sqlite, auth } = await fresh()
    const input = { name: "Bob", password: "bob password 1234" }
    // Both pass the early check; the write checks again.
    const first = await prepareUser(auth, {
      ...input,
      username: "bob",
      role: "member",
    })
    const second = await prepareUser(auth, {
      ...input,
      username: "BOB",
      role: "admin",
    })
    insertUser(sqlite, first)
    expect(() => insertUser(sqlite, second)).toThrow(UserInputError)
    expect(
      sqlite.prepare("select count(*) from auth_users").pluck().get()
    ).toBe(1)
    expect(
      sqlite.prepare("select count(*) from auth_accounts").pluck().get()
    ).toBe(1)
  })
})
