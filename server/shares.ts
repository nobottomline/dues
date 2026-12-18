import { createHash, createHmac, randomUUID } from "node:crypto"
import { isIP } from "node:net"
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm"
import type { IsoDate } from "../shared/dates"
import type { Place, Visit } from "../shared/devices"
import type { Claim } from "../shared/domain"
import type { Db } from "./db/client"
import { shareLinkEvents, shareLinks } from "./db/schema"
import { ConflictError, NotFoundError, type Store } from "./store"

/**
 * Read-only links to payback requests, for whoever pays them back.
 *
 * A link's token is `<workspace id>.<secret>`, where the secret is an HMAC
 * of the link's id under a key kept next to the database (not in it). Only
 * the token's hash is stored, for the lookup; the owner can copy the link
 * again because the server can derive it again. Each request has at most one
 * such link at a time. Links made before this (random tokens, a fixed end)
 * keep working until they end and cannot be shown again.
 *
 * A link works while its request is open, and for 90 days after it is paid
 * back in full (or after the link was made, if later), so the payer can
 * still see the receipt. Revoking keeps the row and its history.
 */

/** The key file in the data directory; backups copy it. */
export const SHARE_KEY_FILE = "share-links.key"

export const SETTLED_GRACE_DAYS = 90
/** Addresses are kept this long, then only city and country remain. */
export const ADDRESS_DAYS = 30
export const EVENTS_PER_LINK = 500
/** Visits from one device and network this close together are one row. */
const REPEAT_MS = 30 * 60_000
const DAY_MS = 86_400_000

const hashOf = (token: string) =>
  createHash("sha256").update(token).digest("hex")

/** `<workspace id>.<secret>`: the workspace part picks the ledger to open. */
export const SHARE_PATTERN = /^(?:([0-9a-f-]{36})\.)?[A-Za-z0-9_-]{20,64}$/

export type ShareLink = {
  id: string
  claimId: string
  /** Its token can be derived again, so the owner can copy it any time. */
  copyable: boolean
  /** Made with this design; older links show what they showed then. */
  full: boolean
  createdAt: string
  revokedAt: string | null
  /** When it stops working; null while the request is still open. */
  endsAt: string | null
  live: boolean
  lastOpenedAt: string | null
  opens: number
  downloads: number
}

export type ShareEventKind = "view" | "pdf"

export type ShareEvent = {
  id: number
  linkId: string
  kind: ShareEventKind
  at: string
  lastAt: string
  count: number
  locale: string | null
  device: Visit | null
  userAgent: string | null
  place: Place | null
  /** Shown for 30 days, then cleared. */
  ip: string | null
  /** Groups visits from one network without keeping the address. */
  network: string | null
}

export type VisitFacts = {
  kind: ShareEventKind
  locale: string | null
  device: Visit
  userAgent: string | null
  ip: string | null
  place: Place | null
}

type LinkRow = typeof shareLinks.$inferSelect

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * DAY_MS).toISOString()

/** The day a request was paid back in full, or null while it is open. */
function settledOn(claim: Claim): IsoDate | null {
  if (claim.status !== "settled") return null
  return claim.settlements.at(-1)?.receivedOn ?? null
}

/** When a link stops working, given its request; null: not yet known. */
export function linkEnd(row: LinkRow, claim: Claim): string | null {
  if (!row.derived) return row.expiresAt
  const settled = settledOn(claim)
  if (!settled) return null
  const from =
    `${settled}T23:59:59.999Z` > row.createdAt
      ? `${settled}T23:59:59.999Z`
      : row.createdAt
  return addDays(from, SETTLED_GRACE_DAYS)
}

/** The /24 (IPv4) or /48 (IPv6) an address belongs to. */
export function networkOf(address: string): string | null {
  // An IPv4 address written as IPv6 is the IPv4 one.
  const mapped =
    /^::ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(
      address
    )
  const ip = !mapped
    ? address.toLowerCase()
    : (mapped[1] ??
      [mapped[2], mapped[3]]
        .flatMap((g) => {
          const n = Number.parseInt(g, 16)
          return [n >> 8, n & 255]
        })
        .join("."))
  const family = isIP(ip)
  if (family === 4) return ip.split(".").slice(0, 3).join(".")
  if (family !== 6) return null
  // Expand "::" so the first three groups are the real ones.
  const [head, tail = ""] = ip.split("::")
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const groups = [
    ...left,
    ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"),
    ...right,
  ]
  return groups
    .slice(0, 3)
    .map((g) => Number.parseInt(g || "0", 16).toString(16))
    .join(":")
}

export class Shares {
  constructor(
    readonly db: Db,
    readonly store: Store,
    readonly workspaceId: string,
    /** The key tokens are derived with; read on first use. */
    private readonly key: () => Buffer
  ) {}

  private derive(linkId: string) {
    const secret = createHmac("sha256", this.key())
      .update(`dues share link\0${this.workspaceId}\0${linkId}`)
      .digest("base64url")
      .slice(0, 32)
    return `${this.workspaceId}.${secret}`
  }

  private claim(claimId: string): Claim {
    const claim = this.store.getClaim(claimId)
    if (!claim) throw new NotFoundError("Request not found")
    return claim
  }

  private view(
    row: LinkRow,
    claim: Claim,
    now = new Date(),
    counts?: { opens: number; downloads: number }
  ): ShareLink {
    const endsAt = linkEnd(row, claim)
    let opens: number
    let downloads: number
    if (counts) {
      opens = counts.opens
      downloads = counts.downloads
    } else {
      const totals = this.db
        .select({
          kind: shareLinkEvents.kind,
          n: sql<number>`sum(${shareLinkEvents.count})`,
        })
        .from(shareLinkEvents)
        .where(eq(shareLinkEvents.linkId, row.id))
        .groupBy(shareLinkEvents.kind)
        .all()
      opens = totals.find((t) => t.kind === "view")?.n ?? 0
      downloads = totals.find((t) => t.kind === "pdf")?.n ?? 0
    }
    return {
      id: row.id,
      claimId: row.claimId,
      // Derived under the current key: a lost key leaves its address unknown.
      copyable: row.derived && hashOf(this.derive(row.id)) === row.hash,
      full: row.full,
      createdAt: row.createdAt,
      revokedAt: row.revokedAt,
      endsAt,
      live:
        row.revokedAt === null &&
        (endsAt === null || endsAt > now.toISOString()),
      lastOpenedAt: row.lastOpenedAt,
      opens,
      downloads,
    }
  }

  /** Every link of a request, newest first: live, ended and revoked. */
  list(claimId: string): ShareLink[] {
    const claim = this.claim(claimId)
    const rows = this.db
      .select()
      .from(shareLinks)
      .where(eq(shareLinks.claimId, claimId))
      .orderBy(desc(shareLinks.createdAt))
      .all()
    if (rows.length === 0) return []
    const ids = rows.map((r) => r.id)
    const totals = new Map<string, { opens: number; downloads: number }>()
    const CHUNK = 500
    for (let i = 0; i < ids.length; i += CHUNK) {
      for (const row of this.db
        .select({
          linkId: shareLinkEvents.linkId,
          kind: shareLinkEvents.kind,
          n: sql<number>`sum(${shareLinkEvents.count})`,
        })
        .from(shareLinkEvents)
        .where(inArray(shareLinkEvents.linkId, ids.slice(i, i + CHUNK)))
        .groupBy(shareLinkEvents.linkId, shareLinkEvents.kind)
        .all()) {
        const entry = totals.get(row.linkId) ?? { opens: 0, downloads: 0 }
        if (row.kind === "view") entry.opens = row.n ?? 0
        else if (row.kind === "pdf") entry.downloads = row.n ?? 0
        totals.set(row.linkId, entry)
      }
    }
    const now = new Date()
    return rows.map((row) =>
      this.view(
        row,
        claim,
        now,
        totals.get(row.id) ?? { opens: 0, downloads: 0 }
      )
    )
  }

  /**
   * The request's live link with its token: the one there is, or a new
   * one. Called when the owner copies or shares it, never just to look.
   */
  ensure(claimId: string): ShareLink & { token: string } {
    const claim = this.claim(claimId)
    return this.store.transaction(() => {
      const current = this.current(claimId)
      if (current) {
        const now = new Date()
        const end = linkEnd(current, claim)
        const live =
          current.revokedAt === null &&
          (end === null || end > now.toISOString())
        if (live) {
          const token = this.derive(current.id)
          if (hashOf(token) === current.hash)
            return { ...this.view(current, claim, now), token }
          // Made under another key (the key file was lost or replaced): its
          // address is gone, but whoever has it can keep using it for a while.
          const grace = new Date(now.getTime() + 30 * DAY_MS).toISOString()
          this.db
            .update(shareLinks)
            .set({
              derived: false,
              expiresAt: end && end < grace ? end : grace,
            })
            .where(eq(shareLinks.id, current.id))
            .run()
        } else {
          // One that ran out frees the place for a new one and stays ended
          // (not revoked) in the history.
          this.db
            .update(shareLinks)
            .set({ derived: false, expiresAt: end })
            .where(eq(shareLinks.id, current.id))
            .run()
        }
      }
      const id = randomUUID()
      const token = this.derive(id)
      this.db
        .insert(shareLinks)
        .values({ id, claimId, hash: hashOf(token), derived: true, full: true })
        .run()
      const row = this.db
        .select()
        .from(shareLinks)
        .where(eq(shareLinks.id, id))
        .get()!
      return {
        ...this.view(row, claim, new Date(), { opens: 0, downloads: 0 }),
        token,
      }
    })
  }

  /** The request's copyable link that is not revoked, if any. */
  private current(claimId: string) {
    return this.db
      .select()
      .from(shareLinks)
      .where(
        and(
          eq(shareLinks.claimId, claimId),
          eq(shareLinks.derived, true),
          isNull(shareLinks.revokedAt)
        )
      )
      .get()
  }

  /**
   * The address of a live copyable link, to show it again. Never makes a
   * link; a link whose address cannot be derived any more is refused.
   */
  token(linkId: string): string {
    const row = this.db
      .select()
      .from(shareLinks)
      .where(eq(shareLinks.id, linkId))
      .get()
    if (!row) throw new NotFoundError("Link not found")
    const token = this.derive(row.id)
    if (!row.derived || row.revokedAt !== null || hashOf(token) !== row.hash)
      throw new ConflictError("This link can't be shown again")
    const end = linkEnd(row, this.claim(row.claimId))
    if (end !== null && end <= new Date().toISOString())
      throw new ConflictError("This link can't be shown again")
    return token
  }

  /** Stops a link; its history stays with the request. */
  revoke(id: string) {
    const changed = this.db
      .update(shareLinks)
      .set({ revokedAt: new Date().toISOString() })
      .where(and(eq(shareLinks.id, id), isNull(shareLinks.revokedAt)))
      .run().changes
    if (changed === 0) {
      const exists = this.db
        .select({ id: shareLinks.id })
        .from(shareLinks)
        .where(eq(shareLinks.id, id))
        .get()
      if (!exists) throw new NotFoundError("Link not found")
    }
  }

  /** The live link behind a token and its request, or null. Writes nothing. */
  resolve(token: string): { link: ShareLink; claim: Claim } | null {
    if (!SHARE_PATTERN.test(token)) return null
    const row = this.db
      .select()
      .from(shareLinks)
      .where(eq(shareLinks.hash, hashOf(token)))
      .get()
    if (!row || row.revokedAt !== null) return null
    const claim = this.store.getClaim(row.claimId)
    if (!claim) return null
    const endsAt = linkEnd(row, claim)
    const live = endsAt === null || endsAt > new Date().toISOString()
    if (!live) return null
    const derive = (id: string) => this.derive(id)
    const link: ShareLink = {
      id: row.id,
      claimId: row.claimId,
      get copyable() {
        return row.derived && derive(row.id) === token
      },
      full: row.full,
      createdAt: row.createdAt,
      revokedAt: row.revokedAt,
      endsAt,
      live: true,
      lastOpenedAt: row.lastOpenedAt,
      opens: 0,
      downloads: 0,
    }
    return { link, claim }
  }

  /**
   * Notes a visit. Repeats from the same device and network within half an
   * hour add to one row; a link keeps its latest 500 rows.
   */
  record(linkId: string, facts: VisitFacts, now = new Date()) {
    const at = now.toISOString()
    const network =
      facts.ip && networkOf(facts.ip)
        ? createHmac("sha256", this.key())
            .update(`dues share network\0${linkId}\0${networkOf(facts.ip)}`)
            .digest("base64url")
            .slice(0, 16)
        : null
    const device = JSON.stringify(facts.device)
    if (now.getTime() - this.forgotAt > 3_600_000) this.forgetAddresses(now)
    this.store.transaction(() => {
      const recent = this.db
        .select()
        .from(shareLinkEvents)
        .where(
          and(
            eq(shareLinkEvents.linkId, linkId),
            eq(shareLinkEvents.kind, facts.kind),
            sql`${shareLinkEvents.lastAt} > ${new Date(now.getTime() - REPEAT_MS).toISOString()}`
          )
        )
        .orderBy(desc(shareLinkEvents.lastAt))
        .all()
        .find(
          (e) =>
            e.network === network &&
            JSON.stringify(e.device) === device &&
            e.locale === facts.locale
        )
      if (recent)
        this.db
          .update(shareLinkEvents)
          .set({ lastAt: at, count: recent.count + 1, ip: facts.ip })
          .where(eq(shareLinkEvents.id, recent.id))
          .run()
      else
        this.db
          .insert(shareLinkEvents)
          .values({
            linkId,
            kind: facts.kind,
            at,
            lastAt: at,
            locale: facts.locale,
            device: facts.device,
            userAgent: facts.userAgent?.slice(0, 400) ?? null,
            place: facts.place,
            ip: facts.ip,
            network,
          })
          .run()
      if (facts.kind === "view")
        this.db
          .update(shareLinks)
          .set({ lastOpenedAt: at })
          .where(eq(shareLinks.id, linkId))
          .run()
      // The oldest go once a link has too many.
      const keep = this.db
        .select({ id: shareLinkEvents.id })
        .from(shareLinkEvents)
        .where(eq(shareLinkEvents.linkId, linkId))
        .orderBy(desc(shareLinkEvents.id))
        .limit(1)
        .offset(EVENTS_PER_LINK - 1)
        .get()
      if (keep)
        this.db
          .delete(shareLinkEvents)
          .where(
            and(
              eq(shareLinkEvents.linkId, linkId),
              lt(shareLinkEvents.id, keep.id)
            )
          )
          .run()
    })
  }

  private forgotAt = 0

  /**
   * Clears addresses and raw user agents older than 30 days, in every link
   * of this ledger. Runs on visits, on reading the history and on a timer
   * (server/index.ts), so nothing waits for the owner to look.
   */
  forgetAddresses(now = new Date()) {
    this.forgotAt = now.getTime()
    this.db
      .update(shareLinkEvents)
      .set({ ip: null, userAgent: null })
      .where(
        and(
          or(
            isNotNull(shareLinkEvents.ip),
            isNotNull(shareLinkEvents.userAgent)
          ),
          lt(
            shareLinkEvents.lastAt,
            new Date(now.getTime() - ADDRESS_DAYS * DAY_MS).toISOString()
          )
        )
      )
      .run()
  }

  /** What happened to a request's links, newest first. */
  activity(claimId: string): ShareEvent[] {
    this.claim(claimId)
    const now = new Date()
    if (now.getTime() - this.forgotAt > 3_600_000) this.forgetAddresses(now)
    const ids = this.db
      .select({ id: shareLinks.id })
      .from(shareLinks)
      .where(eq(shareLinks.claimId, claimId))
      .all()
      .map((r) => r.id)
    if (ids.length === 0) return []
    return this.db
      .select()
      .from(shareLinkEvents)
      .where(inArray(shareLinkEvents.linkId, ids))
      .orderBy(desc(shareLinkEvents.lastAt), asc(shareLinkEvents.id))
      .limit(EVENTS_PER_LINK * 2)
      .all()
      .map((e) => ({
        id: e.id,
        linkId: e.linkId,
        kind: e.kind,
        at: e.at,
        lastAt: e.lastAt,
        count: e.count,
        locale: e.locale,
        device: (e.device as Visit | null) ?? null,
        userAgent: e.userAgent,
        place: (e.place as Place | null) ?? null,
        ip: e.ip,
        network: e.network,
      }))
  }
}
