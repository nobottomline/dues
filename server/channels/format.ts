import { createHash, createHmac } from "node:crypto"
import type { ChannelConfig } from "../../shared/channels"
import type { NotifyLocale, ReminderKind } from "../../shared/notify"

/**
 * What each channel sends, as plain data: the address, headers and body.
 * Pure, so every format is tested without a network.
 */

/** One reminder in a webhook's structured list. */
export type WebhookReminder = {
  key: string
  kind: ReminderKind
  service: string
  account: string
  dueOn: string
  /** Days from the workspace's today; negative when overdue. */
  daysLeft: number
  /** Decimal string in the currency's minor digits ("20.00"). */
  amount: string
  amountMinor: number
  currency: string
  renewal: "auto" | "manual"
  /** The workspace's name. */
  workspace: string
  /** The service's page in Dues. */
  url: string
}

/** A digest (or a test) as every channel sees it. */
export type ChannelMessage = {
  type: "reminders.digest" | "channel.test"
  /** Stable for the same content: the base of each channel's webhook-id. */
  id: string
  /** When this message was made (a retry is made again: dedupe by id). */
  createdAt: string
  /** The person's local day it is for. */
  day: string
  locale: NotifyLocale
  /** Whether names and amounts may be shown. */
  details: boolean
  title: string
  /** The one-line text a lock screen shows (as push). */
  body: string
  /** One line per reminder, for channels with room (empty without details). */
  lines: string[]
  /** Reminders not even in `lines`. */
  moreCount: number
  /** "and N more" in the person's language. */
  moreText: (n: number) => string
  /** "Open Dues" in the person's language. */
  open: string
  /** Absolute address a tap opens. */
  url: string
  /** Something is overdue: louder where a channel has a priority. */
  urgent: boolean
  counts: { total: number; overdue: number; today: number; upcoming: number }
  /** Only with details. */
  reminders?: WebhookReminder[]
}

export type OutboundCall = {
  url: URL
  headers: Record<string, string>
  body: string
}

const JSON_HEADERS = {
  "content-type": "application/json",
  "user-agent": "Dues (+https://usedues.com)",
}

/* -------------------------------- Webhook -------------------------------- */

export const WEBHOOK_VERSION = 1

/** The versioned JSON body of the generic webhook and Home Assistant. */
export function webhookBody(m: ChannelMessage) {
  return JSON.stringify({
    type: m.type,
    version: WEBHOOK_VERSION,
    timestamp: m.createdAt,
    data: {
      title: m.title,
      body: m.body,
      url: m.url,
      day: m.day,
      locale: m.locale,
      details: m.details,
      counts: m.counts,
      ...(m.details && m.reminders ? { reminders: m.reminders } : {}),
    },
  })
}

/** A channel's message id: the same for the same channel and content. */
export function messageId(channelId: string, m: ChannelMessage) {
  return `msg_${createHash("sha256")
    .update(`${channelId}\n${m.id}`)
    .digest("base64url")
    .slice(0, 27)}`
}

/** Standard Webhooks: whsec_ followed by base64 of the key. */
export function signingKey(secret: string): Buffer {
  return Buffer.from(secret.replace(/^whsec_/, ""), "base64")
}

/** The Standard Webhooks signature header value for one attempt. */
export function sign(
  secret: string,
  id: string,
  timestamp: number,
  body: string
) {
  const mac = createHmac("sha256", signingKey(secret))
    .update(`${id}.${timestamp}.${body}`)
    .digest("base64")
  return `v1,${mac}`
}

export function webhookCall(
  target: string,
  signingSecret: string | null,
  channelId: string,
  m: ChannelMessage,
  now: Date
): OutboundCall {
  const body = webhookBody(m)
  const id = messageId(channelId, m)
  const timestamp = Math.floor(now.getTime() / 1000)
  const headers: Record<string, string> = {
    ...JSON_HEADERS,
    "webhook-id": id,
    "webhook-timestamp": String(timestamp),
  }
  if (signingSecret)
    headers["webhook-signature"] = sign(signingSecret, id, timestamp, body)
  return { url: new URL(target), headers, body }
}

/* ---------------------------------- ntfy --------------------------------- */

/** Escapes text for Markdown (ntfy's renderer). */
export function escapeMarkdown(text: string) {
  return text.replace(/([\\`*_{}[\]()<>#+\-.!|~])/g, "\\$1")
}

/** ntfy turns a message longer than this (in bytes) into an attachment. */
const NTFY_MAX_BYTES = 4096

/**
 * Lines joined until the next one would pass `fits`; the rest becomes
 * "and N more". Escaping happens before measuring, so the limit holds for
 * what is actually sent.
 */
function fitLines(
  head: string[],
  lines: string[],
  more: (rest: number) => string | null,
  tail: string[],
  fits: (text: string) => boolean
) {
  for (let n = lines.length; n >= 0; n--) {
    const rest = lines.length - n
    const extra = more(rest)
    const text = [
      ...head,
      ...lines.slice(0, n),
      ...(extra ? [extra] : []),
      ...tail,
    ].join("\n")
    if (fits(text) || n === 0) return text
  }
  return head.join("\n")
}

/** "and N more" from the digest's own words, adding what did not fit. */
function moreWords(m: ChannelMessage, escape: (s: string) => string) {
  return (rest: number) => {
    const n = m.moreCount + rest
    return n > 0 ? escape(m.moreText(n)) : null
  }
}

/**
 * ntfy's JSON publishing (POST to the server root): every field is UTF-8,
 * where headers would need RFC 2047 for a Russian title.
 */
export function ntfyCall(
  config: ChannelConfig,
  token: string | null,
  m: ChannelMessage
): OutboundCall {
  const server = new URL(config.server ?? "https://ntfy.sh")
  const markdown = !!config.markdown
  const priority = Math.max(config.priority ?? 3, m.urgent ? 4 : 1)
  const headers: Record<string, string> = { ...JSON_HEADERS }
  if (token) headers.authorization = ntfyAuthorization(token)
  const escape = markdown ? escapeMarkdown : (s: string) => s
  const message = m.lines.length
    ? fitLines(
        [],
        m.lines.map((l) => `${markdown ? "-" : "•"} ${escape(l)}`),
        moreWords(m, escape),
        [],
        (text) => Buffer.byteLength(text) <= NTFY_MAX_BYTES
      )
    : escape(m.body)
  return {
    // The root of the server, wherever it is mounted.
    url: new URL(
      server.pathname.endsWith("/") ? server.href : `${server.href}/`
    ),
    headers,
    body: JSON.stringify({
      topic: config.topic,
      title: m.title,
      message,
      click: m.url,
      tags: [
        m.type === "channel.test"
          ? "white_check_mark"
          : m.urgent
            ? "warning"
            : "date",
      ],
      priority,
      ...(markdown ? { markdown: true } : {}),
    }),
  }
}

/** An access token (tk_…) as a bearer; "user:password" as basic auth. */
export function ntfyAuthorization(token: string) {
  return token.includes(":") && !token.startsWith("tk_")
    ? `Basic ${Buffer.from(token).toString("base64")}`
    : `Bearer ${token}`
}

/* -------------------------------- Telegram ------------------------------- */

export function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** Telegram refuses a message longer than this (characters, after parsing). */
const TELEGRAM_MAX = 4096

export function telegramText(m: ChannelMessage) {
  const head = [`<b>${escapeHtml(m.title)}</b>`, ""]
  const tail = ["", `<a href="${escapeHtml(m.url)}">${escapeHtml(m.open)}</a>`]
  if (!m.lines.length) return [...head, escapeHtml(m.body), ...tail].join("\n")
  // Measured with the markup, which only makes it longer than Telegram's count.
  return fitLines(
    head,
    m.lines.map((l) => `• ${escapeHtml(l)}`),
    moreWords(m, escapeHtml),
    tail,
    (text) => text.length <= TELEGRAM_MAX
  )
}

export const TELEGRAM_API = "https://api.telegram.org"

export function telegramCall(
  config: ChannelConfig,
  token: string,
  m: ChannelMessage
): OutboundCall {
  return {
    url: new URL(`${TELEGRAM_API}/bot${token}/sendMessage`),
    headers: { ...JSON_HEADERS },
    body: JSON.stringify({
      chat_id: config.chatId,
      ...(config.threadId ? { message_thread_id: config.threadId } : {}),
      text: telegramText(m),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    }),
  }
}
