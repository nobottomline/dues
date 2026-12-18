import { describe, expect, it } from "vitest"
import type { AccountSummary } from "../shared/analytics"
import type { Account, Service } from "../shared/domain"
import { digestFor, remindersFor, type Reminder } from "../shared/notify"

// Renewal reminders: what is due, and how it reads. Synthetic data only.

const asOf = "2026-03-10"
const service = (id: string, name: string) => ({ id, name }) as Service
const account = (id: string, serviceId: string, extra: Partial<Account> = {}) =>
  ({
    id,
    serviceId,
    label: id,
    renewal: "auto",
    archivedAt: null,
    banned: false,
    ...extra,
  }) as Account
const summary = (accountId: string, serviceId: string, ...due: string[]) =>
  ({
    accountId,
    serviceId,
    renewals: due.map((dueOn, i) => ({
      paymentId: `${accountId}-p${i}`,
      dueOn,
      amountMinor: 2000,
      currency: "USD",
      planId: null,
    })),
  }) as AccountSummary

const prefs = { leadDays: 3 as const, onTheDay: true, overdue: true }

describe("remindersFor", () => {
  const services = [service("s1", "Claude"), service("s2", "Netflix")]

  it("picks renewals inside the window, with stable keys", () => {
    const out = remindersFor({
      asOf,
      services,
      accounts: [
        account("a1", "s1"),
        account("a2", "s2", { renewal: "manual" }),
      ],
      summaries: [
        summary("a1", "s1", "2026-03-12", "2026-03-20"),
        summary("a2", "s2", "2026-03-08"),
      ],
      prefs,
    })
    expect(out.map((r) => [r.kind, r.key, r.name])).toEqual([
      ["overdue", "overdue:a2-p0:2026-03-08", "Netflix"],
      ["upcoming", "upcoming:a1-p0:2026-03-12", "Claude"],
    ])
  })

  it("follows the settings", () => {
    const base = {
      asOf,
      services,
      accounts: [account("a1", "s1")],
      summaries: [
        summary("a1", "s1", "2026-03-10", "2026-03-09", "2026-03-11"),
      ],
    }
    expect(
      remindersFor({ ...base, prefs })
        .map((r) => r.kind)
        .sort()
    ).toEqual(["overdue", "today", "upcoming"])
    expect(
      remindersFor({
        ...base,
        prefs: { leadDays: 0, onTheDay: false, overdue: false },
      })
    ).toEqual([])
    expect(
      remindersFor({
        ...base,
        prefs: { leadDays: 0, onTheDay: true, overdue: false },
      }).map((r) => r.kind)
    ).toEqual(["today"])
  })

  it("leaves out archived, banned and non-renewing accounts", () => {
    const out = remindersFor({
      asOf,
      services,
      accounts: [
        account("a1", "s1", { archivedAt: "2026-01-01T00:00:00Z" }),
        account("a2", "s1", { banned: true }),
        account("a3", "s2", { renewal: "off" }),
      ],
      summaries: [
        summary("a1", "s1", "2026-03-11"),
        summary("a2", "s1", "2026-03-11"),
        summary("a3", "s2", "2026-03-11"),
      ],
      prefs,
    })
    expect(out).toEqual([])
  })

  it("names the account when a service has several", () => {
    const out = remindersFor({
      asOf,
      services,
      accounts: [account("work", "s1"), account("home", "s1")],
      summaries: [summary("work", "s1", "2026-03-11")],
      prefs,
    })
    expect(out[0].name).toBe("Claude (work)")
  })
})

describe("digestFor", () => {
  const reminder = (r: Partial<Reminder>): Reminder => ({
    key: "k",
    kind: "upcoming",
    accountId: "a",
    serviceId: "s",
    name: "Claude",
    serviceName: "Claude",
    accountLabel: "",
    dueOn: "2026-03-11",
    amountMinor: 2000,
    currency: "USD",
    renewal: "auto",
    ...r,
  })
  const group = (reminders: Reminder[], id = "w1", name = "Home") => ({
    workspaceId: id,
    workspaceName: name,
    reminders,
  })
  const at = () => asOf

  it("says one renewal in full and opens its service", () => {
    expect(
      digestFor({
        groups: [group([reminder({})])],
        asOf: at,
        locale: "en",
        details: true,
      })
    ).toEqual({
      title: "Claude · tomorrow",
      body: "Renews automatically: $20",
      url: "/services/s?w=w1",
    })
    expect(
      digestFor({
        groups: [group([reminder({ renewal: "manual", dueOn: "2026-03-13" })])],
        asOf: at,
        locale: "ru",
        details: true,
      })?.title
    ).toBe("Claude · через 3 дня")
  })

  it("lists several, most urgent first, in Russian plural forms", () => {
    const many = [
      reminder({ kind: "overdue", name: "Cursor", dueOn: "2026-03-08" }),
      reminder({ name: "Claude" }),
      reminder({ name: "Netflix", dueOn: "2026-03-12" }),
      reminder({ name: "iCloud", dueOn: "2026-03-13" }),
      reminder({ name: "Figma", dueOn: "2026-03-13" }),
    ]
    const ru = digestFor({
      groups: [group(many)],
      asOf: at,
      locale: "ru",
      details: true,
    })!
    expect(ru.title).toBe("5 подписок требуют внимания")
    expect(ru.body).toBe(
      "Cursor просрочено, Claude завтра, Netflix через 2 дня, и ещё 2"
    )
    expect(ru.url).toBe("/?w=w1")
    expect(
      digestFor({
        groups: [group(many.slice(1, 3))],
        asOf: at,
        locale: "ru",
        details: true,
      })!.title
    ).toBe("2 продления скоро")
  })

  it("hides names and amounts when asked", () => {
    const out = digestFor({
      groups: [group([reminder({})]), group([reminder({})], "w2", "Work")],
      asOf: at,
      locale: "en",
      details: false,
    })
    expect(out).toEqual({ title: "Dues", body: "2 renewals soon", url: "/" })
  })

  it("names workspaces when the digest spans several", () => {
    const out = digestFor({
      groups: [
        group([reminder({})]),
        group([reminder({ name: "Figma" })], "w2", "Work"),
      ],
      asOf: at,
      locale: "en",
      details: true,
    })!
    expect(out.body).toBe("Claude · Home tomorrow, Figma · Work tomorrow")
  })

  it("says nothing when nothing is due", () => {
    expect(
      digestFor({ groups: [group([])], asOf: at, locale: "en", details: true })
    ).toBeNull()
  })
})
