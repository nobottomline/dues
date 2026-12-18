import { createHash, randomBytes } from "node:crypto"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"

// DUES_BASE_URL written with a trailing slash: every OAuth address Dues
// builds from it (issuer, resource, consent page, error page) is the same
// as without one. The issuer and resource are compared exactly, so a
// double slash anywhere would break every client.

process.env.DUES_BASE_URL = "http://localhost:5173//"
const BASE = "http://localhost:5173"
const LOOPBACK = "http://127.0.0.1:33418/callback"

type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}
let app: App
let cookie = ""
let workspaceId = ""

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "dues-oauth-base-"))
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { createOwner } = await import("../server/auth")
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "base-url-secret-base-url-secret-base",
  })
  const owner = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 1",
  })
  workspaceId = server.control.createWorkspace(owner.id, "Home", (l) =>
    l.store.updateSettings({ reportingCurrency: "USD" })
  ).id
  app = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => null,
  })
  const res = await app.request("/api/session/password", {
    method: "POST",
    headers: { origin: BASE, "content-type": "application/json" },
    body: JSON.stringify({ login: "owner", password: "owner password 1" }),
  })
  expect(res.status).toBe(200)
  cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
})

describe("a base URL with a trailing slash", () => {
  it("names one issuer and one resource", async () => {
    const resource = await (
      await app.request("/.well-known/oauth-protected-resource/mcp")
    ).json()
    expect(resource).toMatchObject({
      resource: `${BASE}/mcp`,
      authorization_servers: [`${BASE}/api/auth`],
    })
    const server = (await (
      await app.request("/.well-known/oauth-authorization-server/api/auth")
    ).json()) as Record<string, unknown>
    expect(server.issuer).toBe(`${BASE}/api/auth`)
    expect(server.authorization_endpoint).toBe(
      `${BASE}/api/auth/oauth2/authorize`
    )
    expect(JSON.stringify(server)).not.toMatch(/[^:]\/\//)
    const challenge = await app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })
    expect(challenge.headers.get("www-authenticate")).toContain(
      `resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`
    )
  })

  it("explains a bad request on its own page, at one address", async () => {
    const res = await app.request(
      "/api/auth/oauth2/authorize?response_type=code&client_id=nobody&redirect_uri=http%3A%2F%2F127.0.0.1%2Fcb",
      { redirect: "manual" }
    )
    const location = res.headers.get("location") ?? ""
    expect(location.startsWith(`${BASE}/oauth/consent?`)).toBe(true)
  })

  it("connects a client end to end", async () => {
    const registered = await app.request("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Desk Agent",
        redirect_uris: [LOOPBACK],
        token_endpoint_auth_method: "none",
      }),
    })
    expect(registered.status).toBe(201)
    const { client_id: clientId } = (await registered.json()) as {
      client_id: string
    }
    const verifier = randomBytes(32).toString("base64url")
    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: LOOPBACK,
      scope: "read",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    })
    const asked = await app.request(`/api/auth/oauth2/authorize?${params}`, {
      headers: { cookie },
      redirect: "manual",
    })
    const location = new URL(asked.headers.get("location") ?? "", BASE)
    expect(location.pathname).toBe("/oauth/consent")
    const query = location.search.slice(1)
    const who = (await (
      await app.request(
        `/api/oauth/request?query=${encodeURIComponent(query)}`,
        {
          headers: { cookie },
        }
      )
    ).json()) as { user: { id: string } }
    const given = await app.request("/api/oauth/consent", {
      method: "POST",
      headers: { origin: BASE, "content-type": "application/json", cookie },
      body: JSON.stringify({
        accept: true,
        query,
        asUserId: who.user.id,
        workspaceId,
        scopes: ["read"],
      }),
    })
    expect(given.status).toBe(200)
    const back = new URL(((await given.json()) as { url: string }).url)
    expect(back.searchParams.get("iss")).toBe(`${BASE}/api/auth`)
    const issued = await app.request("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: back.searchParams.get("code") ?? "",
        redirect_uri: LOOPBACK,
        client_id: clientId,
        code_verifier: verifier,
      }),
    })
    expect(issued.status).toBe(200)
    const { access_token: access } = (await issued.json()) as {
      access_token: string
    }
    const list = await app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        authorization: `Bearer ${access}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })
    expect(list.status).toBe(200)
  })
})
