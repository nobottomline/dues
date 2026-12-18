import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import { buildLedger, summarizeAccount } from "../shared/analytics"
import type { Account, Payment, Plan } from "../shared/domain"

// Mid-cycle plan upgrades, prorated refunds and full refunds.
// Synthetic services, cards and amounts only.

const ORIGIN = "http://localhost:5173"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}
let app: App
let cookie = ""
let serviceId = ""
let accountId = ""
let cardId = ""
let proPlanId = ""
const today = new Date().toISOString().slice(0, 10)
const plusDays = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10)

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

beforeAll(async () => {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { createOwner } = await import("../server/auth")
  const server = await openServer({
    dataDir: mkdtempSync(join(tmpdir(), "dues-plan-change-")),
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "plan-change-secret-0123456789abcdef01",
  })
  const user = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 1",
  })
  server.control.createWorkspace(user.id, "Home", (l) =>
    l.store.updateSettings({ reportingCurrency: "EUR" })
  )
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
      body: { label: "Euro card", kind: "card", currency: "EUR" },
    })
  ).json.id
  serviceId = (
    await call("/api/v1/services", { body: { name: "Cloud AI Studio" } })
  ).json.id
  proPlanId = (
    await call("/api/v1/plans", {
      body: { serviceId, name: "Pro", rank: 10 },
    })
  ).json.id
  accountId = (
    await call("/api/v1/accounts", {
      body: {
        serviceId,
        label: "Main",
        renewal: "auto",
        defaultMethodId: cardId,
      },
    })
  ).json.id
})

describe("mid-cycle plan change API", () => {
  it("trims the old period, adds the new plan and records a pending prorated refund", async () => {
    const start = plusDays(today, -14)
    const oldEnd = plusDays(start, 30)
    const nextEnd = plusDays(today, 30)

    const pro = (
      await call("/api/v1/payments", {
        body: {
          accountId,
          planId: proPlanId,
          kind: "subscription",
          paidOn: start,
          periodStart: start,
          periodEnd: oldEnd,
          amountMinor: 2000,
          currency: "EUR",
          faceAmountMinor: 90000,
          faceCurrency: "UAH",
          methodId: cardId,
        },
      })
    ).json

    const upgrade = await call("/api/v1/payments/compose", {
      body: {
        service: { id: serviceId },
        account: { id: accountId },
        plan: { name: "Ultra" },
        replacesPaymentId: pro.id,
        refund: {
          status: "pending",
          paidOn: today,
          amountMinor: 1000,
          currency: "EUR",
          faceAmountMinor: 45000,
          faceCurrency: "UAH",
        },
        payment: {
          kind: "subscription",
          paidOn: today,
          periodStart: today,
          periodEnd: nextEnd,
          amountMinor: 18000,
          currency: "EUR",
          faceAmountMinor: 810000,
          faceCurrency: "UAH",
          methodId: cardId,
        },
      },
    })
    expect(upgrade.status).toBe(201)

    const summary = (await call("/api/v1/ledger/summary")).json as {
      summaries: {
        accountId: string
        totalReportingMinor: number
        monthlyReportingMinor: number | null
        renewals: { paymentId: string; dueOn: string; amountMinor: number }[]
        segments: { planId: string | null; start: string; end: string }[]
        changes: { direction: string; on: string }[]
      }[]
    }
    const acc = summary.summaries.find((s) => s.accountId === accountId)!
    // Pending refund is not subtracted yet: 20 + 180 = 200 EUR.
    expect(acc.totalReportingMinor).toBe(20000)
    // Only Ultra's monthly run-rate, never Pro + Ultra.
    expect(acc.renewals).toHaveLength(1)
    expect(acc.renewals[0].paymentId).toBe(upgrade.json.id)
    expect(acc.renewals[0].dueOn).toBe(nextEnd)
    expect(acc.monthlyReportingMinor).toBeGreaterThan(17500)
    expect(acc.monthlyReportingMinor).toBeLessThan(19000)
    // Continuous segments on one lane: Pro trimmed to today, then Ultra.
    expect(acc.segments.map((s) => [s.start, s.end])).toEqual([
      [start, today],
      [today, nextEnd],
    ])
    expect(acc.changes).toMatchObject([{ direction: "upgrade", on: today }])

    // Once the bank settles the refund (say 9.85 EUR), mark it paid.
    const page = (
      await call(`/api/v1/payments?account=${accountId}&kind=refund`)
    ).json as { items: Payment[] }
    expect(page.items).toHaveLength(1)
    const refund = page.items[0]
    expect(refund.status).toBe("pending")
    expect(refund.refundOfId).toBe(pro.id)
    expect(refund.methodId).toBe(cardId)

    expect(
      (
        await call(`/api/v1/payments/${refund.id}`, {
          method: "PATCH",
          body: { status: "paid", amountMinor: 985 },
        })
      ).status
    ).toBe(200)
    const after = (await call("/api/v1/ledger/summary")).json as typeof summary
    const accAfter = after.summaries.find((s) => s.accountId === accountId)!
    expect(accAfter.totalReportingMinor).toBe(2000 + 18000 - 985)
  })

  it("refuses invalid plan replacements with 409", async () => {
    const otherAcc = (
      await call("/api/v1/accounts", {
        body: { serviceId, label: "Other", renewal: "manual" },
      })
    ).json
    const topUp = (
      await call("/api/v1/payments", {
        body: {
          accountId: otherAcc.id,
          kind: "top_up",
          paidOn: today,
          amountMinor: 500,
          currency: "EUR",
        },
      })
    ).json
    const sub = (
      await call("/api/v1/payments", {
        body: {
          accountId: otherAcc.id,
          kind: "subscription",
          paidOn: today,
          amountMinor: 1000,
          currency: "EUR",
        },
      })
    ).json

    // Refund without replacesPaymentId
    expect(
      (
        await call("/api/v1/payments/compose", {
          body: {
            service: { id: serviceId },
            account: { id: otherAcc.id },
            refund: { status: "pending", amountMinor: 500, currency: "EUR" },
            payment: {
              kind: "subscription",
              paidOn: today,
              amountMinor: 2000,
              currency: "EUR",
            },
          },
        })
      ).status
    ).toBe(409)

    // Replacing a top-up
    expect(
      (
        await call("/api/v1/payments/compose", {
          body: {
            service: { id: serviceId },
            account: { id: otherAcc.id },
            replacesPaymentId: topUp.id,
            payment: {
              kind: "subscription",
              paidOn: today,
              amountMinor: 2000,
              currency: "EUR",
            },
          },
        })
      ).status
    ).toBe(409)

    // Replacing a payment on another account
    expect(
      (
        await call("/api/v1/payments/compose", {
          body: {
            service: { id: serviceId },
            account: { id: accountId },
            replacesPaymentId: sub.id,
            payment: {
              kind: "subscription",
              paidOn: today,
              amountMinor: 2000,
              currency: "EUR",
            },
          },
        })
      ).status
    ).toBe(409)

    // New plan starting before the replaced period started
    expect(
      (
        await call("/api/v1/payments/compose", {
          body: {
            service: { id: serviceId },
            account: { id: otherAcc.id },
            replacesPaymentId: sub.id,
            payment: {
              kind: "subscription",
              paidOn: plusDays(today, -2),
              amountMinor: 2000,
              currency: "EUR",
            },
          },
        })
      ).status
    ).toBe(409)

    // Non-paid new subscription must not trim the replaced period
    for (const status of ["pending", "failed", "void"] as const) {
      expect(
        (
          await call("/api/v1/payments/compose", {
            body: {
              service: { id: serviceId },
              account: { id: otherAcc.id },
              replacesPaymentId: sub.id,
              payment: {
                kind: "subscription",
                status,
                paidOn: today,
                amountMinor: 2000,
                currency: "EUR",
              },
            },
          })
        ).status,
        status
      ).toBe(409)
    }

    // New plan starting on or after the replaced period already ended
    expect(
      (
        await call("/api/v1/payments/compose", {
          body: {
            service: { id: serviceId },
            account: { id: otherAcc.id },
            replacesPaymentId: sub.id,
            refund: { status: "pending", amountMinor: 500, currency: "EUR" },
            payment: {
              kind: "subscription",
              paidOn: plusDays(today, 40),
              amountMinor: 2000,
              currency: "EUR",
            },
          },
        })
      ).status
    ).toBe(409)

    // Original subscription stayed untouched after all refused writes
    const check = (
      await call(`/api/v1/payments?account=${otherAcc.id}&kind=subscription`)
    ).json as { items: Payment[] }
    expect(check.items.find((p) => p.id === sub.id)?.periodEnd).toBeNull()
  })

  it("shortens a refunded subscription when endRefundedPeriod is set", async () => {
    const cancelAcc = (
      await call("/api/v1/accounts", {
        body: { serviceId, label: "Cancelled", renewal: "off" },
      })
    ).json
    const start = plusDays(today, -10)
    const sub = (
      await call("/api/v1/payments", {
        body: {
          accountId: cancelAcc.id,
          kind: "subscription",
          paidOn: start,
          periodStart: start,
          periodEnd: plusDays(start, 30),
          amountMinor: 2000,
          currency: "EUR",
        },
      })
    ).json
    const res = await call("/api/v1/payments/compose", {
      body: {
        service: { id: serviceId },
        account: { id: cancelAcc.id },
        endRefundedPeriod: true,
        payment: {
          kind: "refund",
          paidOn: today,
          amountMinor: 1000,
          currency: "EUR",
          refundOfId: sub.id,
        },
      },
    })
    expect(res.status).toBe(201)
    const updated = (
      await call(`/api/v1/payments?account=${cancelAcc.id}&kind=subscription`)
    ).json as { items: Payment[] }
    expect(updated.items.find((p) => p.id === sub.id)?.periodEnd).toBe(today)
  })
})

describe("zero-length periods and full refunds in analytics", () => {
  const acc: Account = {
    id: "acc",
    serviceId: "svc",
    label: "Main",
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
  }
  const plans = new Map<string, Plan>([
    [
      "pro",
      {
        id: "pro",
        serviceId: "svc",
        name: "Pro",
        rank: 10,
        priceMinor: null,
        currency: null,
      },
    ],
    [
      "ultra",
      {
        id: "ultra",
        serviceId: "svc",
        name: "Ultra",
        rank: 20,
        priceMinor: null,
        currency: null,
      },
    ],
  ])
  let seq = 0
  const pay = (p: Partial<Payment>): Payment => ({
    id: `p${++seq}`,
    accountId: "acc",
    planId: null,
    kind: "subscription",
    status: "paid",
    paidOn: "2026-12-11",
    amountMinor: 0,
    currency: "EUR",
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
  const summarize = (payments: Payment[], asOf = "2026-12-12") =>
    summarizeAccount(
      acc,
      buildLedger(payments, new Map([["acc", acc]]), (a) => a),
      plans,
      asOf,
      (a) => a
    )

  it("drops a same-day replaced zero-length period from renewals and segments", () => {
    const s = summarize([
      pay({
        planId: "pro",
        paidOn: "2026-12-11",
        periodStart: "2026-12-11",
        periodEnd: "2026-12-11",
        amountMinor: 2000,
      }),
      pay({
        planId: "ultra",
        paidOn: "2026-12-11",
        periodStart: "2026-12-11",
        periodEnd: "2027-01-11",
        amountMinor: 20000,
      }),
    ])
    expect(s.renewals.map((r) => [r.planId, r.dueOn])).toEqual([
      ["ultra", "2027-01-11"],
    ])
    expect(s.monthlyReportingMinor).toBe(20000)
    expect(s.segments.map((x) => x.planId)).toEqual(["ultra"])
  })

  it("revokes coverage and renewals for a fully refunded subscription", () => {
    const sub = pay({
      planId: "pro",
      paidOn: "2026-12-01",
      periodStart: "2026-12-01",
      periodEnd: "2027-01-01",
      amountMinor: 1863,
      currency: "EUR",
      faceAmountMinor: 91000,
      faceCurrency: "UAH",
    })
    const fullRefund = pay({
      kind: "refund",
      paidOn: "2026-12-05",
      amountMinor: 1850,
      currency: "EUR",
      faceAmountMinor: 91000,
      faceCurrency: "UAH",
      refundOfId: sub.id,
    })
    const s = summarize([sub, fullRefund], "2026-12-12")
    expect(s.status).toBe("expired")
    expect(s.renewals).toEqual([])
    expect(s.monthlyReportingMinor).toBeNull()
    expect(s.segments).toEqual([])
    expect(s.totalReportingMinor).toBe(13)
  })
})
