import { AsyncLocalStorage } from "node:async_hooks"
import { createHash, randomUUID } from "node:crypto"
import { cimd } from "@better-auth/cimd"
import { fetchClientMetadataResource } from "@better-auth/cimd/node"
import {
  oauthProvider,
  type ClientMetadataResourceFetch,
} from "@better-auth/oauth-provider"
import type Database from "better-sqlite3"
import type { WorkspaceRole } from "./db/control-schema"
import { TOKEN_SCOPES, type TokenScope } from "./tokens"

/**
 * OAuth for MCP clients (claude.ai, ChatGPT, Claude Code, Codex, Cursor, VS
 * Code): Better Auth's OAuth provider with Client ID Metadata Documents and
 * open dynamic registration. Better
 * Auth runs the protocol (authorize, token, PKCE, refresh rotation,
 * revocation); Dues decides what a grant reaches: one workspace, chosen at
 * consent, with what the person's role there still allows. See
 * docs/architecture.md, "Connected apps (OAuth)".
 */

/** Scopes a client may ask for: the token scopes and refresh tokens. */
export const OAUTH_SCOPES = [...TOKEN_SCOPES, "offline_access"] as const

/** Prefixes on what Better Auth hands out; only the rest is stored, hashed. */
export const ACCESS_TOKEN_PREFIX = "duesat_"
export const REFRESH_TOKEN_PREFIX = "duesrt_"

/** Access tokens are opaque and short; refresh tokens rotate on every use. */
export const ACCESS_TOKEN_SECONDS = 60 * 60
export const REFRESH_TOKEN_SECONDS = 60 * 60 * 24 * 60

/** Better Auth's OAuth tables, named like the other auth_* tables. */
export const OAUTH_TABLES = {
  oauthClient: "auth_oauth_clients",
  oauthResource: "auth_oauth_resources",
  oauthClientResource: "auth_oauth_client_resources",
  oauthRefreshToken: "auth_oauth_refresh_tokens",
  oauthAccessToken: "auth_oauth_access_tokens",
  oauthConsent: "auth_oauth_consents",
  oauthClientAssertion: "auth_oauth_client_assertions",
} as const

/** The page that signs in (through the app's own sign-in) and asks consent. */
export const CONSENT_PATH = "/oauth/consent"

/**
 * How long an authorization code lives (Better Auth's default): a
 * connection begun at consent waits this long for its first tokens.
 */
export const CODE_SECONDS = 600

/** Dynamic registrations not yet used for a grant are dropped after a day. */
export const UNUSED_CLIENT_MS = 24 * 60 * 60 * 1000
/** At most this many such registrations wait at once, from everywhere... */
export const MAX_UNUSED_CLIENTS = 200
/** ...and this many from any one address, so one host cannot fill the rest. */
export const MAX_UNUSED_CLIENTS_PER_IP = 10

export const mcpResource = (baseUrl: string) =>
  `${baseUrl.replace(/\/+$/, "")}/mcp`

/**
 * The connection a consent being given begins. Better Auth asks for the
 * consent's reference (postLogin.consentReferenceId) with only the user and
 * session at hand, and writes it into the code and every token after it;
 * Dues's consent route sets it around its call, per request, so two
 * consents in two tabs never see each other's.
 */
const consentReference = new AsyncLocalStorage<string>()

export function withConsentReference<T>(grantId: string, run: () => T): T {
  return consentReference.run(grantId, run)
}

/** How tokens are stored: their SHA-256, so a copied database opens nothing. */
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("base64url")

/** What a role lets a grant do, whatever was granted. */
export function scopesForRole(role: WorkspaceRole): TokenScope[] {
  return role === "viewer" ? ["read"] : [...TOKEN_SCOPES]
}

export const parseTokenScopes = (
  text: string | string[] | null | undefined
) => {
  const list = Array.isArray(text)
    ? text
    : typeof text === "string"
      ? text.startsWith("[")
        ? (JSON.parse(text) as string[])
        : text.split(/[\s,]+/)
      : []
  return TOKEN_SCOPES.filter((s) => list.includes(s))
}

export function oauthPlugins(options: {
  baseUrl: string
  /** Tests stub the network; production fetches with SSRF guards. */
  fetchClientMetadata?: ClientMetadataResourceFetch
}) {
  const resource = mcpResource(options.baseUrl)
  return [
    // Not @better-auth/mcp: its token check reads JWTs only, and it refuses a
    // plain-HTTP base URL outside loopback (a LAN install). What it adds
    // besides, the resource metadata, is served by server/app.ts.
    oauthProvider({
      resources: [resource],
      clientRegistrationDefaultResources: [resource],
      // Signing in goes through the app's own page (and its guards); the
      // consent page sends a person there first when needed.
      loginPage: CONSENT_PATH,
      consentPage: CONSENT_PATH,
      scopes: [...OAUTH_SCOPES],
      clientRegistrationDefaultScopes: [...OAUTH_SCOPES],
      advertisedMetadata: { scopes_supported: [...OAUTH_SCOPES] },
      // Opaque access tokens, looked up on every request: revoking, a
      // password reset or a lost membership take effect at once.
      disableJwtPlugin: true,
      storeTokens: { hash: async (token) => hashToken(token) },
      prefix: {
        opaqueAccessToken: ACCESS_TOKEN_PREFIX,
        refreshToken: REFRESH_TOKEN_PREFIX,
      },
      accessTokenExpiresIn: ACCESS_TOKEN_SECONDS,
      refreshTokenExpiresIn: REFRESH_TOKEN_SECONDS,
      // A retried refresh (the answer lost on the way) gets the same answer
      // for 30 seconds; any later reuse of a rotated token ends the grant.
      refreshTokenReuseInterval: 30,
      codeExpiresIn: CODE_SECONDS,
      grantTypes: ["authorization_code", "refresh_token"],
      // Cursor and other clients still register themselves (RFC 7591).
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: "infer",
      postLogin: {
        page: CONSENT_PATH,
        shouldRedirect: () => false,
        consentReferenceId: () => consentReference.getStore(),
      },
      schema: Object.fromEntries(
        Object.entries(OAUTH_TABLES).map(([model, table]) => [
          model,
          { modelName: table },
        ])
      ),
      rateLimit: {
        // A flood guard only. Cloud clients (claude.ai, ChatGPT) refresh for
        // many people from a few addresses, so successes must not run out;
        // refused client secrets are counted per address by Dues on its own,
        // and registrations are counted there before anything is read
        // (server/oauth-routes.ts).
        token: { window: 60, max: 600 },
        authorize: { window: 60, max: 30 },
        revoke: { window: 60, max: 30 },
        register: { window: 60, max: 5 },
        introspect: false,
        userinfo: false,
        rotateClientKeys: false,
      },
    }),
    cimd({
      fetchClientMetadataResource:
        options.fetchClientMetadata ?? fetchClientMetadataResource,
      metadataProfile: "mcp-2026-07-28",
    }),
  ]
}

export type OAuthGrant = {
  id: string
  clientId: string
  userId: string
  workspaceId: string
  scopes: TokenScope[]
  redirectUri: string
  generation: string
  lastUsedAt: string | null
  createdAt: string
}

/** Why a presented access token does not work. */
export type OAuthCheck =
  | {
      ok: true
      grant: OAuthGrant
      role: WorkspaceRole
      scopes: TokenScope[]
    }
  /** Not a token this server issued: counts as a guess. */
  | { ok: false; known: false }
  /** Issued here, but expired, revoked or no longer allowed. */
  | { ok: false; known: true }

type AccessRow = {
  clientId: string
  userId: string | null
  referenceId: string | null
  resources: string | null
  scopes: string
  expiresAt: string | number
  revoked: string | number | null
}

const asTime = (value: string | number | null | undefined) =>
  value === null || value === undefined ? NaN : new Date(value).getTime()

const GRANT_COLUMNS = `id, client_id as clientId, user_id as userId,
  workspace_id as workspaceId, scopes, redirect_uri as redirectUri,
  generation, last_used_at as lastUsedAt, exchanged_at as exchangedAt,
  created_at as createdAt`

/**
 * Authorization codes among Better Auth's verification values: JSON that
 * starts with their type. The prefix keeps json_extract off values that
 * are not JSON at all, and CASE makes sure it never reaches them.
 */
const CODE_ROWS = `"value" like '{"type":"authorization_code",%'`
const CODE_REFERENCE = `(case when json_valid("value") then json_extract("value", '$.referenceId') end)`

/** Rows of Better Auth's that name a connection Dues no longer has. */
const ORPHANED = `("referenceId" is null or "referenceId" not in (select id from oauth_grants))`

/**
 * Connected apps: Dues's side of each OAuth connection, and the checks every
 * request with an OAuth token passes. Lives in the control database next
 * to Better Auth's tables, so one transaction covers both.
 */
export class OAuthGrants {
  private lastTouched = new Map<string, number>()

  constructor(
    private readonly sqlite: Database.Database,
    private readonly resource: string,
    private readonly access: {
      roleIn(workspaceId: string, userId: string): WorkspaceRole | null
      isActive(userId: string): boolean
      tokenGeneration(userId: string): string
    }
  ) {}

  /**
   * The connection an access token stands for, and what it may do right
   * now: the scopes granted, narrowed to what the person's role allows today.
   */
  check(token: string): OAuthCheck {
    if (!token.startsWith(ACCESS_TOKEN_PREFIX))
      return { ok: false, known: false }
    const row = this.sqlite
      .prepare(
        `select "clientId", "userId", "referenceId", resources, scopes,
                "expiresAt", revoked
           from ${OAUTH_TABLES.oauthAccessToken} where token = ?`
      )
      .get(hashToken(token.slice(ACCESS_TOKEN_PREFIX.length))) as
      AccessRow | undefined
    if (!row) return { ok: false, known: false }
    const refused = { ok: false, known: true } as const
    if (row.revoked !== null || !(asTime(row.expiresAt) > Date.now()))
      return refused
    // Bound to this server's MCP endpoint (RFC 8707), never another audience.
    const resources = parseList(row.resources)
    if (resources.length !== 1 || resources[0] !== this.resource) return refused
    const grant = row.referenceId ? this.get(row.referenceId) : null
    if (
      !grant ||
      grant.clientId !== row.clientId ||
      grant.userId !== row.userId
    )
      return refused
    const role = this.usable(grant)
    if (!role) return refused
    const allowed = scopesForRole(role)
    const tokenScopes = parseTokenScopes(row.scopes)
    const scopes = grant.scopes.filter(
      (s) => tokenScopes.includes(s) && allowed.includes(s)
    )
    if (scopes.length === 0) return refused
    return { ok: true, grant, role, scopes }
  }

  get(grantId: string): (OAuthGrant & { exchangedAt: string | null }) | null {
    const row = this.sqlite
      .prepare(`select ${GRANT_COLUMNS} from oauth_grants where id = ?`)
      .get(grantId) as
      | (Omit<OAuthGrant, "scopes"> & {
          scopes: string
          exchangedAt: string | null
        })
      | undefined
    return row ? { ...row, scopes: parseTokenScopes(row.scopes) } : null
  }

  /**
   * The person's role, when the connection may still act or receive
   * tokens: the account active, its password not reset since, still a
   * member, and the app not disabled.
   */
  private usable(grant: OAuthGrant): WorkspaceRole | null {
    if (!this.access.isActive(grant.userId)) return null
    if (grant.generation !== this.access.tokenGeneration(grant.userId))
      return null
    const role = this.access.roleIn(grant.workspaceId, grant.userId)
    if (!role) return null
    const client = this.sqlite
      .prepare(
        `select disabled from ${OAUTH_TABLES.oauthClient} where "clientId" = ?`
      )
      .get(grant.clientId) as { disabled: number | null } | undefined
    if (!client || client.disabled) return null
    return role
  }

  /**
   * Begins the connection a consent is about to give, before Better Auth
   * makes its code, so no code ever stands without its row. It has no
   * tokens until the code is exchanged: not listed, and dropped by
   * reconcile() once the code has expired. Every consent begins its own
   * connection; one that already works is never changed by another.
   */
  begin(input: {
    clientId: string
    userId: string
    workspaceId: string
    scopes: TokenScope[]
    redirectUri: string
  }) {
    const id = randomUUID()
    const now = new Date().toISOString()
    this.sqlite
      .prepare(
        `insert into oauth_grants (id, client_id, user_id, workspace_id,
           scopes, redirect_uri, generation, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.clientId,
        input.userId,
        input.workspaceId,
        input.scopes.join(","),
        input.redirectUri,
        this.access.tokenGeneration(input.userId),
        now,
        now
      )
    return id
  }

  /**
   * After Better Auth answered a consent. Its own consent record is not
   * needed again: every authorization comes back to Dues's consent page.
   * If no code was made, the connection never began.
   */
  settle(grantId: string, issued: boolean) {
    this.sqlite
      .prepare(
        `delete from ${OAUTH_TABLES.oauthConsent} where "referenceId" = ?`
      )
      .run(grantId)
    if (!issued)
      this.sqlite
        .prepare(
          `delete from oauth_grants where id = ? and exchanged_at is null`
        )
        .run(grantId)
  }

  /**
   * Whether an authorization code may be exchanged. Refused, and spent,
   * when the connection it began was revoked, its person lost access, or
   * it already has its tokens. A code Dues does not find goes on to
   * Better Auth, which answers it (and revokes what a replayed code issued).
   */
  admitCode(code: string) {
    const row = this.sqlite
      .prepare(
        `select id, "value" from auth_verifications where identifier = ?`
      )
      .get(hashToken(code)) as { id: string; value: string } | undefined
    if (!row) return true
    let reference: unknown
    try {
      reference = (JSON.parse(row.value) as { referenceId?: unknown })
        .referenceId
    } catch {
      return true
    }
    const grant = typeof reference === "string" ? this.get(reference) : null
    if (grant && grant.exchangedAt === null && this.usable(grant)) return true
    this.sqlite
      .prepare(`delete from auth_verifications where id = ?`)
      .run(row.id)
    return false
  }

  /**
   * Whether a refresh token may be used: refused, with every token of its
   * connection, when the connection is gone or its person lost access. A
   * token Dues does not find goes on to Better Auth, and so does an old,
   * rotated one: Better Auth then ends the family as a replay.
   */
  admitRefresh(token: string) {
    if (!token.startsWith(REFRESH_TOKEN_PREFIX)) return true
    const row = this.sqlite
      .prepare(
        `select "clientId", "userId", "referenceId"
           from ${OAUTH_TABLES.oauthRefreshToken} where token = ?`
      )
      .get(hashToken(token.slice(REFRESH_TOKEN_PREFIX.length))) as
      | { clientId: string; userId: string | null; referenceId: string | null }
      | undefined
    if (!row) return true
    const grant = row.referenceId ? this.get(row.referenceId) : null
    if (
      grant &&
      grant.clientId === row.clientId &&
      grant.userId === row.userId &&
      this.usable(grant)
    )
      return true
    this.sqlite
      .transaction(() => {
        if (grant) this.dropGrants([grant.id])
        this.sweep()
      })
      .immediate()
    return false
  }

  /**
   * Notes that Better Auth just issued this access token: the connection it
   * belongs to has its tokens, and its app's registration was used.
   */
  noteIssued(accessToken: string) {
    if (!accessToken.startsWith(ACCESS_TOKEN_PREFIX)) return
    const row = this.sqlite
      .prepare(
        `select "referenceId", "clientId"
           from ${OAUTH_TABLES.oauthAccessToken} where token = ?`
      )
      .get(hashToken(accessToken.slice(ACCESS_TOKEN_PREFIX.length))) as
      { referenceId: string | null; clientId: string } | undefined
    if (!row?.referenceId) return
    const now = new Date().toISOString()
    this.sqlite
      .prepare(
        `update oauth_grants set exchanged_at = ?, updated_at = ?
          where id = ? and exchanged_at is null`
      )
      .run(now, now, row.referenceId)
    this.sqlite
      .prepare(
        `update oauth_registrations set used_at = ?
          where client_id = ? and used_at is null`
      )
      .run(now, row.clientId)
  }

  /** Notes use at most once a minute per connection. */
  touch(grantId: string, now = Date.now()) {
    const last = this.lastTouched.get(grantId) ?? 0
    if (now - last < 60_000) return
    this.lastTouched.set(grantId, now)
    if (this.lastTouched.size > 10_000) this.lastTouched.clear()
    this.sqlite
      .prepare(`update oauth_grants set last_used_at = ? where id = ?`)
      .run(new Date(now).toISOString(), grantId)
  }

  /** The apps connected to a workspace, for its settings page. */
  list(workspaceId: string) {
    const rows = this.sqlite
      .prepare(
        `select g.id, g.client_id as clientId, g.user_id as userId,
                g.scopes, g.redirect_uri as redirectUri,
                g.last_used_at as lastUsedAt, g.created_at as createdAt,
                c.name as clientName, c."clientDiscoveryId" as discovery,
                u.name as userName
           from oauth_grants g
           left join ${OAUTH_TABLES.oauthClient} c on c."clientId" = g.client_id
           left join auth_users u on u.id = g.user_id
          where g.workspace_id = ? and g.exchanged_at is not null
            and ${LIVE}
          order by coalesce(g.last_used_at, g.created_at) desc`
      )
      .all(workspaceId, ...liveArgs()) as {
      id: string
      clientId: string
      userId: string
      scopes: string
      redirectUri: string
      lastUsedAt: string | null
      createdAt: string
      clientName: string | null
      discovery: string | null
      userName: string | null
    }[]
    return rows.map((r) => ({
      id: r.id,
      clientName: r.clientName,
      clientId: r.clientId,
      /** A Client ID Metadata Document client: its id is its own address. */
      clientHost: r.discovery ? hostOf(r.clientId) : null,
      redirectHost: hostOf(r.redirectUri),
      scopes: parseTokenScopes(r.scopes),
      connectedBy: { id: r.userId, name: r.userName },
      createdAt: r.createdAt,
      lastUsedAt: r.lastUsedAt,
    }))
  }

  /**
   * Drops the connections whose tokens are all gone: revoked at the RFC
   * 7009 endpoint, ended by refresh-token reuse or a replayed code,
   * expired, or never issued because the code was not exchanged; and
   * Better Auth's rows that name no connection any more. Better Auth
   * changes its tables without telling Dues, so this runs after each of
   * its token and revocation answers and with the hourly prune. A
   * connection still waiting for its first exchange is kept until its
   * code has expired.
   */
  reconcile(now = Date.now()) {
    // A minute's margin: the code is made just after its row.
    const settled = new Date(now - (CODE_SECONDS + 60) * 1000).toISOString()
    this.sqlite
      .transaction(() => {
        const dead = this.sqlite
          .prepare(
            `select id from oauth_grants g
              where (g.exchanged_at is not null or g.created_at < ?)
                and not ${LIVE}`
          )
          .all(settled, ...liveArgs(now)) as { id: string }[]
        this.dropGrants(dead.map((g) => g.id))
        this.sweep()
      })
      .immediate()
  }

  /** Revokes one connection: its row, its tokens and any code it waits on. */
  revoke(grantId: string) {
    if (!this.get(grantId)) return false
    this.sqlite
      .transaction(() => {
        this.dropGrants([grantId])
        this.sweep()
      })
      .immediate()
    return true
  }

  /**
   * Everything a person connected (a password reset, signing out
   * everywhere, a blocked or deleted account): in the caller's transaction.
   */
  forgetUser(userId: string) {
    this.forget(`user_id = ?`, [userId])
  }

  /** What a person connected to a workspace they left: in the caller's transaction. */
  forgetMember(workspaceId: string, userId: string) {
    this.forget(`user_id = ? and workspace_id = ?`, [userId, workspaceId])
  }

  /** A deleted workspace's apps: in the caller's transaction. */
  forgetWorkspace(workspaceId: string) {
    this.forget(`workspace_id = ?`, [workspaceId])
  }

  private forget(where: string, args: unknown[]) {
    const ids = this.sqlite
      .prepare(`select id from oauth_grants where ${where}`)
      .all(...args) as { id: string }[]
    this.dropGrants(ids.map((g) => g.id))
    // Rows a membership's cascade already took leave their tokens behind.
    this.sweep()
  }

  /** Connections and all they hold: tokens, consents, codes in flight. */
  private dropGrants(ids: string[]) {
    for (const id of ids) {
      // Access tokens point at refresh tokens.
      for (const table of [
        OAUTH_TABLES.oauthAccessToken,
        OAUTH_TABLES.oauthRefreshToken,
        OAUTH_TABLES.oauthConsent,
      ])
        this.sqlite
          .prepare(`delete from ${table} where "referenceId" = ?`)
          .run(id)
      this.sqlite
        .prepare(
          `delete from auth_verifications
            where ${CODE_ROWS} and ${CODE_REFERENCE} = ?`
        )
        .run(id)
      this.sqlite.prepare(`delete from oauth_grants where id = ?`).run(id)
    }
  }

  /**
   * Better Auth's tokens, consents and codes whose connection is gone (a
   * membership's cascade, a token minted while its connection was being
   * revoked): they could never be used, and are not left to be.
   */
  private sweep() {
    for (const table of [
      OAUTH_TABLES.oauthAccessToken,
      OAUTH_TABLES.oauthRefreshToken,
      OAUTH_TABLES.oauthConsent,
    ])
      this.sqlite.prepare(`delete from ${table} where ${ORPHANED}`).run()
    this.sqlite
      .prepare(
        `delete from auth_verifications
          where ${CODE_ROWS}
            and coalesce(${CODE_REFERENCE}, '') not in (select id from oauth_grants)`
      )
      .run()
  }

  /**
   * Whether one more client may register itself from this address:
   * registrations nobody has used are capped overall and per address. Only
   * reads; the hourly prune drops what is a day old.
   */
  registrationOpen(ip: string, now = Date.now()) {
    const day = new Date(now - UNUSED_CLIENT_MS).toISOString()
    const { total, mine } = this.sqlite
      .prepare(
        `select count(*) as total,
                coalesce(sum(ip = ?), 0) as mine
           from oauth_registrations
          where used_at is null and created_at >= ?`
      )
      .get(ip, day) as { total: number; mine: number }
    return total < MAX_UNUSED_CLIENTS && mine < MAX_UNUSED_CLIENTS_PER_IP
  }

  /** Notes a client that just registered itself, and from where. */
  noteRegistered(clientId: string, ip: string) {
    this.sqlite
      .prepare(
        `insert or ignore into oauth_registrations (client_id, ip, created_at)
         values (?, ?, ?)`
      )
      .run(clientId, ip, new Date().toISOString())
  }

  /**
   * Drops what nothing uses any more, on a timer (server/index.ts): dead
   * connections (reconcile), registrations a day old that never got tokens,
   * cached metadata documents nothing holds, tokens a week past their
   * expiry (until then an expired token is still recognised, so a client
   * sending it is told it expired rather than counted as guessing), and the
   * encrypted answers Better Auth keeps for a retried refresh once their
   * 30 s are over. A registration that was used once stays, however long
   * ago its connection ended: the app may come back with its client_id.
   */
  prune(now = Date.now()) {
    this.reconcile(now)
    const week = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString()
    const day = new Date(now - UNUSED_CLIENT_MS).toISOString()
    this.sqlite
      .transaction(() => {
        // The one place a usable token pair rests at rest (encrypted with
        // the auth secret): Better Auth leaves it after the retry window.
        this.sqlite
          .prepare(
            `update ${OAUTH_TABLES.oauthRefreshToken}
                set "rotationReplayResponse" = null
              where "rotationReplayResponse" is not null
                and "rotationReplayExpiresAt" < ?`
          )
          .run(new Date(now).toISOString())
        this.sqlite
          .prepare(
            `delete from ${OAUTH_TABLES.oauthAccessToken}
              where "expiresAt" < ?`
          )
          .run(week)
        this.sqlite
          .prepare(
            `delete from ${OAUTH_TABLES.oauthRefreshToken}
              where "expiresAt" < ?
                and not exists (select 1 from ${OAUTH_TABLES.oauthAccessToken} a
                                 where a."refreshId" = ${OAUTH_TABLES.oauthRefreshToken}.id)`
          )
          .run(week)
        const unused = this.sqlite
          .prepare(
            `select r.client_id as id from oauth_registrations r
              where r.used_at is null and r.created_at < ?
                and not exists (select 1 from oauth_grants g where g.client_id = r.client_id)
             union
             select c."clientId" as id from ${OAUTH_TABLES.oauthClient} c
              where c."clientDiscoveryId" is not null and c."createdAt" < ?
                and not exists (select 1 from oauth_grants g where g.client_id = c."clientId")
                and not exists (select 1 from ${OAUTH_TABLES.oauthRefreshToken} t where t."clientId" = c."clientId")
                and not exists (select 1 from ${OAUTH_TABLES.oauthAccessToken} t where t."clientId" = c."clientId")`
          )
          .all(day, day) as { id: string }[]
        for (const { id } of unused) {
          for (const table of [
            OAUTH_TABLES.oauthConsent,
            OAUTH_TABLES.oauthClientResource,
            OAUTH_TABLES.oauthClient,
          ])
            this.sqlite
              .prepare(`delete from ${table} where "clientId" = ?`)
              .run(id)
          this.sqlite
            .prepare(`delete from oauth_registrations where client_id = ?`)
            .run(id)
        }
        // Registrations whose client went some other way.
        this.sqlite
          .prepare(
            `delete from oauth_registrations
              where client_id not in (select "clientId" from ${OAUTH_TABLES.oauthClient})`
          )
          .run()
      })
      .immediate()
  }
}

/**
 * Whether a connection `g` still has a token that works: an unrevoked,
 * unexpired refresh token (rotation revokes the old one and adds the next)
 * or access token. Takes liveArgs().
 */
const LIVE = `(exists (select 1 from ${OAUTH_TABLES.oauthRefreshToken} r
                where r."referenceId" = g.id
                  and r.revoked is null and r."expiresAt" > ?)
        or exists (select 1 from ${OAUTH_TABLES.oauthAccessToken} a
                where a."referenceId" = g.id
                  and a.revoked is null and a."expiresAt" > ?))`
const liveArgs = (now = Date.now()) => {
  const at = new Date(now).toISOString()
  return [at, at]
}

function parseList(value: string | null): string[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed.map(String) : [String(parsed)]
  } catch {
    return value.split(",")
  }
}

/**
 * Where a URI leads, as a person should read it: the host for the web, the
 * scheme with it for anything else (`myapp://claude.ai` is not claude.ai).
 */
export function hostOf(uri: string) {
  try {
    const url = new URL(uri)
    if (url.protocol === "https:" || url.protocol === "http:") return url.host
    return url.host ? `${url.protocol}//${url.host}` : url.protocol
  } catch {
    return uri
  }
}
