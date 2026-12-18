import type {
  ChannelConfig,
  ChannelError,
  ChannelErrorCode,
  ChannelKind,
  TelegramChat,
  TelegramLookup,
} from "../../shared/channels"
import { blockedAddress, timedOut, type Outbound } from "../outbound"
import {
  ntfyCall,
  telegramCall,
  TELEGRAM_API,
  webhookCall,
  type ChannelMessage,
  type OutboundCall,
} from "./format"
import { redact, type Secret } from "./secret"

/** A channel ready to send: its credentials opened, as `Secret`s. */
export type OpenChannel = {
  id: string
  kind: ChannelKind
  config: ChannelConfig
  secrets: {
    url?: Secret
    signingSecret?: Secret
    token?: Secret
    botToken?: Secret
  }
}

export type ChannelResult =
  | {
      ok: true
      /** Telegram moved the group to a supergroup with this id. */
      movedTo?: string
    }
  | {
      ok: false
      /** Retrying will not help until the person changes something. */
      permanent: boolean
      /** The other side asked to wait this long (429/503 Retry-After). */
      retryAfterMs?: number
      error: ChannelError
    }

const MAX_RETRY_AFTER_MS = 4 * 60 * 60 * 1000

function call(
  channel: OpenChannel,
  m: ChannelMessage,
  now: Date
): OutboundCall {
  const { secrets, config } = channel
  switch (channel.kind) {
    case "webhook":
      return webhookCall(
        secrets.url!.reveal(),
        secrets.signingSecret?.reveal() ?? null,
        channel.id,
        m,
        now
      )
    case "homeassistant":
      // The same body as the webhook; Home Assistant checks no signature.
      return webhookCall(secrets.url!.reveal(), null, channel.id, m, now)
    case "ntfy":
      return ntfyCall(config, secrets.token?.reveal() ?? null, m)
    case "telegram":
      return telegramCall(config, secrets.botToken!.reveal(), m)
  }
}

/** Sends one message to one channel. Never throws. */
export async function sendToChannel(
  out: Outbound,
  channel: OpenChannel,
  m: ChannelMessage,
  now = new Date(),
  /** Telegram's group move is followed once, never in a loop. */
  follow = true
): Promise<ChannelResult> {
  const secrets = Object.values(channel.secrets)
  let request: OutboundCall
  try {
    request = call(channel, m, now)
  } catch {
    return failure(true, "rejected")
  }
  try {
    const response = await out.send(request.url, {
      headers: request.headers,
      body: request.body,
      // A webhook's answer is never read: its status is the whole answer,
      // and a slow body must not turn a delivery into a timeout.
      skipBody: channel.kind === "webhook" || channel.kind === "homeassistant",
    })
    // The topic is a credential on ntfy.sh: never echoed into an error.
    const known = channel.config.topic
      ? [...secrets, channel.config.topic]
      : secrets
    const result = classify(channel.kind, response, known)
    // A group that became a supergroup lives on under a new id: send there
    // once and keep it.
    if (
      follow &&
      !result.ok &&
      "movedTo" in result &&
      typeof result.movedTo === "string" &&
      result.movedTo !== channel.config.chatId &&
      channel.kind === "telegram"
    ) {
      const moved = {
        ...channel,
        config: { ...channel.config, chatId: result.movedTo },
      }
      const again = await sendToChannel(out, moved, m, now, false)
      return again.ok ? { ok: true, movedTo: result.movedTo } : again
    }
    return result
  } catch (error) {
    return thrown(error)
  }
}

function failure(
  permanent: boolean,
  code: ChannelErrorCode,
  extra: Partial<ChannelError> & { retryAfterMs?: number } = {}
): ChannelResult {
  const { retryAfterMs, ...rest } = extra
  return {
    ok: false,
    permanent,
    ...(retryAfterMs ? { retryAfterMs } : {}),
    error: { code, ...rest },
  }
}

/** What a request that never got an answer means. */
function thrown(error: unknown): ChannelResult {
  const blocked = blockedAddress(error)
  if (blocked)
    return failure(
      true,
      blocked.reason === "insecure" ? "insecure" : "private_address"
    )
  if (timedOut(error)) return failure(false, "timeout")
  return failure(false, "network")
}

/** Retry-After as seconds or an HTTP date, capped. */
export function retryAfter(value: string | null, now = Date.now()) {
  if (!value) return undefined
  const seconds = Number(value)
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now
  if (!Number.isFinite(ms) || ms <= 0) return undefined
  return Math.min(ms, MAX_RETRY_AFTER_MS)
}

type Answer = { status: number; headers: Headers; text: string }

function parse(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(text)
    return value && typeof value === "object" ? value : null
  } catch {
    return null
  }
}

function byStatus(
  status: number,
  wait: number | undefined,
  detail?: string
): ChannelResult {
  const extra = { status, ...(detail ? { detail } : {}) }
  if (status >= 300 && status < 400) return failure(true, "redirect", extra)
  if (status === 401) return failure(true, "unauthorized", extra)
  if (status === 403) return failure(true, "forbidden", extra)
  if (status === 404 || status === 410) return failure(true, "not_found", extra)
  if (status === 408 || status === 425) return failure(false, "timeout", extra)
  if (status === 429)
    return failure(false, "rate_limited", { ...extra, retryAfterMs: wait })
  if (status >= 500)
    return failure(false, "server_error", { ...extra, retryAfterMs: wait })
  return failure(true, "rejected", extra)
}

function classify(
  kind: ChannelKind,
  response: Answer,
  secrets: (Secret | string)[]
): ChannelResult & { movedTo?: string } {
  const wait = retryAfter(response.headers.get("retry-after"))
  if (kind === "telegram") return telegram(response, secrets, wait)
  if (response.status >= 200 && response.status < 300) return { ok: true }
  if (kind === "ntfy") {
    // ntfy answers {"code":40101,"http":401,"error":"unauthorized"}.
    const body = parse(response.text)
    const said = typeof body?.error === "string" ? body.error : undefined
    // A credential too short to cut out safely takes the whole text with it.
    const short = secrets.some(
      (s) => (typeof s === "string" ? s : s.reveal()).length < 4
    )
    const detail = said && !short ? redact(said, secrets, 160) : undefined
    return byStatus(response.status, wait, detail)
  }
  // A webhook's answer is never shown: it could be anything on the other
  // side, including a page of a private service.
  return byStatus(response.status, wait)
}

/** Telegram answers {ok, error_code, description, parameters}. */
function telegram(
  response: Answer,
  secrets: (Secret | string)[],
  wait: number | undefined
): ChannelResult & { movedTo?: string } {
  const body = parse(response.text)
  if (body?.ok === true) return { ok: true }
  const status =
    typeof body?.error_code === "number" ? body.error_code : response.status
  const description =
    typeof body?.description === "string"
      ? redact(body.description, secrets, 160)
      : undefined
  const parameters = (body?.parameters ?? {}) as {
    retry_after?: number
    migrate_to_chat_id?: number
  }
  if (parameters.migrate_to_chat_id)
    return {
      ...failure(true, "not_found", { status, detail: description }),
      movedTo: String(parameters.migrate_to_chat_id),
    }
  if (status === 400 && description && /not found/i.test(description))
    return failure(true, "not_found", { status, detail: description })
  const after =
    typeof parameters.retry_after === "number"
      ? Math.min(parameters.retry_after * 1000, MAX_RETRY_AFTER_MS)
      : wait
  if (response.status >= 200 && response.status < 300 && !body)
    return failure(false, "server_error", { status: response.status })
  return byStatus(status, after, description)
}

/* --------------------------- Finding a Telegram chat -------------------------- */

type TelegramUpdate = Record<string, unknown> & { update_id?: number }
type RawChat = {
  id?: number
  type?: string
  title?: string
  username?: string
  first_name?: string
  last_name?: string
}

const CHAT_TYPES = new Set(["private", "group", "supergroup", "channel"])

/**
 * The bot's name and the chats that wrote to it lately (Telegram keeps
 * updates for a day), so the person can pick one instead of finding an id.
 * Only ids and names leave this function, never what was written.
 */
export async function telegramLookup(
  out: Outbound,
  token: Secret
): Promise<TelegramLookup> {
  const secrets = [token]
  const api = (method: string, query = "") =>
    new URL(`${TELEGRAM_API}/bot${token.reveal()}/${method}${query}`)
  const get = async (method: string, query = "") => {
    const response = await out.send(api(method, query), {
      method: "GET",
      maxBytes: 1024 * 1024,
    })
    const body = parse(response.text)
    if (body?.ok === true) return { ok: true as const, result: body.result }
    if (response.status === 409 || body?.error_code === 409)
      return {
        ok: false as const,
        error: { code: "conflict" as const, status: 409 },
      }
    const result = telegram(response, secrets, undefined)
    return {
      ok: false as const,
      error: result.ok ? ({ code: "rejected" } as ChannelError) : result.error,
    }
  }
  try {
    const me = await get("getMe")
    if (!me.ok) return me
    const bot = me.result as { username?: string; first_name?: string }
    // Only the first page, without an offset: an offset would make
    // Telegram forget updates another program of the bot may still need.
    const updates = await get("getUpdates", "?limit=100&timeout=0")
    if (!updates.ok) return updates
    const chats = new Map<string, TelegramChat>()
    const list = (
      Array.isArray(updates.result) ? updates.result : []
    ) as TelegramUpdate[]
    for (const update of [...list].reverse()) {
      for (const field of [
        "message",
        "edited_message",
        "channel_post",
        "edited_channel_post",
        "my_chat_member",
        "chat_member",
      ]) {
        const chat = (update[field] as { chat?: RawChat } | undefined)?.chat
        if (!chat || typeof chat.id !== "number") continue
        if (!chat.type || !CHAT_TYPES.has(chat.type)) continue
        const id = String(chat.id)
        if (chats.has(id)) continue
        const name =
          chat.title ??
          ([chat.first_name, chat.last_name].filter(Boolean).join(" ") ||
            (chat.username ? `@${chat.username}` : id))
        chats.set(id, {
          id,
          type: chat.type as TelegramChat["type"],
          title: name.slice(0, 120),
          username: chat.username ?? null,
        })
      }
    }
    return {
      ok: true,
      bot: {
        username: bot.username ?? "",
        name: bot.first_name ?? bot.username ?? "",
      },
      chats: [...chats.values()].slice(0, 20),
    }
  } catch (error) {
    const result = thrown(error)
    return { ok: false, error: result.ok ? { code: "network" } : result.error }
  }
}
