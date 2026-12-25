import { eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  accountInput,
  methodInput,
  paymentInput,
  serviceInput,
} from "../shared/domain"
import { budgetInput } from "../shared/budgets"
import {
  entryClassifyInput,
  moneyAccountInput,
  ruleInput,
} from "../shared/spending"
import { createDb, runMigrations, type Db } from "../server/db/client"
import { budgets, paymentMethods } from "../server/db/schema"
import { SpendingStore } from "../server/spending"
import { Store } from "../server/store"

/** 1 USD = 90 RUB; GBP has no rate. */
const convert = (amount: number, from: string, to: string) => {
  if (from === to) return amount
  if (from === "USD" && to === "RUB") return amount * 90
  if (from === "RUB" && to === "USD") return Math.round(amount / 90)
  return null
}

describe("renewals nobody recorded", () => {
  let db: Db
  let store: Store
  let spending: SpendingStore
  let card: string
  let account: string
  let everyday: string

  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date("2026-12-25T09:00:00Z"),
      toFake: ["Date"],
    })
    db = createDb(":memory:").db
    runMigrations(db, "drizzle")
    store = new Store(db)
    spending = new SpendingStore(db, store)
    card = spending.createAccount(
      moneyAccountInput.parse({ name: "Card", currency: "RUB" })
    ).id
    account = subscription("Studio")
    everyday = store.createBudget(
      budgetInput.parse({
        scope: "everyday",
        currency: "RUB",
        amountMinor: 2000000,
        fromMonth: "2026-10",
      })
    ).id
    store.createBudget(
      budgetInput.parse({
        scope: "subscriptions",
        currency: "RUB",
        amountMinor: 4000000,
        fromMonth: "2026-10",
      })
    )
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const subscription = (name: string, extra: object = {}) =>
    store.createAccount(
      accountInput.parse({
        serviceId: store.createService(serviceInput.parse({ name })).id,
        label: "Main",
        renewal: "manual",
        ...extra,
      })
    ).id
  const pay = (extra: object = {}) =>
    store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-11-17",
        amountMinor: 1050000,
        currency: "RUB",
        ...extra,
      })
    )
  /** Statement rows: day, amount, merchant code, description. */
  const bank = async (...rows: [string, string, string, string][]) => {
    const file = Buffer.from(
      ["Дата;Сумма;MCC;Описание", ...rows.map((r) => r.join(";"))].join("\n")
    )
    const preview = await spending.previewImport(file)
    await spending.commitImport(file, "s.csv", {
      [preview.groups[0].key]: card,
    })
  }
  const month = (key = "2026-12") => {
    const m = spending.budgetMonth(key, "2026-12-25", convert)
    return {
      everyday: m.usage.find((u) => u.budget.scope === "everyday")!.spentMinor,
      subscriptions: m.usage.find((u) => u.budget.scope === "subscriptions")!
        .spentMinor,
      waiting: m.outside.map((o) => [o.day, o.renews?.accountId ?? null]),
      outside: m.outside,
    }
  }
  const RESELLER = "OOO RESELLER PAY"

  it("keeps the charge out of everyday spending until it is recorded", async () => {
    const last = pay()
    await bank(
      ["19.12.2026", "-18500,00", "5816", RESELLER],
      ["19.12.2026", "-500,00", "5411", "Grocer"]
    )
    const before = month()
    expect(before.everyday).toBe(50000)
    expect(before.subscriptions).toBe(0)
    expect(before.outside).toMatchObject([
      {
        target: "entry",
        amountMinor: 1850000,
        // Three quarters dearer: likely another plan.
        renews: { accountId: account, paymentId: last.id, samePlan: false },
      },
    ])
    // Recording the renewal matches the line, as the app does on save.
    pay({ paidOn: "2026-12-19", amountMinor: 1850000 })
    spending.relinkPayments(["2026-12-19"])
    expect(month()).toMatchObject({
      everyday: 50000,
      subscriptions: 1850000,
      waiting: [],
    })
  })

  it("follows the owner's budget, or their word on what the line is", async () => {
    pay()
    await bank(["19.12.2026", "-10500,00", "5816", RESELLER])
    const id = month().outside[0].id
    expect(month().outside[0].renews?.samePlan).toBe(true)
    spending.setEntryBudget(id, { budgetId: everyday, offBudget: false })
    expect(month()).toMatchObject({ everyday: 1050000, waiting: [] })
    spending.setEntryBudget(id, { budgetId: null, offBudget: false })
    expect(month().waiting).toHaveLength(1)
    spending.classifyEntry(
      id,
      entryClassifyInput.parse({
        purpose: "spend",
        categoryId: "cat-digital_goods",
      })
    )
    expect(month()).toMatchObject({ everyday: 1050000, waiting: [] })
  })

  it("asks only about digital charges near the due day and the usual price", async () => {
    pay()
    await bank(
      ["09.12.2026", "-10500,00", "5816", "Too early"],
      ["19.12.2026", "-300,00", "5816", "Too cheap"],
      ["19.12.2026", "-90000,00", "5816", "Too dear"],
      ["19.12.2026", "-10500,00", "5411", "Grocer"]
    )
    expect(month().waiting).toEqual([])
  })

  it("takes a merchant a rule knows at its word", async () => {
    pay()
    spending.createRule(
      ruleInput.parse({
        value: "Game shop",
        purpose: "spend",
        categoryId: "cat-digital_goods",
      })
    )
    await bank(["19.12.2026", "-10500,00", "5816", "Game shop"])
    expect(month()).toMatchObject({ everyday: 1050000, waiting: [] })
  })

  it("leaves subscriptions alone that are renewed, cancelled or refunded", async () => {
    await bank(["19.12.2026", "-10500,00", "5816", RESELLER])
    const first = pay()
    expect(month().waiting).toHaveLength(1)
    // Renewed with another card, whose statement is not here.
    const renewed = pay({ paidOn: "2026-12-15", amountMinor: 990000 })
    expect(month().waiting).toEqual([])
    store.deletePayments([renewed.id])
    expect(month().waiting).toHaveLength(1)
    store.updateAccount(account, { renewal: "off" })
    expect(month().waiting).toEqual([])
    store.updateAccount(account, { renewal: "manual" })
    pay({ kind: "refund", refundOfId: first.id, paidOn: "2026-11-20" })
    expect(month().waiting).toEqual([])
  })

  it("compares prices across currencies, never without a rate", async () => {
    await bank(["19.12.2026", "-10500,00", "5816", RESELLER])
    const usd = pay({ currency: "USD", amountMinor: 10000 })
    expect(month().waiting).toEqual([["2026-12-19", account]])
    store.updatePayment(usd.id, { currency: "GBP" })
    expect(month().waiting).toEqual([])
  })

  it("does not expect a card in another currency to pay in roubles", async () => {
    await bank(["19.12.2026", "-10500,00", "5816", RESELLER])
    const wise = store.createMethod(
      methodInput.parse({ label: "Travel card", kind: "card", currency: "USD" })
    ).id
    const last = pay({ currency: "USD", amountMinor: 10000, methodId: wise })
    expect(month().waiting).toEqual([])
    store.updatePayment(last.id, { methodId: null })
    expect(month().waiting).toHaveLength(1)
  })

  it("gives one charge to one subscription, the closest price first", async () => {
    pay()
    const other = subscription("Atlas")
    pay({ accountId: other, amountMinor: 990000 })
    await bank(
      ["18.12.2026", "-10400,00", "5816", RESELLER],
      ["19.12.2026", "-9900,00", "5816", "Another reseller"],
      ["20.12.2026", "-10000,00", "5816", "Third reseller"]
    )
    expect(month()).toMatchObject({
      everyday: 1000000,
      waiting: [
        ["2026-12-18", account],
        ["2026-12-19", other],
      ],
    })
  })

  it("answers the same from either side of a month's end", async () => {
    pay({ paidOn: "2026-10-30" })
    await bank(
      ["30.11.2026", "-15000,00", "5816", RESELLER],
      ["02.12.2026", "-10500,00", "5816", "Another reseller"]
    )
    expect(month("2026-11")).toMatchObject({ everyday: 1500000, waiting: [] })
    expect(month("2026-12").waiting).toEqual([["2026-12-02", account]])
  })

  it("knows a reseller sells anything, whatever rule names it", async () => {
    pay()
    await bank(
      ["19.12.2026", "-10500,00", "5816", 'НКО "МОНЕТА" (ООО)'],
      ["19.12.2026", "-10400,00", "7372", "Timeweb"]
    )
    expect(month()).toMatchObject({
      everyday: 1040000,
      waiting: [["2026-12-19", account]],
    })
  })

  it("asks about the seat nobody renewed", async () => {
    pay({ periodStart: "2026-11-17", periodEnd: "2026-12-17" })
    pay({
      paidOn: "2026-11-19",
      periodStart: "2026-11-19",
      periodEnd: "2026-12-19",
    })
    pay({
      paidOn: "2026-12-17",
      periodStart: "2026-12-17",
      periodEnd: "2027-01-17",
    })
    await bank(
      ["17.12.2026", "-10500,00", "5816", RESELLER],
      ["19.12.2026", "-10500,00", "5816", "Another reseller"]
    )
    expect(month().waiting).toEqual([["2026-12-19", account]])
  })

  it("still asks when the renewal is only pending, not for a pending one", async () => {
    const first = pay()
    await bank(["19.12.2026", "-10500,00", "5816", RESELLER])
    pay({ paidOn: "2026-12-17", status: "pending" })
    expect(month().waiting).toEqual([["2026-12-19", account]])
    store.updatePayment(first.id, { status: "pending" })
    expect(month().waiting).toEqual([])
  })

  it("leaves a charge that came back beside its refund", async () => {
    pay()
    await bank(
      ["19.12.2026", "-10500,00", "5816", RESELLER],
      ["21.12.2026", "10500,00", "5816", `Возврат ${RESELLER}`]
    )
    expect(month()).toMatchObject({ everyday: 0, waiting: [] })
  })

  it("still asks when the charge was retried after a return", async () => {
    pay()
    await bank(
      ["17.12.2026", "-10500,00", "5816", RESELLER],
      ["18.12.2026", "10500,00", "5816", `Возврат ${RESELLER}`],
      ["18.12.2026", "-10500,00", "5816", RESELLER]
    )
    expect(month().waiting).toEqual([["2026-12-18", account]])
  })

  it("does not take a friend's share or another refund for its return", async () => {
    const other = pay({
      accountId: subscription("Atlas", { renewal: "off" }),
      paidOn: "2026-12-01",
    })
    pay({
      accountId: other.accountId,
      kind: "refund",
      refundOfId: other.id,
      paidOn: "2026-12-22",
    })
    pay()
    await bank(
      ["19.12.2026", "-10500,00", "5816", RESELLER],
      ["20.12.2026", "-21000,00", "5812", "Dinner"],
      ["21.12.2026", "10500,00", "", "Иван П."],
      ["22.12.2026", "10500,00", "5816", "Возврат ATLAS"]
    )
    const credits = spending
      .listEntries({ from: "2026-12-20", to: "2026-12-31" })
      .filter((e) => e.amountMinor > 0)
      .map((e) => e.splits[0])
    expect(credits.every((s) => s.purpose === "refund")).toBe(true)
    expect(month().waiting).toEqual([["2026-12-19", account]])
  })

  it("remembers a refund however old", async () => {
    const yearly = pay({
      paidOn: "2025-12-17",
      periodStart: "2025-12-17",
      periodEnd: "2026-12-17",
    })
    await bank(["19.12.2026", "-10500,00", "5816", RESELLER])
    expect(month().waiting).toHaveLength(1)
    pay({ kind: "refund", refundOfId: yearly.id, paidOn: "2025-12-20" })
    expect(month().waiting).toEqual([])
  })

  it("offers the last card only when it draws on the line's account", async () => {
    const elsewhere = spending.createAccount(
      moneyAccountInput.parse({ name: "Other bank", currency: "RUB" })
    ).id
    const method = (label: string, accountId: string) => {
      const { id } = store.createMethod(
        methodInput.parse({ label, kind: "card", currency: "RUB" })
      )
      db.update(paymentMethods)
        .set({ accountId })
        .where(eq(paymentMethods.id, id))
        .run()
      return id
    }
    const last = pay({ methodId: method("There", elsewhere) })
    await bank(["19.12.2026", "-10500,00", "5816", RESELLER])
    expect(month().outside[0].renews?.methodId).toBeNull()
    const here = method("Here", card)
    store.updatePayment(last.id, { methodId: here })
    expect(month().outside[0].renews?.methodId).toBe(here)
  })

  it("counts it at once where one budget takes everything", async () => {
    db.delete(budgets).run()
    store.createBudget(
      budgetInput.parse({
        scope: "all",
        currency: "RUB",
        amountMinor: 4000000,
        fromMonth: "2026-12",
      })
    )
    pay()
    await bank(["19.12.2026", "-10500,00", "5816", RESELLER])
    const m = spending.budgetMonth("2026-12", "2026-12-25", convert)
    expect(m.usage.map((u) => u.spentMinor)).toEqual([1050000])
    expect(m.outside).toEqual([])
  })

  describe("a line filed under miscellaneous services", () => {
    const linkOf = (description: string) =>
      spending
        .listEntries({ from: "2026-12-01", to: "2026-12-31" })
        .find((e) => e.description === description)!.splits[0].paymentId

    it("takes an exact payment, as a guess", async () => {
      await bank(
        ["12.12.2026", "-165,58", "7299", "PROXY HOUSE"],
        ["12.12.2026", "-80,00", "7299", "Dry cleaner"]
      )
      pay({ paidOn: "2026-12-12", amountMinor: 16558 })
      pay({ paidOn: "2026-12-12", amountMinor: 8100 })
      spending.relinkPayments(["2026-12-12"])
      // Counted once, and the owner is asked whether the two are one.
      expect(month()).toMatchObject({ everyday: 8000, subscriptions: 24658 })
      expect(spending.reviewCount()).toBe(1)
    })

    it("never takes a payment from a digital charge, whichever came first", async () => {
      const p = pay({ paidOn: "2026-12-12", amountMinor: 100000 })
      await bank(["11.12.2026", "-1000,00", "7299", "Dry cleaner"])
      expect(linkOf("Dry cleaner")).toBe(p.id)
      await bank(["12.12.2026", "-1000,00", "5816", RESELLER])
      expect(linkOf(RESELLER)).toBe(p.id)
      expect(linkOf("Dry cleaner")).toBeNull()
      expect(spending.reviewCount()).toBe(0)
      expect(month()).toMatchObject({ everyday: 100000, subscriptions: 100000 })
      // The full pass agrees with the scoped one.
      spending.match()
      expect(linkOf(RESELLER)).toBe(p.id)
      expect(spending.reviewCount()).toBe(0)
    })
  })
})
