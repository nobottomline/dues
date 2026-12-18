import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it, onTestFinished } from "vitest"

// The product tour is offered to people new to Dues, once.

it("remembers on the server whether the tour was taken", async () => {
  process.env.DUES_FX_SYNC = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { createOwner } = await import("../server/auth")
  const dir = mkdtempSync(join(tmpdir(), "dues-tour-"))
  // Gone even when the server fails to open or the test times out
  // inside it.
  onTestFinished(() =>
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    })
  )
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "tour-secret-tour-secret-tour-secret",
  })
  // Registered last, so it runs first: closed before the dir goes away.
  onTestFinished(() => server.close())
  const user = await createOwner(server.auth, {
    name: "New",
    username: "newbie",
    password: "newbie password 1",
  })
  server.control.createWorkspace(user.id, "Home")
  const app = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => null,
  })
  const origin = "http://localhost:5173"
  const login = await app.request("/api/session/password", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ login: "newbie", password: "newbie password 1" }),
  })
  const cookie = login.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
  const me = async () =>
    (
      (await (
        await app.request("/api/v1/me", { headers: { cookie } })
      ).json()) as {
        tourDoneAt: string | null
      }
    ).tourDoneAt
  const tour = (done: boolean) =>
    app.request("/api/v1/me/tour", {
      method: "PUT",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ done }),
    })

  expect(await me()).toBeNull()
  expect((await tour(true)).status).toBe(204)
  expect(await me()).not.toBeNull()
  // "Show the tour again" clears it.
  await tour(false)
  expect(await me()).toBeNull()

  // People who were here before the tour shipped are not asked.
  server.sqlite
    .prepare(`update auth_users set "createdAt" = ? where id = ?`)
    .run("2026-01-01T00:00:00.000Z", user.id)
  server.sqlite.prepare("delete from user_prefs").run()
  expect(await me()).toBe("2026-01-01T00:00:00.000Z")
})
