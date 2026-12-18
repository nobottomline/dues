import { createHash } from "node:crypto"
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider"
import { Hono, type Context } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"
import type { Auth } from "./auth"
import type { Control } from "./control"
import { env } from "./env"
import {
  AttemptWindow,
  clientIp,
  etagMatches,
  forAuth,
  rateKey,
  sameOriginWrites,
} from "./http"
import {
  hostOf,
  mcpResource,
  OAUTH_TABLES,
  parseTokenScopes,
  scopesForRole,
  withConsentReference,
} from "./oauth"
import type { PeopleEnv } from "./people-api"
import { TOKEN_SCOPES } from "./tokens"

/**
 * The parts of Better Auth's OAuth provider reachable from outside, by
 * method and path. Client management, consent records, introspection and
 * userinfo stay server-side: Dues has no use for them over HTTP, and the
 * consent step goes through /api/oauth/consent below.
 */
const OPEN_OAUTH = new Set([
  "GET /api/auth/oauth2/authorize",
  "POST /api/auth/oauth2/token",
  "POST /api/auth/oauth2/register",
  "POST /api/auth/oauth2/revoke",
])
/** Called from other origins (browser-based MCP clients): CORS, no cookies. */
const CROSS_ORIGIN = new Set([
  "/api/auth/oauth2/token",
  "/api/auth/oauth2/register",
  "/api/auth/oauth2/revoke",
])

/** Paths that belong to OAuth, all of them gone in the demo. */
export const isOAuthPath = (path: string) =>
  path.startsWith("/.well-known/oauth-") ||
  path.startsWith("/api/auth/oauth2/") ||
  path.startsWith("/api/auth/admin/oauth2/") ||
  path.startsWith("/api/auth/.well-known/") ||
  path.startsWith("/api/oauth/") ||
  path.startsWith("/api/v1/oauth-grants")

const cors = (c: Context) => {
  c.header("access-control-allow-origin", "*")
  c.header("access-control-allow-methods", "GET, POST, OPTIONS")
  c.header(
    "access-control-allow-headers",
    "authorization, content-type, mcp-protocol-version"
  )
  c.header("access-control-max-age", "86400")
}

/**
 * Discovery, the OAuth endpoints and the consent API, mounted by
 * server/app.ts before Better Auth's catch-all route.
 */
export function oauthRoutes(deps: { auth: Auth; control: Control }) {
  const { auth, control } = deps
  const app = new Hono()
  const resource = mcpResource(env.baseUrl)
  // Better Auth's issuer: the base URL and its base path, from the
  // configuration, never from a request's Host header. Better Auth takes
  // its issuer from its own base URL when tokens are opaque, so it has a
  // path; see docs/architecture.md, "Connected apps (OAuth)".
  const issuer = `${env.baseUrl}/api/auth`
  const issuerPath = new URL(issuer).pathname
  /**
   * Client secrets refused at the token endpoint, per address. Only those
   * are guesses: a refused code or refresh token is a client's own stale
   * state, and cloud clients (claude.ai, ChatGPT) send everyone's from a
   * few shared addresses. Codes and refresh tokens are long random strings,
   * and Better Auth's flood guard bounds the rest.
   */
  const secretFailures = new AttemptWindow(30, 60_000)
  /** Registrations per address, before anything is read or written. */
  const registrations = new AttemptWindow(5, 60_000)

  // RFC 9728: where a client that met a 401 at /mcp learns who issues tokens.
  const protectedResource = (c: Context) => {
    cors(c)
    c.header("cache-control", "public, max-age=3600")
    return c.json({
      resource,
      authorization_servers: [issuer],
      bearer_methods_supported: ["header"],
      scopes_supported: [...TOKEN_SCOPES],
      resource_name: "Dues",
    })
  }
  app.on(
    ["GET", "HEAD"],
    [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
    ],
    protectedResource
  )
  // RFC 8414 §3.1: the issuer has a path, so its metadata lives at the
  // path-inserted address and nowhere else. A document at the bare
  // address would name an issuer that address does not derive from
  // (§3.3), and the MCP SDK, Claude Code and Codex all start from the
  // issuer the resource metadata names. The document is the same for the
  // life of the process: built once, from Better Auth's server-side API
  // (so its per-address rate limit never answers discovery with a 429),
  // and served with an ETag.
  let metadata: Promise<{ body: string; etag: string }> | null = null
  const loadMetadata = () =>
    (metadata ??= Promise.resolve(auth.api.getOAuthServerConfig()).then(
      (doc) => {
        const body = JSON.stringify(
          advertised({ ...doc } as Record<string, unknown>)
        )
        const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"`
        return { body, etag }
      },
      (error: unknown) => {
        metadata = null
        throw error
      }
    ))
  const serverMetadata = async (c: Context) => {
    const { body, etag } = await loadMetadata()
    cors(c)
    c.header("cache-control", "public, max-age=3600")
    c.header("etag", etag)
    if (etagMatches(c.req.header("if-none-match") ?? "", etag))
      return c.body(null, 304)
    c.header("content-type", "application/json")
    if (c.req.method === "HEAD") return c.body(null, 200)
    return c.body(body, 200)
  }
  app.on(
    ["GET", "HEAD"],
    `/.well-known/oauth-authorization-server${issuerPath}`,
    serverMetadata
  )
  // Not here: the bare address, OpenID discovery (there is no OpenID
  // Connect) and Better Auth's own suffixed copy.
  app.all("/.well-known/oauth-authorization-server", (c) =>
    c.json({ error: "Not found" }, 404)
  )
  app.all("/.well-known/openid-configuration/*", (c) =>
    c.json({ error: "Not found" }, 404)
  )
  app.all("/.well-known/openid-configuration", (c) =>
    c.json({ error: "Not found" }, 404)
  )
  app.on(["OPTIONS"], "/.well-known/*", (c) => {
    cors(c)
    return c.body(null, 204)
  })

  app.all("/api/auth/oauth2/*", (c) => openEndpoint(c))
  app.all("/api/auth/admin/oauth2/*", (c) =>
    c.json({ error: "Not found" }, 404)
  )
  app.all("/api/auth/.well-known/*", (c) => openEndpoint(c))

  async function openEndpoint(c: Context) {
    const path = c.req.path
    if (c.req.method === "OPTIONS" && CROSS_ORIGIN.has(path)) {
      cors(c)
      return c.body(null, 204)
    }
    if (!OPEN_OAUTH.has(`${c.req.method} ${path}`))
      return c.json({ error: "Not found" }, 404)
    const ip = clientIp(c)
    // Counted by address, an IPv6 client by its /64 (see rateKey).
    const key = rateKey(ip)
    const crossOrigin = CROSS_ORIGIN.has(path)
    /** An answer of Dues's own, readable by browser-based clients. */
    const refuse = (
      status: 400 | 429 | 503,
      error: string,
      description: string,
      wait?: number
    ) => {
      if (crossOrigin) cors(c)
      c.header("cache-control", "no-store")
      if (wait !== undefined) c.header("retry-after", String(wait))
      return c.json({ error, error_description: description }, status)
    }

    if (path === "/api/auth/oauth2/register") {
      // Counted first: a flood is turned away before anything is read.
      const wait = registrations.hit(key)
      if (wait !== null)
        return refuse(
          429,
          "slow_down",
          "Too many registrations, wait a minute",
          wait
        )
      if (!control.oauth.registrationOpen(key))
        return refuse(
          503,
          "temporarily_unavailable",
          "Too many apps registered without being connected; try again later",
          3600
        )
    }

    let request = forAuth(c)
    let secret = false
    if (path === "/api/auth/oauth2/authorize")
      request = forAuth(c, { url: authorizeUrl(new URL(c.req.url)) })
    if (path === "/api/auth/oauth2/token") {
      const text = await c.req.text()
      const form = tokenForm(text, c.req.header("content-type"))
      secret =
        form.has("client_secret") ||
        form.has("client_assertion") ||
        /^basic\s/i.test(c.req.header("authorization") ?? "")
      if (secret) {
        const wait = secretFailures.blocked(key)
        if (wait !== null)
          return refuse(
            429,
            "slow_down",
            "Too many failed requests, wait a minute",
            wait
          )
      }
      // A code or refresh token whose connection was revoked, or whose
      // person lost access, gets nothing, whatever Better Auth would say.
      const grantType = form.get("grant_type")
      const admitted =
        grantType === "authorization_code"
          ? control.oauth.admitCode(form.get("code") ?? "")
          : grantType === "refresh_token"
            ? control.oauth.admitRefresh(form.get("refresh_token") ?? "")
            : true
      if (!admitted)
        return refuse(400, "invalid_grant", "This authorization was withdrawn")
      request = rawForAuth(c, ip, text)
    }

    const response = await auth.handler(request)
    if (path === "/api/auth/oauth2/token") {
      if (response.ok) {
        const issued = (await response
          .clone()
          .json()
          .catch(() => null)) as { access_token?: unknown } | null
        if (typeof issued?.access_token === "string")
          control.oauth.noteIssued(issued.access_token)
      } else if (secret) {
        const failed = (await response
          .clone()
          .json()
          .catch(() => null)) as { error?: unknown } | null
        if (failed?.error === "invalid_client") secretFailures.hit(key)
      }
    }
    if (path === "/api/auth/oauth2/register" && response.status === 201) {
      const made = (await response
        .clone()
        .json()
        .catch(() => null)) as { client_id?: unknown } | null
      if (typeof made?.client_id === "string")
        control.oauth.noteRegistered(made.client_id, key)
    }
    // A revocation, a refresh-token replay (Better Auth then drops the whole
    // family) or a replayed code may have ended a connection's last token.
    if (path === "/api/auth/oauth2/token" || path === "/api/auth/oauth2/revoke")
      control.oauth.reconcile()
    if (!crossOrigin) return response
    const out = new Response(response.body, response)
    out.headers.set("access-control-allow-origin", "*")
    return out
  }

  /**
   * Every token is for this server's /mcp (RFC 8707): a request that names
   * no resource gets it, any other is refused by Better Auth. And every
   * grant can refresh: consent already asks for lasting access, and a
   * client that did not ask for offline_access would otherwise lose its
   * refresh token with the browser session it was granted in.
   */
  function authorizeUrl(url: URL) {
    const params = url.searchParams
    if (!params.has("resource")) params.set("resource", resource)
    // prompt=login|create|select_account and max_age come from OpenID
    // Connect, which Dues does not offer (no openid scope); RFC 6749 §3.1
    // has a server ignore parameters it does not define. Left in, Better
    // Auth would send a signed-in person to sign in again on a page that
    // only signed-out people reach, round and round. Consent itself is
    // always asked, so prompt=consent changes nothing; prompt=none stays,
    // for the error it asks for.
    const prompt = params.get("prompt")
    if (prompt !== null) {
      const kept = prompt.split(" ").filter((p) => p && !IGNORED_PROMPTS.has(p))
      if (kept.length) params.set("prompt", kept.join(" "))
      else params.delete("prompt")
    }
    params.delete("max_age")
    const scope = params.get("scope")
    if (scope !== null) {
      const scopes = scope.split(" ").filter(Boolean)
      if (!scopes.includes("offline_access")) scopes.push("offline_access")
      params.set("scope", scopes.join(" "))
    }
    return url
  }

  /* ------------------------------- Consent ------------------------------- */

  app.use("/api/oauth/*", sameOriginWrites())
  /** The browser's headers (its session cookie), as Better Auth expects them. */
  const authHeaders = (c: Context) => {
    const headers = new Headers(c.req.raw.headers)
    headers.delete("x-forwarded-for")
    headers.delete("x-real-ip")
    headers.delete("cf-connecting-ip")
    headers.delete("content-length")
    headers.set("x-dues-client-ip", clientIp(c))
    return headers
  }

  const signedIn = async (c: Context) => {
    const session = await auth.api
      .getSession({ headers: c.req.raw.headers })
      .catch(() => null)
    if (!session || !control.isActive(session.user.id))
      throw new HTTPException(401, { message: "Not signed in" })
    return session
  }

  /** The authorization request the page was sent with, as Better Auth signed it. */
  const readRequest = async (query: string) => {
    const ctx = await auth.$context
    if (!(await verifyOAuthQueryParams(query, ctx.secret)))
      throw new HTTPException(400, {
        message:
          "This request has expired. Start connecting again from the app.",
      })
    const params = new URLSearchParams(query)
    const clientId = params.get("client_id") ?? ""
    const redirectUri = params.get("redirect_uri") ?? ""
    const client = control.sqlite
      .prepare(
        `select name, "clientDiscoveryId" as discovery, disabled, scopes,
                "redirectUris" as redirectUris
           from ${OAUTH_TABLES.oauthClient} where "clientId" = ?`
      )
      .get(clientId) as
      | {
          name: string | null
          discovery: string | null
          disabled: number | null
          scopes: string | null
          redirectUris: string
        }
      | undefined
    if (!client || client.disabled)
      throw new HTTPException(400, { message: "This app is not known here" })
    const scope = params.get("scope")
    return {
      clientId,
      redirectUri,
      client,
      offline: (scope ?? client.scopes ?? "").includes("offline_access"),
      requested: parseTokenScopes(scope ?? client.scopes),
    }
  }

  const queryInput = z.object({ query: z.string().min(1).max(8192) })

  app.get("/api/oauth/request", async (c) => {
    const session = await signedIn(c)
    const parsed = queryInput.safeParse({ query: c.req.query("query") })
    if (!parsed.success)
      throw new HTTPException(400, { message: "Missing request" })
    const request = await readRequest(parsed.data.query)
    c.header("cache-control", "no-store")
    return c.json({
      // Who is consenting: sent back with the answer, so a tab that signed
      // in as someone else meanwhile cannot consent for them.
      user: { id: session.user.id, name: session.user.name },
      client: {
        name: request.client.name,
        // A Client ID Metadata Document client is named by its own
        // address; that host is the one thing about it that is checked.
        host: request.client.discovery ? hostOf(request.clientId) : null,
      },
      redirectUri: request.redirectUri,
      redirectHost: hostOf(request.redirectUri),
      requested: request.requested,
      workspaces: control.workspacesBriefOf(session.user.id).map((w) => ({
        id: w.id,
        name: w.name,
        role: w.role,
        allowed: scopesForRole(w.role).filter((s) =>
          request.requested.includes(s)
        ),
      })),
    })
  })

  const consentInput = z.discriminatedUnion("accept", [
    z.object({
      accept: z.literal(false),
      query: z.string().min(1).max(8192),
      asUserId: z.string().min(1).max(64),
    }),
    z.object({
      accept: z.literal(true),
      query: z.string().min(1).max(8192),
      asUserId: z.string().min(1).max(64),
      workspaceId: z.string().min(1).max(64),
      scopes: z.array(z.enum(TOKEN_SCOPES)).min(1).max(3),
    }),
  ])

  // A same-origin JSON POST from the consent page (sameOriginWrites in
  // server/app.ts): a form on another site cannot send it with the cookie.
  app.post("/api/oauth/consent", async (c) => {
    const session = await signedIn(c)
    const parsed = consentInput.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success)
      throw new HTTPException(400, { message: "Invalid consent" })
    const input = parsed.data
    // The page showed this person's workspaces; whoever is signed in now
    // must be the same person.
    if (input.asUserId !== session.user.id)
      throw new HTTPException(409, {
        message: "Someone else is signed in now; nothing was allowed",
      })
    const request = await readRequest(input.query)
    const headers = authHeaders(c)
    if (!input.accept) {
      const answer = (await auth.api.oauth2Consent({
        body: { accept: false, oauth_query: input.query },
        headers,
      })) as { url: string }
      return c.json({ url: answer.url })
    }
    const role = control.roleIn(input.workspaceId, session.user.id)
    if (!role) throw new HTTPException(404, { message: "Workspace not found" })
    const allowed = scopesForRole(role)
    const scopes = TOKEN_SCOPES.filter((s) => input.scopes.includes(s))
    if (scopes.some((s) => !allowed.includes(s)))
      throw new HTTPException(403, {
        message: "You can only let apps view this workspace",
      })
    if (scopes.some((s) => !request.requested.includes(s)))
      throw new HTTPException(400, { message: "The app did not ask for this" })
    // A connection of its own, begun before its code: no code ever exists
    // without it, and a connection that already works is left as it is.
    const grantId = control.oauth.begin({
      clientId: request.clientId,
      userId: session.user.id,
      workspaceId: input.workspaceId,
      scopes,
      redirectUri: request.redirectUri,
    })
    let issued = false
    try {
      const answer = (await withConsentReference(grantId, () =>
        auth.api.oauth2Consent({
          body: {
            accept: true,
            scope: [
              ...scopes,
              ...(request.offline ? ["offline_access"] : []),
            ].join(" "),
            oauth_query: input.query,
          },
          headers,
        })
      )) as { url: string }
      issued = new URL(answer.url).searchParams.has("code")
      return c.json({ url: answer.url })
    } finally {
      control.oauth.settle(grantId, issued)
    }
  })

  return app
}

/** OpenID Connect prompts Dues ignores; see authorizeUrl(). */
const IGNORED_PROMPTS = new Set(["login", "create", "select_account"])

/** A token request's parameters, form-encoded (RFC 6749) or JSON. */
function tokenForm(text: string, type: string | undefined) {
  if (type?.includes("json"))
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>
      return new URLSearchParams(
        Object.entries(parsed).flatMap(([k, v]): [string, string][] =>
          typeof v === "string" ? [[k, v]] : []
        )
      )
    } catch {
      return new URLSearchParams()
    }
  return new URLSearchParams(text)
}

/** The request for Better Auth with its body as read, type unchanged. */
function rawForAuth(c: Context, ip: string, body: string) {
  const headers = new Headers(c.req.raw.headers)
  headers.delete("x-forwarded-for")
  headers.delete("x-real-ip")
  headers.delete("cf-connecting-ip")
  headers.delete("content-length")
  headers.set("x-dues-client-ip", ip)
  return new Request(c.req.raw.url, { method: "POST", headers, body })
}

/**
 * What the server metadata advertises, corrected where Better Auth's
 * defaults do not fit: introspection is not served (resource and server
 * are one process), and public clients revoke their own tokens without a
 * secret, as RFC 7009 §2.1 allows.
 */
function advertised(doc: Record<string, unknown>) {
  const out = { ...doc }
  delete out.introspection_endpoint
  delete out.introspection_endpoint_auth_methods_supported
  delete out.introspection_endpoint_auth_signing_alg_values_supported
  const revoke = Array.isArray(out.revocation_endpoint_auth_methods_supported)
    ? (out.revocation_endpoint_auth_methods_supported as string[])
    : []
  out.revocation_endpoint_auth_methods_supported = revoke.includes("none")
    ? revoke
    : [...revoke, "none"]
  return out
}

/**
 * Connected apps of a workspace, for Settings → API & agents. Mounted on
 * /api/v1 after its sign-in check; automation tokens never reach it (it is
 * not a published operation).
 */
export function oauthGrantsApi(control: Control) {
  const api = new Hono<PeopleEnv>()
  const viewer = (c: Context<PeopleEnv>) => {
    if (c.get("token"))
      throw new HTTPException(403, { message: "Not for tokens" })
    return c.get("userId")
  }
  api.get("/", (c) => {
    const userId = viewer(c)
    const workspaceId =
      c.req.header("x-dues-workspace") ?? (c.req.query("w") || undefined)
    const role = workspaceId ? control.roleIn(workspaceId, userId) : null
    if (!workspaceId || !role)
      throw new HTTPException(404, { message: "Workspace not found" })
    return c.json(
      control.oauth.list(workspaceId).map((g) => ({
        ...g,
        // Anyone who may edit here, and whoever connected it.
        canRevoke: role !== "viewer" || g.connectedBy.id === userId,
      }))
    )
  })
  api.delete("/:id", (c) => {
    const userId = viewer(c)
    const grant = control.oauth.get(c.req.param("id"))
    const role = grant ? control.roleIn(grant.workspaceId, userId) : null
    if (!grant || !role) throw new HTTPException(404, { message: "Not found" })
    if (role === "viewer" && grant.userId !== userId)
      throw new HTTPException(403, {
        message: "Only someone who can edit here can disconnect this app",
      })
    control.oauth.revoke(c.req.param("id"))
    return c.body(null, 204)
  })
  return api
}
