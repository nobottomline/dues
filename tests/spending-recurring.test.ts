import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  entryClassifyInput,
  manualEntryInput,
  moneyAccountInput,
} from "../shared/spending"
import {
  mergeRecurring,
  recurringCharges,
  recurringParts,
  type Entry,
} from "../shared/spending"
import { monthKey } from "../shared/dates"
import { merchantKey } from "../shared/merchant"
import { accountInput, paymentInput, serviceInput } from "../shared/domain"
import { createDb, runMigrations, type Db } from "../server/db/client"
import { entries, splits } from "../server/db/schema"
import { eq } from "drizzle-orm"
import { SpendingStore } from "../server/spending"
import { Store } from "../server/store"

/** The categories a charge must be in to look like a subscription. */
const DIGITAL = new Set([
  "cat-digital_goods",
  "cat-hosting",
  "cat-connectivity",
])

/** A deterministic pseudo-random sequence, so a failure can be replayed. */
function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31
    return seed / 2 ** 31
  }
}

describe("recurring charges from months", () => {
  it("say what reading every line says", () => {
    const next = random(7)
    const pick = <T>(list: readonly T[]) =>
      list[Math.floor(next() * list.length)]
    const names = [
      "Example Host",
      "example host ",
      "Cloud Box",
      "Мобильная связь",
    ]
    const categories = [
      "cat-hosting",
      "cat-connectivity",
      "cat-digital_goods",
      "cat-groceries",
      null,
    ]
    const entries: Entry[] = []
    for (let i = 0; i < 600; i++) {
      const month = String(1 + Math.floor(next() * 12)).padStart(2, "0")
      const day = String(1 + Math.floor(next() * 28)).padStart(2, "0")
      entries.push({
        id: `e${i}`,
        occurredOn: `2026-${month}-${day}`,
        state: next() < 0.9 ? "posted" : "pending",
        amountMinor: next() < 0.95 ? -Math.floor(next() * 90000) - 1 : 5000,
        currency: pick(["RUB", "USD"]),
        description: pick(names),
        payee: next() < 0.2 ? pick(names) : null,
        splits: [
          {
            purpose: next() < 0.85 ? "spend" : "income",
            categoryId: pick(categories),
            paymentId: next() < 0.1 ? "p1" : null,
          },
        ],
      } as unknown as Entry)
    }
    // Lines come newest first, as the store lists them.
    entries.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))
    // What the cache does: each month counted on its own, once, then the
    // months merged. It must say exactly what reading every line says.
    const months = [...new Set(entries.map((e) => monthKey(e.occurredOn)))]
    const apart = months.map((m) => {
      const own = entries.filter((e) => monthKey(e.occurredOn) === m)
      const parts = recurringParts(own)
      expect([...parts.keys()]).toEqual(own.length ? [m] : [])
      return parts.get(m) ?? new Map()
    })
    const merged = mergeRecurring(apart)
    expect(merged).toEqual(recurringCharges(entries))
    expect(merged.length).toBeGreaterThan(2)
    // Each group is named by its earliest line, across every month, so
    // the name a charge is shown under does not move as months are added.
    const groupOf = (e: Entry) =>
      `${e.currency}|${e.payee?.trim().toLocaleLowerCase("ru") ?? merchantKey(e.description)}`
    const counted = entries.filter(
      (e) =>
        e.state === "posted" &&
        e.splits[0]?.purpose === "spend" &&
        !e.splits[0].paymentId &&
        e.amountMinor < 0 &&
        DIGITAL.has(e.splits[0].categoryId ?? "")
    )
    for (const charge of merged) {
      const named = counted.find((e) => e.id === charge.key)!
      const earliest = counted
        .filter((e) => groupOf(e) === groupOf(named))
        .reduce((a, e) =>
          e.occurredOn < a.occurredOn ||
          (e.occurredOn === a.occurredOn && e.id < a.id)
            ? e
            : a
        )
      expect(charge.key).toBe(earliest.id)
    }
  })
})

describe("recurring charges in the spending view", () => {
  let spending: SpendingStore
  let store: Store
  let card: string

  beforeEach(() => {
    const { db } = createDb(":memory:")
    runMigrations(db, "drizzle")
    store = new Store(db)
    spending = new SpendingStore(db, store)
    card = spending.createAccount(
      moneyAccountInput.parse({ name: "Card", currency: "RUB" })
    ).id
  })

  const hosting = (occurredOn: string, description = "Example Host") =>
    spending.addEntry(
      manualEntryInput.parse({
        accountId: card,
        occurredOn,
        amountMinor: -90000,
        description,
        purpose: "spend",
        categoryId: "cat-hosting",
      })
    )
  const view = (month: string) =>
    spending.view({
      month,
      range: "month",
      currency: "RUB",
      today: "2026-12-04",
      convert: (amount, from, to) => (from === to ? amount : null),
      ratesVersion: 0,
    })

  it("look at the twelve months that end with a past month", () => {
    hosting("2025-12-05")
    hosting("2026-01-05")
    hosting("2026-02-05")
    // After the month on screen: not part of what it shows.
    hosting("2026-11-05")
    expect(view("2026-02").recurring).toMatchObject([
      { name: "Example Host", count: 3, months: 3, lastOn: "2026-02-05" },
    ])
    // A year earlier, only one month had the charge.
    expect(view("2025-12").recurring).toEqual([])
  })

  it("never read the whole ledger or every line of the window", () => {
    hosting("2026-11-05")
    const payments = vi.spyOn(store, "listPayments")
    const lines = vi.spyOn(spending, "listEntries")
    view("2026-12")
    expect(payments).not.toHaveBeenCalled()
    // Months already counted are not read again; the month's budgets read
    // its own lines only.
    lines.mockClear()
    view("2026-12")
    expect(lines.mock.calls).toEqual([
      [{ from: "2026-12-01", to: "2026-12-31" }],
    ])
  })

  it("look at the same twelve months for a year and for all time", () => {
    hosting("2026-11-05")
    hosting("2026-12-02")
    // Over a year old: outside the window either way.
    hosting("2025-01-05")
    const period = (range: "year" | "all") =>
      spending.view({
        month: "2026-06",
        range,
        currency: "RUB",
        today: "2026-12-04",
        convert: (amount, from, to) => (from === to ? amount : null),
        ratesVersion: 0,
      }).recurring
    expect(period("year")).toMatchObject([{ count: 2, lastOn: "2026-12-02" }])
    expect(period("all")).toMatchObject([{ count: 2, lastOn: "2026-12-02" }])
  })

  it("keep equal charges in the order of their latest line", () => {
    // Same count and amount: the one charged last comes first.
    hosting("2026-09-03", "Alpha Cloud")
    hosting("2026-10-03", "Alpha Cloud")
    hosting("2026-09-10", "Beta Cloud")
    hosting("2026-11-10", "Beta Cloud")
    hosting("2026-10-20", "Gamma Cloud")
    hosting("2026-11-01", "Gamma Cloud")
    expect(view("2026-12").recurring.map((r) => r.name)).toEqual([
      "Beta Cloud",
      "Gamma Cloud",
      "Alpha Cloud",
    ])
  })

  it("end with the current month when the period is ahead of it", () => {
    hosting("2026-11-05")
    hosting("2026-12-02")
    hosting("2027-01-05")
    expect(view("2027-01").recurring).toMatchObject([
      { count: 2, lastOn: "2026-12-02" },
    ])
  })

  it("follow a line classified again in a month already counted", () => {
    hosting("2026-11-05")
    const shop = spending.addEntry(
      manualEntryInput.parse({
        accountId: card,
        occurredOn: "2026-12-02",
        amountMinor: -90000,
        description: "Example Host",
        purpose: "spend",
        categoryId: "cat-groceries",
      })
    )
    expect(view("2026-12").recurring).toEqual([])
    spending.classifyEntry(
      shop.id,
      entryClassifyInput.parse({ purpose: "spend", categoryId: "cat-hosting" })
    )
    expect(view("2026-12").recurring).toMatchObject([
      { name: "Example Host", count: 2, months: 2 },
    ])
  })

  it("follow a line written into a month already counted", () => {
    hosting("2026-10-05")
    expect(view("2026-12").recurring).toEqual([])
    hosting("2026-11-05", "Example Host Pro")
    hosting("2026-12-01", "Example Host Pro")
    expect(view("2026-12").recurring).toMatchObject([
      { name: "Example Host Pro", count: 2, months: 2 },
    ])
  })
})

describe("the default spending currency", () => {
  it("is the currency of the accounts with the most lines", () => {
    const { db } = createDb(":memory:")
    runMigrations(db, "drizzle")
    const spending = new SpendingStore(db, new Store(db))
    expect(spending.busiestCurrency()).toBeNull()
    const account = (name: string, currency: string) =>
      spending.createAccount(moneyAccountInput.parse({ name, currency })).id
    const line = (accountId: string) =>
      spending.addEntry(
        manualEntryInput.parse({
          accountId,
          occurredOn: "2026-11-02",
          amountMinor: -1000,
          description: "Shop",
        })
      )
    const dollars = account("A dollars", "USD")
    const roubles = account("B roubles", "RUB")
    const more = account("C roubles", "RUB")
    // A tie goes to the first account by name.
    expect(spending.busiestCurrency()).toBe("USD")
    line(dollars)
    line(dollars)
    line(roubles)
    expect(spending.busiestCurrency()).toBe("USD")
    line(more)
    line(more)
    // Two accounts in one currency add up.
    expect(spending.busiestCurrency()).toBe("RUB")
  })
})

/**
 * A subscription payment is counted once: from the statement line that
 * paid it when there is one, wherever that line sits, and from the payment
 * itself when no posted line explains it.
 */
describe("a subscription charge across a month boundary", () => {
  let db: Db
  let store: Store
  let spending: SpendingStore
  let seat: string
  let card: string

  beforeEach(() => {
    db = createDb(":memory:").db
    runMigrations(db, "drizzle")
    store = new Store(db)
    spending = new SpendingStore(db, store)
    const service = store.createService(serviceInput.parse({ name: "Tool" })).id
    seat = store.createAccount(
      accountInput.parse({ serviceId: service, label: "Seat" })
    ).id
    card = spending.createAccount(
      moneyAccountInput.parse({ name: "Card", currency: "RUB" })
    ).id
  })

  const pay = (paidOn: string) =>
    store.createPayment(
      paymentInput.parse({
        accountId: seat,
        amountMinor: 90000,
        currency: "RUB",
        paidOn,
      })
    )
  const charge = (occurredOn: string, state: "posted" | "pending" = "posted") =>
    spending.addEntry(
      manualEntryInput.parse({
        accountId: card,
        occurredOn,
        amountMinor: -90000,
        description: "Example Host",
        purpose: "subscription",
        ...(state === "pending" ? {} : {}),
      })
    )
  const link = (entryId: string, paymentId: string) => {
    const split = spending.listEntries().find((e) => e.id === entryId)!
      .splits[0]
    db.update(splits).set({ paymentId }).where(eq(splits.id, split.id)).run()
  }
  const totals = (month: string) =>
    spending.view({
      month,
      range: "month",
      currency: "RUB",
      today: "2026-12-04",
      convert: (amount, from, to) => (from === to ? amount : null),
      ratesVersion: 0,
    }).totals.subscriptionsMinor

  it("counts it from its line, though the line is years from the month", () => {
    const payment = pay("2026-12-05")
    const posted = charge("2024-02-10")
    link(posted.id, payment.id)
    // The line is far outside the months this view computes, so only the
    // ledger can say the payment is already counted there.
    expect(totals("2026-12")).toBe(0)
    expect(totals("2024-02")).toBe(90000)
  })

  it("counts the payment while only a hold names it", () => {
    const payment = pay("2026-12-05")
    const hold = charge("2024-02-10")
    db.update(entries)
      .set({ state: "pending" })
      .where(eq(entries.id, hold.id))
      .run()
    link(hold.id, payment.id)
    // A hold may still change, so the payment is counted where it was paid.
    expect(totals("2026-12")).toBe(90000)
    expect(totals("2024-02")).toBe(0)
  })
})
