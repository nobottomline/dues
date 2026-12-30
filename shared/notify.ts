/**
 * Renewal reminders: which renewals a person should hear about today, and
 * the words of the one notification that carries them. Pure, so the server
 * (Web Push now, other channels later) and the tests share it.
 *
 * Ledger renewals follow Overview. Standalone bank reminders follow
 * the interval set on a posted debit. Each reminder has a stable
 * key built from the payment it continues: recording the renewal moves the
 * chain on and the reminder is simply no longer due.
 */
import { deliveryCopy } from "./delivery-copy"
import { LANGUAGE_IDS, type Locale } from "./locales"
import type { AccountSummary } from "./analytics"
import { nextDebit, diffDays, type IsoDate } from "./dates"
import type { Account, RenewalMode, Service } from "./domain"
import { formatMoney, type CurrencyCode } from "./money"

export const LEAD_DAYS = [0, 1, 3, 7, 14] as const
export type LeadDays = (typeof LEAD_DAYS)[number]
export const NOTIFY_LOCALES = LANGUAGE_IDS
export type NotifyLocale = Locale

export type ReminderPrefs = {
  /** Remind this many days ahead (0: not ahead of time). */
  leadDays: LeadDays
  /** Also on the day a renewal is due. */
  onTheDay: boolean
  /** Once when a period ended and no renewal is recorded (grace window). */
  overdue: boolean
}

export type ReminderKind = "upcoming" | "today" | "overdue"

export type Reminder = {
  spending?: boolean
  /** Unique per renewal and kind; a sent key is never sent again. */
  key: string
  kind: ReminderKind
  accountId: string
  serviceId: string
  /** What the person calls it: the service, plus the account when it has several. */
  name: string
  serviceName: string
  accountLabel: string
  dueOn: IsoDate
  amountMinor: number
  currency: CurrencyCode
  renewal: Exclude<RenewalMode, "off">
}

/**
 * Renewals worth a reminder on `asOf` (the workspace's today). Renewals of
 * archived, banned or non-renewing accounts never are (the analytics
 * already leaves the last two out).
 */
export function remindersFor(input: {
  debits?: {
    id: string
    day: IsoDate
    days: number
    name: string
    amountMinor: number
    currency: CurrencyCode
  }[]
  asOf: IsoDate
  summaries: AccountSummary[]
  accounts: Account[]
  services: Service[]
  prefs: ReminderPrefs
}): Reminder[] {
  const { asOf, prefs } = input
  const accounts = new Map(input.accounts.map((a) => [a.id, a]))
  const services = new Map(input.services.map((s) => [s.id, s]))
  const names = renewalNames(input.accounts, input.services)

  const out: Reminder[] = []
  for (const summary of input.summaries) {
    const account = accounts.get(summary.accountId)
    const service = services.get(summary.serviceId)
    if (!account || !service || account.archivedAt || account.banned) continue
    if (account.renewal === "off") continue
    const name = names.get(account.id) ?? service.name
    for (const r of summary.renewals) {
      const days = diffDays(asOf, r.dueOn)
      // Renewals in the list that are already due ended within the grace
      // window: the period is over and nothing renewed it yet.
      const kind: ReminderKind | null =
        days < 0
          ? prefs.overdue
            ? "overdue"
            : null
          : days === 0 && prefs.onTheDay
            ? "today"
            : // Without "on the day", today still counts as ahead: a renewal
              // that entered the window after today's digest is not lost.
              days <= prefs.leadDays && prefs.leadDays > 0
              ? "upcoming"
              : null
      if (!kind) continue
      out.push({
        key: `${kind}:${r.paymentId}:${r.dueOn}`,
        kind,
        accountId: account.id,
        serviceId: service.id,
        name,
        serviceName: service.name,
        accountLabel: account.label,
        dueOn: r.dueOn,
        amountMinor: r.amountMinor,
        currency: r.currency,
        renewal: account.renewal,
      })
    }
  }
  // A bank debit is an anchor for reminders, never a forecast payment.
  for (const d of input.debits ?? []) {
    if (d.days < 1 || d.day > asOf) continue
    const dueOn = nextDebit(d.day, d.days, asOf)
    const days = diffDays(asOf, dueOn)
    const kind =
      days === 0 && prefs.onTheDay
        ? "today"
        : prefs.leadDays > 0 && days <= prefs.leadDays
          ? "upcoming"
          : null
    if (!kind) continue
    out.push({
      spending: true,
      key: `spend:${kind}:${d.id}:${dueOn}`,
      kind,
      accountId: d.id,
      serviceId: "",
      name: d.name,
      serviceName: d.name,
      accountLabel: "",
      dueOn,
      amountMinor: d.amountMinor,
      currency: d.currency,
      renewal: "auto",
    })
  }
  return out.sort(byUrgency)
}

/**
 * What a person calls each account in a reminder or a calendar: the
 * service, plus the account's label when the service has several accounts
 * that still renew.
 */
export function renewalNames(
  accounts: Account[],
  services: Service[]
): Map<string, string> {
  const byId = new Map(services.map((s) => [s.id, s]))
  const perService = new Map<string, number>()
  for (const a of accounts)
    if (!a.archivedAt && a.renewal !== "off" && !a.banned)
      perService.set(a.serviceId, (perService.get(a.serviceId) ?? 0) + 1)
  const names = new Map<string, string>()
  for (const a of accounts) {
    const service = byId.get(a.serviceId)
    if (!service) continue
    names.set(
      a.id,
      (perService.get(a.serviceId) ?? 0) > 1
        ? `${service.name} (${a.label})`
        : service.name
    )
  }
  return names
}

const RANK: Record<ReminderKind, number> = { overdue: 0, today: 1, upcoming: 2 }
function byUrgency(a: Reminder, b: Reminder) {
  return (
    RANK[a.kind] - RANK[b.kind] ||
    (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0) ||
    a.name.localeCompare(b.name)
  )
}

/* ------------------------------- Wording ------------------------------- */

export type DigestGroup = {
  workspaceId: string
  workspaceName: string
  reminders: Reminder[]
}

export type Digest = {
  title: string
  body: string
  /** Where a tap opens: the Overview of the workspace (or the only service). */
  url: string
}

/** One formatter per language: building one costs far more than using it. */
const shortDays = new Map<string, Intl.DateTimeFormat>()

function day(date: IsoDate, locale: NotifyLocale) {
  let format = shortDays.get(locale)
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })
    if (shortDays.size >= 32) shortDays.clear()
    shortDays.set(locale, format)
  }
  return format.format(new Date(`${date}T00:00:00Z`))
}

function when(r: Reminder, asOf: IsoDate, locale: NotifyLocale) {
  const w = deliveryCopy(locale, "reminder")
  const days = diffDays(asOf, r.dueOn)
  if (days < 0) return w("late")
  if (days === 0) return w("today")
  if (days === 1) return w("tomorrow")
  if (days <= 7) return w("inDays", { n: days })
  return day(r.dueOn, locale)
}

/** How many names the body lists before "and N more". */
const LISTED = 3

/**
 * One notification for everything due today, across the person's
 * workspaces. Without details it names nothing and shows no amounts: the
 * text appears on a lock screen.
 */
export function digestFor(input: {
  groups: DigestGroup[]
  asOf: (workspaceId: string) => IsoDate
  locale: NotifyLocale
  details: boolean
}): Digest | null {
  const { locale, details } = input
  const groups = input.groups.filter((g) => g.reminders.length > 0)
  if (groups.length === 0) return null
  const w = deliveryCopy(locale, "reminder")
  // The most urgent first across workspaces, as within one: the names
  // listed before "and N more" are the ones that matter most.
  const all = groups
    .flatMap((g) =>
      g.reminders.map((r) => ({
        ...r,
        group: g,
        asOf: input.asOf(g.workspaceId),
      }))
    )
    .sort(byUrgency)
  const count = all.length
  const urgent = all.some((r) => r.kind === "overdue")
  const headline = urgent
    ? w("attention", { n: count })
    : w("soon", { n: count })
  const first = all[0]
  const url =
    groups.length === 1
      ? count === 1
        ? first.spending
          ? `/spending?w=${encodeURIComponent(first.group.workspaceId)}`
          : `/services/${encodeURIComponent(first.serviceId)}?w=${encodeURIComponent(first.group.workspaceId)}`
        : `/?w=${encodeURIComponent(first.group.workspaceId)}`
      : "/"
  if (!details) return { title: "Dues", body: headline, url }

  const many = groups.length > 1
  const label = (r: (typeof all)[number]) =>
    many ? `${r.name} · ${r.group.workspaceName}` : r.name
  if (count === 1) {
    const money = formatMoney(first.amountMinor, first.currency, { locale })
    if (first.kind === "overdue")
      return {
        title: `${label(first)}: ${w("overdue")}`,
        body: w("ended", { day: day(first.dueOn, locale) }),
        url,
      }
    return {
      title: `${label(first)} · ${when(first, first.asOf, locale)}`,
      body:
        first.renewal === "auto"
          ? w("renewsAuto", { money })
          : w("renewManual", { money }),
      url,
    }
  }
  const listed = all
    .slice(0, LISTED)
    .map((r) => `${label(r)} ${when(r, r.asOf, locale)}`)
  if (count > LISTED) listed.push(w("more", { n: count - LISTED }))
  return { title: headline, body: listed.join(", "), url }
}

/** The words of the test notification. */
export function testDigest(locale: NotifyLocale): Digest {
  const w = deliveryCopy(locale, "reminder")
  return { title: w("test"), body: w("testBody"), url: "/" }
}

/** The words of a channel's test message (not "this device"). */
export function channelTestDigest(locale: NotifyLocale): Digest {
  const w = deliveryCopy(locale, "reminder")
  return { title: w("channelTest"), body: w("channelTestBody"), url: "/" }
}

/**
 * One line per reminder, for channels with room for more than a lock
 * screen (Telegram, ntfy): what, when, how much, and what happens. Only
 * ever used with "names and amounts" on.
 */
export function reminderLines(input: {
  groups: DigestGroup[]
  asOf: (workspaceId: string) => IsoDate
  locale: NotifyLocale
  /** At most this many lines; the rest is only counted. */
  limit: number
}): { lines: string[]; moreCount: number } {
  const { locale } = input
  const w = deliveryCopy(locale, "reminder")
  const groups = input.groups.filter((g) => g.reminders.length > 0)
  const many = groups.length > 1
  const all = groups
    .flatMap((g) =>
      g.reminders.map((r) => ({ r, g, asOf: input.asOf(g.workspaceId) }))
    )
    .sort((a, b) => byUrgency(a.r, b.r))
  const lines = all.slice(0, input.limit).map(({ r, g, asOf }) => {
    const money = formatMoney(r.amountMinor, r.currency, { locale })
    const name = many ? `${r.name} · ${g.workspaceName}` : r.name
    const what =
      r.kind === "overdue"
        ? w("overdue")
        : r.renewal === "auto"
          ? w("auto")
          : w("manual")
    return `${name} — ${when(r, asOf, locale)}, ${money}, ${what}`
  })
  return { lines, moreCount: all.length - lines.length }
}

/** "and N more" in the person's language. */
export function moreWords(locale: NotifyLocale) {
  const w = deliveryCopy(locale, "reminder")
  return (n: number) => w("more", { n })
}

/** "Open Dues" in the person's language. */
export function openWords(locale: NotifyLocale) {
  return deliveryCopy(locale, "reminder")("open")
}
