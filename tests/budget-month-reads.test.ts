import { remindersFor, digestFor } from "../shared/notify"
import { eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { BudgetPayment } from "../shared/budgets"
import { accountInput, paymentInput, serviceInput } from "../shared/domain"
import { manualEntryInput, moneyAccountInput } from "../shared/spending"
import { createDb, runMigrations, type Db } from "../server/db/client"
import { payments, splits } from "../server/db/schema"
import { SpendingStore } from "../server/spending"
import { Store } from "../server/store"

const convert = (amount: number, from: string, to: string) =>
  from === to ? amount : null

/**
 * A month of budgets reads only the payments it needs, not the whole
 * ledger. Whatever it leaves out must not change the result: each month
 * is compared with the same month computed from every payment.
 */
describe("a month of budgets on part of the ledger", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date("2026-12-04T09:00:00Z"),
      toFake: ["Date"],
    })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  let db: Db
  let store: Store
  let spending: SpendingStore
  let account: string
  let card: string

  beforeEach(() => {
    db = createDb(":memory:").db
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

  const pay = (extra: object) =>
    store.createPayment(
      paymentInput.parse({
        accountId: account,
        amountMinor: 100000,
        currency: "RUB",
        ...extra,
      })
    )
  const line = (extra: object) =>
    spending.addEntry(
      manualEntryInput.parse({
        accountId: card,
        amountMinor: -50000,
        description: "Coffee",
        ...extra,
      })
    )
  const importLines = async (...lines: string[]) => {
    const file = Buffer.from(["Дата;Сумма;Описание", ...lines].join("\n"))
    const key = (await spending.previewImport(file)).groups[0].key
    await spending.commitImport(file, "s.csv", { [key]: card })
  }

  it("keeps a repeating bank debit in everyday spending without a ledger payment", () => {
    const budget = store.createBudget({
      name: "Daily",
      scope: "everyday",
      currencies: [],
      partyId: null,
      currency: "RUB",
      amountMinor: 200000,
      fromMonth: "2026-12",
    })
    const debit = line({
      occurredOn: "2026-12-28",
      purpose: "subscription",
      budgetId: budget.id,
    })
    const view = () =>
      spending.view({
        month: "2026-12",
        range: "month",
        currency: "RUB",
        today: "2026-12-31",
        convert,
        ratesVersion: 1,
      })
    expect(view().totals).toMatchObject({
      everydayMinor: 50000,
      subscriptionsMinor: 0,
    })
    const filtered = (category: string | null) =>
      spending.operations({
        from: "2026-12-01",
        to: "2027-01-01",
        filter: "spend",
        query: "",
        category,
        cursor: null,
        limit: 10,
      })
    expect(filtered("uncategorized").items.map((e) => e.id)).toEqual([debit.id])
    expect(filtered(null).total).toBe(1)
    store.updateBudget(budget.id, { scope: "manual" })
    expect(filtered(null)).toMatchObject({ total: 0, items: [] })
    expect(view().totals).toMatchObject({
      everydayMinor: 0,
      subscriptionsMinor: 50000,
    })
    store.updateBudget(budget.id, { scope: "everyday" })
    expect(filtered(null).total).toBe(1)
    expect(spending.repeatingDebits()).toEqual([])
    spending.classifyEntry(debit.id, {
      purpose: "subscription",
      repeatDays: 30,
      remember: "no",
    })
    const due = (asOf: string) =>
      remindersFor({
        asOf,
        accounts: [],
        summaries: [],
        services: [],
        debits: spending.repeatingDebits(),
        prefs: { leadDays: 3, onTheDay: true, overdue: true },
      })
    expect(due("2027-01-23")).toEqual([])
    expect(due("2027-01-24")).toMatchObject([
      { kind: "upcoming", dueOn: "2027-01-27", amountMinor: 50000 },
    ])
    expect(due("2027-01-27")).toMatchObject([{ kind: "today" }])
    expect(due("2027-02-26")).toMatchObject([{ kind: "today" }])
    expect(
      digestFor({
        groups: [
          {
            workspaceId: "w",
            workspaceName: "Home",
            reminders: due("2027-01-27"),
          },
        ],
        asOf: () => "2027-01-27",
        locale: "en",
        details: true,
      })?.url
    ).toBe("/spending?w=w")
    expect(store.listPayments()).toHaveLength(0)
    line({
      occurredOn: "2026-12-29",
      purpose: "refund",
      amountMinor: 1000,
      budgetId: budget.id,
    })
    const page = (offset: number) =>
      spending.budgetPage(
        { budgetId: budget.id, month: "2026-12", offset, limit: 1 },
        "2026-12-31",
        convert
      )
    expect(page(0)).toMatchObject({ items: [{ valueMinor: -1000 }], next: 1 })
    expect(page(1)).toMatchObject({
      items: [{ valueMinor: 50000, kind: "subscription", title: "Coffee" }],
      next: null,
    })
    expect(view().budgets?.usage[0].spentMinor).toBe(49000)
    spending.classifyEntry(debit.id, { purpose: "spend", remember: "no" })
    expect(due("2027-01-27")).toEqual([])
  })

  /** The month as computed before: from every payment of the ledger. */
  function fromWholeLedger(month: string, today = "2026-12-04") {
    const titles = new Map(store.listServices().map((s) => [s.id, s.name]))
    const serviceOf = new Map(
      store.listAccounts().map((a) => [a.id, a.serviceId])
    )
    const internals = spending as unknown as {
      budgetPayments: () => Map<string, BudgetPayment>
      allocatedAmong: () => Set<string>
    }
    const reads = vi.spyOn(internals, "budgetPayments").mockImplementation(
      () =>
        new Map(
          store.listPayments().map((p) => [
            p.id,
            {
              id: p.id,
              paidOn: p.paidOn,
              amountMinor: p.amountMinor,
              currency: p.currency,
              kind: p.kind,
              status: p.status,
              duplicateOfId: p.duplicateOfId,
              fromBalance: p.fromBalance,
              refundOfId: p.refundOfId,
              reimburseById: p.reimburseById,
              budgetId: p.budgetId,
              offBudget: p.offBudget,
              title: titles.get(serviceOf.get(p.accountId) ?? "") ?? "",
            },
          ])
        )
    )
    const allocated = vi.spyOn(internals, "allocatedAmong").mockImplementation(
      () =>
        // Every payment a posted line paid, anywhere in the ledger.
        new Set(
          (
            db.$client
              .prepare(
                `select s.payment_id as id from splits s join entries e on e.id = s.entry_id
                   where s.payment_id is not null and e.state = 'posted'`
              )
              .all() as { id: string }[]
          ).map((r) => r.id)
        )
    )
    try {
      return spending.budgetMonth(month, today, convert)
    } finally {
      reads.mockRestore()
      allocated.mockRestore()
    }
  }

  it("matches the whole ledger across months, refunds, matches and shares", async () => {
    const subs = store.createBudget({
      name: "Subscriptions",
      partyId: null,
      scope: "subscriptions",
      currencies: [],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-09",
    })
    const everyday = store.createBudget({
      name: "Everyday",
      partyId: null,
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-09",
    })
    const manual = store.createBudget({
      name: "Picked",
      partyId: null,
      scope: "manual",
      currencies: [],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-10",
    })

    // A charge in October, assigned; refunded in December, and the refund
    // refunded in turn (a reversed refund) in January.
    const october = pay({ paidOn: "2026-10-15", budgetId: manual.id })
    const refund = pay({
      kind: "refund",
      paidOn: "2026-12-10",
      amountMinor: 40000,
      refundOfId: october.id,
    })
    pay({
      kind: "refund",
      paidOn: "2027-01-05",
      amountMinor: 10000,
      refundOfId: refund.id,
    })
    // Paid on 30 November, taken by the bank on 1 December.
    const november = pay({ paidOn: "2026-11-30", amountMinor: 250000 })
    await importLines("01.12.2026;-2500,00;TOOL")
    expect(
      spending.listEntries({ from: "2026-12-01" })[0].splits[0].paymentId
    ).toBe(november.id)
    // A bill in September linked to a payment of September; a friend's
    // share of it arrives in December.
    const september = pay({ paidOn: "2026-09-20", budgetId: null })
    const bill = line({ occurredOn: "2026-09-20", amountMinor: -90000 })
    db.update(splits)
      .set({ paymentId: september.id, purpose: "spend" })
      .where(eq(splits.id, bill.splits[0].id))
      .run()
    const share = line({
      occurredOn: "2026-12-12",
      amountMinor: 30000,
      description: "Friend",
      purpose: "refund",
    })
    db.update(splits)
      .set({ shareOf: bill.splits[0].id })
      .where(eq(splits.id, share.splits[0].id))
      .run()
    // Refunds of nothing known on one day, recorded a minute apart: the
    // month lists them in the ledger's order.
    for (const [i, amountMinor] of [500, 700, 300].entries()) {
      const p = pay({ kind: "refund", paidOn: "2026-12-11", amountMinor })
      db.update(payments)
        .set({ createdAt: `2026-12-11T10:0${i}:00.000Z` })
        .where(eq(payments.id, p.id))
        .run()
    }
    // A chain of refunds longer than budgets follow back.
    const origin = pay({ paidOn: "2026-08-02", amountMinor: 5000 })
    const chain = [origin]
    for (const day of ["08-10", "09-10", "10-10", "11-10", "12-14", "12-15"])
      chain.push(
        pay({
          kind: "refund",
          paidOn: `2026-${day}`,
          amountMinor: 100,
          refundOfId: chain.at(-1)!.id,
        })
      )
    // A duplicate, a pending charge, everyday lines.
    pay({ paidOn: "2026-12-05", duplicateOfId: november.id })
    pay({ paidOn: "2026-12-20", status: "pending" })
    line({ occurredOn: "2026-12-03" })
    line({ occurredOn: "2026-10-03", budgetId: manual.id })
    // History the months above never read.
    for (let i = 0; i < 40; i++)
      pay({ paidOn: `2025-0${1 + (i % 9)}-1${i % 10}`, amountMinor: 1000 + i })

    // Not the whole ledger.
    const whole = vi.spyOn(store, "listPayments")
    const december = spending.budgetMonth("2026-12", "2026-12-04", convert)
    expect(whole).not.toHaveBeenCalled()
    whole.mockRestore()
    // Refunds are followed four back: the origin is not read.
    const read = (
      spending as unknown as {
        budgetPayments: (
          from: string,
          to: string,
          lines: unknown[]
        ) => Map<string, unknown>
      }
    ).budgetPayments(
      "2026-12-01",
      "2026-12-31",
      spending.listEntries({ from: "2026-12-01", to: "2026-12-31" })
    )
    // From the refund of 14 December: four back is that of 10 August.
    expect(read.has(chain[1].id)).toBe(true)
    expect(read.has(origin.id)).toBe(false)
    expect(
      december.outside
        .filter((o) => o.day === "2026-12-11")
        .map((o) => o.amountMinor)
    ).toEqual([-300, -700, -500])
    // The share follows its bill to the September charge's budget.
    expect(
      december.usage.find((u) => u.budget.id === subs.id)?.spentMinor
    ).toBe(250000 - 30000)
    for (const month of [
      "2025-03",
      "2026-09",
      "2026-10",
      "2026-08",
      "2026-11",
      "2026-12",
      "2027-01",
    ])
      expect(spending.budgetMonth(month, "2026-12-04", convert), month).toEqual(
        fromWholeLedger(month)
      )

    // Periods that start later read into the next month: still the same.
    store.setBudgetAmount(subs.id, {
      fromMonth: "2026-11",
      startDay: 12,
      amountMinor: 4000000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: 2000000,
    })
    for (const today of ["2026-12-04", "2026-12-20", "2027-01-03"])
      for (const month of ["2026-10", "2026-11", "2026-12", "2027-01"])
        expect(
          spending.budgetMonth(month, today, convert),
          `${month} on ${today}`
        ).toEqual(fromWholeLedger(month, today))
  })
})
