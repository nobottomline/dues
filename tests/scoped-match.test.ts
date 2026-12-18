import { beforeEach, describe, expect, it } from "vitest"
import { addDays } from "../shared/dates"
import { accountInput, paymentInput, serviceInput } from "../shared/domain"
import {
  entryClassifyInput,
  manualEntryInput,
  moneyAccountInput,
} from "../shared/spending"
import { createDb, runMigrations } from "../server/db/client"
import { entries, splits } from "../server/db/schema"
import { SpendingStore } from "../server/spending"
import { Store } from "../server/store"

// A single edit (a line added, deleted or classified by hand, a guessed link
// decided) rematches only the lines near it. These tests check that the
// scoped pass leaves the ledger exactly where the full pass would: the same
// transfer pairs, payment links, doubts and friends' shares. Synthetic data.

const START = "2026-01-01"
const OWN_NAME = "Тест Тестов"

/** A small deterministic generator, so a failure can be replayed. */
function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

describe("scoped matching", () => {
  let db: ReturnType<typeof createDb>["db"]
  let store: Store
  let spending: SpendingStore
  let main: string
  let savings: string
  let account: string

  beforeEach(() => {
    db = createDb(":memory:").db
    runMigrations(db, "drizzle")
    store = new Store(db)
    spending = new SpendingStore(db, store)
    store.updateSettings({ ownNames: [OWN_NAME] })
    const service = store.createService(
      serviceInput.parse({ name: "Example Cloud" })
    ).id
    account = store.createAccount(
      accountInput.parse({ serviceId: service, label: "Seat" })
    ).id
    main = spending.createAccount(
      moneyAccountInput.parse({ name: "Main", currency: "RUB" })
    ).id
    savings = spending.createAccount(
      moneyAccountInput.parse({ name: "Savings", currency: "RUB" })
    ).id
    seed(random(7))
    spending.match()
  })

  let n = 0
  function line(
    accountId: string,
    occurredOn: string,
    amountMinor: number,
    text: Partial<{
      description: string
      counterparty: string
      mcc: string
      bankCategory: string
    }>
  ) {
    const id = `e${++n}`
    db.insert(entries)
      .values({
        id,
        accountId,
        occurredOn,
        amountMinor,
        currency: "RUB",
        description: text.description ?? "",
        counterparty: text.counterparty ?? null,
        mcc: text.mcc ?? null,
        bankCategory: text.bankCategory ?? null,
        fingerprint: `f:${id}`,
      })
      .run()
    db.insert(splits)
      .values({
        id: `s${n}`,
        entryId: id,
        amountMinor,
        purpose: amountMinor < 0 ? "spend" : "income",
      })
      .run()
    return id
  }

  /**
   * Four months of transfers between the two accounts, subscription
   * charges with their payments, café bills and friends' shares, with
   * amounts drawn from a few values so that candidates compete.
   */
  function seed(next: () => number) {
    const pick = <T>(xs: T[]) => xs[Math.floor(next() * xs.length)]
    for (let d = 0; d < 120; d++) {
      const day = addDays(START, d)
      if (next() < 0.6) {
        const amount = pick([100000, 250000, 500000])
        line(main, day, -amount, {
          description: "Перевод",
          counterparty: OWN_NAME,
        })
        line(savings, addDays(day, Math.floor(next() * 4)), amount, {
          description: "Пополнение",
        })
      }
      if (next() < 0.35) {
        const amount = pick([49900, 99900])
        const paidOn = addDays(day, Math.floor(next() * 3))
        store.createPayment(
          paymentInput.parse({
            accountId: account,
            amountMinor: amount,
            currency: "RUB",
            paidOn,
          })
        )
        if (next() < 0.8)
          line(main, day, -amount, {
            description: "EXAMPLE CLOUD",
            mcc: "5734",
          })
      }
      if (next() < 0.3) {
        const bill = pick([300000, 450000])
        line(main, day, -bill, { description: "Кафе", mcc: "5812" })
        if (next() < 0.7)
          line(
            main,
            addDays(day, Math.floor(next() * 4)),
            pick([100000, 150000]),
            {
              description: "Иван П.",
            }
          )
      }
    }
  }

  /** What matching decided, with automatic group ids replaced by the partner. */
  function state() {
    const rows = db.select().from(splits).all()
    const groups = new Map<string, string[]>()
    for (const r of rows)
      if (r.transferGroup)
        groups.set(r.transferGroup, [
          ...(groups.get(r.transferGroup) ?? []),
          r.id,
        ])
    return Object.fromEntries(
      rows
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((r) => [
          r.id,
          {
            purpose: r.purpose,
            categoryId: r.categoryId,
            ruleId: r.ruleId,
            paymentId: r.paymentId,
            matchDoubt: r.matchDoubt,
            shareOf: r.shareOf,
            manual: r.manual,
            pairedWith: r.transferGroup
              ? groups
                  .get(r.transferGroup)!
                  .filter((id) => id !== r.id)
                  .sort()
                  .join(",")
              : null,
          },
        ])
    )
  }

  /** The scoped pass already did what the full one does. */
  function expectSettled() {
    const scoped = state()
    spending.match()
    expect(state()).toEqual(scoped)
  }

  it("starts from a settled ledger with pairs, links and shares", () => {
    const s = Object.values(state())
    expect(s.filter((r) => r.pairedWith).length).toBeGreaterThan(40)
    expect(s.filter((r) => r.paymentId).length).toBeGreaterThan(10)
    expect(s.filter((r) => r.shareOf).length).toBeGreaterThan(5)
    expectSettled()
  })

  it("adds and deletes hand-written lines", () => {
    for (const d of [3, 17, 40, 41, 88, 119]) {
      const day = addDays(START, d)
      // A transfer leg, a subscription charge and a café bill by hand.
      const leg = spending.addEntry(
        manualEntryInput.parse({
          accountId: savings,
          occurredOn: day,
          amountMinor: 250000,
          description: "Moved",
          purpose: "transfer",
        })
      )
      expectSettled()
      const charge = spending.addEntry(
        manualEntryInput.parse({
          accountId: main,
          occurredOn: day,
          amountMinor: -49900,
          description: "Example Cloud",
        })
      )
      expectSettled()
      spending.deleteEntry(leg.id)
      expectSettled()
      spending.deleteEntry(charge.id)
      expectSettled()
    }
  })

  it("classifies one line and many", () => {
    const all = spending.listEntries()
    const paired = all.filter((e) => e.splits[0]?.transferGroup).slice(0, 6)
    for (const e of paired) {
      spending.classifyEntry(
        e.id,
        entryClassifyInput.parse({ purpose: "spend" })
      )
      expectSettled()
    }
    const linked = all.filter((e) => e.splits[0]?.paymentId).slice(0, 4)
    for (const e of linked) {
      spending.classifyEntry(
        e.id,
        entryClassifyInput.parse({ purpose: "income" })
      )
      expectSettled()
    }
    // Lines months apart, and a bulk decision over many of them.
    spending.classifyMany({
      ids: [all[2].id, all[90].id, all[180].id, all[181].id],
      purpose: "spend",
      categoryId: null,
    })
    expectSettled()
    spending.classifyMany({
      ids: all.filter((_, i) => i % 3 === 0).map((e) => e.id),
      purpose: "transfer",
      categoryId: null,
    })
    expectSettled()
  })

  it("decides guessed links", () => {
    const queue = spending.reviewQueue()
    expect(queue.length).toBeGreaterThan(0)
    for (const item of queue.slice(0, 6)) {
      const other = item.candidates.find((c) => !c.linkedHere)
      if (other && !other.linkedElsewhere)
        spending.resolveMatch(item.splitId, {
          action: "link",
          paymentId: other.paymentId,
        })
      else spending.resolveMatch(item.splitId, { action: "unlink" })
      expectSettled()
    }
  })

  it("notes each changed month once, however many lines a write touches", () => {
    // The first read sets up the triggers.
    spending.view({
      month: "2026-02",
      range: "month",
      currency: "RUB",
      today: "2026-12-04",
      convert: (amount) => amount,
      ratesVersion: 0,
    })
    db.$client
      .prepare("update splits set amount_minor = amount_minor + 1")
      .run()
    db.$client
      .prepare("update entries set payee = coalesce(payee, '') || '!'")
      .run()
    const months = db.$client
      .prepare("select month from dirty_months order by month")
      .pluck()
      .all()
    expect(months).toEqual([...new Set(months)])
    expect(months).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
      "2026-04",
      "2026-05",
    ])
  })

  it("does not dirty months on a no-op updated_at write", () => {
    spending.view({
      month: "2026-02",
      range: "month",
      currency: "RUB",
      today: "2026-12-04",
      convert: (amount) => amount,
      ratesVersion: 0,
    })
    db.$client.prepare("update splits set updated_at = updated_at").run()
    db.$client.prepare("update entries set updated_at = updated_at").run()
    db.$client
      .prepare("update entries set updated_at = '2026-12-05T00:00:00.000Z'")
      .run()
    const months = db.$client
      .prepare("select month from dirty_months order by month")
      .pluck()
      .all()
    expect(months).toEqual([])
  })

  it("follows a multi-hop transfer cascade past the initial seven-day window", () => {
    const base = "2026-08-01"
    const legs: string[] = []
    for (let i = 0; i < 7; i++) {
      const out = i % 2 === 0
      const created = spending.addEntry(
        manualEntryInput.parse({
          accountId: out ? main : savings,
          occurredOn: addDays(base, i * 2),
          amountMinor: out ? -77700 : 77700,
          description: `Chain ${i}`,
          purpose: "transfer",
        })
      )
      legs.push(created.id)
    }
    expectSettled()
    // Deleting the first leg shifts every pair down the 12-day chain.
    spending.deleteEntry(legs[0])
    expectSettled()
  })
})

describe("scoped payment release and relinkPayments window", () => {
  it("re-matches a released guess-held line outside the initial range to another eligible payment", () => {
    const db = createDb(":memory:").db
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const spending = new SpendingStore(db, store)
    const service = store.createService(
      serviceInput.parse({ name: "Example Cloud" })
    ).id
    const account = store.createAccount(
      accountInput.parse({ serviceId: service, label: "Seat" })
    ).id
    const main = spending.createAccount(
      moneyAccountInput.parse({ name: "Main", currency: "RUB" })
    ).id

    // P1 and P2 both match L_far only by foreign face price (guess-held).
    // P1 is on 2026-06-11, L_far on 2026-06-13 (2d from P1, 3d from P2 so P1
    // deterministically wins before release), P2 on 2026-06-16.
    const p1 = store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-06-11",
        amountMinor: 100000,
        currency: "RUB",
        faceAmountMinor: 1000,
        faceCurrency: "USD",
      })
    )
    const p2 = store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-06-16",
        amountMinor: 103000,
        currency: "RUB",
        faceAmountMinor: 1000,
        faceCurrency: "USD",
      })
    )
    // L_far sits outside the initial ±7d range around 2026-06-01 (ends 2026-06-08),
    // and P2 sits outside paidNear (ends 2026-06-11).
    db.insert(entries)
      .values({
        id: "e-far",
        accountId: main,
        occurredOn: "2026-06-13",
        amountMinor: -102000,
        currency: "RUB",
        merchantMinor: -1000,
        merchantCurrency: "USD",
        description: "EXAMPLE CLOUD",
        mcc: "5734",
        fingerprint: "f:e-far",
      })
      .run()
    db.insert(splits)
      .values({
        id: "s-far",
        entryId: "e-far",
        amountMinor: -102000,
        purpose: "spend",
      })
      .run()
    spending.match()
    const before = db
      .select()
      .from(splits)
      .all()
      .find((s) => s.id === "s-far")!
    expect(before.paymentId).toBe(p1.id)
    expect(before.matchDoubt).toBe(true)

    // L_exact on 2026-06-08 (at the edge of matchAround(["2026-06-01"])) matches P1
    // by exact amount, releasing L_far (2026-06-14). Expanding ranges via releasedDays
    // brings P2 (2026-06-17) into scope so L_far re-matches to P2.
    db.insert(entries)
      .values({
        id: "e-exact",
        accountId: main,
        occurredOn: "2026-06-08",
        amountMinor: -100000,
        currency: "RUB",
        description: "EXAMPLE CLOUD",
        mcc: "5734",
        fingerprint: "f:e-exact",
      })
      .run()
    db.insert(splits)
      .values({
        id: "s-exact",
        entryId: "e-exact",
        amountMinor: -100000,
        purpose: "spend",
      })
      .run()

    // Trigger matchAround(["2026-06-01"]) whose initial range is [2026-05-25, 2026-06-08].
    spending.addEntry(
      manualEntryInput.parse({
        accountId: main,
        occurredOn: "2026-06-01",
        amountMinor: -500,
        description: "Coffee",
      })
    )

    const after = Object.fromEntries(
      db
        .select()
        .from(splits)
        .all()
        .map((s) => [s.id, { paymentId: s.paymentId, doubt: s.matchDoubt }])
    )
    expect(after["s-exact"]).toEqual({ paymentId: p1.id, doubt: false })
    expect(after["s-far"]).toEqual({ paymentId: p2.id, doubt: true })
  })

  it("relinkPayments([day]) links matching payments in window and preserves unrelated links", () => {
    const db = createDb(":memory:").db
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const spending = new SpendingStore(db, store)
    const service = store.createService(
      serviceInput.parse({ name: "Example Cloud" })
    ).id
    const account = store.createAccount(
      accountInput.parse({ serviceId: service, label: "Seat" })
    ).id
    const main = spending.createAccount(
      moneyAccountInput.parse({ name: "Main", currency: "RUB" })
    ).id

    const insertLine = (
      id: string,
      occurredOn: string,
      amountMinor: number
    ) => {
      db.insert(entries)
        .values({
          id,
          accountId: main,
          occurredOn,
          amountMinor,
          currency: "RUB",
          description: "EXAMPLE CLOUD",
          mcc: "5734",
          fingerprint: `f:${id}`,
        })
        .run()
      db.insert(splits)
        .values({
          id: `s-${id}`,
          entryId: id,
          amountMinor,
          purpose: "spend",
        })
        .run()
    }

    const pFar = store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-01-10",
        amountMinor: 70000,
        currency: "RUB",
      })
    )
    insertLine("far", "2026-01-11", -70000)
    spending.match()

    const pNear = store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-06-10",
        amountMinor: 50000,
        currency: "RUB",
      })
    )
    insertLine("near", "2026-06-11", -50000)

    store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-09-10",
        amountMinor: 80000,
        currency: "RUB",
      })
    )
    insertLine("other", "2026-09-11", -80000)

    const result = spending.relinkPayments(["2026-06-10"])
    expect(result.paymentsMatched).toBe(1)

    const links = Object.fromEntries(
      db
        .select({ id: splits.id, paymentId: splits.paymentId })
        .from(splits)
        .all()
        .map((r) => [r.id, r.paymentId])
    )
    expect(links["s-near"]).toBe(pNear.id)
    expect(links["s-far"]).toBe(pFar.id)
    expect(links["s-other"]).toBeNull()
  })

  it("keeps rivalBands border splits read-only (preserving shareOf) while marking in-range matches doubtful and clearing shareOf on linked splits", () => {
    const db = createDb(":memory:").db
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const spending = new SpendingStore(db, store)
    const service = store.createService(
      serviceInput.parse({ name: "Example Cloud" })
    ).id
    const account = store.createAccount(
      accountInput.parse({ serviceId: service, label: "Seat" })
    ).id
    const main = spending.createAccount(
      moneyAccountInput.parse({ name: "Main", currency: "RUB" })
    ).id

    // Trigger edit is on 2026-06-15 -> initial ranges = [2026-06-08, 2026-06-22].
    // In-range credit on 2026-06-22, refund payment on 2026-06-24 (in paidNear),
    // and border shared-bill credit on 2026-06-26 (in rivalBands, outside ranges).
    db.insert(entries)
      .values([
        {
          id: "e-bill",
          accountId: main,
          occurredOn: "2026-06-25",
          amountMinor: -30000,
          currency: "RUB",
          description: "Dinner",
          mcc: "5812",
          fingerprint: "f:e-bill",
        },
        {
          id: "e-border-share",
          accountId: main,
          occurredOn: "2026-06-26",
          amountMinor: 10000,
          currency: "RUB",
          description: "Иван П.",
          fingerprint: "f:e-border-share",
        },
        {
          id: "e-inrange-credit",
          accountId: main,
          occurredOn: "2026-06-22",
          amountMinor: 10000,
          currency: "RUB",
          description: "Refund credit",
          fingerprint: "f:e-inrange-credit",
        },
      ])
      .run()
    db.insert(splits)
      .values([
        {
          id: "s-bill",
          entryId: "e-bill",
          amountMinor: -30000,
          purpose: "spend",
          categoryId: "cat-restaurants",
        },
        {
          id: "s-border-share",
          entryId: "e-border-share",
          amountMinor: 10000,
          purpose: "refund",
          ruleId: "builtin-shared-bill",
          shareOf: "s-bill",
        },
        {
          id: "s-inrange-credit",
          entryId: "e-inrange-credit",
          amountMinor: 10000,
          purpose: "refund",
          shareOf: "s-bill",
        },
      ])
      .run()

    // Refund payment on 2026-06-24 fits BOTH e-inrange-credit (06-22) and
    // e-border-share (06-26). A second refund on 2026-06-27 fits ONLY the
    // border split and must NOT be persisted onto it by rivalBands.
    const refundShared = store.createPayment(
      paymentInput.parse({
        accountId: account,
        kind: "refund",
        paidOn: "2026-06-24",
        amountMinor: 10000,
        currency: "RUB",
      })
    )
    store.createPayment(
      paymentInput.parse({
        accountId: account,
        kind: "refund",
        paidOn: "2026-06-25",
        amountMinor: 10000,
        currency: "RUB",
      })
    )

    // Scoped matchAround(["2026-06-15"]) -> ranges = [2026-06-08, 2026-06-22].
    spending.addEntry(
      manualEntryInput.parse({
        accountId: main,
        occurredOn: "2026-06-15",
        amountMinor: -500,
        description: "Coffee",
      })
    )

    const byId = Object.fromEntries(
      db
        .select()
        .from(splits)
        .all()
        .map((s) => [s.id, s])
    )
    // Border split must stay untouched (read-only rival) with shareOf intact.
    expect(byId["s-border-share"].paymentId).toBeNull()
    expect(byId["s-border-share"].shareOf).toBe("s-bill")
    // In-range split matched refundShared, cleared shareOf, and saw the border rival.
    expect(byId["s-inrange-credit"].paymentId).toBe(refundShared.id)
    expect(byId["s-inrange-credit"].shareOf).toBeNull()
    expect(byId["s-inrange-credit"].matchDoubt).toBe(true)

    // Also verify relinkPayments clears shareOf when linking an in-range split directly.
    const refundDirect = store.createPayment(
      paymentInput.parse({
        accountId: account,
        kind: "refund",
        paidOn: "2026-06-26",
        amountMinor: 10000,
        currency: "RUB",
      })
    )
    spending.relinkPayments(["2026-06-26"])
    const borderAfterRelink = db
      .select()
      .from(splits)
      .all()
      .find((s) => s.id === "s-border-share")!
    expect(borderAfterRelink.paymentId).toBe(refundDirect.id)
    expect(borderAfterRelink.shareOf).toBeNull()
  })

  it("relinkPayments([day]) re-matches a displaced guess-held payment outside days ± 3d", () => {
    const db = createDb(":memory:").db
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const spending = new SpendingStore(db, store)
    const service = store.createService(
      serviceInput.parse({ name: "Example Cloud" })
    ).id
    const account = store.createAccount(
      accountInput.parse({ serviceId: service, label: "Seat" })
    ).id
    const main = spending.createAccount(
      moneyAccountInput.parse({ name: "Main", currency: "RUB" })
    ).id

    // S1 (2026-06-13) is guess-held by P_old (2026-06-16, outside 2026-06-10 ± 3d)
    // via foreign face price ($10). S2 (2026-06-17) can also match P_old.
    const pOld = store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-06-16",
        amountMinor: 100000,
        currency: "RUB",
        faceAmountMinor: 1000,
        faceCurrency: "USD",
      })
    )
    db.insert(entries)
      .values([
        {
          id: "e-s1",
          accountId: main,
          occurredOn: "2026-06-13",
          amountMinor: -102000,
          currency: "RUB",
          merchantMinor: -1000,
          merchantCurrency: "USD",
          description: "EXAMPLE CLOUD",
          mcc: "5734",
          fingerprint: "f:e-s1",
        },
        {
          id: "e-s2",
          accountId: main,
          occurredOn: "2026-06-17",
          amountMinor: -101500,
          currency: "RUB",
          merchantMinor: -1000,
          merchantCurrency: "USD",
          description: "EXAMPLE CLOUD",
          mcc: "5734",
          fingerprint: "f:e-s2",
        },
      ])
      .run()
    db.insert(splits)
      .values([
        {
          id: "s-1",
          entryId: "e-s1",
          amountMinor: -102000,
          purpose: "spend",
        },
        {
          id: "s-2",
          entryId: "e-s2",
          amountMinor: -101500,
          purpose: "spend",
        },
      ])
      .run()
    spending.match()
    const before = Object.fromEntries(
      db
        .select()
        .from(splits)
        .all()
        .map((s) => [s.id, s.paymentId])
    )
    expect(before["s-1"]).toBe(pOld.id)
    expect(before["s-2"]).toBeNull()

    // Exact payment P_new on 2026-06-10 steals S1 (2026-06-13) from P_old (2026-06-16).
    const pNew = store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-06-10",
        amountMinor: 102000,
        currency: "RUB",
      })
    )
    spending.relinkPayments(["2026-06-10"])

    const after = Object.fromEntries(
      db
        .select()
        .from(splits)
        .all()
        .map((s) => [s.id, { paymentId: s.paymentId, doubt: s.matchDoubt }])
    )
    expect(after["s-1"]).toEqual({ paymentId: pNew.id, doubt: false })
    expect(after["s-2"]).toEqual({ paymentId: pOld.id, doubt: true })
  })

  it("invalidates MonthFacts.biggest when offBudget or entry/split display fields change", () => {
    const db = createDb(":memory:").db
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const spending = new SpendingStore(db, store)
    const main = spending.createAccount(
      moneyAccountInput.parse({ name: "Main", currency: "RUB" })
    ).id
    const big = spending.addEntry(
      manualEntryInput.parse({
        accountId: main,
        occurredOn: "2026-03-10",
        amountMinor: -99000,
        description: "Big Purchase",
      })
    )
    const readView = () =>
      spending.view({
        month: "2026-03",
        range: "month",
        currency: "RUB",
        today: "2026-03-20",
        convert: (a) => a,
        ratesVersion: 0,
      })

    expect(readView().biggest[0]).toMatchObject({
      id: big.id,
      offBudget: false,
    })

    // Toggling offBudget alone must invalidate the cached month (without
    // touching splits or any other entry column).
    spending.setEntryBudget(big.id, { budgetId: null, offBudget: true })
    expect(readView().biggest[0]).toMatchObject({
      id: big.id,
      offBudget: true,
    })

    // Updating a split note alone must also invalidate the cached month.
    db.$client
      .prepare("update splits set note = 'Personal gift' where entry_id = ?")
      .run(big.id)
    expect(readView().biggest[0].splits[0].note).toBe("Personal gift")
  })

  it("does not falsely count pre-existing transfer pairs in expanded round > 0 ranges", () => {
    const db = createDb(":memory:").db
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const spending = new SpendingStore(db, store)
    store.updateSettings({ ownNames: [OWN_NAME] })
    const service = store.createService(
      serviceInput.parse({ name: "Example Cloud" })
    ).id
    const account = store.createAccount(
      accountInput.parse({ serviceId: service, label: "Seat" })
    ).id
    const main = spending.createAccount(
      moneyAccountInput.parse({ name: "Main", currency: "RUB" })
    ).id
    const savings = spending.createAccount(
      moneyAccountInput.parse({ name: "Savings", currency: "RUB" })
    ).id

    // Pre-existing transfer pair on 2026-06-14 (outside initial [2026-05-25, 2026-06-08]).
    const p1 = store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: "2026-06-11",
        amountMinor: 100000,
        currency: "RUB",
        faceAmountMinor: 1000,
        faceCurrency: "USD",
      })
    )
    db.insert(entries)
      .values([
        {
          id: "e-tr-out",
          accountId: main,
          occurredOn: "2026-06-14",
          amountMinor: -500000,
          currency: "RUB",
          description: "Перевод",
          counterparty: OWN_NAME,
          fingerprint: "f:tr-out",
        },
        {
          id: "e-tr-in",
          accountId: savings,
          occurredOn: "2026-06-14",
          amountMinor: 500000,
          currency: "RUB",
          description: "Пополнение",
          fingerprint: "f:tr-in",
        },
        {
          id: "e-far-guess",
          accountId: main,
          occurredOn: "2026-06-14",
          amountMinor: -102000,
          currency: "RUB",
          merchantMinor: -1000,
          merchantCurrency: "USD",
          description: "EXAMPLE CLOUD",
          mcc: "5734",
          fingerprint: "f:far-guess",
        },
      ])
      .run()
    db.insert(splits)
      .values([
        {
          id: "s-tr-out",
          entryId: "e-tr-out",
          amountMinor: -500000,
          purpose: "spend",
        },
        {
          id: "s-tr-in",
          entryId: "e-tr-in",
          amountMinor: 500000,
          purpose: "income",
        },
        {
          id: "s-far-guess",
          entryId: "e-far-guess",
          amountMinor: -102000,
          purpose: "spend",
        },
      ])
      .run()
    expect(spending.match()).toEqual({ transfersPaired: 1, paymentsMatched: 1 })

    // Add an exact match on 2026-06-08 that steals p1 from e-far-guess (2026-06-14),
    // causing round 1 to expand ranges to cover 2026-06-14 (which already has the transfer pair).
    db.insert(entries)
      .values({
        id: "e-exact-steal",
        accountId: main,
        occurredOn: "2026-06-08",
        amountMinor: -100000,
        currency: "RUB",
        description: "EXAMPLE CLOUD",
        mcc: "5734",
        fingerprint: "f:exact-steal",
      })
      .run()
    db.insert(splits)
      .values({
        id: "s-exact-steal",
        entryId: "e-exact-steal",
        amountMinor: -100000,
        purpose: "spend",
      })
      .run()

    // Invoke matchAround(["2026-06-01"]) via private call to inspect transfersPaired directly.
    const counts = (
      spending as unknown as {
        matchAround: (days: string[]) => {
          transfersPaired: number
          paymentsMatched: number
        }
      }
    ).matchAround(["2026-06-01"])
    expect(counts.transfersPaired).toBe(0)
    expect(counts.paymentsMatched).toBe(1)
    const exactSplit = db
      .select()
      .from(splits)
      .all()
      .find((s) => s.id === "s-exact-steal")!
    expect(exactSplit.paymentId).toBe(p1.id)
  })
})
