import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto"
import { and, desc, eq, ne } from "drizzle-orm"
import type { Db } from "./db/client"
import { apiTokens } from "./db/schema"
import { NotFoundError } from "./store"

/**
 * Personal access tokens for automations. The token is shown once; only its
 * SHA-256 is stored, so a leaked database does not leak working tokens.
 */
const hashOf = (token: string) =>
  createHash("sha256").update(token).digest("hex")

/**
 * What a token may do. `read`: every ledger GET. `write`: ledger changes.
 * `statements`: upload statements, add lines, list accounts (the original
 * automation token, e.g. an iOS Shortcut).
 */
export const TOKEN_SCOPES = ["read", "write", "statements"] as const
export type TokenScope = (typeof TOKEN_SCOPES)[number]

export type ApiToken = {
  id: string
  name: string
  prefix: string
  scopes: TokenScope[]
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
  /** When it was switched off; null while it works. */
  disabledAt: string | null
  /** When its current secret was issued (made or regenerated). */
  issuedAt: string
  createdBy: string | null
}

const parseScopes = (text: string): TokenScope[] =>
  TOKEN_SCOPES.filter((s) => text.split(",").includes(s))

/** A token names its workspace, so a request finds the right ledger. */
export const TOKEN_PATTERN = /^dues_(?:([0-9a-f-]{36})\.)?[A-Za-z0-9_-]{20,64}$/

export class Tokens {
  constructor(
    readonly db: Db,
    readonly workspaceId: string
  ) {}

  private static readonly COLUMNS = {
    id: apiTokens.id,
    name: apiTokens.name,
    prefix: apiTokens.prefix,
    scopes: apiTokens.scopes,
    createdAt: apiTokens.createdAt,
    lastUsedAt: apiTokens.lastUsedAt,
    expiresAt: apiTokens.expiresAt,
    disabledAt: apiTokens.disabledAt,
    issuedAt: apiTokens.issuedAt,
    createdBy: apiTokens.createdBy,
    generation: apiTokens.generation,
  }

  /**
   * Tokens that can still work: one whose maker has since had their
   * password reset is left out (`current` gives a maker's generation).
   */
  list(current: (userId: string) => string): ApiToken[] {
    const generations = new Map<string, string>()
    const generationOf = (userId: string) => {
      let gen = generations.get(userId)
      if (gen === undefined) {
        gen = current(userId)
        generations.set(userId, gen)
      }
      return gen
    }
    return this.rows()
      .filter(
        ({ view, generation }) =>
          !view.createdBy || generation === generationOf(view.createdBy)
      )
      .map(({ view }) => view)
  }

  private toRow({
    generation,
    issuedAt,
    ...t
  }: {
    id: string
    name: string
    prefix: string
    scopes: string
    createdAt: string
    lastUsedAt: string | null
    expiresAt: string | null
    disabledAt: string | null
    issuedAt: string | null
    createdBy: string | null
    generation: string
  }): { view: ApiToken; generation: string } {
    return {
      view: {
        ...t,
        scopes: parseScopes(t.scopes),
        issuedAt: issuedAt ?? t.createdAt,
      },
      generation,
    }
  }

  private rows(): { view: ApiToken; generation: string }[] {
    return this.db
      .select(Tokens.COLUMNS)
      .from(apiTokens)
      .orderBy(desc(apiTokens.createdAt))
      .all()
      .map((r) => this.toRow(r))
  }

  private rowById(id: string): { view: ApiToken; generation: string } | null {
    const row = this.db
      .select(Tokens.COLUMNS)
      .from(apiTokens)
      .where(eq(apiTokens.id, id))
      .get()
    return row ? this.toRow(row) : null
  }

  /**
   * `generation` is the maker's current one, read in the same transaction
   * as the access check, so a reset cannot slip between them. Their tokens
   * from before a reset can never work again and are dropped here.
   */
  create(
    name: string,
    createdBy: string,
    options: {
      scopes: TokenScope[]
      expiresAt?: string | null
      generation: string
    }
  ): ApiToken & { token: string } {
    const scopes = TOKEN_SCOPES.filter((s) => options.scopes.includes(s))
    if (scopes.length === 0) throw new Error("A token needs at least one scope")
    const { token, prefix } = this.mint()
    const id = randomUUID()
    this.db
      .delete(apiTokens)
      .where(
        and(
          eq(apiTokens.createdBy, createdBy),
          ne(apiTokens.generation, options.generation)
        )
      )
      .run()
    this.db
      .insert(apiTokens)
      .values({
        id,
        name,
        prefix,
        hash: hashOf(token),
        createdBy,
        scopes: scopes.join(","),
        expiresAt: options.expiresAt ?? null,
        issuedAt: new Date().toISOString(),
        generation: options.generation,
      })
      .run()
    return { ...this.rowById(id)!.view, token }
  }

  /** A new secret, and the short prefix that tells it apart in lists. */
  private mint() {
    const secret = randomBytes(24).toString("base64url")
    return {
      token: `dues_${this.workspaceId}.${secret}`,
      prefix: `dues_…${secret.slice(0, 4)}`,
    }
  }

  /**
   * A token the maker can still use: one from before their last password
   * reset is listed nowhere and cannot be changed, only deleted.
   */
  find(id: string, current: (userId: string) => string): ApiToken {
    const found = this.rowById(id)
    if (
      !found ||
      (found.view.createdBy &&
        found.generation !== current(found.view.createdBy))
    )
      throw new NotFoundError("Token not found")
    return found.view
  }

  /**
   * Renames it, changes what it may do, or switches it off or on; only a
   * token of its maker's current generation (see `find`).
   */
  update(
    id: string,
    patch: { name?: string; scopes?: TokenScope[]; disabled?: boolean },
    current: (userId: string) => string
  ): ApiToken {
    const token = this.find(id, current)
    const set: Partial<typeof apiTokens.$inferInsert> = {}
    if (patch.name !== undefined) set.name = patch.name
    if (patch.scopes !== undefined) {
      const scopes = TOKEN_SCOPES.filter((s) => patch.scopes!.includes(s))
      if (scopes.length === 0)
        throw new Error("A token needs at least one scope")
      set.scopes = scopes.join(",")
    }
    // Switching off what is off keeps the time it was switched off.
    if (patch.disabled !== undefined && patch.disabled !== !!token.disabledAt)
      set.disabledAt = patch.disabled ? new Date().toISOString() : null
    if (Object.keys(set).length > 0) {
      set.updatedAt = new Date().toISOString()
      const changed = this.db
        .update(apiTokens)
        .set(set)
        .where(eq(apiTokens.id, id))
        .run()
      if (changed.changes === 0) throw new NotFoundError("Token not found")
    }
    const row = this.rowById(id)
    if (!row) throw new NotFoundError("Token not found")
    return row.view
  }

  /**
   * A new secret for the same token: name and access stay, the old secret
   * stops working at once, the expiry starts again, and a token that was
   * switched off is on again (the new secret is meant to be used).
   * `generation` is the maker's current one, read with the access check.
   */
  regenerate(
    id: string,
    options: { expiresAt: string | null; generation: string }
  ): ApiToken & { token: string } {
    const { token, prefix } = this.mint()
    const changed = this.db
      .update(apiTokens)
      .set({
        prefix,
        hash: hashOf(token),
        expiresAt: options.expiresAt,
        disabledAt: null,
        lastUsedAt: null,
        issuedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(eq(apiTokens.id, id), eq(apiTokens.generation, options.generation))
      )
      .run()
    if (changed.changes === 0) throw new NotFoundError("Token not found")
    return { ...this.rowById(id)!.view, token }
  }

  revoke(id: string) {
    const removed = this.db.delete(apiTokens).where(eq(apiTokens.id, id)).run()
    if (removed.changes === 0) throw new NotFoundError("Token not found")
  }

  /**
   * The token when it is valid and unexpired. Verification only reads, so a
   * locked ledger cannot delay or fail it; `touch` records the use apart.
   * The caller still checks the maker: their access and that `generation`
   * is their current one.
   */
  verify(token: string): {
    id: string
    createdBy: string | null
    generation: string
    scopes: TokenScope[]
    lastUsedAt: string | null
  } | null {
    if (!TOKEN_PATTERN.test(token)) return null
    const digest = hashOf(token)
    const row = this.db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.hash, digest))
      .get()
    if (!row || !timingSafeEqual(Buffer.from(row.hash), Buffer.from(digest)))
      return null
    if (row.expiresAt && Date.parse(row.expiresAt) <= Date.now()) return null
    if (row.disabledAt) return null
    return {
      id: row.id,
      createdBy: row.createdBy,
      generation: row.generation,
      scopes: parseScopes(row.scopes),
      lastUsedAt: row.lastUsedAt,
    }
  }

  /**
   * Records the last use: one write a minute at most, agents call often.
   * Best effort with a short wait: this is telemetry, and a ledger another
   * process is writing must answer the request rather than hold it for the
   * five-second default.
   */
  touch(id: string, lastUsedAt: string | null) {
    const now = Date.now()
    if (lastUsedAt && now - Date.parse(lastUsedAt) <= 60_000) return
    const sqlite = this.db.$client
    const wait = sqlite.pragma("busy_timeout", { simple: true }) as number
    try {
      sqlite.pragma("busy_timeout = 25")
      this.db
        .update(apiTokens)
        .set({ lastUsedAt: new Date(now).toISOString() })
        .where(eq(apiTokens.id, id))
        .run()
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code
      if (typeof code !== "string" || !/^SQLITE_(BUSY|LOCKED)/.test(code))
        throw error
    } finally {
      sqlite.pragma(`busy_timeout = ${wait}`)
    }
  }

  /** Revokes what a person made, when they lose access to the workspace. */
  revokeBy(userId: string) {
    this.db.delete(apiTokens).where(eq(apiTokens.createdBy, userId)).run()
  }
}
