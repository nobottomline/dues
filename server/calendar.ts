import { isLocale } from "../shared/locales"
import { createHash, randomBytes } from "node:crypto"
import { isIP } from "node:net"
import type Database from "better-sqlite3"
import { and, eq } from "drizzle-orm"
import { Hono, type Context } from "hono"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"
import {
  calendarEntries,
  renewalCalendar,
  type CalendarInput,
} from "../shared/calendar"
import { renderCalendar } from "../shared/ics"
import { NOTIFY_LOCALES, type NotifyLocale } from "../shared/notify"
import type { Control } from "./control"
import type { ControlDb } from "./db/client"
import { calendarFeeds, type WorkspaceRole } from "./db/control-schema"
import type { FxService } from "./fx/sync"
import {
  AttemptWindow,
  clientIp,
  etagMatches,
  rateKey,
  rateLimit,
  validate,
} from "./http"
import type { PeopleEnv } from "./people-api"
import { ledgerReads } from "./ledger-reads"
import { logger } from "./logger"
import { ConflictError } from "./store"
import type { Workspaces } from "./workspaces"

/**
 * Subscribable renewal calendars: one secret address per person and
 * workspace. Calendar apps cannot send a header, so this is the one place
 * where a secret travels in a URL; only its hash is kept, it is shown once,
 * and reissuing or turning it off kills the old one at once.
 */
export const CALENDAR_TOKEN = /^dcal_[A-Za-z0-9_-]{43}$/
/** Where feeds are served; app logs never print what follows. */
export const CALENDAR_PATH = "/api/public/calendar/"

const hashOf = (token: string) =>
  createHash("sha256").update(token).digest("hex")

const CLIENTS = [
  "apple",
  "google",
  "microsoft",
  "fastmail",
  "thunderbird",
  "other",
] as const
export type CalendarClient = (typeof CLIENTS)[number]

/** Which kind of app is asking, from its user agent; the agent itself is not kept. */
export function calendarClient(userAgent: string | undefined): CalendarClient {
  const ua = userAgent ?? ""
  if (/Google-Calendar-Importer|Google-Calendar|Googlebot/i.test(ua))
    return "google"
  if (/Microsoft|Outlook|MSOffice|Exchange/i.test(ua)) return "microsoft"
  if (/Fastmail/i.test(ua)) return "fastmail"
  if (/Thunderbird|Lightning/i.test(ua)) return "thunderbird"
  // macOS Calendar and iOS: "macOS/26.1 (…) CalendarAgent/…", "iOS/… dataaccessd/…".
  if (/CalendarAgent|dataaccessd|iCal\//i.test(ua)) return "apple"
  return "other"
}

export type CalendarFeed = {
  amounts: boolean
  locale: NotifyLocale
  /** When the current address was issued. */
  issuedAt: string
  lastFetchedAt: string | null
  lastClient: CalendarClient | null
}

type Row = typeof calendarFeeds.$inferSelect

const toFeed = (row: Row): CalendarFeed => ({
  amounts: row.amounts,
  locale: isLocale(row.locale) ? row.locale : "en",
  issuedAt: row.issuedAt,
  lastFetchedAt: row.lastFetchedAt,
  lastClient: row.lastClient
    ? (CLIENTS.find((c) => c === row.lastClient) ?? "other")
    : null,
})

/** The feeds, in the control database (they belong to a membership). */
export class CalendarFeeds {
  constructor(
    readonly db: ControlDb,
    readonly sqlite: Database.Database
  ) {}

  private row(userId: string, workspaceId: string): Row | undefined {
    return this.db
      .select()
      .from(calendarFeeds)
      .where(
        and(
          eq(calendarFeeds.userId, userId),
          eq(calendarFeeds.workspaceId, workspaceId)
        )
      )
      .get()
  }

  get(userId: string, workspaceId: string): CalendarFeed | null {
    const row = this.row(userId, workspaceId)
    return row ? toFeed(row) : null
  }

  list(userId: string): Map<string, CalendarFeed> {
    return new Map(
      this.db
        .select()
        .from(calendarFeeds)
        .where(eq(calendarFeeds.userId, userId))
        .all()
        .map((r) => [r.workspaceId, toFeed(r)])
    )
  }

  /** A new address; null when the person already has one there. */
  create(
    userId: string,
    workspaceId: string,
    options: { amounts: boolean; locale: NotifyLocale }
  ): string | null {
    const token = newToken()
    const inserted = this.db
      .insert(calendarFeeds)
      .values({ userId, workspaceId, hash: hashOf(token), ...options })
      .onConflictDoNothing()
      .run()
    return inserted.changes > 0 ? token : null
  }

  /** A new address in place of the old one, which stops working at once. */
  reissue(userId: string, workspaceId: string): string | null {
    const token = newToken()
    const now = new Date().toISOString()
    const updated = this.db
      .update(calendarFeeds)
      .set({
        hash: hashOf(token),
        issuedAt: now,
        updatedAt: now,
        lastFetchedAt: null,
        lastClient: null,
      })
      .where(
        and(
          eq(calendarFeeds.userId, userId),
          eq(calendarFeeds.workspaceId, workspaceId)
        )
      )
      .run()
    return updated.changes > 0 ? token : null
  }

  update(
    userId: string,
    workspaceId: string,
    patch: { amounts?: boolean; locale?: NotifyLocale }
  ): CalendarFeed | null {
    this.db
      .update(calendarFeeds)
      .set({ ...patch, updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(calendarFeeds.userId, userId),
          eq(calendarFeeds.workspaceId, workspaceId)
        )
      )
      .run()
    return this.get(userId, workspaceId)
  }

  remove(userId: string, workspaceId: string): boolean {
    return (
      this.db
        .delete(calendarFeeds)
        .where(
          and(
            eq(calendarFeeds.userId, userId),
            eq(calendarFeeds.workspaceId, workspaceId)
          )
        )
        .run().changes > 0
    )
  }

  /** Revoke every address of a person. */
  removeAll(userId: string) {
    this.db.delete(calendarFeeds).where(eq(calendarFeeds.userId, userId)).run()
  }

  /** The feed behind a token, if it exists. Access is the caller's to check. */
  open(token: string): Row | null {
    if (!CALENDAR_TOKEN.test(token)) return null
    return (
      this.db
        .select()
        .from(calendarFeeds)
        .where(eq(calendarFeeds.hash, hashOf(token)))
        .get() ?? null
    )
  }

  /**
   * When the calendar last said something different, to the second: the
   * moment its content first appeared. A change moves it at least one
   * second on, so If-Modified-Since never mistakes new content for old.
   */
  stamp(row: Row, fingerprint: string, now = new Date()): string {
    if (this.sqlite.inTransaction)
      throw new ConflictError("Another operation is in progress. Try again.")
    return this.sqlite
      .transaction(() => {
        const current = this.row(row.userId, row.workspaceId)
        if (!current) return now.toISOString()
        if (current.fingerprint === fingerprint && current.changedAt)
          return current.changedAt
        const previous = current.changedAt ? Date.parse(current.changedAt) : 0
        const at = new Date(
          Math.max(Math.floor(now.getTime() / 1000) * 1000, previous + 1000)
        ).toISOString()
        this.db
          .update(calendarFeeds)
          .set({ fingerprint, changedAt: at })
          .where(
            and(
              eq(calendarFeeds.userId, row.userId),
              eq(calendarFeeds.workspaceId, row.workspaceId)
            )
          )
          .run()
        return at
      })
      .immediate()
  }

  /** Who asked last; written at most once a minute per feed. */
  noteFetch(row: Row, client: CalendarClient, now = new Date()) {
    const last = row.lastFetchedAt ? Date.parse(row.lastFetchedAt) : 0
    if (now.getTime() - last < 60_000 && row.lastClient === client) return
    // Best-effort telemetry on a read-only feed: never fail a GET/304 if
    // another write holds the control database.
    if (this.sqlite.inTransaction) return
    try {
      this.db
        .update(calendarFeeds)
        .set({ lastFetchedAt: now.toISOString(), lastClient: client })
        .where(eq(calendarFeeds.hash, row.hash))
        .run()
    } catch (error) {
      logger.warn(
        { error: String(error) },
        "could not record calendar feed fetch"
      )
    }
  }
}

function newToken() {
  return `dcal_${randomBytes(32).toString("base64url")}`
}

/**
 * Whether calendar services on the internet can reach this server, from
 * its public address: Google, Outlook, Fastmail and iCloud fetch from
 * their own servers; a calendar on the device itself fetches from there.
 */
export function reachOf(baseUrl: string): {
  secure: boolean
  reach: "public" | "private" | "local"
} {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    return { secure: false, reach: "local" }
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase()
  const secure = url.protocol === "https:"
  // An IPv4 address written as IPv6 is that IPv4 address (URL turns
  // ::ffff:192.168.1.2 into ::ffff:c0a8:102).
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(host)
  if (mapped) {
    const [hi, lo] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)]
    const v4 = [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".")
    return reachOf(`${url.protocol}//${v4}`)
  }
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "::1" ||
    host === "::" ||
    host === "0.0.0.0" ||
    host.startsWith("127.")
  )
    return { secure, reach: "local" }
  const privateIp =
    (isIP(host) === 4 &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(
        host
      )) ||
    (isIP(host) === 6 && /^(f[cd]|fe[89ab])/i.test(host))
  const privateName =
    !isIP(host) &&
    (!host.includes(".") ||
      /\.(local|lan|home|internal|intranet|home\.arpa|corp|private)$/.test(
        host
      ))
  return { secure, reach: privateIp || privateName ? "private" : "public" }
}

export { etagMatches } from "./http"

type FeedDeps = {
  control: Control
  workspaces: Workspaces
  fx: FxService
  feeds: CalendarFeeds
  origin: string
  now?: () => Date
}

/** `GET|HEAD /api/public/calendar/<token>.ics` (Hono answers HEAD with the GET route). */
export function calendarFeedRoute(deps: FeedDeps) {
  const { control, workspaces, fx, feeds, origin } = deps
  // An address that keeps asking for feeds that do not exist is told to
  // wait (the lookup itself is one indexed read). Working feeds are limited
  // per feed only: Google fetches every feed on a server from a few shared
  // addresses, dead ones included.
  const misses = new AttemptWindow(30, 60_000)
  // Pre-DB cutoff for abusive flooding IPs, high enough that shared crawlers
  // (Google) with occasional dead feeds can still serve live ones.
  const missFlood = new AttemptWindow(120, 60_000)
  const perFeedMinute = new AttemptWindow(12, 60_000)
  const perFeedHour = new AttemptWindow(240, 60 * 60_000)
  const app = new Hono()

  const refuse = (c: Context, status: 404 | 429, wait?: number) => {
    c.header("cache-control", "no-store")
    c.header("x-robots-tag", "noindex, nofollow")
    if (wait) c.header("retry-after", String(wait))
    return c.json(
      {
        error:
          status === 404
            ? "This calendar link was turned off or replaced"
            : "Too many requests",
      },
      status
    )
  }

  app.get("/:file", (c) => {
    const ip = rateKey(clientIp(c))
    const flooded = missFlood.blocked(ip)
    if (flooded !== null) return refuse(c, 429, flooded)
    const file = c.req.param("file")
    const token = file.endsWith(".ics") ? file.slice(0, -4) : ""
    const row = feeds.open(token)
    // Unknown, replaced, turned off, or its person no longer reaches the
    // workspace: all look the same.
    const ledger =
      row &&
      control.isActive(row.userId) &&
      control.roleIn(row.workspaceId, row.userId)
        ? workspaces.find(row.workspaceId)
        : null
    // Membership was checked above: only the name is needed.
    const workspaceName = ledger ? control.workspaceName(ledger.id) : null
    if (!row || !ledger || workspaceName === null) {
      missFlood.hit(ip)
      const slow = misses.hit(ip)
      return slow !== null ? refuse(c, 429, slow) : refuse(c, 404)
    }
    const slow = perFeedMinute.hit(row.hash) ?? perFeedHour.hit(row.hash)
    if (slow !== null) return refuse(c, 429, slow)

    const view = ledgerReads(ledger, fx).view()
    const input: CalendarInput = {
      workspaceId: ledger.id,
      workspaceName,
      asOf: view.asOf,
      rows: view.rows,
      summaries: view.summaries,
      accounts: ledger.store.listAccounts(),
      services: ledger.store.listServices(),
      plans: ledger.store.listPlans(),
      locale: isLocale(row.locale) ? row.locale : "en",
      amounts: row.amounts,
      origin,
    }
    // What the calendar says, apart from when: it decides whether the
    // content changed. The ETag is of the exact bytes sent.
    const entries = calendarEntries(input)
    const fingerprint = sha256(
      renderCalendar(renewalCalendar(input, new Date(0), entries))
    )
    const now = deps.now?.() ?? new Date()
    const changedAt = feeds.stamp(row, fingerprint, now)
    const body = renderCalendar(renewalCalendar(input, changedAt, entries))
    const etag = `"${sha256(body, "base64url").slice(0, 32)}"`
    feeds.noteFetch(row, calendarClient(c.req.header("user-agent")), now)

    c.header("etag", etag)
    // Two changes within a second put the revision a second ahead of the
    // clock: the HTTP date never claims a time later than now (RFC 9110
    // §8.8.2.1), and such a revision is never "not modified since".
    const changed = Date.parse(changedAt)
    const ahead = changed > now.getTime()
    c.header(
      "last-modified",
      new Date(Math.min(changed, now.getTime())).toUTCString()
    )
    // Revalidate every time: a 304 is cheap, and settings or a revoked
    // address take effect on the next refresh.
    c.header("cache-control", "private, no-cache")
    c.header("x-robots-tag", "noindex, nofollow")
    const ifNoneMatch = c.req.header("if-none-match")
    const ifModifiedSince = c.req.header("if-modified-since")
    const notModified =
      ifNoneMatch !== undefined
        ? etagMatches(ifNoneMatch, etag)
        : ifModifiedSince !== undefined &&
          !ahead &&
          !Number.isNaN(Date.parse(ifModifiedSince)) &&
          changed <= Date.parse(ifModifiedSince)
    if (notModified) return c.body(null, 304)
    c.header("content-type", "text/calendar; charset=utf-8")
    c.header("content-disposition", 'inline; filename="dues-renewals.ics"')
    return c.body(body)
  })
  return app
}

function sha256(text: string, encoding: "hex" | "base64url" = "hex") {
  return createHash("sha256").update(text).digest(encoding)
}

/* ------------------------------ Management ------------------------------ */

export type CalendarChoice = {
  id: string
  name: string
  role: WorkspaceRole
  feed: CalendarFeed | null
}

const settingsInput = z
  .object({
    amounts: z.boolean(),
    locale: z.enum(NOTIFY_LOCALES),
  })
  .partial()
  .strict()

/**
 * The person's calendars: `/api/v1/me/calendar`. Session only (tokens
 * never reach /me). The address is in the answer to create and reissue
 * only; nothing can show it again.
 */
export function calendarApi(
  control: Control,
  feeds: CalendarFeeds | null,
  baseUrl: string
) {
  const api = new Hono<PeopleEnv>()
  const origin = new URL(baseUrl).origin
  const urlOf = (token: string) => `${origin}${CALENDAR_PATH}${token}.ics`

  api.use("*", async (c, next) => {
    if (c.get("token"))
      throw new HTTPException(403, { message: "Not available to tokens" })
    if (!feeds && c.req.method !== "GET")
      throw new HTTPException(409, {
        message: "Calendars are turned off on this server",
      })
    await next()
  })

  api.get("/", (c) => {
    if (!feeds) return c.json({ available: false as const })
    const userId = c.get("userId")
    const mine = feeds.list(userId)
    const choices: CalendarChoice[] = control
      .workspacesBriefOf(userId)
      .map((w) => ({
        id: w.id,
        name: w.name,
        role: w.role,
        feed: mine.get(w.id) ?? null,
      }))
    return c.json({
      available: true as const,
      host: new URL(baseUrl).host,
      ...reachOf(baseUrl),
      workspaces: choices,
    })
  })

  const workspaceParam = validate("param", z.object({ id: z.uuid() }))
  // Check again after the body arrives, under the same write lock so an
  // ended session cannot recreate a link while a separate CLI resets it.
  const change = <T>(
    c: Context<PeopleEnv>,
    id: string,
    write: (userId: string) => T
  ) =>
    control.ownTransaction(() => {
      const userId = c.get("userId")
      if (!control.isActive(userId))
        throw new HTTPException(403, { message: "Account is blocked" })
      const sessionId = c.get("sessionId")
      if (!sessionId || !control.sessionLive(sessionId, userId))
        throw new HTTPException(401, { message: "Signed out" })
      if (!control.roleIn(id, userId))
        throw new HTTPException(404, { message: "Workspace not found" })
      return write(userId)
    })

  api.post(
    "/:id",
    rateLimit(10, 60_000),
    workspaceParam,
    validate("json", settingsInput),
    (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      return change(c, id, (userId) => {
        const token = feeds!.create(userId, id, {
          // Off unless asked: the text goes to a third-party calendar.
          amounts: body.amounts ?? false,
          locale: body.locale ?? "en",
        })
        // A second click must not silently kill the address just shown.
        if (!token)
          throw new HTTPException(409, {
            message: "This workspace already has a calendar link: reissue it",
          })
        return c.json({ url: urlOf(token), feed: feeds!.get(userId, id) }, 201)
      })
    }
  )

  api.post("/:id/reissue", rateLimit(10, 60_000), workspaceParam, (c) => {
    const { id } = c.req.valid("param")
    return change(c, id, (userId) => {
      const token = feeds!.reissue(userId, id)
      if (!token)
        throw new HTTPException(404, { message: "No calendar link to reissue" })
      return c.json({ url: urlOf(token), feed: feeds!.get(userId, id) })
    })
  })

  api.patch("/:id", workspaceParam, validate("json", settingsInput), (c) => {
    const { id } = c.req.valid("param")
    return change(c, id, (userId) => {
      const feed = feeds!.update(userId, id, c.req.valid("json"))
      if (!feed) throw new HTTPException(404, { message: "No calendar link" })
      return c.json(feed)
    })
  })

  api.delete("/:id", workspaceParam, (c) => {
    const { id } = c.req.valid("param")
    return change(c, id, (userId) => {
      if (!feeds!.remove(userId, id))
        throw new HTTPException(404, { message: "No calendar link" })
      return c.body(null, 204)
    })
  })

  return api
}
