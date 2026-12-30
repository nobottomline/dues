import { createHash } from "node:crypto"
import { diffDays } from "../../shared/dates"
import { minorDigits, type CurrencyCode } from "../../shared/money"
import {
  channelTestDigest,
  moreWords,
  openWords,
  reminderLines,
  type Digest,
  type DigestGroup,
  type NotifyLocale,
} from "../../shared/notify"
import type { ChannelMessage, WebhookReminder } from "./format"

/** "20.00", "1500" (JPY), "1.250" (KWD): every minor digit, a dot. */
function decimal(minor: number, currency: CurrencyCode) {
  const digits = minorDigits(currency)
  const sign = minor < 0 ? "-" : ""
  const text = String(Math.abs(minor)).padStart(digits + 1, "0")
  return digits === 0
    ? `${sign}${text}`
    : `${sign}${text.slice(0, -digits)}.${text.slice(-digits)}`
}

/** Lines a channel may list before only counting the rest. */
const MAX_LINES = 50

function contentId(parts: unknown) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("base64url")
}

/**
 * The digest as channels get it: the push words, a line per reminder and
 * a structured list, the last two only with "names and amounts". Without
 * them the link is the app's front page, which names no workspace either.
 */
export function digestMessage(input: {
  groups: DigestGroup[]
  asOf: (workspaceId: string) => string
  digest: Digest
  locale: NotifyLocale
  details: boolean
  day: string
  origin: string
  now: Date
}): ChannelMessage {
  const { groups, asOf, digest, locale, details, day, origin } = input
  const all = groups.flatMap((g) => g.reminders.map((r) => ({ r, g })))
  const counts = {
    total: all.length,
    overdue: all.filter(({ r }) => r.kind === "overdue").length,
    today: all.filter(({ r }) => r.kind === "today").length,
    upcoming: all.filter(({ r }) => r.kind === "upcoming").length,
  }
  const url = new URL(details ? digest.url : "/", origin).href
  const listed = details
    ? reminderLines({ groups, asOf, locale, limit: MAX_LINES })
    : { lines: [], moreCount: 0 }
  const reminders: WebhookReminder[] | undefined = details
    ? all.map(({ r, g }) => ({
        key: r.key,
        kind: r.kind,
        service: r.serviceName,
        account: r.accountLabel,
        dueOn: r.dueOn,
        daysLeft: diffDays(asOf(g.workspaceId), r.dueOn),
        amount: decimal(r.amountMinor, r.currency),
        amountMinor: r.amountMinor,
        currency: r.currency,
        renewal: r.renewal,
        workspace: g.workspaceName,
        url: new URL(
          r.spending
            ? `/spending?w=${encodeURIComponent(g.workspaceId)}`
            : `/services/${encodeURIComponent(r.serviceId)}?w=${encodeURIComponent(g.workspaceId)}`,
          origin
        ).href,
      }))
    : undefined
  const content = {
    type: "reminders.digest",
    day,
    locale,
    details,
    title: digest.title,
    body: digest.body,
    url,
    lines: listed.lines,
    counts,
    reminders,
  }
  return {
    type: "reminders.digest",
    // The same reminders, words and settings make the same id, so a
    // receiver can drop a repeat (at-least-once delivery).
    id: contentId(content),
    createdAt: input.now.toISOString(),
    day,
    locale,
    details,
    title: digest.title,
    body: digest.body,
    lines: listed.lines,
    moreCount: listed.moreCount,
    moreText: moreWords(locale),
    open: openWords(locale),
    url,
    urgent: counts.overdue > 0,
    counts,
    ...(reminders ? { reminders } : {}),
  }
}

/** A channel's test: its own words, never anyone's data. */
export function testMessage(input: {
  locale: NotifyLocale
  origin: string
  day: string
  now: Date
}): ChannelMessage {
  const words = channelTestDigest(input.locale)
  return {
    type: "channel.test",
    // Every test is a new message.
    id: contentId(["test", input.now.toISOString(), Math.random()]),
    createdAt: input.now.toISOString(),
    day: input.day,
    locale: input.locale,
    details: false,
    title: words.title,
    body: words.body,
    lines: [],
    moreCount: 0,
    moreText: moreWords(input.locale),
    open: openWords(input.locale),
    url: new URL("/settings?section=notifications", input.origin).href,
    urgent: false,
    counts: { total: 0, overdue: 0, today: 0, upcoming: 0 },
  }
}
