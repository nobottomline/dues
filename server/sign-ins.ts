import { createHmac } from "node:crypto"
import type Database from "better-sqlite3"
import {
  formatClientHints,
  LEGACY_PASSKEY_NAMES,
  parseClientHints,
  parseDevice,
  passkeyProvider,
  type AccountPasskey,
  type AccountSessions,
  type Place,
  type ClientHints,
} from "../shared/devices"
import type { Auth } from "./auth"
import { env } from "./env"
import { Geo } from "./geo"
import { NotFoundError } from "./store"

/**
 * Sessions and passkeys as the person sees them on their account page:
 * which device, how they signed in, when it was last used. Better Auth
 * owns the auth_* tables; the extra facts live in session_details and
 * passkey_details (control database, same file).
 */

const now = () => new Date().toISOString()

function iso(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null
  const date = new Date(value as string | number)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/**
 * One user handle per account, so every passkey for it carries the same
 * one (password managers then replace rather than pile up), without
 * revealing the account id.
 */
export function passkeyUserHandle(secret: string, userId: string) {
  return createHmac("sha256", secret)
    .update(`passkey-user-handle:${userId}`)
    .digest("base64url")
}

type HookContext = {
  path?: string
  body?: unknown
  headers?: Headers
  request?: Request
} | null

/**
 * Called by Better Auth whenever a session starts: notes how (password or
 * passkey), and for a passkey, when and where it was used. `signedInWith`
 * is the passkey row the sign-in verified; rows may share a credential ID.
 */
export function recordSessionStart(
  sqlite: Database.Database,
  session: { id: string; userId: string; userAgent?: string | null },
  ctx: HookContext,
  signedInWith?: string | null
) {
  const headers = ctx?.headers ?? ctx?.request?.headers
  const client = parseClientHints(headers?.get("x-dues-client"))
  const clientText = formatClientHints(client)
  const path = ctx?.path ?? ""
  let method: "password" | "passkey" | null = null
  let passkeyId: string | null = null
  // Changing the password (and signing out elsewhere) starts a new session
  // on this device, confirmed with the password.
  if (path.startsWith("/sign-in/") || path === "/change-password")
    method = "password"
  if (path === "/passkey/verify-authentication") {
    method = "passkey"
    const response = (ctx?.body as { response?: Record<string, unknown> })
      ?.response
    const inner = response?.response as { userHandle?: unknown } | undefined
    const handle =
      typeof inner?.userHandle === "string" ? inner.userHandle : null
    // Only while the passkey exists, in one statement: a reset from the CLI
    // in another process may remove it at any moment.
    const row = signedInWith
      ? (sqlite
          .prepare(
            `insert into passkey_details (passkey_id, user_id, user_handle,
               last_used_at, last_used_user_agent, last_used_client)
             select id, "userId", ?, ?, ?, ? from auth_passkeys
             where id = ? and "userId" = ?
             on conflict (passkey_id) do update set
               user_handle = coalesce(passkey_details.user_handle, excluded.user_handle),
               last_used_at = excluded.last_used_at,
               last_used_user_agent = excluded.last_used_user_agent,
               last_used_client = excluded.last_used_client,
               updated_at = excluded.last_used_at
             returning passkey_id as id`
          )
          .get(
            handle,
            now(),
            session.userAgent ?? headers?.get("user-agent") ?? null,
            clientText || null,
            signedInWith,
            session.userId
          ) as { id: string } | undefined)
      : undefined
    passkeyId = row?.id ?? null
  }
  sqlite
    .prepare(
      `insert into session_details (session_id, user_id, method, passkey_id, client, last_seen_at)
       values (?, ?, ?, ?, ?, ?)
       on conflict (session_id) do nothing`
    )
    .run(
      session.id,
      session.userId,
      method,
      passkeyId,
      clientText || null,
      now()
    )
}

/**
 * Passkeys made before this was kept carry the device name the old client
 * gave them ("Mac" on a passkey that syncs to an iPhone too). Those names
 * are dropped once, so the provider's name shows instead; names people
 * chose later are never touched (their passkeys have details by then).
 */
export function adoptPasskeys(sqlite: Database.Database) {
  const legacy = sqlite.prepare(
    `select id, "userId" as userId, name from auth_passkeys
     where id not in (select passkey_id from passkey_details)`
  )
  const forget = sqlite.prepare(
    `update auth_passkeys set name = null where id = ?`
  )
  const adopt = sqlite.prepare(
    `insert into passkey_details (passkey_id, user_id) values (?, ?)
     on conflict (passkey_id) do nothing`
  )
  sqlite.transaction(() => {
    for (const row of legacy.all() as {
      id: string
      userId: string
      name: string | null
    }[]) {
      if (row.name && LEGACY_PASSKEY_NAMES.includes(row.name.trim()))
        forget.run(row.id)
      adopt.run(row.id, row.userId)
    }
  })()
}

export class SignIns {
  /** When each session was last written as seen (in memory, to save writes). */
  private seenAt = new Map<string, { at: number; client: string }>()

  constructor(
    private readonly sqlite: Database.Database,
    _auth: Auth,
    readonly geo: Geo = new Geo({
      database: env.geoipDb,
      cloudflareHeaders: env.geoHeaders,
    })
  ) {}

  seen(
    session: { id: string; userId: string },
    ip: string | null,
    hints: ClientHints,
    headers?: Headers
  ) {
    const client = formatClientHints(hints)
    const at = Date.now()
    const last = this.seenAt.get(session.id)
    if (last && at - last.at < 60_000 && last.client === client) return
    // Behind Cloudflare (when trusted), its location comes with the request.
    const place = this.geo.fromHeaders(headers)
    // Telemetry only: a control database another process is writing (a
    // reset, say) must not hold this request for the five-second default.
    const wait = this.sqlite.pragma("busy_timeout", { simple: true }) as number
    try {
      this.sqlite.pragma("busy_timeout = 25")
      if (place)
        this.sqlite
          .prepare(
            `insert into session_details (session_id, user_id, geo_ip, country, city)
             values (?, ?, ?, ?, ?)
             on conflict (session_id) do update set geo_ip = excluded.geo_ip,
               country = excluded.country, city = excluded.city`
          )
          .run(
            session.id,
            session.userId,
            ip,
            place.country,
            place.city ? JSON.stringify(place.city) : null
          )
      this.sqlite
        .prepare(
          `insert into session_details (session_id, user_id, client, last_seen_at, last_ip)
           values (?, ?, ?, ?, ?)
           on conflict (session_id) do update set
             client = excluded.client,
             last_seen_at = excluded.last_seen_at,
             last_ip = excluded.last_ip,
             updated_at = excluded.last_seen_at`
        )
        .run(
          session.id,
          session.userId,
          client || null,
          new Date(at).toISOString(),
          ip
        )
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code
      if (typeof code !== "string" || !/^SQLITE_(BUSY|LOCKED)/.test(code))
        throw error
      // Not remembered as seen, so a later request writes it.
      return
    } finally {
      this.sqlite.pragma(`busy_timeout = ${wait}`)
    }
    if (this.seenAt.size > 10_000) this.seenAt.clear()
    this.seenAt.set(session.id, { at, client })
  }

  /** The person's live sessions, the current one first, then most recent. */
  async sessions(
    userId: string,
    currentId: string | null
  ): Promise<AccountSessions> {
    const authRows = this.sqlite
      .prepare(
        `select id, "createdAt" as createdAt, "updatedAt" as updatedAt,
                "expiresAt" as expiresAt, "ipAddress" as ip,
                "userAgent" as userAgent
         from auth_sessions
         where "userId" = ?`
      )
      .all(userId) as {
      id: string
      createdAt: unknown
      updatedAt: unknown
      expiresAt: unknown
      ip: string | null
      userAgent: string | null
    }[]
    const detailRows = this.sqlite
      .prepare(
        `select session_id as sessionId, method, passkey_id as passkeyId,
                client, last_seen_at as lastSeenAt, last_ip as lastIp,
                geo_ip as geoIp, country, city
         from session_details
         where user_id = ?`
      )
      .all(userId) as {
      sessionId: string
      method: "password" | "passkey" | null
      passkeyId: string | null
      client: string | null
      lastSeenAt: string | null
      lastIp: string | null
      geoIp: string | null
      country: string | null
      city: string | null
    }[]
    const sessionIds = new Set(authRows.map((r) => r.id))
    if (detailRows.some((d) => !sessionIds.has(d.sessionId))) {
      this.sqlite
        .prepare(
          `delete from session_details where user_id = ?
             and session_id not in (select id from auth_sessions where "userId" = ?)`
        )
        .run(userId, userId)
    }
    const details = new Map(detailRows.map((d) => [d.sessionId, d]))
    const rows = authRows.map((s) => {
      const d = details.get(s.id)
      return {
        ...s,
        method: d?.method ?? null,
        passkeyId: d?.passkeyId ?? null,
        client: d?.client ?? null,
        lastSeenAt: d?.lastSeenAt ?? null,
        lastIp: d?.lastIp ?? null,
        geoIp: d?.geoIp ?? null,
        country: d?.country ?? null,
        city: d?.city ?? null,
      }
    })
    const time = now()
    const live = rows.filter((r) => (iso(r.expiresAt) ?? time) > time)
    const known = (ip: string | null) => (ip && ip !== "unknown" ? ip : null)
    const ipOf = (r: (typeof rows)[number]) => known(r.lastIp) ?? known(r.ip)
    const places = await this.places(
      live.map((r) => ({ ...r, ip: ipOf(r) })),
      userId
    )
    const sessions = live
      .map((r) => {
        const createdAt = iso(r.createdAt) ?? time
        const lastSeenAt = [r.lastSeenAt, iso(r.updatedAt), createdAt]
          .filter((v): v is string => !!v)
          .sort()
          .at(-1)!
        return {
          id: r.id,
          current: r.id === currentId,
          device: parseDevice(r.userAgent, parseClientHints(r.client)),
          method: r.method,
          passkeyId: r.passkeyId,
          ip: ipOf(r),
          place: places.get(r.id) ?? null,
          createdAt,
          lastSeenAt,
        }
      })
      .sort((a, b) =>
        a.current !== b.current
          ? a.current
            ? -1
            : 1
          : b.lastSeenAt.localeCompare(a.lastSeenAt)
      )
    const geo = sessions.some((x) => x.place) ? await this.geo.source() : null
    return { sessions, geo }
  }

  /**
   * Where each session's address is. An address is looked up once and the
   * answer kept with the session; a new address is looked up again.
   */
  private async places(
    rows: {
      id: string
      ip: string | null
      geoIp: string | null
      country: string | null
      city: string | null
    }[],
    userId: string
  ) {
    const fresh = rows.filter((r) => r.ip && r.ip !== r.geoIp)
    const found =
      fresh.length && this.geo.enabled
        ? await this.geo.lookup([...new Set(fresh.map((r) => r.ip!))])
        : new Map<string, Place | null>()
    const toSave: [string, string, string, string | null, string | null][] = []
    const places = new Map<string, Place | null>()
    for (const r of rows) {
      if (r.ip && found.has(r.ip)) {
        const place = found.get(r.ip) ?? null
        toSave.push([
          r.id,
          userId,
          r.ip,
          place?.country ?? null,
          place?.city ? JSON.stringify(place.city) : null,
        ])
        places.set(r.id, place)
      } else if (r.country && r.ip === r.geoIp) {
        places.set(r.id, {
          country: r.country,
          city: r.city ? (JSON.parse(r.city) as Record<string, string>) : null,
        })
      }
    }
    if (toSave.length > 0) {
      const save = this.sqlite.prepare(
        `insert into session_details (session_id, user_id, geo_ip, country, city)
         values (?, ?, ?, ?, ?)
         on conflict (session_id) do update set geo_ip = excluded.geo_ip,
           country = excluded.country, city = excluded.city`
      )
      this.sqlite.transaction(() => {
        for (const args of toSave) save.run(...args)
      })()
    }
    return places
  }

  /** Signs one of the person's sessions out atomically inside the caller's transaction. */
  revoke(userId: string, sessionId: string) {
    this.sqlite
      .transaction(() => {
        const row = this.sqlite
          .prepare(
            `select id, "expiresAt" as expires from auth_sessions where id = ? and "userId" = ?`
          )
          .get(sessionId, userId) as
          { id: string; expires: string | number } | undefined
        if (!row) throw new NotFoundError("This session has already ended")
        this.sqlite
          .prepare(`delete from auth_sessions where id = ? and "userId" = ?`)
          .run(sessionId, userId)
        this.sqlite
          .prepare(`delete from session_details where session_id = ?`)
          .run(sessionId)
        // Match Better Auth's session.delete.after hook: signing an active
        // device out stops its push reminders; an already-expired row does not.
        if (new Date(row.expires).getTime() > Date.now()) {
          this.sqlite
            .prepare(`delete from push_devices where session_id = ?`)
            .run(sessionId)
        }
      })
      .immediate()
    this.seenAt.delete(sessionId)
  }

  /** A passkey was just registered on this device. */
  registered(
    passkeyId: string,
    userAgent: string | null,
    hints: ClientHints,
    userHandle: string
  ) {
    const client = formatClientHints(hints)
    // Only while the passkey exists, in one statement (see recordSessionStart).
    this.sqlite
      .prepare(
        `insert into passkey_details (passkey_id, user_id, created_user_agent,
           created_client, user_handle)
         select id, "userId", ?, ?, ? from auth_passkeys where id = ?
         on conflict (passkey_id) do update set
           created_user_agent = excluded.created_user_agent,
           created_client = excluded.created_client,
           user_handle = excluded.user_handle`
      )
      .run(userAgent, client || null, userHandle, passkeyId)
  }

  passkeys(userId: string): AccountPasskey[] {
    const rows = this.sqlite
      .prepare(
        `select p.id, p.name, p."credentialID" as credentialId, p.aaguid,
                p."backedUp" as backedUp, p.transports, p."createdAt" as createdAt,
                d.created_user_agent as createdUserAgent,
                d.created_client as createdClient, d.user_handle as userHandle,
                d.last_used_at as lastUsedAt,
                d.last_used_user_agent as lastUsedUserAgent,
                d.last_used_client as lastUsedClient
         from auth_passkeys p
         left join passkey_details d on d.passkey_id = p.id
         where p."userId" = ?
         order by p."createdAt"`
      )
      .all(userId) as {
      id: string
      name: string | null
      credentialId: string
      aaguid: string | null
      backedUp: number | boolean
      transports: string | null
      createdAt: unknown
      createdUserAgent: string | null
      createdClient: string | null
      userHandle: string | null
      lastUsedAt: string | null
      lastUsedUserAgent: string | null
      lastUsedClient: string | null
    }[]
    return rows.map((r) => {
      const createdOn = r.createdUserAgent
        ? parseDevice(r.createdUserAgent, parseClientHints(r.createdClient))
        : null
      return {
        id: r.id,
        credentialId: r.credentialId,
        name: r.name?.trim() || null,
        provider: passkeyProvider({
          aaguid: r.aaguid,
          backedUp: !!r.backedUp,
          transports: r.transports,
          createdOn: createdOn?.platform ?? null,
        }),
        createdAt: iso(r.createdAt),
        createdOn,
        lastUsedAt: r.lastUsedAt,
        lastUsedOn: r.lastUsedUserAgent
          ? parseDevice(r.lastUsedUserAgent, parseClientHints(r.lastUsedClient))
          : null,
        userHandle: r.userHandle,
      }
    })
  }

  /** Names a passkey; null goes back to the provider's name. */
  rename(userId: string, passkeyId: string, name: string | null) {
    const result = this.sqlite
      .prepare(
        `update auth_passkeys set name = ? where id = ? and "userId" = ?`
      )
      .run(name, passkeyId, userId)
    if (result.changes === 0) throw new NotFoundError("Passkey not found")
  }

  /** When the password was last set, or null without one. */
  passwordChangedAt(userId: string): string | null {
    const row = this.sqlite
      .prepare(
        `select "updatedAt" as updatedAt, "createdAt" as createdAt
         from auth_accounts where "userId" = ? and "providerId" = 'credential'`
      )
      .get(userId) as { updatedAt: unknown; createdAt: unknown } | undefined
    return row ? (iso(row.updatedAt) ?? iso(row.createdAt)) : null
  }
}
