import { execFileSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import { STATUS_MEANINGS } from "../server/agent-reads"
import { addDays } from "../shared/dates"
import { toExactDecimal } from "../shared/money"

// The agent-first read of subscriptions: one call that answers "check my
// subscriptions" with names, statuses and exact decimals, on demo data.

const ORIGIN = "http://localhost:5173"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}
let app: App
let cookie = ""

type Money = { amount: string; currency: string; amountMinor: number }
type Row = {
  service: string
  serviceId: string
  account: string
  accountId: string
  plan: string | null
  planId: string | null
  status: string
  renewal: string
  interval: string
  coveredUntil: string | null
  nextCharge: (Money & { dueOn: string }) | null
  lastCharge: Money | null
  monthly: Money | null
  attention: string[]
}
type Answer = {
  asOf: string
  reportingCurrency: string
  include: string
  totals: {
    monthly: Money
    monthlyIncomplete: boolean
    dueNext30Days: Money
    dueNext30DaysIncomplete: boolean
    overdue: Money
    overdueIncomplete: boolean
  }
  counts: Record<string, number>
  subscriptions: Row[]
  legend: Record<string, string>
}

async function call(
  path: string,
  init: { method?: string; body?: unknown; token?: string } = {}
) {
  const headers: Record<string, string> = {}
  if (init.body !== undefined) headers["content-type"] = "application/json"
  if (init.token) headers.authorization = `Bearer ${init.token}`
  else {
    headers.origin = ORIGIN
    if (cookie) headers.cookie = cookie
  }
  const res = await app.request(path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  const text = await res.text()
  return { status: res.status, json: (text ? JSON.parse(text) : null) as never }
}

const token = async (scopes: string[]) =>
  (
    (await call("/api/v1/tokens", { body: { name: scopes.join("+"), scopes } }))
      .json as { token: string }
  ).token

let read = ""
let write = ""

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "dues-agent-subs-"))
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { createOwner } = await import("../server/auth")
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "agent-subs-secret-agent-subs-secret",
  })
  const user = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 1",
  })
  server.control.createWorkspace(user.id, "Home")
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
  const today = new Date().toISOString().slice(0, 10)
  const document = JSON.parse(
    execFileSync(process.execPath, ["scripts/demo-data.mjs", today], {
      encoding: "utf8",
    })
  )
  const imported = await call("/api/v1/import", {
    body: { document, dryRun: false },
  })
  expect(imported.status).toBe(200)
  read = await token(["read"])
  write = await token(["read", "write"])
})

const subscriptions = async (query = "") => {
  const res = await call(`/api/v1/subscriptions${query}`, { token: read })
  expect(res.status).toBe(200)
  return res.json as Answer
}

describe("toExactDecimal", () => {
  it("keeps every minor digit of the currency", () => {
    expect(toExactDecimal(500000, "RUB")).toBe("5000.00")
    expect(toExactDecimal(1049, "JPY")).toBe("1049")
    expect(toExactDecimal(1500, "KWD")).toBe("1.500")
    expect(toExactDecimal(5, "USD")).toBe("0.05")
    expect(toExactDecimal(0, "USD")).toBe("0.00")
    expect(toExactDecimal(-1999, "EUR")).toBe("-19.99")
    expect(toExactDecimal(-7, "KWD")).toBe("-0.007")
    expect(toExactDecimal(1e15, "USD")).toBe("10000000000000.00")
  })

  it("refuses what is not an integer amount", () => {
    expect(() => toExactDecimal(1.5, "USD")).toThrow(RangeError)
    expect(() => toExactDecimal(1e21, "USD")).toThrow(RangeError)
    expect(() => toExactDecimal(Number.NaN, "USD")).toThrow(RangeError)
  })
})

describe("GET /subscriptions", () => {
  it("names every service, account and plan", async () => {
    const answer = await subscriptions()
    expect(answer.include).toBe("current")
    expect(answer.subscriptions.length).toBeGreaterThan(3)
    const catalog = (await call("/api/v1/catalog", { token: read })).json as {
      services: { id: string; name: string }[]
      plans: { id: string; name: string }[]
      accounts: { id: string; label: string }[]
    }
    const service = new Map(catalog.services.map((s) => [s.id, s.name]))
    const plan = new Map(catalog.plans.map((p) => [p.id, p.name]))
    const account = new Map(catalog.accounts.map((a) => [a.id, a.label]))
    for (const row of answer.subscriptions) {
      expect(row.service).toBe(service.get(row.serviceId))
      expect(row.account).toBe(account.get(row.accountId))
      if (row.planId) expect(row.plan).toBe(plan.get(row.planId))
    }
  })

  it("stays compact and explains what it returns", async () => {
    const answer = await subscriptions()
    for (const key of ["summaries", "hints", "overview", "recent", "monthly"])
      expect(answer).not.toHaveProperty(key)
    for (const row of answer.subscriptions) {
      expect(answer.legend[`status.${row.status}`]).toBe(
        STATUS_MEANINGS[row.status as keyof typeof STATUS_MEANINGS]
      )
      expect(answer.legend[`renewal.${row.renewal}`]).toBeTruthy()
      for (const code of row.attention)
        expect(answer.legend[`attention.${code}`]).toBeTruthy()
    }
    // Soonest charge first; rows without one last.
    const due = answer.subscriptions.map((r) => r.nextCharge?.dueOn ?? "~")
    expect(due).toEqual([...due].sort())
    // A few hundred bytes a subscription, not the app's whole summary.
    expect(
      JSON.stringify(answer).length / answer.subscriptions.length
    ).toBeLessThan(1200)
  })

  it("shows exact decimals for 0-, 2- and 3-digit currencies", async () => {
    const asOf = (await subscriptions()).asOf
    for (const [name, amountMinor, currency] of [
      ["Yen Cloud", 1049, "JPY"],
      ["Dollar Notes", 1999, "USD"],
      ["Dinar Storage", 1500, "KWD"],
      ["Euro Music", 1234, "EUR"],
    ] as const) {
      const res = await call("/api/v1/payments/compose", {
        token: write,
        body: {
          service: { name },
          plan: { name: "Basic" },
          payment: {
            amountMinor,
            currency,
            paidOn: addDays(asOf, -3),
            kind: "subscription",
            methodId: null,
          },
        },
      })
      expect(res.status, JSON.stringify(res.json)).toBe(201)
    }
    const answer = await subscriptions()
    const row = (name: string) =>
      answer.subscriptions.find((r) => r.service === name)!
    expect(row("Yen Cloud").nextCharge).toMatchObject({
      amount: "1049",
      currency: "JPY",
      amountMinor: 1049,
    })
    expect(row("Dollar Notes").lastCharge).toEqual({
      amount: "19.99",
      currency: "USD",
      amountMinor: 1999,
    })
    expect(row("Dinar Storage").nextCharge).toMatchObject({
      amount: "1.500",
      currency: "KWD",
    })
    expect(row("Euro Music")).toMatchObject({
      plan: "Basic",
      status: "active",
      interval: "1 month",
      monthly: { amount: "12.34", currency: "EUR", amountMinor: 1234 },
    })
    // Without exchange rates the others' monthly cost is unknown, and
    // says so rather than counting as zero.
    expect(row("Yen Cloud").monthly).toBeNull()
    expect(row("Yen Cloud").attention).toContain("no_rate")
    expect(answer.totals.monthlyIncomplete).toBe(true)
    // The yen renewal falls within 30 days and has no rate either: the
    // total says it is incomplete rather than leaving it out silently.
    expect(row("Yen Cloud").nextCharge!.dueOn <= addDays(asOf, 30)).toBe(true)
    expect(answer.totals.dueNext30DaysIncomplete).toBe(true)
    // The monthly total matches what the app shows as the run-rate.
    const summary = (await call("/api/v1/ledger/summary", { token: read }))
      .json as { overview: { kpis: { monthlyRunRateMinor: number } } }
    expect(answer.totals.monthly.amountMinor).toBe(
      summary.overview.kpis.monthlyRunRateMinor
    )
    const sum = answer.subscriptions.reduce(
      (n, r) => n + (r.monthly?.amountMinor ?? 0),
      0
    )
    expect(answer.totals.monthly).toEqual({
      amount: toExactDecimal(sum, "EUR"),
      currency: "EUR",
      amountMinor: sum,
    })
  })

  it("returns current subscriptions unless asked for all", async () => {
    const asOf = (await subscriptions()).asOf
    const res = await call("/api/v1/payments/compose", {
      token: write,
      body: {
        service: { name: "Old Magazine" },
        payment: {
          amountMinor: 500,
          currency: "EUR",
          paidOn: addDays(asOf, -120),
          kind: "subscription",
          methodId: null,
        },
      },
    })
    expect(res.status).toBe(201)
    const current = await subscriptions()
    const all = await subscriptions("?include=all")
    expect(all.include).toBe("all")
    const statuses = new Set(current.subscriptions.map((r) => r.status))
    for (const s of statuses)
      expect(["active", "due_soon", "grace", "scheduled"]).toContain(s)
    expect(
      current.subscriptions.some((r) => r.service === "Old Magazine")
    ).toBe(false)
    expect(
      all.subscriptions.find((r) => r.service === "Old Magazine")
    ).toMatchObject({ status: "expired" })
    expect(all.legend["status.expired"]).toMatch(/lapsed/)
    // Counts cover every account whichever rows are returned.
    expect(current.counts).toEqual(all.counts)
    const counted = Object.values(all.counts).reduce((a, b) => a + b, 0)
    expect(counted).toBe(all.subscriptions.length)
    expect(
      (await call("/api/v1/subscriptions?include=some", { token: read })).status
    ).toBe(400)
  })

  it("does not call a cancelled subscription's missing cost a missing rate", async () => {
    const asOf = (await subscriptions()).asOf
    const res = await call("/api/v1/payments/compose", {
      token: write,
      body: {
        service: { name: "Stopping Soon" },
        payment: {
          amountMinor: 900,
          currency: "EUR",
          paidOn: addDays(asOf, -2),
          kind: "subscription",
          methodId: null,
        },
      },
    })
    expect(res.status).toBe(201)
    const accountId = (await subscriptions()).subscriptions.find(
      (r) => r.service === "Stopping Soon"
    )!.accountId
    const off = await call(`/api/v1/accounts/${accountId}`, {
      method: "PATCH",
      token: write,
      body: { renewal: "off" },
    })
    expect(off.status, JSON.stringify(off.json)).toBe(200)
    const row = (await subscriptions()).subscriptions.find(
      (r) => r.accountId === accountId
    )!
    expect(row).toMatchObject({
      status: "active",
      renewal: "off",
      monthly: null,
    })
    expect(row.attention).not.toContain("no_rate")
  })

  it("needs the read scope", async () => {
    const statements = await token(["statements"])
    expect(
      (await call("/api/v1/subscriptions", { token: statements })).status
    ).toBe(403)
    expect(
      (
        await app.request("/api/v1/subscriptions", {
          headers: { authorization: "Bearer dues_nope.nope" },
        })
      ).status
    ).toBe(401)
  })

  it("follows renames at once", async () => {
    const before = await subscriptions()
    const row = before.subscriptions[0]
    const renamed = await call(`/api/v1/services/${row.serviceId}`, {
      method: "PATCH",
      token: write,
      body: { name: "Renamed Service" },
    })
    expect(renamed.status).toBe(200)
    const after = await subscriptions()
    expect(
      after.subscriptions.find((r) => r.accountId === row.accountId)?.service
    ).toBe("Renamed Service")
  })
})

describe("GET /payments for agents", () => {
  it("names each page's accounts and plans and gives currency decimals", async () => {
    const page = (await call("/api/v1/payments?limit=20", { token: read }))
      .json as {
      currency: string
      items: { accountId: string; planId: string | null; currency: string }[]
      names: {
        accounts: Record<string, { account: string; service: string | null }>
        plans: Record<string, string>
      }
      currencyDecimals: Record<string, number>
    }
    expect(page.items.length).toBe(20)
    for (const item of page.items) {
      expect(page.names.accounts[item.accountId]?.service).toBeTruthy()
      if (item.planId) expect(page.names.plans[item.planId]).toBeTruthy()
      expect(page.currencyDecimals[item.currency]).toBeTypeOf("number")
    }
    expect(page.currencyDecimals[page.currency]).toBe(2)
  })

  it("leaves names out for the app, which has its catalog", async () => {
    const page = (await call("/api/v1/payments?limit=5")).json as Record<
      string,
      unknown
    >
    expect(page.items).toBeTruthy()
    expect(page).not.toHaveProperty("names")
    expect(page).not.toHaveProperty("currencyDecimals")
  })
})

describe("MCP", () => {
  const rpc = async (method: string, params = {}) => {
    const res = await app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        authorization: `Bearer ${write}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    })
    return (await res.json()) as never
  }

  it("points agents at list_subscriptions and says the rules once", async () => {
    const init = (await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    })) as { result: { instructions: string } }
    const instructions = init.result.instructions
    expect(instructions).toMatch(/start with list_subscriptions/i)
    for (const status of Object.keys(STATUS_MEANINGS))
      expect(instructions, status).toContain(status)
    expect(instructions).toContain("500000 RUB is 5000.00 RUB")
    expect(instructions).toMatch(/still running[\s\S]*same key/i)

    const tools = (
      (await rpc("tools/list")) as {
        result: {
          tools: {
            name: string
            description: string
            annotations?: { readOnlyHint?: boolean }
            inputSchema: {
              properties?: Record<string, { description?: string }>
            }
          }[]
        }
      }
    ).result.tools
    const subs = tools.find((t) => t.name === "list_subscriptions")!
    expect(subs.annotations?.readOnlyHint).toBe(true)
    expect(subs.inputSchema.properties?.include?.description).toMatch(/all/)
    for (const tool of tools) {
      // A tool says what it is for; rules shared by all live in the
      // instructions, once.
      expect(tool.description.length, tool.name).toBeLessThan(900)
      const key = tool.inputSchema.properties?.idempotency_key
      if (key) expect(key.description!.length).toBeLessThan(160)
    }
    const total = tools.reduce((n, t) => n + JSON.stringify(t).length, 0)
    expect(total).toBeLessThan(60_000)
  })

  it("answers list_subscriptions with names and decimals", async () => {
    const res = (await rpc("tools/call", {
      name: "list_subscriptions",
      arguments: {},
    })) as { result: { isError?: boolean; content: { text: string }[] } }
    expect(res.result.isError).toBeFalsy()
    const answer = JSON.parse(res.result.content[0].text) as Answer
    expect(answer.include).toBe("current")
    expect(
      answer.subscriptions.every((r) => !r.service.startsWith("Service "))
    ).toBe(true)
  })
})
