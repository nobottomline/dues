import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import { buildLedger, summarizeAccount } from "../shared/analytics"
import type { Account, Payment } from "../shared/domain"

// A service sold through a prepaid balance: the card tops the balance up,
// the subscription is then bought from it. Only the top-up is spending;
// the subscription still buys its period. Invented service and amounts.

const ORIGIN = "http://localhost:5173"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}
let app: App
let cookie = ""
let sqlite: import("better-sqlite3").Database
let serviceId = ""
let accountId = ""
let cardId = ""
const today = new Date().toISOString().slice(0, 10)

async function call(
  path: string,
  init: { method?: string; body?: unknown } = {}
) {
  const res = await app.request(path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: {
      origin: ORIGIN,
      cookie,
      ...(init.body !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  const text = await res.text()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, json: (text ? JSON.parse(text) : null) as any }
}

type Summary = {
  accountId: string
  status: string
  totalReportingMinor: number
  paymentCount: number
  monthlyReportingMinor: number | null
  nextDueOn: string | null
  balance: { currency: string; amountMinor: number }[]
}
const summary = async () => {
  const s = (await call("/api/v1/ledger/summary")).json as {
    summaries: Summary[]
    overview: { kpis: { allTimeMinor: number; thisMonthMinor: number } }
  }
  return {
    account: s.summaries.find((x) => x.accountId === accountId)!,
    kpis: s.overview.kpis,
  }
}

beforeAll(async () => {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { createOwner } = await import("../server/auth")
  const server = await openServer({
    dataDir: mkdtempSync(join(tmpdir(), "dues-balance-")),
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "balance-secret-balance-secret-balance",
  })
  const user = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 1",
  })
  const ws = server.control.createWorkspace(user.id, "Home", (l) =>
    l.store.updateSettings({ reportingCurrency: "USD" })
  )
  sqlite = server.workspaces.ledger(ws.id).sqlite
  app = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => null,
  })
  const login = await app.request("/api/session/password", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ login: "owner", password: "owner password 1" }),
  })
  cookie = login.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
  cardId = (
    await call("/api/v1/methods", {
      body: { label: "Dollar card", kind: "card", currency: "USD" },
    })
  ).json.id
  serviceId = (await call("/api/v1/services", { body: { name: "Proxy Shop" } }))
    .json.id
  accountId = (
    await call("/api/v1/accounts", {
      body: {
        serviceId,
        label: "Main",
        renewal: "manual",
        defaultMethodId: cardId,
      },
    })
  ).json.id
})

describe("paid from the service's balance", () => {
  let subscriptionId = ""

  it("counts the top-up as spending and the subscription as its period", async () => {
    const topUp = await call("/api/v1/payments", {
      body: {
        accountId,
        kind: "top_up",
        paidOn: today,
        amountMinor: 200,
        currency: "USD",
        methodId: cardId,
      },
    })
    expect(topUp.status).toBe(201)
    const sub = await call("/api/v1/payments/compose", {
      body: {
        service: { id: serviceId },
        account: { id: accountId },
        payment: {
          kind: "subscription",
          paidOn: today,
          amountMinor: 150,
          currency: "USD",
          fromBalance: true,
        },
      },
    })
    expect(sub.status).toBe(201)
    subscriptionId = sub.json.id
    // The account's default card is not inherited: no card paid it.
    expect(sub.json.methodId).toBeNull()
    expect(sub.json.reimburseById).toBeNull()
    expect(sub.json.fromBalance).toBe(true)

    const { account, kpis } = await summary()
    expect(account.totalReportingMinor).toBe(200)
    expect(kpis.allTimeMinor).toBe(200)
    expect(kpis.thisMonthMinor).toBe(200)
    expect(account.paymentCount).toBe(2)
    expect(account.status).toBe("active")
    // What the subscription costs a month is still its price.
    expect(account.monthlyReportingMinor).toBe(150)
    expect(account.nextDueOn).not.toBeNull()
    expect(account.balance).toEqual([{ currency: "USD", amountMinor: 50 }])
  })

  it("keeps it out of the card's spending and away from statement lines", async () => {
    const line = await call("/api/v1/spending/entries", {
      body: {
        methodId: cardId,
        occurredOn: today,
        amountMinor: -150,
        description: "PROXY SHOP",
      },
    })
    expect(line.status).toBe(201)
    const linked = sqlite
      .prepare("select count(*) from splits where payment_id = ?")
      .pluck()
      .get(subscriptionId)
    expect(linked).toBe(0)
    const cards = (await call("/api/v1/money/cards")).json as {
      cards: { methodId: string | null; spent: { allMinor: number }[] }[]
      unassigned?: unknown
    }
    const card = cards.cards.find((c) => c.methodId === cardId)!
    // The top-up (200) and the hand-added line (150): never the 150 again.
    expect(card.spent[0].allMinor).toBe(350)
  })

  it("refuses a card, a payer, a budget or a top-up paid from the balance", async () => {
    const base = {
      accountId,
      kind: "subscription",
      paidOn: today,
      amountMinor: 150,
      currency: "USD",
      fromBalance: true,
    }
    const party = (await call("/api/v1/parties", { body: { name: "Robin" } }))
      .json
    const budget = (
      await call("/api/v1/budgets", {
        body: {
          scope: "manual",
          currency: "USD",
          amountMinor: 1000,
          fromMonth: today.slice(0, 7),
        },
      })
    ).json
    expect(party.id).toBeTruthy()
    expect(budget.id).toBeTruthy()
    for (const extra of [
      { methodId: cardId },
      { reimburseById: party.id },
      { budgetId: budget.id },
      { kind: "top_up" },
    ]) {
      const res = await call("/api/v1/payments", {
        body: { ...base, ...extra },
      })
      expect(res.status, JSON.stringify(extra)).toBe(409)
    }
    // Turning an existing card charge into one paid from the balance
    // without dropping its card is refused the same way.
    const card = (
      await call("/api/v1/payments", {
        body: { ...base, fromBalance: false, methodId: cardId },
      })
    ).json
    expect(
      (
        await call(`/api/v1/payments/${card.id}`, {
          method: "PATCH",
          body: { fromBalance: true },
        })
      ).status
    ).toBe(409)
    expect(
      (
        await call(`/api/v1/payments/${card.id}`, {
          method: "PATCH",
          body: { status: "void" },
        })
      ).status
    ).toBe(200)
  })

  it("is never asked back from a payer", async () => {
    const party = (await call("/api/v1/parties", { body: { name: "Sam" } }))
      .json
    const res = await call("/api/v1/claims", {
      body: {
        partyId: party.id,
        currency: "USD",
        requestedOn: today,
        paymentIds: [subscriptionId],
      },
    })
    expect(res.status).toBe(409)
  })

  it("survives a backup, which refuses one with a card", async () => {
    const doc = (await call("/api/v1/export")).json as {
      payments: (Payment & Record<string, unknown>)[]
    }
    const exported = doc.payments.find((p) => p.id === subscriptionId)!
    expect(exported.fromBalance).toBe(true)
    // A new record in the file: one already here is not read again.
    doc.payments.push({ ...exported, id: "pay-new", methodId: cardId })
    const report = (
      await call("/api/v1/import", { body: { document: doc, dryRun: true } })
    ).json as { errors: string[] }
    expect(report.errors).toEqual([
      "Payment pay-new: paid from the balance, yet with a card, a payer or a budget",
    ])
  })

  it("keeps balance renewals without a payer even when the account has one", async () => {
    const party = (await call("/api/v1/parties", { body: { name: "Alex" } }))
      .json
    const acc = (
      await call("/api/v1/accounts", {
        body: {
          serviceId,
          label: "Shared",
          renewal: "manual",
          reimburseById: party.id,
        },
      })
    ).json
    const sub = (
      await call("/api/v1/payments", {
        body: {
          accountId: acc.id,
          kind: "subscription",
          paidOn: today,
          amountMinor: 150,
          currency: "USD",
          fromBalance: true,
        },
      })
    ).json
    const s = (await call("/api/v1/ledger/summary")).json as {
      payers: Record<string, string>
    }
    expect(s.payers[sub.id]).toBeUndefined()

    // A refund returned to the balance never inherits the original charge's payer.
    const cardCharge = (
      await call("/api/v1/payments", {
        body: {
          accountId: acc.id,
          kind: "one_time",
          paidOn: today,
          amountMinor: 500,
          currency: "USD",
          reimburseById: party.id,
        },
      })
    ).json
    const refundToBal = await call("/api/v1/payments", {
      body: {
        accountId: acc.id,
        kind: "refund",
        paidOn: today,
        amountMinor: 500,
        currency: "USD",
        refundOfId: cardCharge.id,
        fromBalance: true,
      },
    })
    expect(refundToBal.status).toBe(201)
    expect(refundToBal.json.reimburseById).toBeNull()
  })

  it("refuses marking a manually linked payment as paid from the balance", async () => {
    const charge = (
      await call("/api/v1/payments", {
        body: {
          accountId,
          kind: "one_time",
          paidOn: today,
          amountMinor: 777,
          currency: "USD",
          methodId: cardId,
        },
      })
    ).json
    const line = (
      await call("/api/v1/spending/entries", {
        body: {
          methodId: cardId,
          occurredOn: today,
          amountMinor: -777,
          description: "MANUAL LINK",
        },
      })
    ).json
    const splitId = sqlite
      .prepare("select id from splits where entry_id = ?")
      .pluck()
      .get(line.id) as string
    expect(
      (
        await call(`/api/v1/spending/review/${splitId}`, {
          body: { action: "link", paymentId: charge.id },
        })
      ).status
    ).toBe(204)
    const blocked = await call(`/api/v1/payments/${charge.id}`, {
      method: "PATCH",
      body: { fromBalance: true, methodId: null },
    })
    expect(blocked.status).toBe(409)
    // Unlinking the line first lets the payment become balance-paid.
    expect(
      (
        await call(`/api/v1/spending/review/${splitId}`, {
          body: { action: "unlink" },
        })
      ).status
    ).toBe(204)
    expect(
      (
        await call(`/api/v1/payments/${charge.id}`, {
          method: "PATCH",
          body: { fromBalance: true, methodId: null },
        })
      ).status
    ).toBe(200)
  })
})

describe("the balance itself", () => {
  const account: Account = {
    id: "acc",
    serviceId: "svc",
    label: "Main",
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
  }
  let seq = 0
  const pay = (p: Partial<Payment>): Payment => ({
    id: `p${++seq}`,
    accountId: "acc",
    planId: null,
    kind: "subscription",
    status: "paid",
    paidOn: "2026-11-14",
    amountMinor: 0,
    currency: "USD",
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
  // One rouble is a hundredth of a dollar, flat.
  const toUsd = (amount: number, currency: string) =>
    currency === "RUB" ? Math.round(amount / 100) : amount
  const summarize = (payments: Payment[], asOf = "2026-12-12") =>
    summarizeAccount(
      account,
      buildLedger(payments, new Map([["acc", account]]), (a, c) => toUsd(a, c)),
      new Map(),
      asOf,
      (a, c) => toUsd(a, c as string)
    )

  it("holds a top-up bought in roubles at its dollar face value", () => {
    const s = summarize([
      pay({
        kind: "top_up",
        amountMinor: 17_140,
        currency: "RUB",
        faceAmountMinor: 200,
        faceCurrency: "USD",
      }),
      pay({
        amountMinor: 150,
        fromBalance: true,
        periodStart: "2026-11-14",
        periodEnd: "2026-12-14",
      }),
      pay({
        kind: "top_up",
        paidOn: "2026-12-12",
        amountMinor: 17_890,
        currency: "RUB",
        faceAmountMinor: 200,
        faceCurrency: "USD",
      }),
      pay({
        paidOn: "2026-12-12",
        amountMinor: 150,
        fromBalance: true,
        periodStart: "2026-12-14",
        periodEnd: "2027-01-14",
      }),
    ])
    expect(s.balance).toEqual([{ currency: "USD", amountMinor: 100 }])
    // 171 + 179: the top-ups, not the subscriptions.
    expect(s.totalReportingMinor).toBe(350)
    expect(s.coveredUntil).toBe("2027-01-14")
    expect(s.renewals.map((r) => r.dueOn)).toEqual(["2027-01-14"])
  })

  it("adds back a refund to the balance and takes out a refunded top-up", () => {
    const topUp = pay({ kind: "top_up", amountMinor: 1000 })
    const s = summarize([
      topUp,
      pay({ kind: "one_time", amountMinor: 300, fromBalance: true }),
      pay({ kind: "refund", amountMinor: 100, fromBalance: true }),
      pay({ kind: "refund", amountMinor: 400, refundOfId: topUp.id }),
    ])
    expect(s.balance).toEqual([{ currency: "USD", amountMinor: 400 }])
    // Spending: the top-up less the refund to the card.
    expect(s.totalReportingMinor).toBe(600)
  })

  it("holds what a top-up credited when the service kept part of it", () => {
    const topUp = pay({
      kind: "top_up",
      amountMinor: 1292,
      creditAmountMinor: 1000,
      creditCurrency: "USD",
    })
    const s = summarize([
      topUp,
      pay({ amountMinor: 400, fromBalance: true }),
      // Half the charge back to the card takes half the credit.
      pay({ kind: "refund", amountMinor: 646, refundOfId: topUp.id }),
    ])
    expect(s.balance).toEqual([{ currency: "USD", amountMinor: 100 }])
    expect(s.totalReportingMinor).toBe(646)
  })

  it("takes a rouble refund of a dollar top-up back in dollars", () => {
    const topUp = pay({
      kind: "top_up",
      amountMinor: 17_140,
      currency: "RUB",
      faceAmountMinor: 200,
      faceCurrency: "USD",
    })
    const s = summarize([
      topUp,
      pay({
        kind: "refund",
        amountMinor: 17_140,
        currency: "RUB",
        refundOfId: topUp.id,
      }),
    ])
    expect(s.balance).toEqual([{ currency: "USD", amountMinor: 0 }])
  })

  it("measures a refund at another day's rate by the price it returns", () => {
    const old = pay({
      kind: "top_up",
      amountMinor: 100_000,
      currency: "RUB",
      faceAmountMinor: 1292,
      faceCurrency: "USD",
    })
    const credited = pay({
      kind: "top_up",
      amountMinor: 100_000,
      currency: "RUB",
      faceAmountMinor: 1292,
      faceCurrency: "USD",
      creditAmountMinor: 1000,
      creditCurrency: "USD",
    })
    // The whole price back, fewer roubles: the rouble rose since.
    const back = (topUp: Payment) =>
      pay({
        kind: "refund",
        amountMinor: 95_000,
        currency: "RUB",
        faceAmountMinor: 1292,
        faceCurrency: "USD",
        refundOfId: topUp.id,
      })
    expect(summarize([old, back(old)]).balance).toEqual([
      { currency: "USD", amountMinor: 0 },
    ])
    expect(summarize([credited, back(credited)]).balance).toEqual([
      { currency: "USD", amountMinor: 0 },
    ])
  })

  it("adds refunds of one top-up up before taking its credit back", () => {
    const thirds = pay({
      kind: "top_up",
      amountMinor: 300,
      creditAmountMinor: 200,
      creditCurrency: "USD",
    })
    const part = (topUp: Payment, amountMinor: number) =>
      pay({ kind: "refund", amountMinor, refundOfId: topUp.id })
    // Three thirds return the whole credit, not a cent more.
    expect(
      summarize([
        thirds,
        part(thirds, 100),
        part(thirds, 100),
        part(thirds, 100),
      ]).balance
    ).toEqual([{ currency: "USD", amountMinor: 0 }])
    const fee = pay({
      kind: "top_up",
      amountMinor: 1292,
      creditAmountMinor: 1000,
      creditCurrency: "USD",
    })
    // More back than was paid still takes only what was credited.
    expect(summarize([fee, part(fee, 800), part(fee, 800)]).balance).toEqual([
      { currency: "USD", amountMinor: 0 },
    ])
  })

  it("is empty for an account that never used one", () => {
    expect(summarize([pay({ amountMinor: 500 })]).balance).toEqual([])
  })
})

// A top-up whose charge was more than the service credited: one card charge,
// one record, the fee never reaching the balance. Invented amounts.
describe("a top-up that credits less than it charged", () => {
  let service = ""
  let login = ""
  let card = ""
  let topUpId = ""
  const nextMonth = (() => {
    const d = new Date(`${today}T00:00:00Z`)
    const day = d.getUTCDate()
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + 1)
    const last = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)
    ).getUTCDate()
    d.setUTCDate(Math.min(day, last))
    return d.toISOString().slice(0, 10)
  })()
  const account = async () =>
    (
      (await call("/api/v1/ledger/summary")).json as { summaries: Summary[] }
    ).summaries.find((x) => x.accountId === login)!

  it("counts the charge, credits only the credit, and renews from it", async () => {
    card = (
      await call("/api/v1/methods", {
        body: {
          label: "Fee card",
          kind: "card",
          last4: "4100",
          currency: "USD",
        },
      })
    ).json.id
    // The first record of a new service is the top-up, as an agent sends it.
    const topUp = await call("/api/v1/payments/compose", {
      body: {
        service: { name: "Code Plan" },
        payment: {
          kind: "top_up",
          paidOn: today,
          amountMinor: 1292,
          currency: "USD",
          creditAmountMinor: 1000,
          creditCurrency: "USD",
          methodId: card,
        },
      },
    })
    expect(topUp.status).toBe(201)
    topUpId = topUp.json.id
    login = topUp.json.accountId
    service = sqlite
      .prepare("select service_id from accounts where id = ?")
      .pluck()
      .get(login) as string
    expect(topUp.json.creditAmountMinor).toBe(1000)
    const sub = await call("/api/v1/payments/compose", {
      body: {
        service: { id: service },
        account: { id: login },
        payment: {
          kind: "subscription",
          paidOn: today,
          amountMinor: 1000,
          currency: "USD",
          fromBalance: true,
        },
      },
    })
    expect(sub.status).toBe(201)
    const s = await account()
    expect(s.totalReportingMinor).toBe(1292)
    expect(s.balance).toEqual([{ currency: "USD", amountMinor: 0 }])
    expect(s.monthlyReportingMinor).toBe(1000)
    // Opened by a top-up, the account renews once a subscription is bought.
    expect(s.nextDueOn).toBe(nextMonth)
  })

  it("links the bank's one line to the one record, and only once", async () => {
    const bank = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Fee account",
          kind: "current",
          currency: "USD",
          identifiers: ["*4100"],
        },
      })
    ).json.id
    const ru = today.split("-").reverse().join(".")
    const file = [
      '"Имя счёта";"Номер карты";"Дата операции";"Сумма операции";"Валюта операции";"Сумма в валюте счёта";"Валюта счёта";"Статус";"Категория по-умолчанию";"Ваша категория";"MCC";"Описание";"Сообщение";"Округление";"Сумма операции с округлением";"Бонусы (включая кэшбэк)";"Учёт в аналитике"',
      `"Black";"*4100";"${ru} 10:00:00";"-12,92";"USD";"-12,92";"USD";"Ок";"Цифровые товары";"";"5734";"CODE PLAN";"";"0,00";"-12,92";"0,00";"Да"`,
    ].join("\r\n")
    const data = Buffer.from(file).toString("base64")
    const importOnce = async () => {
      const key = (
        await call("/api/v1/spending/import/preview", {
          body: { fileName: "t.csv", data },
        })
      ).json.groups[0].key
      return call("/api/v1/spending/import", {
        body: { fileName: "t.csv", data, assign: { [key]: bank } },
      })
    }
    expect((await importOnce()).status).toBe(201)
    await importOnce()
    const linked = sqlite
      .prepare(
        "select s.payment_id from splits s join entries e on e.id = s.entry_id where e.account_id = ?"
      )
      .pluck()
      .all(bank)
    expect(linked).toEqual([topUpId])
    const cards = (await call("/api/v1/money/cards")).json as {
      cards: { methodId: string | null; spent: unknown[] }[]
    }
    expect(cards.cards.find((c) => c.methodId === card)!.spent).toEqual([
      { currency: "USD", monthMinor: 1292, allMinor: 1292, count: 1 },
    ])
  })

  it("takes the credit, not the charge, back when the top-up is refunded", async () => {
    const refund = await call("/api/v1/payments", {
      body: {
        accountId: login,
        kind: "refund",
        paidOn: today,
        amountMinor: 1292,
        currency: "USD",
        methodId: card,
        refundOfId: topUpId,
      },
    })
    expect(refund.status).toBe(201)
    const s = await account()
    // The renewal already spent the $10 credit: the refund takes it again.
    expect(s.balance).toEqual([{ currency: "USD", amountMinor: -1000 }])
    expect(s.totalReportingMinor).toBe(0)
    await call("/api/v1/payments/bulk-delete", {
      body: { ids: [refund.json.id] },
    })
  })

  it("keeps the credit through a backup and refuses it elsewhere", async () => {
    const doc = (await call("/api/v1/export")).json as {
      payments: (Payment & Record<string, unknown>)[]
    }
    const exported = doc.payments.find((p) => p.id === topUpId)!
    expect(exported).toMatchObject({
      amountMinor: 1292,
      creditAmountMinor: 1000,
      creditCurrency: "USD",
    })
    doc.payments.push(
      { ...exported, id: "credit-new", externalId: null },
      { ...exported, id: "credit-sub", kind: "subscription", externalId: null }
    )
    const report = (
      await call("/api/v1/import", { body: { document: doc, dryRun: true } })
    ).json as { errors: string[] }
    expect(report.errors).toEqual([
      "Payment credit-sub: only a top-up adds credit",
    ])
  })

  it("restores a top-up's credit from a backup", async () => {
    const doc = (await call("/api/v1/export")).json as {
      payments: (Payment & Record<string, unknown>)[]
    }
    const exported = doc.payments.find((p) => p.id === topUpId)!
    doc.payments = [{ ...exported, id: "credit-restored", externalId: null }]
    const res = await call("/api/v1/import", {
      body: { document: doc, dryRun: false },
    })
    expect(res.status, JSON.stringify(res.json)).toBe(200)
    expect(
      sqlite
        .prepare(
          "select amount_minor as a, credit_amount_minor as c, credit_currency as cc from payments where id = 'credit-restored'"
        )
        .get()
    ).toEqual({ a: 1292, c: 1000, cc: "USD" })
    await call("/api/v1/payments/bulk-delete", {
      body: { ids: ["credit-restored"] },
    })
  })

  it("leaves renewal off on an account the owner switched off", async () => {
    const svc = (
      await call("/api/v1/services", { body: { name: "Year Pass" } })
    ).json.id
    const off = (
      await call("/api/v1/accounts", {
        body: { serviceId: svc, label: "Once", renewal: "off" },
      })
    ).json.id
    const subscribe = (status: string) =>
      call("/api/v1/payments/compose", {
        body: {
          service: { id: svc },
          account: { id: off },
          payment: {
            kind: "subscription",
            status,
            paidOn: today,
            amountMinor: 4800,
            currency: "USD",
            methodId: null,
          },
        },
      })
    expect((await subscribe("paid")).status).toBe(201)
    const renewal = (id: string) =>
      sqlite
        .prepare("select renewal from accounts where id = ?")
        .pluck()
        .get(id)
    expect(renewal(off)).toBe("off")

    // Opened by a top-up, a void subscription does not turn renewal on yet.
    const opened = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { name: "Prepaid Tool" },
          payment: {
            kind: "top_up",
            paidOn: today,
            amountMinor: 500,
            currency: "USD",
            methodId: null,
          },
        },
      })
    ).json.accountId as string
    const sub = (status: string) =>
      call("/api/v1/payments/compose", {
        body: {
          service: { name: "Prepaid Tool" },
          account: { id: opened },
          payment: {
            kind: "subscription",
            status,
            paidOn: today,
            amountMinor: 500,
            currency: "USD",
            fromBalance: true,
          },
        },
      })
    expect((await sub("void")).status).toBe(201)
    expect(renewal(opened)).toBe("off")
  })

  it("renews a top-up account at the interval its first subscription buys", async () => {
    const opened = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { name: "Yearly Credits" },
          payment: {
            kind: "top_up",
            paidOn: "2026-01-01",
            amountMinor: 5000,
            currency: "USD",
            methodId: null,
          },
        },
      })
    ).json.accountId as string
    // A refund of a mistaken second top-up is no sign renewal was switched off.
    const second = (
      await call("/api/v1/payments", {
        body: {
          accountId: opened,
          kind: "top_up",
          paidOn: "2026-01-01",
          amountMinor: 1000,
          currency: "USD",
        },
      })
    ).json.id
    await call("/api/v1/payments", {
      body: {
        accountId: opened,
        kind: "refund",
        paidOn: "2026-01-02",
        amountMinor: 1000,
        currency: "USD",
        refundOfId: second,
      },
    })
    const sub = await call("/api/v1/payments/compose", {
      body: {
        service: { name: "Yearly Credits" },
        account: { id: opened },
        payment: {
          kind: "subscription",
          paidOn: "2026-01-02",
          periodStart: "2026-01-02",
          periodEnd: "2027-01-02",
          amountMinor: 4800,
          currency: "USD",
          fromBalance: true,
        },
      },
    })
    expect(sub.status).toBe(201)
    expect(
      sqlite
        .prepare(
          "select renewal, interval_unit as u, interval_count as n from accounts where id = ?"
        )
        .get(opened)
    ).toEqual({ renewal: "manual", u: "year", n: 1 })
  })

  it("keeps the credit to top-ups and whole", async () => {
    const base = {
      accountId: login,
      paidOn: today,
      amountMinor: 500,
      currency: "USD",
      methodId: card,
    }
    const onSubscription = await call("/api/v1/payments", {
      body: { ...base, creditAmountMinor: 400, creditCurrency: "USD" },
    })
    expect(onSubscription.status).toBe(400)
    const half = await call("/api/v1/payments", {
      body: { ...base, kind: "top_up", creditAmountMinor: 400 },
    })
    expect(half.status).toBe(400)
    // A top-up turned into another kind cannot keep its credit.
    const changed = await call(`/api/v1/payments/${topUpId}`, {
      method: "PATCH",
      body: { kind: "one_time" },
    })
    expect(changed.status).toBe(409)
  })
})
