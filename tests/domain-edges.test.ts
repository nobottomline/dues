import { describe, expect, it } from "vitest"
import {
  buildLedger,
  buildOverview,
  coverage,
  summarizeAccount,
} from "../shared/analytics"
import { budgetMonth, type Budget } from "../shared/budgets"
import {
  addDays,
  addMonths,
  diffDays,
  isIsoDate,
  monthRange,
} from "../shared/dates"
import { amountMinor as statementAmount } from "../server/importers"
import type { Account, Payment, Service } from "../shared/domain"
import { paymentInput } from "../shared/domain"
import { RateTable } from "../shared/fx"
import { renderCalendar } from "../shared/ics"
import { merchantKey, parseCardDescriptor } from "../shared/merchant"
import {
  isCurrencyCode,
  MAX_MINOR,
  numberToMinor,
  parseAmount,
} from "../shared/money"
import { digestFor, reminderLines, type Reminder } from "../shared/notify"
import { nextRenewal } from "../shared/renewal"
import {
  manualEntryInput,
  mergeRecurring,
  pairTransfers,
  paymentFitsLine,
  spendingByMonth,
  type Entry,
  type RecurringPart,
  type Split,
} from "../shared/spending"

// Synthetic records only: invented services, people and amounts.

describe("calendar dates", () => {
  it("reads years before 100 as written", () => {
    expect(isIsoDate("0048-02-29")).toBe(true)
    expect(isIsoDate("0050-02-29")).toBe(false)
    expect(isIsoDate("0000-01-01")).toBe(false)
    expect(addMonths("0050-01-31", 1)).toBe("0050-02-28")
    expect(addDays("0099-12-31", 1)).toBe("0100-01-01")
    expect(diffDays("0050-01-01", "0050-03-01")).toBe(59)
  })

  it("stays within four-digit years instead of writing +010000", () => {
    expect(addMonths("9999-12-15", 1)).toBe("9999-12-31")
    expect(addDays("9999-12-31", 400)).toBe("9999-12-31")
    expect(addDays("0001-01-01", -5)).toBe("0001-01-01")
    expect(monthRange("9999-11-01", "9999-12-31")).toEqual([
      "9999-11",
      "9999-12",
    ])
  })
})

describe("amounts", () => {
  it.each([
    ["1,234.567", "USD", 123457],
    ["1234.567", "USD", 123457],
    ["1.234.567", "USD", 123456700],
    ["1,23,456.78", "INR", 12345678],
    ["12.50-", "USD", -1250],
    ["$-12.50", "USD", -1250],
    ["100 руб.", "RUB", 10000],
    ["1\u202f234,56\u00a0$US", "USD", 123456],
    ["US$5", "USD", 500],
    ["+5", "USD", 500],
    ["1.234", "KWD", 1234],
  ])("%s %s -> %i", (input, currency, expected) => {
    expect(parseAmount(input, currency)).toBe(expected)
  })

  it.each([
    "12..50",
    "1.23.45",
    "1,234.567.8",
    "12abc!",
    "-12.50-",
    "1,2.3,4",
    "99999999999999999999",
  ])("refuses %s", (input) => {
    expect(parseAmount(input, "USD")).toBeNull()
  })

  it("never returns minus zero", () => {
    expect(Object.is(parseAmount("-0", "USD"), 0)).toBe(true)
    expect(Object.is(parseAmount("-0.001", "USD"), 0)).toBe(true)
    expect(Object.is(numberToMinor(-0.001, "USD"), 0)).toBe(true)
    expect(Object.is(statementAmount("-0,00", "RUB"), 0)).toBe(true)
  })

  it("rounds half away from zero without binary noise", () => {
    expect(numberToMinor(1.005, "USD")).toBe(101)
    expect(numberToMinor(-1.005, "USD")).toBe(-101)
    expect(numberToMinor(-2.5, "JPY")).toBe(-3)
    expect(numberToMinor(2.5, "JPY")).toBe(3)
    expect(numberToMinor(1.15, "USD")).toBe(115)
  })

  it("knows currency codes from the runtime's list", () => {
    expect(isCurrencyCode("USD")).toBe(true)
    expect(isCurrencyCode("RUB")).toBe(true)
    expect(isCurrencyCode("XYZ")).toBe(false)
    expect(isCurrencyCode("usd")).toBe(false)
  })

  it("caps written amounts far above any real payment", () => {
    const base = {
      accountId: "a",
      paidOn: "2026-03-01",
      currency: "USD",
    }
    expect(
      paymentInput.safeParse({ ...base, amountMinor: MAX_MINOR }).success
    ).toBe(true)
    expect(
      paymentInput.safeParse({ ...base, amountMinor: MAX_MINOR + 1 }).success
    ).toBe(false)
    const line = {
      accountId: "a",
      occurredOn: "2026-03-01",
      description: "Lunch",
    }
    expect(
      manualEntryInput.safeParse({ ...line, amountMinor: -MAX_MINOR - 1 })
        .success
    ).toBe(false)
    expect(
      manualEntryInput.safeParse({ ...line, amountMinor: -1500 }).success
    ).toBe(true)
  })

  it("refuses a manual line on a day that does not exist", () => {
    expect(
      manualEntryInput.safeParse({
        accountId: "a",
        occurredOn: "2026-02-30",
        amountMinor: -1500,
        description: "Lunch",
      }).success
    ).toBe(false)
  })

  it("reads statement amounts only while they stay exact", () => {
    expect(statementAmount("−1 234,50", "RUB")).toBe(-123450)
    expect(statementAmount("123456789012345678", "RUB")).toBeNull()
  })
})

describe("exchange rates", () => {
  it("ignores rates that are zero, negative or not numbers", () => {
    const table = new RateTable([
      { source: "cbr", day: "2026-03-02", currency: "USD", perUnit: 90 },
      { source: "cbr", day: "2026-03-03", currency: "USD", perUnit: 0 },
      { source: "cbr", day: "2026-03-04", currency: "USD", perUnit: -1 },
      { source: "cbr", day: "2026-03-05", currency: "USD", perUnit: NaN },
    ])
    expect(table.convert(100, "USD", "RUB", "2026-03-05")).toMatchObject({
      amountMinor: 9000,
      rateDay: "2026-03-02",
    })
  })

  it("offers only currencies with a rate on or before the day", () => {
    const table = new RateTable([
      { source: "cbr", day: "2026-03-10", currency: "USD", perUnit: 90 },
    ])
    expect(table.currentCurrencies("2026-03-05").has("USD")).toBe(false)
    expect(table.currentCurrencies("2026-03-12").has("USD")).toBe(true)
    expect(table.currentCurrencies("2026-04-30").has("USD")).toBe(false)
  })

  it("converts the largest amounts without minus zero", () => {
    const table = new RateTable([
      { source: "ecb", day: "2026-03-02", currency: "IDR", perUnit: 1 / 17000 },
      { source: "ecb", day: "2026-03-02", currency: "USD", perUnit: 1 / 1.1 },
    ])
    const big = table.convert(MAX_MINOR, "IDR", "USD", "2026-03-02")
    expect(Number.isSafeInteger(big?.amountMinor)).toBe(true)
    // Rupiah has no minor digits, dollars two.
    expect(big?.amountMinor).toBe(Math.round((MAX_MINOR / 17000) * 1.1 * 100))
    const tiny = table.convert(-1, "IDR", "USD", "2026-03-02")
    expect(Object.is(tiny?.amountMinor, 0)).toBe(true)
  })
})

describe("spending", () => {
  let seq = 0
  const split = (s: Partial<Split>): Split => ({
    id: `s${++seq}`,
    amountMinor: 0,
    purpose: "spend",
    categoryId: null,
    partyId: null,
    transferGroup: null,
    paymentId: null,
    reimburseById: null,
    manual: false,
    ruleId: null,
    shareOf: null,
    note: null,
    ...s,
  })
  const entry = (
    e: Partial<Entry> & Pick<Entry, "amountMinor">,
    splits: Partial<Split>[] = [{ amountMinor: e.amountMinor }]
  ): Entry => ({
    id: `e${++seq}`,
    accountId: "acc",
    occurredOn: "2026-03-05",
    occurredAt: null,
    postedOn: null,
    state: "posted",
    currency: "GBP",
    merchantMinor: null,
    merchantCurrency: null,
    methodId: null,
    description: "Line",
    counterparty: null,
    mcc: null,
    bankCategory: null,
    cashbackMinor: null,
    payee: null,
    title: "Line",
    note: null,
    importId: null,
    budgetId: null,
    offBudget: false,
    splits: splits.map(split),
    ...e,
  })

  it("counts missing rates only for money the totals use", () => {
    const noRate = () => null
    const result = spendingByMonth({
      entries: [
        entry({ amountMinor: 500 }, [
          { amountMinor: 500, purpose: "adjustment" },
        ]),
        entry({ amountMinor: 2000 }, [
          { amountMinor: 2000, purpose: "transfer" },
        ]),
        entry({ amountMinor: -2000 }, [
          { amountMinor: -2000, purpose: "transfer" },
        ]),
        entry({ amountMinor: -700 }),
      ],
      payments: [],
      convert: noRate,
    })
    // The outgoing transfer leg and the purchase; not the rest.
    expect(result.missingRates).toBe(2)
    expect(result.missingByMonth.get("2026-03")).toBe(2)
  })

  it("lowers what a payer owes when the reimbursable purchase is refunded", () => {
    const same = (amount: number) => amount
    const result = spendingByMonth({
      entries: [
        entry({ amountMinor: -3000 }, [
          { amountMinor: -3000, purpose: "spend", reimburseById: "parent" },
        ]),
        entry({ amountMinor: 1000 }, [
          { amountMinor: 1000, purpose: "refund", reimburseById: "parent" },
        ]),
      ],
      payments: [],
      convert: same,
    })
    const march = result.months.get("2026-03")!
    expect(march.everydayMinor).toBe(2000)
    expect(march.reimbursableMinor).toBe(2000)
  })

  it("matches a payment by the merchant's price only when the line has one", () => {
    const payment = {
      amountMinor: 0,
      currency: "EUR",
      faceAmountMinor: 0,
      faceCurrency: "EUR",
    }
    for (const merchantMinor of [null, 0])
      expect(
        paymentFitsLine(payment, {
          amountMinor: -500,
          currency: "RUB",
          merchantMinor,
          merchantCurrency: "EUR",
        })
      ).toBeNull()
    expect(
      paymentFitsLine(
        { ...payment, amountMinor: 999 },
        {
          amountMinor: -90000,
          currency: "RUB",
          merchantMinor: -999,
          merchantCurrency: "EUR",
        }
      )
    ).toBe("merchant")
  })

  it("orders recurring charges by the exact money spent, then the latest", () => {
    const part = (
      r: Partial<RecurringPart> & Pick<RecurringPart, "firstId">
    ): RecurringPart => ({
      count: 1,
      totalMinor: 1000,
      firstOn: "2026-01-01",
      lastOn: "2026-01-01",
      name: r.firstId,
      currency: "USD",
      categoryId: null,
      ...r,
    })
    const january = new Map([
      // Three charges of 333 average 333 (999 in all); one of 1000 is more.
      ["a", part({ firstId: "three", count: 3, totalMinor: 999 })],
      ["b", part({ firstId: "one", totalMinor: 1000 })],
      ["c", part({ firstId: "older", totalMinor: 500 })],
      ["d", part({ firstId: "newer", totalMinor: 500 })],
    ])
    const february = new Map([
      ["a", part({ firstId: "three", totalMinor: 0, lastOn: "2026-02-01" })],
      ["b", part({ firstId: "one", totalMinor: 0, lastOn: "2026-02-01" })],
      ["c", part({ firstId: "older", totalMinor: 0, lastOn: "2026-02-02" })],
      ["d", part({ firstId: "newer", totalMinor: 0, lastOn: "2026-02-20" })],
    ])
    expect(mergeRecurring([january, february]).map((r) => r.key)).toEqual([
      "one",
      "three",
      "newer",
      "older",
    ])
  })

  it("pairs transfers the same way whatever order the lines come in", () => {
    const lines = [
      { id: "out", accountId: "a", amountMinor: -100 },
      { id: "in1", accountId: "b", amountMinor: 100 },
      { id: "in2", accountId: "c", amountMinor: 100 },
    ].map((l) => ({
      ...l,
      occurredOn: "2026-03-05",
      currency: "USD",
      flagged: true,
    }))
    const forward = pairTransfers(lines)
    expect(pairTransfers([...lines].reverse())).toEqual(forward)
    expect(forward).toEqual([["out", "in1"]])
  })
})

describe("subscription analytics", () => {
  const service = (id: string): Service => ({
    id,
    name: id,
    website: null,
    category: null,
    color: null,
    icon: null,
    iconVersion: null,
    graceDays: null,
    notes: null,
    createdAt: "",
  })
  const account = (id: string, extra: Partial<Account> = {}): Account => ({
    id,
    serviceId: id,
    label: id,
    login: null,
    intervalUnit: "month",
    intervalCount: 1,
    renewal: "manual",
    notes: null,
    kycVerified: false,
    banned: false,
    bannedOn: null,
    defaultMethodId: null,
    reimburseById: null,
    archivedAt: null,
    createdAt: "",
    ...extra,
  })
  let seq = 0
  const pay = (
    p: Partial<Payment> & Pick<Payment, "accountId" | "paidOn" | "amountMinor">
  ): Payment =>
    ({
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
      refundOfId: null,
      duplicateOfId: null,
      note: null,
      createdAt: "",
      updatedAt: "",
      ...p,
    }) as Payment
  const rub = (amount: number, currency: string) =>
    currency === "RUB" ? amount : null
  const overview = (
    accounts: Account[],
    payments: Payment[],
    asOf = "2026-03-10"
  ) => {
    const byId = new Map(accounts.map((a) => [a.id, a]))
    const ledger = buildLedger(payments, byId, rub)
    return buildOverview({
      services: accounts.map((a) => service(a.serviceId)),
      accounts,
      ledger,
      summaries: accounts.map((a) =>
        summarizeAccount(a, ledger, new Map(), asOf, rub)
      ),
      reportingCurrency: "RUB",
      asOf,
      convertNow: rub,
    })
  }

  it("keeps this month, the year, twelve months and the monthly chart aligned", () => {
    const o = overview(
      [account("cloud")],
      [
        pay({ accountId: "cloud", paidOn: "2026-03-02", amountMinor: 1000 }),
        pay({ accountId: "cloud", paidOn: "2026-03-25", amountMinor: 5000 }),
      ]
    )
    expect(o.kpis.thisMonthMinor).toBe(6000)
    expect(o.kpis.yearToDateMinor).toBe(6000)
    expect(o.kpis.last12MonthsMinor).toBe(6000)
    expect(o.kpis.allTimeMinor).toBe(6000)
    expect(o.monthly.find((m) => m.month === "2026-03")?.totalMinor).toBe(6000)
  })

  it("keeps a running service paid only in a currency without a rate", () => {
    const o = overview(
      [account("music")],
      [
        pay({
          accountId: "music",
          paidOn: "2026-03-01",
          amountMinor: 999,
          currency: "USD",
        }),
      ]
    )
    expect(o.incompleteCount).toBe(1)
    expect(o.services).toEqual([
      expect.objectContaining({
        serviceId: "music",
        totalMinor: 0,
        share: 0,
        activeAccounts: 1,
      }),
    ])
  })

  it("keeps shares between zero and one when a service was refunded", () => {
    const o = overview(
      [account("video"), account("games")],
      [
        pay({ accountId: "video", paidOn: "2026-03-01", amountMinor: 3000 }),
        pay({ accountId: "games", paidOn: "2026-01-01", amountMinor: 1000 }),
        pay({
          accountId: "games",
          paidOn: "2026-01-05",
          amountMinor: 1500,
          kind: "refund",
        }),
      ]
    )
    const share = new Map(o.services.map((s) => [s.serviceId, s.share]))
    expect(share.get("video")).toBe(1)
    expect(share.get("games")).toBe(0)
  })

  it("gives no access to a period that starts after the ban", () => {
    const banned = { banned: true, bannedOn: "2026-03-01" }
    expect(
      coverage(
        {
          kind: "subscription",
          paidOn: "2026-03-05",
          periodStart: null,
          periodEnd: null,
        },
        { intervalUnit: "month", intervalCount: 1, ...banned }
      )
    ).toEqual({ start: "2026-03-05", end: "2026-03-05" })
  })

  it("prices a reversed period by the account interval", () => {
    const a = account("notes", { renewal: "auto" })
    const p = pay({
      accountId: "notes",
      paidOn: "2026-03-01",
      amountMinor: 3000,
      periodStart: "2026-03-31",
      periodEnd: "2026-03-01",
    })
    const rows = buildLedger([p], new Map([[a.id, a]]), rub)
    // The cover still runs from the payment, a month by the account.
    const fixed = rows.map((r) => ({
      ...r,
      coverStart: "2026-03-01",
      coverEnd: "2026-04-01",
    }))
    const s = summarizeAccount(a, fixed, new Map(), "2026-03-10", rub)
    expect(s.monthlyReportingMinor).toBe(3000)
  })

  it("renews four-week and thirty-day passes by their own interval", () => {
    expect(
      nextRenewal(
        {
          paidOn: "2026-02-01",
          periodStart: "2026-02-01",
          periodEnd: "2026-03-01",
        },
        { intervalUnit: "week", intervalCount: 4 }
      )
    ).toEqual({
      paidOn: "2026-03-01",
      periodStart: "2026-03-01",
      periodEnd: "2026-03-29",
    })
    expect(
      nextRenewal(
        {
          paidOn: "2026-04-01",
          periodStart: "2026-04-01",
          periodEnd: "2026-05-01",
        },
        { intervalUnit: "day", intervalCount: 30 }
      ).periodEnd
    ).toBe("2026-05-31")
  })
})

describe("reminders across workspaces", () => {
  const reminder = (r: Partial<Reminder>): Reminder => ({
    key: "k",
    kind: "upcoming",
    accountId: "a",
    serviceId: "s",
    name: "Notes",
    serviceName: "Notes",
    accountLabel: "",
    dueOn: "2026-03-14",
    amountMinor: 2000,
    currency: "USD",
    renewal: "auto",
    ...r,
  })
  const groups = [
    {
      workspaceId: "w1",
      workspaceName: "Home",
      reminders: [
        reminder({ name: "Later", dueOn: "2026-03-16" }),
        reminder({ name: "Soon", dueOn: "2026-03-12" }),
      ],
    },
    {
      workspaceId: "w2",
      workspaceName: "Studio",
      reminders: [
        reminder({ name: "Missed", kind: "overdue", dueOn: "2026-03-08" }),
      ],
    },
  ]
  const asOf = () => "2026-03-10"

  it("lists the most urgent first, whichever workspace holds it", () => {
    const digest = digestFor({ groups, asOf, locale: "en", details: true })
    expect(digest?.body.startsWith("Missed · Studio")).toBe(true)
    const { lines, moreCount } = reminderLines({
      groups,
      asOf,
      locale: "en",
      limit: 2,
    })
    expect(lines[0].startsWith("Missed · Studio")).toBe(true)
    expect(lines[1].startsWith("Soon · Home")).toBe(true)
    expect(moreCount).toBe(1)
  })
})

describe("budget months", () => {
  it("keeps the currency of money received from a payer whose id has a bar", () => {
    const partyId = "family|parents"
    const budget: Budget = {
      id: "b",
      name: null,
      partyId,
      scope: "everyday",
      currencies: [],
      currency: "RUB",
      amounts: [{ fromMonth: "2026-01", startDay: 1, amountMinor: 100000 }],
      createdAt: "",
      ends: [],
    }
    const income: Entry = {
      id: "e1",
      accountId: "acc",
      occurredOn: "2026-03-05",
      occurredAt: null,
      postedOn: null,
      state: "posted",
      amountMinor: 50000,
      currency: "RUB",
      merchantMinor: null,
      merchantCurrency: null,
      methodId: null,
      description: "Allowance",
      counterparty: null,
      mcc: null,
      bankCategory: null,
      cashbackMinor: null,
      payee: null,
      title: "Allowance",
      note: null,
      importId: null,
      budgetId: null,
      offBudget: false,
      splits: [
        {
          id: "s1",
          amountMinor: 50000,
          purpose: "income",
          categoryId: "cat-allowance",
          partyId,
          transferGroup: null,
          paymentId: null,
          reimburseById: null,
          manual: false,
          ruleId: null,
          shareOf: null,
          note: null,
        },
      ],
    }
    const month = budgetMonth({
      month: "2026-03",
      budgets: [budget],
      today: "2026-03-10",
      entries: [income],
      payments: new Map(),
      allocated: new Set(),
      line: () => null,
      bill: () => null,
      convert: (amount, from, to) => (from === to ? amount : null),
    })
    expect(month.received).toEqual([{ partyId, currency: "RUB", minor: 50000 }])
  })
})

describe("card descriptors", () => {
  it("reads a hyphenated city before a forward slash", () => {
    expect(
      parseCardDescriptor("SANKT-PETERBURG/YANDEX 4121 GO", "3990")
    ).toMatchObject({ place: "Sankt-Peterburg", mcc: "4121" })
  })

  it("drops a country code in either case, as the merchant key does", () => {
    expect(parseCardDescriptor("MOSKVA\\HOSTING ru")?.name).toBe("Hosting")
    expect(merchantKey("MOSKVA\\HOSTING ru")).toBe(merchantKey("HOSTING"))
  })
})

describe("calendar text", () => {
  it("keeps line breaks out of addresses and identifiers", () => {
    const ics = renderCalendar({
      prodId: "-//Dues//Test\r\nX-INJECTED:1//EN",
      name: "Renewals",
      refresh: "PT12H\nX-OTHER:2",
      events: [
        {
          uid: "u1",
          date: "2026-03-14",
          summary: "Notes",
          url: "https://example.test/a\r\nATTACH:https://evil.test",
          lastModified: "2026-03-01T00:00:00Z",
          stamp: "2026-03-01T00:00:00Z",
          sequence: 0,
        },
      ],
    })
    const lines = ics.split("\r\n")
    expect(lines.some((l) => l.startsWith("X-INJECTED"))).toBe(false)
    expect(lines.some((l) => l.startsWith("X-OTHER"))).toBe(false)
    expect(lines.some((l) => l.startsWith("ATTACH"))).toBe(false)
    expect(lines).toContain(
      "URL;VALUE=URI:https://example.test/aATTACH:https://evil.test"
    )
  })
})
