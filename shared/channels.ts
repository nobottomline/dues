/**
 * Notification channels: places besides browser push where the daily
 * reminder digest goes. Shared by the server and the settings page.
 */

export const CHANNEL_KINDS = [
  "ntfy",
  "telegram",
  "homeassistant",
  "webhook",
] as const
export type ChannelKind = (typeof CHANNEL_KINDS)[number]

/** At most this many channels per person. */
export const MAX_CHANNELS = 10

export const NTFY_PRIORITIES = [1, 2, 3, 4, 5] as const
export type NtfyPriority = (typeof NTFY_PRIORITIES)[number]

/** What the settings page may show of a channel: never a secret. */
export type ChannelConfig = {
  /** ntfy: the server's address (not secret). */
  server?: string
  /** ntfy: the topic (the person subscribes to it in the app). */
  topic?: string
  /** ntfy: 1 (min) to 5 (max); overdue renewals are at least 4. */
  priority?: NtfyPriority
  /** ntfy: Markdown in the message. */
  markdown?: boolean
  /** Telegram: the chat, and a forum topic in it. */
  chatId?: string
  threadId?: number
}

/** Why a delivery failed, in words the settings page translates. */
export const CHANNEL_ERRORS = [
  "unauthorized",
  "forbidden",
  "not_found",
  "rejected",
  "rate_limited",
  "server_error",
  "network",
  "timeout",
  "private_address",
  "insecure",
  "redirect",
  "secrets_unreadable",
  "conflict",
] as const
export type ChannelErrorCode = (typeof CHANNEL_ERRORS)[number]

export type ChannelError = {
  code: ChannelErrorCode
  /** The HTTP status, when there was one. */
  status?: number
  /**
   * The other side's own words (secrets removed): only from services with
   * a known error format (Telegram, ntfy), never a raw response body.
   */
  detail?: string
}

/** Why a channel stopped by itself until the person looks at it. */
export const PAUSE_REASONS = ["failing", "reset", "secrets"] as const
export type PauseReason = (typeof PAUSE_REASONS)[number]

export type ChannelView = {
  id: string
  kind: ChannelKind
  name: string
  enabled: boolean
  /** Changes with its destination; an edit names the one it was made on. */
  revision: number
  /** Where it goes, without credentials ("ntfy.sh/topic", "hooks.slack.com"). */
  target: string
  config: ChannelConfig
  /** Which secrets are set (the values never leave the server). */
  secrets: Record<string, boolean>
  /** The server can no longer open them (its key was lost or replaced). */
  unreadable: boolean
  /** Set when it stopped by itself and needs the person's attention. */
  pausedAt: string | null
  pauseReason: PauseReason | null
  lastSuccessAt: string | null
  lastFailureAt: string | null
  lastError: ChannelError | null
  failures: number
  createdAt: string
}

export type ChannelTestResult =
  { ok: true } | { ok: false; permanent: boolean; error: ChannelError }

/** A chat the Telegram bot has seen, to pick as the destination. */
export type TelegramChat = {
  id: string
  type: "private" | "group" | "supergroup" | "channel"
  title: string
  username: string | null
}

export type TelegramLookup =
  | {
      ok: true
      bot: { username: string; name: string }
      chats: TelegramChat[]
    }
  | { ok: false; error: ChannelError }
