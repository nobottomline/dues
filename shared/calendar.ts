/**
 * The renewals calendar: what a subscribed calendar app shows for one
 * workspace. Pure, built from the same derived renewals as the Overview and
 * the reminders, so the calendar never says anything the ledger does not.
 *
 * One all-day event per renewal: the next one of every chain (nothing is
 * projected beyond it: the ledger does not know it yet), an overdue one
 * while its grace window is open, and the ones recorded lately, which stay
 * on the day they were due instead of vanishing when the payment is
 * recorded. An event's UID comes from the payment it continues and the day
 * it is due, so a client that refreshes keeps one event per renewal.
 */
import {
  DEFAULT_GRACE_DAYS,
  renewedLinks,
  type AccountSummary,
  type LedgerRow,
} from "./analytics"
import { addDays, type IsoDate } from "./dates"
import { deliveryCopy } from "./delivery-copy"
import type { Account, Plan, Service } from "./domain"
import { icsDate, type IcsCalendar } from "./ics"
import { formatMoney, type CurrencyCode } from "./money"
import { renewalNames, type NotifyLocale } from "./notify"

/** Recorded renewals stay this many days back. */
export const PAST_DAYS = 31
/** Renewals are listed up to this many days ahead. */
export const AHEAD_DAYS = 366
/** How often calendar apps are asked to look again. */
export const REFRESH = "PT4H"

export type CalendarEntryKind = "upcoming" | "overdue" | "renewed"

export type CalendarEntry = {
  uid: string
  kind: CalendarEntryKind
  date: IsoDate
  summary: string
  description: string
  url: string
}

export type CalendarInput = {
  workspaceId: string
  workspaceName: string
  /** The workspace's today. */
  asOf: IsoDate
  rows: LedgerRow[]
  summaries: AccountSummary[]
  accounts: Account[]
  services: Service[]
  plans: Plan[]
  locale: NotifyLocale
  /** Amounts in the text (a third-party calendar sees all of it). */
  amounts: boolean
  /** The server's public origin, for links back to Dues. */
  origin: string
}

/** One formatter per language: building one costs far more than using it. */
const longDays = new Map<string, Intl.DateTimeFormat>()

function longDay(date: IsoDate, locale: NotifyLocale) {
  let format = longDays.get(locale)
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    })
    if (longDays.size >= 32) longDays.clear()
    longDays.set(locale, format)
  }
  return format.format(new Date(`${date}T00:00:00Z`))
}

/** A UID that is the same on every refresh, and unique across workspaces. */
export function renewalUid(
  workspaceId: string,
  paymentId: string,
  dueOn: IsoDate
) {
  // Ids are UUIDs, but an imported ledger may carry anything: percent-
  // encoding keeps every id distinct and the line plain.
  return `${encodeURIComponent(paymentId)}-${icsDate(dueOn)}@${encodeURIComponent(workspaceId)}.dues`
}

export function calendarEntries(input: CalendarInput): CalendarEntry[] {
  const { asOf, locale, amounts } = input
  const w = deliveryCopy(locale, "calendar")
  const reminder = deliveryCopy(locale, "reminder")
  const services = new Map(input.services.map((s) => [s.id, s]))
  const plans = new Map(input.plans.map((p) => [p.id, p]))
  const names = renewalNames(input.accounts, input.services)
  const summaries = new Map(input.summaries.map((s) => [s.accountId, s]))
  const until = addDays(asOf, AHEAD_DAYS)
  const since = addDays(asOf, -PAST_DAYS)
  // Each account's rows, grouped once rather than filtered per account.
  const rowsOf = new Map<string, LedgerRow[]>()
  for (const r of input.rows) {
    const list = rowsOf.get(r.accountId)
    if (list) list.push(r)
    else rowsOf.set(r.accountId, [r])
  }

  const out: CalendarEntry[] = []
  for (const account of input.accounts) {
    // The same accounts the reminders leave out: archived, banned and
    // no longer renewing ones (their past renewals included).
    if (account.archivedAt || account.banned || account.renewal === "off")
      continue
    const service = services.get(account.serviceId)
    if (!service) continue
    const name = names.get(account.id) ?? service.name
    const url = `${input.origin}/services/${encodeURIComponent(service.id)}?w=${encodeURIComponent(input.workspaceId)}`
    const money = (minor: number, currency: CurrencyCode) =>
      formatMoney(minor, currency, { locale })
    const title = (text: string, minor: number, currency: CurrencyCode) =>
      amounts ? `${text} · ${money(minor, currency)}` : text
    const details = (lines: (string | false | null)[]) =>
      [...lines, w("open", { url })].filter(Boolean).join("\n")
    const planName = (id: string | null) => (id && plans.get(id)?.name) || null

    // Next renewals (and overdue ones), as the Overview lists them.
    for (const r of summaries.get(account.id)?.renewals ?? []) {
      if (r.dueOn > until) continue
      const plan = planName(r.planId)
      const overdue = r.dueOn < asOf
      out.push({
        uid: renewalUid(input.workspaceId, r.paymentId, r.dueOn),
        kind: overdue ? "overdue" : "upcoming",
        date: r.dueOn,
        summary: overdue
          ? w("overdue", { name })
          : title(
              account.renewal === "auto"
                ? w("renews", { name })
                : w("renew", { name }),
              r.amountMinor,
              r.currency
            ),
        description: details([
          overdue
            ? reminder("ended", { day: longDay(r.dueOn, locale) })
            : account.renewal === "auto"
              ? w("auto")
              : w("manual"),
          plan && w("plan", { name: plan }),
          amounts && w("amount", { money: money(r.amountMinor, r.currency) }),
        ]),
        url,
      })
    }

    // Renewals recorded lately (or early, ahead of their day): the same
    // event, now saying it is done.
    const grace = service.graceDays ?? DEFAULT_GRACE_DAYS
    for (const link of renewedLinks(
      account.id,
      rowsOf.get(account.id) ?? [],
      grace
    )) {
      if (link.dueOn < since || link.dueOn > until) continue
      const { next } = link
      const plan = planName(next.planId)
      out.push({
        uid: renewalUid(input.workspaceId, link.previous.id, link.dueOn),
        kind: "renewed",
        date: link.dueOn,
        summary: title(w("renewed", { name }), next.amountMinor, next.currency),
        description: details([
          w("paid", { day: longDay(next.paidOn, locale) }),
          plan && w("plan", { name: plan }),
          amounts &&
            w("amount", { money: money(next.amountMinor, next.currency) }),
        ]),
        url,
      })
    }
  }
  // A stable order: the same ledger always makes the same bytes.
  return out.sort((a, b) =>
    a.date < b.date
      ? -1
      : a.date > b.date
        ? 1
        : a.uid < b.uid
          ? -1
          : a.uid > b.uid
            ? 1
            : 0
  )
}

/**
 * The whole calendar. `stamp` is when its content last changed: it is the
 * DTSTAMP and LAST-MODIFIED of every event, so the same content is always
 * the same bytes (and the same ETag).
 */
export function renewalCalendar(
  input: CalendarInput,
  stamp: Date | string,
  entries: CalendarEntry[] = calendarEntries(input)
): IcsCalendar {
  const w = deliveryCopy(input.locale, "calendar")
  return {
    prodId: "-//Dues//Renewals//EN",
    name: `Dues · ${input.workspaceName}`,
    description: w("about"),
    refresh: REFRESH,
    events: entries.map((e) => ({
      uid: e.uid,
      date: e.date,
      summary: e.summary,
      description: e.description,
      url: e.url,
      stamp,
      lastModified: stamp,
      // A published snapshot, not a scheduling message: clients replace
      // the whole calendar on every refresh, so there is nothing to order.
      sequence: 0,
    })),
  }
}
