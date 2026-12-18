import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { setupToken } from "../server/secrets"

// The first-run setup token is a secret in the data directory: it lives
// until there is an owner, and not a moment longer. Invented people only.

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "dues-setup-token-"))
  dirs.push(dir)
  return dir
}

describe("the setup token", () => {
  it("is made once and kept until an owner exists", () => {
    const dir = tempDir()
    const first = setupToken(dir, false)
    const token = first.get()
    expect(token).toMatch(/^[\w-]{20,}$/)
    expect(readFileSync(first.file, "utf8").trim()).toBe(token)
    // A restart before setup reads the same one.
    expect(setupToken(dir, false).get()).toBe(token)
    first.spend()
    expect(first.get()).toBeNull()
    expect(existsSync(first.file)).toBe(false)
  })

  it("is deleted at start when an owner already exists", () => {
    // Left by an older version, or an owner made with `cli create-owner`.
    const dir = tempDir()
    const left = setupToken(dir, false)
    expect(existsSync(left.file)).toBe(true)
    const started = setupToken(dir, true)
    expect(started.get()).toBeNull()
    expect(existsSync(started.file)).toBe(false)
  })

  it("is deleted when setup creates the owner", async () => {
    process.env.DUES_FX_SYNC = "0"
    process.env.DUES_FETCH_ICONS = "0"
    const dir = tempDir()
    const { openServer } = await import("../server/server")
    const { createApp } = await import("../server/app")
    const server = await openServer({
      dataDir: dir,
      migrationsDir: join(process.cwd(), "drizzle"),
      controlMigrationsDir: join(process.cwd(), "drizzle-control"),
      authSecret: "setup-token-secret-setup-token-secret",
    })
    try {
      const setup = setupToken(dir, false)
      const app = createApp({
        control: server.control,
        workspaces: server.workspaces,
        fx: server.fx,
        auth: server.auth,
        setupToken: setup.get,
        setupDone: setup.spend,
      })
      const post = (token: string) =>
        app.request("/api/setup", {
          method: "POST",
          headers: {
            origin: "http://localhost:5173",
            "content-type": "application/json",
            "x-real-ip": "10.4.0.1",
          },
          body: JSON.stringify({
            token,
            name: "Owner",
            username: "owner",
            password: "owner password 123",
          }),
        })
      expect((await post(setup.get()!)).status).toBe(200)
      expect(existsSync(setup.file)).toBe(false)
      expect(setup.get()).toBeNull()
      expect((await post("anything")).status).toBe(409)
    } finally {
      server.close()
    }
  })

  it("is deleted when the owner was made with the CLI while the server ran", async () => {
    process.env.DUES_FX_SYNC = "0"
    process.env.DUES_FETCH_ICONS = "0"
    const dir = tempDir()
    const { openServer } = await import("../server/server")
    const { createApp } = await import("../server/app")
    const { createOwner } = await import("../server/auth")
    const server = await openServer({
      dataDir: dir,
      migrationsDir: join(process.cwd(), "drizzle"),
      controlMigrationsDir: join(process.cwd(), "drizzle-control"),
      authSecret: "setup-token-secret-setup-token-secret",
    })
    try {
      for (const ask of ["post", "get", "sign-in"] as const) {
        const setup = setupToken(tempDir(), false)
        const app = createApp({
          control: server.control,
          workspaces: server.workspaces,
          fx: server.fx,
          auth: server.auth,
          setupToken: setup.get,
          setupDone: setup.spend,
        })
        if (ask === "post")
          // What `cli create-owner` does, from another process.
          await createOwner(server.auth, {
            name: "Owner",
            username: "owner",
            password: "owner password 123",
          })
        const answer =
          ask === "sign-in"
            ? // The owner signs in before anyone opened the setup page.
              await app.request("/api/session/password", {
                method: "POST",
                headers: {
                  origin: "http://localhost:5173",
                  "content-type": "application/json",
                  "x-real-ip": "10.4.0.3",
                },
                body: JSON.stringify({
                  login: "owner",
                  password: "owner password 123",
                }),
              })
            : ask === "post"
              ? await app.request("/api/setup", {
                  method: "POST",
                  headers: {
                    origin: "http://localhost:5173",
                    "content-type": "application/json",
                    "x-real-ip": "10.4.0.2",
                  },
                  body: JSON.stringify({
                    token: setup.get(),
                    name: "Second",
                    username: "second",
                    password: "second password 123",
                  }),
                })
              : await app.request("/api/setup")
        expect(answer.status, ask).toBe(ask === "post" ? 409 : 200)
        expect(existsSync(setup.file)).toBe(false)
        expect(setup.get()).toBeNull()
      }
    } finally {
      server.close()
    }
  })
})
