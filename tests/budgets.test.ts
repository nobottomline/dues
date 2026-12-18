import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  amountIn,
  budgetEndInput,
  findOverlap,
  inheritedPayer,
  periodAt,
  periodOf,
  resolveCharge,
  type Budget,
} from "../shared/budgets"
import type { IsoDate } from "../shared/dates"
import {
  accountInput,
  composePaymentInput,
  partyInput,
  paymentInput,
  serviceInput,
} from "../shared/domain"
import { manualEntryInput, moneyAccountInput } from "../shared/spending"
import { createDb, runMigrations, type Db } from "../server/db/client"
import { auditLog, budgetAmounts, settings } from "../server/db/schema"
import { SpendingStore } from "../server/spending"
import { ConflictError, Store } from "../server/store"
import { exportLedger, importLedger, ledgerDocument } from "../server/transfer"

const migrations = join(process.cwd(), "drizzle")

/** 1 USD = 0.9 EUR = 90 RUB; GBP has no rate. */
const RATES: Record<string, number> = { EUR: 1, USD: 0.9, RUB: 0.01 }
const convert = (amount: number, from: string, to: string) => {
  if (from === to) return amount
  if (!(from in RATES) || !(to in RATES)) return null
  return Math.round((amount * RATES[from]) / RATES[to])
}

const budget = (b: Partial<Budget> & Pick<Budget, "scope">): Budget => ({
  id: Math.random().toString(36).slice(2),
  name: null,
  partyId: null,
  currencies: [],
  currency: "RUB",
  amounts: [{ fromMonth: "2026-01", startDay: 1, amountMinor: 100 }],
  createdAt: "",
  ends: [],
  ...b,
})

const conflict = (fn: () => unknown) => {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(ConflictError)
    return error as ConflictError
  }
  throw new Error("expected a conflict")
}

describe("budget rules", () => {
  it("dates amounts and pauses", () => {
    const b = budget({
      scope: "everyday",
      amounts: [
        {
          fromMonth: "2026-01",
          startDay: 1,
          amountMinor: 4000000,
        },
        {
          fromMonth: "2026-12",
          startDay: 1,
          amountMinor: 2000000,
        },
        { fromMonth: "2027-03", startDay: 1, amountMinor: null },
      ],
    })
    expect(amountIn(b, "2025-12")).toBeNull()
    expect(amountIn(b, "2026-11")).toBe(4000000)
    expect(amountIn(b, "2026-12")).toBe(2000000)
    expect(amountIn(b, "2027-02")).toBe(2000000)
    expect(amountIn(b, "2027-03")).toBeNull()
  })

  it("finds two automatic budgets that would take the same charge", () => {
    const everyday = budget({
      scope: "everyday",
      amounts: [
        { fromMonth: "2024-11", startDay: 1, amountMinor: 1 },
        { fromMonth: "2026-12", startDay: 1, amountMinor: null },
      ],
    })
    const all = budget({
      scope: "all",
      amounts: [{ fromMonth: "2026-12", startDay: 1, amountMinor: 1 }],
    })
    // One stops before the other starts.
    expect(findOverlap([everyday, all])).toBeNull()
    const subsRub = budget({ scope: "subscriptions", currencies: ["RUB"] })
    const subsUsd = budget({ scope: "subscriptions", currencies: ["USD"] })
    const manual = budget({ scope: "manual" })
    expect(findOverlap([subsRub, subsUsd, manual])).toBeNull()
    const subsAny = budget({ scope: "subscriptions" })
    expect(findOverlap([subsRub, subsAny])?.day).toBe("2026-01-01")
    expect(findOverlap([all, subsRub])?.day).toBe("2026-12-01")
  })

  it("runs a period from its start day to the next one's", () => {
    const b = budget({
      scope: "everyday",
      amounts: [
        { fromMonth: "2026-10", startDay: 1, amountMinor: 300 },
        { fromMonth: "2026-12", startDay: 31, amountMinor: 200 },
        { fromMonth: "2027-04", startDay: 10, amountMinor: null },
      ],
    })
    expect(periodOf(b, "2026-11")).toMatchObject({
      from: "2026-11-01",
      to: "2026-12-30",
      amountMinor: 300,
    })
    // The 31st in shorter months is their last day.
    expect(periodOf(b, "2027-02")).toMatchObject({
      from: "2027-02-28",
      to: "2027-03-30",
    })
    // The pause ends March's period on the 9th.
    expect(periodOf(b, "2027-03")?.to).toBe("2027-04-09")
    expect(periodOf(b, "2027-04")).toBeNull()
    expect(periodAt(b, "2026-12-30")?.month).toBe("2026-11")
    expect(periodAt(b, "2026-12-31")?.month).toBe("2026-12")
    expect(periodAt(b, "2027-04-10")).toBeNull()
    expect(periodAt(b, "2026-09-30")).toBeNull()
  })

  it("ends a month's period on the date it is given, never past the next", () => {
    const b = budget({
      scope: "everyday",
      amounts: [
        // December runs to its last day; the months after it name no end
        // of their own, so each runs until the next one starts.
        { fromMonth: "2026-12", startDay: 7, amountMinor: 100 },
      ],
      ends: [{ month: "2026-12", endsOn: "2026-12-31" }],
    })
    expect(periodOf(b, "2026-12")).toMatchObject({
      from: "2026-12-07",
      to: "2026-12-31",
    })
    expect(periodOf(b, "2027-01")).toMatchObject({
      from: "2027-01-07",
      to: "2027-02-06",
    })
    // The days between the end and the next start belong to no period.
    expect(periodAt(b, "2026-12-31")?.month).toBe("2026-12")
    expect(periodAt(b, "2027-01-03")).toBeNull()
    expect(periodAt(b, "2027-01-07")?.month).toBe("2027-01")
    // An end can fall in the month after, as far as the next start.
    const sixth = budget({
      scope: "everyday",
      amounts: [{ fromMonth: "2026-12", startDay: 7, amountMinor: 100 }],
      ends: [{ month: "2026-12", endsOn: "2027-01-06" }],
    })
    expect(periodOf(sixth, "2026-12")?.to).toBe("2027-01-06")
    // One past the next start stops the day before it; one before the
    // start leaves a single day rather than a period that ends first.
    const capped = budget({
      scope: "everyday",
      amounts: [
        { fromMonth: "2026-12", startDay: 7, amountMinor: 100 },
        { fromMonth: "2027-01", startDay: 10, amountMinor: 100 },
      ],
      ends: [{ month: "2026-12", endsOn: "2027-01-20" }],
    })
    expect(periodOf(capped, "2026-12")?.to).toBe("2027-01-09")
    const early = budget({
      scope: "everyday",
      amounts: [{ fromMonth: "2026-12", startDay: 7, amountMinor: 100 }],
      ends: [{ month: "2026-12", endsOn: "2026-12-03" }],
    })
    expect(periodOf(early, "2026-12")).toMatchObject({
      from: "2026-12-07",
      to: "2026-12-07",
    })
  })

  it("checks overlaps by day", () => {
    const old = budget({
      scope: "everyday",
      amounts: [
        { fromMonth: "2026-01", startDay: 1, amountMinor: 1 },
        { fromMonth: "2026-12", startDay: 7, amountMinor: null },
      ],
    })
    const all = (startDay: number) =>
      budget({
        scope: "all",
        amounts: [{ fromMonth: "2026-12", startDay, amountMinor: 1 }],
      })
    expect(findOverlap([old, all(7)])).toBeNull()
    expect(findOverlap([old, all(6)])?.day).toBe("2026-12-06")
  })

  it("resolves a charge: left out, paid back, assigned, then the rule", () => {
    const subs = budget({ scope: "subscriptions", currencies: ["RUB"] })
    const manual = budget({ scope: "manual", currency: "EUR" })
    const list = [subs, manual]
    const charge = (decision: object, currency = "RUB") =>
      resolveCharge(list, {
        day: "2026-12-10",
        currency,
        kind: "subscription",
        decision: {
          budgetId: null,
          offBudget: false,
          reimburseById: null,
          ...decision,
        },
      })
    expect(charge({})).toMatchObject({ status: "budget", budget: subs })
    expect(charge({}, "USD")).toEqual({ status: "outside" })
    expect(charge({ budgetId: manual.id }, "USD")).toMatchObject({
      status: "budget",
      budget: manual,
    })
    expect(charge({ offBudget: true })).toEqual({ status: "leftOut" })
    expect(charge({ reimburseById: "p" })).toEqual({ status: "paidBack" })
    // A top-up counts only where the owner puts it.
    expect(
      resolveCharge(list, {
        day: "2026-12-10",
        currency: "RUB",
        kind: "other",
        decision: { budgetId: null, offBudget: false, reimburseById: null },
      })
    ).toEqual({ status: "outside" })
  })

  it("does not inherit a payer who funds the charge's budget", () => {
    const subs = budget({
      scope: "subscriptions",
      currencies: ["RUB"],
      partyId: "parents",
      amounts: [{ fromMonth: "2026-12", startDay: 1, amountMinor: 1 }],
    })
    const charge = { currency: "RUB", kind: "subscription" }
    expect(
      inheritedPayer([subs], "parents", { ...charge, day: "2026-12-17" })
    ).toBeNull()
    // Before the budget started, the old arrangement holds.
    expect(
      inheritedPayer([subs], "parents", { ...charge, day: "2026-11-17" })
    ).toBe("parents")
    // Someone else still pays it back.
    expect(
      inheritedPayer([subs], "employer", { ...charge, day: "2026-12-17" })
    ).toBe("employer")
  })
})

describe("budgets in a ledger", () => {
  // "Now" decides which months are past: pin it to the owner's switch.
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
  let parents: string
  let account: string
  let toolService: string
  let card: string

  beforeEach(() => {
    db = createDb(":memory:").db
    runMigrations(db, migrations)
    store = new Store(db)
    store.updateSettings({ timeZone: "Europe/Moscow" })
    spending = new SpendingStore(db, store)
    parents = store.createParty(
      partyInput.parse({ name: "Parents", currency: "RUB" })
    ).id
    toolService = store.createService(serviceInput.parse({ name: "Tool" })).id
    account = store.createAccount(
      accountInput.parse({ serviceId: toolService, label: "Seat" })
    ).id
    card = spending.createAccount(
      moneyAccountInput.parse({ name: "Card", currency: "RUB" })
    ).id
  })

  const pay = (extra: object) =>
    store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-12-05",
        amountMinor: 100000,
        currency: "RUB",
        ...extra,
      })
    )
  const line = (extra: object) =>
    spending.addEntry(
      manualEntryInput.parse({
        accountId: card,
        occurredOn: "2026-12-03",
        amountMinor: -50000,
        description: "Coffee",
        ...extra,
      })
    )
  const usage = (month: string) => {
    const m = spending.budgetMonth(month, "2026-12-04", convert)
    return {
      ...m,
      spent: Object.fromEntries(
        m.usage.map((u) => [u.budget.name, u.spentMinor])
      ),
    }
  }

  function setUpDecember() {
    const everyday = store.createBudget({
      name: "Everyday",
      partyId: parents,
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-10",
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      amountMinor: 2000000,
    })
    const subs = store.createBudget({
      name: "Subscriptions",
      partyId: parents,
      scope: "subscriptions",
      currencies: ["RUB"],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-12",
    })
    const foreign = store.createBudget({
      name: "Foreign",
      partyId: parents,
      scope: "manual",
      currency: "EUR",
      amountMinor: 6000,
      fromMonth: "2026-12",
    })
    return { everyday, subs, foreign }
  }

  it("counts the owner's December: dated amounts, rules, manual picks, exclusions", () => {
    const { everyday, subs, foreign } = setUpDecember()
    expect(
      amountIn(
        store.listBudgets().find((b) => b.id === everyday.id)!,
        "2026-11"
      )
    ).toBe(4000000)

    line({}) // 500 everyday
    line({ amountMinor: -20000, offBudget: true }) // own money
    line({ amountMinor: -30000, reimburseById: parents }) // paid back
    line({
      amountMinor: 6000000,
      description: "From parents",
      purpose: "income",
      categoryId: "cat-allowance",
      partyId: parents,
    })
    pay({}) // 1 000 RUB subscription
    pay({ kind: "top_up", amountMinor: 30000 }) // outside: a top-up
    const usd = pay({ currency: "USD", amountMinor: 3100 }) // outside
    const assigned = pay({
      currency: "USD",
      amountMinor: 1000,
      budgetId: foreign.id,
    })
    pay({ currency: "USD", amountMinor: 500, offBudget: true })
    // A refund of half the assigned charge returns to the same budget.
    pay({
      kind: "refund",
      currency: "USD",
      amountMinor: 500,
      refundOfId: assigned.id,
      paidOn: "2026-12-20",
    })

    const dec = usage("2026-12")
    expect(dec.spent).toEqual({
      Everyday: 50000,
      Subscriptions: 100000,
      Foreign: 450, // (10 − 5) USD × 0.9
    })
    expect(
      dec.usage.find((u) => u.budget.id === everyday.id)?.amountMinor
    ).toBe(2000000)
    expect(dec.outside.map((o) => o.kind).sort()).toEqual([
      "other",
      "subscription",
    ])
    expect(dec.outside.some((o) => o.id === usd.id)).toBe(true)
    expect(dec.leftOut).toBe(2)
    expect(dec.paidBack).toBe(1)
    expect(dec.received).toEqual([
      { partyId: parents, currency: "RUB", minor: 6000000 },
    ])
    // November shows the old amount and none of the new budgets.
    expect(
      spending
        .budgetMonth("2026-11", "2026-12-04", convert)
        .usage.map((u) => u.budget.id)
    ).toEqual([everyday.id])
    expect(subs.amounts).toMatchObject([
      { fromMonth: "2026-12", startDay: 1, amountMinor: 4000000 },
    ])
  })

  it("starts a month later: the days before count in the month before", () => {
    const { everyday, subs } = setUpDecember()
    // December's money comes on the 7th: both RUB budgets start then.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: 2000000,
    })
    store.setBudgetAmount(subs.id, {
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: 4000000,
    })
    line({ occurredOn: "2026-11-20", amountMinor: -10000 })
    line({ occurredOn: "2026-12-03", amountMinor: -50000 })
    line({ occurredOn: "2026-12-10", amountMinor: -70000 })
    line({ occurredOn: "2027-01-04", amountMinor: -30000 })
    const early = pay({ paidOn: "2026-12-05", amountMinor: 20000 })
    pay({ paidOn: "2026-12-08", amountMinor: 100000 })

    const at = (month: string, today: string) => {
      const m = spending.budgetMonth(month, today, convert)
      return Object.fromEntries(
        m.usage.map((u) => [
          u.budget.name,
          [u.period.from, u.period.to, u.amountMinor, u.spentMinor],
        ])
      )
    }
    // November's money runs to the 6th and takes the 3rd's coffee.
    expect(at("2026-11", "2026-12-05")).toEqual({
      Everyday: ["2026-11-01", "2026-12-06", 4000000, 60000],
    })
    // Before the 7th December shows the period running now, and the
    // subscriptions budget that has yet to start.
    expect(at("2026-12", "2026-12-05")).toMatchObject({
      Everyday: ["2026-11-01", "2026-12-06", 4000000, 60000],
      Subscriptions: ["2026-12-07", "2027-01-06", 4000000, 100000],
      Foreign: ["2026-12-01", "2026-12-31", 6000, 0],
    })
    // From the 7th it is December's own, into January's first days.
    expect(at("2026-12", "2026-12-20")).toMatchObject({
      Everyday: ["2026-12-07", "2027-01-06", 2000000, 100000],
    })
    // A subscription before its budget starts counts toward none; the
    // 3rd's coffee is not left over for the owner to place.
    const dec = spending.budgetMonth("2026-12", "2026-12-20", convert)
    expect(dec.outside.map((o) => o.id)).toEqual([early.id])
    expect(
      inheritedPayer(store.listBudgets(), parents, {
        day: "2026-12-05",
        currency: "RUB",
        kind: "subscription",
      })
    ).toBe(parents)
    expect(
      inheritedPayer(store.listBudgets(), parents, {
        day: "2026-12-07",
        currency: "RUB",
        kind: "subscription",
      })
    ).toBeNull()

    const rows = () =>
      store.listBudgets().find((b) => b.id === everyday.id)!.amounts
    // A new amount keeps the month's start, and later months inherit it.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      amountMinor: 2500000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      amountMinor: 3000000,
    })
    expect(rows().map((a) => [a.fromMonth, a.startDay])).toEqual([
      ["2026-10", 1],
      ["2026-12", 7],
      ["2027-02", 7],
    ])
    // Moving January back to the 1st with the same amount is a change,
    // and the months that shared the old day follow it.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      startDay: 1,
      amountMinor: 2500000,
    })
    expect(rows().map((a) => [a.fromMonth, a.startDay])).toEqual([
      ["2026-10", 1],
      ["2026-12", 7],
      ["2027-01", 1],
      ["2027-02", 1],
    ])
    expect(at("2026-12", "2026-12-20").Everyday).toEqual([
      "2026-12-07",
      "2026-12-31",
      2500000,
      70000,
    ])
    expect(at("2027-01", "2026-12-20").Everyday).toEqual([
      "2027-01-01",
      "2027-01-31",
      2500000,
      30000,
    ])

    // A backup keeps the days, and what a day of its own is: a restored
    // ledger answers the next move the way this one does.
    const { db } = createDb(":memory:")
    runMigrations(db, migrations)
    const copy = new Store(db)
    new SpendingStore(db, copy)
    const doc = ledgerDocument.parse(exportLedger(store))
    expect(importLedger(copy, doc, { dryRun: false }).errors).toEqual([])
    expect(copy.listBudgets().map((b) => b.amounts)).toEqual(
      store.listBudgets().map((b) => b.amounts)
    )
    for (const s of [store, copy])
      s.setBudgetAmount(everyday.id, {
        fromMonth: "2027-01",
        startDay: 12,
        amountMinor: 2500000,
      })
    expect(copy.listBudgets().map((b) => b.amounts)).toEqual(
      store.listBudgets().map((b) => b.amounts)
    )
  })

  it("leaves a charge whose budget paused mid-month to the owner", () => {
    const subs = store.createBudget({
      name: "Subscriptions",
      partyId: parents,
      scope: "subscriptions",
      currencies: ["RUB"],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-10",
    })
    store.createBudget({
      name: "Everyday",
      partyId: parents,
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-10",
    })
    // December's money was to come on the 7th; instead the budget ends
    // there, so November's period runs to the 6th and nothing follows.
    store.setBudgetAmount(subs.id, {
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: 4000000,
    })
    store.setBudgetAmount(subs.id, { fromMonth: "2026-12", amountMinor: null })
    const charge = pay({ paidOn: "2026-12-05", amountMinor: 300000 })
    const refund = pay({
      kind: "refund",
      paidOn: "2026-12-09",
      amountMinor: 100000,
      refundOfId: charge.id,
    })
    const dec = spending.budgetMonth("2026-12", "2026-12-20", convert)
    // The charge counts in the period that ended on the 6th; its refund
    // has nowhere to go and waits for the owner instead of vanishing.
    expect(dec.usage.map((u) => u.budget.name)).toEqual(["Everyday"])
    expect(dec.outside.map((o) => [o.id, o.amountMinor])).toEqual([
      [refund.id, -100000],
    ])
    expect(
      spending
        .budgetMonth("2026-11", "2026-12-20", convert)
        .usage.find((u) => u.budget.id === subs.id)?.spentMinor
    ).toBe(300000)
  })

  it("stops where a month begins, and never on one that has begun", () => {
    const { everyday } = setUpDecember()
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: 2000000,
    })
    const rows = () =>
      store.listBudgets().find((b) => b.id === everyday.id)!.amounts
    // Stopping December ends its own period, whichever day is asked for,
    // so November keeps the days it counted (1 November to 6 December).
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      startDay: 20,
      amountMinor: null,
    })
    expect(rows().at(-1)).toMatchObject({
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: null,
    })
    expect(
      spending
        .budgetMonth("2026-11", "2026-12-04", convert)
        .usage.find((u) => u.budget.id === everyday.id)?.period.to
    ).toBe("2026-12-06")
    // A month that has begun, or begins today, keeps what it counted:
    // today is 4 December, so a budget running from the 1st of each month
    // stops from January at the earliest.
    const all = store.createBudget({
      name: "All",
      scope: "manual",
      currency: "RUB",
      amountMinor: 1000000,
      fromMonth: "2026-11",
    })
    conflict(() =>
      store.setBudgetAmount(all.id, { fromMonth: "2026-12", amountMinor: null })
    )
    // Nor on the day a period begins: today's charges stay in it.
    store.setBudgetAmount(all.id, {
      fromMonth: "2026-12",
      startDay: 4,
      amountMinor: 1000000,
    })
    conflict(() =>
      store.setBudgetAmount(all.id, { fromMonth: "2026-12", amountMinor: null })
    )
    store.setBudgetAmount(all.id, { fromMonth: "2027-01", amountMinor: null })
    expect(
      amountIn(
        store.listBudgets().find((b) => b.id === all.id)!,
        "2026-12"
      )
    ).toBe(1000000)

    // A stop that has taken effect holds: starting the budget again on a
    // later day of the same month would hand the days between to November.
    vi.setSystemTime(new Date("2026-12-10T09:00:00Z"))
    conflict(() =>
      store.setBudgetAmount(everyday.id, {
        fromMonth: "2026-12",
        startDay: 20,
        amountMinor: 2000000,
      })
    )
    // Stopping a month nothing covers writes no boundary of its own, and
    // still cancels what was scheduled after it.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-03",
      amountMinor: 1000000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      amountMinor: null,
    })
    expect(rows().map((a) => a.fromMonth)).toEqual(["2026-10", "2026-12"])
    // What it cannot do is call off a month the budget already counts.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      amountMinor: 1000000,
    })
    vi.setSystemTime(new Date("2027-03-10T09:00:00Z"))
    conflict(() =>
      store.setBudgetAmount(everyday.id, {
        fromMonth: "2026-12",
        amountMinor: null,
      })
    )
    expect(rows().map((a) => a.fromMonth)).toEqual([
      "2026-10",
      "2026-12",
      "2027-01",
    ])
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      startDay: 20,
      amountMinor: 2000000,
    })
    expect(rows().map((a) => [a.fromMonth, a.startDay, a.amountMinor])).toEqual(
      [
        ["2026-10", 1, 4000000],
        ["2026-12", 7, null],
        ["2027-01", 20, 2000000],
      ]
    )
    // Undoing the stop takes the budget back from the day it stopped.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      amountMinor: 2000000,
    })
    expect(rows().map((a) => [a.fromMonth, a.startDay, a.amountMinor])).toEqual(
      [
        ["2026-10", 1, 4000000],
        ["2026-12", 7, 2000000],
        ["2027-01", 20, 2000000],
      ]
    )
  })

  it("pins the day of a stop that was written before days were kept", () => {
    const { everyday } = setUpDecember()
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      amountMinor: null,
    })
    // A ledger written before budget months could start late: every day
    // follows the row before it, the stop included.
    db.update(budgetAmounts)
      .set({ startDay: null })
      .where(eq(budgetAmounts.budgetId, everyday.id))
      .run()
    const old = ledgerDocument.parse({
      ...exportLedger(store),
      version: 3,
      budgets: exportLedger(store).budgets.map((b) => ({
        ...b,
        amounts: b.amounts.map(({ startDay: _d, ...a }) => a),
      })),
    })
    const { db: copyDb } = createDb(":memory:")
    runMigrations(copyDb, migrations)
    const copy = new Store(copyDb)
    new SpendingStore(copyDb, copy)
    expect(importLedger(copy, old, { dryRun: false }).errors).toEqual([])
    // Moving December's start cannot drag the stop with it.
    copy.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      startDay: 20,
      amountMinor: 2000000,
    })
    expect(
      copy
        .listBudgets()
        .find((b) => b.id === everyday.id)!
        .amounts.map((a) => [a.fromMonth, a.startDay])
    ).toEqual([
      ["2026-10", 1],
      ["2026-12", 20],
      ["2027-02", 1],
    ])
  })

  it("keeps a month's end apart from its amount and its start", () => {
    const b = store.createBudget({
      name: "Everyday",
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amountMinor: 2000000,
      fromMonth: "2026-12",
      startDay: 7,
      endsOn: "2026-12-31",
    })
    const ends = () => store.listBudgets().find((x) => x.id === b.id)!.ends
    const amounts = () =>
      store
        .listBudgetsAsWritten()
        .find((x) => x.id === b.id)!
        .amounts.map((a) => [a.fromMonth, a.startDay, a.amountMinor])
    // Created with an end, as the dialog sends it.
    expect(ends()).toEqual([{ month: "2026-12", endsOn: "2026-12-31" }])
    // Moving the start, or changing the amount, keeps the end.
    store.setBudgetAmount(b.id, {
      fromMonth: "2026-12",
      startDay: 5,
      amountMinor: 2000000,
    })
    store.setBudgetAmount(b.id, { fromMonth: "2026-12", amountMinor: 2100000 })
    expect(ends()).toEqual([{ month: "2026-12", endsOn: "2026-12-31" }])
    // An end outside the month and the one after, or before the start,
    // or in a month the budget does not run, is refused.
    conflict(() =>
      store.setBudgetEnd(b.id, { month: "2026-12", endsOn: "2027-02-01" })
    )
    conflict(() =>
      store.setBudgetEnd(b.id, { month: "2026-12", endsOn: "2026-12-02" })
    )
    conflict(() =>
      store.setBudgetEnd(b.id, { month: "2026-11", endsOn: "2026-11-20" })
    )
    // An end in a month with no amount row of its own writes no amount:
    // a raise from an earlier month still reaches it.
    store.setBudgetEnd(b.id, { month: "2027-03", endsOn: "2027-03-20" })
    store.setBudgetAmount(b.id, { fromMonth: "2027-01", amountMinor: 2500000 })
    expect(amounts()).toEqual([
      ["2026-12", 5, 2100000],
      ["2027-01", null, 2500000],
    ])
    expect(
      amountIn(
        store.listBudgets().find((x) => x.id === b.id)!,
        "2027-03"
      )
    ).toBe(2500000)
    // Null opens it again, and nothing inherits an end.
    store.setBudgetEnd(b.id, { month: "2026-12", endsOn: null })
    store.setBudgetEnd(b.id, { month: "2027-03", endsOn: null })
    expect(ends()).toEqual([])
    expect(
      periodOf(
        store.listBudgets().find((x) => x.id === b.id)!,
        "2027-03"
      )?.to
    ).toBe("2027-04-04")
    // A date that does not exist is refused.
    expect(() =>
      budgetEndInput.parse({ month: "2027-02", endsOn: "2027-02-30" })
    ).toThrow()
  })

  it("writes a month's start, amount and end as one, checked together", () => {
    const b = store.createBudget({
      name: "Everyday",
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amountMinor: 2000000,
      fromMonth: "2027-01",
      startDay: 5,
      endsOn: "2027-01-31",
    })
    const period = (month: string) => {
      const p = periodOf(
        store.listBudgets().find((x) => x.id === b.id)!,
        month
      )
      return p && [p.from, p.to]
    }
    // Moving January to the 10th and its end into February: February
    // follows January, so neither write alone would pass.
    store.setBudgetMonth(b.id, {
      amount: { fromMonth: "2027-01", startDay: 10, amountMinor: 2000000 },
      end: { month: "2027-01", endsOn: "2027-02-08" },
    })
    expect(period("2027-01")).toEqual(["2027-01-10", "2027-02-08"])
    // A month the budget does not run yet gets its amount and end at once.
    store.setBudgetAmount(b.id, { fromMonth: "2027-03", amountMinor: null })
    store.setBudgetMonth(b.id, {
      amount: { fromMonth: "2027-04", startDay: 7, amountMinor: 1500000 },
      end: { month: "2027-04", endsOn: "2027-04-20" },
    })
    expect(period("2027-04")).toEqual(["2027-04-07", "2027-04-20"])
    // One write is one entry in the history, from what was to what is.
    const entries = () =>
      db
        .select({ action: auditLog.action })
        .from(auditLog)
        .where(eq(auditLog.entityId, b.id))
        .all()
        .map((r) => r.action)
    const count = entries().length
    store.setBudgetMonth(b.id, {
      amount: { fromMonth: "2027-04", startDay: 6, amountMinor: 1500000 },
      end: { month: "2027-04", endsOn: "2027-04-21" },
    })
    expect(entries().slice(count)).toEqual(["month"])
    store.setBudgetMonth(b.id, {
      amount: { fromMonth: "2027-04", startDay: 7, amountMinor: 1500000 },
      end: { month: "2027-04", endsOn: "2027-04-20" },
    })
    // A whole that does not hold is refused, and nothing of it is kept.
    conflict(() =>
      store.setBudgetMonth(b.id, {
        amount: { fromMonth: "2027-04", startDay: 25, amountMinor: 1600000 },
        end: { month: "2027-04", endsOn: "2027-04-20" },
      })
    )
    expect(period("2027-04")).toEqual(["2027-04-07", "2027-04-20"])
    expect(
      amountIn(
        store.listBudgets().find((x) => x.id === b.id)!,
        "2027-04"
      )
    ).toBe(1500000)
  })

  it("lists a refund of an automatic charge its period no longer covers", () => {
    const { subs } = setUpDecember()
    store.setBudgetAmount(subs.id, { fromMonth: "2027-01", amountMinor: null })
    const charge = pay({ paidOn: "2026-12-20", amountMinor: 100000 })
    const back = pay({
      kind: "refund",
      paidOn: "2027-01-03",
      amountMinor: 40000,
      refundOfId: charge.id,
    })
    store.setBudgetEnd(subs.id, { month: "2026-12", endsOn: "2026-12-10" })
    for (const today of ["2026-12-28", "2027-01-10"]) {
      expect(
        spending.budgetMonth("2026-12", today, convert).outside.map((o) => o.id)
      ).toContain(charge.id)
      expect(
        spending.budgetMonth("2027-01", today, convert).outside.map((o) => o.id)
      ).toEqual([back.id])
    }
  })

  it("refuses a move that would carry a start past an end", () => {
    const b = store.createBudget({
      name: "Everyday",
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amountMinor: 2000000,
      fromMonth: "2027-01",
    })
    // February follows January and ends on the 10th.
    store.setBudgetEnd(b.id, { month: "2027-02", endsOn: "2027-02-10" })
    // Moving January to the 15th would start February after its end.
    conflict(() =>
      store.setBudgetAmount(b.id, {
        fromMonth: "2027-01",
        startDay: 15,
        amountMinor: 2000000,
      })
    )
    // So would an end the next start cuts short, either way round.
    store.setBudgetAmount(b.id, {
      fromMonth: "2027-03",
      startDay: 5,
      amountMinor: 2000000,
    })
    conflict(() =>
      store.setBudgetEnd(b.id, { month: "2027-02", endsOn: "2027-03-20" })
    )
    store.setBudgetEnd(b.id, { month: "2027-02", endsOn: "2027-03-04" })
    conflict(() =>
      store.setBudgetAmount(b.id, {
        fromMonth: "2027-03",
        startDay: 2,
        amountMinor: 2000000,
      })
    )
    // A stop takes away the ends of its month and the ones after it.
    store.setBudgetAmount(b.id, { fromMonth: "2027-02", amountMinor: null })
    expect(store.listBudgets().find((x) => x.id === b.id)!.ends).toEqual([])
  })

  it("lists a charge in the days between a period that ended and a stop", () => {
    const { everyday } = setUpDecember()
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: 2000000,
    })
    store.setBudgetEnd(everyday.id, { month: "2026-12", endsOn: "2026-12-31" })
    // Nothing comes in January: the budget stops from the 7th.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      startDay: 7,
      amountMinor: null,
    })
    const stray = line({ occurredOn: "2027-01-03", amountMinor: -40000 })
    const january = spending.budgetMonth("2027-01", "2027-01-20", convert)
    expect(january.usage.map((u) => u.budget.id)).not.toContain(everyday.id)
    expect(january.outside.map((o) => o.id)).toEqual([stray.id])
    // A month the budget never reaches stays quiet.
    expect(
      spending.budgetMonth("2027-03", "2027-03-10", convert).outside
    ).toEqual([])
  })

  it("lists a refund of an assigned charge its period no longer covers", () => {
    const { subs } = setUpDecember()
    // A top-up assigned to the subscriptions budget, and part of it back.
    const topUp = pay({
      kind: "top_up",
      paidOn: "2026-12-20",
      amountMinor: 100000,
      budgetId: subs.id,
    })
    const back = pay({
      kind: "refund",
      paidOn: "2026-12-22",
      amountMinor: 40000,
      refundOfId: topUp.id,
    })
    // December's subscriptions money ran out on the 10th.
    store.setBudgetEnd(subs.id, { month: "2026-12", endsOn: "2026-12-10" })
    const december = spending.budgetMonth("2026-12", "2026-12-28", convert)
    expect(december.outside.map((o) => [o.id, o.amountMinor])).toEqual([
      [topUp.id, 100000],
      [back.id, -40000],
    ])
  })

  it("leaves a budget stopped from the 1st out of the month after", () => {
    const subs = store.createBudget({
      name: "Subscriptions",
      partyId: parents,
      scope: "subscriptions",
      currencies: ["RUB"],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-11",
    })
    store.setBudgetAmount(subs.id, { fromMonth: "2027-01", amountMinor: null })
    pay({ paidOn: "2027-01-05", amountMinor: 30000 })
    line({
      occurredOn: "2027-01-03",
      amountMinor: 6000000,
      description: "From parents",
      purpose: "income",
      categoryId: "cat-allowance",
      partyId: parents,
    })
    const january = spending.budgetMonth("2027-01", "2027-01-20", convert)
    expect(january.outside).toEqual([])
    expect(january.received).toEqual([])
  })

  it("runs the owner's December to the last day and starts January afresh", () => {
    const { everyday, subs } = setUpDecember()
    for (const b of [everyday, subs]) {
      // The money came on the 7th and has to last to the end of the month.
      store.setBudgetAmount(b.id, {
        fromMonth: "2026-12",
        startDay: 7,
        amountMinor: amountIn(b, "2026-12")!,
      })
      store.setBudgetEnd(b.id, { month: "2026-12", endsOn: "2026-12-31" })
      // January brings a new month and new money on the 1st.
      store.setBudgetAmount(b.id, {
        fromMonth: "2027-01",
        startDay: 1,
        amountMinor: amountIn(b, "2026-12")!,
      })
    }
    const period = (id: string, month: string) => {
      const b = store.listBudgets().find((x) => x.id === id)!
      const p = periodOf(b, month)
      return p && [p.from, p.to]
    }
    expect(period(everyday.id, "2026-11")).toEqual(["2026-11-01", "2026-12-06"])
    expect(period(everyday.id, "2026-12")).toEqual(["2026-12-07", "2026-12-31"])
    expect(period(everyday.id, "2027-01")).toEqual(["2027-01-01", "2027-01-31"])
    expect(period(everyday.id, "2027-02")).toEqual(["2027-02-01", "2027-02-28"])
    expect(period(subs.id, "2026-12")).toEqual(["2026-12-07", "2026-12-31"])
    expect(period(subs.id, "2027-03")).toEqual(["2027-03-01", "2027-03-31"])

    // Charges land where the money they came from does.
    line({ occurredOn: "2026-12-03", amountMinor: -50000 })
    line({ occurredOn: "2026-12-20", amountMinor: -70000 })
    line({ occurredOn: "2027-01-05", amountMinor: -30000 })
    const spent = (month: string, today: string) =>
      Object.fromEntries(
        spending
          .budgetMonth(month, today, convert)
          .usage.map((u) => [u.budget.name, u.spentMinor])
      )
    expect(spent("2026-11", "2026-12-20").Everyday).toBe(50000)
    expect(spent("2026-12", "2026-12-20").Everyday).toBe(70000)
    expect(spent("2027-01", "2027-01-20").Everyday).toBe(30000)
  })

  it("leaves a charge in days no period covers to the owner", () => {
    const { everyday } = setUpDecember()
    // December's money ran out on the 20th; January's comes on the 1st.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: 2000000,
    })
    store.setBudgetEnd(everyday.id, { month: "2026-12", endsOn: "2026-12-20" })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      startDay: 1,
      amountMinor: 2000000,
    })
    const inside = line({ occurredOn: "2026-12-10", amountMinor: -10000 })
    const after = line({ occurredOn: "2026-12-27", amountMinor: -20000 })
    const december = spending.budgetMonth("2026-12", "2026-12-28", convert)
    expect(
      december.usage.find((u) => u.budget.id === everyday.id)?.spentMinor
    ).toBe(10000)
    expect(december.outside.map((o) => o.id)).toContain(after.id)
    expect(december.outside.map((o) => o.id)).not.toContain(inside.id)
  })

  it("leaves a boundary that has taken effect where it is", () => {
    const { everyday } = setUpDecember()
    const rows = () =>
      store.listBudgets().find((b) => b.id === everyday.id)!.amounts
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: 2000000,
    })
    // A stop writes its day down, so moving an earlier month's day later
    // cannot drag the boundary over days the budget already counted.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      amountMinor: null,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-11",
      startDay: 20,
      amountMinor: 4000000,
    })
    expect(rows().map((a) => [a.fromMonth, a.startDay])).toEqual([
      ["2026-10", 1],
      ["2026-11", 20],
      ["2026-12", 7],
      ["2027-01", 7],
    ])
    expect(rows().at(-1)?.amountMinor).toBeNull()
  })

  it("carries a moved day to the months that never chose one", () => {
    const { everyday } = setUpDecember()
    const rows = () =>
      store.listBudgets().find((b) => b.id === everyday.id)!.amounts
    for (const [fromMonth, startDay] of [
      ["2027-03", 1],
      ["2027-06", 15],
    ] as const)
      store.setBudgetAmount(everyday.id, {
        fromMonth,
        startDay,
        amountMinor: 2000000 + startDay,
      })
    // September takes no day of its own: it follows June.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-09",
      amountMinor: 2100000,
    })
    expect(rows().map((a) => [a.fromMonth, a.startDay])).toEqual([
      ["2026-10", 1],
      ["2026-12", 1],
      ["2027-03", 1],
      ["2027-06", 15],
      ["2027-09", 15],
    ])
    // March moves to the 5th: June was given the 15th on purpose, so it
    // and September, which follows June, stay as they are.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-03",
      startDay: 5,
      amountMinor: 2000001,
    })
    expect(rows().map((a) => [a.fromMonth, a.startDay])).toEqual([
      ["2026-10", 1],
      ["2026-12", 1],
      ["2027-03", 5],
      ["2027-06", 15],
      ["2027-09", 15],
    ])
    // Moving a month with no day of its own moves the months after it.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      startDay: 9,
      amountMinor: 2000000,
    })
    expect(rows().map((a) => [a.fromMonth, a.startDay])).toEqual([
      ["2026-10", 1],
      ["2026-12", 9],
      ["2027-03", 5],
      ["2027-06", 15],
      ["2027-09", 15],
    ])
  })

  it("gives a month a day of its own only when one is named for it", () => {
    const everyday = store.createBudget({
      name: "Everyday",
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2027-01",
      startDay: 7,
    })
    const rows = () =>
      store
        .listBudgets()
        .find((b) => b.id === everyday.id)!
        .amounts.map((a) => [a.fromMonth, a.startDay])
    // February takes no day of its own: it follows January, here and
    // after January moves.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      amountMinor: 4500000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      startDay: 20,
      amountMinor: 4000000,
    })
    expect(rows()).toEqual([
      ["2027-01", 20],
      ["2027-02", 20],
    ])
    // March is given the day it would have followed anyway: it is its
    // own from now on, whatever the months before it do.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-03",
      startDay: 20,
      amountMinor: 4500000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      startDay: 9,
      amountMinor: 4000000,
    })
    expect(rows()).toEqual([
      ["2027-01", 9],
      ["2027-02", 9],
      ["2027-03", 20],
    ])
    // A day a short month would put on the same date as the one it
    // follows is still that month's own: February takes the 28th, and
    // the months after it start on the 28th too, not the 31st.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-12",
      startDay: 31,
      amountMinor: 4500000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2028-02",
      startDay: 28,
      amountMinor: 4500000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2028-03",
      amountMinor: 4600000,
    })
    expect(rows().slice(-3)).toEqual([
      ["2027-12", 31],
      ["2028-02", 28],
      ["2028-03", 28],
    ])
  })

  it("keeps the month of a period reachable when nothing else happened in it", () => {
    const everyday = store.createBudget({
      name: "Everyday",
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-11",
      startDay: 7,
    })
    // The only charge falls in November's period, which runs to 6 December.
    line({ occurredOn: "2026-12-05", amountMinor: -50000 })
    const view = (today: IsoDate) =>
      spending.view({
        month: "2026-12",
        range: "month",
        currency: "RUB",
        today,
        convert,
        ratesVersion: 1,
      })
    expect(view("2026-12-20").bounds.first).toBe("2026-11")
    expect(
      spending
        .budgetMonth("2026-11", "2026-12-20", convert)
        .usage.find((u) => u.budget.id === everyday.id)?.spentMinor
    ).toBe(50000)
    // A budget called off before it ever ran stretches nothing, however
    // old the month it was going to start in.
    expect(
      importLedger(
        store,
        ledgerDocument.parse({
          format: "dues.ledger",
          version: 4,
          budgets: [
            {
              id: "planned",
              scope: "manual",
              currency: "RUB",
              amounts: [{ fromMonth: "2022-01", amountMinor: null }],
            },
          ],
        }),
        { dryRun: false }
      ).errors
    ).toEqual([])
    expect(view("2026-12-20").bounds.first).toBe("2026-11")
  })

  it("takes a budget back on the day a stop fell on, keeping its own day", () => {
    const everyday = store.createBudget({
      name: "Everyday",
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-10",
      startDay: 31,
    })
    // February stops on the 28th, the day the 31st falls on there.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      amountMinor: null,
    })
    // Taking it back by that day keeps the 31st, so March starts there.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      startDay: 28,
      amountMinor: 4000000,
    })
    // The same request again leaves the same ledger.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      startDay: 28,
      amountMinor: 4000000,
    })

    const budget = store.listBudgets().find((b) => b.id === everyday.id)!
    expect(budget.amounts.map((a) => [a.fromMonth, a.startDay])).toEqual([
      ["2026-10", 31],
      ["2027-02", 31],
    ])
    expect(periodOf(budget, "2027-03")?.from).toBe("2027-03-31")
    // Stopping a month the budget is already stopped before writes no
    // second boundary, so it can be started again later.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-04",
      amountMinor: null,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-06",
      amountMinor: 5000000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-06",
      amountMinor: null,
    })
    expect(
      store
        .listBudgets()
        .find((b) => b.id === everyday.id)!
        .amounts.map((a) => [a.fromMonth, a.amountMinor])
    ).toEqual([
      ["2026-10", 4000000],
      ["2027-02", 4000000],
      ["2027-04", null],
    ])
  })

  it("lists a charge its budget stopped covering, on any day the month is read", () => {
    const subs = store.createBudget({
      name: "Subscriptions",
      scope: "subscriptions",
      currencies: ["RUB"],
      currency: "RUB",
      amountMinor: 4000000,
      fromMonth: "2026-10",
    })
    store.setBudgetAmount(subs.id, {
      fromMonth: "2026-12",
      startDay: 7,
      amountMinor: 4000000,
    })
    store.setBudgetAmount(subs.id, { fromMonth: "2026-12", amountMinor: null })
    const late = pay({ paidOn: "2026-12-09", amountMinor: 300000 })
    for (const today of ["2026-12-04", "2026-12-20", "2027-02-01"])
      expect(
        spending
          .budgetMonth("2026-12", today, convert)
          .outside.map((o) => o.id),
        today
      ).toEqual([late.id])
    // Months the budget never reaches are not asked about.
    expect(
      spending.budgetMonth("2027-02", "2027-02-10", convert).outside
    ).toEqual([])
  })

  it("takes a line the owner assigned, and leaves out one they left out", () => {
    const { foreign } = setUpDecember()
    // The line is assigned to the foreign budget, its payment decides nothing.
    const entry = line({ amountMinor: -9000, description: "Tool seat" })
    spending.setEntryBudget(entry.id, {
      budgetId: foreign.id,
      offBudget: false,
    })
    expect(usage("2026-12").spent.Foreign).toBe(90) // 90 RUB → 0.90 EUR
    expect(usage("2026-12").spent.Everyday).toBe(0)
    // Leaving the line out takes it out of every budget.
    spending.setEntryBudget(entry.id, { budgetId: null, offBudget: true })
    expect(usage("2026-12").leftOut).toBe(1)
    conflict(() =>
      spending.setEntryBudget(entry.id, {
        budgetId: foreign.id,
        offBudget: true,
      })
    )
  })

  it("counts a payment matched to a statement line once, by the payment's decisions", async () => {
    setUpDecember()
    const p = pay({ amountMinor: 250000 })
    const file = Buffer.from(
      ["Дата;Сумма;Описание", "05.12.2026;-2500,00;TOOL"].join("\n")
    )
    const key = (await spending.previewImport(file)).groups[0].key
    await spending.commitImport(file, "s.csv", { [key]: card })
    const linked = spending.listEntries({
      from: "2026-12-01",
      to: "2026-12-31",
    })[0].splits[0]
    expect(linked.paymentId).toBe(p.id)
    expect(usage("2026-12").spent).toMatchObject({
      Subscriptions: 250000,
      Everyday: 0,
    })
    store.updatePayment(p.id, { offBudget: true })
    expect(usage("2026-12")).toMatchObject({
      spent: { Subscriptions: 0 },
      leftOut: 1,
    })
  })

  const importLines = async (...lines: string[]) => {
    const file = Buffer.from(["Дата;Сумма;Описание", ...lines].join("\n"))
    const key = (await spending.previewImport(file)).groups[0].key
    await spending.commitImport(file, "s.csv", { [key]: card })
  }

  it("counts a charge matched across the month boundary in the line's month", async () => {
    setUpDecember()
    // Paid on 30 November, the bank took it on 1 December.
    const p = pay({ paidOn: "2026-11-30", amountMinor: 250000 })
    await importLines("01.12.2026;-2500,00;TOOL")
    expect(
      spending.listEntries({ from: "2026-12-01" })[0].splits[0].paymentId
    ).toBe(p.id)
    expect(usage("2026-12").spent.Subscriptions).toBe(250000)
    expect(usage("2026-11").outside).toEqual([])
  })

  it("keeps a charge someone pays back out, whatever its line says", async () => {
    const { everyday } = setUpDecember()
    const p = pay({ amountMinor: 250000, reimburseById: parents })
    await importLines("05.12.2026;-2500,00;TOOL")
    const entry = spending.listEntries({ from: "2026-12-01" })[0]
    expect(entry.splits[0].paymentId).toBe(p.id)
    spending.setEntryBudget(entry.id, {
      budgetId: everyday.id,
      offBudget: false,
    })
    expect(usage("2026-12")).toMatchObject({
      paidBack: 1,
      spent: { Everyday: 0, Subscriptions: 0 },
    })
  })

  it("returns a refund to the budget its charge's line was assigned to", async () => {
    const { foreign } = setUpDecember()
    const p = pay({ amountMinor: 250000 })
    await importLines("05.12.2026;-2500,00;TOOL")
    const entry = spending.listEntries({ from: "2026-12-01" })[0]
    spending.setEntryBudget(entry.id, {
      budgetId: foreign.id,
      offBudget: false,
    })
    pay({
      kind: "refund",
      amountMinor: 100000,
      refundOfId: p.id,
      paidOn: "2026-12-10",
    })
    // 2 500 − 1 000 RUB at 0.01 EUR each.
    expect(usage("2026-12").spent).toMatchObject({
      Subscriptions: 0,
      Foreign: 1500,
    })
    // A refund of nothing known waits to be assigned.
    pay({ kind: "refund", amountMinor: 500, paidOn: "2026-12-11" })
    expect(usage("2026-12").outside.map((o) => o.amountMinor)).toEqual([-500])
  })

  it("keeps scheduled amounts and the months a budget counted", () => {
    const { everyday } = setUpDecember()
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-03",
      amountMinor: 3000000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      amountMinor: 3000000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      amountMinor: 2500000,
    })
    const b = store.listBudgets().find((x) => x.id === everyday.id)!
    expect(amountIn(b, "2027-02")).toBe(2500000)
    expect(amountIn(b, "2027-03")).toBe(3000000)
    // Pausing from its first month would erase October and November.
    conflict(() =>
      store.setBudgetAmount(everyday.id, {
        fromMonth: "2026-10",
        amountMinor: null,
      })
    )
    // Repeating the amount before adds nothing.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-11",
      amountMinor: 4000000,
    })
    expect(
      store
        .listBudgets()
        .find((x) => x.id === everyday.id)!
        .amounts.map((a) => a.fromMonth)
    ).toEqual(["2026-10", "2026-12", "2027-02", "2027-03"])
  })

  it("stops for good, keeps a scheduled row on re-save, and never stops in the past", () => {
    const { everyday } = setUpDecember()
    const rows = () =>
      store.listBudgets().find((x) => x.id === everyday.id)!.amounts
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      amountMinor: 2500000,
    })
    // Saving February again with December's amount keeps it apart.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-02",
      amountMinor: 2000000,
    })
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2026-12",
      amountMinor: 1500000,
    })
    expect(amountIn({ ...everyday, amounts: rows() }, "2027-02")).toBe(2000000)
    // Stopping from January drops what was scheduled after it.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      amountMinor: null,
    })
    expect(rows().map((a) => a.fromMonth)).toEqual([
      "2026-10",
      "2026-12",
      "2027-01",
    ])
    conflict(() =>
      store.setBudgetAmount(everyday.id, {
        fromMonth: "2026-11",
        amountMinor: null,
      })
    )
  })

  it("follows the original's payer as it is now, and leaves unknown refunds to the owner", () => {
    const all = store.createBudget({
      scope: "all",
      currency: "RUB",
      amountMinor: 1000000,
      fromMonth: "2026-12",
    })
    const original = pay({ amountMinor: 10000, reimburseById: parents })
    pay({ kind: "refund", amountMinor: 4000, refundOfId: original.id })
    expect(usage("2026-12")).toMatchObject({ paidBack: 2 })
    // Nobody pays it back any more: the charge and its refund both count.
    store.updatePayment(original.id, { reimburseById: null })
    expect(usage("2026-12").usage[0].spentMinor).toBe(6000)
    // A refund of nothing known: even "all spending" waits for the owner.
    const loose = pay({ kind: "refund", amountMinor: 500 })
    expect(usage("2026-12").outside.map((o) => o.id)).toEqual([loose.id])
    store.updatePayment(loose.id, { budgetId: all.id })
    expect(usage("2026-12").usage[0].spentMinor).toBe(5500)
  })

  it("does not return a refund to the budget of a charge that does not count", () => {
    setUpDecember()
    const original = pay({ amountMinor: 10000 })
    pay({ kind: "refund", amountMinor: 4000, refundOfId: original.id })
    expect(usage("2026-12").spent.Subscriptions).toBe(6000)
    store.updatePayment(original.id, { status: "void" })
    expect(usage("2026-12")).toMatchObject({
      spent: { Subscriptions: 0 },
      outside: [expect.objectContaining({ amountMinor: -4000 })],
    })
  })

  it("keeps a refund out once its charge is paid back, even when assigned", () => {
    const { foreign } = setUpDecember()
    const original = pay({ amountMinor: 10000 })
    pay({
      kind: "refund",
      amountMinor: 4000,
      refundOfId: original.id,
      budgetId: foreign.id,
    })
    expect(usage("2026-12").spent.Foreign).toBe(-40)
    store.updatePayment(original.id, { reimburseById: parents })
    expect(usage("2026-12")).toMatchObject({
      paidBack: 2,
      spent: { Foreign: 0 },
    })
  })

  it("names the line of a matched charge outside budgets, and its own pick only", async () => {
    const { foreign } = setUpDecember()
    store.setBudgetAmount(foreign.id, {
      fromMonth: "2027-01",
      amountMinor: null,
    })
    const p = pay({ paidOn: "2027-01-05", amountMinor: 250000, kind: "top_up" })
    await importLines("05.01.2027;-2500,00;TOOL")
    const entry = spending.listEntries({ from: "2027-01-01" })[0]
    spending.setEntryBudget(entry.id, {
      budgetId: foreign.id,
      offBudget: false,
    })
    expect(usage("2027-01").outside).toEqual([
      expect.objectContaining({
        target: "payment",
        id: p.id,
        lineId: entry.id,
        budgetId: foreign.id,
      }),
    ])
  })

  it("imports an old backup whose time zone this runtime does not know", () => {
    const doc = ledgerDocument.parse({
      format: "dues.ledger",
      version: 2,
      settings: {
        timeZone: "Mars/Olympus",
        allowance: { partyId: null, amountMinor: 100, currency: "RUB" },
      },
    })
    const { db } = createDb(":memory:")
    runMigrations(db, migrations)
    const fresh = new Store(db)
    new SpendingStore(db, fresh)
    expect(() => importLedger(fresh, doc, { dryRun: true })).not.toThrow()
    expect(importLedger(fresh, doc, { dryRun: false }).errors).toEqual([])
    expect(fresh.getSettings().timeZone).toBe("UTC")
    expect(fresh.listBudgets()).toHaveLength(1)
  })

  it("lists outside charges only where a budget of the month could take them", () => {
    setUpDecember()
    // November: an everyday allowance alone; subscriptions were not its business.
    pay({ paidOn: "2026-11-20", currency: "USD", amountMinor: 3100 })
    line({ occurredOn: "2026-11-20", amountMinor: -1000, offBudget: false })
    expect(usage("2026-11").outside).toEqual([])
    // September before any budget: nothing to show at all.
    pay({ paidOn: "2026-09-10", currency: "USD", amountMinor: 3100 })
    expect(usage("2026-09")).toMatchObject({ usage: [], outside: [] })
    // December has a budget taking what the owner assigns.
    pay({ currency: "USD", amountMinor: 3100 })
    expect(usage("2026-12").outside).toHaveLength(1)
  })

  it("keeps a renewal's payer out when they fund its budget, and refuses both at once", () => {
    const { subs } = setUpDecember()
    store.updateAccount(account, { reimburseById: parents })
    const compose = (paidOn: string) =>
      store.composePayment(
        composePaymentInput.parse({
          service: { id: toolService },
          account: { id: account },
          payment: { paidOn, amountMinor: 100000, currency: "RUB" },
        })
      )
    expect(compose("2026-11-28").reimburseById).toBe(parents)
    expect(compose("2026-12-17").reimburseById).toBeNull()
    conflict(() => pay({ budgetId: subs.id, reimburseById: parents }))
    conflict(() => pay({ budgetId: subs.id, offBudget: true }))
  })

  it("guards history: rules of past months, deletes, overlaps and payers", () => {
    const { everyday, subs } = setUpDecember()
    // Renaming is fine; changing what a budget with a past counts is not.
    expect(store.updateBudget(everyday.id, { name: "Daily" }).name).toBe(
      "Daily"
    )
    conflict(() => store.updateBudget(everyday.id, { scope: "all" }))
    conflict(() => store.deleteBudget(everyday.id))
    // Another automatic budget for RUB subscriptions would count twice.
    conflict(() =>
      store.createBudget({
        scope: "subscriptions",
        currencies: [],
        currency: "RUB",
        amountMinor: 1,
        fromMonth: "2027-01",
      })
    )
    // Stopping the first from February makes room for it.
    store.setBudgetAmount(subs.id, { fromMonth: "2027-02", amountMinor: null })
    const next = store.createBudget({
      scope: "subscriptions",
      currencies: [],
      currency: "RUB",
      amountMinor: 1,
      fromMonth: "2027-02",
    })
    // A budget with no past and nothing assigned can go.
    pay({ paidOn: "2027-02-01", budgetId: next.id })
    conflict(() => store.deleteBudget(next.id))
    conflict(() => store.deleteParty(parents))
    // An amount equal to the one before it adds no row.
    store.setBudgetAmount(everyday.id, {
      fromMonth: "2027-01",
      amountMinor: 2000000,
    })
    expect(
      store.listBudgets().find((b) => b.id === everyday.id)!.amounts
    ).toHaveLength(2)
  })

  it("round-trips budgets and assignments, and turns an old allowance into a budget", () => {
    const { foreign } = setUpDecember()
    pay({ currency: "USD", budgetId: foreign.id })
    line({ offBudget: true })
    const doc = ledgerDocument.parse(exportLedger(store))
    const { db } = createDb(":memory:")
    runMigrations(db, migrations)
    const copy = new Store(db)
    new SpendingStore(db, copy)
    expect(importLedger(copy, doc, { dryRun: false }).errors).toEqual([])
    expect(copy.listBudgets().map((b) => b.name)).toEqual(
      store.listBudgets().map((b) => b.name)
    )
    expect(copy.listPayments()[0].budgetId).toBe(foreign.id)

    // A version 2 backup: one undated allowance setting.
    const old = ledgerDocument.parse({
      ...exportLedger(store),
      version: 2,
      budgets: [],
      settings: {
        allowance: {
          partyId: parents,
          amountMinor: 4000000,
          currency: "RUB",
          covers: "everyday",
        },
      },
      payments: [],
    })
    const { db: db2 } = createDb(":memory:")
    runMigrations(db2, migrations)
    const fresh = new Store(db2)
    new SpendingStore(db2, fresh)
    expect(importLedger(fresh, old, { dryRun: false }).errors).toEqual([])
    expect(fresh.listBudgets()).toMatchObject([
      {
        id: "allowance",
        scope: "everyday",
        partyId: parents,
        amounts: [{ fromMonth: "2026-12", amountMinor: 4000000 }],
      },
    ])
    expect(fresh.getSettings()).not.toHaveProperty("allowance")
  })
})

describe("migration", () => {
  it("turns the allowance setting into a budget from the ledger's first month", () => {
    // Migrate to the release before budgets, write the old setting, then
    // apply the rest.
    const dir = mkdtempSync(join(tmpdir(), "dues-mig-"))
    cpSync(migrations, dir, { recursive: true })
    const journalPath = join(dir, "meta", "_journal.json")
    const journal = JSON.parse(readFileSync(journalPath, "utf8"))
    const full = structuredClone(journal)
    // Drizzle applies only migrations newer than the last one applied.
    journal.entries = journal.entries.filter(
      (e: { tag: string }) => e.tag < "0019"
    )
    writeFileSync(journalPath, JSON.stringify(journal))
    const { db } = createDb(":memory:")
    runMigrations(db, dir)
    const store = new Store(db)
    const party = "parents"
    const service = "t"
    // The schema of that release: no budget columns yet.
    db.$client.exec(`
      insert into parties (id, name, currency) values ('${party}', 'Parents', 'RUB');
      insert into services (id, name) values ('${service}', 'T');
      insert into accounts (id, service_id, label) values ('a', '${service}', 'A');
      insert into payments (id, account_id, paid_on, amount_minor, currency)
        values ('p', 'a', '2024-11-20', 1, 'RUB');
    `)
    db.insert(settings)
      .values({
        key: "allowance",
        value: { partyId: party, amountMinor: 4000000, currency: "RUB" },
      })
      .run()
    writeFileSync(journalPath, JSON.stringify(full))
    runMigrations(db, dir)
    expect(store.listBudgets()).toMatchObject([
      {
        id: "allowance",
        name: null,
        partyId: party,
        scope: "everyday",
        currencies: [],
        currency: "RUB",
        amounts: [{ fromMonth: "2024-11", amountMinor: 4000000 }],
      },
    ])
    expect(store.getSettings()).not.toHaveProperty("allowance")
  })
})
