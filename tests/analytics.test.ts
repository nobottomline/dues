import { describe, expect, it } from "vitest"
import {
  buildLedger,
  buildOverview,
  summarizeAccount,
} from "../shared/analytics"
import type { Account, Payment, Plan, Service } from "../shared/domain"

const service: Service = {
  id: "s",
  name: "Notebook",
  website: null,
  category: null,
  color: null,
  icon: null,
  iconVersion: null,
  graceDays: null,
  notes: null,
  createdAt: "",
}
const plans = new Map<string, Plan>([
  [
    "pro",
    {
      id: "pro",
      serviceId: "s",
      name: "Pro",
      rank: 10,
      priceMinor: null,
      currency: null,
    },
  ],
  [
    "max",
    {
      id: "max",
      serviceId: "s",
      name: "Max",
      rank: 20,
      priceMinor: null,
      currency: null,
    },
  ],
])
const account = (
  id: string,
  renewal: Account["renewal"] = "manual"
): Account => ({
  id,
  serviceId: "s",
  label: id,
  login: null,
  intervalUnit: "month",
  intervalCount: 1,
  renewal,
  notes: null,
  kycVerified: false,
  banned: false,
  bannedOn: null,
  defaultMethodId: null,
  reimburseById: null,
  archivedAt: null,
  createdAt: "",
})

let seq = 0
const pay = (
  p: Partial<Payment> & Pick<Payment, "accountId" | "paidOn" | "amountMinor">
): Payment => ({
  id: `p${++seq}`,
  planId: null,
  kind: "subscription",
  status: "paid",
  currency: "RUB",
  periodStart: null,
  periodEnd: null,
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
  note: null,
  createdAt: "",
  updatedAt: "",
  ...p,
})

// 1 USD = 100 RUB for every day in these tests.
const convert = (amount: number, currency: string) =>
  currency === "USD" ? amount * 100 : amount

describe("ledger analytics", () => {
  it("counts a reseller RUB payment and its USD invoice duplicate once", () => {
    const a = account("main")
    const primary = pay({
      accountId: "main",
      paidOn: "2026-08-14",
      amountMinor: 1187500,
    })
    const invoice = pay({
      accountId: "main",
      paidOn: "2026-08-14",
      amountMinor: 11000,
      currency: "USD",
      duplicateOfId: primary.id,
    })
    const rows = buildLedger(
      [primary, invoice],
      new Map([["main", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-08-21", convert)
    expect(s.totalReportingMinor).toBe(1187500)
    expect(s.paymentCount).toBe(1)
  })

  it("keeps four same-day purchases on four accounts separate", () => {
    const accounts = ["a1", "a2", "a3", "a4"].map((id) => account(id))
    const payments = accounts.map((a) =>
      pay({
        accountId: a.id,
        paidOn: "2026-10-17",
        amountMinor: 215000,
        planId: "pro",
      })
    )
    const map = new Map(accounts.map((a) => [a.id, a]))
    const rows = buildLedger(payments, map, convert)
    const summaries = accounts.map((a) =>
      summarizeAccount(a, rows, plans, "2026-11-01", convert)
    )
    expect(
      summaries.every(
        (s) => s.status === "active" && s.coveredUntil === "2026-11-17"
      )
    ).toBe(true)
    const overview = buildOverview({
      services: [service],
      accounts,
      ledger: rows,
      summaries,
      reportingCurrency: "RUB",
      asOf: "2026-11-01",
      convertNow: convert,
    })
    expect(overview.kpis.allTimeMinor).toBe(4 * 215000)
    expect(overview.kpis.activeAccounts).toBe(4)
    expect(overview.kpis.monthlyRunRateMinor).toBeGreaterThan(4 * 200000)
    expect(overview.upcoming).toHaveLength(4)
  })

  it("detects upgrades, ignores void documents and subtracts refunds", () => {
    const a = account("main", "auto")
    const p1 = pay({
      accountId: "main",
      paidOn: "2025-08-09",
      amountMinor: 2500,
      currency: "USD",
      planId: "pro",
    })
    const p2 = pay({
      accountId: "main",
      paidOn: "2025-08-21",
      amountMinor: 9000,
      currency: "USD",
      planId: "max",
    })
    const p3 = pay({
      accountId: "main",
      paidOn: "2025-09-21",
      amountMinor: 9000,
      currency: "USD",
      planId: "max",
    })
    const voided = pay({
      accountId: "main",
      paidOn: "2025-10-21",
      amountMinor: 9000,
      currency: "USD",
      planId: "max",
      status: "failed",
    })
    const refund = pay({
      accountId: "main",
      paidOn: "2025-08-22",
      amountMinor: 1200,
      currency: "USD",
      kind: "refund",
      refundOfId: p1.id,
    })
    const rows = buildLedger(
      [p1, p2, p3, voided, refund],
      new Map([["main", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-01-15", convert)
    expect(s.changes).toEqual([
      {
        on: "2025-08-21",
        fromPlanId: "pro",
        toPlanId: "max",
        direction: "upgrade",
      },
    ])
    expect(s.segments.map((x) => [x.planId, x.start, x.end])).toEqual([
      ["pro", "2025-08-09", "2025-09-09"],
      ["max", "2025-08-21", "2025-10-21"],
    ])
    expect(s.totalReportingMinor).toBe((2500 + 9000 + 9000 - 1200) * 100)
    expect(s.status).toBe("expired")
    expect(s.currentPlanId).toBe("max")
  })

  it("marks accounts with renewal off as ended, one-time fees as one_time", () => {
    const off = account("off", "off")
    const fee = account("fee")
    const rows = buildLedger(
      [
        pay({ accountId: "off", paidOn: "2026-01-01", amountMinor: 100 }),
        pay({
          accountId: "fee",
          paidOn: "2026-01-01",
          amountMinor: 2500,
          kind: "one_time",
        }),
      ],
      new Map([
        ["off", off],
        ["fee", fee],
      ]),
      convert
    )
    expect(
      summarizeAccount(off, rows, plans, "2026-03-01", convert).status
    ).toBe("ended")
    expect(
      summarizeAccount(fee, rows, plans, "2026-03-01", convert).status
    ).toBe("one_time")
  })

  it("counts concurrent seats on one account and renews each", () => {
    const a = account("pool")
    const days = ["2026-10-20", "2026-10-31", "2026-11-06", "2026-11-08"]
    const payments = days.map((d) =>
      pay({ accountId: "pool", paidOn: d, amountMinor: 2318700, planId: "max" })
    )
    const rows = buildLedger(payments, new Map([["pool", a]]), convert)
    const s = summarizeAccount(a, rows, plans, "2026-11-18", convert)
    expect(s.segments).toHaveLength(1)
    expect(s.segments[0].seats).toBe(4)
    expect(s.renewals.map((r) => r.dueOn)).toEqual([
      "2026-11-20",
      "2026-11-30",
      "2026-12-06",
      "2026-12-08",
    ])
    expect(s.monthlyReportingMinor).toBe(4 * 2318700)
  })

  it("treats an early renewal as the same seat", () => {
    const a = account("main")
    const rows = buildLedger(
      [
        pay({
          accountId: "main",
          paidOn: "2026-10-01",
          amountMinor: 1000,
          planId: "pro",
        }),
        pay({
          accountId: "main",
          paidOn: "2026-10-28",
          amountMinor: 1000,
          planId: "pro",
        }),
      ],
      new Map([["main", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-10-29", convert)
    expect(s.segments[0].seats).toBe(1)
    expect(s.monthlyReportingMinor).toBe(1000)
    expect(s.renewals).toHaveLength(1)
    expect(s.nextDueOn).toBe("2026-11-28")
  })

  it("normalizes yearly and prepaid multi-month payments to a monthly figure", () => {
    const yearly = { ...account("y"), intervalUnit: "year" as const }
    const prepaid = account("p")
    const rows = buildLedger(
      [
        pay({ accountId: "y", paidOn: "2026-06-01", amountMinor: 12000 }),
        pay({
          accountId: "p",
          paidOn: "2026-10-01",
          amountMinor: 3000,
          periodStart: "2026-10-01",
          periodEnd: "2027-01-01",
        }),
      ],
      new Map([
        ["y", yearly],
        ["p", prepaid],
      ]),
      convert
    )
    expect(
      summarizeAccount(yearly, rows, plans, "2026-11-01", convert)
        .monthlyReportingMinor
    ).toBe(1000)
    const m = summarizeAccount(
      prepaid,
      rows,
      plans,
      "2026-11-01",
      convert
    ).monthlyReportingMinor!
    expect(Math.abs(m - 1000)).toBeLessThan(15)
  })

  it("keeps top-ups and one-time fees in spend but out of the run-rate", () => {
    const a = account("credits", "off")
    const rows = buildLedger(
      [
        pay({
          accountId: "credits",
          paidOn: "2026-11-01",
          amountMinor: 1000,
          currency: "USD",
          kind: "top_up",
        }),
      ],
      new Map([["credits", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-11-10", convert)
    expect(s.status).toBe("one_time")
    expect(s.totalReportingMinor).toBe(100000)
    expect(s.monthlyReportingMinor).toBeNull()
  })

  it("does not treat coverage that starts later as active", () => {
    const a = account("future")
    const rows = buildLedger(
      [
        pay({
          accountId: "future",
          paidOn: "2026-06-10",
          amountMinor: 1000,
          periodStart: "2026-07-01",
          periodEnd: "2026-08-01",
        }),
      ],
      new Map([["future", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-06-15", convert)
    expect(s.status).toBe("scheduled")
    expect(s.monthlyReportingMinor).toBeNull()
    expect(summarizeAccount(a, rows, plans, "2026-07-15", convert).status).toBe(
      "active"
    )
  })

  it("keeps a prepaid renewal in the same chain", () => {
    const a = account("main")
    const rows = buildLedger(
      [
        pay({ accountId: "main", paidOn: "2026-10-01", amountMinor: 1000 }),
        pay({
          accountId: "main",
          paidOn: "2026-10-20",
          amountMinor: 1200,
          periodStart: "2026-11-01",
          periodEnd: "2026-12-01",
        }),
      ],
      new Map([["main", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-10-25", convert)
    expect(s.status).toBe("active")
    expect(s.renewals).toMatchObject([
      { dueOn: "2026-12-01", amountMinor: 1200, currency: "RUB", planId: null },
    ])
    // The run-rate is today's cost; the higher price applies from the renewal.
    expect(s.monthlyReportingMinor).toBe(1000)
  })

  it("treats a plan change at renewal as one seat, not two", () => {
    const a = account("main", "auto")
    const rows = buildLedger(
      [
        pay({
          accountId: "main",
          paidOn: "2026-11-01",
          amountMinor: 2000,
          planId: "pro",
        }),
        pay({
          accountId: "main",
          paidOn: "2026-11-28",
          amountMinor: 10000,
          planId: "max",
          periodStart: "2026-12-01",
          periodEnd: "2027-01-01",
        }),
      ],
      new Map([["main", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-11-29", convert)
    expect(s.currentPlanId).toBe("pro")
    expect(s.monthlyReportingMinor).toBe(2000)
    expect(s.renewals.map((r) => r.dueOn)).toEqual(["2027-01-01"])
  })

  it("forecasts the renewal of a prepaid period that has not started", () => {
    const a = account("main", "auto")
    const rows = buildLedger(
      [
        pay({
          accountId: "main",
          paidOn: "2026-11-10",
          amountMinor: 500,
          periodStart: "2026-11-19",
          periodEnd: "2026-11-26",
        }),
      ],
      new Map([["main", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-11-18", convert)
    expect(s.status).toBe("scheduled")
    expect(s.renewals.map((r) => r.dueOn)).toEqual(["2026-11-26"])
    expect(s.monthlyReportingMinor).toBeNull()
  })

  it("keeps the run-rate when two periods are prepaid ahead", () => {
    const a = account("main", "auto")
    const rows = buildLedger(
      [
        pay({ accountId: "main", paidOn: "2026-11-01", amountMinor: 1000 }),
        pay({
          accountId: "main",
          paidOn: "2026-11-02",
          amountMinor: 1000,
          periodStart: "2026-12-01",
          periodEnd: "2027-01-01",
        }),
        pay({
          accountId: "main",
          paidOn: "2026-11-03",
          amountMinor: 1000,
          periodStart: "2027-01-01",
          periodEnd: "2027-02-01",
        }),
      ],
      new Map([["main", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-11-10", convert)
    expect(s.monthlyReportingMinor).toBe(1000)
    expect(s.renewals.map((r) => r.dueOn)).toEqual(["2027-02-01"])
  })

  it("ends coverage at the ban and stops renewals, keeping the money in totals", () => {
    const a = {
      ...account("ultra"),
      kycVerified: true,
      banned: true,
      bannedOn: "2026-11-12",
    }
    const rows = buildLedger(
      [
        pay({
          accountId: "ultra",
          paidOn: "2026-11-06",
          amountMinor: 2318700,
          planId: "max",
        }),
      ],
      new Map([["ultra", a]]),
      convert
    )
    const s = summarizeAccount(a, rows, plans, "2026-11-10", convert)
    expect(s.status).toBe("banned")
    expect(s.coveredUntil).toBe("2026-11-12")
    expect(s.renewals).toEqual([])
    expect(s.monthlyReportingMinor).toBeNull()
    expect(s.totalReportingMinor).toBe(2318700)
  })
})

describe("grace period", () => {
  const a = account("g")
  const first = pay({
    accountId: "g",
    paidOn: "2026-10-19",
    amountMinor: 2318700,
    planId: "max",
  })

  it("keeps an overdue manual subscription live within the grace window", () => {
    const rows = buildLedger([first], new Map([["g", a]]), convert)
    const inGrace = summarizeAccount(a, rows, plans, "2026-11-21", convert, 5)
    expect(inGrace.status).toBe("grace")
    expect(inGrace.renewals.map((r) => r.dueOn)).toEqual(["2026-11-19"])
    expect(inGrace.monthlyReportingMinor).toBe(2318700)
    expect(
      summarizeAccount(a, rows, plans, "2026-11-25", convert, 5).status
    ).toBe("expired")
    expect(
      summarizeAccount(a, rows, plans, "2026-11-21", convert, 0).status
    ).toBe("expired")
  })

  it("keeps a renewal due today without a grace window, status unchanged", () => {
    const rows = buildLedger([first], new Map([["g", a]]), convert)
    const due = summarizeAccount(a, rows, plans, "2026-11-19", convert, 0)
    expect(due.renewals.map((r) => r.dueOn)).toEqual(["2026-11-19"])
    expect(due.status).toBe("expired")
    expect(due.monthlyReportingMinor).toBeNull()
    expect(
      summarizeAccount(a, rows, plans, "2026-11-20", convert, 0).renewals
    ).toEqual([])
  })

  it("treats a late payment within grace as the same subscription at a new price", () => {
    const late = pay({
      accountId: "g",
      paidOn: "2026-11-23",
      periodStart: "2026-11-23",
      periodEnd: "2026-12-23",
      amountMinor: 2476400,
      planId: "max",
    })
    const rows = buildLedger([first, late], new Map([["g", a]]), convert)
    const s = summarizeAccount(a, rows, plans, "2026-11-24", convert, 5)
    expect(s.status).toBe("active")
    expect(s.segments).toHaveLength(1)
    expect(s.segments[0].seats).toBe(1)
    expect(s.renewals).toEqual([
      {
        paymentId: late.id,
        dueOn: "2026-12-23",
        amountMinor: 2476400,
        currency: "RUB",
        planId: "max",
      },
    ])
    expect(s.totalReportingMinor).toBe(2318700 + 2476400)
  })

  it("reads a lapse before a prepaid period as grace, and needs touching periods without grace", () => {
    const prepaid = pay({
      accountId: "g",
      paidOn: "2026-11-16",
      periodStart: "2026-11-21",
      periodEnd: "2026-12-21",
      amountMinor: 2318700,
      planId: "max",
    })
    const rows = buildLedger([first, prepaid], new Map([["g", a]]), convert)
    const lapse = summarizeAccount(a, rows, plans, "2026-11-20", convert, 3)
    expect(lapse.status).toBe("grace")
    expect(lapse.monthlyReportingMinor).toBe(2318700)
    expect(
      summarizeAccount(a, rows, plans, "2026-11-20", convert, 0).status
    ).toBe("scheduled")
    expect(
      summarizeAccount(a, rows, plans, "2026-11-16", convert, 0).renewals.map(
        (r) => r.dueOn
      )
    ).toEqual(["2026-11-19", "2026-12-21"])
  })

  it("caps the monthly series for a mistyped ancient year instead of generating 24,000+ months", () => {
    const a = account("ancient")
    const typo = pay({
      accountId: "ancient",
      paidOn: "0026-01-01",
      amountMinor: 10000,
    })
    const ledger = buildLedger([typo], new Map([["ancient", a]]), convert)
    const overview = buildOverview({
      services: [service],
      accounts: [a],
      ledger,
      summaries: [summarizeAccount(a, ledger, plans, "2026-11-01", convert)],
      reportingCurrency: "RUB",
      asOf: "2026-11-01",
      convertNow: convert,
    })
    expect(overview.monthly.length).toBeLessThan(2000)
    expect(overview.monthly[0].month).toBe("1900-01")
    expect(overview.monthly.at(-1)?.month).toBe("2026-11")
    expect(overview.kpis.allTimeMinor).toBe(10000)
  })
})
