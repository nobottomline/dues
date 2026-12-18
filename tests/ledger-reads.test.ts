import { join } from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import {
  DEFAULT_GRACE_DAYS,
  summarizeAccount,
  type LedgerRow,
} from "../shared/analytics"
import { addDays, addMonths, today } from "../shared/dates"
import {
  accountInput,
  partyInput,
  paymentInput,
  planInput,
  serviceInput,
  type PaymentKind,
} from "../shared/domain"
import {
  countedReporting,
  needsReview,
  type PaymentsFilter,
} from "../shared/ledger-reads"
import { desc } from "drizzle-orm"
import { createDb, runMigrations } from "../server/db/client"
import { payments } from "../server/db/schema"
import { FxService } from "../server/fx/sync"
import { LedgerReads } from "../server/ledger-reads"
import { SpendingStore } from "../server/spending"
import { Store } from "../server/store"

const migrations = join(process.cwd(), "drizzle")

/** A deterministic sequence, so a failure can be replayed. */
function random(seed: number) {
  return () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    return seed / 2_147_483_648
  }
}

let store: Store
let sqlite: ReturnType<typeof createDb>["sqlite"]
let fx: FxService
let reads: LedgerReads

beforeEach(() => {
  const opened = createDb(":memory:")
  runMigrations(opened.db, migrations)
  sqlite = opened.sqlite
  store = new Store(opened.db)
  store.updateSettings({ reportingCurrency: "RUB" })
  fx = new FxService(opened.db)
  fx.table.addAll(
    Array.from({ length: 1000 }, (_, i) => ({
      source: "cbr" as const,
      day: addDays("2024-01-01", i),
      currency: "USD",
      perUnit: 90,
    }))
  )
  reads = new LedgerReads(store, sqlite, fx)
})

/**
 * A ledger with the awkward cases: same-day records, several seats, plan
 * changes, refunds, duplicates, voided records, a currency without rates.
 */
function seed(count: number, rand = random(7)) {
  const accounts: string[] = []
  for (let s = 0; s < 4; s++) {
    const service = store.createService(
      serviceInput.parse({ name: s === 0 ? "Облако Плюс" : `Service ${s}` })
    )
    const plans = [1, 2].map(
      (rank) =>
        store.createPlan(
          planInput.parse({ serviceId: service.id, name: `Tier ${rank}`, rank })
        ).id
    )
    for (let a = 0; a < 3; a++) {
      const id = store.createAccount(
        accountInput.parse({ serviceId: service.id, label: `seat ${a}` })
      ).id
      accounts.push(id)
      plansOf[id] = plans
    }
  }
  const kinds: PaymentKind[] = [
    "subscription",
    "subscription",
    "one_time",
    "refund",
  ]
  const ids: string[] = []
  for (let i = 0; i < count; i++) {
    const accountId = accounts[Math.floor(rand() * accounts.length)]
    const paidOn = addDays("2024-01-01", Math.floor(rand() * 900))
    const kind = kinds[Math.floor(rand() * kinds.length)]
    const currency = ["RUB", "USD", "EUR"][Math.floor(rand() * 3)]
    const payment = store.createPayment(
      paymentInput.parse({
        accountId,
        kind,
        status: rand() < 0.1 ? "void" : "paid",
        paidOn,
        amountMinor: 1000 * (1 + Math.floor(rand() * 5)),
        currency,
        planId:
          rand() < 0.2 ? null : plansOf[accountId][Math.floor(rand() * 2)],
        seats: rand() < 0.1 ? 2 : 1,
        channel: rand() < 0.5 ? `channel ${Math.floor(rand() * 4)}` : null,
        note: rand() < 0.2 ? "Годовой счёт" : null,
        periodStart: kind === "subscription" && rand() < 0.5 ? paidOn : null,
        periodEnd:
          kind === "subscription" && rand() < 0.5 ? addDays(paidOn, 30) : null,
      })
    )
    ids.push(payment.id)
    if (rand() < 0.05 && ids.length > 1) {
      const primary = ids[Math.floor(rand() * (ids.length - 1))]
      if (primary !== payment.id)
        sqlite
          .prepare("update payments set duplicate_of_id = ? where id = ?")
          .run(primary, payment.id)
    }
  }
  return accounts
}
const plansOf: Record<string, string[]> = {}

/** How the payments page filtered the whole ledger in the browser. */
function oracle(rows: LedgerRow[], filter: PaymentsFilter) {
  const accounts = new Map(store.listAccounts().map((a) => [a.id, a]))
  const services = new Map(store.listServices().map((s) => [s.id, s]))
  const plans = new Map(store.listPlans().map((p) => [p.id, p]))
  const q = filter.q?.trim().toLowerCase()
  return rows.filter((r) => {
    const account = accounts.get(r.accountId)
    if (filter.service && account?.serviceId !== filter.service) return false
    if (filter.account && r.accountId !== filter.account) return false
    if (filter.kind && r.kind !== filter.kind) return false
    if (filter.view === "excluded" && r.counts) return false
    if (filter.view === "review" && !needsReview(r)) return false
    if (filter.refundable && (r.kind === "refund" || r.status !== "paid"))
      return false
    if (q) {
      const service = account ? services.get(account.serviceId) : undefined
      const plan = r.planId ? plans.get(r.planId) : undefined
      const haystack = [
        service?.name,
        account?.label,
        account?.login,
        plan?.name,
        r.channel,
        r.note,
        r.sourceTitle,
        r.externalId,
        r.paidOn,
        (r.amountMinor / 100).toFixed(2),
        r.currency !== "RUB" && r.reportingMinor !== null
          ? (r.reportingMinor / 100).toFixed(2)
          : null,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      if (!haystack.includes(q)) return false
    }
    return true
  })
}

function allPages(filter: PaymentsFilter, limit: number) {
  const first = reads.page(filter, null, limit)
  const items = [...first.items]
  let next = first.next
  while (next) {
    const page = reads.page(filter, next, limit)
    expect(page.months).toBeUndefined()
    items.push(...page.items)
    next = page.next
  }
  return { first, items }
}

describe("ledger read model", () => {
  it("reads payments exactly as the query builder does, typed columns too", () => {
    seed(40)
    sqlite
      .prepare("update payments set off_budget = 1 where rowid % 3 = 0")
      .run()
    const built = store.db
      .select()
      .from(payments)
      .orderBy(
        desc(payments.paidOn),
        desc(payments.createdAt),
        desc(payments.id)
      )
      .all()
    const fast = store.listPayments()
    expect(fast).toEqual(built)
    expect(fast.some((p) => p.offBudget === true)).toBe(true)
    expect(fast.every((p) => typeof p.offBudget === "boolean")).toBe(true)
  })

  it("summarizes each account from its own rows exactly as from all rows", () => {
    seed(600)
    const view = reads.view()
    const plans = new Map(store.listPlans().map((p) => [p.id, p]))
    const services = new Map(store.listServices().map((s) => [s.id, s]))
    const convertNow = (amount: number, currency: string) =>
      fx.table.convert(amount, currency, "RUB", view.asOf, true)?.amountMinor ??
      null
    const expected = store
      .listAccounts()
      .map((a) =>
        summarizeAccount(
          a,
          view.rows,
          plans,
          view.asOf,
          convertNow,
          services.get(a.serviceId)?.graceDays ?? DEFAULT_GRACE_DAYS
        )
      )
    expect(view.summaries).toEqual(expected)
  })

  it("pages every filter exactly like the old in-browser filter, in a total order", () => {
    const accounts = seed(500)
    const rows = reads.view().rows
    // Records made in the same millisecond: the id breaks the tie.
    for (let i = 1; i < rows.length; i++) {
      const [a, b] = [rows[i - 1], rows[i]]
      expect(
        a.paidOn > b.paidOn ||
          (a.paidOn === b.paidOn &&
            (a.createdAt > b.createdAt ||
              (a.createdAt === b.createdAt && a.id > b.id)))
      ).toBe(true)
    }
    const service = store.listServices()[0].id
    const filters: PaymentsFilter[] = [
      {},
      { service },
      { account: accounts[2] },
      { kind: "refund" },
      { view: "review" },
      { view: "excluded" },
      { refundable: true, account: accounts[1] },
      { q: "облако" },
      { q: "CHANNEL 2" },
      { q: "2025-03" },
      { q: "nothing like it" },
      { q: "20.00" },
    ]
    for (const filter of filters) {
      const expected = oracle(rows, filter)
      const { first, items } = allPages(filter, 7)
      expect(items.map((r) => r.id)).toEqual(expected.map((r) => r.id))
      expect(first.total).toBe(expected.length)
      // Month totals cover every match, not only the first page.
      const months = new Map<string, { count: number; total: number }>()
      for (const r of expected) {
        const m = months.get(r.paidOn.slice(0, 7)) ?? { count: 0, total: 0 }
        m.count += 1
        m.total += countedReporting(r) ?? 0
        months.set(r.paidOn.slice(0, 7), m)
      }
      expect(first.months).toEqual(
        [...months].map(([month, m]) => ({
          month,
          count: m.count,
          totalMinor: m.total,
        }))
      )
    }
  })

  it("finds an amount as the screen shows it, in any locale's writing", () => {
    const service = store.createService(serviceInput.parse({ name: "Stream" }))
    const accountId = store.createAccount(
      accountInput.parse({ serviceId: service.id, label: "main" })
    ).id
    const pay = (amountMinor: number, currency: string) =>
      store.createPayment(
        paymentInput.parse({
          accountId,
          kind: "subscription",
          status: "paid",
          paidOn: "2025-03-14",
          amountMinor,
          currency,
        })
      ).id
    const euro = pay(1840, "EUR")
    const grouped = pay(123450, "EUR")
    const yen = pay(1840, "JPY")
    const dinar = pay(1840, "KWD")
    const dollars = pay(1000, "USD")
    const found = (q: string) =>
      reads
        .page({ q }, null, 50)
        .items.map((r) => r.id)
        .sort()
    for (const q of ["18.40", "18.4", "18,40", "18,4", "€18.40", "18,40 €"])
      expect(found(q), q).toEqual([euro].sort())
    expect(found("18")).toEqual([euro, yen].sort())
    for (const q of ["1,234.50", "1.234,50", "1 234,50", "1234.5"])
      expect(found(q), q).toEqual([grouped])
    for (const q of ["1840", "1 840"]) expect(found(q), q).toEqual([yen])
    // "1,840" and "1.840" each group thousands in some locale and mark
    // the decimals in another: both the yen and the dinar amount.
    for (const q of ["1,840", "1.840", "¥1,840"])
      expect(found(q), q).toEqual([yen, dinar].sort())
    // The reporting amount beside a foreign one ($10 at 90 is 900 ₽).
    expect(found("900.00")).toEqual([dollars])
    expect(found("900,00")).toEqual([dollars])
  })

  it("survives writes between pages without skipping or repeating", () => {
    seed(120)
    const first = reads.page({}, null, 50)
    const seen = first.items.map((r) => r.id)
    // A record older than the cursor arrives, and one on the next page goes.
    const victim = reads.page({}, first.next, 50).items[3]
    store.deletePayments([victim.id])
    const added = store.createPayment(
      paymentInput.parse({
        accountId: victim.accountId,
        paidOn: "2023-06-01",
        amountMinor: 500,
        currency: "RUB",
      })
    )
    let next = first.next
    while (next) {
      const page = reads.page({}, next, 50)
      seen.push(...page.items.map((r) => r.id))
      next = page.next
    }
    expect(new Set(seen).size).toBe(seen.length)
    expect(seen).toContain(added.id)
    expect(seen).not.toContain(victim.id)
  })

  it("recomputes after writes from this connection, another one, and new rates", () => {
    seed(30)
    const before = reads.summary()
    expect(reads.summary()).toBe(before)
    const account = store.listAccounts()[0]
    store.createPayment(
      paymentInput.parse({
        accountId: account.id,
        paidOn: "2026-01-10",
        amountMinor: 700,
        currency: "RUB",
      })
    )
    const afterWrite = reads.summary()
    expect(afterWrite.paymentCount).toBe(before.paymentCount + 1)
    // Raw SQL (an import, a migration) is seen as well.
    sqlite.prepare("delete from payments where amount_minor = 700").run()
    expect(reads.summary().paymentCount).toBe(before.paymentCount)
    // A renamed service shows in search right away.
    const service = store.listServices()[1]
    store.updateService(service.id, { name: "Renamed Cloud" })
    expect(reads.page({ q: "renamed cloud" }, null, 5).total).toBeGreaterThan(0)
    // New rates price records that had none.
    const unpriced = reads.view().rows.filter((r) => r.currency === "EUR")
    expect(unpriced.every((r) => r.reportingMinor === null)).toBe(true)
    fx.table.addAll(
      Array.from({ length: 1000 }, (_, i) => ({
        source: "cbr" as const,
        day: addDays("2024-01-01", i),
        currency: "EUR",
        perUnit: 100,
      }))
    )
    fx.version += 1
    expect(
      reads
        .view()
        .rows.filter((r) => r.currency === "EUR")
        .every((r) => r.reportingMinor !== null)
    ).toBe(true)
  })

  it("gives the payment form what it used to look up in the whole ledger", () => {
    seed(300)
    const { rows, asOf } = reads.view()
    const summary = reads.summary()
    expect(summary.asOf).toBe(asOf)
    expect(summary.recent).toEqual(rows.slice(0, 8))
    expect(summary.paymentCount).toBe(rows.length)
    expect(summary.channels).toEqual([
      ...new Set(rows.map((r) => r.channel).filter(Boolean)),
    ])
    for (const account of store.listAccounts()) {
      const hint = summary.hints[account.id]
      const own = rows.filter((r) => r.accountId === account.id)
      const lastPaid = own.find((r) => r.status === "paid")
      expect(hint?.methodId ?? null).toBe(lastPaid?.methodId ?? null)
      for (const kind of ["subscription", "one_time", "refund"] as const) {
        const last = own.find((r) => r.kind === kind && r.status === "paid")
        expect(hint?.byKind[kind]?.amountMinor).toBe(last?.amountMinor)
      }
      const periods = own.filter(
        (r) => r.kind === "subscription" && r.counts && r.coverEnd
      )
      const renew = periods.reduce<LedgerRow | null>(
        (a, b) => (!a || b.coverEnd! > a.coverEnd! ? b : a),
        null
      )
      expect(hint?.renewFrom ?? null).toBe(renew?.id ?? null)
    }
    // Method totals match a pass over every record.
    const totals = new Map<string | null, number>()
    for (const r of rows) {
      const v = countedReporting(r)
      if (v !== null) totals.set(r.methodId, (totals.get(r.methodId) ?? 0) + v)
    }
    expect(
      Object.fromEntries(summary.methods.map((m) => [m.methodId, m.allMinor]))
    ).toEqual(Object.fromEntries(totals))
  })

  it("knows who pays a renewal back, budgets and their pauses included", () => {
    const party = store.createParty(
      partyInput.parse({ name: "Parents", currency: "RUB" })
    ).id
    const service = store.createService(serviceInput.parse({ name: "Music" }))
    // Renewed automatically: the renewal falls on the period's end, next
    // month (whatever day the test runs).
    const account = store.createAccount(
      accountInput.parse({
        serviceId: service.id,
        label: "Family",
        renewal: "auto",
      })
    ).id
    const asOf = today(store.getSettings().timeZone)
    const thisMonth = asOf.slice(0, 7)
    const renewsOn = addMonths(`${thisMonth}-01`, 1)
    const paid = store.createPayment(
      paymentInput.parse({
        accountId: account,
        paidOn: addDays(asOf, -10),
        periodStart: addDays(asOf, -10),
        periodEnd: renewsOn,
        amountMinor: 29_900,
        currency: "RUB",
        reimburseById: party,
      })
    )
    // Paid back by the parents: the renewal is theirs to pay.
    expect(reads.summary().payers[paid.id]).toBe(party)
    // The parents fund a subscriptions budget: the renewal counts there,
    // nobody pays it back.
    const budget = store.createBudget({
      name: "Subscriptions",
      partyId: party,
      scope: "subscriptions",
      currencies: ["RUB"],
      currency: "RUB",
      amountMinor: 1_000_000,
      fromMonth: thisMonth,
    })
    expect(reads.summary().payers[paid.id]).toBeUndefined()
    // The renewal's month starts late, so this month's period would cover
    // the renewal; ending this month on its last day leaves the renewal
    // in no period (only an end is written), and the parents pay it back
    // again, until the end is taken away.
    const renewalMonth = renewsOn.slice(0, 7)
    store.setBudgetAmount(budget.id, {
      fromMonth: renewalMonth,
      startDay: 28,
      amountMinor: 1_000_000,
    })
    expect(reads.summary().payers[paid.id]).toBeUndefined()
    store.setBudgetEnd(budget.id, {
      month: thisMonth,
      endsOn: addDays(`${renewalMonth}-01`, -1),
    })
    expect(reads.summary().payers[paid.id]).toBe(party)
    store.setBudgetEnd(budget.id, { month: thisMonth, endsOn: null })
    expect(reads.summary().payers[paid.id]).toBeUndefined()
    store.setBudgetAmount(budget.id, {
      fromMonth: renewalMonth,
      startDay: 1,
      amountMinor: 1_000_000,
    })
    // The budget pauses from the renewal's month (only its amounts are
    // written): the parents pay it back again.
    store.setBudgetAmount(budget.id, {
      fromMonth: renewsOn.slice(0, 7),
      amountMinor: null,
    })
    expect(reads.summary().payers[paid.id]).toBe(party)
    // The form's defaults carry the latest paid record's budget choice.
    const charge = (paidOn: string, choice: object) =>
      store.createPayment(
        paymentInput.parse({
          accountId: account,
          kind: "one_time",
          paidOn,
          amountMinor: 1_000,
          currency: "RUB",
          ...choice,
        })
      )
    charge(addDays(asOf, -1), { budgetId: budget.id })
    expect(reads.summary().hints[account]).toMatchObject({
      budgetId: budget.id,
      offBudget: false,
    })
    // A newer one left out of budgets; an older one recorded later does
    // not count as the latest.
    charge(asOf, { offBudget: true })
    const older = charge(addDays(asOf, -40), { budgetId: budget.id })
    sqlite
      .prepare("update payments set created_at = ? where id = ?")
      .run("2999-01-01T00:00:00.000Z", older.id)
    expect(reads.summary().hints[account]).toMatchObject({
      budgetId: null,
      offBudget: true,
    })
  })

  it("keeps each month's chart total while breaking out only chart services", () => {
    seed(400)
    const full = reads.view().overview.monthly
    const compact = reads.summary().overview.monthly
    expect(compact.map((m) => m.totalMinor)).toEqual(
      full.map((m) => m.totalMinor)
    )
    for (const [i, point] of compact.entries())
      for (const [id, v] of Object.entries(point.byService))
        expect(full[i].byService[id]).toBe(v)
  })

  it("finds duplicate candidates of the same service within a month", () => {
    seed(200)
    const row = reads.view().rows[10]
    const candidates = reads.duplicates(row.id)
    const serviceOf = new Map(
      store.listAccounts().map((a) => [a.id, a.serviceId])
    )
    expect(candidates.length).toBeLessThanOrEqual(12)
    for (const c of candidates) {
      expect(c.id).not.toBe(row.id)
      expect(c.duplicateOfId).toBeNull()
      expect(serviceOf.get(c.accountId)).toBe(serviceOf.get(row.accountId))
      expect(
        Math.abs(Date.parse(c.paidOn) - Date.parse(row.paidOn)) / 86_400_000
      ).toBeLessThanOrEqual(31)
    }
    expect(reads.byIds([candidates[0]?.id ?? "x", "missing"])).toHaveLength(
      candidates.length ? 1 : 0
    )
  })
})

describe("statement lines near payments", () => {
  /**
   * Lines of a bank statement, as an import leaves them: posted, matched
   * by the server, not yet explained.
   */
  function line(
    _spending: SpendingStore,
    accountId: string,
    occurredOn: string,
    amountMinor: number
  ) {
    const id = crypto.randomUUID()
    sqlite
      .prepare(
        `insert into entries (id, account_id, occurred_on, amount_minor, currency, description, fingerprint, state)
         values (?, ?, ?, ?, 'RUB', 'EXAMPLE CLOUD', ?, 'posted')`
      )
      .run(id, accountId, occurredOn, amountMinor, `test-${id}`)
    const split = crypto.randomUUID()
    sqlite
      .prepare(
        `insert into splits (id, entry_id, amount_minor, purpose) values (?, ?, ?, 'spend')`
      )
      .run(split, id, amountMinor)
    return split
  }
  const linkOf = (split: string) =>
    sqlite
      .prepare("select payment_id from splits where id = ?")
      .pluck()
      .get(split)

  // Few payments: one indexed query per (amount, day). Many: one pass over
  // the lines. Both must link the same.
  for (const extra of [0, 400]) {
    it(`links a charge to a payment of its amount within the window (${extra} other payments)`, () => {
      const spending = new SpendingStore(store.db, store)
      const bank = spending.createAccount({
        name: "Card",
        kind: "card",
        currency: "RUB",
        identifiers: [],
      })
      const service = store.createService(serviceInput.parse({ name: "Cloud" }))
      const account = store.createAccount(
        accountInput.parse({ serviceId: service.id, label: "Seat" })
      ).id
      const near = line(spending, bank.id, "2026-03-10", -99_900)
      const far = line(spending, bank.id, "2026-03-10", -49_900)
      const pay = (paidOn: string, amountMinor: number) =>
        store.createPayment(
          paymentInput.parse({
            accountId: account,
            paidOn,
            amountMinor,
            currency: "RUB",
          })
        )
      for (let i = 0; i < extra; i++) pay(addDays("2025-01-01", i), 10_000 + i)
      const fits = pay("2026-03-12", 99_900)
      pay("2026-03-20", 49_900) // ten days off: not this charge
      spending.relinkPayments()
      expect(linkOf(near)).toBe(fits.id)
      expect(linkOf(far)).toBeNull()
    })
  }
})
