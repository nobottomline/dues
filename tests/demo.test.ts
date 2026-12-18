import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it, onTestFinished } from "vitest"

// The public demo: one button in, and nothing that reaches beyond the data.

const ORIGIN = "http://localhost:5173"

describe("demo mode", () => {
  it("lets anyone in with one click and keeps them to the sample data", async () => {
    const { openServer } = await import("../server/server")
    const { createApp } = await import("../server/app")
    const { createOwner } = await import("../server/auth")
    const dir = mkdtempSync(join(tmpdir(), "dues-demo-"))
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
      authSecret: "demo-secret-demo-secret-demo-secret",
    })
    // Registered last, so it runs first: closed before the dir goes away.
    onTestFinished(() => server.close())
    const user = await createOwner(server.auth, {
      name: "Demo",
      username: "demo",
      password: "demo password 123",
    })
    server.control.createWorkspace(user.id, "Demo")
    const app = createApp({
      control: server.control,
      workspaces: server.workspaces,
      fx: server.fx,
      auth: server.auth,
      setupToken: () => null,
      demo: { username: "demo", password: "demo password 123" },
    })
    const call = (
      path: string,
      init: { method?: string; body?: unknown; cookie?: string } = {}
    ) =>
      app.request(path, {
        method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
        headers: {
          origin: ORIGIN,
          "content-type": "application/json",
          ...(init.cookie ? { cookie: init.cookie } : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      })

    expect(await (await call("/api/setup")).json()).toMatchObject({
      demo: true,
    })
    const enter = await call("/api/demo/session", { body: {} })
    expect(enter.status).toBe(200)
    const cookie = enter.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ")

    // The sample data is theirs to change...
    expect(
      (await call("/api/v1/services", { body: { name: "Tried" }, cookie }))
        .status
    ).toBe(201)
    // ...but not the account, people, links or tokens.
    for (const [method, path, body] of [
      [
        "POST",
        "/api/auth/change-password",
        {
          currentPassword: "demo password 123",
          newPassword: "something else 1",
        },
      ],
      ["PATCH", "/api/v1/me", { name: "Hacked" }],
      ["POST", "/api/v1/tokens", { name: "x" }],
      ["POST", "/api/v1/workspaces", { name: "x" }],
      ["POST", "/api/v1/admin/invites", { days: 1 }],
      // Other visitors' sessions: neither listed nor signed out.
      ["GET", "/api/auth/list-sessions", undefined],
      ["POST", "/api/auth/revoke-other-sessions", {}],
      ["POST", "/api/auth/revoke-sessions", {}],
      [
        "POST",
        "/api/auth/sign-in/username",
        { username: "demo", password: "demo password 123" },
      ],
      ["GET", "/api/v1/admin/users", undefined],
      // Statements would be shown to every visitor; no fetching for them.
      ["POST", "/api/v1/spending/upload", {}],
      ["POST", "/api/v1/spending/import/preview", {}],
      ["POST", "/api/v1/spending/import", {}],
      ["POST", "/api/v1/icons/fetch", { url: "example.com" }],
      ["POST", "/api/v1/fx/sync", {}],
    ] as const)
      expect(
        (await call(path, { method, body, cookie })).status,
        `${method} ${path}`
      ).toBe(403)
    // Signing out still works.
    expect(
      (await call("/api/auth/sign-out", { body: {}, cookie })).status
    ).toBe(200)
  })
})
