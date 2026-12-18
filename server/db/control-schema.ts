import { sql } from "drizzle-orm"
import {
  blob,
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core"
import { FIRST_TOKEN_GENERATION, fxRates } from "./schema"

/**
 * The control database: who can sign in and which ledgers they reach. Each
 * workspace's ledger lives in its own SQLite file (server/workspaces.ts), so
 * one person's money can never show up in another's query by mistake.
 * Better Auth keeps its own tables (auth_*) in this file too.
 */

export { FIRST_TOKEN_GENERATION, fxRates }

export const WORKSPACE_ROLES = ["owner", "editor", "viewer"] as const
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number]

const timestamps = {
  createdAt: text("created_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
}

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  ...timestamps,
})

export const memberships = sqliteTable(
  "memberships",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** auth_users.id (Better Auth owns that table, so no foreign key). */
    userId: text("user_id").notNull(),
    role: text("role", { enum: WORKSPACE_ROLES }).notNull(),
    lastOpenedAt: text("last_opened_at"),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index("memberships_user_idx").on(t.userId),
    index("memberships_user_open_idx").on(
      t.userId,
      t.lastOpenedAt,
      t.createdAt,
      t.workspaceId,
      t.role
    ),
    check(
      "memberships_role_check",
      sql`${t.role} in ('owner', 'editor', 'viewer')`
    ),
  ]
)

export const INVITE_KINDS = ["join", "account", "reset"] as const
export type InviteKind = (typeof INVITE_KINDS)[number]

/**
 * One-time links, shown once and stored as a hash:
 * - join: an existing user joins a workspace;
 * - account: someone new creates an account (made by a server admin), and
 *   optionally joins a workspace;
 * - reset: a user sets a new password (made by a server admin; there is no
 *   mail server to send a reset email from).
 */
export const invites = sqliteTable(
  "invites",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: INVITE_KINDS }).notNull(),
    hash: text("hash").notNull(),
    workspaceId: text("workspace_id").references(() => workspaces.id, {
      onDelete: "cascade",
    }),
    role: text("role", { enum: WORKSPACE_ROLES }),
    /** For reset links: whose password. */
    userId: text("user_id"),
    note: text("note"),
    createdBy: text("created_by").notNull(),
    expiresAt: text("expires_at").notNull(),
    usedAt: text("used_at"),
    usedBy: text("used_by"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("invites_hash_unique").on(t.hash),
    index("invites_workspace_idx").on(t.workspaceId),
    index("invites_pending_idx")
      .on(t.expiresAt, t.createdAt)
      .where(sql`${t.usedAt} is null`),
    index("invites_workspace_pending_idx")
      .on(t.workspaceId, t.expiresAt, t.createdAt)
      .where(sql`${t.usedAt} is null`),
    check("invites_kind_check", sql`${t.kind} in ('join', 'account', 'reset')`),
  ]
)

/**
 * Pictures for people and workspaces: small square images (the client
 * resizes to 256 px), validated by their bytes. Optional: without one, the
 * UI shows initials.
 */
export const avatars = sqliteTable(
  "avatars",
  {
    kind: text("kind", { enum: ["user", "workspace"] }).notNull(),
    ownerId: text("owner_id").notNull(),
    mime: text("mime").notNull(),
    data: blob("data", { mode: "buffer" }).notNull(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.ownerId] }),
    index("avatars_version_idx").on(t.kind, t.ownerId, t.updatedAt),
    check("avatars_kind_check", sql`${t.kind} in ('user', 'workspace')`),
  ]
)

/**
 * A person's own preferences, kept apart from Better Auth's user table.
 * `tourDoneAt`: when they finished or skipped the product tour (people who
 * existed before the tour count as done).
 */
export const userPrefs = sqliteTable("user_prefs", {
  /** auth_users.id (Better Auth owns that table, so no foreign key). */
  userId: text("user_id").primaryKey(),
  tourDoneAt: text("tour_done_at"),
  ...timestamps,
})

/**
 * A person's automation-token generation; no row means
 * FIRST_TOKEN_GENERATION. A password reset sets a new random one, and a
 * token works only while it carries its maker's current generation.
 */
export const tokenGenerations = sqliteTable("token_generations", {
  /** auth_users.id (Better Auth owns that table, so no foreign key). */
  userId: text("user_id").primaryKey(),
  generation: text("generation").notNull(),
  ...timestamps,
})

/**
 * What Better Auth does not keep about a session: how it was signed in,
 * which passkey was used, and when and where it was last seen (Better Auth
 * refreshes its own row once a day). Rows whose session is gone are
 * dropped when the person's sessions are listed.
 */
export const sessionDetails = sqliteTable(
  "session_details",
  {
    /** auth_sessions.id (Better Auth owns that table, so no foreign key). */
    sessionId: text("session_id").primaryKey(),
    userId: text("user_id").notNull(),
    method: text("method", { enum: ["password", "passkey"] }),
    /** auth_passkeys.id, for passkey sign-ins. */
    passkeyId: text("passkey_id"),
    /** Client hints (installed app, touch screen); see shared/devices.ts. */
    client: text("client"),
    lastSeenAt: text("last_seen_at"),
    lastIp: text("last_ip"),
    /** The address the place below belongs to (looked up once per address). */
    geoIp: text("geo_ip"),
    /** ISO country code; see server/geo.ts. */
    country: text("country"),
    /** City names by language, JSON. */
    city: text("city"),
    ...timestamps,
  },
  (t) => [index("session_details_user_idx").on(t.userId)]
)

/**
 * What Better Auth does not keep about a passkey: the device it was made
 * on, when and where it was last used, and its WebAuthn user handle (for
 * keeping the password manager's account name current).
 */
export const passkeyDetails = sqliteTable(
  "passkey_details",
  {
    /** auth_passkeys.id. */
    passkeyId: text("passkey_id").primaryKey(),
    userId: text("user_id").notNull(),
    createdUserAgent: text("created_user_agent"),
    createdClient: text("created_client"),
    /** WebAuthn user handle (base64url), learned at registration or sign-in. */
    userHandle: text("user_handle"),
    lastUsedAt: text("last_used_at"),
    lastUsedUserAgent: text("last_used_user_agent"),
    lastUsedClient: text("last_used_client"),
    ...timestamps,
  },
  (t) => [index("passkey_details_user_idx").on(t.userId)]
)

/* ---------------------------- Notifications ---------------------------- */

/**
 * Browsers that get this person's reminders by Web Push: the push service
 * address and keys the browser handed out. Turning a device on records the
 * session it was signed in with; ending that session (signing out, or
 * signing it out from another device) removes the device, its expiry does
 * not (reminders matter most to someone who has not opened Dues lately).
 */
export const pushDevices = sqliteTable(
  "push_devices",
  {
    id: text("id").primaryKey(),
    /** auth_users.id (Better Auth owns that table, so no foreign key). */
    userId: text("user_id").notNull(),
    /** auth_sessions.id it was turned on with. */
    sessionId: text("session_id"),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    /** Client hints (installed app, touch screen); see shared/devices.ts. */
    client: text("client"),
    lastSuccessAt: text("last_success_at"),
    lastFailureAt: text("last_failure_at"),
    lastError: text("last_error"),
    /** Failed deliveries since the last one that went through. */
    failures: integer("failures").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("push_devices_endpoint_unique").on(t.endpoint),
    index("push_devices_user_idx").on(t.userId),
    index("push_devices_user_created_idx").on(t.userId, t.createdAt),
    index("push_devices_session_idx").on(t.sessionId),
  ]
)

/**
 * How a person wants to be reminded. One digest a day at `hour` in their
 * own time zone; renewal dates themselves follow each workspace's zone.
 */
export const notificationPrefs = sqliteTable(
  "notification_prefs",
  {
    userId: text("user_id").primaryKey(),
    leadDays: integer("lead_days").notNull().default(3),
    onTheDay: integer("on_the_day", { mode: "boolean" })
      .notNull()
      .default(true),
    overdue: integer("overdue", { mode: "boolean" }).notNull().default(true),
    hour: integer("hour").notNull().default(9),
    timeZone: text("time_zone").notNull().default("UTC"),
    /**
     * `timeZone` follows the browser the person last opened the app in,
     * until they pick a zone themselves.
     */
    timeZoneAuto: integer("time_zone_auto", { mode: "boolean" })
      .notNull()
      .default(true),
    locale: text("locale").notNull().default("en"),
    /** Names and amounts in the text (it shows on a lock screen). */
    details: integer("details", { mode: "boolean" }).notNull().default(true),
    /** The person's local day of the last digest (one a day at most). */
    lastDigestOn: text("last_digest_on"),
    ...timestamps,
  },
  (t) => [
    check("notification_prefs_hour_check", sql`${t.hour} between 0 and 23`),
    check(
      "notification_prefs_lead_check",
      sql`${t.leadDays} in (0, 1, 3, 7, 14)`
    ),
  ]
)

/**
 * A person's own choice per workspace. Without a row, owners and editors
 * get its reminders and viewers do not.
 */
export const notificationWorkspaces = sqliteTable(
  "notification_workspaces",
  {
    userId: text("user_id").notNull(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    enabled: integer("enabled", { mode: "boolean" }).notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.userId, t.workspaceId] })]
)

/** Reminders already delivered, so none is sent twice. Pruned after 120 days. */
export const notificationLog = sqliteTable(
  "notification_log",
  {
    userId: text("user_id").notNull(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    sentAt: text("sent_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.workspaceId, t.key] }),
    index("notification_log_sent_idx").on(t.sentAt),
  ]
)

/**
 * Where else a person's digest goes: ntfy, Telegram, Home Assistant, a
 * webhook. `config` is what the settings page may show; `secrets` is sealed
 * JSON (server/sealed.ts) with every credential, including URLs that carry
 * one (webhooks), and never leaves the server. `revision` changes with the
 * destination, so a slow delivery never records its outcome on a channel
 * that was pointed elsewhere meanwhile.
 */
export const notificationChannels = sqliteTable(
  "notification_channels",
  {
    id: text("id").primaryKey(),
    /** auth_users.id (Better Auth owns that table, so no foreign key). */
    userId: text("user_id").notNull(),
    /** shared/channels.ts CHANNEL_KINDS; checked by the API, not here. */
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    config: text("config").notNull().default("{}"),
    secrets: text("secrets").notNull(),
    revision: integer("revision").notNull().default(1),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    /** Stopped by itself until the person looks at it, and why. */
    pausedAt: text("paused_at"),
    pauseReason: text("pause_reason"),
    lastSuccessAt: text("last_success_at"),
    lastFailureAt: text("last_failure_at"),
    /** JSON {code, status?, detail?}; never a response body. */
    lastError: text("last_error"),
    /** Failed digests since the last one that went through. */
    failures: integer("failures").notNull().default(0),
    /** Of those, refused for good (a wrong token, a missing chat). */
    permanentFailures: integer("permanent_failures").notNull().default(0),
    firstFailureAt: text("first_failure_at"),
    ...timestamps,
  },
  (t) => [
    index("notification_channels_user_idx").on(t.userId),
    index("notification_channels_user_created_idx").on(t.userId, t.createdAt),
  ]
)

/**
 * A person's subscribable renewals calendar of one workspace: a secret
 * address, of which only the hash is kept. It belongs to the membership,
 * so leaving the workspace (or its deletion) removes it, and a later
 * invitation never brings an old address back.
 */
export const calendarFeeds = sqliteTable(
  "calendar_feeds",
  {
    userId: text("user_id").notNull(),
    workspaceId: text("workspace_id").notNull(),
    /** SHA-256 of the token in the address. */
    hash: text("hash").notNull(),
    /** Amounts in the event text. */
    amounts: integer("amounts", { mode: "boolean" }).notNull().default(false),
    locale: text("locale").notNull().default("en"),
    /** What the calendar said last time (a hash), and since when. */
    fingerprint: text("fingerprint"),
    changedAt: text("changed_at"),
    lastFetchedAt: text("last_fetched_at"),
    /** Which kind of app asked last (apple, google, …), never the raw agent. */
    lastClient: text("last_client"),
    /** When the current address was made (a reissue replaces it). */
    issuedAt: text("issued_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.workspaceId] }),
    uniqueIndex("calendar_feeds_hash_unique").on(t.hash),
    foreignKey({
      columns: [t.workspaceId, t.userId],
      foreignColumns: [memberships.workspaceId, memberships.userId],
    }).onDelete("cascade"),
  ]
)

/**
 * An app connected over OAuth (server/oauth.ts): one sign-in through one
 * client gave it one workspace with these scopes. Each consent is its own
 * row, named in Better Auth's tokens as their reference id, so two machines
 * running the same app are two connections, revoked one by one, and a new
 * consent never changes a connection that already works. Better Auth keeps
 * the client and the tokens (auth_oauth_*); this row is what Dues adds: the
 * workspace, the password generation it was made under, and when it was
 * last used. Deleting it (with the tokens) revokes the app.
 */
export const oauthGrants = sqliteTable(
  "oauth_grants",
  {
    id: text("id").primaryKey(),
    /** auth_oauth_clients.client_id (Better Auth's table, so no foreign key). */
    clientId: text("client_id").notNull(),
    /** auth_users.id; the membership below ties it to the workspace. */
    userId: text("user_id").notNull(),
    workspaceId: text("workspace_id").notNull(),
    /** Comma-separated TOKEN_SCOPES the person granted. */
    scopes: text("scopes").notNull(),
    /** The redirect URI the grant was made for, shown as its host. */
    redirectUri: text("redirect_uri").notNull(),
    /** token_generations.generation when granted; a reset moves it on. */
    generation: text("generation").notNull(),
    lastUsedAt: text("last_used_at"),
    /**
     * When its code was exchanged for the first tokens; null while the code
     * waits. Tells a consent in progress (dropped once its code expires)
     * from a connection whose tokens are gone (dropped at once).
     */
    exchangedAt: text("exchanged_at"),
    ...timestamps,
  },
  (t) => [
    index("oauth_grants_client_idx").on(t.clientId),
    index("oauth_grants_workspace_idx").on(t.workspaceId),
    index("oauth_grants_user_idx").on(t.userId),
    // A grant lives only as long as the person's membership: leaving,
    // removal, a deleted workspace or account take it along, even on a
    // path that forgets to call OAuthGrants.
    foreignKey({
      columns: [t.workspaceId, t.userId],
      foreignColumns: [memberships.workspaceId, memberships.userId],
    }).onDelete("cascade"),
  ]
)

/**
 * Clients that registered themselves (RFC 7591), with the address they
 * registered from and whether they ever got tokens. A registration never
 * used is dropped after a day and counts against a cap, overall and per
 * address; one that was used stays, so an app that cached its client_id
 * can connect again after its grant ended. Better Auth's client row has
 * no room for either, so Dues keeps them here.
 */
export const oauthRegistrations = sqliteTable(
  "oauth_registrations",
  {
    /** auth_oauth_clients.client_id (Better Auth's table, so no foreign key). */
    clientId: text("client_id").primaryKey(),
    ip: text("ip"),
    /** When its first code was exchanged; null while never used. */
    usedAt: text("used_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  },
  (t) => [
    index("oauth_registrations_unused_idx").on(t.usedAt, t.createdAt),
    index("oauth_registrations_ip_idx").on(t.ip, t.createdAt),
  ]
)
