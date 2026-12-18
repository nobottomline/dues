import { randomUUID } from "node:crypto"
import type Database from "better-sqlite3"
import { and, eq, sql } from "drizzle-orm"
import {
  CHANNEL_ERRORS,
  type ChannelConfig,
  type ChannelError,
  type ChannelKind,
  type ChannelView,
  type PauseReason,
} from "../../shared/channels"
import type { ControlDb } from "../db/client"
import { notificationChannels } from "../db/control-schema"
import type { SecretBox } from "../sealed"
import {
  newSigningSecret,
  SECRET_NAMES,
  targetOf,
  type ChannelSecrets,
} from "./kinds"
import { Secret } from "./secret"
import type { ChannelResult, OpenChannel } from "./send"

/** Refused for good this many digests in a row: the channel pauses. */
const PAUSE_AFTER_PERMANENT = 3
/** Failing without a single success for this long: the channel pauses. */
const PAUSE_AFTER_MS = 7 * 24 * 60 * 60 * 1000
/** Errors no retry can fix: the channel pauses at once. */
const PAUSE_AT_ONCE = new Set<ChannelError["code"]>([
  "unauthorized",
  "forbidden",
  "secrets_unreadable",
  "private_address",
  "insecure",
])

type Row = typeof notificationChannels.$inferSelect
type Sealed = ChannelSecrets & { topic?: string }

/** The config as stored in the clear: sealed fields left out. */
const plainConfig = ({ topic: _topic, ...rest }: ChannelConfig) => rest

export type ChannelInput = {
  kind: ChannelKind
  name: string
  config: ChannelConfig
  secrets: ChannelSecrets
}

/**
 * A person's channels in the control database. Credentials are sealed per
 * row with the data directory's channel key and opened only to send.
 */
export class Channels {
  private opened: SecretBox | null = null

  /** `box` may be a function: the key is then read on first use only. */
  constructor(
    readonly db: ControlDb,
    readonly sqlite: Database.Database,
    private readonly box: SecretBox | (() => SecretBox)
  ) {}

  private get key() {
    this.opened ??= typeof this.box === "function" ? this.box() : this.box
    return this.opened
  }

  /** Reads the key now (throws on a malformed DUES_CHANNELS_KEY). */
  loadKey() {
    void this.key
  }

  private aad(id: string, userId: string) {
    return `channel:${id}:${userId}`
  }

  /**
   * Seals the credentials, and the config fields that work as one (an
   * ntfy topic: whoever knows it on ntfy.sh can read the topic).
   */
  private seal(
    id: string,
    userId: string,
    secrets: ChannelSecrets,
    config: ChannelConfig
  ) {
    const sealed: Sealed = { ...secrets }
    if (config.topic) sealed.topic = config.topic
    return this.key.seal(JSON.stringify(sealed), this.aad(id, userId))
  }

  /** The row's sealed part, or null when the key cannot open it. */
  private unsealed(row: Row): Sealed | null {
    const plain = this.key.open(row.secrets, this.aad(row.id, row.userId))
    if (plain === null) return null
    try {
      return JSON.parse(plain) as Sealed
    } catch {
      return null
    }
  }

  /** The row's credentials (without sealed config), or null. */
  private unseal(row: Row): ChannelSecrets | null {
    const sealed = this.unsealed(row)
    if (!sealed) return null
    const { topic: _topic, ...secrets } = sealed
    return secrets
  }

  /** The row's config, with its sealed fields back in place. */
  private configOf(row: Row, sealed = this.unsealed(row)): ChannelConfig {
    let config: ChannelConfig = {}
    try {
      config = JSON.parse(row.config) as ChannelConfig
    } catch {
      /* damaged by hand: shown empty, sends nowhere */
    }
    return sealed?.topic ? { ...config, topic: sealed.topic } : config
  }

  /** Config and credentials from one opening of the row. */
  private parts(row: Row) {
    const sealed = this.unsealed(row)
    const secrets = sealed ? (({ topic: _t, ...rest }) => rest)(sealed) : null
    return { config: this.configOf(row, sealed), secrets }
  }

  private view(row: Row): ChannelView {
    const kind = row.kind as ChannelKind
    const { config, secrets } = this.parts(row)
    let target = ""
    try {
      target = targetOf(kind, config, secrets)
    } catch {
      /* an address that no longer parses: shown empty */
    }
    return {
      id: row.id,
      kind,
      name: row.name,
      enabled: row.enabled,
      revision: row.revision,
      target,
      config,
      secrets: Object.fromEntries(
        SECRET_NAMES[kind].map((name) => [name, !!secrets?.[name]])
      ),
      unreadable: secrets === null,
      pausedAt: row.pausedAt,
      pauseReason: (row.pauseReason as PauseReason | null) ?? null,
      lastSuccessAt: row.lastSuccessAt,
      lastFailureAt: row.lastFailureAt,
      lastError: parseError(row.lastError),
      failures: row.failures,
      createdAt: row.createdAt,
    }
  }

  private row(userId: string, id: string) {
    return (
      this.db
        .select()
        .from(notificationChannels)
        .where(
          and(
            eq(notificationChannels.userId, userId),
            eq(notificationChannels.id, id)
          )
        )
        .get() ?? null
    )
  }

  list(userId: string): ChannelView[] {
    return this.db
      .select()
      .from(notificationChannels)
      .where(eq(notificationChannels.userId, userId))
      .orderBy(notificationChannels.createdAt)
      .all()
      .map((r) => this.view(r))
  }

  get(userId: string, id: string): ChannelView | null {
    const row = this.row(userId, id)
    return row ? this.view(row) : null
  }

  count(userId: string) {
    return (
      this.sqlite
        .prepare(
          "select count(*) as n from notification_channels where user_id = ?"
        )
        .get(userId) as { n: number }
    ).n
  }

  /**
   * Adds a channel. A webhook without a signing secret gets one; it is
   * returned here once and never again.
   */
  create(
    userId: string,
    input: ChannelInput,
    limit: number
  ): { channel: ChannelView; signingSecret?: string } | null {
    const id = randomUUID()
    const secrets = { ...input.secrets }
    let signingSecret: string | undefined
    if (input.kind === "webhook" && !secrets.signingSecret)
      secrets.signingSecret = signingSecret = newSigningSecret()
    const created = this.sqlite.transaction(() => {
      if (this.count(userId) >= limit) return false
      this.db
        .insert(notificationChannels)
        .values({
          id,
          userId,
          kind: input.kind,
          name: input.name,
          config: JSON.stringify(plainConfig(input.config)),
          secrets: this.seal(id, userId, secrets, input.config),
        })
        .run()
      return true
    })()
    if (!created) return null
    return {
      channel: this.get(userId, id)!,
      ...(signingSecret ? { signingSecret } : {}),
    }
  }

  /** The channel's revision now, to change it against. */
  revisionOf(userId: string, id: string): number | null {
    return this.row(userId, id)?.revision ?? null
  }

  /** The stored credentials, to merge a partial change into. */
  secretsOf(userId: string, id: string): ChannelSecrets | null {
    const row = this.row(userId, id)
    return row ? this.unseal(row) : null
  }

  /**
   * Changes a channel. A new destination (config or credentials that
   * really differ) is a new revision: its failure history starts over, and
   * deliveries still on their way to the old one are not recorded on it.
   * Only turning it on lifts a pause: the person says it is fine again,
   * and not over credentials that no longer open ("unreadable").
   */
  update(
    userId: string,
    id: string,
    patch: {
      name?: string
      enabled?: boolean
      config?: ChannelConfig
      secrets?: ChannelSecrets
    },
    /**
     * The revision the change was made against: a channel changed
     * meanwhile (a rotated secret) is not overwritten ("conflict").
     */
    expect?: number
  ): ChannelView | "conflict" | "unreadable" | null {
    const row = this.row(userId, id)
    if (!row) return null
    if (expect !== undefined && row.revision !== expect) return "conflict"
    const { config, secrets } = this.parts(row)
    const nextConfig = patch.config ?? config
    const nextSecrets = patch.secrets ?? secrets
    if (patch.enabled === true && !nextSecrets) return "unreadable"
    // Without readable credentials nothing can be sealed again: the API
    // asks for them first.
    const destination =
      !!nextSecrets &&
      (secrets === null ||
        !(same(nextConfig, config) && same(nextSecrets, secrets)))
    // Turned on from off or paused: the person vouches for it, a new
    // revision with nothing held against it from before.
    const resumed = patch.enabled === true && (!row.enabled || !!row.pausedAt)
    const changed = this.db
      .update(notificationChannels)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        // The person vouches for it: its failures count from here (the
        // last error stays visible until something is sent).
        ...(patch.enabled
          ? {
              pausedAt: null,
              pauseReason: null,
              permanentFailures: 0,
              firstFailureAt: null,
            }
          : {}),
        ...(resumed && !destination
          ? { revision: sql`${notificationChannels.revision} + 1` }
          : {}),
        ...(destination
          ? {
              config: JSON.stringify(plainConfig(nextConfig)),
              secrets: this.seal(id, userId, nextSecrets!, nextConfig),
              revision: sql`${notificationChannels.revision} + 1`,
              failures: 0,
              permanentFailures: 0,
              firstFailureAt: null,
              lastError: null,
            }
          : {}),
        updatedAt: new Date().toISOString(),
      })
      // Also against another process (the CLI) writing meanwhile.
      .where(
        and(
          eq(notificationChannels.id, id),
          eq(notificationChannels.revision, row.revision)
        )
      )
      .run()
    if (changed.changes === 0) return "conflict"
    return this.get(userId, id)
  }

  /**
   * A new signing secret for a webhook, returned once. Refused when the
   * stored address cannot be read (it would be lost). Deliveries signed
   * with the old one are not recorded on the new revision. A channel
   * changed meanwhile (by the CLI) is not overwritten ("conflict").
   */
  rotate(
    userId: string,
    id: string
  ):
    | { signingSecret: string }
    | { error: "missing" | "secrets_unreadable" | "conflict" } {
    const row = this.row(userId, id)
    if (!row || row.kind !== "webhook") return { error: "missing" }
    const secrets = this.unseal(row)
    if (!secrets?.url) return { error: "secrets_unreadable" }
    const signingSecret = newSigningSecret()
    const changed = this.db
      .update(notificationChannels)
      .set({
        secrets: this.seal(
          id,
          userId,
          { ...secrets, signingSecret },
          this.configOf(row)
        ),
        revision: sql`${notificationChannels.revision} + 1`,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(notificationChannels.id, id),
          eq(notificationChannels.revision, row.revision)
        )
      )
      .run()
    if (changed.changes === 0) return { error: "conflict" }
    return { signingSecret }
  }

  remove(userId: string, id: string): boolean {
    return (
      this.db
        .delete(notificationChannels)
        .where(
          and(
            eq(notificationChannels.userId, userId),
            eq(notificationChannels.id, id)
          )
        )
        .run().changes > 0
    )
  }

  forget(userId: string) {
    this.db
      .delete(notificationChannels)
      .where(eq(notificationChannels.userId, userId))
      .run()
  }

  /** People with a channel that is on and not paused. */
  peopleWithChannels(): string[] {
    return (
      this.sqlite
        .prepare(
          "select distinct user_id as id from notification_channels where enabled = 1 and paused_at is null"
        )
        .all() as { id: string }[]
    ).map((r) => r.id)
  }

  /** The channels a digest goes to now, with their revision. */
  active(userId: string): { id: string; revision: number }[] {
    return this.db
      .select({
        id: notificationChannels.id,
        revision: notificationChannels.revision,
      })
      .from(notificationChannels)
      .where(
        and(
          eq(notificationChannels.userId, userId),
          eq(notificationChannels.enabled, true),
          sql`${notificationChannels.pausedAt} is null`
        )
      )
      .orderBy(notificationChannels.createdAt)
      .all()
  }

  /** Whether this revision of the channel still takes deliveries. */
  isActive(userId: string, id: string, revision: number) {
    return this.active(userId).some(
      (c) => c.id === id && c.revision === revision
    )
  }

  /**
   * A channel ready to send, at its current revision. Credentials that do
   * not open (the key file was lost or replaced) come back as an error.
   */
  open(
    userId: string,
    id: string
  ):
    | { channel: OpenChannel; revision: number }
    | { error: "missing" | "secrets_unreadable"; revision?: number } {
    const row = this.row(userId, id)
    if (!row) return { error: "missing" }
    const { config, secrets } = this.parts(row)
    if (!secrets) return { error: "secrets_unreadable", revision: row.revision }
    const wrapped: OpenChannel["secrets"] = {}
    for (const [name, value] of Object.entries(secrets))
      if (typeof value === "string")
        wrapped[name as keyof ChannelSecrets] = new Secret(value)
    return {
      channel: {
        id: row.id,
        kind: row.kind as ChannelKind,
        config,
        secrets: wrapped,
      },
      revision: row.revision,
    }
  }

  /** Telegram moved the group: keep the new chat id (same revision). */
  moveChat(id: string, revision: number, chatId: string) {
    const row = this.db
      .select({ config: notificationChannels.config })
      .from(notificationChannels)
      .where(
        and(
          eq(notificationChannels.id, id),
          eq(notificationChannels.revision, revision)
        )
      )
      .get()
    if (!row) return
    this.db
      .update(notificationChannels)
      .set({ config: JSON.stringify({ ...parseObject(row.config), chatId }) })
      .where(
        and(
          eq(notificationChannels.id, id),
          eq(notificationChannels.revision, revision)
        )
      )
      .run()
  }

  /**
   * Records how a digest went, on the revision it was sent to. Refusals
   * that no retry can fix pause the channel at once; others after three in
   * a row, or after a week without a single delivery.
   */
  noteResult(
    id: string,
    revision: number,
    result: ChannelResult | { ok: false; permanent: true; error: ChannelError },
    now = new Date()
  ) {
    const at = now.toISOString()
    const sent = and(
      eq(notificationChannels.id, id),
      eq(notificationChannels.revision, revision)
    )
    if (result.ok) {
      this.db
        .update(notificationChannels)
        .set({
          lastSuccessAt: at,
          failures: 0,
          permanentFailures: 0,
          firstFailureAt: null,
          lastError: null,
        })
        .where(sent)
        .run()
      return
    }
    const row = this.db.select().from(notificationChannels).where(sent).get()
    if (!row) return
    const permanentFailures = result.permanent ? row.permanentFailures + 1 : 0
    const firstFailureAt = row.firstFailureAt ?? at
    const pause =
      PAUSE_AT_ONCE.has(result.error.code) ||
      permanentFailures >= PAUSE_AFTER_PERMANENT ||
      now.getTime() - new Date(firstFailureAt).getTime() >= PAUSE_AFTER_MS
    this.db
      .update(notificationChannels)
      .set({
        failures: row.failures + 1,
        permanentFailures,
        firstFailureAt,
        lastFailureAt: at,
        lastError: JSON.stringify(result.error),
        ...(pause && !row.pausedAt
          ? {
              pausedAt: at,
              pauseReason:
                result.error.code === "secrets_unreadable"
                  ? "secrets"
                  : "failing",
            }
          : {}),
      })
      .where(sent)
      .run()
  }
}

function parseError(text: string | null): ChannelError | null {
  if (!text) return null
  try {
    const value = JSON.parse(text) as ChannelError
    return (CHANNEL_ERRORS as readonly string[]).includes(value.code)
      ? value
      : null
  } catch {
    return null
  }
}

function parseObject(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text)
    return value && typeof value === "object" ? value : {}
  } catch {
    return {}
  }
}

/** Equal as data: key order and absent keys do not matter. */
function same(a: object | null, b: object | null) {
  const canon = (v: object | null) =>
    JSON.stringify(
      Object.entries(v ?? {})
        .filter(([, x]) => x !== undefined && x !== null)
        .sort(([x], [y]) => (x < y ? -1 : 1))
    )
  return canon(a) === canon(b)
}

/**
 * Pauses every channel of a person, and makes every one a new revision
 * (paused already or not), so a change still on its way that was read
 * before (an edit waiting on DNS) cannot lift the pause.
 */
export function pauseEvery(
  sqlite: Database.Database,
  userId: string,
  reason: PauseReason
) {
  sqlite
    .prepare(
      `update notification_channels
         set revision = revision + 1,
             pause_reason = case when paused_at is null then ? else pause_reason end,
             paused_at = coalesce(paused_at, ?)
       where user_id = ?`
    )
    .run(reason, new Date().toISOString(), userId)
}
