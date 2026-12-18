import { beforeEach, describe, expect, it } from "vitest"
import { accountInput, paymentInput, serviceInput } from "../shared/domain"
import { manualEntryInput, moneyAccountInput } from "../shared/spending"
import { createDb, runMigrations } from "../server/db/client"
import { SpendingStore } from "../server/spending"
import { Store } from "../server/store"

const TODAY = "2026-12-04"
const convert = (amount: number, from: string, to: string) =>
  from === to ? amount : null

/** The months the period stepper may reach, and what all time covers. */
describe("spending bounds", () => {
  let store: Store
  let spending: SpendingStore
  let account: string
  let card: string

  beforeEach(() => {
    const { db } = createDb(":memory:")
    runMigrations(db, "drizzle")
    store = new Store(db)
    spending = new SpendingStore(db, store)
    const service = store.createService(serviceInput.parse({ name: "Tool" })).id
    account = store.createAccount(
      accountInput.parse({ serviceId: service, label: "Seat" })
    ).id
    card = spending.createAccount(
      moneyAccountInput.parse({ name: "Card", currency: "RUB" })
    ).id
  })

  const line = (occurredOn: string) =>
    spending.addEntry(
      manualEntryInput.parse({
        accountId: card,
        occurredOn,
        amountMinor: -50000,
        description: "Coffee",
      })
    )
  const pay = (paidOn: string, extra: object = {}) =>
    store.createPayment(
      paymentInput.parse({
        accountId: account,
        amountMinor: 100000,
        currency: "RUB",
        paidOn,
        ...extra,
      })
    )

  it("is only the current month without records", () => {
    expect(spending.bounds(TODAY)).toEqual({
      first: "2026-12",
      last: "2026-12",
      current: "2026-12",
    })
    // All time no longer starts at whatever month was being viewed.
    expect(spending.period("2027-02", "all", TODAY)).toMatchObject({
      first: "2026-12-01",
      end: "2027-01-01",
    })
  })

  it("spans the earliest and latest of lines and payments", () => {
    line("2025-04-18")
    pay("2024-03-02")
    line("2026-10-01")
    expect(spending.bounds(TODAY)).toEqual({
      first: "2024-03",
      last: "2026-12",
      current: "2026-12",
    })
  })

  it("reaches future-dated records, and all time includes them", () => {
    line("2026-11-20")
    pay("2027-02-15")
    expect(spending.bounds(TODAY)).toMatchObject({
      first: "2026-11",
      last: "2027-02",
    })
    expect(spending.period("2026-12", "all", TODAY)).toEqual({
      first: "2026-11-01",
      end: "2027-03-01",
      lastMonth: "2027-02",
    })
  })

  it("keeps the current month when every record is in the future", () => {
    line("2027-05-01")
    expect(spending.bounds(TODAY)).toMatchObject({
      first: "2026-12",
      last: "2027-05",
    })
  })

  it("ignores payments the totals do not count", () => {
    line("2026-10-01")
    pay("2030-05-01", { status: "void" })
    pay("2019-01-01", { status: "failed" })
    pay("2031-01-01", { status: "pending" })
    const original = pay("2026-11-01")
    pay("2032-01-01", { duplicateOfId: original.id })
    expect(spending.bounds(TODAY)).toMatchObject({
      first: "2026-10",
      last: "2026-12",
    })
  })

  it("keeps recurring charges about now when all time reaches ahead", () => {
    const hosting = (occurredOn: string) =>
      spending.addEntry(
        manualEntryInput.parse({
          accountId: card,
          occurredOn,
          amountMinor: -90000,
          description: "Example Host",
          purpose: "spend",
          categoryId: "cat-hosting",
        })
      )
    hosting("2026-10-05")
    hosting("2026-11-05")
    hosting("2026-12-31")
    hosting("2027-01-01")
    hosting("2027-02-05")
    const all = spending.view({
      month: "2026-12",
      range: "all",
      currency: "RUB",
      today: TODAY,
      convert,
      ratesVersion: 0,
    })
    expect(all.bounds.last).toBe("2027-02")
    expect(all.recurring).toMatchObject([
      { name: "Example Host", count: 3, lastOn: "2026-12-31" },
    ])
  })

  it("looks at most a year ahead, so a mistyped date cannot run away", () => {
    line("9999-12-01")
    expect(spending.bounds(TODAY).last).toBe("2027-12")
    const view = spending.view({
      month: "2026-12",
      range: "all",
      currency: "RUB",
      today: TODAY,
      convert,
      ratesVersion: 0,
    })
    expect(view.bounds.last).toBe("2027-12")
    expect(view.to).toBe("2028-01-01")
  })
})
