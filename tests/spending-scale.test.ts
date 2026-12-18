import { describe, expect, it } from "vitest"
import { buildLedger, renewedLinks } from "../shared/analytics"
import { calendarEntries, PAST_DAYS, AHEAD_DAYS } from "../shared/calendar"
import { addDays, type IsoDate } from "../shared/dates"
import type { Account, Payment, Service } from "../shared/domain"
import type { CurrencyCode } from "../shared/money"
import {
  matchPayments,
  matchSharedBills,
  pairTransfers,
  paymentFitsLine,
  PAYMENT_WINDOW_DAYS,
  SHARED_BILL_DAYS,
  TRANSFER_WINDOW_DAYS,
  type PaymentCandidate,
  type TransferCandidate,
} from "../shared/spending"

// Matching on a large ledger: the indexed versions against the pairwise
// ones they replaced (kept below as the reference), on synthetic data
// dense enough that candidates compete, and their speed at 5 000 x 5 000.

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const SHARED_BILL_CATEGORIES = new Set([
  "cat-restaurants",
  "cat-fast_food",
  "cat-delivery",
  "cat-groceries",
  "cat-fun",
  "cat-taxi",
  "cat-other",
])

function matchSharedBillsBefore(
  shares: {
    id: string
    occurredOn: IsoDate
    amountMinor: number
    currency: CurrencyCode
  }[],
  bills: {
    id: string
    occurredOn: IsoDate
    amountMinor: number
    currency: CurrencyCode
    categoryId: string | null
  }[]
): [string, string][] {
  const left = new Map(
    bills
      .filter((b) => b.categoryId && SHARED_BILL_CATEGORIES.has(b.categoryId))
      .map((b) => [b.id, -b.amountMinor])
  )
  const day = (d: IsoDate) => Date.parse(d) / 86_400_000
  const result: [string, string][] = []
  for (const share of [...shares].sort((a, b) =>
    compare(a.occurredOn, b.occurredOn)
  )) {
    const options = bills
      .filter((b) => {
        const gap = day(share.occurredOn) - day(b.occurredOn)
        return (
          b.currency === share.currency &&
          gap >= 0 &&
          gap <= SHARED_BILL_DAYS &&
          (left.get(b.id) ?? 0) > share.amountMinor
        )
      })
      .sort(
        (a, b) =>
          compare(b.occurredOn, a.occurredOn) ||
          a.amountMinor - b.amountMinor ||
          compare(a.id, b.id)
      )
    const bill = options[0]
    if (!bill) continue
    left.set(bill.id, left.get(bill.id)! - share.amountMinor)
    result.push([share.id, bill.id])
  }
  return result
}

function pairTransfersBefore(lines: TransferCandidate[]): [string, string][] {
  const inflows = new Map<string, TransferCandidate[]>()
  for (const y of lines) {
    if (y.amountMinor <= 0) continue
    const key = `${y.currency}|${y.amountMinor}`
    inflows.set(key, [...(inflows.get(key) ?? []), y])
  }
  const day = (d: IsoDate) => Date.parse(d) / 86_400_000
  const options: {
    out: TransferCandidate
    in: TransferCandidate
    both: boolean
    distance: number
  }[] = []
  for (const x of lines) {
    if (x.amountMinor >= 0) continue
    for (const y of inflows.get(`${x.currency}|${-x.amountMinor}`) ?? []) {
      if (y.accountId === x.accountId || !(x.flagged || y.flagged)) continue
      const distance = Math.abs(day(y.occurredOn) - day(x.occurredOn))
      if (distance > TRANSFER_WINDOW_DAYS) continue
      options.push({ out: x, in: y, both: x.flagged && y.flagged, distance })
    }
  }
  options.sort(
    (a, b) =>
      Number(b.both) - Number(a.both) ||
      a.distance - b.distance ||
      compare(a.out.occurredOn, b.out.occurredOn) ||
      compare(a.out.id, b.out.id) ||
      compare(a.in.id, b.in.id)
  )
  const used = new Set<string>()
  const pairs: [string, string][] = []
  for (const o of options) {
    if (used.has(o.out.id) || used.has(o.in.id)) continue
    used.add(o.out.id)
    used.add(o.in.id)
    pairs.push([o.out.id, o.in.id])
  }
  return pairs
}

function matchPaymentsBefore(
  outflows: {
    id: string
    accountId: string
    occurredOn: IsoDate
    amountMinor: number
    currency: CurrencyCode
    merchantMinor?: number | null
    merchantCurrency?: CurrencyCode | null
    /** The card the bank names on the line, when known. */
    methodId?: string | null
    /** Held by a guess on the price: only an exact amount takes it. */
    weak?: boolean
  }[],
  payments: PaymentCandidate[]
): [lineId: string, paymentId: string, doubtful: boolean][] {
  const used = new Set<string>()
  const taken = new Set<string>()
  const result: [string, string, boolean][] = []
  const days = (a: IsoDate, b: IsoDate) =>
    Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
  const near = (line: (typeof outflows)[number], p: PaymentCandidate) =>
    // Outflows only: a credit is passed in with its sign turned.
    line.amountMinor < 0 &&
    days(p.paidOn, line.occurredOn) <= PAYMENT_WINDOW_DAYS &&
    (p.methodAccountId === null || p.methodAccountId === line.accountId) &&
    // Two known cards that differ are two different charges.
    !(p.methodId && line.methodId && p.methodId !== line.methodId)
  const sorted = [...outflows].sort((a, b) =>
    compare(a.occurredOn, b.occurredOn)
  )
  // The bank's own figure first, then the merchant's amount a payment was
  // written in, then a face value: a weaker likeness must not take a
  // payment from the line that charged exactly that. A line held by a
  // guess gives way only to the exact charge.
  for (const by of ["amount", "merchant", "price"] as const)
    for (const line of sorted) {
      if (taken.has(line.id) || (by !== "amount" && line.weak)) continue
      const options = payments
        .filter(
          (p) =>
            !used.has(p.id) &&
            !(p.weak && (line.weak || by !== "amount")) &&
            near(line, p) &&
            paymentFitsLine(p, line) === by
        )
        .sort(
          (a, b) =>
            days(a.paidOn, line.occurredOn) - days(b.paidOn, line.occurredOn) ||
            compare(a.id, b.id)
        )
      if (!options.length) continue
      const chosen = options[0]
      used.add(chosen.id)
      taken.add(line.id)
      // A guess, not a certainty: the line had another payment to choose
      // from, the payment would also fit another line, or only the price
      // agrees. The owner decides.
      // Another line resembling the payment only more loosely is no rival.
      const rank = { amount: 0, merchant: 1, price: 2 } as const
      const doubtful =
        options.length > 1 ||
        by === "price" ||
        sorted.some((other) => {
          if (other === line || !near(other, chosen)) return false
          const fit = paymentFitsLine(chosen, other)
          return fit !== null && rank[fit] <= rank[by]
        })
      result.push([line.id, chosen.id, doubtful])
    }
  return result
}

/** A small deterministic generator, so a failure can be replayed. */
function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const START = "2025-01-01"

function chargesAndPayments(n: number, seed: number, days: number) {
  const next = random(seed)
  const pick = <T>(xs: T[]) => xs[Math.floor(next() * xs.length)]
  const amounts = [49900, 99900, 129900, 19900]
  const lines = Array.from({ length: n }, (_, i) => {
    const merchant = next() < 0.4
    return {
      id: `l${i}`,
      accountId: pick(["a1", "a2"]),
      occurredOn: addDays(START, Math.floor(next() * days)),
      amountMinor: -pick(amounts),
      currency: pick(["RUB", "RUB", "USD"]) as CurrencyCode,
      merchantMinor: merchant ? -pick([999, 1299, 1999]) : null,
      merchantCurrency: merchant ? ("USD" as CurrencyCode) : null,
      methodId: next() < 0.2 ? pick(["m1", "m2"]) : null,
      weak: next() < 0.05,
    }
  })
  const payments: PaymentCandidate[] = Array.from({ length: n }, (_, i) => {
    const face = next() < 0.3
    const inUsd = next() < 0.3
    return {
      id: `p${i}`,
      paidOn: addDays(START, Math.floor(next() * days)),
      amountMinor: inUsd ? pick([999, 1299, 1999]) : pick(amounts),
      currency: (inUsd ? "USD" : pick(["RUB", "RUB", "USD"])) as CurrencyCode,
      faceAmountMinor: face ? pick([999, 1299, 1999]) : null,
      faceCurrency: face ? ("USD" as CurrencyCode) : null,
      methodId: next() < 0.2 ? pick(["m1", "m2"]) : null,
      methodAccountId: next() < 0.3 ? pick(["a1", "a2"]) : null,
      weak: next() < 0.05,
    }
  })
  return { lines, payments }
}

function transferLines(n: number, seed: number, days: number) {
  const next = random(seed)
  const pick = <T>(xs: T[]) => xs[Math.floor(next() * xs.length)]
  return Array.from({ length: n }, (_, i): TransferCandidate => ({
    id: `t${i}`,
    accountId: pick(["a1", "a2", "a3"]),
    occurredOn: addDays(START, Math.floor(next() * days)),
    amountMinor: (next() < 0.5 ? -1 : 1) * pick([100000, 250000, 500000]),
    currency: pick(["RUB", "USD"]) as CurrencyCode,
    flagged: next() < 0.5,
  }))
}

function sharesAndBills(n: number, seed: number, days: number) {
  const next = random(seed)
  const pick = <T>(xs: T[]) => xs[Math.floor(next() * xs.length)]
  const shares = Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    occurredOn: addDays(START, Math.floor(next() * days)),
    amountMinor: pick([50000, 100000, 150000]),
    currency: pick(["RUB", "USD"]) as CurrencyCode,
  }))
  const bills = Array.from({ length: n }, (_, i) => ({
    id: `b${i}`,
    occurredOn: addDays(START, Math.floor(next() * days)),
    amountMinor: -pick([100000, 300000, 450000]),
    currency: pick(["RUB", "USD"]) as CurrencyCode,
    categoryId: pick(["cat-restaurants", "cat-taxi", "cat-transport", null]),
  }))
  return { shares, bills }
}

function timed<T>(run: () => T): [T, number] {
  const started = performance.now()
  const result = run()
  return [result, performance.now() - started]
}

describe("matching at scale", () => {
  it("matches charges to payments exactly as the pairwise version", () => {
    for (const [n, seed, days] of [
      [40, 1, 20],
      [300, 2, 60],
      [800, 3, 120],
      [1500, 4, 365],
    ]) {
      const { lines, payments } = chargesAndPayments(n, seed, days)
      const matched = matchPayments(lines, payments)
      expect(matched).toEqual(matchPaymentsBefore(lines, payments))
      // Enough links, sure and doubtful, for the comparison to mean something.
      expect(matched.length).toBeGreaterThan(n / 10)
      expect(matched.some(([, , doubtful]) => doubtful)).toBe(true)
      expect(matched.some(([, , doubtful]) => !doubtful)).toBe(true)
    }
  })

  it("keeps the edge cases of a charge and its payment", () => {
    const line = {
      id: "l",
      accountId: "a1",
      occurredOn: "2026-03-10",
      amountMinor: -1000,
      currency: "RUB" as CurrencyCode,
    }
    const payment = (id: string, paidOn: IsoDate, extra = {}) => ({
      id,
      paidOn,
      amountMinor: 1000,
      currency: "RUB" as CurrencyCode,
      methodAccountId: null,
      ...extra,
    })
    // Exactly the window apart, one day too far, and a tie broken by id.
    const edge = [
      payment("z", addDays("2026-03-10", PAYMENT_WINDOW_DAYS)),
      payment("y", addDays("2026-03-10", -PAYMENT_WINDOW_DAYS - 1)),
      payment("x", addDays("2026-03-10", -PAYMENT_WINDOW_DAYS)),
    ]
    expect(matchPayments([line], edge)).toEqual([["l", "x", true]])
    expect(matchPayments([line], edge)).toEqual(
      matchPaymentsBefore([line], edge)
    )
    // A credit is never a charge; a card of another account never fits.
    expect(matchPayments([{ ...line, amountMinor: 1000 }], edge)).toEqual([])
    expect(
      matchPayments(
        [line],
        [payment("p", "2026-03-10", { methodAccountId: "a2" })]
      )
    ).toEqual([])
    expect(paymentFitsLine(edge[0], line)).toBe("amount")
  })

  it("pairs transfers exactly as the pairwise version", () => {
    for (const [n, seed, days] of [
      [50, 5, 10],
      [400, 6, 60],
      [2000, 7, 365],
    ]) {
      const lines = transferLines(n, seed, days)
      const pairs = pairTransfers(lines)
      expect(pairs).toEqual(pairTransfersBefore(lines))
      expect(pairs.length).toBeGreaterThan(n / 10)
    }
    const leg = (
      id: string,
      accountId: string,
      day: IsoDate,
      amount: number
    ) => ({
      id,
      accountId,
      occurredOn: day,
      amountMinor: amount,
      currency: "RUB" as CurrencyCode,
      flagged: true,
    })
    // The window's last day pairs; the day after does not.
    expect(
      pairTransfers([
        leg("out", "a1", "2026-01-01", -100),
        leg("in", "a2", addDays("2026-01-01", TRANSFER_WINDOW_DAYS), 100),
      ])
    ).toEqual([["out", "in"]])
    expect(
      pairTransfers([
        leg("out", "a1", "2026-01-01", -100),
        leg("in", "a2", addDays("2026-01-01", TRANSFER_WINDOW_DAYS + 1), 100),
      ])
    ).toEqual([])
  })

  it("finds friends' shares exactly as the pairwise version", () => {
    for (const [n, seed, days] of [
      [50, 8, 10],
      [400, 9, 40],
      [2000, 10, 365],
    ]) {
      const { shares, bills } = sharesAndBills(n, seed, days)
      const found = matchSharedBills(shares, bills)
      expect(found).toEqual(matchSharedBillsBefore(shares, bills))
      expect(found.length).toBeGreaterThan(n / 10)
    }
    const bill = {
      id: "b",
      occurredOn: "2026-01-01",
      amountMinor: -300000,
      currency: "RUB" as CurrencyCode,
      categoryId: "cat-restaurants",
    }
    const share = (id: string, day: IsoDate, amountMinor = 100000) => ({
      id,
      occurredOn: day,
      amountMinor,
      currency: "RUB" as CurrencyCode,
    })
    expect(
      matchSharedBills(
        [
          share("s", addDays("2026-01-01", SHARED_BILL_DAYS)),
          share("t", addDays("2026-01-01", SHARED_BILL_DAYS + 1)),
        ],
        [bill]
      )
    ).toEqual([["s", "b"]])
    // What shares outside the pass already took is not shared again.
    expect(
      matchSharedBills(
        [share("s", "2026-01-02")],
        [{ ...bill, takenMinor: 250000 }]
      )
    ).toEqual([])
  })

  it("stays fast at 5 000 charges and 5 000 payments", () => {
    const { lines, payments } = chargesAndPayments(5000, 11, 365)
    matchPayments(lines.slice(0, 100), payments.slice(0, 100))
    const [, payments_ms] = timed(() => matchPayments(lines, payments))
    const transfers = transferLines(5000, 12, 365)
    const [, transfers_ms] = timed(() => pairTransfers(transfers))
    const { shares, bills } = sharesAndBills(5000, 13, 365)
    const [, shares_ms] = timed(() => matchSharedBills(shares, bills))
    // The pairwise versions took 8 s (payments) and 7 s (shares) here; the
    // indexed ones take tens of milliseconds alone. The bound leaves room
    // for a machine busy with the rest of the suite, not for a quadratic.
    expect(payments_ms).toBeLessThan(1000)
    expect(transfers_ms).toBeLessThan(1000)
    expect(shares_ms).toBeLessThan(1000)
  })
})

describe("calendar at scale", () => {
  it("reads each account's own rows once", () => {
    const service: Service = {
      id: "svc",
      name: "Example",
      website: null,
      category: null,
      color: null,
      icon: null,
      iconVersion: null,
      graceDays: null,
      notes: null,
      createdAt: "",
    }
    const accounts: Account[] = Array.from({ length: 2000 }, (_, i) => ({
      id: `acc${i}`,
      serviceId: "svc",
      label: `Seat ${i}`,
      login: null,
      intervalUnit: "month",
      intervalCount: 1,
      renewal: "auto",
      notes: null,
      kycVerified: false,
      banned: false,
      bannedOn: null,
      defaultMethodId: null,
      reimburseById: null,
      archivedAt: null,
      createdAt: "",
    }))
    const asOf = "2026-11-28"
    const payments: Payment[] = accounts.flatMap((a, i) =>
      Array.from({ length: 10 }, (_, k) => {
        const start = addDays(asOf, -30 * (10 - k) + (i % 20))
        return {
          id: `${a.id}-${k}`,
          accountId: a.id,
          planId: null,
          kind: "subscription",
          status: "paid",
          paidOn: start,
          amountMinor: 2000,
          currency: "USD",
          periodStart: start,
          periodEnd: addDays(start, 30),
          seats: 1,
          channel: null,
          externalId: null,
          source: "manual",
          sourceTitle: null,
          sourceUrl: null,
          faceAmountMinor: null,
          faceCurrency: null,
          refundOfId: null,
          duplicateOfId: null,
          methodId: null,
          reimburseById: null,
          note: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        } as Payment
      })
    )
    const rows = buildLedger(
      payments,
      new Map(accounts.map((a) => [a.id, a])),
      (amount) => amount
    )
    const [entries, ms] = timed(() =>
      calendarEntries({
        workspaceId: "ws",
        workspaceName: "Home",
        asOf,
        rows,
        summaries: [],
        accounts,
        services: [service],
        plans: [],
        locale: "en",
        amounts: true,
        origin: "https://dues.example",
      })
    )
    // The same renewals as reading every row for every account.
    const since = addDays(asOf, -PAST_DAYS)
    const until = addDays(asOf, AHEAD_DAYS)
    const expected = accounts.flatMap((a) =>
      renewedLinks(a.id, rows, 3).filter(
        (l) => l.dueOn >= since && l.dueOn <= until
      )
    )
    expect(entries.length).toBe(expected.length)
    expect(entries.length).toBeGreaterThan(1000)
    expect(ms).toBeLessThan(2000)
  })
})
