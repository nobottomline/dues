import { createHash, randomBytes } from "node:crypto"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"

// Connected apps: MCP clients sign in with OAuth (server/oauth.ts) and reach
// one workspace with what its person granted and may still do.

const BASE = "http://localhost:5173"
const RESOURCE = `${BASE}/mcp`
const ISSUER = `${BASE}/api/auth`
const LOOPBACK = "http://127.0.0.1:33418/callback"
const CIMD_ID = "https://agent.example.com/oauth/client.json"
const CIMD_REDIRECT = "https://agent.example.com/callback"

type App = {
  request: (
    path: string,
    init?: RequestInit,
    env?: Record<string, unknown>
  ) => Response | Promise<Response>
}
type Server = Awaited<ReturnType<typeof import("../server/server").openServer>>
let app: App
let server: Server
let ownerId = ""
let home = ""
let second = ""
const cookies: Record<string, string> = {}

/** What the stubbed network answers for each Client ID Metadata Document. */
const cimdDocuments: Record<string, Record<string, unknown>> = {}
let cimdFetches = 0

/** A fresh client address per call, so the tests do not meet rate limits. */
let addresses = 0
const nextIp = () => `10.77.${Math.floor(++addresses / 250)}.${addresses % 250}`

async function signIn(login: string, password: string) {
  const res = await app.request("/api/session/password", {
    method: "POST",
    headers: {
      origin: BASE,
      "content-type": "application/json",
      "x-real-ip": nextIp(),
    },
    body: JSON.stringify({ login, password }),
  })
  expect(res.status).toBe(200)
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
}

async function json(res: Response) {
  const text = await res.text()
  try {
    return text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    return { text }
  }
}

async function register(body: Record<string, unknown> = {}, ip = nextIp()) {
  const res = await app.request("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": ip },
    body: JSON.stringify({
      client_name: "Desk Agent",
      redirect_uris: [LOOPBACK],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      ...body,
    }),
  })
  return { status: res.status, body: await json(res) }
}

/** Sent on to consent (a signed request), not to an error. */
const asksConsent = (location: URL) =>
  location.pathname === "/oauth/consent" && location.searchParams.has("sig")

function pkce() {
  const verifier = randomBytes(32).toString("base64url")
  const challenge = createHash("sha256").update(verifier).digest("base64url")
  return { verifier, challenge }
}

/** GET /authorize: where the browser is sent next. */
async function authorize(
  clientId: string,
  options: {
    cookie?: string
    redirectUri?: string
    scope?: string | null
    resource?: string | null
    challenge?: string | null
    method?: string
    extra?: Record<string, string>
  } = {}
) {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: options.redirectUri ?? LOOPBACK,
    state: "state-123",
  })
  if (options.scope !== null)
    params.set("scope", options.scope ?? "read write statements")
  if (options.resource !== null)
    params.set("resource", options.resource ?? RESOURCE)
  if (options.challenge !== null) {
    params.set("code_challenge", options.challenge ?? pkce().challenge)
    params.set("code_challenge_method", options.method ?? "S256")
  }
  for (const [k, v] of Object.entries(options.extra ?? {})) params.set(k, v)
  const res = await app.request(`/api/auth/oauth2/authorize?${params}`, {
    headers: {
      "x-real-ip": nextIp(),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    redirect: "manual",
  })
  const location = res.headers.get("location") ?? ""
  return { status: res.status, location: new URL(location, BASE) }
}

/** Who the consent page shows as signed in, as it reads the request. */
async function consentingUser(cookie: string, query: string) {
  const res = await app.request(
    `/api/oauth/request?query=${encodeURIComponent(query)}`,
    { headers: { cookie } }
  )
  if (res.status !== 200) return "nobody"
  return ((await res.json()) as { user: { id: string } }).user.id
}

async function consent(
  cookie: string,
  query: string,
  body: {
    workspaceId?: string
    scopes?: string[]
    accept?: boolean
    asUserId?: string
  },
  headers: Record<string, string> = {}
) {
  const asUserId = body.asUserId ?? (await consentingUser(cookie, query))
  const res = await app.request("/api/oauth/consent", {
    method: "POST",
    headers: {
      origin: BASE,
      "content-type": "application/json",
      cookie,
      ...headers,
    },
    body: JSON.stringify({ accept: true, query, asUserId, ...body }),
  })
  return { status: res.status, body: await json(res) }
}

async function token(body: Record<string, string>, ip = nextIp()) {
  const res = await app.request("/api/auth/oauth2/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-real-ip": ip,
    },
    body: new URLSearchParams(body),
  })
  return { status: res.status, body: await json(res) }
}

/** The whole dance: a client registered, consent given, tokens issued. */
async function connect(options: {
  cookie: string
  workspaceId: string
  scopes: string[]
  clientId?: string
  redirectUri?: string
}) {
  const clientId =
    options.clientId ?? ((await register()).body.client_id as string)
  const redirectUri = options.redirectUri ?? LOOPBACK
  const { verifier, challenge } = pkce()
  const asked = await authorize(clientId, {
    cookie: options.cookie,
    challenge,
    redirectUri,
  })
  expect(asked.status).toBe(302)
  expect(asksConsent(asked.location)).toBe(true)
  const query = asked.location.search.slice(1)
  const given = await consent(options.cookie, query, {
    workspaceId: options.workspaceId,
    scopes: options.scopes,
  })
  expect(given.status, JSON.stringify(given.body)).toBe(200)
  const back = new URL(given.body.url as string)
  const issued = await token({
    grant_type: "authorization_code",
    code: back.searchParams.get("code") ?? "",
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: verifier,
    resource: RESOURCE,
  })
  expect(issued.status, JSON.stringify(issued.body)).toBe(200)
  return {
    clientId,
    access: issued.body.access_token as string,
    refresh: issued.body.refresh_token as string,
    callback: back,
  }
}

async function rpc(
  bearer: string | null,
  method: string,
  params: Record<string, unknown> = {},
  ip = "198.51.100.7"
) {
  const res = await app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
      "x-real-ip": ip,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })
  return { status: res.status, headers: res.headers, body: await json(res) }
}

const toolNames = async (bearer: string) => {
  const list = await rpc(bearer, "tools/list")
  expect(list.status).toBe(200)
  return (
    (list.body.result as { tools: { name: string }[] }).tools.map(
      (t) => t.name
    ) ?? []
  )
}

async function newMember(
  username: string,
  role: "owner" | "editor" | "viewer",
  workspaceId = home
) {
  const { createUser } = await import("../server/auth")
  const user = await createUser(server.auth, {
    name: username,
    username,
    password: `${username} password 1`,
    role: "member",
  })
  server.sqlite
    .prepare(
      `insert into memberships (workspace_id, user_id, role) values (?, ?, ?)`
    )
    .run(workspaceId, user.id, role)
  return {
    id: user.id,
    cookie: await signIn(username, `${username} password 1`),
  }
}

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "dues-oauth-"))
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { createOwner } = await import("../server/auth")
  server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "oauth-secret-oauth-secret-oauth-secret",
    fetchClientMetadata: async (input) => {
      cimdFetches++
      const url = String(input instanceof Request ? input.url : input)
      const doc = cimdDocuments[url]
      if (!doc) return new Response("missing", { status: 404 })
      return new Response(JSON.stringify(doc), {
        headers: { "content-type": "application/json" },
      })
    },
  })
  const owner = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 1",
  })
  ownerId = owner.id
  home = server.control.createWorkspace(owner.id, "Home", (l) =>
    l.store.updateSettings({ reportingCurrency: "USD" })
  ).id
  second = server.control.createWorkspace(owner.id, "Side project", (l) =>
    l.store.updateSettings({ reportingCurrency: "EUR" })
  ).id
  app = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => null,
  })
  cookies.owner = await signIn("owner", "owner password 1")
})

describe("discovery", () => {
  it("publishes protected resource metadata for /mcp", async () => {
    for (const path of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
    ]) {
      const res = await app.request(`http://evil.example${path}`)
      expect(res.status, path).toBe(200)
      expect(await res.json()).toMatchObject({
        resource: RESOURCE,
        authorization_servers: [ISSUER],
        scopes_supported: ["read", "write", "statements"],
      })
    }
  })

  it("publishes server metadata with the configured issuer, never the Host", async () => {
    // RFC 8414 §3: only at the address derived from the issuer, which has
    // a path; the bare address would name an issuer it does not derive from.
    for (const path of [
      "/.well-known/oauth-authorization-server",
      "/api/auth/.well-known/oauth-authorization-server",
      "/.well-known/openid-configuration",
      "/.well-known/openid-configuration/api/auth",
      "/api/auth/.well-known/openid-configuration",
    ])
      expect((await app.request(path)).status, path).toBe(404)
    for (const path of ["/.well-known/oauth-authorization-server/api/auth"]) {
      const res = await app.request(`http://evil.example${path}`, {
        headers: { host: "evil.example" },
      })
      expect(res.status, path).toBe(200)
      const doc = (await res.json()) as Record<string, unknown>
      expect(doc.issuer, path).toBe(ISSUER)
      expect(
        `${new URL(ISSUER).origin}/.well-known/oauth-authorization-server${new URL(ISSUER).pathname}`
      ).toBe(`${BASE}${path}`)
      expect(doc).toMatchObject({
        authorization_endpoint: `${ISSUER}/oauth2/authorize`,
        token_endpoint: `${ISSUER}/oauth2/token`,
        registration_endpoint: `${ISSUER}/oauth2/register`,
        revocation_endpoint: `${ISSUER}/oauth2/revoke`,
        code_challenge_methods_supported: ["S256"],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
        response_types_supported: ["code"],
      })
      expect(doc.token_endpoint_auth_methods_supported).toContain("none")
      // Public clients revoke without a secret (RFC 7009 §2.1).
      expect(doc.revocation_endpoint_auth_methods_supported).toContain("none")
      // Nothing advertised that is not served.
      expect(doc.introspection_endpoint).toBeUndefined()
      expect(doc.userinfo_endpoint).toBeUndefined()
      expect(JSON.stringify(doc)).not.toContain("evil.example")
    }
  })

  it("answers /mcp without a token with a challenge that leads there", async () => {
    const res = await rpc(null, "tools/list")
    expect(res.status).toBe(401)
    const challenge = res.headers.get("www-authenticate") ?? ""
    expect(challenge).toContain(
      `resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`
    )
    expect(challenge).toContain('scope="read write statements"')
    expect(challenge).not.toContain("invalid_token")
    const stale = await rpc("duesat_notarealtokenatall0000000000", "tools/list")
    expect(stale.headers.get("www-authenticate")).toContain(
      'error="invalid_token"'
    )
  })

  it("keeps Better Auth's other OAuth endpoints off the network", async () => {
    for (const [method, path] of [
      ["POST", "/api/auth/oauth2/consent"],
      ["POST", "/api/auth/oauth2/continue"],
      ["POST", "/api/auth/oauth2/create-client"],
      ["GET", "/api/auth/oauth2/get-clients"],
      ["GET", "/api/auth/oauth2/get-consents"],
      ["POST", "/api/auth/oauth2/introspect"],
      ["GET", "/api/auth/oauth2/userinfo"],
      ["POST", "/api/auth/admin/oauth2/create-client"],
    ]) {
      const res = await app.request(path, {
        method,
        headers: {
          cookie: cookies.owner,
          origin: BASE,
          "content-type": "application/json",
        },
        body: method === "POST" ? "{}" : undefined,
      })
      expect(res.status, `${method} ${path}`).toBe(404)
    }
  })
})

describe("authorization code flow", () => {
  it("registers a native client, asks consent for one workspace, and issues opaque tokens", async () => {
    const reg = await register()
    expect(reg.status).toBe(201)
    expect(reg.body).toMatchObject({
      token_endpoint_auth_method: "none",
      application_type: "native",
      resources: [RESOURCE],
    })
    const clientId = reg.body.client_id as string

    // Signed out: to the consent page, which signs in first.
    const out = await authorize(clientId)
    expect(out.status).toBe(302)
    expect(out.location.origin).toBe(BASE)
    expect(asksConsent(out.location)).toBe(true)

    const { verifier, challenge } = pkce()
    const asked = await authorize(clientId, {
      cookie: cookies.owner,
      challenge,
    })
    expect(asksConsent(asked.location)).toBe(true)
    const query = asked.location.search.slice(1)
    // Refresh tokens come with every grant, asked for or not.
    expect(asked.location.searchParams.get("scope")).toContain("offline_access")

    const info = await app.request(
      `/api/oauth/request?query=${encodeURIComponent(query)}`,
      { headers: { cookie: cookies.owner } }
    )
    expect(info.status).toBe(200)
    expect(await info.json()).toMatchObject({
      client: { name: "Desk Agent", host: null },
      redirectHost: "127.0.0.1:33418",
      requested: ["read", "write", "statements"],
      workspaces: [
        { id: home, name: "Home", role: "owner" },
        { id: second, name: "Side project", role: "owner" },
      ],
    })

    const given = await consent(cookies.owner, query, {
      workspaceId: home,
      scopes: ["read", "write"],
    })
    expect(given.status).toBe(200)
    const back = new URL(given.body.url as string)
    expect(`${back.origin}${back.pathname}`).toBe(LOOPBACK)
    expect(back.searchParams.get("state")).toBe("state-123")
    // RFC 9207: the issuer travels with the code.
    expect(back.searchParams.get("iss")).toBe(ISSUER)

    const code = back.searchParams.get("code") ?? ""
    const wrong = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: LOOPBACK,
      client_id: clientId,
      code_verifier: pkce().verifier,
      resource: RESOURCE,
    })
    expect(wrong.status).toBe(400)

    const issued = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: LOOPBACK,
      client_id: clientId,
      code_verifier: verifier,
      resource: RESOURCE,
    })
    expect(issued.status, JSON.stringify(issued.body)).toBe(200)
    const access = issued.body.access_token as string
    const refresh = issued.body.refresh_token as string
    expect(access).toMatch(/^duesat_/)
    expect(refresh).toMatch(/^duesrt_/)
    expect(issued.body.expires_in).toBeLessThanOrEqual(3600)
    expect(issued.body.scope).toBe("read write offline_access")

    // Only hashes at rest.
    const dump = JSON.stringify([
      server.sqlite.prepare("select * from auth_oauth_access_tokens").all(),
      server.sqlite.prepare("select * from auth_oauth_refresh_tokens").all(),
    ])
    expect(dump).not.toContain(access.slice("duesat_".length))
    expect(dump).not.toContain(refresh.slice("duesrt_".length))

    // The tools of the granted workspace, as the person, with these scopes.
    const init = await rpc(access, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    })
    expect(init.status).toBe(200)
    const names = await toolNames(access)
    expect(names).toContain("get_ledger_summary")
    expect(names).toContain("record_payment")
    expect(names).not.toContain("upload_statement")
    const summary = await rpc(access, "tools/call", {
      name: "get_ledger_summary",
      arguments: {},
    })
    expect(summary.status).toBe(200)
    const result = summary.body.result as {
      isError: boolean
      content: { text: string }[]
    }
    expect(result.isError).toBe(false)
    expect(result.content[0].text).toContain("USD")

    // The code is single use.
    const again = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: LOOPBACK,
      client_id: clientId,
      code_verifier: verifier,
    })
    expect(again.status).toBe(400)
  })

  it("binds the grant to the workspace chosen, not any other", async () => {
    const side = await connect({
      cookie: cookies.owner,
      workspaceId: second,
      scopes: ["read"],
    })
    const summary = await rpc(side.access, "tools/call", {
      name: "get_ledger_summary",
      arguments: {},
    })
    const text = (summary.body.result as { content: { text: string }[] })
      .content[0].text
    expect(text).toContain("EUR")
    expect(text).not.toContain("USD")
    // The workspace header cannot steer it elsewhere.
    const steered = await app.request(
      "/api/v1/ledger/summary",
      {
        headers: {
          authorization: `Bearer ${side.access}`,
          "x-dues-workspace": home,
        },
      },
      { mcpDispatch: true }
    )
    expect(steered.status).toBe(200)
    expect(steered.headers.get("x-dues-workspace")).toBe(second)
  })

  it("requires PKCE with S256", async () => {
    const clientId = (await register()).body.client_id as string
    const none = await authorize(clientId, {
      cookie: cookies.owner,
      challenge: null,
    })
    expect(none.location.searchParams.get("error")).toBe("invalid_request")
    const plain = await authorize(clientId, {
      cookie: cookies.owner,
      challenge: "a".repeat(43),
      method: "plain",
    })
    expect(asksConsent(plain.location)).toBe(false)
    expect(plain.location.searchParams.get("error")).toBeTruthy()
  })

  it("binds tokens to /mcp and refuses other audiences", async () => {
    const clientId = (await register()).body.client_id as string
    const elsewhere = await authorize(clientId, {
      cookie: cookies.owner,
      resource: "https://api.example.com/mcp",
    })
    expect(asksConsent(elsewhere.location)).toBe(false)
    expect(elsewhere.location.searchParams.get("error")).toBe("invalid_target")

    // A request naming no resource is bound to /mcp all the same.
    const unnamed = await authorize(clientId, {
      cookie: cookies.owner,
      resource: null,
    })
    expect(unnamed.location.searchParams.get("resource")).toBe(RESOURCE)

    // A token for another audience does not open /mcp.
    const { access } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    expect((await rpc(access, "tools/list")).status).toBe(200)
    server.sqlite
      .prepare(
        `update auth_oauth_access_tokens set resources = ? where token = ?`
      )
      .run(
        JSON.stringify(["https://api.example.com/mcp"]),
        createHash("sha256")
          .update(access.slice("duesat_".length))
          .digest("base64url")
      )
    expect((await rpc(access, "tools/list")).status).toBe(401)
  })

  it("never redirects to a redirect URI the client did not register", async () => {
    const clientId = (await register()).body.client_id as string
    const evil = await authorize(clientId, {
      cookie: cookies.owner,
      redirectUri: "https://evil.example/callback",
    })
    expect(evil.location.origin).toBe(BASE)
    expect(asksConsent(evil.location)).toBe(false)
    expect(evil.location.pathname).toBe("/oauth/consent")
    expect(evil.location.searchParams.get("error")).toBeTruthy()
    // RFC 8252 §7.3: a loopback redirect may use any port.
    const port = await authorize(clientId, {
      cookie: cookies.owner,
      redirectUri: "http://127.0.0.1:49152/callback",
    })
    expect(asksConsent(port.location), port.location.href).toBe(true)
    // Another path on loopback is another redirect URI.
    const path = await authorize(clientId, {
      cookie: cookies.owner,
      redirectUri: "http://127.0.0.1:33418/other",
    })
    expect(path.location.origin).toBe(BASE)
    expect(asksConsent(path.location)).toBe(false)
  })

  it("registers native apps with their own URL scheme", async () => {
    const reg = await register({
      client_name: "Cursor",
      redirect_uris: ["cursor://anysphere.cursor-mcp/oauth/callback"],
    })
    expect(reg.status).toBe(201)
    expect(reg.body.application_type).toBe("native")
    const { callback } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
      clientId: reg.body.client_id as string,
      redirectUri: "cursor://anysphere.cursor-mcp/oauth/callback",
    })
    expect(callback.protocol).toBe("cursor:")
  })

  it("sends a refusal back to the app", async () => {
    const clientId = (await register()).body.client_id as string
    const asked = await authorize(clientId, { cookie: cookies.owner })
    const refused = await consent(
      cookies.owner,
      asked.location.search.slice(1),
      { accept: false }
    )
    expect(refused.status).toBe(200)
    const back = new URL(refused.body.url as string)
    expect(back.searchParams.get("error")).toBe("access_denied")
    expect(back.searchParams.get("state")).toBe("state-123")
  })
})

describe("consent", () => {
  it("accepts only a same-origin JSON request", async () => {
    const clientId = (await register()).body.client_id as string
    const asked = await authorize(clientId, { cookie: cookies.owner })
    const query = asked.location.search.slice(1)
    const crossSite = await consent(
      cookies.owner,
      query,
      { workspaceId: home, scopes: ["read"] },
      { origin: "https://evil.example" }
    )
    expect(crossSite.status).toBe(403)
    const form = await app.request("/api/oauth/consent", {
      method: "POST",
      headers: {
        cookie: cookies.owner,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ accept: "true", query }),
    })
    expect(form.status).toBe(415)
    const signedOut = await app.request("/api/oauth/consent", {
      method: "POST",
      headers: { origin: BASE, "content-type": "application/json" },
      body: JSON.stringify({
        accept: true,
        query,
        workspaceId: home,
        scopes: ["read"],
      }),
    })
    expect(signedOut.status).toBe(401)
  })

  it("refuses a tampered request and a workspace the person is not in", async () => {
    const clientId = (await register()).body.client_id as string
    const asked = await authorize(clientId, { cookie: cookies.owner })
    const query = asked.location.search
      .slice(1)
      .replace(/redirect_uri=[^&]+/, "redirect_uri=https%3A%2F%2Fevil.example")
    const tampered = await consent(cookies.owner, query, {
      workspaceId: home,
      scopes: ["read"],
      asUserId: ownerId,
    })
    expect(tampered.status).toBe(400)
    const stranger = await newMember("stranger", "editor", second)
    const theirs = await authorize(clientId, { cookie: stranger.cookie })
    const notMine = await consent(
      stranger.cookie,
      theirs.location.search.slice(1),
      { workspaceId: home, scopes: ["read"] }
    )
    expect(notMine.status).toBe(404)
  })

  it("lets a viewer grant reading only, and that grant works", async () => {
    const viewer = await newMember("watcher", "viewer")
    const clientId = (await register()).body.client_id as string
    const asked = await authorize(clientId, { cookie: viewer.cookie })
    const query = asked.location.search.slice(1)
    const info = (await (
      await app.request(
        `/api/oauth/request?query=${encodeURIComponent(query)}`,
        { headers: { cookie: viewer.cookie } }
      )
    ).json()) as { workspaces: { id: string; allowed: string[] }[] }
    expect(info.workspaces).toEqual([
      expect.objectContaining({ id: home, allowed: ["read"] }),
    ])
    const write = await consent(viewer.cookie, query, {
      workspaceId: home,
      scopes: ["read", "write"],
    })
    expect(write.status).toBe(403)
    const { access } = await connect({
      cookie: viewer.cookie,
      workspaceId: home,
      scopes: ["read"],
      clientId,
    })
    const names = await toolNames(access)
    expect(names).toContain("get_ledger_summary")
    expect(names).not.toContain("record_payment")
    const summary = await rpc(access, "tools/call", {
      name: "get_ledger_summary",
      arguments: {},
    })
    expect((summary.body.result as { isError: boolean }).isError).toBe(false)
  })
})

describe("refresh and revocation", () => {
  it("forgets the encrypted answer for a retried refresh once its window is over", async () => {
    const { clientId, refresh } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    expect(
      (
        await token({
          grant_type: "refresh_token",
          refresh_token: refresh,
          client_id: clientId,
        })
      ).status
    ).toBe(200)
    const kept = () =>
      (
        server.sqlite
          .prepare(
            `select count(*) as n from auth_oauth_refresh_tokens
              where "clientId" = ? and "rotationReplayResponse" is not null`
          )
          .get(clientId) as { n: number }
      ).n
    expect(kept()).toBe(1)
    server.control.oauth.prune(Date.now())
    expect(kept()).toBe(1)
    server.control.oauth.prune(Date.now() + 31_000)
    expect(kept()).toBe(0)
  })

  it("rotates refresh tokens and ends the grant when an old one comes back", async () => {
    const { clientId, access, refresh } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    const first = await token({
      grant_type: "refresh_token",
      refresh_token: refresh,
      client_id: clientId,
      resource: RESOURCE,
    })
    expect(first.status).toBe(200)
    const next = first.body.refresh_token as string
    expect(next).not.toBe(refresh)
    const fresh = first.body.access_token as string
    expect((await rpc(fresh, "tools/list")).status).toBe(200)

    // A retry within the grace window gets the same answer (a lost reply).
    const retry = await token({
      grant_type: "refresh_token",
      refresh_token: refresh,
      client_id: clientId,
      resource: RESOURCE,
    })
    expect(retry.status).toBe(200)
    expect(retry.body.refresh_token).toBe(next)

    // Later, the old token is a replay: everything for this app goes.
    server.sqlite
      .prepare(
        `update auth_oauth_refresh_tokens set "rotationReplayExpiresAt" = ?
          where "rotatedAt" is not null`
      )
      .run(new Date(Date.now() - 1000).toISOString())
    const replay = await token({
      grant_type: "refresh_token",
      refresh_token: refresh,
      client_id: clientId,
    })
    expect(replay.status).toBe(400)
    expect(replay.body.error).toBe("invalid_grant")
    expect((await rpc(fresh, "tools/list")).status).toBe(401)
    expect((await rpc(access, "tools/list")).status).toBe(401)
    const stolen = await token({
      grant_type: "refresh_token",
      refresh_token: next,
      client_id: clientId,
    })
    expect(stolen.status).toBe(400)
  })

  it("revokes tokens at the RFC 7009 endpoint", async () => {
    const { clientId, access, refresh } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    const revoke = (tok: string, hint: string) =>
      app.request("/api/auth/oauth2/revoke", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          token: tok,
          token_type_hint: hint,
          client_id: clientId,
        }),
      })
    expect((await revoke(access, "access_token")).status).toBe(200)
    expect((await rpc(access, "tools/list")).status).toBe(401)
    expect((await revoke(refresh, "refresh_token")).status).toBe(200)
    const after = await token({
      grant_type: "refresh_token",
      refresh_token: refresh,
      client_id: clientId,
    })
    expect(after.status).toBe(400)
  })

  it("lists connected apps in settings and disconnects one at once", async () => {
    const { access, refresh, clientId } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read", "statements"],
    })
    await rpc(access, "tools/list")
    const listed = await app.request(`/api/v1/oauth-grants?w=${home}`, {
      headers: { cookie: cookies.owner },
    })
    expect(listed.status).toBe(200)
    const grants = (await listed.json()) as {
      id: string
      clientName: string
      redirectHost: string
      scopes: string[]
      connectedBy: { id: string; name: string }
      lastUsedAt: string | null
      canRevoke: boolean
    }[]
    const grant = grants.find((g) => g.scopes.includes("statements"))!
    expect(grant).toMatchObject({
      clientName: "Desk Agent",
      redirectHost: "127.0.0.1:33418",
      scopes: ["read", "statements"],
      connectedBy: { id: ownerId, name: "Owner" },
      canRevoke: true,
    })
    expect(grant.lastUsedAt).toEqual(expect.any(String))
    // Not reachable with a token of any kind.
    expect(
      (
        await app.request(`/api/v1/oauth-grants?w=${home}`, {
          headers: { authorization: `Bearer ${access}` },
        })
      ).status
    ).toBe(403)

    const gone = await app.request(`/api/v1/oauth-grants/${grant.id}`, {
      method: "DELETE",
      headers: { cookie: cookies.owner, origin: BASE },
    })
    expect(gone.status).toBe(204)
    expect((await rpc(access, "tools/list")).status).toBe(401)
    const after = await token({
      grant_type: "refresh_token",
      refresh_token: refresh,
      client_id: clientId,
    })
    expect(after.status).toBe(400)
  })
})

describe("access follows the person", () => {
  it("narrows to reading when the role drops to viewer", async () => {
    const editor = await newMember("writer", "editor")
    const { access } = await connect({
      cookie: editor.cookie,
      workspaceId: home,
      scopes: ["read", "write"],
    })
    expect(await toolNames(access)).toContain("record_payment")
    server.control.setRole(home, ownerId, editor.id, "viewer")
    const names = await toolNames(access)
    expect(names).toContain("get_ledger_summary")
    expect(names).not.toContain("record_payment")
    // Even a dispatch that names the write operation is refused.
    const write = await app.request(
      "/api/v1/payments/compose",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${access}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          service: { name: "Example" },
          plan: { name: "Basic" },
          payment: {
            amountMinor: 500,
            currency: "USD",
            paidOn: "2026-11-01",
            kind: "subscription",
          },
        }),
      },
      { mcpDispatch: true }
    )
    expect(write.status).toBe(403)
  })

  it("ends when the person leaves the workspace", async () => {
    const member = await newMember("leaver", "editor")
    const { access } = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
    })
    expect((await rpc(access, "tools/list")).status).toBe(200)
    server.control.removeMember(home, ownerId, member.id)
    expect((await rpc(access, "tools/list")).status).toBe(401)
  })

  it("ends when the account is blocked", async () => {
    const member = await newMember("blocked", "editor")
    const { access } = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
    })
    server.control.setDisabled(ownerId, member.id, true)
    expect((await rpc(access, "tools/list")).status).toBe(401)
  })

  it("ends with a password reset, refresh tokens included", async () => {
    const member = await newMember("forgetful", "editor")
    const { access, refresh, clientId } = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
    })
    await server.control.resetPassword(member.id, "a new password 2")
    expect((await rpc(access, "tools/list")).status).toBe(401)
    const after = await token({
      grant_type: "refresh_token",
      refresh_token: refresh,
      client_id: clientId,
    })
    expect(after.status).toBe(400)
  })

  it("refuses a grant made under an older password generation", async () => {
    const member = await newMember("generations", "editor")
    const { access } = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
    })
    server.sqlite
      .prepare(`update oauth_grants set generation = 'old' where user_id = ?`)
      .run(member.id)
    expect((await rpc(access, "tools/list")).status).toBe(401)
  })
})

describe("client ID metadata documents", () => {
  it("connects a client named by its metadata URL", async () => {
    cimdDocuments[CIMD_ID] = {
      client_id: CIMD_ID,
      client_name: "Hosted Agent",
      client_uri: "https://agent.example.com",
      redirect_uris: [CIMD_REDIRECT],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }
    const before = cimdFetches
    const { access } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
      clientId: CIMD_ID,
      redirectUri: CIMD_REDIRECT,
    })
    expect(cimdFetches).toBeGreaterThan(before)
    expect((await rpc(access, "tools/list")).status).toBe(200)
    const listed = (await (
      await app.request(`/api/v1/oauth-grants?w=${home}`, {
        headers: { cookie: cookies.owner },
      })
    ).json()) as { clientName: string; clientHost: string | null }[]
    expect(listed.find((g) => g.clientName === "Hosted Agent")).toMatchObject({
      clientHost: "agent.example.com",
    })
  })

  it("refuses a missing document and one that names another client", async () => {
    const missing = await authorize(
      "https://agent.example.com/oauth/missing.json",
      { cookie: cookies.owner, redirectUri: CIMD_REDIRECT }
    )
    expect(asksConsent(missing.location)).toBe(false)
    const impostor = "https://agent.example.com/oauth/impostor.json"
    cimdDocuments[impostor] = {
      ...cimdDocuments[CIMD_ID],
      client_id: CIMD_ID,
    }
    const asked = await authorize(impostor, {
      cookie: cookies.owner,
      redirectUri: CIMD_REDIRECT,
    })
    expect(asksConsent(asked.location)).toBe(false)
    expect(
      server.sqlite
        .prepare(`select 1 from auth_oauth_clients where "clientId" = ?`)
        .get(impostor)
    ).toBeUndefined()
  })

  it("fetches metadata only over HTTPS from public addresses", async () => {
    const { fetchClientMetadataResource } =
      await import("@better-auth/cimd/node")
    for (const url of [
      "http://agent.example.com/client.json",
      "https://127.0.0.1/client.json",
      "https://10.0.0.8/client.json",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/client.json",
      "https://localhost/client.json",
    ])
      await expect(fetchClientMetadataResource(url), url).rejects.toThrow()
  })
})

describe("dynamic registration limits", () => {
  it("drops registrations nobody used after a day and caps the rest", async () => {
    const { MAX_UNUSED_CLIENTS } = await import("../server/oauth")
    const stale = (await register()).body.client_id as string
    ageRegistration(stale)
    server.control.oauth.prune(Date.now())
    expect(
      server.sqlite
        .prepare(`select 1 from auth_oauth_clients where "clientId" = ?`)
        .get(stale)
    ).toBeUndefined()
    // Clients with a grant stay, however old.
    const used = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    ageRegistration(used.clientId)
    server.control.oauth.prune(Date.now())
    expect((await rpc(used.access, "tools/list")).status).toBe(200)

    const insert = server.sqlite.prepare(
      `insert into oauth_registrations (client_id, ip, created_at) values (?, ?, ?)`
    )
    const now = new Date().toISOString()
    for (let i = 0; i < MAX_UNUSED_CLIENTS; i++)
      insert.run(`filler-${i}`, `198.18.${Math.floor(i / 250)}.${i % 250}`, now)
    const full = await register({}, "203.0.113.99")
    expect(full.status).toBe(503)
    expect(full.body.error).toBe("temporarily_unavailable")
    server.sqlite
      .prepare(
        `delete from oauth_registrations where client_id like 'filler-%'`
      )
      .run()
  })

  it("caps unused registrations per address, so one host cannot close it for all", async () => {
    const { MAX_UNUSED_CLIENTS_PER_IP } = await import("../server/oauth")
    const insert = server.sqlite.prepare(
      `insert into oauth_registrations (client_id, ip, created_at) values (?, ?, ?)`
    )
    const now = new Date().toISOString()
    for (let i = 0; i < MAX_UNUSED_CLIENTS_PER_IP; i++)
      insert.run(`busy-${i}`, "203.0.113.120", now)
    expect((await register({}, "203.0.113.120")).status).toBe(503)
    expect((await register({}, "203.0.113.121")).status).toBe(201)
    // A day later they no longer count, pruned or not.
    server.sqlite
      .prepare(
        `update oauth_registrations set created_at = ? where client_id like 'busy-%'`
      )
      .run(new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString())
    expect((await register({}, "203.0.113.120")).status).toBe(201)
    server.sqlite
      .prepare(`delete from oauth_registrations where client_id like 'busy-%'`)
      .run()
  })

  it("turns a flood away before touching the database", async () => {
    // A registration a day old and unused: only the hourly prune drops it.
    const stale = (await register()).body.client_id as string
    ageRegistration(stale)
    const statuses: number[] = []
    for (let i = 0; i < 8; i++)
      statuses.push((await register({}, "203.0.113.130")).status)
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201])
    expect(statuses.slice(5)).toEqual([429, 429, 429])
    expect(
      server.sqlite
        .prepare(`select 1 from auth_oauth_clients where "clientId" = ?`)
        .get(stale)
    ).toBeTruthy()
    server.control.oauth.prune()
    expect(
      server.sqlite
        .prepare(`select 1 from auth_oauth_clients where "clientId" = ?`)
        .get(stale)
    ).toBeUndefined()
  })

  it("keeps a registration that was used once, after its connection ended", async () => {
    const first = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    const [row] = await listed(cookies.owner, home, first.clientId)
    const gone = await app.request(`/api/v1/oauth-grants/${row.id}`, {
      method: "DELETE",
      headers: { cookie: cookies.owner, origin: BASE },
    })
    expect(gone.status).toBe(204)
    ageRegistration(first.clientId)
    server.control.oauth.prune()
    // The app comes back with the client_id it cached.
    const again = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
      clientId: first.clientId,
    })
    expect((await rpc(again.access, "tools/list")).status).toBe(200)
  })

  it("rate limits registration per address", async () => {
    const statuses: number[] = []
    for (let i = 0; i < 7; i++)
      statuses.push((await register({}, "203.0.113.50")).status)
    expect(statuses).toContain(429)
    expect((await register({}, "203.0.113.51")).status).toBe(201)
  })
})

describe("rate limits", () => {
  it("does not count a known but expired token as guessing", async () => {
    const { access } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    server.sqlite
      .prepare(
        `update auth_oauth_access_tokens set "expiresAt" = ? where token = ?`
      )
      .run(
        new Date(Date.now() - 1000).toISOString(),
        createHash("sha256")
          .update(access.slice("duesat_".length))
          .digest("base64url")
      )
    const statuses = new Set<number>()
    for (let i = 0; i < 150; i++)
      statuses.add((await rpc(access, "tools/list", {}, "192.0.2.10")).status)
    expect([...statuses]).toEqual([401])
  })

  it("counts unknown tokens per address", async () => {
    const statuses: number[] = []
    for (let i = 0; i < 70; i++)
      statuses.push(
        (
          await rpc(
            `duesat_${randomBytes(24).toString("base64url")}`,
            "tools/list",
            {},
            "192.0.2.20"
          )
        ).status
      )
    expect(statuses.slice(0, 60).every((s) => s === 401)).toBe(true)
    expect(statuses.at(-1)).toBe(429)
    // Another address is not affected.
    const { access } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    expect((await rpc(access, "tools/list", {}, "192.0.2.21")).status).toBe(200)
  })
})

describe("workspace tokens", () => {
  it("still work on /mcp and the API", async () => {
    const made = await app.request("/api/v1/tokens", {
      method: "POST",
      headers: {
        cookie: cookies.owner,
        origin: BASE,
        "content-type": "application/json",
        "x-dues-workspace": home,
      },
      body: JSON.stringify({
        name: "Shortcut",
        scopes: ["read"],
        expiresInDays: null,
      }),
    })
    expect(made.status).toBe(201)
    const { token: secret } = (await made.json()) as { token: string }
    expect((await rpc(secret, "tools/list")).status).toBe(200)
    const ledger = await app.request("/api/v1/ledger", {
      headers: { authorization: `Bearer ${secret}` },
    })
    expect(ledger.status).toBe(200)
  })
})

describe("demo", () => {
  it("has no OAuth at all", async () => {
    const { createApp } = await import("../server/app")
    const demo = createApp({
      control: server.control,
      workspaces: server.workspaces,
      fx: server.fx,
      auth: server.auth,
      setupToken: () => null,
      demo: { username: "owner", password: "owner password 1" },
    })
    for (const [method, path] of [
      ["GET", "/.well-known/oauth-protected-resource"],
      ["GET", "/.well-known/oauth-protected-resource/mcp"],
      ["GET", "/.well-known/oauth-authorization-server"],
      ["GET", "/.well-known/oauth-authorization-server/api/auth"],
      ["GET", "/api/auth/.well-known/oauth-authorization-server"],
      ["GET", "/api/auth/oauth2/authorize?client_id=x"],
      ["POST", "/api/auth/oauth2/token"],
      ["POST", "/api/auth/oauth2/register"],
      ["POST", "/api/auth/oauth2/revoke"],
      ["GET", "/api/oauth/request?query=x"],
      ["POST", "/api/oauth/consent"],
      ["GET", "/api/v1/oauth-grants"],
    ]) {
      const res = await demo.request(path, {
        method,
        headers: { "content-type": "application/json", origin: BASE },
        body: method === "POST" ? "{}" : undefined,
      })
      expect(res.status, `${method} ${path}`).toBe(404)
    }
  })
})

/** Connected apps of a workspace, as Settings lists them. */
async function grantsOf(cookie: string, workspaceId: string) {
  const res = await app.request(`/api/v1/oauth-grants?w=${workspaceId}`, {
    headers: { cookie },
  })
  expect(res.status).toBe(200)
  return (await res.json()) as {
    id: string
    clientId: string
    scopes: string[]
    connectedBy: { id: string }
  }[]
}

const listed = async (cookie: string, workspaceId: string, clientId: string) =>
  (await grantsOf(cookie, workspaceId)).filter((g) => g.clientId === clientId)

/** Makes a registration (and its client) a day and an hour old. */
function ageRegistration(clientId: string) {
  const then = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()
  server.sqlite
    .prepare(
      `update auth_oauth_clients set "createdAt" = ? where "clientId" = ?`
    )
    .run(then, clientId)
  server.sqlite
    .prepare(
      `update oauth_registrations set created_at = ? where client_id = ?`
    )
    .run(then, clientId)
}

const grantRows = (clientId: string) =>
  server.sqlite
    .prepare(`select id from oauth_grants where client_id = ?`)
    .all(clientId)

async function revokeAt(clientId: string, tok: string, hint: string) {
  return app.request("/api/auth/oauth2/revoke", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-real-ip": nextIp(),
    },
    body: new URLSearchParams({
      token: tok,
      token_type_hint: hint,
      client_id: clientId,
    }),
  })
}

const refreshWith = (clientId: string, refresh: string, ip = nextIp()) =>
  token(
    {
      grant_type: "refresh_token",
      refresh_token: refresh,
      client_id: clientId,
    },
    ip
  )

/** Consent given, the code never exchanged. */
async function consentOnly(
  cookie: string,
  clientId: string,
  workspaceId: string
) {
  const asked = await authorize(clientId, { cookie })
  const given = await consent(cookie, asked.location.search.slice(1), {
    workspaceId,
    scopes: ["read"],
  })
  expect(given.status).toBe(200)
  return new URL(given.body.url as string)
}

describe("connected apps list only what still works", () => {
  it("drops a grant whose tokens were revoked at the RFC 7009 endpoint", async () => {
    const { clientId, access, refresh } = await connect({
      cookie: cookies.owner,
      workspaceId: second,
      scopes: ["read"],
    })
    // The access token alone: the app can still refresh, so it stays.
    expect((await revokeAt(clientId, access, "access_token")).status).toBe(200)
    expect(await listed(cookies.owner, second, clientId)).toHaveLength(1)
    expect((await revokeAt(clientId, refresh, "refresh_token")).status).toBe(
      200
    )
    expect(await listed(cookies.owner, second, clientId)).toHaveLength(0)
    expect(grantRows(clientId)).toHaveLength(0)
  })

  it("drops a grant ended by refresh-token reuse", async () => {
    const { clientId, refresh } = await connect({
      cookie: cookies.owner,
      workspaceId: second,
      scopes: ["read"],
    })
    expect((await refreshWith(clientId, refresh)).status).toBe(200)
    server.sqlite
      .prepare(
        `update auth_oauth_refresh_tokens set "rotationReplayExpiresAt" = ?
          where "clientId" = ? and "rotatedAt" is not null`
      )
      .run(new Date(Date.now() - 1000).toISOString(), clientId)
    expect((await refreshWith(clientId, refresh)).status).toBe(400)
    expect(await listed(cookies.owner, second, clientId)).toHaveLength(0)
    expect(grantRows(clientId)).toHaveLength(0)
  })

  it("does not list a code never exchanged, and drops it once the code expired", async () => {
    const clientId = (await register()).body.client_id as string
    const back = await consentOnly(cookies.owner, clientId, second)
    expect(back.searchParams.get("code")).toBeTruthy()
    expect(await listed(cookies.owner, second, clientId)).toHaveLength(0)
    // Still waiting for its exchange: kept.
    server.control.oauth.reconcile()
    expect(grantRows(clientId)).toHaveLength(1)
    server.control.oauth.reconcile(Date.now() + 11 * 60 * 1000 + 60_000)
    expect(grantRows(clientId)).toHaveLength(0)
  })

  it("does not list a grant whose tokens all expired", async () => {
    const { clientId } = await connect({
      cookie: cookies.owner,
      workspaceId: second,
      scopes: ["read"],
    })
    const past = new Date(Date.now() - 1000).toISOString()
    for (const table of [
      "auth_oauth_access_tokens",
      "auth_oauth_refresh_tokens",
    ])
      server.sqlite
        .prepare(`update ${table} set "expiresAt" = ? where "clientId" = ?`)
        .run(past, clientId)
    expect(await listed(cookies.owner, second, clientId)).toHaveLength(0)
  })

  it("keeps each connection of one app apart, and revokes them one by one", async () => {
    const clientId = (await register()).body.client_id as string
    const laptop = await connect({
      cookie: cookies.owner,
      workspaceId: second,
      scopes: ["read"],
      clientId,
    })
    const desktop = await connect({
      cookie: cookies.owner,
      workspaceId: second,
      scopes: ["read", "write"],
      clientId,
    })
    const rows = await listed(cookies.owner, second, clientId)
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.scopes).sort()).toEqual([
      ["read"],
      ["read", "write"],
    ])
    expect(await toolNames(laptop.access)).not.toContain("record_payment")
    expect(await toolNames(desktop.access)).toContain("record_payment")

    const desktopRow = rows.find((r) => r.scopes.includes("write"))!
    const gone = await app.request(`/api/v1/oauth-grants/${desktopRow.id}`, {
      method: "DELETE",
      headers: { cookie: cookies.owner, origin: BASE },
    })
    expect(gone.status).toBe(204)
    expect((await rpc(desktop.access, "tools/list")).status).toBe(401)
    expect((await refreshWith(clientId, desktop.refresh)).status).toBe(400)
    // The other machine goes on, refresh included.
    expect((await rpc(laptop.access, "tools/list")).status).toBe(200)
    expect((await refreshWith(clientId, laptop.refresh)).status).toBe(200)
    expect(await listed(cookies.owner, second, clientId)).toHaveLength(1)

    const back = await connect({
      cookie: cookies.owner,
      workspaceId: second,
      scopes: ["read"],
      clientId,
    })
    expect((await rpc(back.access, "tools/list")).status).toBe(200)
  })

  it("leaves a working connection as it was while another consent is abandoned or refused", async () => {
    const clientId = (await register()).body.client_id as string
    const working = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read", "write"],
      clientId,
    })
    const before = await listed(cookies.owner, home, clientId)
    // A read-only consent given but its code never exchanged...
    await consentOnly(cookies.owner, clientId, home)
    // ...one refused...
    const asked = await authorize(clientId, { cookie: cookies.owner })
    const denied = await consent(
      cookies.owner,
      asked.location.search.slice(1),
      {
        accept: false,
      }
    )
    expect(denied.status).toBe(200)
    // ...and one that fails.
    const failing = await authorize(clientId, { cookie: cookies.owner })
    expect(
      (
        await consent(cookies.owner, failing.location.search.slice(1), {
          workspaceId: "no-such-workspace",
          scopes: ["read"],
        })
      ).status
    ).toBe(404)
    expect(await toolNames(working.access)).toContain("record_payment")
    const after = await listed(cookies.owner, home, clientId)
    expect(after.map((g) => [g.id, g.scopes])).toEqual(
      before.map((g) => [g.id, g.scopes])
    )
    expect(after[0].scopes).toEqual(["read", "write"])
    const refreshed = await refreshWith(clientId, working.refresh)
    expect(refreshed.status).toBe(200)
    expect(await toolNames(refreshed.body.access_token as string)).toContain(
      "record_payment"
    )
  })
})

describe("consent is given by the person the page showed", () => {
  it("refuses when someone else signed in since the page opened", async () => {
    const other = await newMember("switcher", "editor")
    const clientId = (await register()).body.client_id as string
    const asked = await authorize(clientId, { cookie: cookies.owner })
    const query = asked.location.search.slice(1)
    // The page was opened as the owner; the browser now holds another session.
    const switched = await consent(other.cookie, query, {
      workspaceId: home,
      scopes: ["read"],
      asUserId: ownerId,
    })
    expect(switched.status).toBe(409)
    const denied = await consent(other.cookie, query, {
      accept: false,
      asUserId: ownerId,
    })
    expect(denied.status).toBe(409)
    expect(grantRows(clientId)).toHaveLength(0)
  })
})

describe("tokens are for /mcp only (RFC 8707)", () => {
  it("refuses an OAuth token on the API itself, and keeps workspace tokens working there", async () => {
    const { access } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read", "write", "statements"],
    })
    for (const path of ["/api/v1/ledger/summary", "/api/v1/payments"]) {
      const res = await app.request(path, {
        headers: { authorization: `Bearer ${access}` },
      })
      expect(res.status, path).toBe(403)
    }
    // The same operation through an MCP tool works.
    const summary = await rpc(access, "tools/call", {
      name: "get_ledger_summary",
      arguments: {},
    })
    expect((summary.body.result as { isError: boolean }).isError).toBe(false)
  })

  it("never opens admin or session-only routes, even for a server admin", async () => {
    const { access } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read", "write", "statements"],
    })
    const routes: [string, string][] = [
      ["GET", "/api/v1/tokens"],
      ["POST", "/api/v1/tokens"],
      ["GET", "/api/v1/workspaces"],
      ["POST", "/api/v1/workspaces"],
      ["GET", `/api/v1/workspaces/${home}/members`],
      ["GET", "/api/v1/me"],
      ["GET", "/api/v1/me/sessions"],
      ["GET", "/api/v1/oauth-grants"],
      ["GET", "/api/v1/admin/users"],
      ["GET", "/api/v1/admin/invites"],
      ["POST", "/api/v1/admin/invites"],
      ["PATCH", `/api/v1/admin/users/${ownerId}`],
      ["DELETE", `/api/v1/admin/users/${ownerId}`],
      ["POST", `/api/v1/admin/users/${ownerId}/reset`],
    ]
    for (const dispatch of [false, true])
      for (const [method, path] of routes) {
        const res = await app.request(
          path,
          {
            method,
            headers: {
              authorization: `Bearer ${access}`,
              "content-type": "application/json",
            },
            body: method === "GET" ? undefined : "{}",
          },
          dispatch ? { mcpDispatch: true } : undefined
        )
        expect(res.status, `${method} ${path} dispatch=${dispatch}`).toBe(403)
      }
    expect(
      (await toolNames(access)).filter((n) => /admin|token/.test(n))
    ).toEqual([])
  })
})

describe("one person, two workspaces, two roles", () => {
  it("confines each grant to its workspace and the role there", async () => {
    const person = await newMember("two-hats", "viewer", home)
    const own = server.control.createWorkspace(person.id, "Own books", (l) =>
      l.store.updateSettings({ reportingCurrency: "GBP" })
    ).id
    const clientId = (await register()).body.client_id as string
    const asked = await authorize(clientId, { cookie: person.cookie })
    const query = asked.location.search.slice(1)
    const info = (await (
      await app.request(
        `/api/oauth/request?query=${encodeURIComponent(query)}`,
        { headers: { cookie: person.cookie } }
      )
    ).json()) as {
      user: { id: string }
      workspaces: { id: string; role: string; allowed: string[] }[]
    }
    expect(info.user.id).toBe(person.id)
    expect(info.workspaces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: own,
          role: "owner",
          allowed: ["read", "write", "statements"],
        }),
        expect.objectContaining({
          id: home,
          role: "viewer",
          allowed: ["read"],
        }),
      ])
    )
    expect(info.workspaces).toHaveLength(2)
    // Viewing W2: only reading may be granted there.
    expect(
      (
        await consent(person.cookie, query, {
          workspaceId: home,
          scopes: ["read", "write"],
        })
      ).status
    ).toBe(403)

    const viewing = await connect({
      cookie: person.cookie,
      workspaceId: home,
      scopes: ["read"],
      clientId,
    })
    const owning = await connect({
      cookie: person.cookie,
      workspaceId: own,
      scopes: ["read", "write"],
      clientId,
    })
    expect(await toolNames(viewing.access)).not.toContain("record_payment")
    expect(await toolNames(owning.access)).toContain("record_payment")

    const summaryOf = async (access: string) => {
      const res = await rpc(access, "tools/call", {
        name: "get_ledger_summary",
        arguments: {},
      })
      return (res.body.result as { content: { text: string }[] }).content[0]
        .text
    }
    const homeText = await summaryOf(viewing.access)
    expect(homeText).toContain("USD")
    expect(homeText).not.toContain("GBP")
    const ownText = await summaryOf(owning.access)
    expect(ownText).toContain("GBP")
    expect(ownText).not.toContain("USD")
    // Neither can be pointed at the other workspace.
    for (const [access, other, mine] of [
      [viewing.access, own, home],
      [owning.access, home, own],
    ]) {
      const res = await app.request(
        "/api/v1/ledger/summary",
        {
          headers: {
            authorization: `Bearer ${access}`,
            "x-dues-workspace": other,
          },
        },
        { mcpDispatch: true }
      )
      expect(res.headers.get("x-dues-workspace")).toBe(mine)
    }
  })
})

describe("access ends for good", () => {
  it("stops a blocked account's refresh token, and unblocking does not bring it back", async () => {
    const member = await newMember("blocked-refresh", "editor")
    const { access, refresh, clientId } = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
    })
    server.control.setDisabled(ownerId, member.id, true)
    expect((await refreshWith(clientId, refresh)).status).toBe(400)
    server.control.setDisabled(ownerId, member.id, false)
    expect((await refreshWith(clientId, refresh)).status).toBe(400)
    expect((await rpc(access, "tools/list")).status).toBe(401)
    expect(grantRows(clientId)).toHaveLength(0)
  })

  it("revokes what a replayed authorization code issued", async () => {
    const clientId = (await register()).body.client_id as string
    const { verifier, challenge } = pkce()
    const asked = await authorize(clientId, {
      cookie: cookies.owner,
      challenge,
    })
    const given = await consent(cookies.owner, asked.location.search.slice(1), {
      workspaceId: home,
      scopes: ["read"],
    })
    const body = {
      grant_type: "authorization_code",
      code: new URL(given.body.url as string).searchParams.get("code") ?? "",
      redirect_uri: LOOPBACK,
      client_id: clientId,
      code_verifier: verifier,
      resource: RESOURCE,
    }
    const first = await token(body)
    expect(first.status).toBe(200)
    expect(
      (await rpc(first.body.access_token as string, "tools/list")).status
    ).toBe(200)
    expect((await token(body)).status).toBe(400)
    expect(
      (await rpc(first.body.access_token as string, "tools/list")).status
    ).toBe(401)
    expect(
      (await refreshWith(clientId, first.body.refresh_token as string)).status
    ).toBe(400)
    expect(grantRows(clientId)).toHaveLength(0)
  })

  it("takes a grant along with its membership, whatever removes it", async () => {
    const member = await newMember("cascade", "editor")
    const { clientId } = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
    })
    expect(grantRows(clientId)).toHaveLength(1)
    // Not through Control: the foreign key alone.
    server.sqlite
      .prepare(`delete from memberships where workspace_id = ? and user_id = ?`)
      .run(home, member.id)
    expect(grantRows(clientId)).toHaveLength(0)
    const ws = server.control.createWorkspace(member.id, "Doomed", () => {}).id
    const again = await connect({
      cookie: member.cookie,
      workspaceId: ws,
      scopes: ["read"],
    })
    expect(grantRows(again.clientId)).toHaveLength(1)
    server.sqlite.prepare(`delete from workspaces where id = ?`).run(ws)
    expect(grantRows(again.clientId)).toHaveLength(0)
  })
})

describe("token endpoint limits", () => {
  it("never locks out a shared address over refused codes or refresh tokens", async () => {
    const ip = "198.51.100.200"
    const connected = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    const { clientId } = connected
    let { refresh } = connected
    // Many people behind one cloud client refresh from one address...
    for (let i = 0; i < 80; i++) {
      const next = await refreshWith(clientId, refresh, ip)
      expect(next.status, `refresh ${i}`).toBe(200)
      refresh = next.body.refresh_token as string
    }
    // ...and one of them keeps retrying a token that no longer works, or
    // someone sends made-up codes through the same cloud client.
    for (let i = 0; i < 40; i++) {
      expect((await refreshWith(clientId, `duesrt_stale${i}`, ip)).status).toBe(
        400
      )
      const code = await token(
        {
          grant_type: "authorization_code",
          code: `made-up-${i}`,
          redirect_uri: LOOPBACK,
          client_id: clientId,
          code_verifier: pkce().verifier,
        },
        ip
      )
      expect(code.status).toBe(400)
    }
    expect((await refreshWith(clientId, refresh, ip)).status).toBe(200)
  })

  it("slows down guessing a client secret, and says for how long", async () => {
    const ip = "198.51.100.201"
    const guess = (i: number) =>
      token(
        {
          grant_type: "refresh_token",
          refresh_token: "duesrt_whatever",
          client_id: "confidential-app",
          client_secret: `guess-${i}`,
        },
        ip
      )
    const answers: { status: number; error: unknown }[] = []
    for (let i = 0; i < 31; i++) {
      const res = await guess(i)
      answers.push({ status: res.status, error: res.body.error })
    }
    expect(
      answers.slice(0, 30).every((a) => a.error === "invalid_client")
    ).toBe(true)
    expect(answers.at(-1)?.status).toBe(429)
    const res = await app.request("/api/auth/oauth2/token", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-real-ip": ip,
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: "duesrt_whatever",
        client_id: "confidential-app",
        client_secret: "one-more",
      }),
    })
    expect(res.status).toBe(429)
    const wait = Number(res.headers.get("retry-after"))
    expect(wait).toBeGreaterThan(30)
    expect(wait).toBeLessThanOrEqual(60)
    // Public clients from the same address are not guessing anything.
    const { clientId, refresh } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    expect((await refreshWith(clientId, refresh, ip)).status).toBe(200)
  })
})

/** Consent given, its code not exchanged yet: what the app holds in flight. */
async function codeInFlight(cookie: string, workspaceId: string) {
  const clientId = (await register()).body.client_id as string
  const { verifier, challenge } = pkce()
  const asked = await authorize(clientId, { cookie, challenge })
  const given = await consent(cookie, asked.location.search.slice(1), {
    workspaceId,
    scopes: ["read"],
  })
  expect(given.status).toBe(200)
  const code = new URL(given.body.url as string).searchParams.get("code") ?? ""
  return {
    clientId,
    code,
    exchange: () =>
      token({
        grant_type: "authorization_code",
        code,
        redirect_uri: LOOPBACK,
        client_id: clientId,
        code_verifier: verifier,
        resource: RESOURCE,
      }),
  }
}

const codeKept = (code: string) =>
  server.sqlite
    .prepare(`select 1 from auth_verifications where identifier = ?`)
    .get(createHash("sha256").update(code).digest("base64url")) !== undefined

describe("codes in flight end with the access they were for", () => {
  it("are kept where Dues looks for them", async () => {
    const flight = await codeInFlight(cookies.owner, home)
    expect(codeKept(flight.code)).toBe(true)
    expect((await flight.exchange()).status).toBe(200)
    expect(codeKept(flight.code)).toBe(false)
  })

  const cases: [string, (userId: string, cookie: string) => Promise<void>][] = [
    [
      "the member is removed",
      async (id) => server.control.removeMember(home, ownerId, id),
    ],
    [
      "the account is blocked",
      async (id) => server.control.setDisabled(ownerId, id, true),
    ],
    [
      "the password is reset",
      async (id) => {
        await server.control.resetPassword(id, "a new password 2")
      },
    ],
    [
      "the person signs out everywhere",
      async (_id, cookie) => {
        const res = await app.request("/api/auth/revoke-other-sessions", {
          method: "POST",
          headers: { cookie, origin: BASE, "content-type": "application/json" },
          body: "{}",
        })
        expect(res.status).toBe(200)
      },
    ],
    [
      "the connection is revoked",
      async (id) => {
        const row = server.sqlite
          .prepare(`select id from oauth_grants where user_id = ?`)
          .get(id) as { id: string }
        expect(server.control.oauth.revoke(row.id)).toBe(true)
      },
    ],
  ]
  for (const [name, end] of cases)
    it(`when ${name}`, async () => {
      const member = await newMember(
        `flight-${name.split(" ").at(-1)}`,
        "editor"
      )
      const flight = await codeInFlight(member.cookie, home)
      await end(member.id, member.cookie)
      expect(codeKept(flight.code)).toBe(false)
      const late = await flight.exchange()
      expect(late.status).toBe(400)
      expect(late.body.error).toBe("invalid_grant")
      expect(
        server.sqlite
          .prepare(
            `select count(*) as n from auth_oauth_access_tokens where "clientId" = ?`
          )
          .get(flight.clientId)
      ).toEqual({ n: 0 })
    })

  it("refuses a code whose connection is gone even if it was left behind, and never revives its tokens", async () => {
    const member = await newMember("flight-left", "editor")
    const flight = await codeInFlight(member.cookie, home)
    // The connection's row alone, as a membership's cascade takes it.
    server.sqlite
      .prepare(`delete from oauth_grants where client_id = ?`)
      .run(flight.clientId)
    expect(codeKept(flight.code)).toBe(true)
    expect((await flight.exchange()).status).toBe(400)
    expect(codeKept(flight.code)).toBe(false)
    // Connecting again gives a new connection; nothing older comes back.
    const again = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
      clientId: flight.clientId,
    })
    expect((await rpc(again.access, "tools/list")).status).toBe(200)
    expect(grantRows(flight.clientId)).toHaveLength(1)
  })

  it("refuses tokens minted for a connection that was revoked meanwhile, and sweeps them", async () => {
    const member = await newMember("flight-race", "editor")
    const { clientId, access, refresh } = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
    })
    // The row went while Better Auth was still minting.
    server.sqlite
      .prepare(`delete from oauth_grants where client_id = ?`)
      .run(clientId)
    expect((await rpc(access, "tools/list")).status).toBe(401)
    expect((await refreshWith(clientId, refresh)).status).toBe(400)
    expect(
      server.sqlite
        .prepare(
          `select count(*) as n from auth_oauth_refresh_tokens where "clientId" = ?`
        )
        .get(clientId)
    ).toEqual({ n: 0 })
  })
})

describe("signing out everywhere", () => {
  it("ends connected apps with a password change that signs out other devices", async () => {
    const member = await newMember("changer", "editor")
    const { access, refresh, clientId } = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
    })
    const res = await app.request("/api/auth/change-password", {
      method: "POST",
      headers: {
        cookie: member.cookie,
        origin: BASE,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        currentPassword: "changer password 1",
        newPassword: "changer password 2",
        revokeOtherSessions: true,
      }),
    })
    expect(res.status).toBe(200)
    expect((await rpc(access, "tools/list")).status).toBe(401)
    expect((await refreshWith(clientId, refresh)).status).toBe(400)
    expect(grantRows(clientId)).toHaveLength(0)
  })

  it("ends them when signing out every other device", async () => {
    const member = await newMember("signer-out", "editor")
    const { access, refresh, clientId } = await connect({
      cookie: member.cookie,
      workspaceId: home,
      scopes: ["read"],
    })
    const res = await app.request("/api/auth/revoke-other-sessions", {
      method: "POST",
      headers: {
        cookie: member.cookie,
        origin: BASE,
        "content-type": "application/json",
      },
      body: "{}",
    })
    expect(res.status).toBe(200)
    expect((await rpc(access, "tools/list")).status).toBe(401)
    expect((await refreshWith(clientId, refresh)).status).toBe(400)
  })
})

describe("OpenID prompts", () => {
  for (const extra of <Record<string, string>[]>[
    { prompt: "login" },
    { max_age: "0" },
    { prompt: "login consent", max_age: "0" },
    { prompt: "select_account" },
  ])
    it(`asks a signed-in person for consent once with ${JSON.stringify(extra)}`, async () => {
      const clientId = (await register()).body.client_id as string
      const { verifier, challenge } = pkce()
      const asked = await authorize(clientId, {
        cookie: cookies.owner,
        challenge,
        extra,
      })
      expect(asksConsent(asked.location)).toBe(true)
      const signed = asked.location.searchParams
      expect(signed.get("prompt") ?? "").not.toContain("login")
      expect(signed.has("max_age")).toBe(false)
      const given = await consent(
        cookies.owner,
        asked.location.search.slice(1),
        {
          workspaceId: home,
          scopes: ["read"],
        }
      )
      expect(given.status).toBe(200)
      const back = new URL(given.body.url as string)
      expect(back.origin + back.pathname).toBe(LOOPBACK)
      const issued = await token({
        grant_type: "authorization_code",
        code: back.searchParams.get("code") ?? "",
        redirect_uri: LOOPBACK,
        client_id: clientId,
        code_verifier: verifier,
        resource: RESOURCE,
      })
      expect(issued.status).toBe(200)
    })

  it("still answers prompt=none without showing anything", async () => {
    const clientId = (await register()).body.client_id as string
    const asked = await authorize(clientId, {
      cookie: cookies.owner,
      extra: { prompt: "none" },
    })
    expect(asked.location.origin + asked.location.pathname).toBe(LOOPBACK)
    expect(asked.location.searchParams.get("error")).toBe("consent_required")
  })
})

describe("discovery under load", () => {
  it("serves server and resource metadata to one busy address without limits", async () => {
    for (const path of [
      "/.well-known/oauth-authorization-server/api/auth",
      "/.well-known/oauth-protected-resource/mcp",
    ]) {
      const statuses = new Set<number>()
      for (let i = 0; i < 120; i++)
        statuses.add(
          (
            await app.request(path, {
              headers: { "x-real-ip": "198.51.100.77" },
            })
          ).status
        )
      expect([...statuses], path).toEqual([200])
    }
  })

  it("answers a revalidation with 304", async () => {
    const path = "/.well-known/oauth-authorization-server/api/auth"
    const first = await app.request(path)
    const etag = first.headers.get("etag")
    expect(etag).toBeTruthy()
    expect(first.headers.get("access-control-allow-origin")).toBe("*")
    const again = await app.request(path, {
      headers: { "if-none-match": etag ?? "" },
    })
    expect(again.status).toBe(304)
    // As a proxy may send it: weak, among others.
    const weak = await app.request(path, {
      headers: { "if-none-match": `"other", W/${etag}` },
    })
    expect(weak.status).toBe(304)
    const head = await app.request(path, { method: "HEAD" })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe("")
  })
})

describe("Better Auth upgrade canary", () => {
  // Every table and column Dues reads or writes in raw SQL (server/oauth.ts,
  // server/oauth-routes.ts). A Better Auth upgrade that renames one fails
  // here, not in production. See docs/architecture.md before upgrading.
  const READ: Record<string, string[]> = {
    auth_oauth_clients: [
      "clientId",
      "clientDiscoveryId",
      "disabled",
      "name",
      "scopes",
      "redirectUris",
      "createdAt",
    ],
    auth_oauth_client_resources: ["clientId"],
    auth_oauth_access_tokens: [
      "token",
      "clientId",
      "userId",
      "referenceId",
      "resources",
      "scopes",
      "expiresAt",
      "revoked",
      "refreshId",
    ],
    auth_oauth_refresh_tokens: [
      "id",
      "clientId",
      "userId",
      "referenceId",
      "expiresAt",
      "revoked",
      "rotationReplayResponse",
      "rotationReplayExpiresAt",
    ],
    auth_oauth_consents: ["clientId", "userId", "referenceId"],
    auth_verifications: ["id", "identifier", "value"],
  }

  it("finds every OAuth table and column Dues reads", async () => {
    const { OAUTH_TABLES } = await import("../server/oauth")
    for (const table of Object.values(OAUTH_TABLES))
      expect(
        server.sqlite
          .prepare(
            `select 1 from sqlite_master where type = 'table' and name = ?`
          )
          .get(table),
        table
      ).toBeTruthy()
    for (const [table, columns] of Object.entries(READ)) {
      const have = (
        server.sqlite
          .prepare(`select name from pragma_table_info(?)`)
          .all(table) as { name: string }[]
      ).map((c) => c.name)
      for (const column of columns)
        expect(have, `${table}.${column}`).toContain(column)
    }
  })

  it("stores list fields as JSON text and dates as ISO text, as the SQL assumes", async () => {
    // The SQL compares these columns with Date#toISOString() as strings:
    // only the very same format (milliseconds, Z) sorts like time.
    const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
    const { clientId, refresh } = await connect({
      cookie: cookies.owner,
      workspaceId: home,
      scopes: ["read"],
    })
    expect((await refreshWith(clientId, refresh)).status).toBe(200)
    const dates: [string, string][] = [
      ["auth_oauth_access_tokens", "expiresAt"],
      ["auth_oauth_refresh_tokens", "expiresAt"],
      ["auth_oauth_refresh_tokens", "rotationReplayExpiresAt"],
      ["auth_oauth_clients", "createdAt"],
    ]
    for (const [table, column] of dates) {
      const row = server.sqlite
        .prepare(
          `select typeof("${column}") as type, "${column}" as value
             from ${table} where "clientId" = ? and "${column}" is not null
            limit 1`
        )
        .get(clientId) as { type: string; value: string }
      expect(row, `${table}.${column}`).toBeTruthy()
      expect(row.type, `${table}.${column}`).toBe("text")
      expect(row.value, `${table}.${column}`).toMatch(ISO)
    }
    for (const column of ["created_at", "exchanged_at", "updated_at"]) {
      const row = server.sqlite
        .prepare(
          `select ${column} as value from oauth_grants where client_id = ?`
        )
        .get(clientId) as { value: string }
      expect(row.value, `oauth_grants.${column}`).toMatch(ISO)
    }
    // The default a migration fills in, too.
    const { value } = server.sqlite
      .prepare(`select strftime('%Y-%m-%dT%H:%M:%fZ', 'now') as value`)
      .get() as { value: string }
    expect(value).toMatch(ISO)
    const row = server.sqlite
      .prepare(
        `select resources, scopes from auth_oauth_access_tokens where "clientId" = ? limit 1`
      )
      .get(clientId) as { resources: string; scopes: string }
    expect(JSON.parse(row.resources)).toEqual([RESOURCE])
    expect(Array.isArray(JSON.parse(row.scopes))).toBe(true)
    // Codes: JSON that starts with its type, as the cleanup matches them.
    const flight = await codeInFlight(cookies.owner, home)
    const code = server.sqlite
      .prepare(`select "value" from auth_verifications where identifier = ?`)
      .get(createHash("sha256").update(flight.code).digest("base64url")) as {
      value: string
    }
    expect(code.value.startsWith('{"type":"authorization_code",')).toBe(true)
    expect(typeof JSON.parse(code.value).referenceId).toBe("string")
  })

  it("pins Better Auth exactly, every package at one version", async () => {
    const { readFileSync } = await import("node:fs")
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      dependencies: Record<string, string>
    }
    const versions = Object.entries(pkg.dependencies)
      .filter(
        ([name]) => name === "better-auth" || name.startsWith("@better-auth/")
      )
      .map(([, v]) => v)
    expect(versions.length).toBeGreaterThanOrEqual(3)
    for (const v of versions) expect(v).toMatch(/^\d+\.\d+\.\d+$/)
    expect(new Set(versions).size).toBe(1)
  })
})

describe("hostOf", () => {
  it("shows the scheme for addresses outside the web", async () => {
    const { hostOf } = await import("../server/oauth")
    expect(hostOf("https://claude.ai/api/mcp/auth_callback")).toBe("claude.ai")
    expect(hostOf("http://127.0.0.1:33418/callback")).toBe("127.0.0.1:33418")
    // A native app's scheme is what decides where the code goes.
    expect(hostOf("evilapp://claude.ai/api/mcp/auth_callback")).toBe(
      "evilapp://claude.ai"
    )
    expect(hostOf("cursor://anysphere.cursor-mcp/oauth/callback")).toBe(
      "cursor://anysphere.cursor-mcp"
    )
    expect(hostOf("com.example.app:/callback")).toBe("com.example.app:")
  })
})
