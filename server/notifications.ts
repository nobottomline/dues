import { isLocale } from "../shared/locales"
import { randomUUID } from "node:crypto"
import type Database from "better-sqlite3"
import { and, eq, inArray, lt, ne } from "drizzle-orm"
import {
  digestFor,
  remindersFor,
  testDigest,
  type DigestGroup,
  type LeadDays,
  type NotifyLocale,
} from "../shared/notify"
import { today } from "../shared/dates"
import { parseClientHints, parseDevice, type Device } from "../shared/devices"
import { liveSession } from "./auth"
import type { Control } from "./control"
import type { ControlDb } from "./db/client"
import { NotFoundError } from "./store"
import {
  memberships,
  notificationChannels,
  notificationLog,
  notificationPrefs,
  notificationWorkspaces,
  pushDevices,
  type WorkspaceRole,
} from "./db/control-schema"
import type { FxService } from "./fx/sync"
import { logger } from "./logger"
import {
  sendPush,
  type PushMessage,
  type PushResult,
  type PushSender,
  type Subscription,
  type Vapid,
} from "./push"
import { digestMessage, testMessage } from "./channels/message"
import type { ChannelMessage } from "./channels/format"
import {
  sendToChannel,
  type ChannelResult,
  type OpenChannel,
} from "./channels/send"
import type { Channels } from "./channels/store"
import type { Outbound } from "./outbound"
import { ledgerReads } from "./ledger-reads"
import { buildLedgerView, type LedgerView } from "./views"
import type { Workspaces } from "./workspaces"

/** The session a request came with ended before its change was saved. */
export class SignedOutError extends Error {}

export type NotificationPrefs = {
  leadDays: LeadDays
  onTheDay: boolean
  overdue: boolean
  hour: number
  timeZone: string
  timeZoneAuto: boolean
  locale: NotifyLocale
  details: boolean
}

export const MAX_PUSH_DEVICES = 20

export type PushDevice = {
  id: string
  device: Device
  createdAt: string
  lastSuccessAt: string | null
  lastFailureAt: string | null
  lastError: string | null
  failures: number
}

export type WorkspaceChoice = {
  id: string
  name: string
  role: WorkspaceRole
  enabled: boolean
}

const workspaceRemindersEnabled = (
  role: WorkspaceRole,
  choice: boolean | null | undefined
) => choice ?? role !== "viewer"

const DEFAULTS: NotificationPrefs = {
  leadDays: 3,
  onTheDay: true,
  overdue: true,
  hour: 9,
  timeZone: "UTC",
  timeZoneAuto: true,
  locale: "en",
  details: true,
}

/**
 * A digest missed at its hour (the server was down) still goes out this
 * long after it, and not later: it never arrives at a time nobody chose.
 */
const CATCH_UP_HOURS = 3
/** How often the scheduler looks for people whose hour has come. */
const TICK_MS = 5 * 60 * 1000
/** A digest that failed everywhere is retried after this long, doubling. */
const RETRY_MS = 10 * 60 * 1000
/** A device that kept failing this many times in a row, for a week, is dropped. */
const DROP_AFTER_FAILURES = 10
const DROP_AFTER_MS = 7 * 24 * 60 * 60 * 1000
const LOG_DAYS = 120

/**
 * Who gets reminded, on which devices, and what was already said. Lives in
 * the control database: it belongs to a person, not to a ledger, and a
 * viewer can turn it on without writing to the workspace.
 */
export class Notifications {
  constructor(
    readonly db: ControlDb,
    readonly sqlite: Database.Database
  ) {}

  prefs(userId: string): NotificationPrefs {
    const row = this.db
      .select()
      .from(notificationPrefs)
      .where(eq(notificationPrefs.userId, userId))
      .get()
    if (!row) return { ...DEFAULTS }
    return {
      leadDays: row.leadDays as LeadDays,
      onTheDay: row.onTheDay,
      overdue: row.overdue,
      hour: row.hour,
      timeZone: row.timeZone,
      timeZoneAuto: row.timeZoneAuto,
      locale: isLocale(row.locale) ? row.locale : "en",
      details: row.details,
    }
  }

  setPrefs(userId: string, patch: Partial<NotificationPrefs>) {
    const next = { ...this.prefs(userId), ...patch }
    const now = new Date().toISOString()
    this.db
      .insert(notificationPrefs)
      .values({ userId, ...next })
      .onConflictDoUpdate({
        target: notificationPrefs.userId,
        // The day of the last digest stays: a new hour never makes a
        // second one today.
        set: { ...next, updatedAt: now },
      })
      .run()
    return next
  }

  lastDigestOn(userId: string): string | null {
    return (
      this.db
        .select({ on: notificationPrefs.lastDigestOn })
        .from(notificationPrefs)
        .where(eq(notificationPrefs.userId, userId))
        .get()?.on ?? null
    )
  }

  markDigest(userId: string, day: string) {
    this.db
      .insert(notificationPrefs)
      .values({ userId, ...DEFAULTS, lastDigestOn: day })
      .onConflictDoUpdate({
        target: notificationPrefs.userId,
        set: { lastDigestOn: day },
      })
      .run()
  }

  /** Workspaces the person reaches, with whether they hear about each. */
  workspaceChoices(control: Control, userId: string): WorkspaceChoice[] {
    const chosen = new Map(
      this.db
        .select()
        .from(notificationWorkspaces)
        .where(eq(notificationWorkspaces.userId, userId))
        .all()
        .map((r) => [r.workspaceId, r.enabled])
    )
    return control.workspacesBriefOf(userId).map((w) => ({
      id: w.id,
      name: w.name,
      role: w.role,
      enabled: workspaceRemindersEnabled(w.role, chosen.get(w.id)),
    }))
  }

  /** Check current membership and choice without listing other workspaces. */
  hearsAboutWorkspace(userId: string, workspaceId: string) {
    const current = this.db
      .select({
        role: memberships.role,
        enabled: notificationWorkspaces.enabled,
      })
      .from(memberships)
      .leftJoin(
        notificationWorkspaces,
        and(
          eq(notificationWorkspaces.userId, memberships.userId),
          eq(notificationWorkspaces.workspaceId, memberships.workspaceId)
        )
      )
      .where(
        and(
          eq(memberships.userId, userId),
          eq(memberships.workspaceId, workspaceId)
        )
      )
      .get()
    return !!current && workspaceRemindersEnabled(current.role, current.enabled)
  }

  setWorkspace(userId: string, workspaceId: string, enabled: boolean) {
    this.db
      .insert(notificationWorkspaces)
      .values({ userId, workspaceId, enabled })
      .onConflictDoUpdate({
        target: [
          notificationWorkspaces.userId,
          notificationWorkspaces.workspaceId,
        ],
        set: { enabled, updatedAt: new Date().toISOString() },
      })
      .run()
  }

  /* ------------------------------ Devices ------------------------------- */

  devices(userId: string): PushDevice[] {
    const rows = this.db
      .select({
        id: pushDevices.id,
        userAgent: pushDevices.userAgent,
        client: pushDevices.client,
        createdAt: pushDevices.createdAt,
        lastSuccessAt: pushDevices.lastSuccessAt,
        lastFailureAt: pushDevices.lastFailureAt,
        lastError: pushDevices.lastError,
        failures: pushDevices.failures,
      })
      .from(pushDevices)
      .where(eq(pushDevices.userId, userId))
      .orderBy(pushDevices.createdAt)
      .all()
    return rows.map(({ userAgent, client, ...rest }) => ({
      ...rest,
      device: parseDevice(userAgent, parseClientHints(client)),
    }))
  }

  /**
   * Turns a browser on for this person (or refreshes it: browsers can hand
   * out new keys). A browser belongs to one person at a time: whoever turns
   * it on last owns it.
   */
  saveDevice(input: {
    userId: string
    sessionId: string | null
    subscription: Subscription
    userAgent: string | null
    client: string | null
  }): string | null {
    const { subscription: sub } = input
    return this.sqlite
      .transaction(() => {
        this.assertSignedIn(input.userId, input.sessionId)
        const existing = this.db
          .select({ id: pushDevices.id, userId: pushDevices.userId })
          .from(pushDevices)
          .where(eq(pushDevices.endpoint, sub.endpoint))
          .get()
        if (existing?.userId === input.userId) {
          this.db
            .update(pushDevices)
            .set({
              sessionId: input.sessionId,
              p256dh: sub.p256dh,
              auth: sub.auth,
              userAgent: input.userAgent,
              client: input.client,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(pushDevices.id, existing.id))
            .run()
          return existing.id
        }
        const full = this.db
          .select({ id: pushDevices.id })
          .from(pushDevices)
          .where(eq(pushDevices.userId, input.userId))
          .limit(1)
          .offset(MAX_PUSH_DEVICES - 1)
          .get()
        if (full) return null

        // Check capacity before taking the endpoint from its previous owner.
        const id = randomUUID()
        if (existing)
          this.db
            .delete(pushDevices)
            .where(eq(pushDevices.id, existing.id))
            .run()
        this.db
          .insert(pushDevices)
          .values({
            id,
            userId: input.userId,
            sessionId: input.sessionId,
            endpoint: sub.endpoint,
            p256dh: sub.p256dh,
            auth: sub.auth,
            userAgent: input.userAgent,
            client: input.client,
          })
          .run()
        return id
      })
      .immediate()
  }

  /**
   * The session turning a browser on must still be live when the browser
   * is saved: one signed out, expired, or swept by securing the account
   * while its request was on the way would leave a device that no ending
   * session removes.
   */
  private assertSignedIn(userId: string, sessionId: string | null) {
    if (sessionId === null) return
    if (!liveSession(this.sqlite, userId, { session: sessionId }))
      throw new SignedOutError("Not signed in")
  }

  /** New keys or address for a device that is on, and the session now using it. */
  updateDevice(
    id: string,
    input: {
      userId: string
      sessionId: string | null
      subscription: Subscription
      userAgent: string | null
      client: string | null
    }
  ): string | null {
    const { subscription: sub } = input
    const update = this.sqlite.transaction(() => {
      this.assertSignedIn(input.userId, input.sessionId)
      const holder = this.db
        .select({ id: pushDevices.id, userId: pushDevices.userId })
        .from(pushDevices)
        .where(
          and(eq(pushDevices.endpoint, sub.endpoint), ne(pushDevices.id, id))
        )
        .get()
      // Someone else turned this browser on since: theirs now.
      if (holder && holder.userId !== input.userId) return null
      const own = this.hasDevice(input.userId, id)
      // Turned off since it was looked up (signed out, or the account was
      // secured): it stays off, and the app forgets it, unless this
      // browser is still on under another row of this person's. Only a
      // direct call can get here: the route looks the row up in this same
      // write.
      if (!own && !holder)
        throw new NotFoundError("Reminders were turned off for this device")
      const target = own ? id : holder!.id
      if (own && holder)
        this.db.delete(pushDevices).where(eq(pushDevices.id, holder.id)).run()
      this.db
        .update(pushDevices)
        .set({
          sessionId: input.sessionId,
          endpoint: sub.endpoint,
          p256dh: sub.p256dh,
          auth: sub.auth,
          userAgent: input.userAgent,
          client: input.client,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(pushDevices.id, target))
        .run()
      return target
    })
    return update.immediate()
  }

  hasDevice(userId: string, id: string) {
    return !!this.db
      .select({ id: pushDevices.id })
      .from(pushDevices)
      .where(and(eq(pushDevices.userId, userId), eq(pushDevices.id, id)))
      .get()
  }

  /** The device this browser is, by its push address (never shown in the API). */
  deviceByEndpoint(userId: string, endpoint: string): string | null {
    return (
      this.db
        .select({ id: pushDevices.id })
        .from(pushDevices)
        .where(
          and(
            eq(pushDevices.userId, userId),
            eq(pushDevices.endpoint, endpoint)
          )
        )
        .get()?.id ?? null
    )
  }

  removeDevice(userId: string, id: string): boolean {
    return (
      this.db
        .delete(pushDevices)
        .where(and(eq(pushDevices.userId, userId), eq(pushDevices.id, id)))
        .run().changes > 0
    )
  }

  /** Everything about a person, when their account is deleted. */
  forget(userId: string) {
    for (const table of [
      pushDevices,
      notificationPrefs,
      notificationWorkspaces,
      notificationLog,
      notificationChannels,
    ])
      this.db.delete(table).where(eq(table.userId, userId)).run()
  }

  private pushSubscriptions(userId: string, id?: string) {
    return this.db
      .select({
        id: pushDevices.id,
        endpoint: pushDevices.endpoint,
        p256dh: pushDevices.p256dh,
        auth: pushDevices.auth,
        lastSuccessAt: pushDevices.lastSuccessAt,
        failures: pushDevices.failures,
      })
      .from(pushDevices)
      .where(
        and(
          eq(pushDevices.userId, userId),
          id === undefined ? undefined : eq(pushDevices.id, id)
        )
      )
  }

  subscriptionsOf(userId: string) {
    return this.pushSubscriptions(userId).all()
  }

  subscription(userId: string, id: string) {
    return this.pushSubscriptions(userId, id).get() ?? null
  }

  /** Records how a delivery went; a device that is gone, or kept failing, is dropped. */
  noteResult(
    device: {
      id: string
      endpoint: string
      p256dh: string
      auth: string
      lastSuccessAt: string | null
      failures: number
    },
    result: PushResult,
    now = new Date()
  ) {
    const at = now.toISOString()
    // Only the subscription this went to: the browser may have moved the
    // device to a new one meanwhile.
    const sent = and(
      eq(pushDevices.id, device.id),
      eq(pushDevices.endpoint, device.endpoint),
      eq(pushDevices.p256dh, device.p256dh),
      eq(pushDevices.auth, device.auth)
    )
    if (result.ok) {
      this.db
        .update(pushDevices)
        .set({ lastSuccessAt: at, failures: 0, lastError: null })
        .where(sent)
        .run()
      return
    }
    const failures = device.failures + 1
    const lastGood = device.lastSuccessAt
      ? new Date(device.lastSuccessAt).getTime()
      : 0
    if (
      result.gone ||
      (failures >= DROP_AFTER_FAILURES &&
        now.getTime() - lastGood > DROP_AFTER_MS)
    ) {
      this.db.delete(pushDevices).where(sent).run()
      return
    }
    this.db
      .update(pushDevices)
      .set({
        failures,
        lastFailureAt: at,
        lastError: result.error.slice(0, 300),
      })
      .where(sent)
      .run()
  }

  /** People with at least one device: the only ones the scheduler looks at. */
  peopleWithDevices(): string[] {
    return (
      this.sqlite
        .prepare("select distinct user_id as id from push_devices")
        .all() as { id: string }[]
    ).map((r) => r.id)
  }

  /* -------------------------------- Log --------------------------------- */

  sentKeys(userId: string, workspaceId: string, keys: string[]): Set<string> {
    if (keys.length === 0) return new Set()
    return new Set(
      this.db
        .select({ key: notificationLog.key })
        .from(notificationLog)
        .where(
          and(
            eq(notificationLog.userId, userId),
            eq(notificationLog.workspaceId, workspaceId),
            inArray(notificationLog.key, keys)
          )
        )
        .all()
        .map((r) => r.key)
    )
  }

  logSent(userId: string, groups: DigestGroup[], at: string) {
    this.sqlite
      .transaction(() => {
        for (const g of groups)
          for (const r of g.reminders)
            this.db
              .insert(notificationLog)
              .values({
                userId,
                workspaceId: g.workspaceId,
                key: r.key,
                sentAt: at,
              })
              .onConflictDoNothing()
              .run()
      })
      .immediate()
  }

  /**
   * A digest that went out: what it said, and that today is done, at once
   * (one without the other would say things twice, or never). Waits briefly
   * if another request currently holds a transaction on the control connection
   * so this never joins it as a savepoint.
   */
  async recordDigest(
    userId: string,
    groups: DigestGroup[],
    day: string,
    at: string
  ) {
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!this.sqlite.inTransaction) {
        this.sqlite
          .transaction(() => {
            this.logSent(userId, groups, at)
            this.markDigest(userId, day)
          })
          .immediate()
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error("Control database stayed in a transaction")
  }

  prune(now = new Date()) {
    const before = new Date(now.getTime() - LOG_DAYS * 86_400_000).toISOString()
    this.db
      .delete(notificationLog)
      .where(lt(notificationLog.sentAt, before))
      .run()
  }
}

/** Reads the local calendar day and hour of an instant in a time zone. */
function localClock(
  timeZone: string
): (at: Date) => { day: string; hour: number } {
  let format: Intl.DateTimeFormat
  try {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
  } catch {
    return localClock("UTC")
  }
  return (at) => {
    const parts = format.formatToParts(at)
    const get = (type: string) =>
      parts.find((p) => p.type === type)?.value ?? ""
    return {
      day: `${get("year")}-${get("month")}-${get("day")}`,
      hour: Number(get("hour")),
    }
  }
}

const HOUR_MS = 60 * 60 * 1000
const QUARTER_MS = HOUR_MS / 4

/**
 * The digest due at `now`, or null outside its window: from the person's
 * hour for CATCH_UP_HOURS on their clock (a daylight saving change moves it
 * with the clock), never past their midnight. `day` is their local day;
 * `start` is the first moment of that day at or after the hour, so a
 * digest caught up late still reads the ledgers as they were then, even
 * where a workspace's day has turned.
 */
export function digestSlot(
  now: Date,
  prefs: Pick<NotificationPrefs, "hour" | "timeZone">
): { day: string; start: Date } | null {
  const clock = localClock(prefs.timeZone)
  const local = clock(now)
  const late = local.hour - prefs.hour
  if (late < 0 || late >= CATCH_UP_HOURS) return null
  // Counting back on the clock is not enough: the clock may have skipped
  // or repeated time since, and may even pass the hour twice. Every zone's
  // offset is a whole number of quarter hours and changes on a quarter
  // hour, so the clock first reaches the hour on a quarter hour in UTC.
  // It did so less than late + 3 hours ago: an hour of clock time, plus a
  // repeated stretch of two hours at most (Antarctica/Troll).
  const reached = (at: number) => {
    const then = clock(new Date(at))
    return then.day === local.day && then.hour >= prefs.hour
  }
  const from = now.getTime() - (late + 3) * HOUR_MS
  for (
    let at = Math.ceil(from / QUARTER_MS) * QUARTER_MS;
    at <= now.getTime();
    at += QUARTER_MS
  )
    if (reached(at)) return { day: local.day, start: new Date(at) }
  return { day: local.day, start: now }
}

/** How many people's digests (or owed retries) are sent at once. */
const AT_ONCE = 4
const PUSHES_AT_ONCE = 4
/** A channel that missed a digest others took is tried this often at most. */
const CHANNEL_ATTEMPTS = 8
const MAX_RETRY_MS = 4 * 60 * 60 * 1000

/** A digest one channel still owes, kept as reminder keys, not words. */
type Owed = {
  userId: string
  revision: number
  day: string
  /** When the digest's hour began: what is due is read as of then. */
  start: Date
  /** `workspaceId\nkey` of each reminder it missed. */
  keys: Set<string>
  attempts: number
  delay: number
  at: number
}

export type ChannelSender = (
  out: Outbound,
  channel: OpenChannel,
  message: ChannelMessage,
  now: Date
) => Promise<ChannelResult>

/** How a digest went everywhere it was sent. */
type Outcome = {
  delivered: boolean
  /**
   * Channels that may take it later (failed for a passing reason, or
   * asked to wait), with when they said they may (0: no word).
   */
  missed: { id: string; revision: number; at: number; waiting: boolean }[]
  /** A target failed for a passing reason when tried (not just waiting). */
  transient: boolean
  /** A push device failed for a reason that may pass. */
  pushFailed: boolean
}

/** Runs `work` for each item, `limit` at a time. */
async function inTurns<T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>
) {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift())
        await work(item)
    })
  )
}

const ownedKey = (workspaceId: string, key: string) => `${workspaceId}\n${key}`

/**
 * Sends each person one digest a day with what is due, to every device
 * they turned on and every channel they added. It recomputes from the
 * ledgers every time instead of queueing events, so a restart, a late
 * payment or a changed setting needs no bookkeeping: what is due now is
 * what gets said, once.
 */
export class Notifier {
  private timer: NodeJS.Timeout | null = null
  private first: NodeJS.Timeout | null = null
  private running: Promise<void> | null = null
  /** People whose digest failed everywhere: not before this time. */
  private retry = new Map<string, { at: number; delay: number }>()
  /**
   * People whose every target refused today's digest for good: the day,
   * and which targets those were. A changed target (a fixed token, a new
   * channel or device) is worth another try the same day.
   */
  private refused = new Map<string, { day: string; targets: string }>()
  /** Channels that refused today's digest for good: `revision day`. */
  private refusedBy = new Map<string, string>()
  /**
   * Channels that missed a digest another target took. Only the keys are
   * kept: a retry says what is still due, in the person's current
   * settings, from the workspaces they still reach.
   */
  private owed = new Map<string, Owed>()
  /** Channels that asked to wait (Retry-After), per revision. */
  private wait = new Map<string, { until: number; revision: number }>()

  constructor(
    private readonly deps: {
      notifications: Notifications
      control: Control
      workspaces: Workspaces
      fx: FxService
      /** Web Push keys; null when push is off (DUES_PUSH=0). */
      vapid: Vapid | null
      /** Channels, and how to reach them; null when channels are off. */
      channels: { store: Channels; outbound: Outbound } | null
      /** The server's public origin; taps open pages there. */
      origin: string
      send?: PushSender
      sendChannel?: ChannelSender
      now?: () => Date
    }
  ) {}

  private get send() {
    return this.deps.send ?? sendPush
  }
  private get sendChannel() {
    return this.deps.sendChannel ?? sendToChannel
  }
  private now() {
    return this.deps.now?.() ?? new Date()
  }

  start() {
    const run = () => void this.tick()
    this.first = setTimeout(run, 20_000)
    this.first.unref()
    this.timer = setInterval(run, TICK_MS)
    this.timer.unref()
  }

  /** No further passes; resolves once any pass already running has settled. */
  stop(): Promise<void> {
    if (this.first) clearTimeout(this.first)
    if (this.timer) clearInterval(this.timer)
    this.first = null
    this.timer = null
    return this.running ?? Promise.resolve()
  }

  /** One pass over everyone with somewhere to send. Never runs twice at once. */
  tick(): Promise<void> {
    this.running ??= this.pass()
      .catch((error) =>
        logger.warn({ error: String(error) }, "notification pass failed")
      )
      .finally(() => (this.running = null))
    return this.running
  }

  /** Everyone with a push device or a working channel. */
  private people(): string[] {
    const { notifications, vapid, channels } = this.deps
    const people = new Set<string>()
    if (vapid)
      for (const id of notifications.peopleWithDevices()) people.add(id)
    if (channels)
      for (const id of channels.store.peopleWithChannels()) people.add(id)
    return [...people]
  }

  private async pass() {
    const { notifications, control } = this.deps
    const now = this.now()
    this.forgetStale(now.getTime())
    const views = new Map<string, LedgerView | null>()
    const due = this.people().filter((userId) => {
      const wait = this.retry.get(userId)
      if (wait && wait.at > now.getTime()) return false
      return control.isActive(userId)
    })
    // A few people at a time: one slow channel must not hold up everyone.
    await inTurns(due, AT_ONCE, async (userId) => {
      const prefs = notifications.prefs(userId)
      const slot = digestSlot(this.now(), prefs)
      if (!slot) return
      // Also after a move to a zone behind: there it may still be the day
      // already covered.
      const last = notifications.lastDigestOn(userId)
      if (last && last >= slot.day) return
      const refused = this.refused.get(userId)
      if (
        refused?.day === slot.day &&
        refused.targets === this.targetsOf(userId)
      )
        return
      try {
        await this.digest(userId, prefs, slot, views)
      } catch (error) {
        logger.warn(
          { error: String(error) },
          "could not prepare a notification digest"
        )
      }
    })
    await this.settleOwed()
    notifications.prune(now)
  }

  /** Retry state of people and channels long gone. */
  private forgetStale(now: number) {
    const day = 24 * 60 * 60 * 1000
    for (const [id, w] of this.wait) if (w.until <= now) this.wait.delete(id)
    for (const [id, r] of this.retry)
      if (r.at < now - day) this.retry.delete(id)
    // Days are local, so anything older than two UTC days is surely past.
    const old = new Date(now - 2 * day).toISOString().slice(0, 10)
    for (const [id, r] of this.refused) if (r.day < old) this.refused.delete(id)
    for (const [id, r] of this.refusedBy)
      if (r.slice(r.indexOf(" ") + 1) < old) this.refusedBy.delete(id)
  }

  /** The person's targets as they are now, to notice a change. */
  private targetsOf(userId: string) {
    const { notifications, vapid, channels } = this.deps
    return [
      ...(vapid ? notifications.subscriptionsOf(userId) : []).map(
        (d) => `d:${d.id}:${d.endpoint.length}:${d.p256dh.slice(0, 8)}`
      ),
      ...(channels ? channels.store.active(userId) : []).map(
        (c) => `c:${c.id}:${c.revision}`
      ),
    ]
      .sort()
      .join(",")
  }

  /**
   * What the person should hear about now, by workspace. `fresh` leaves
   * out what was already said; retries of a channel ask for everything due
   * and keep only what that channel missed.
   */
  private collect(
    userId: string,
    prefs: NotificationPrefs,
    slot: { day: string; start: Date },
    views: Map<string, LedgerView | null>,
    fresh: boolean
  ) {
    const { notifications, control, workspaces, fx } = this.deps
    const groups: DigestGroup[] = []
    const asOf = new Map<string, string>()
    for (const choice of notifications.workspaceChoices(control, userId)) {
      if (!choice.enabled) continue
      const ledger = workspaces.find(choice.id)
      if (!ledger) continue
      // Built once per pass for each workspace day: people whose hours
      // began on different days there read it as of their own.
      const zone = ledger.store.getSettings().timeZone
      const on = today(zone, slot.start)
      const key = `${choice.id}:${on}`
      if (!views.has(key))
        views.set(
          key,
          // Today's view is the one the app keeps cached until the ledger
          // changes; only a slot that began on another day builds its own.
          on === today(zone)
            ? ledgerReads(ledger, fx).view()
            : buildLedgerView(ledger.store, fx, on)
        )
      const view = views.get(key)!
      if (!view) continue
      asOf.set(choice.id, view.asOf)
      const due = remindersFor({
        debits: ledger.spending.repeatingDebits(),
        asOf: view.asOf,
        summaries: view.summaries,
        accounts: ledger.store.listAccounts(),
        services: ledger.store.listServices(),
        prefs,
      })
      const sent = fresh
        ? notifications.sentKeys(
            userId,
            choice.id,
            due.map((r) => r.key)
          )
        : new Set<string>()
      const left = due.filter((r) => !sent.has(r.key))
      if (left.length)
        groups.push({
          workspaceId: choice.id,
          workspaceName: choice.name,
          reminders: left,
        })
    }
    return { groups, asOf: (id: string) => asOf.get(id)! }
  }

  private messages(
    groups: DigestGroup[],
    asOf: (id: string) => string,
    prefs: NotificationPrefs,
    day: string
  ) {
    const digest = digestFor({
      groups,
      asOf,
      locale: prefs.locale,
      details: prefs.details,
    })
    if (!digest) return null
    const push: PushMessage = {
      title: digest.title,
      body: digest.body,
      url: new URL(digest.url, this.deps.origin).href,
      tag: `dues-digest-${day}`,
      lang: prefs.locale,
    }
    const channel = digestMessage({
      groups,
      asOf,
      digest,
      locale: prefs.locale,
      details: prefs.details,
      day,
      origin: this.deps.origin,
      now: this.now(),
    })
    return { push, channel }
  }

  private async digest(
    userId: string,
    prefs: NotificationPrefs,
    slot: { day: string; start: Date },
    views: Map<string, LedgerView | null>
  ) {
    const { day } = slot
    const { notifications, control } = this.deps
    const { groups, asOf } = this.collect(userId, prefs, slot, views, true)
    const messages = this.messages(groups, asOf, prefs, day)
    // Nothing due yet: look again on the next pass. Something recorded
    // while the window is open still gets its reminder today.
    if (!messages) return
    // A prepared digest may outlive its window, access or privacy settings.
    // Check the snapshot again before each queued push starts.
    let stillCurrent = true
    const canSend = () => {
      if (!stillCurrent) return false
      const current = notifications.prefs(userId)
      stillCurrent =
        digestSlot(this.now(), current)?.day === day &&
        control.isActive(userId) &&
        (!prefs.details || current.details) &&
        groups.every(({ workspaceId }) =>
          notifications.hearsAboutWorkspace(userId, workspaceId)
        )
      return stillCurrent
    }
    if (!canSend()) return
    // The targets this digest went to, as they were (one changed while it
    // was on its way is worth another try).
    const targets = this.targetsOf(userId)
    const outcome = await this.deliver(userId, messages, canSend)
    const now = this.now().getTime()
    if (outcome.delivered) {
      await notifications.recordDigest(
        userId,
        groups,
        day,
        this.now().toISOString()
      )
      this.retry.delete(userId)
      // Channels that could not take it now get it later today.
      const keys = new Set(
        groups.flatMap((g) =>
          g.reminders.map((r) => ownedKey(g.workspaceId, r.key))
        )
      )
      for (const missed of outcome.missed)
        this.owed.set(missed.id, {
          userId,
          revision: missed.revision,
          day,
          start: slot.start,
          keys,
          attempts: 0,
          delay: RETRY_MS,
          // A channel that was only waiting is tried when its wait ends;
          // one that failed, after the backoff (or its longer wait).
          at: missed.waiting
            ? Math.max(missed.at, now)
            : Math.max(now + RETRY_MS, missed.at),
        })
      return
    }
    // The queue stopped on stale content, not on a refusal. Rebuild the
    // digest next pass if it is still due.
    if (!stillCurrent) {
      this.retry.delete(userId)
      return
    }
    // Refused everywhere for good: nothing will change today without the
    // person, who sees why in the settings.
    if (!outcome.transient && outcome.missed.length === 0) {
      this.refused.set(userId, { day, targets })
      this.retry.delete(userId)
      return
    }
    // The backoff grows with real attempts; when every target only asked
    // to wait, the next try is when the first of them said.
    const previous = this.retry.get(userId)?.delay ?? RETRY_MS / 2
    // The earliest target that may take it: one that failed now after the
    // backoff (or its Retry-After, if longer), one that was only waiting
    // when its wait ends.
    const delay = outcome.transient
      ? Math.min(previous * 2, MAX_RETRY_MS)
      : previous
    const ready = outcome.missed.map((m) =>
      m.waiting ? Math.max(m.at, now) : Math.max(now + delay, m.at)
    )
    // A waiting channel that is ready sooner brings the next pass forward
    // for everyone: one early try for the others, then each answers anew.
    if (outcome.pushFailed) ready.push(now + delay)
    this.retry.set(userId, { at: Math.min(...ready), delay })
  }

  /**
   * Sends to every device and channel of the person, with bounded push
   * concurrency even for people who already have more than the cap. Delivered
   * when any of them took it; channels that failed for a reason that may
   * pass are listed, with when they may be tried again.
   */
  private async deliver(
    userId: string,
    messages: { push: PushMessage; channel: ChannelMessage },
    canSend: () => boolean
  ): Promise<Outcome> {
    const { notifications, vapid, channels } = this.deps
    const devices = vapid ? notifications.subscriptionsOf(userId) : []
    const targets = channels ? channels.store.active(userId) : []
    const missed: Outcome["missed"] = []
    let transient = false
    let pushFailed = false
    let pushed = false
    const pushes = inTurns(devices, PUSHES_AT_ONCE, async ({ id }) => {
      // A queued device may have been removed, moved or refreshed while
      // another device was sending. Read the current subscription by owner.
      const device = notifications.subscription(userId, id)
      if (!device || !canSend()) return
      const result = await this.send(vapid!, device, messages.push, {
        topic: "digest",
      }).catch((error): PushResult => ({
        ok: false,
        gone: false,
        error: String(error),
      }))
      notifications.noteResult(device, result, this.now())
      if (!result.ok) {
        if (!result.gone) transient = pushFailed = true
        logger.info(
          { device: device.id, gone: result.gone, error: result.error },
          "push not delivered"
        )
      }
      if (result.ok) pushed = true
    })
    const today = messages.channel.day
    const sends = targets.map(async ({ id, revision }) => {
      // Refused this digest for good already today: not asked again.
      if (this.refusedBy.get(id) === `${revision} ${today}`) return false
      const result = await this.toChannel(
        userId,
        id,
        revision,
        messages.channel
      )
      const now = this.now().getTime()
      if (result === "waiting") {
        // Owed to the channel as it is now (it may have been changed).
        const current = channels!.store.revisionOf(userId, id) ?? revision
        missed.push({
          id,
          revision: current,
          at: this.waitUntil(id, current),
          waiting: true,
        })
        return false
      }
      // Changed while this was on its way (a fixed address, a new
      // token): whatever the old one answered, the new one is owed it,
      // with nothing held against it.
      const current = channels!.store.revisionOf(userId, id)
      if (!result.ok && current !== null && current !== revision) {
        missed.push({ id, revision: current, at: 0, waiting: true })
        return false
      }
      if (!result.ok && result.permanent)
        this.refusedBy.set(id, `${revision} ${today}`)
      if (!result.ok && !result.permanent) {
        transient = true
        missed.push({
          id,
          revision,
          at: result.retryAfterMs ? now + result.retryAfterMs : 0,
          waiting: false,
        })
      }
      return result.ok
    })
    const [, results] = await Promise.all([pushes, Promise.all(sends)])
    return {
      delivered: pushed || results.some(Boolean),
      missed,
      transient,
      pushFailed,
    }
  }

  /** Until when a channel asked to wait (0: it did not). */
  private waitUntil(channelId: string, revision: number) {
    const w = this.wait.get(channelId)
    return w && w.revision === revision ? w.until : 0
  }

  /**
   * One message to one channel at a revision; records the outcome there.
   * A channel that asked to wait is not contacted ("waiting").
   */
  private async toChannel(
    userId: string,
    id: string,
    revision: number,
    message: ChannelMessage
  ): Promise<ChannelResult | "waiting"> {
    const channels = this.deps.channels!
    if (this.waitUntil(id, revision) > this.now().getTime()) return "waiting"
    this.wait.delete(id)
    const opened = channels.store.open(userId, id)
    if ("error" in opened) {
      if (opened.error === "missing")
        return { ok: false, permanent: true, error: { code: "not_found" } }
      if (opened.revision)
        channels.store.noteResult(
          id,
          opened.revision,
          { ok: false, permanent: true, error: { code: "secrets_unreadable" } },
          this.now()
        )
      return {
        ok: false,
        permanent: true,
        error: { code: "secrets_unreadable" },
      }
    }
    // Pointed elsewhere since this digest was planned: not sent there now,
    // the next pass sends to the new revision.
    if (opened.revision !== revision) return "waiting"
    const result = await this.sendChannel(
      channels.outbound,
      opened.channel,
      message,
      this.now()
    ).catch((): ChannelResult => ({
      ok: false,
      permanent: false,
      error: { code: "network" },
    }))
    if (result.ok && result.movedTo)
      channels.store.moveChat(id, revision, result.movedTo)
    if (!result.ok && result.retryAfterMs)
      this.wait.set(id, {
        until: this.now().getTime() + result.retryAfterMs,
        revision,
      })
    channels.store.noteResult(id, revision, result, this.now())
    if (!result.ok)
      logger.info(
        {
          channel: id,
          kind: opened.channel.kind,
          code: result.error.code,
          status: result.error.status,
        },
        "channel did not take the digest"
      )
    return result
  }

  /**
   * Retries channels that missed today's digest, with what of it is still
   * due. Dropped when the day or the person's hours are over, the person
   * or the channel changed, or nothing they missed is due any more. Each
   * one is checked against the state of the moment it is sent.
   */
  private async settleOwed() {
    if (!this.deps.channels) {
      this.owed.clear()
      return
    }
    const ready = [...this.owed].filter(
      ([, owed]) => owed.at <= this.now().getTime()
    )
    await inTurns(ready, AT_ONCE, async ([id, owed]) => {
      try {
        await this.settle(id, owed)
      } catch (error) {
        this.owed.delete(id)
        logger.warn({ error: String(error) }, "could not retry a channel")
      }
    })
  }

  private async settle(id: string, owed: Owed) {
    const { notifications, control, channels } = this.deps
    if (this.owed.get(id) !== owed) return
    const prefs = notifications.prefs(owed.userId)
    // Within the same digest's window only: never at a time nobody chose.
    const slot = digestSlot(this.now(), prefs)
    if (
      !slot ||
      slot.day !== owed.day ||
      !control.isActive(owed.userId) ||
      !channels!.store.isActive(owed.userId, id, owed.revision)
    ) {
      this.owed.delete(id)
      return
    }
    // What is due as of the digest's hour (the same day in each workspace,
    // whatever the zone now), with the ledgers as they are at this moment
    // (a payment may have been recorded while a retry waited).
    const all = this.collect(
      owed.userId,
      prefs,
      { day: owed.day, start: owed.start },
      new Map(),
      false
    )
    const groups = all.groups
      .map((g) => ({
        ...g,
        reminders: g.reminders.filter((r) =>
          owed.keys.has(ownedKey(g.workspaceId, r.key))
        ),
      }))
      .filter((g) => g.reminders.length > 0)
    const messages = this.messages(groups, all.asOf, prefs, owed.day)
    if (!messages) {
      this.owed.delete(id)
      return
    }
    // Reading may have taken until past the window: checked again.
    if (digestSlot(this.now(), prefs)?.day !== owed.day) {
      this.owed.delete(id)
      return
    }
    const result = await this.toChannel(
      owed.userId,
      id,
      owed.revision,
      messages.channel
    )
    if (this.owed.get(id) !== owed) return
    if (result === "waiting") {
      // Changed meanwhile: owed to what it is now, on the next pass.
      const current = channels!.store.revisionOf(owed.userId, id)
      if (current === null) this.owed.delete(id)
      else {
        owed.revision = current
        owed.at = this.waitUntil(id, current)
      }
      return
    }
    if (!result.ok) {
      // Changed while this was on its way: owed to the new one, now.
      const current = channels!.store.revisionOf(owed.userId, id)
      if (current !== null && current !== owed.revision) {
        // A new destination starts its own count.
        owed.revision = current
        owed.attempts = 0
        owed.delay = RETRY_MS
        owed.at = this.now().getTime()
        return
      }
    }
    if (result.ok || result.permanent || ++owed.attempts >= CHANNEL_ATTEMPTS) {
      this.owed.delete(id)
      return
    }
    owed.delay = Math.min(owed.delay * 2, MAX_RETRY_MS)
    owed.at =
      this.now().getTime() + Math.max(owed.delay, result.retryAfterMs ?? 0)
  }

  /** The test button: one device, at once. */
  async test(userId: string, deviceId: string): Promise<PushResult> {
    const { notifications, vapid } = this.deps
    if (!vapid) return { ok: false, gone: false, error: "Push is off" }
    const device = notifications.subscription(userId, deviceId)
    if (!device) return { ok: false, gone: true, error: "Device not found" }
    const locale = notifications.prefs(userId).locale
    const words = testDigest(locale)
    const result = await this.send(
      vapid,
      device,
      {
        title: words.title,
        body: words.body,
        url: new URL(words.url, this.deps.origin).href,
        tag: "dues-test",
        lang: locale,
      },
      { ttl: 60 * 60 }
    )
    notifications.noteResult(device, result, this.now())
    return result
  }

  /**
   * A channel's test button: a message that names nothing, at once. It
   * leaves the channel's record and schedule alone (the person sees the
   * outcome right there), except following a Telegram group that moved.
   */
  async testChannel(userId: string, id: string): Promise<ChannelResult | null> {
    const channels = this.deps.channels
    if (!channels) return null
    const opened = channels.store.open(userId, id)
    if ("error" in opened)
      return opened.error === "missing"
        ? null
        : {
            ok: false,
            permanent: true,
            error: { code: "secrets_unreadable" },
          }
    const prefs = this.deps.notifications.prefs(userId)
    const now = this.now()
    const result = await this.sendChannel(
      channels.outbound,
      opened.channel,
      testMessage({
        locale: prefs.locale,
        origin: this.deps.origin,
        day: today(prefs.timeZone, now),
        now,
      }),
      now
    )
    if (result.ok && result.movedTo)
      channels.store.moveChat(id, opened.revision, result.movedTo)
    return result
  }
}
