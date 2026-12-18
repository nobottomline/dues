import ICAL from "ical.js"
import { describe, expect, it } from "vitest"
import {
  buildLedger,
  summarizeAccount,
  type LedgerRow,
} from "../shared/analytics"
import {
  calendarEntries,
  renewalCalendar,
  type CalendarInput,
} from "../shared/calendar"
import { addDays } from "../shared/dates"
import type { Account, Payment, Plan, Service } from "../shared/domain"
import {
  escapeText,
  foldLine,
  icsDateTime,
  renderCalendar,
} from "../shared/ics"

// The renewals calendar: the iCalendar writer, and which events a ledger
// makes. Synthetic data only.

// ical.js predates RFC 7986 and treats unknown properties as opaque: tell
// it the calendar's name and description are text, as clients read them.
for (const name of ["name", "x-wr-calname", "x-wr-caldesc"])
  ICAL.design.icalendar.property[name] = { defaultType: "text" }

const encoder = new TextEncoder()
const octets = (s: string) => encoder.encode(s).length

describe("iCalendar writer", () => {
  it("escapes text values and drops control characters", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf")
    expect(escapeText("x\u0000y\u001bz\u007f\tw")).toBe("xyz\tw")
    // A name cannot smuggle in a property of its own.
    expect(escapeText("Evil\r\nATTACH:http://x")).toBe("Evil\\nATTACH:http://x")
  })

  it("folds at 75 octets without splitting a character", () => {
    const ascii = `SUMMARY:${"a".repeat(200)}`
    const folded = foldLine(ascii).split("\r\n")
    expect(folded.every((l) => octets(l) <= 75)).toBe(true)
    expect(folded.slice(1).every((l) => l.startsWith(" "))).toBe(true)
    expect(folded.map((l, i) => (i ? l.slice(1) : l)).join("")).toBe(ascii)

    // Cyrillic (2 octets), CJK (3) and emoji (4, a surrogate pair).
    for (const char of ["я", "語", "🎉"]) {
      const line = `SUMMARY:${char.repeat(80)}`
      const parts = foldLine(line).split("\r\n")
      expect(parts.every((l) => octets(l) <= 75)).toBe(true)
      // Every piece is whole UTF-8 (no replacement characters on decode).
      for (const part of parts)
        expect(
          new TextDecoder("utf-8", { fatal: true }).decode(encoder.encode(part))
        ).toBe(part)
      expect(parts.map((l, i) => (i ? l.slice(1) : l)).join("")).toBe(line)
    }
    expect(foldLine("SHORT:x")).toBe("SHORT:x")
    expect(foldLine("X".repeat(75))).toBe("X".repeat(75))
    expect(foldLine("X".repeat(76))).toBe(`${"X".repeat(75)}\r\n X`)
  })

  it("writes UTC times and all-day dates", () => {
    expect(icsDateTime("2026-11-28T09:30:15.123Z")).toBe("20261128T093015Z")
    const text = renderCalendar({
      prodId: "-//Test//EN",
      name: "Test",
      refresh: "PT4H",
      events: [
        {
          uid: "u1@test",
          date: "2026-12-31",
          summary: "Year end",
          lastModified: "2026-11-28T00:00:00Z",
          stamp: "2026-11-28T00:00:00Z",
          sequence: 0,
        },
      ],
    })
    expect(text).toContain("DTSTART;VALUE=DATE:20261231\r\n")
    // The end is exclusive: the next day, across a year boundary.
    expect(text).toContain("DTEND;VALUE=DATE:20270101\r\n")
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true)
    expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/)
  })

  it("keeps an empty calendar valid", () => {
    const text = renderCalendar({
      prodId: "-//Test//EN",
      name: "Empty",
      refresh: "PT4H",
      events: [],
    })
    const calendar = new ICAL.Component(ICAL.parse(text))
    expect(calendar.getAllSubcomponents("vevent")).toHaveLength(0)
    expect(calendar.getAllSubcomponents("vtimezone")).toHaveLength(1)
  })
})

/* ------------------------------- Events -------------------------------- */

const ASOF = "2026-11-28"
const WS = "0b7c2a6e-1d1e-4a8e-9c3b-2f1f2e3d4c5b"
const service = (id: string, name: string, graceDays: number | null = null) =>
  ({
    id,
    name,
    website: null,
    category: null,
    color: null,
    icon: null,
    iconVersion: null,
    graceDays,
    notes: null,
    createdAt: "",
  }) satisfies Service
const account = (
  id: string,
  serviceId: string,
  patch: Partial<Account> = {}
): Account => ({
  id,
  serviceId,
  label: id,
  login: "person@example.com",
  intervalUnit: "month",
  intervalCount: 1,
  renewal: "auto",
  notes: "secret note",
  kycVerified: false,
  banned: false,
  bannedOn: null,
  defaultMethodId: null,
  reimburseById: null,
  archivedAt: null,
  createdAt: "",
  ...patch,
})
let seq = 0
/** A monthly payment whose period ends on `end`. */
const paid = (
  accountId: string,
  end: string,
  patch: Partial<Payment> = {}
): Payment => {
  const start = addDays(end, -30)
  return {
    id: `pay-${++seq}`,
    accountId,
    planId: null,
    kind: "subscription",
    status: "paid",
    paidOn: start,
    amountMinor: 2000,
    currency: "USD",
    periodStart: start,
    periodEnd: end,
    seats: 1,
    channel: null,
    externalId: null,
    source: "manual",
    sourceTitle: null,
    sourceUrl: null,
    faceAmountMinor: null,
    faceCurrency: null,
    creditAmountMinor: null,
    creditCurrency: null,
    refundOfId: null,
    duplicateOfId: null,
    methodId: null,
    reimburseById: null,
    budgetId: null,
    offBudget: false,
    fromBalance: false,
    note: "private payment note",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...patch,
  }
}

function input(
  services: Service[],
  accounts: Account[],
  payments: Payment[],
  patch: Partial<CalendarInput> = {}
): CalendarInput {
  const rows: LedgerRow[] = buildLedger(
    payments,
    new Map(accounts.map((a) => [a.id, a])),
    (amount) => amount
  )
  const grace = new Map(services.map((s) => [s.id, s.graceDays ?? 3]))
  const plans: Plan[] = [
    {
      id: "plan-pro",
      serviceId: "s-claude",
      name: "Pro",
      rank: 10,
      priceMinor: null,
      currency: null,
    },
  ]
  return {
    workspaceId: WS,
    workspaceName: "Home; family, \\ budget",
    asOf: ASOF,
    rows,
    summaries: accounts.map((a) =>
      summarizeAccount(
        a,
        rows,
        new Map(plans.map((p) => [p.id, p])),
        ASOF,
        (n) => n,
        grace.get(a.serviceId)
      )
    ),
    accounts,
    services,
    plans,
    locale: "en",
    amounts: true,
    origin: "https://dues.example.com",
    ...patch,
  }
}

describe("renewal events", () => {
  const claude = service("s-claude", "Claude")
  const cursor = service("s-cursor", "Cursor")
  const netflix = service("s-netflix", "Netflix")

  it("lists the next renewal of each chain, named as reminders name them", () => {
    const accounts = [
      account("work", "s-claude"),
      account("home", "s-claude", { renewal: "manual" }),
      account("solo", "s-netflix"),
    ]
    const payments = [
      paid("work", addDays(ASOF, 5), { planId: "plan-pro" }),
      paid("home", addDays(ASOF, 9), { amountMinor: 1999 }),
      paid("solo", addDays(ASOF, 20), { currency: "EUR" }),
    ]
    const entries = calendarEntries(
      input([claude, netflix], accounts, payments)
    )
    expect(entries.map((e) => [e.date, e.kind, e.summary])).toEqual([
      [addDays(ASOF, 5), "upcoming", "Claude (work) renews · $20"],
      [addDays(ASOF, 9), "upcoming", "Renew Claude (home) · $19.99"],
      [addDays(ASOF, 20), "upcoming", "Netflix renews · €20"],
    ])
    const work = entries[0]
    expect(work.uid).toBe(`${payments[0].id}-20261203@${WS}.dues`)
    expect(work.url).toBe(`https://dues.example.com/services/s-claude?w=${WS}`)
    expect(work.description).toContain("Plan: Pro")
    expect(work.description).toContain(
      `Open in Dues: https://dues.example.com/services/s-claude?w=${WS}`
    )
    // Nothing private: no login, notes or payment notes.
    for (const e of entries)
      expect(`${e.summary}${e.description}`).not.toMatch(
        /person@example|secret note|private payment/
      )
  })

  it("leaves out archived, banned and non-renewing accounts", () => {
    const accounts = [
      account("gone", "s-claude", { archivedAt: "2026-11-01T00:00:00Z" }),
      account("banned", "s-cursor", { banned: true, bannedOn: "2026-11-20" }),
      account("off", "s-netflix", { renewal: "off" }),
    ]
    const payments = [
      paid("gone", addDays(ASOF, 3)),
      paid("banned", addDays(ASOF, 3)),
      // A renewal recorded last week does not show either.
      paid("off", addDays(ASOF, -7)),
      paid("off", addDays(ASOF, 23), { periodStart: addDays(ASOF, -7) }),
    ]
    expect(
      calendarEntries(input([claude, cursor, netflix], accounts, payments))
    ).toEqual([])
  })

  it("marks a renewal overdue inside the grace window, then drops it", () => {
    const accounts = [account("late", "s-cursor", { renewal: "manual" })]
    const inGrace = calendarEntries(
      input([cursor], accounts, [paid("late", addDays(ASOF, -2))])
    )
    expect(inGrace).toMatchObject([
      { kind: "overdue", summary: "Cursor: renewal not recorded" },
    ])
    expect(inGrace[0].description).toContain(
      "The period ended on November 26, 2026"
    )
    expect(
      calendarEntries(
        input([cursor], accounts, [paid("late", addDays(ASOF, -5))])
      )
    ).toEqual([])
    // A long grace keeps it even past the month the calendar looks back.
    const patient = service("s-cursor", "Cursor", 60)
    expect(
      calendarEntries(
        input([patient], accounts, [paid("late", addDays(ASOF, -40))])
      )
    ).toMatchObject([{ kind: "overdue" }])
  })

  it("keeps a recorded renewal on its day under the same UID", () => {
    const accounts = [account("main", "s-claude")]
    const first = paid("main", addDays(ASOF, 4))
    const before = calendarEntries(input([claude], accounts, [first]))
    expect(before).toMatchObject([{ kind: "upcoming", date: addDays(ASOF, 4) }])

    // Paid two days early: the event stays on its day, now done, and the
    // next renewal appears a period later.
    const second = paid("main", addDays(ASOF, 34), {
      paidOn: addDays(ASOF, -2),
      periodStart: addDays(ASOF, 4),
      periodEnd: addDays(ASOF, 34),
      amountMinor: 2200,
    })
    const after = calendarEntries(input([claude], accounts, [first, second]))
    expect(after.map((e) => [e.uid, e.kind, e.date, e.summary])).toEqual([
      [before[0].uid, "renewed", addDays(ASOF, 4), "Claude renewed · $22"],
      [
        `${second.id}-${addDays(ASOF, 34).replace(/-/g, "")}@${WS}.dues`,
        "upcoming",
        addDays(ASOF, 34),
        "Claude renews · $22",
      ],
    ])
    expect(after[0].description).toContain("Renewed on November 26, 2026.")
  })

  it("looks a month back and a year ahead", () => {
    const accounts = [
      account("old", "s-claude"),
      account("yearly", "s-netflix", { intervalUnit: "year" }),
    ]
    // A chain renewed 40 days ago and again since: only the recent link shows.
    const payments = [
      paid("old", addDays(ASOF, -40)),
      paid("old", addDays(ASOF, -10), { periodStart: addDays(ASOF, -40) }),
      paid("old", addDays(ASOF, 20), { periodStart: addDays(ASOF, -10) }),
      paid("yearly", addDays(ASOF, 400), { periodStart: addDays(ASOF, 35) }),
    ]
    const entries = calendarEntries(
      input([claude, netflix], accounts, payments)
    )
    expect(entries.map((e) => [e.kind, e.date])).toEqual([
      ["renewed", addDays(ASOF, -10)],
      ["upcoming", addDays(ASOF, 20)],
    ])
  })

  it("hides amounts and speaks Russian when asked", () => {
    const accounts = [
      account("a", "s-claude"),
      account("b", "s-cursor", { renewal: "manual" }),
    ]
    const payments = [
      paid("a", addDays(ASOF, 1), { currency: "RUB", amountMinor: 199000 }),
      paid("b", addDays(ASOF, 2)),
    ]
    const ru = calendarEntries(
      input([claude, cursor], accounts, payments, {
        locale: "ru",
        amounts: false,
      })
    )
    expect(ru.map((e) => e.summary)).toEqual([
      "Claude: автопродление",
      "Продлить Cursor",
    ])
    for (const e of ru) {
      expect(e.description).not.toMatch(/₽|\$|Сумма/)
      expect(e.description).toContain("Открыть в Dues:")
    }
    const withMoney = calendarEntries(
      input([claude, cursor], accounts, payments, { locale: "ru" })
    )
    expect(withMoney[0].summary).toMatch(/^Claude: автопродление · 1\s990\s₽$/)
  })

  it("is the same calendar for the same ledger, whatever the order", () => {
    const accounts = [account("x", "s-claude"), account("y", "s-netflix")]
    const payments = [paid("x", addDays(ASOF, 3)), paid("y", addDays(ASOF, 3))]
    const a = renderCalendar(
      renewalCalendar(
        input([claude, netflix], accounts, payments),
        "2026-11-28T08:00:00Z"
      )
    )
    const b = renderCalendar(
      renewalCalendar(
        input(
          [netflix, claude],
          [...accounts].reverse(),
          [...payments].reverse()
        ),
        "2026-11-28T08:00:00Z"
      )
    )
    expect(b).toBe(a)
  })

  it("pairs seats the way the Overview does, one UID each", () => {
    // Two seats of one plan for the same period, one of them renewed: the
    // Overview and the calendar must agree on which, whatever the order.
    const accounts = [account("team", "s-claude")]
    const end = addDays(ASOF, -2)
    const a = paid("team", end, { id: "seat-b", paidOn: addDays(end, -30) })
    const b = paid("team", end, { id: "seat-a", paidOn: addDays(end, -29) })
    const next = paid("team", addDays(end, 30), {
      id: "seat-next",
      paidOn: addDays(end, -1),
      periodStart: end,
    })
    for (const order of [
      [a, b, next],
      [next, b, a],
      [b, next, a],
    ]) {
      const entries = calendarEntries(input([claude], accounts, order))
      const uids = entries.map((e) => e.uid)
      expect(new Set(uids).size).toBe(uids.length)
      // The seat paid first is the one renewed, as in summarizeAccount.
      expect(entries.map((e) => [e.kind, e.uid.split("-2026")[0]])).toEqual([
        ["overdue", "seat-a"],
        ["renewed", "seat-b"],
        ["upcoming", "seat-next"],
      ])
    }
  })

  it("keeps odd ids from breaking a line", () => {
    const accounts = [account("x", "s-claude")]
    const payments = [paid("x", addDays(ASOF, 3), { id: "imp\r\nATTACH:x" })]
    const text = renderCalendar(
      renewalCalendar(input([claude], accounts, payments), ASOF)
    )
    expect(text).toContain(`UID:imp%0D%0AATTACH%3Ax-20261201@${WS}.dues\r\n`)
    expect(text).not.toMatch(/^ATTACH/m)
  })

  it("makes a calendar a real parser reads back", () => {
    const accounts = [account("x", "s-claude")]
    const payments = [paid("x", addDays(ASOF, 3), { planId: "plan-pro" })]
    const text = renderCalendar(
      renewalCalendar(
        input([claude], accounts, payments),
        "2026-11-28T08:00:00Z"
      )
    )
    const calendar = new ICAL.Component(ICAL.parse(text))
    expect(calendar.getFirstPropertyValue("version")).toBe("2.0")
    expect(calendar.getFirstPropertyValue("method")).toBe("PUBLISH")
    // Calendar names are TEXT (RFC 7986 NAME; X-WR-CALNAME as Apple,
    // Google and Outlook read it), so they unescape back to the original.
    expect(calendar.getFirstPropertyValue("name")).toBe(
      "Dues · Home; family, \\ budget"
    )
    expect(calendar.getFirstPropertyValue("x-wr-calname")).toBe(
      "Dues · Home; family, \\ budget"
    )
    expect(calendar.getFirstProperty("refresh-interval")?.type).toBe("duration")
    const [vevent] = calendar.getAllSubcomponents("vevent")
    const event = new ICAL.Event(vevent)
    expect(event.summary).toBe("Claude renews · $20")
    expect(event.startDate.isDate).toBe(true)
    expect(event.startDate.toString()).toBe(addDays(ASOF, 3))
    expect(event.endDate.toString()).toBe(addDays(ASOF, 4))
    expect(event.sequence).toBe(0)
    expect(event.uid).toBe(`${payments[0].id}-20261201@${WS}.dues`)
    expect(vevent.getFirstPropertyValue("dtstamp")?.toString()).toBe(
      "2026-11-28T08:00:00Z"
    )
    expect(event.description.split("\n")).toEqual([
      "Renews automatically.",
      "Plan: Pro",
      "Amount: $20",
      `Open in Dues: https://dues.example.com/services/s-claude?w=${WS}`,
    ])
  })
})
