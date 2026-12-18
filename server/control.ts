import { createHash, randomBytes, randomUUID } from "node:crypto"
import type Database from "better-sqlite3"
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm"
import {
  INTERNAL_EMAIL_DOMAIN,
  insertUser,
  internalEmail,
  liveSession,
  prepareUser,
  securingTransaction,
  UserInputError,
  type Auth,
} from "./auth"
import type { ControlDb } from "./db/client"
import {
  avatars,
  FIRST_TOKEN_GENERATION,
  invites,
  memberships,
  tokenGenerations,
  workspaces,
  type InviteKind,
  type WorkspaceRole,
} from "./db/control-schema"
import { CalendarFeeds } from "./calendar"
import { pauseEvery } from "./channels/store"
import { env } from "./env"
import { logger } from "./logger"
import { mcpResource, OAuthGrants } from "./oauth"
import { SignIns } from "./sign-ins"
import { ConflictError, NotFoundError } from "./store"
import type { Ledger, Workspaces } from "./workspaces"

/** Thrown when the caller may not do this; maps to 403. */
export class ForbiddenError extends Error {}

const RANK: Record<WorkspaceRole, number> = { viewer: 0, editor: 1, owner: 2 }
export const atLeast = (role: WorkspaceRole, needed: WorkspaceRole) =>
  RANK[role] >= RANK[needed]

const hashOf = (token: string) =>
  createHash("sha256").update(token).digest("hex")
const INVITE_TOKEN = /^[A-Za-z0-9_-]{32}$/

export type ServerUser = {
  id: string
  name: string
  username: string | null
  role: "admin" | "member"
  disabled: boolean
  createdAt: string
  lastActiveAt: string | null
  workspaces: number
  /** Version of their picture (changes when it does), or null. */
  avatar: string | null
}

export type WorkspaceBrief = {
  id: string
  name: string
  role: WorkspaceRole
}

export type WorkspaceSummary = WorkspaceBrief & {
  members: number
  avatar: string | null
}

export type Member = {
  userId: string
  name: string
  username: string | null
  role: WorkspaceRole
  joinedAt: string
  avatar: string | null
}

export type PendingInvite = {
  id: string
  kind: InviteKind
  role: WorkspaceRole | null
  workspaceId: string | null
  note: string | null
  /** For reset links: whose password. */
  userId: string | null
  expiresAt: string
  createdAt: string
}

export type InviteView = {
  kind: InviteKind
  workspace: string | null
  role: WorkspaceRole | null
  /** For reset links: whose password is being set. */
  username: string | null
  invitedBy: string
}

/**
 * Who reaches which workspace, and the rules around it. Server admins
 * manage people; workspace owners manage their workspace. Every workspace
 * keeps at least one owner, and every server keeps at least one admin.
 */
/**
 * The product tour is offered to people who joined after it shipped; those
 * who were here before already know their way around.
 */
const TOUR_SINCE = "2026-11-23T19:00:00.000Z"

export class Control {
  /** Apps connected over OAuth (server/oauth.ts). */
  readonly oauth: OAuthGrants

  constructor(
    readonly db: ControlDb,
    readonly sqlite: Database.Database,
    readonly auth: Auth,
    readonly workspaces: Workspaces
  ) {
    this.signIns = new SignIns(sqlite, auth)
    this.calendars = new CalendarFeeds(db, sqlite)
    this.oauth = new OAuthGrants(sqlite, mcpResource(env.baseUrl), this)
  }

  /** Depth of synchronous `ownTransaction()` calls currently active. */
  private ownTxDepth = 0

  /** Sessions and passkeys as the account page shows them. */
  readonly signIns: SignIns
  /** Subscribable renewal calendars (one per membership). */
  readonly calendars: CalendarFeeds

  /* ------------------------------- Users -------------------------------- */

  /** When the person finished or skipped the tour; null: offer it. */
  tourDoneAt(userId: string, createdAt?: unknown): string | null {
    const row = this.sqlite
      .prepare("select tour_done_at as at from user_prefs where user_id = ?")
      .get(userId) as { at: string | null } | undefined
    if (row) return row.at
    const raw =
      createdAt !== undefined
        ? createdAt
        : (
            this.sqlite
              .prepare(
                'select "createdAt" as createdAt from auth_users where id = ?'
              )
              .get(userId) as { createdAt: unknown } | undefined
          )?.createdAt
    const joined = isoOf(raw)
    return joined && joined < TOUR_SINCE ? joined : null
  }

  /**
   * Changes a person's own name or username. A username's internal address
   * follows it, so the old name is free for someone else (sign-up checks
   * names and addresses alike). The check and the write are one statement
   * apart under the write lock; a race lost anyway is still a 400.
   */
  updateProfile(userId: string, patch: { name?: string; username?: string }) {
    this.ownTransaction(() => {
      const user = this.sqlite
        .prepare("select email from auth_users where id = ?")
        .get(userId) as { email: string | null } | undefined
      if (!user) throw new NotFoundError("User not found")
      const sets: string[] = []
      const values: unknown[] = []
      if (patch.name) {
        sets.push("name = ?")
        values.push(patch.name)
      }
      if (patch.username) {
        const email = internalEmail(patch.username)
        const synthetic =
          !user.email || user.email.endsWith(INTERNAL_EMAIL_DOMAIN)
        const taken = this.sqlite
          .prepare(
            "select 1 from auth_users where id != ? and (username = ? or email = ?)"
          )
          .get(userId, patch.username, email)
        if (taken) throw new UserInputError("This username is taken")
        sets.push("username = ?", '"displayUsername" = ?')
        values.push(patch.username, patch.username)
        if (synthetic) {
          sets.push("email = ?")
          values.push(email)
        }
      }
      if (sets.length === 0) return
      sets.push('"updatedAt" = ?')
      values.push(new Date().toISOString())
      try {
        this.sqlite
          .prepare(`update auth_users set ${sets.join(", ")} where id = ?`)
          .run(...values, userId)
      } catch (error) {
        if (
          error instanceof Error &&
          /UNIQUE constraint failed/.test(error.message)
        )
          throw new UserInputError("This username is taken")
        throw error
      }
    })
  }

  /** Marks the tour finished (or offers it again). */
  setTourDone(userId: string, done: boolean) {
    this.sqlite
      .prepare(
        `insert into user_prefs (user_id, tour_done_at) values (?, ?)
         on conflict (user_id) do update set tour_done_at = excluded.tour_done_at,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
      )
      .run(userId, done ? new Date().toISOString() : null)
  }

  user(id: string) {
    return this.sqlite
      .prepare(
        `select id, name, username, coalesce(role, 'member') as role,
                "disabledAt" as disabledAt, "createdAt" as createdAt
         from auth_users where id = ?`
      )
      .get(id) as
      | {
          id: string
          name: string
          username: string | null
          role: "admin" | "member"
          disabledAt: unknown
          createdAt: unknown
        }
      | undefined
  }

  /** An account that exists and is not blocked. */
  isActive(userId: string) {
    const user = this.user(userId)
    return !!user && !user.disabledAt
  }

  /**
   * The session is still this person's and has not expired (a reset or
   * sign-out deletes it; an expired row stays until Better Auth sweeps it).
   */
  sessionLive(sessionId: string, userId: string) {
    return !!liveSession(this.sqlite, userId, { session: sessionId })
  }

  /**
   * The generation a person's automation tokens must carry to work; a
   * password reset replaces it (server/tokens.ts).
   */
  tokenGeneration(userId: string): string {
    const row = this.db
      .select({ generation: tokenGenerations.generation })
      .from(tokenGenerations)
      .where(eq(tokenGenerations.userId, userId))
      .get()
    return row?.generation ?? FIRST_TOKEN_GENERATION
  }

  isAdmin(userId: string) {
    const user = this.user(userId)
    return !!user && user.role === "admin" && !user.disabledAt
  }

  private requireAdmin(userId: string) {
    if (!this.isAdmin(userId))
      throw new ForbiddenError("Only a server admin can do this")
  }

  users(actorId: string): ServerUser[] {
    this.requireAdmin(actorId)
    const rows = this.sqlite
      .prepare(
        `select u.id, u.name, u.username, coalesce(u.role, 'member') as role,
                u."disabledAt" as disabledAt, u."createdAt" as createdAt
         from auth_users u order by u."createdAt"`
      )
      .all() as {
      id: string
      name: string
      username: string | null
      role: "admin" | "member"
      disabledAt: unknown
      createdAt: unknown
    }[]
    const lastActive = new Map(
      (
        this.sqlite
          .prepare(
            `select "userId" as id, max("updatedAt") as last
             from auth_sessions group by "userId"`
          )
          .all() as { id: string; last: unknown }[]
      ).map((r) => [r.id, r.last])
    )
    const counts = new Map(
      (
        this.sqlite
          .prepare(
            `select user_id as id, count(*) as n from memberships group by user_id`
          )
          .all() as { id: string; n: number }[]
      ).map((r) => [r.id, r.n])
    )
    const pictures = this.avatarVersions("user")
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      username: r.username,
      role: r.role,
      disabled: !!r.disabledAt,
      createdAt: isoOf(r.createdAt) ?? "",
      lastActiveAt: isoOf(lastActive.get(r.id)),
      workspaces: counts.get(r.id) ?? 0,
      avatar: pictures.get(r.id) ?? null,
    }))
  }

  private activeAdmins() {
    return (
      this.sqlite
        .prepare(
          `select count(*) as n from auth_users where role = 'admin' and "disabledAt" is null`
        )
        .get() as { n: number }
    ).n
  }

  private applyServerRole(
    actorId: string,
    userId: string,
    role: "admin" | "member"
  ) {
    this.requireAdmin(actorId)
    const user = this.user(userId)
    if (!user) throw new NotFoundError("User not found")
    if (
      user.role === "admin" &&
      !user.disabledAt &&
      role === "member" &&
      this.activeAdmins() <= 1
    )
      throw new ConflictError("A server needs at least one admin")
    this.sqlite
      .prepare("update auth_users set role = ? where id = ?")
      .run(role, userId)
    // Account and reset links need an admin: theirs die with the role.
    if (role === "member") this.revokeInvitesBy(userId, ["account", "reset"])
  }

  setServerRole(actorId: string, userId: string, role: "admin" | "member") {
    // Checked and written under the write lock: two admins demoting each
    // other at once must not leave the server without one.
    this.ownTransaction(() => this.applyServerRole(actorId, userId, role))
  }

  /**
   * Pending links someone made stop for good when they lose the right to
   * make them; giving the right back later does not revive them.
   */
  private revokeInvitesBy(
    userId: string,
    kinds?: InviteKind[],
    workspaceId?: string
  ) {
    this.db
      .delete(invites)
      .where(
        and(
          eq(invites.createdBy, userId),
          isNull(invites.usedAt),
          kinds ? inArray(invites.kind, kinds) : undefined,
          workspaceId ? eq(invites.workspaceId, workspaceId) : undefined
        )
      )
      .run()
  }

  /**
   * Workspaces nobody can reach (a ledger filled from the CLI before any
   * account existed, upgraded from a single-ledger version) go to `userId`.
   */
  adoptOrphans(userId: string): string[] {
    const orphans = (
      this.sqlite
        .prepare(
          "select id from workspaces w where not exists (select 1 from memberships m where m.workspace_id = w.id)"
        )
        .all() as { id: string }[]
    ).map((w) => w.id)
    for (const id of orphans)
      this.db
        .insert(memberships)
        .values({ workspaceId: id, userId, role: "owner" })
        .run()
    return orphans
  }

  private applyDisabled(actorId: string, userId: string, disabled: boolean) {
    this.requireAdmin(actorId)
    if (actorId === userId)
      throw new ConflictError("You cannot block your own account")
    if (!this.user(userId)) throw new NotFoundError("User not found")
    if (disabled) {
      this.mustNotStrandWorkspaces(userId)
      this.revokeInvitesBy(userId)
      this.stopDelivery(userId)
      // Revoke every device, including those whose sessions expired.
      this.sqlite
        .prepare("delete from push_devices where user_id = ?")
        .run(userId)
      // Pending delivery writes check the session under the same write lock.
      this.sqlite
        .prepare('delete from auth_sessions where "userId" = ?')
        .run(userId)
      // Connected apps hold refresh tokens that outlive sessions; unblocking
      // must not bring them back.
      this.oauth.forgetUser(userId)
    }
    this.sqlite
      .prepare(`update auth_users set "disabledAt" = ? where id = ?`)
      .run(disabled ? new Date().toISOString() : null, userId)
  }

  setDisabled(actorId: string, userId: string, disabled: boolean) {
    this.ownTransaction(() => this.applyDisabled(actorId, userId, disabled))
  }

  /** Atomically applies role and/or disabled changes to a user account. */
  updateUser(
    actorId: string,
    userId: string,
    patch: { role?: "admin" | "member"; disabled?: boolean }
  ) {
    this.ownTransaction(() => {
      this.requireAdmin(actorId)
      if (!this.user(userId)) throw new NotFoundError("User not found")
      if (patch.role !== undefined)
        this.applyServerRole(actorId, userId, patch.role)
      if (patch.disabled !== undefined)
        this.applyDisabled(actorId, userId, patch.disabled)
    })
  }

  /**
   * Deletes an account. Workspaces only they could reach go with it (to the
   * trash); a workspace they own together with others stays. Refused while
   * they are the only owner of a workspace other people use.
   */
  async deleteUser(actorId: string, userId: string, guard?: () => void) {
    // Check and change the control database in one synchronous step, so two
    // deletions cannot both pass the checks; files are archived afterwards.
    // The token generation stays: without it, tokens from before a reset
    // that a busy ledger kept would count as current again. Files are only
    // archived after a commit of its own (see ownTransaction()).
    const detached = this.ownTransaction(() => {
      guard?.()
      this.requireAdmin(actorId)
      if (actorId === userId)
        throw new ConflictError("You cannot delete your own account")
      if (!this.user(userId)) throw new NotFoundError("User not found")
      this.mustNotStrandWorkspaces(userId)
      const mine = this.db
        .select()
        .from(memberships)
        .where(eq(memberships.userId, userId))
        .all()
      const alone = mine
        .filter((m) => this.membersOf(m.workspaceId).length === 1)
        .map((m) => m.workspaceId)
      for (const m of mine)
        if (!alone.includes(m.workspaceId))
          this.leave(m.workspaceId, userId, { force: true })
      this.revokeInvitesBy(userId)
      this.oauth.forgetUser(userId)
      this.sqlite
        .prepare(`update auth_users set "disabledAt" = ? where id = ?`)
        .run(new Date().toISOString(), userId)
      // Everything that reaches the person outside a request ends with the
      // commit, before any file is archived: if archiving fails, the account
      // stays disabled with no session, device, calendar or channel left.
      this.sqlite
        .prepare('delete from auth_sessions where "userId" = ?')
        .run(userId)
      for (const table of [
        "push_devices",
        "calendar_feeds",
        "notification_channels",
        "user_prefs",
      ])
        this.sqlite
          .prepare(`delete from ${table} where user_id = ?`)
          .run(userId)
      this.sqlite
        .prepare(
          `delete from avatars where (kind = 'user' and owner_id = ?) or (kind = 'workspace' and owner_id in (${alone.map(() => "?").join(",") || "''"}))`
        )
        .run(userId, ...alone)
      return alone.map((id) => this.workspaces.detach(id))
    }, "Try deleting the account again.")
    // ownTransaction() returned, so the deletions are committed.
    // Archive every detached ledger even if one fails, so none stay open or orphaned.
    const results = await Promise.allSettled(
      detached.map((ledger) => this.workspaces.archive(ledger, true))
    )
    const failed = results.find(
      (r): r is PromiseRejectedResult => r.status === "rejected"
    )
    if (failed) throw failed.reason
    const ctx = await this.auth.$context
    await ctx.internalAdapter.deleteUserSessions(userId)
    await ctx.internalAdapter.deleteUser(userId)
    this.sqlite
      .prepare(`delete from session_details where user_id = ?`)
      .run(userId)
    this.sqlite
      .prepare(`delete from passkey_details where user_id = ?`)
      .run(userId)
    for (const table of [
      "user_prefs",
      "push_devices",
      "notification_prefs",
      "notification_workspaces",
      "notification_log",
      "notification_channels",
      "calendar_feeds",
    ])
      this.sqlite.prepare(`delete from ${table} where user_id = ?`).run(userId)
  }

  /**
   * Refuses to take away (block or delete) the only active owner of a
   * workspace other people use: they would be left with nobody in charge.
   */
  private mustNotStrandWorkspaces(userId: string) {
    const owned = this.db
      .select()
      .from(memberships)
      .where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")))
      .all()
    for (const m of owned) {
      const members = this.membersOf(m.workspaceId)
      if (members.length <= 1) continue
      if (this.activeOwners(m.workspaceId, userId) === 0)
        throw new ConflictError(
          "They are the only owner of a shared workspace: make someone else an owner first"
        )
    }
  }

  /** Owners who can still sign in, leaving out `except`. */
  private activeOwners(workspaceId: string, except: string) {
    return this.membersOf(workspaceId).filter(
      (m) =>
        m.role === "owner" && m.userId !== except && this.isActive(m.userId)
    ).length
  }

  /* ----------------------------- Workspaces ----------------------------- */

  workspacesBriefOf(userId: string): WorkspaceBrief[] {
    return this.db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(eq(memberships.userId, userId))
      .orderBy(memberships.createdAt)
      .all()
  }

  workspacesOf(userId: string): WorkspaceSummary[] {
    const mine = this.workspacesBriefOf(userId)
    if (mine.length === 0) return []
    // Members of these workspaces only, counted by the primary key.
    const counts = new Map(
      (
        this.sqlite
          .prepare(
            `select workspace_id as id, count(*) as n from memberships
             where workspace_id in (select workspace_id from memberships where user_id = ?)
             group by workspace_id`
          )
          .all(userId) as { id: string; n: number }[]
      ).map((r) => [r.id, r.n])
    )
    const pictures = this.avatarVersionsFor(
      "workspace",
      mine.map((w) => w.id)
    )
    return mine.map((w) => ({
      id: w.id,
      name: w.name,
      role: w.role,
      members: counts.get(w.id) ?? 0,
      avatar: pictures.get(w.id) ?? null,
    }))
  }

  roleIn(workspaceId: string, userId: string): WorkspaceRole | null {
    return (
      this.db
        .select({ role: memberships.role })
        .from(memberships)
        .where(
          and(
            eq(memberships.workspaceId, workspaceId),
            eq(memberships.userId, userId)
          )
        )
        .get()?.role ?? null
    )
  }

  /** The workspace to open when the client does not name one. */
  defaultWorkspace(userId: string): string | null {
    return (
      this.db
        .select({ id: memberships.workspaceId })
        .from(memberships)
        .where(eq(memberships.userId, userId))
        .orderBy(desc(memberships.lastOpenedAt), memberships.createdAt)
        .limit(1)
        .get()?.id ?? null
    )
  }

  touch(workspaceId: string, userId: string) {
    this.db
      .update(memberships)
      .set({ lastOpenedAt: new Date().toISOString() })
      .where(
        and(
          eq(memberships.workspaceId, workspaceId),
          eq(memberships.userId, userId)
        )
      )
      .run()
  }

  private require(workspaceId: string, userId: string, needed: WorkspaceRole) {
    const role = this.roleIn(workspaceId, userId)
    if (!role) throw new NotFoundError("Workspace not found")
    if (!atLeast(role, needed))
      throw new ForbiddenError(
        needed === "owner"
          ? "Only an owner of this workspace can do this"
          : "You can only view this workspace"
      )
    return role
  }

  createWorkspace(
    userId: string,
    name: string,
    setup?: (ledger: Ledger) => void
  ): WorkspaceSummary {
    const cleaned = clean(name)
    let created: string | undefined
    try {
      return this.ownTransaction(() => {
        const ledger = this.workspaces.create(cleaned, userId, setup)
        created = ledger.id
        this.touch(ledger.id, userId)
        return {
          id: ledger.id,
          name: cleaned,
          role: "owner",
          members: 1,
          avatar: null,
        }
      })
    } catch (error) {
      if (created) this.workspaces.discard(created)
      throw error
    }
  }

  /** A workspace's name, or null when there is no such workspace. */
  workspaceName(workspaceId: string): string | null {
    return (
      this.db
        .select({ name: workspaces.name })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .get()?.name ?? null
    )
  }

  renameWorkspace(workspaceId: string, userId: string, name: string) {
    this.require(workspaceId, userId, "owner")
    this.db
      .update(workspaces)
      .set({ name: clean(name), updatedAt: new Date().toISOString() })
      .where(eq(workspaces.id, workspaceId))
      .run()
  }

  async deleteWorkspace(
    workspaceId: string,
    userId: string,
    guard?: () => void
  ) {
    // Committed before the file is archived and removed: inside another
    // transaction, a rollback would bring the workspace back without it.
    const ledger = this.ownTransaction(() => {
      guard?.()
      this.require(workspaceId, userId, "owner")
      if (this.workspacesBriefOf(userId).length <= 1)
        throw new ConflictError(
          "This is your only workspace: create another one before deleting it"
        )
      const detached = this.workspaces.detach(workspaceId)
      this.oauth.forgetWorkspace(workspaceId)
      this.db
        .delete(avatars)
        .where(
          and(eq(avatars.kind, "workspace"), eq(avatars.ownerId, workspaceId))
        )
        .run()
      return detached
    }, "Try deleting the workspace again.")
    // ownTransaction() returned, so the deletion is committed.
    await this.workspaces.archive(ledger, true)
  }

  membersOf(workspaceId: string): Member[] {
    // People and their names in one query (Better Auth owns auth_users,
    // so there is no schema to join through).
    const rows = this.sqlite
      .prepare(
        `select m.user_id as userId, m.role as role, m.created_at as joinedAt,
                u.name as name, u.username as username
         from memberships m left join auth_users u on u.id = m.user_id
         where m.workspace_id = ? order by m.created_at`
      )
      .all(workspaceId) as {
      userId: string
      role: WorkspaceRole
      joinedAt: string
      name: string | null
      username: string | null
    }[]
    const pictures = this.avatarVersionsFor(
      "user",
      rows.map((m) => m.userId)
    )
    return rows.map((m) => ({
      userId: m.userId,
      name: m.name ?? "—",
      username: m.username ?? null,
      role: m.role,
      joinedAt: m.joinedAt,
      avatar: pictures.get(m.userId) ?? null,
    }))
  }

  members(workspaceId: string, userId: string): Member[] {
    this.require(workspaceId, userId, "viewer")
    return this.membersOf(workspaceId)
  }

  setRole(
    workspaceId: string,
    actorId: string,
    userId: string,
    role: WorkspaceRole,
    guard?: () => void
  ) {
    // Under the write lock, so two owners demoting each other at once
    // cannot both pass the last-owner check.
    this.ownTransaction(() => {
      guard?.()
      this.require(workspaceId, actorId, "owner")
      const current = this.roleIn(workspaceId, userId)
      if (!current) throw new NotFoundError("Not a member of this workspace")
      if (current === "owner" && role !== "owner") {
        this.keepAnOwner(workspaceId, userId)
        this.revokeInvitesBy(userId, undefined, workspaceId)
      }
      this.db
        .update(memberships)
        .set({ role, updatedAt: new Date().toISOString() })
        .where(
          and(
            eq(memberships.workspaceId, workspaceId),
            eq(memberships.userId, userId)
          )
        )
        .run()
    })
    // A token is refused anyway once its maker is a viewer (verifyToken
    // checks the role); deleting it is tidying, outside the control lock.
    if (role === "viewer") {
      try {
        this.workspaces.ledger(workspaceId).tokens.revokeBy(userId)
      } catch (error) {
        logger.warn(
          { workspaceId, userId, error: String(error) },
          "could not revoke tokens after demotion"
        )
      }
    }
  }

  private keepAnOwner(workspaceId: string, leaving: string) {
    if (this.activeOwners(workspaceId, leaving) === 0)
      throw new ConflictError(
        "A workspace needs at least one owner: make someone else an owner first"
      )
  }

  /** Removes someone (an owner), or yourself (leaving). */
  removeMember(workspaceId: string, actorId: string, userId: string) {
    this.ownTransaction(() => {
      if (actorId !== userId) this.require(workspaceId, actorId, "owner")
      this.leave(workspaceId, userId)
    })
  }

  private leave(
    workspaceId: string,
    userId: string,
    options: { force?: boolean } = {}
  ) {
    const role = this.roleIn(workspaceId, userId)
    if (!role) throw new NotFoundError("Not a member of this workspace")
    if (role === "owner" && !options.force)
      this.keepAnOwner(workspaceId, userId)
    if (!options.force && this.membersOf(workspaceId).length <= 1)
      throw new ConflictError(
        "You are the only member: delete the workspace instead"
      )
    this.db
      .delete(memberships)
      .where(
        and(
          eq(memberships.workspaceId, workspaceId),
          eq(memberships.userId, userId)
        )
      )
      .run()
    this.revokeInvitesBy(userId, undefined, workspaceId)
    // Apps they connected to it stop at once (refused anyway without a
    // membership; dropped so they do not come back if they are re-added).
    this.oauth.forgetMember(workspaceId, userId)
    try {
      this.workspaces.ledger(workspaceId).tokens.revokeBy(userId)
    } catch {
      // Their tokens are refused anyway: the maker is no longer a member.
    }
  }

  /* ------------------------------ Pictures ------------------------------ */

  avatarVersion(kind: "user" | "workspace", ownerId: string): string | null {
    return (
      this.db
        .select({ at: avatars.updatedAt })
        .from(avatars)
        .where(and(eq(avatars.kind, kind), eq(avatars.ownerId, ownerId)))
        .get()?.at ?? null
    )
  }

  avatarVersionsFor(
    kind: "user" | "workspace",
    ownerIds: string[]
  ): Map<string, string> {
    const out = new Map<string, string>()
    if (ownerIds.length === 0) return out
    const unique = [...new Set(ownerIds)]
    const CHUNK = 500
    for (let i = 0; i < unique.length; i += CHUNK) {
      const chunk = unique.slice(i, i + CHUNK)
      for (const a of this.db
        .select({ id: avatars.ownerId, at: avatars.updatedAt })
        .from(avatars)
        .where(and(eq(avatars.kind, kind), inArray(avatars.ownerId, chunk)))
        .all())
        out.set(a.id, a.at)
    }
    return out
  }

  avatarVersions(kind: "user" | "workspace") {
    return new Map(
      this.db
        .select({ id: avatars.ownerId, at: avatars.updatedAt })
        .from(avatars)
        .where(eq(avatars.kind, kind))
        .all()
        .map((a) => [a.id, a.at])
    )
  }

  /** Whether `viewer` may see `userId`'s picture: themselves, an admin, or
   * someone they share a workspace with. */
  canSeeUser(viewer: string, userId: string) {
    if (viewer === userId || this.isAdmin(viewer)) return true
    return !!this.sqlite
      .prepare(
        `select 1 from memberships a join memberships b on a.workspace_id = b.workspace_id
         where a.user_id = ? and b.user_id = ? limit 1`
      )
      .get(viewer, userId)
  }

  avatar(viewer: string, kind: "user" | "workspace", id: string) {
    const allowed =
      kind === "user" ? this.canSeeUser(viewer, id) : !!this.roleIn(id, viewer)
    if (!allowed) return null
    return (
      this.db
        .select()
        .from(avatars)
        .where(and(eq(avatars.kind, kind), eq(avatars.ownerId, id)))
        .get() ?? null
    )
  }

  /** Your own picture, or a workspace's (owners). `null` removes it. */
  setAvatar(
    actorId: string,
    kind: "user" | "workspace",
    id: string,
    image: { mime: string; data: Buffer } | null
  ) {
    if (!this.isActive(actorId)) throw new ForbiddenError("Account is blocked")
    if (kind === "user" && id !== actorId)
      throw new ForbiddenError("You can change only your own picture")
    if (kind === "workspace") this.require(id, actorId, "owner")
    const where = and(eq(avatars.kind, kind), eq(avatars.ownerId, id))
    if (!image) {
      this.db.delete(avatars).where(where).run()
      return null
    }
    const at = new Date().toISOString()
    this.db
      .insert(avatars)
      .values({ kind, ownerId: id, ...image, updatedAt: at })
      .onConflictDoUpdate({
        target: [avatars.kind, avatars.ownerId],
        set: { ...image, updatedAt: at },
      })
      .run()
    return at
  }

  /* ------------------------------ Invites ------------------------------- */

  /**
   * A one-time link. Workspace owners invite people who already have an
   * account; only a server admin can invite someone new or reset a password.
   */
  createInvite(
    actorId: string,
    input: {
      kind: InviteKind
      workspaceId?: string | null
      role?: WorkspaceRole | null
      userId?: string | null
      note?: string | null
      days: number
    }
  ) {
    if (input.kind === "join") {
      if (!input.workspaceId) throw new UserInputError("Choose a workspace")
      this.require(input.workspaceId, actorId, "owner")
    } else {
      this.requireAdmin(actorId)
      if (input.workspaceId) this.require(input.workspaceId, actorId, "owner")
      if (input.kind === "reset" && !this.user(input.userId ?? ""))
        throw new NotFoundError("User not found")
    }
    const token = randomBytes(24).toString("base64url")
    const id = randomUUID()
    const expiresAt = new Date(
      Date.now() + Math.min(Math.max(input.days, 1), 30) * 86_400_000
    ).toISOString()
    this.db
      .insert(invites)
      .values({
        id,
        kind: input.kind,
        hash: hashOf(token),
        workspaceId: input.workspaceId ?? null,
        role: input.workspaceId ? (input.role ?? "editor") : null,
        userId: input.kind === "reset" ? input.userId : null,
        note: input.note?.trim() || null,
        createdBy: actorId,
        expiresAt,
      })
      .run()
    return { id, token, expiresAt }
  }

  /** Links still waiting to be used: for a workspace, or all (admins). */
  pendingInvites(actorId: string, workspaceId: string | null): PendingInvite[] {
    if (workspaceId) this.require(workspaceId, actorId, "owner")
    else this.requireAdmin(actorId)
    const now = new Date().toISOString()
    return this.db
      .select({
        id: invites.id,
        kind: invites.kind,
        role: invites.role,
        workspaceId: invites.workspaceId,
        note: invites.note,
        userId: invites.userId,
        expiresAt: invites.expiresAt,
        createdAt: invites.createdAt,
      })
      .from(invites)
      .where(
        and(
          isNull(invites.usedAt),
          gt(invites.expiresAt, now),
          workspaceId ? eq(invites.workspaceId, workspaceId) : undefined
        )
      )
      .orderBy(desc(invites.createdAt))
      .all()
  }

  revokeInvite(actorId: string, id: string) {
    const invite = this.db
      .select()
      .from(invites)
      .where(eq(invites.id, id))
      .get()
    if (!invite) throw new NotFoundError("Invite not found")
    const mayRevoke =
      this.isAdmin(actorId) ||
      (invite.workspaceId !== null &&
        this.roleIn(invite.workspaceId, actorId) === "owner")
    if (!mayRevoke) throw new ForbiddenError("You cannot revoke this invite")
    this.db.delete(invites).where(eq(invites.id, id)).run()
  }

  private live(token: string) {
    if (!INVITE_TOKEN.test(token)) return null
    const invite = this.db
      .select()
      .from(invites)
      .where(eq(invites.hash, hashOf(token)))
      .get()
    if (!invite || invite.usedAt) return null
    if (invite.expiresAt <= new Date().toISOString()) return null
    if (invite.workspaceId && !this.workspaces.exists(invite.workspaceId))
      return null
    // A link dies with its maker's right to make it: an active account, an
    // admin for account and reset links, an owner of the workspace it names.
    const maker = invite.createdBy
    const makerStillMay =
      this.isActive(maker) &&
      (invite.kind === "join" || this.isAdmin(maker)) &&
      (!invite.workspaceId ||
        this.roleIn(invite.workspaceId, maker) === "owner")
    return makerStillMay ? invite : null
  }

  inspect(token: string): InviteView | null {
    const invite = this.live(token)
    if (!invite) return null
    const workspace = invite.workspaceId
      ? (this.db
          .select({ name: workspaces.name })
          .from(workspaces)
          .where(eq(workspaces.id, invite.workspaceId))
          .get()?.name ?? null)
      : null
    return {
      kind: invite.kind,
      workspace,
      role: invite.role,
      username:
        invite.kind === "reset"
          ? (this.user(invite.userId ?? "")?.username ?? null)
          : null,
      invitedBy: this.user(invite.createdBy)?.name ?? "",
    }
  }

  private markUsed(id: string, userId: string) {
    const used = this.db
      .update(invites)
      .set({ usedAt: new Date().toISOString(), usedBy: userId })
      .where(and(eq(invites.id, id), isNull(invites.usedAt)))
      .run()
    if (used.changes !== 1)
      throw new ConflictError("This link was already used")
  }

  /** A signed-in user joins the workspace a join (or account) link names. */
  accept(token: string, userId: string, guard?: () => void) {
    return this.ownTransaction(() => {
      guard?.()
      if (!this.isActive(userId)) throw new ForbiddenError("Account is blocked")
      const invite = this.live(token)
      if (!invite || invite.kind === "reset" || !invite.workspaceId)
        throw new NotFoundError("This link has expired or was already used")
      const role = this.roleIn(invite.workspaceId, userId)
      this.markUsed(invite.id, userId)
      if (!role)
        this.db
          .insert(memberships)
          .values({
            workspaceId: invite.workspaceId,
            userId,
            role: invite.role ?? "editor",
          })
          .run()
      this.touch(invite.workspaceId, userId)
      return invite.workspaceId
    })
  }

  /**
   * Someone new makes an account from an admin's link. They get their own
   * workspace, plus the shared one the link names, if any.
   *
   * Only the password hash is made beforehand. The account, its password,
   * the memberships, the personal workspace and the spent link are written
   * in one immediate transaction that first re-checks the link (unused,
   * unexpired, its maker still allowed to make it): a link revoked while
   * the password was hashed refuses the sign-up, and a failure or a crash
   * at any point leaves no account and the link as it was.
   */
  async signUp(
    token: string,
    input: { name: string; username: string; password: string },
    setupPersonal: (ledger: Ledger, inviterId: string) => void
  ) {
    const usable = () => {
      const invite = this.live(token)
      if (!invite || invite.kind !== "account")
        throw new NotFoundError("This link has expired or was already used")
      return invite
    }
    // A dead link costs no password hash.
    usable()
    const prepared = await prepareUser(this.auth, { ...input, role: "member" })
    let personal: string | undefined
    try {
      return this.ownTransaction(() => {
        const invite = usable()
        const user = insertUser(this.sqlite, prepared)
        this.markUsed(invite.id, user.id)
        if (invite.workspaceId)
          this.db
            .insert(memberships)
            .values({
              workspaceId: invite.workspaceId,
              userId: user.id,
              role: invite.role ?? "editor",
            })
            .onConflictDoNothing()
            .run()
        const ledger = this.workspaces.create(
          clean(input.name.trim() || user.name),
          user.id,
          (made) => setupPersonal(made, invite.createdBy)
        )
        personal = ledger.id
        // The workspace the person lands in opens first next time too.
        const workspaceId = invite.workspaceId ?? ledger.id
        this.touch(workspaceId, user.id)
        return { user, workspaceId }
      }, "Try again.")
    } catch (error) {
      // Rolled back after the ledger file was made.
      if (personal) this.workspaces.discard(personal)
      throw error
    }
  }

  /**
   * Stop every browser of this person but those on the session `except`.
   * Securing the account runs this once Better Auth has accepted the
   * request and before any session ends (in its transaction, where it has
   * one), so a securing cut short afterwards leaves a previous holder none.
   */
  stopBrowsers(userId: string, except?: string) {
    if (except)
      this.sqlite
        .prepare(
          `delete from push_devices where user_id = ? and (session_id is null or session_id != ?)`
        )
        .run(userId, except)
    else
      this.sqlite
        .prepare(`delete from push_devices where user_id = ?`)
        .run(userId)
  }

  /**
   * Stop deliveries a previous holder of the account may have set up:
   * reminder channels pause, calendar links stop and every browser loses
   * its reminders. Session hooks miss browsers whose session expired or
   * was already cleaned up, so they go by account here. `keep` names the
   * session of the device doing this, which stays signed in; its browser
   * keeps its reminders while that session is still live. A password
   * change replaces the device's session (`replaced`), so it names the new
   * one by token, and the browser moves to it. A transaction of its own;
   * `replacePassword` and `setDisabled` run the same steps inside theirs.
   */
  secureDelivery(
    userId: string,
    keep?: { session: string } | { token: string; replaced: string }
  ) {
    this.ownTransaction(() => this.stopDelivery(userId, keep))
  }

  /**
   * Called from Better Auth's `handlerSecuring` `before` hook. Joins
   * `this.sqlite.inTransaction` ONLY when `securingTransaction` confirms this
   * request is inside Better Auth's own `runWithTransaction` (`/change-password`);
   * for `/revoke-sessions` and `/revoke-other-sessions` (and outside that
   * transaction), it always requires `ownTransaction()`.
   */
  stopDeliveryForSecuring(userId: string, keepSessionId?: string) {
    const run = () => {
      // Matches stopBrowsers semantics: keep `keepSessionId` by id (even if
      // its session expired after Better Auth accepted the request) until
      // the post-answer sweep reconciles the replacement session.
      this.stopBrowsers(userId, keepSessionId)
      pauseEvery(this.sqlite, userId, "reset")
      this.calendars.removeAll(userId)
      // Connected apps hold refresh tokens that outlive every session.
      this.oauth.forgetUser(userId)
    }
    if (securingTransaction.getStore() && this.sqlite.inTransaction) run()
    else this.ownTransaction(run)
  }

  /** The steps of `secureDelivery`, inside the caller's transaction. */
  private stopDelivery(
    userId: string,
    keep?: { session: string } | { token: string; replaced: string }
  ) {
    const kept = keep && liveSession(this.sqlite, userId, keep)
    // Its browser stayed on the session it replaced (or that session
    // expired on the way): it moves over, unless it was removed.
    if (kept && keep && "replaced" in keep)
      this.sqlite
        .prepare(
          `update push_devices set session_id = ? where user_id = ? and session_id = ?`
        )
        .run(kept, userId, keep.replaced)
    this.stopBrowsers(userId, kept)
    pauseEvery(this.sqlite, userId, "reset")
    this.calendars.removeAll(userId)
    // Including any app connected while the request was on its way.
    this.oauth.forgetUser(userId)
  }

  /**
   * An immediate transaction of its own. Inside one a Better Auth request
   * holds open on this connection across awaits, it would be a savepoint
   * whose checks read that request's snapshot and which it could still roll
   * back after this one succeeded: refused (409, try again) instead.
   */
  ownTransaction<T>(write: () => T, retry = "Try again."): T {
    if (this.ownTxDepth === 0 && this.sqlite.inTransaction)
      throw new ConflictError(`Another operation is in progress. ${retry}`)
    this.ownTxDepth++
    try {
      return this.sqlite.transaction(write).immediate()
    } finally {
      this.ownTxDepth--
    }
  }

  /** Sets a new password from the server CLI. */
  async resetPassword(userId: string, password: string) {
    if (password.length < 10)
      throw new UserInputError("Password must be at least 10 characters")
    const ctx = await this.auth.$context
    const hash = await ctx.password.hash(password)
    this.ownTransaction(() => {
      // An account without a password (passkeys only) gets one.
      const now = new Date().toISOString()
      this.sqlite
        .prepare(
          `insert into auth_accounts (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
           select ?, ?, 'credential', ?, ?, ? where not exists (
             select 1 from auth_accounts where "userId" = ? and "providerId" = 'credential'
           )`
        )
        .run(randomUUID(), userId, userId, now, now, userId)
      this.replacePassword(userId, hash)
    }, "Try the reset again.")
  }

  /**
   * Inside a transaction: the new password, every passkey (someone else may
   * have added one), and every session ends with whatever it set up. The
   * automation tokens and pending links the person made stop working too:
   * whoever had the account may have made them. Tokens are not deleted
   * here: a new token generation outdates them in every ledger at once,
   * without opening one. A sign-in or password change that checked the old
   * password and has yet to finish is refused by the hooks in
   * server/auth.ts, as is a passkey whose registering session this ends, so
   * nothing is swept later: sessions started with the new password stay.
   */
  private replacePassword(userId: string, hash: string) {
    const set = this.sqlite
      .prepare(
        `update auth_accounts set password = ?, "updatedAt" = ? where "userId" = ? and "providerId" = 'credential'`
      )
      .run(hash, new Date().toISOString(), userId)
    if (set.changes !== 1)
      throw new ConflictError("This account has no password")
    // Reminders stop on every device too (Better Auth's hook does not see
    // these direct deletes).
    this.sqlite
      .prepare(`delete from push_devices where user_id = ?`)
      .run(userId)
    this.stopDelivery(userId)
    this.sqlite
      .prepare(`delete from auth_passkeys where "userId" = ?`)
      .run(userId)
    this.sqlite
      .prepare(`delete from passkey_details where user_id = ?`)
      .run(userId)
    this.sqlite
      .prepare(`delete from auth_sessions where "userId" = ?`)
      .run(userId)
    this.revokeInvitesBy(userId)
    // Connected apps hold refresh tokens that outlive sessions: they go
    // too, so consenting again later cannot revive one from before.
    this.oauth.forgetUser(userId)
    const generation = randomBytes(16).toString("base64url")
    this.db
      .insert(tokenGenerations)
      .values({ userId, generation })
      .onConflictDoUpdate({
        target: tokenGenerations.userId,
        set: { generation, updatedAt: new Date().toISOString() },
      })
      .run()
  }

  /** Sets a new password from an admin's reset link. */
  async resetWith(token: string, password: string) {
    if (password.length < 10)
      throw new UserInputError("Password must be at least 10 characters")
    // Hashing is deliberately slow: only for a link that works.
    const early = this.live(token)
    if (!early || early.kind !== "reset")
      throw new NotFoundError("This link has expired or was already used")
    const ctx = await this.auth.$context
    const hash = await ctx.password.hash(password)
    // Check, spend the link, set the password and end every session at once.
    return this.ownTransaction(() => {
      const invite = this.live(token)
      if (!invite || invite.kind !== "reset" || !invite.userId)
        throw new NotFoundError("This link has expired or was already used")
      const user = this.user(invite.userId)
      if (!user) throw new NotFoundError("User not found")
      this.markUsed(invite.id, invite.userId)
      this.replacePassword(invite.userId, hash)
      return user.username
    }, "Try the reset again.")
  }
}

const clean = (name: string) => {
  const value = name.trim().replace(/\s+/g, " ").slice(0, 60)
  if (!value) throw new UserInputError("Name the workspace")
  return value
}

function isoOf(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const date = new Date(value as string | number)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
