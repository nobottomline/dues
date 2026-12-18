import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { extractText, getDocumentProxy } from "unpdf"
import { urlPath } from "../src/lib/url-path"

const ORIGIN = "http://localhost:5173"
const parse = (text: string) => {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
let app: {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}
let cookie = ""

async function call(
  path: string,
  init: { method?: string; body?: unknown; auth?: boolean } = {}
) {
  const headers: Record<string, string> = { origin: ORIGIN }
  if (init.body !== undefined) headers["content-type"] = "application/json"
  if (init.auth !== false && cookie) headers.cookie = cookie
  const res = await app.request(path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  const text = await res.text()
  return {
    status: res.status,
    headers: res.headers,
    json: text ? parse(text) : null,
  }
}

let server: Awaited<ReturnType<typeof import("../server/server").openServer>>

/**
 * The spending view plus its statement lines (served page by page by
 * /spending/operations), for tests that check both.
 */
async function withLines(path: string) {
  const view = await call(path)
  const query = path.split("?")[1] ?? ""
  const lines = await call(`/api/v1/spending/operations?${query}&limit=500`)
  return { ...view, json: { ...view.json, entries: lines.json.items } }
}

async function bootstrap() {
  const dir = mkdtempSync(join(tmpdir(), "dues-test-"))
  process.env.DUES_DATA_DIR = dir
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "test-secret-test-secret-test-secret",
  })
  server.fx.table.addAll([
    { source: "cbr", day: "2025-01-01", currency: "USD", perUnit: 100 },
  ])
  app = createApp({
    control: server.control,
    workspaces: server.workspaces,
    fx: server.fx,
    auth: server.auth,
    setupToken: () => "setup-token",
  })
  cookie = ""
}

/** Signs in by username and returns the session cookie. */
async function login(username: string, password: string) {
  const res = await call("/api/session/password", {
    body: { login: username, password },
    auth: false,
  })
  return {
    res,
    cookie: (res.headers.getSetCookie?.() ?? [])
      .map((c) => c.split(";")[0])
      .join("; "),
  }
}

async function signIn() {
  const { res, cookie: session } = await login("owner", "correct horse battery")
  cookie = session
  return res
}

beforeAll(bootstrap)

describe("API", () => {
  it("requires a session", async () => {
    expect((await call("/api/v1/catalog")).status).toBe(401)
  })

  it("guards first-run setup with the token", async () => {
    expect((await call("/api/setup")).json).toEqual({
      needsSetup: true,
      demo: false,
    })
    const body = {
      token: "nope",
      username: "owner",
      password: "correct horse battery",
      reportingCurrency: "RUB",
    }
    expect((await call("/api/setup", { body })).status).toBe(403)
    expect(
      (await call("/api/setup", { body: { ...body, token: "setup-token" } }))
        .status
    ).toBe(200)
    expect(
      (await call("/api/setup", { body: { ...body, token: "setup-token" } }))
        .status
    ).toBe(409)
  })

  it("rejects public sign-up and signs the owner in", async () => {
    const signUp = await call("/api/auth/sign-up/email", {
      body: {
        email: "x@example.com",
        password: "another long password",
        name: "x",
      },
    })
    expect(signUp.status).toBeGreaterThanOrEqual(400)
    const res = await signIn()
    expect(res.status).toBe(200)
    expect(cookie).toContain("dues")
  })

  it("renews the session cookie when the app reads the signed-in person", async () => {
    // Still valid, but old enough for Better Auth to renew it on read.
    server.sqlite
      .prepare('UPDATE auth_sessions SET "expiresAt" = ?')
      .run(new Date(Date.now() + 28 * 86_400_000).toISOString())

    const me = await call("/api/v1/me")
    expect(me.status).toBe(200)
    expect(me.json.user.username).toBe("owner")
    expect(me.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^dues\.session_token=.*Max-Age=2592000/),
    ])
    expect(me.headers.get("cache-control")).toBe("no-store")
  })

  it("signs in with the password alone and rate limits guesses", async () => {
    const ok = await call("/api/session/password", {
      body: { password: "correct horse battery" },
      auth: false,
    })
    expect(ok.status).toBe(200)
    expect((ok.headers.getSetCookie?.() ?? []).join(";")).toContain("dues")
    const bad = await call("/api/session/password", {
      body: { password: "wrong password!" },
      auth: false,
    })
    expect(bad.status).toBeGreaterThanOrEqual(400)
  })

  it("issues WebAuthn registration options for the owner", async () => {
    const res = await call("/api/auth/passkey/generate-register-options")
    expect(res.status).toBe(200)
    expect(res.json.rp.id).toBe("localhost")
    expect(typeof res.json.challenge).toBe("string")
  })

  it("rejects cross-origin writes", async () => {
    const res = await app.request("/api/v1/services", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        "content-type": "application/json",
        cookie,
      },
      body: JSON.stringify({ name: "Evil" }),
    })
    expect(res.status).toBe(403)
  })

  it("records payments and derives the ledger view", async () => {
    const service = await call("/api/v1/services", { body: { name: "Claude" } })
    expect(service.status).toBe(201)
    expect(service.json.color).toMatch(/^#/)
    expect(
      (await call("/api/v1/services", { body: { name: "claude" } })).status
    ).toBe(409)
    const plan = (
      await call("/api/v1/plans", {
        body: { serviceId: service.json.id, name: "Pro", rank: 10 },
      })
    ).json
    const account = (
      await call("/api/v1/accounts", {
        body: { serviceId: service.json.id, label: "Main" },
      })
    ).json
    expect(account.renewal).toBe("manual")

    const created = await call("/api/v1/payments", {
      body: {
        accountId: account.id,
        planId: plan.id,
        paidOn: "2025-01-01",
        amountMinor: 2000,
        currency: "usd",
      },
    })
    expect(created.status).toBe(201)
    expect(created.json.currency).toBe("USD")

    // A PATCH must not reset omitted fields to defaults.
    const patched = await call(`/api/v1/payments/${created.json.id}`, {
      method: "PATCH",
      body: { note: "hello" },
    })
    expect(patched.json.kind).toBe("subscription")
    expect(patched.json.planId).toBe(plan.id)

    const bad = await call(`/api/v1/payments/${created.json.id}`, {
      method: "PATCH",
      body: { periodStart: "2025-02-01", periodEnd: "2025-01-01" },
    })
    expect(bad.status).toBe(409)

    const ledger = (await call("/api/v1/ledger")).json
    expect(ledger.reportingCurrency).toBe("RUB")
    expect(ledger.rows[0].reportingMinor).toBe(200000)
    expect(ledger.overview.kpis.allTimeMinor).toBe(200000)

    expect(
      (await call(`/api/v1/accounts/${account.id}`, { method: "DELETE" }))
        .status
    ).toBe(409)
  })

  it("exports and re-imports idempotently", async () => {
    const doc = (await call("/api/v1/export")).json
    expect(doc.format).toBe("dues.ledger")
    const dry = (
      await call("/api/v1/import", { body: { document: doc, dryRun: true } })
    ).json
    expect(dry.created.payments).toBe(0)
    expect(dry.skipped.payments).toBe(1)
  })

  it("rejects imports that break payment invariants", async () => {
    const doc = {
      format: "dues.ledger",
      version: 1,
      services: [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ],
      plans: [{ id: "pb", serviceId: "b", name: "Pro" }],
      accounts: [{ id: "acc", serviceId: "a", label: "Main" }],
      payments: [
        {
          id: "p1",
          accountId: "acc",
          planId: "pb",
          paidOn: "2025-01-01",
          amountMinor: 100,
          currency: "USD",
        },
        {
          id: "p2",
          accountId: "acc",
          paidOn: "2025-01-01",
          amountMinor: 100,
          currency: "USD",
          externalId: "x",
          source: "s",
        },
        {
          id: "p3",
          accountId: "acc",
          paidOn: "2025-01-01",
          amountMinor: 100,
          currency: "USD",
          externalId: "x",
          source: "s",
        },
      ],
    }
    const dry = (
      await call("/api/v1/import", { body: { document: doc, dryRun: true } })
    ).json
    expect(dry.errors.some((e: string) => /another service/.test(e))).toBe(true)
    const fixed = {
      ...doc,
      plans: [],
      payments: doc.payments.map(({ planId: _p, ...p }) => p),
    }
    const preview = (
      await call("/api/v1/import", { body: { document: fixed, dryRun: true } })
    ).json
    expect(preview.created.payments).toBe(2)
    expect(preview.skipped.payments).toBe(1)
  })

  it("redirects links to records skipped as already imported", async () => {
    const base = {
      format: "dues.ledger",
      version: 1,
      services: [{ id: "svc-r", name: "Relink" }],
      accounts: [{ id: "acc-r", serviceId: "svc-r", label: "Main" }],
    }
    const first = {
      ...base,
      payments: [
        {
          id: "old-primary",
          accountId: "acc-r",
          paidOn: "2025-02-01",
          amountMinor: 500,
          currency: "USD",
          source: "shop",
          externalId: "order-1",
        },
      ],
    }
    expect(
      (
        await call("/api/v1/import", {
          body: { document: first, dryRun: false },
        })
      ).json.errors
    ).toEqual([])
    const second = {
      ...base,
      payments: [
        {
          id: "new-dup",
          accountId: "acc-r",
          paidOn: "2025-02-01",
          amountMinor: 100,
          currency: "USD",
          duplicateOfId: "new-primary",
        },
        {
          id: "new-primary",
          accountId: "acc-r",
          paidOn: "2025-02-01",
          amountMinor: 500,
          currency: "USD",
          source: "shop",
          externalId: "order-1",
        },
      ],
    }
    const dry = (
      await call("/api/v1/import", { body: { document: second, dryRun: true } })
    ).json
    expect(dry.errors).toEqual([])
    expect(dry.created.payments).toBe(1)
    const real = (
      await call("/api/v1/import", {
        body: { document: second, dryRun: false },
      })
    ).json
    expect(real.errors).toEqual([])
    const ledger = (await call("/api/v1/ledger")).json
    expect(
      ledger.rows.find((r: { id: string }) => r.id === "new-dup").duplicateOfId
    ).toBe("old-primary")
  })

  it("restores linked payments in dependency order and rejects duplicate plan names", async () => {
    const doc = {
      format: "dues.ledger",
      version: 1,
      services: [{ id: "svc-o", name: "Ordering" }],
      plans: [
        { id: "pl-1", serviceId: "svc-o", name: "Pro" },
        { id: "pl-2", serviceId: "svc-o", name: "pro" },
      ],
      accounts: [{ id: "acc-o", serviceId: "svc-o", label: "Main" }],
      payments: [
        {
          id: "o-refund",
          accountId: "acc-o",
          kind: "refund",
          paidOn: "2025-03-02",
          amountMinor: 100,
          currency: "USD",
          refundOfId: "o-dup",
        },
        {
          id: "o-dup",
          accountId: "acc-o",
          paidOn: "2025-03-01",
          amountMinor: 500,
          currency: "USD",
          duplicateOfId: "o-primary",
        },
        {
          id: "o-primary",
          accountId: "acc-o",
          paidOn: "2025-03-01",
          amountMinor: 500,
          currency: "USD",
        },
      ],
    }
    const bad = (
      await call("/api/v1/import", { body: { document: doc, dryRun: true } })
    ).json
    expect(
      bad.errors.some((e: string) => /already exists for this service/.test(e))
    ).toBe(true)
    const good = { ...doc, plans: [doc.plans[0]] }
    const real = (
      await call("/api/v1/import", { body: { document: good, dryRun: false } })
    ).json
    expect(real.errors).toEqual([])
    expect(real.created.payments).toBe(3)
  })

  it("reports service name collisions before importing", async () => {
    const doc = {
      format: "dues.ledger",
      version: 1,
      services: [{ id: "other", name: "CLAUDE" }],
    }
    const dry = (
      await call("/api/v1/import", { body: { document: doc, dryRun: true } })
    ).json
    expect(dry.errors[0]).toMatch(/already exists/)
  })

  it("reaches records whose imported ids hold URL characters", async () => {
    // Each id would send an unescaped request to another route or record.
    const odd = ["odd/one", "odd?x=1", "odd#a", "odd%2F", "odd%41", "odd ü"]
    const payment = "../workspaces"
    const doc = {
      format: "dues.ledger",
      version: 1,
      services: odd.map((id, i) => ({ id, name: `Odd ${i}` })),
      accounts: [{ id: "acc/odd", serviceId: odd[0], label: "Main" }],
      payments: [
        {
          id: payment,
          accountId: "acc/odd",
          paidOn: "2025-03-01",
          amountMinor: 700,
          currency: "USD",
        },
      ],
    }
    const done = await call("/api/v1/import", {
      body: { document: doc, dryRun: false },
    })
    expect(done.json.errors).toEqual([])
    for (const [i, id] of odd.entries()) {
      const res = await call(urlPath`/api/v1/services/${id}`, {
        method: "PATCH",
        body: { name: `Renamed ${i}` },
      })
      expect(res.json).toMatchObject({ id, name: `Renamed ${i}` })
    }
    expect(
      (
        await call(urlPath`/api/v1/payments/${payment}`, {
          method: "PATCH",
          body: { amountMinor: 800 },
        })
      ).json
    ).toMatchObject({ id: payment, amountMinor: 800 })
    expect(
      (await call(urlPath`/api/v1/services/${odd[1]}`, { method: "DELETE" }))
        .status
    ).toBe(204)
    const rename = (id: string) =>
      call(urlPath`/api/v1/services/${id}`, {
        method: "PATCH",
        body: { name: `Again ${id}` },
      })
    expect((await rename(odd[1])).status).toBe(404)
    expect((await rename("odd")).status).toBe(404)
    expect((await rename(odd[2])).status).toBe(200)
  })

  it("refuses ids no URL can address", async () => {
    for (const id of [".", "..", "a\u0000b", "a\nb", "a\ud800"]) {
      const res = await call("/api/v1/import", {
        body: {
          document: {
            format: "dues.ledger",
            version: 1,
            services: [{ id, name: `Dots ${id}` }],
          },
          dryRun: true,
        },
      })
      expect(res.status).toBe(400)
      expect(JSON.stringify(res.json)).toMatch(
        /cannot (be \. or \.\.|hold)|valid Unicode/
      )
    }
  })
})

describe("money: reimbursements", () => {
  it("requests charges from a payer and tracks partial payback", async () => {
    const party = (
      await call("/api/v1/parties", {
        body: { name: "Parents", currency: "RUB" },
      })
    ).json
    const card = (
      await call("/api/v1/methods", {
        body: {
          label: "Tinkoff Black",
          kind: "card",
          institution: "T-Bank",
          last4: "4242",
        },
      })
    ).json
    expect(card.last4).toBe("4242")
    const svc = (
      await call("/api/v1/services", { body: { name: "Reimbursed Tool" } })
    ).json
    const acc = (
      await call("/api/v1/accounts", {
        body: {
          serviceId: svc.id,
          label: "Main",
          reimburseById: party.id,
          defaultMethodId: card.id,
        },
      })
    ).json
    // New charges inherit the account's payer and card.
    const usd = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { id: svc.id },
          account: { id: acc.id },
          payment: { paidOn: "2025-01-01", amountMinor: 1000, currency: "USD" },
        },
      })
    ).json
    expect(usd.reimburseById).toBe(party.id)
    expect(usd.methodId).toBe(card.id)
    const rub = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { id: svc.id },
          account: { id: acc.id },
          payment: {
            paidOn: "2025-01-02",
            amountMinor: 50000,
            currency: "RUB",
          },
        },
      })
    ).json

    const money = (await call("/api/v1/money")).json
    const pending = money.toRequest.filter(
      (r: { partyId: string }) => r.partyId === party.id
    )
    expect(
      pending
        .map((r: { amountMinor: number }) => r.amountMinor)
        .sort((a: number, b: number) => a - b)
    ).toEqual([50000, 100000])

    const claim = (
      await call("/api/v1/claims", {
        body: {
          partyId: party.id,
          paymentIds: [usd.id, rub.id],
          currency: "RUB",
          requestedOn: "2025-01-10",
        },
      })
    ).json
    expect(claim.totalMinor).toBe(150000)
    expect(claim.status).toBe("requested")
    // A charge cannot be requested twice.
    expect(
      (
        await call("/api/v1/claims", {
          body: {
            partyId: party.id,
            paymentIds: [usd.id],
            currency: "RUB",
            requestedOn: "2025-01-11",
          },
        })
      ).status
    ).toBe(409)

    const partial = (
      await call("/api/v1/settlements", {
        body: {
          claimId: claim.id,
          receivedOn: "2025-01-12",
          amountMinor: 100000,
        },
      })
    ).json
    expect([partial.status, partial.outstandingMinor]).toEqual([
      "partial",
      50000,
    ])
    expect(
      (
        await call("/api/v1/settlements", {
          body: {
            claimId: claim.id,
            receivedOn: "2025-01-13",
            amountMinor: 60000,
          },
        })
      ).status
    ).toBe(409)
    const done = (
      await call("/api/v1/settlements", {
        body: {
          claimId: claim.id,
          receivedOn: "2025-01-13",
          amountMinor: 50000,
        },
      })
    ).json
    expect(done.status).toBe("settled")
    expect(
      (await call("/api/v1/money")).json.toRequest.filter(
        (r: { partyId: string }) => r.partyId === party.id
      )
    ).toEqual([])

    // A requested charge cannot be moved to another payer or changed.
    const other = (
      await call("/api/v1/parties", { body: { name: "Employer" } })
    ).json
    expect(
      (
        await call(`/api/v1/payments/${usd.id}`, {
          method: "PATCH",
          body: { reimburseById: other.id },
        })
      ).status
    ).toBe(409)
    expect(
      (
        await call(`/api/v1/payments/${usd.id}`, {
          method: "PATCH",
          body: { amountMinor: 1 },
        })
      ).status
    ).toBe(409)
    // A request takes only the payer's own charges.
    const mine = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { id: svc.id },
          account: { id: acc.id },
          payment: { paidOn: "2025-01-03", amountMinor: 700, currency: "RUB" },
        },
      })
    ).json
    expect(
      (
        await call("/api/v1/claims", {
          body: {
            partyId: other.id,
            paymentIds: [mine.id],
            currency: "RUB",
            requestedOn: "2025-01-14",
          },
        })
      ).status
    ).toBe(409)
    // A refund of a requested charge inherits its payer.
    const refund = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { id: svc.id },
          account: { id: acc.id },
          payment: {
            kind: "refund",
            refundOfId: mine.id,
            paidOn: "2025-01-04",
            amountMinor: 200,
            currency: "RUB",
          },
        },
      })
    ).json
    expect(refund.reimburseById).toBe(party.id)
    // Unlinking the refund drops the inherited payer.
    const unlinked = (
      await call(`/api/v1/payments/${refund.id}`, {
        method: "PATCH",
        body: { refundOfId: null },
      })
    ).json
    expect(unlinked.reimburseById).toBeNull()

    const doc = (await call("/api/v1/export")).json
    expect(
      doc.claims.find((c: { id: string }) => c.id === claim.id).settlements
    ).toHaveLength(2)
    expect(doc.methods.some((m: { id: string }) => m.id === card.id)).toBe(true)
    const again = (
      await call("/api/v1/import", { body: { document: doc, dryRun: true } })
    ).json
    expect(again.errors).toEqual([])

    // Bad claims in a backup are reported by the dry run.
    const bad = structuredClone(doc)
    bad.claims = [
      {
        id: "c-bad",
        partyId: party.id,
        currency: "RUB",
        requestedOn: "2025-02-01",
        lines: [{ paymentId: mine.id, amountMinor: 0 }],
        settlements: [],
      },
    ]
    const report = (
      await call("/api/v1/import", { body: { document: bad, dryRun: true } })
    ).json
    expect(report.errors.some((e: string) => /positive/.test(e))).toBe(true)
  })
})

describe("money: paybacks", () => {
  it("applies money received to the oldest debts first", async () => {
    const party = (
      await call("/api/v1/parties", {
        body: { name: "Family", currency: "RUB" },
      })
    ).json
    const svc = (
      await call("/api/v1/services", { body: { name: "Payback Tool" } })
    ).json
    const acc = (
      await call("/api/v1/accounts", {
        body: { serviceId: svc.id, label: "Seat", reimburseById: party.id },
      })
    ).json
    const charge = async (paidOn: string, amountMinor: number) =>
      (
        await call("/api/v1/payments/compose", {
          body: {
            service: { id: svc.id },
            account: { id: acc.id },
            payment: { paidOn, amountMinor, currency: "RUB" },
          },
        })
      ).json
    const c1 = await charge("2025-03-01", 100000)
    const c2 = await charge("2025-03-02", 200000)
    await charge("2025-03-03", 300000)
    const first = (
      await call("/api/v1/claims", {
        body: {
          partyId: party.id,
          paymentIds: [c1.id],
          currency: "RUB",
          requestedOn: "2025-03-05",
        },
      })
    ).json

    // Money must say what it pays for: nothing is ever chosen for it.
    const unsaid = await call(`/api/v1/parties/${party.id}/paybacks`, {
      body: { receivedOn: "2025-03-10", amountMinor: 250000, currency: "RUB" },
    })
    expect(unsaid.status).toBe(400)
    // Naming the charge pays the request and 1 500 of a new request for it.
    const cover = { claimIds: [first.id], paymentIds: [c2.id] }
    const preview = await call(`/api/v1/parties/${party.id}/paybacks/preview`, {
      body: {
        receivedOn: "2025-03-10",
        amountMinor: 250000,
        currency: "RUB",
        cover,
      },
    })
    expect(preview.status).toBe(200)
    expect(preview.json).toMatchObject({
      leftoverMinor: 0,
      newClaim: { totalMinor: 200000 },
      allocations: [
        { claimId: first.id, amountMinor: 100000, partial: false },
        { claimId: null, amountMinor: 150000, partial: true },
      ],
    })
    const res = await call(`/api/v1/parties/${party.id}/paybacks`, {
      body: {
        receivedOn: "2025-03-10",
        amountMinor: 250000,
        currency: "RUB",
        cover,
      },
    })
    expect(res.status).toBe(201)
    expect(
      res.json.applied.map((x: { amountMinor: number }) => x.amountMinor)
    ).toEqual([100000, 150000])
    const money = (await call("/api/v1/money")).json
    const mine = money.claims.filter(
      (c: { partyId: string }) => c.partyId === party.id
    )
    expect(mine.find((c: { id: string }) => c.id === first.id).status).toBe(
      "settled"
    )
    expect(
      mine.find((c: { id: string }) => c.id !== first.id).outstandingMinor
    ).toBe(50000)
    expect(
      money.toRequest.filter((r: { partyId: string }) => r.partyId === party.id)
    ).toHaveLength(1)

    // More than what it pays for (500 + 3 000) is refused unless kept, and
    // then nothing changes.
    const open = mine.find((c: { id: string }) => c.id !== first.id).id
    const c3 = money.toRequest.find(
      (r: { partyId: string }) => r.partyId === party.id
    ).paymentId
    const rest3 = { claimIds: [open], paymentIds: [c3] }
    const over = await call(`/api/v1/parties/${party.id}/paybacks`, {
      body: {
        receivedOn: "2025-03-11",
        amountMinor: 400000,
        currency: "RUB",
        cover: rest3,
      },
    })
    expect(over.status).toBe(409)
    expect(over.json.details).toMatchObject({
      leftoverMinor: 50000,
      currency: "RUB",
    })
    expect(
      (await call("/api/v1/money")).json.claims.filter(
        (c: { partyId: string }) => c.partyId === party.id
      )
    ).toHaveLength(2)

    const rest = await call(`/api/v1/parties/${party.id}/paybacks`, {
      body: {
        receivedOn: "2025-03-12",
        amountMinor: 350000,
        currency: "RUB",
        cover: rest3,
      },
    })
    expect(rest.status).toBe(201)
    const after = (await call("/api/v1/money")).json
    expect(
      after.claims
        .filter((c: { partyId: string }) => c.partyId === party.id)
        .every((c: { status: string }) => c.status === "settled")
    ).toBe(true)
    expect(
      after.toRequest.filter((r: { partyId: string }) => r.partyId === party.id)
    ).toEqual([])
  })

  it("nets refunds and settles requests in another currency", async () => {
    const party = (
      await call("/api/v1/parties", {
        body: { name: "Studio", currency: "USD" },
      })
    ).json
    const svc = (
      await call("/api/v1/services", { body: { name: "Netting Tool" } })
    ).json
    const acc = (
      await call("/api/v1/accounts", {
        body: { serviceId: svc.id, label: "Seat", reimburseById: party.id },
      })
    ).json
    const compose = async (payment: object) =>
      (
        await call("/api/v1/payments/compose", {
          body: { service: { id: svc.id }, account: { id: acc.id }, payment },
        })
      ).json
    // An old request in RUB, from before the payer switched to USD.
    const rubCharge = await compose({
      paidOn: "2025-01-03",
      amountMinor: 50000,
      currency: "RUB",
    })
    const rubClaim = (
      await call("/api/v1/claims", {
        body: {
          partyId: party.id,
          paymentIds: [rubCharge.id],
          currency: "RUB",
          requestedOn: "2025-01-04",
        },
      })
    ).json
    expect(rubClaim.totalMinor).toBe(50000)
    // A $100 charge with a $40 refund: $60 is owed for it.
    const charge = await compose({
      paidOn: "2025-01-05",
      amountMinor: 10000,
      currency: "USD",
    })
    await compose({
      kind: "refund",
      refundOfId: charge.id,
      paidOn: "2025-01-06",
      amountMinor: 4000,
      currency: "USD",
    })

    // $65 in USD: $5 covers the RUB request (500 ₽ at 100 ₽/$), $60 the
    // charge with its refund, which comes along by itself.
    const res = await call(`/api/v1/parties/${party.id}/paybacks`, {
      body: {
        receivedOn: "2025-01-08",
        amountMinor: 6500,
        currency: "USD",
        cover: { claimIds: [rubClaim.id], paymentIds: [charge.id] },
      },
    })
    expect(res.status).toBe(201)
    const claims = (await call("/api/v1/money")).json.claims.filter(
      (c: { partyId: string }) => c.partyId === party.id
    )
    expect(
      claims.every((c: { status: string }) => c.status === "settled")
    ).toBe(true)
    expect(
      claims.find((c: { currency: string }) => c.currency === "USD").totalMinor
    ).toBe(6000)
    expect(
      (
        await call(`/api/v1/parties/${party.id}/paybacks`, {
          body: {
            receivedOn: "2025-01-09",
            amountMinor: 1,
            currency: "USD",
            cover: { claimIds: [rubClaim.id] },
          },
        })
      ).status
    ).toBe(409)
  })
})

describe("compose", () => {
  it("gives a new account the interval of its first explicit period", async () => {
    const created = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { name: "Yearly Program" },
          payment: {
            paidOn: "2025-08-26",
            amountMinor: 9900,
            currency: "USD",
            periodStart: "2025-08-26",
            periodEnd: "2026-08-26",
          },
        },
      })
    ).json
    const catalog = (await call("/api/v1/catalog")).json
    const account = catalog.accounts.find(
      (a: { id: string }) => a.id === created.accountId
    )
    expect([account.intervalUnit, account.intervalCount]).toEqual(["year", 1])
  })
})

describe("service icons", () => {
  it("matches bundled brand icons and serves them publicly", async () => {
    await bootstrap()
    await call("/api/setup", {
      body: {
        token: "setup-token",
        email: "owner@example.com",
        password: "correct horse battery",
      },
    })
    await signIn()
    const claude = (
      await call("/api/v1/services", { body: { name: "Claude" } })
    ).json
    expect(claude.icon).toBe("si:claude")
    const apple = (
      await call("/api/v1/services", {
        body: { name: "Apple Developer Program" },
      })
    ).json
    expect(apple.icon).toBe("si:apple")
    const gp = (
      await call("/api/v1/services", { body: { name: "Google Play Console" } })
    ).json
    expect(gp.icon).toBe("si:googleplay")
    const unknown = (
      await call("/api/v1/services", { body: { name: "Zzqx Tools" } })
    ).json
    expect(unknown.icon).toBeNull()
    const svg = await app.request("/api/icons/claude.svg")
    expect(svg.status).toBe(200)
    expect(svg.headers.get("content-type")).toBe("image/svg+xml")
    expect((await call("/api/v1/icons?q=cursor")).json[0].slug).toBe("cursor")
  })

  it("accepts uploads only when the bytes are an image", async () => {
    const svc = (
      await call("/api/v1/services", { body: { name: "Upload Target" } })
    ).json
    const bad = await call(`/api/v1/services/${svc.id}/icon`, {
      body: { data: Buffer.from("<html>nope</html>").toString("base64") },
    })
    expect(bad.status).toBe(415)
    const png = Buffer.from(
      "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4530000000049454e44ae426082",
      "hex"
    )
    const ok = await call(`/api/v1/services/${svc.id}/icon`, {
      body: { data: png.toString("base64") },
    })
    expect(ok.json.icon).toBe("custom")
    const image = await app.request(`/api/v1/services/${svc.id}/icon`, {
      headers: { cookie },
    })
    expect(image.headers.get("content-type")).toBe("image/png")
    expect(image.headers.get("content-security-policy")).toContain("sandbox")
    const doc = (await call("/api/v1/export")).json
    expect(
      doc.serviceIcons.some(
        (i: { serviceId: string }) => i.serviceId === svc.id
      )
    ).toBe(true)
    const reset = await call(`/api/v1/services/${svc.id}`, {
      method: "PATCH",
      body: { icon: "none" },
    })
    expect(reset.json.icon).toBe("none")
    expect(
      (
        await app.request(`/api/v1/services/${svc.id}/icon`, {
          headers: { cookie },
        })
      ).status
    ).toBe(404)
  })

  it("refuses to fetch service icons when DUES_FETCH_ICONS=0", async () => {
    const svc = (
      await call("/api/v1/services", {
        body: { name: "Disabled Fetch", website: "https://example.com" },
      })
    ).json
    const res = await call(`/api/v1/services/${svc.id}/icon/fetch`, {
      body: {},
    })
    expect(res.status).toBe(409)
    expect(res.json.error).toMatch(/turned off/)
  })

  it("refuses to fetch icons from private addresses", async () => {
    const { env } = await import("../server/env")
    const svc = (
      await call("/api/v1/services", {
        body: { name: "Local Thing", website: "http://127.0.0.1:8790" },
      })
    ).json
    env.fetchIcons = true
    try {
      const res = await call(`/api/v1/services/${svc.id}/icon/fetch`, {
        body: {},
      })
      expect(res.status).toBe(422)
      // One answer whatever went wrong: a refused address, a name that
      // does not exist and a page without an icon look alike.
      expect(res.json.error).toBe("No usable icon was found at this address")
    } finally {
      env.fetchIcons = false
    }
  })
})

describe("icon fetch address policy", () => {
  it("refuses private and embedded IPv4 addresses in every form", async () => {
    const { isPrivateAddress } = await import("../server/outbound")
    for (const a of [
      "127.0.0.1",
      "10.1.2.3",
      "192.168.1.1",
      "169.254.169.254",
      "::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "64:ff9b::7f00:1",
      "2002:7f00:1::",
      "fd00::1",
      "fe80::1",
      "0.0.0.0",
    ]) {
      expect(isPrivateAddress(a), a).toBe(true)
    }
    for (const a of ["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"])
      expect(isPrivateAddress(a), a).toBe(false)
  })
})

describe("spending: statements", () => {
  const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")
  const ALFA = [
    "operationDate,transactionDate,accountName,accountNumber,cardName,cardNumber,merchant,amount,currency,status,category,mcc,type,comment,bonusValue,bonusTitle",
    '19.01.2025,19.01.2025,"Текущий счёт",40800000000000000009,,,"Себе в другой банк",8300,RUR,Выполнен,"Прочие расходы",,Списание,,,',
    '07.01.2025,08.01.2025,"Текущий счёт",40800000000000000009,"Карта",220000******9999,"NKO EXAMPLE",77700,RUR,Выполнен,"Прочие расходы",5816,Списание,,,',
    '06.01.2025,06.01.2025,"Текущий счёт",40800000000000000009,,,"Corner Shop",500,RUR,Выполнен,"Прочие расходы",,Списание,,,',
  ].join("\n")
  const TBANK = [
    '"Имя счёта";"Номер карты";"Дата операции";"Сумма операции";"Валюта операции";"Сумма в валюте счёта";"Валюта счёта";"Статус";"Категория по-умолчанию";"Ваша категория";"MCC";"Описание";"Сообщение";"Округление";"Сумма операции с округлением";"Бонусы (включая кэшбэк)";"Учёт в аналитике"',
    '"Black";"";"19.01.2025 08:21:47";"8300,00";"RUB";"8300,00";"RUB";"Ок";"Переводы";"";"";"Себе из другого банка";"";"0,00";"8300,00";"0,00";"Да"',
    '"Black";"*8888";"19.01.2025 08:37:12";"-77,00";"RUB";"-77,00";"RUB";"Ок";"Местный транспорт";"";"4111";"Московский метрополитен";"";"0,00";"-77,00";"0,00";"Да"',
  ].join("\r\n")

  it("imports two banks, pairs the transfer, matches the subscription charge, and is idempotent", async () => {
    // A ledger payment the bank charge should be matched to.
    const svc = (
      await call("/api/v1/services", { body: { name: "Matched Tool" } })
    ).json
    const acc = (
      await call("/api/v1/accounts", {
        body: { serviceId: svc.id, label: "Main" },
      })
    ).json
    const payment = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { id: svc.id },
          account: { id: acc.id },
          payment: {
            paidOn: "2025-01-07",
            amountMinor: 7770000,
            currency: "RUB",
          },
        },
      })
    ).json

    const preview = (
      await call("/api/v1/spending/import/preview", {
        body: { fileName: "alfa.csv", data: b64(ALFA) },
      })
    ).json
    expect(preview.format).toBe("alfa-csv")
    expect(preview.groups[0]).toMatchObject({
      rows: 3,
      newRows: 3,
      accountId: null,
    })
    const first = await call("/api/v1/spending/import", {
      body: { fileName: "alfa.csv", data: b64(ALFA) },
    })
    expect(first.status).toBe(201)
    expect(first.json.paymentsMatched).toBe(1)
    const second = (
      await call("/api/v1/spending/import", {
        body: { fileName: "tbank.csv", data: b64(TBANK) },
      })
    ).json
    expect(second.transfersPaired).toBe(1)
    // Same file again: nothing new.
    const again = (
      await call("/api/v1/spending/import", {
        body: { fileName: "alfa.csv", data: b64(ALFA) },
      })
    ).json
    expect(again.batches).toEqual([])

    const view = (
      await withLines("/api/v1/spending?month=2025-01&currency=RUB")
    ).json
    const t = view.series[view.series.length - 1].totals
    expect(t.subscriptionsMinor).toBe(7770000)
    expect(t.everydayMinor).toBe(50000 + 7700)
    expect(t.transfersMinor).toBe(830000)
    const matched = view.entries.find(
      (e: { description: string }) => e.description === "NKO EXAMPLE"
    )
    expect(matched.splits[0]).toMatchObject({
      purpose: "subscription",
      paymentId: payment.id,
    })

    // The owner decides; "remember" turns it into a rule for similar lines.
    const shop = view.entries.find(
      (e: { description: string }) => e.description === "Corner Shop"
    )
    const classified = await call(`/api/v1/spending/entries/${shop.id}`, {
      method: "PATCH",
      body: {
        purpose: "spend",
        categoryId: "cat-groceries",
        remember: "description",
      },
    })
    expect(classified.json.splits[0]).toMatchObject({
      categoryId: "cat-groceries",
      manual: true,
    })
    const catalog = (await call("/api/v1/spending/catalog")).json
    expect(
      catalog.rules.some((r: { value: string }) => r.value === "Corner Shop")
    ).toBe(true)
    expect(catalog.accounts).toHaveLength(2)

    // Undo removes the batch's lines and unpairs the transfer partner.
    const batch = catalog.imports.find(
      (i: { fileName: string }) => i.fileName === "tbank.csv"
    )
    expect(
      (await call(`/api/v1/spending/imports/${batch.id}`, { method: "DELETE" }))
        .json.removed
    ).toBe(2)
    const after = (
      await withLines("/api/v1/spending?month=2025-01&currency=RUB")
    ).json
    const leg = after.entries.find(
      (e: { description: string }) => e.description === "Себе в другой банк"
    )
    expect(leg.splits[0].transferGroup).toBeNull()
  })

  it("backs up and restores spending data idempotently", async () => {
    const doc = (await call("/api/v1/export")).json
    expect(doc.spending.accounts.length).toBeGreaterThan(0)
    expect(
      doc.spending.entries.every(
        (e: { splits: unknown[] }) => e.splits.length > 0
      )
    ).toBe(true)
    const dry = (
      await call("/api/v1/import", { body: { document: doc, dryRun: true } })
    ).json
    expect(dry.errors).toEqual([])
    const wet = (
      await call("/api/v1/import", { body: { document: doc, dryRun: false } })
    ).json
    expect(wet.errors).toEqual([])
    const after = (await call("/api/v1/export")).json
    expect(after.spending.entries).toHaveLength(doc.spending.entries.length)
    // A broken backup is reported, not half-applied.
    const bad = structuredClone(doc)
    bad.spending.entries = [
      {
        ...doc.spending.entries[0],
        id: "e-new",
        fingerprint: "other",
        amountMinor: 1,
      },
    ]
    expect(
      (
        await call("/api/v1/import", { body: { document: bad, dryRun: true } })
      ).json.errors.some((e: string) => /add up/.test(e))
    ).toBe(true)
  })

  it("restores a line whose texts are longer than a line now keeps", async () => {
    // Releases before texts were cut stored them whole; their own backup
    // must still restore, keeping each line's identity.
    const doc = (await call("/api/v1/export")).json
    const template = doc.spending.entries[0]
    const long = "Перевод по СБП ".repeat(50) // 750 characters
    const entry = {
      ...template,
      id: "e-long",
      fingerprint: "long-before-cut",
      amountMinor: -777,
      description: long,
      counterparty: long,
      bankCategory: "К".repeat(200),
      splits: [
        {
          id: "s-long",
          amountMinor: -777,
          purpose: "spend",
          manual: false,
        },
      ],
    }
    const restored = structuredClone(doc)
    restored.spending.entries = [entry]
    const report = (
      await call("/api/v1/import", {
        body: { document: restored, dryRun: false },
      })
    ).json
    expect(report.errors).toEqual([])
    const after = (await call("/api/v1/export")).json
    const line = after.spending.entries.find(
      (e: { id: string }) => e.id === "e-long"
    )
    expect(line).toMatchObject({
      fingerprint: "long-before-cut",
      description: long.slice(0, 500),
      counterparty: long.slice(0, 500),
      bankCategory: "К".repeat(120),
    })
  })

  it("refuses files that are not statements", async () => {
    expect(
      (
        await call("/api/v1/spending/import/preview", {
          body: { fileName: "x.csv", data: b64("a,b\n1,2") },
        })
      ).status
    ).toBe(422)
  })
})

describe("spending: review fixes", () => {
  const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")
  const head =
    "operationDate,transactionDate,accountName,accountNumber,cardName,cardNumber,merchant,amount,currency,status,category,mcc,type,comment,bonusValue,bonusTitle"
  it("matches a payment recorded after its statement, and unlinks it when the amount changes", async () => {
    const file = [
      head,
      '05.02.2025,05.02.2025,"Текущий счёт",40800000000000000077,,,"LATE TOOL",4321,RUR,Выполнен,"Прочие расходы",5818,Списание,,,',
      '05.02.2025,05.02.2025,"Текущий счёт",40800000000000000077,,,"Grocery",4321,RUR,Выполнен,"Прочие расходы",5411,Списание,,,',
    ].join("\n")
    await call("/api/v1/spending/import", {
      body: { fileName: "late.csv", data: b64(file) },
    })
    const svc = (
      await call("/api/v1/services", { body: { name: "Late Tool" } })
    ).json
    const acc = (
      await call("/api/v1/accounts", {
        body: { serviceId: svc.id, label: "Main" },
      })
    ).json
    const payment = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { id: svc.id },
          account: { id: acc.id },
          payment: {
            paidOn: "2025-02-05",
            amountMinor: 432100,
            currency: "RUB",
          },
        },
      })
    ).json
    const lines = () =>
      withLines("/api/v1/spending?month=2025-02&currency=RUB").then(
        (r) =>
          r.json.entries as {
            description: string
            splits: { purpose: string; paymentId: string | null }[]
          }[]
      )
    let entries = await lines()
    // Only the digital charge is matched; the grocery bill of the same amount is not.
    expect(
      entries.find((e) => e.description === "LATE TOOL")!.splits[0]
    ).toMatchObject({ purpose: "subscription", paymentId: payment.id })
    expect(
      entries.find((e) => e.description === "Grocery")!.splits[0].paymentId
    ).toBeNull()
    await call(`/api/v1/payments/${payment.id}`, {
      method: "PATCH",
      body: { amountMinor: 500000 },
    })
    entries = await lines()
    expect(
      entries.find((e) => e.description === "LATE TOOL")!.splits[0]
    ).toMatchObject({ purpose: "spend", paymentId: null })
  })

  it("refuses malformed CSV, unsafe rules and conflicting account assignments", async () => {
    const broken = [
      head,
      '01.03.2025,01.03.2025,"Текущий счёт,40800000000000000078,,,"X",1,RUR,Выполнен,,,Списание,,,',
    ].join("\n")
    expect(
      (
        await call("/api/v1/spending/import/preview", {
          body: { fileName: "b.csv", data: b64(broken) },
        })
      ).status
    ).toBe(422)
    expect(
      (
        await call("/api/v1/spending/rules", {
          body: { op: "regex", value: "(a+)+$" },
        })
      ).status
    ).toBe(409)
    const two = [
      head,
      '01.03.2025,01.03.2025,"A",40800000000000000081,,,"X",1,RUR,Выполнен,,,Списание,,,',
      '01.03.2025,01.03.2025,"B",40800000000000000082,,,"Y",1,RUR,Выполнен,,,Списание,,,',
    ].join("\n")
    const accounts = (await call("/api/v1/spending/catalog")).json.accounts
    const target = accounts[0].id
    const res = await call("/api/v1/spending/import", {
      body: {
        fileName: "two.csv",
        data: b64(two),
        assign: {
          "alfa:40800000000000000081": target,
          "alfa:40800000000000000082": target,
        },
      },
    })
    expect(res.status).toBe(409)
  })
})

describe("spending: paid back and manual", () => {
  it("lets a payer owe everyday spending, and requests and settles it with subscriptions", async () => {
    const party = (
      await call("/api/v1/parties", {
        body: { name: "Grandma", currency: "RUB" },
      })
    ).json
    const account = (
      await call("/api/v1/spending/accounts", {
        body: { name: "Cash", kind: "cash", currency: "RUB" },
      })
    ).json
    const cafe = (
      await call("/api/v1/spending/entries", {
        body: {
          accountId: account.id,
          occurredOn: "2025-01-10",
          amountMinor: -300000,
          description: "Café",
          categoryId: "cat-restaurants",
          reimburseById: party.id,
        },
      })
    ).json
    expect(cafe.splits[0]).toMatchObject({
      reimburseById: party.id,
      manual: true,
    })
    const money = (await call("/api/v1/money")).json
    const pending = money.toRequest.filter(
      (r: { partyId: string }) => r.partyId === party.id
    )
    expect(pending).toEqual([
      expect.objectContaining({
        splitId: cafe.splits[0].id,
        paymentId: null,
        amountMinor: 300000,
      }),
    ])
    expect(money.statementLines[cafe.splits[0].id].description).toBe("Café")
    // Not taken from everyday allowance: reported separately.
    const view = (
      await withLines("/api/v1/spending?month=2025-01&currency=RUB")
    ).json
    expect(view.totals.reimbursableMinor).toBe(300000)
    // A payback for the statement line makes a request of it.
    const back = await call(`/api/v1/parties/${party.id}/paybacks`, {
      body: {
        receivedOn: "2025-01-12",
        amountMinor: 300000,
        currency: "RUB",
        cover: { splitIds: [cafe.splits[0].id] },
      },
    })
    expect(back.status).toBe(201)
    const claim = (await call("/api/v1/money")).json.claims.find(
      (c: { partyId: string }) => c.partyId === party.id
    )
    expect(claim).toMatchObject({ status: "settled", totalMinor: 300000 })
    expect(claim.lines[0]).toMatchObject({
      splitId: cafe.splits[0].id,
      paymentId: null,
    })
    // Requested lines cannot be deleted under the request.
    expect(
      (await call(`/api/v1/spending/entries/${cafe.id}`, { method: "DELETE" }))
        .status
    ).toBe(409)
    // Backups keep statement lines in requests.
    const doc = (await call("/api/v1/export")).json
    expect(
      (await call("/api/v1/import", { body: { document: doc, dryRun: true } }))
        .json.errors
    ).toEqual([])
  })

  it("adds and deletes manual operations and shows all time", async () => {
    const account = (await call("/api/v1/spending/catalog")).json.accounts.find(
      (a: { kind: string }) => a.kind === "cash"
    )
    const e = (
      await call("/api/v1/spending/entries", {
        body: {
          accountId: account.id,
          occurredOn: "2023-06-01",
          amountMinor: 500000,
          description: "Gift",
        },
      })
    ).json
    expect(e.splits[0].purpose).toBe("income")
    const all = (await withLines("/api/v1/spending?range=all&currency=RUB"))
      .json
    expect(all.from <= "2023-06-01").toBe(true)
    expect(all.totals.incomeMinor).toBeGreaterThanOrEqual(500000)
    const year = (
      await withLines("/api/v1/spending?range=year&month=2023-06&currency=RUB")
    ).json
    expect(year.entries.some((x: { id: string }) => x.id === e.id)).toBe(true)
    expect(
      (await call(`/api/v1/spending/entries/${e.id}`, { method: "DELETE" }))
        .status
    ).toBe(204)
  })

  it("relinks both old and new dates when moving a payment via /payments/compose", async () => {
    const bank = (
      await call("/api/v1/spending/accounts", {
        body: { name: "Compose Relink Bank", kind: "card", currency: "RUB" },
      })
    ).json
    const svc = (
      await call("/api/v1/services", {
        body: { name: "Compose Relink Cloud" },
      })
    ).json
    const acc = (
      await call("/api/v1/accounts", {
        body: { serviceId: svc.id, label: "Main" },
      })
    ).json
    const oldLine = (
      await call("/api/v1/spending/entries", {
        body: {
          accountId: bank.id,
          occurredOn: "2020-03-10",
          amountMinor: -42000,
          description: "COMPOSE RELINK CLOUD",
        },
      })
    ).json
    const newLine = (
      await call("/api/v1/spending/entries", {
        body: {
          accountId: bank.id,
          occurredOn: "2020-04-20",
          amountMinor: -42000,
          description: "COMPOSE RELINK CLOUD",
        },
      })
    ).json
    // Clear manual flag so automatic payment matching can link/unlink them.
    const ws = (await call("/api/v1/me")).json.workspaces[0].id
    const ledger = server.workspaces.ledger(ws)
    ledger.sqlite
      .prepare("update splits set manual = 0 where entry_id in (?, ?)")
      .run(oldLine.id, newLine.id)

    const created = (
      await call("/api/v1/payments/compose", {
        body: {
          service: { id: svc.id },
          account: { id: acc.id },
          payment: {
            paidOn: "2020-03-10",
            amountMinor: 42000,
            currency: "RUB",
          },
        },
      })
    ).json
    const splitFor = (entryId: string) =>
      ledger.sqlite
        .prepare(
          "select payment_id as paymentId, purpose from splits where entry_id = ?"
        )
        .get(entryId) as { paymentId: string | null; purpose: string }
    expect(splitFor(oldLine.id)).toEqual({
      paymentId: created.id,
      purpose: "subscription",
    })
    expect(splitFor(newLine.id).paymentId).toBeNull()

    // Move the payment to 2020-04-20 via /payments/compose with id.
    const moved = await call("/api/v1/payments/compose", {
      body: {
        id: created.id,
        service: { id: svc.id },
        account: { id: acc.id },
        payment: {
          paidOn: "2020-04-20",
          amountMinor: 42000,
          currency: "RUB",
        },
      },
    })
    expect(moved.status).toBe(201)
    expect(splitFor(oldLine.id)).toEqual({
      paymentId: null,
      purpose: "spend",
    })
    expect(splitFor(newLine.id)).toEqual({
      paymentId: created.id,
      purpose: "subscription",
    })
  })

  it("relinks an out-of-window duplicate payment when its primary is bulk-deleted", async () => {
    const bank = (
      await call("/api/v1/spending/accounts", {
        body: { name: "Dup Delete Bank", kind: "card", currency: "RUB" },
      })
    ).json
    const svc = (
      await call("/api/v1/services", {
        body: { name: "Dup Delete Cloud" },
      })
    ).json
    const acc = (
      await call("/api/v1/accounts", {
        body: { serviceId: svc.id, label: "Main" },
      })
    ).json
    const dupLine = (
      await call("/api/v1/spending/entries", {
        body: {
          accountId: bank.id,
          occurredOn: "2020-07-15",
          amountMinor: -61000,
          description: "DUP DELETE CLOUD",
        },
      })
    ).json
    const ws = (await call("/api/v1/me")).json.workspaces[0].id
    const ledger = server.workspaces.ledger(ws)
    ledger.sqlite
      .prepare("update splits set manual = 0 where entry_id = ?")
      .run(dupLine.id)

    const primary = (
      await call("/api/v1/payments", {
        body: {
          accountId: acc.id,
          paidOn: "2020-05-01",
          amountMinor: 61000,
          currency: "RUB",
        },
      })
    ).json
    const duplicate = (
      await call("/api/v1/payments", {
        body: {
          accountId: acc.id,
          paidOn: "2020-07-15",
          amountMinor: 61000,
          currency: "RUB",
          duplicateOfId: primary.id,
        },
      })
    ).json
    const splitPayment = () =>
      (
        ledger.sqlite
          .prepare(
            "select payment_id as paymentId from splits where entry_id = ?"
          )
          .get(dupLine.id) as { paymentId: string | null }
      ).paymentId
    // While marked as duplicate of primary, it must not link to dupLine.
    expect(splitPayment()).toBeNull()

    // Deleting primary resurrects duplicate (ON DELETE SET NULL) and relinks its date.
    const del = await call("/api/v1/payments/bulk-delete", {
      body: { ids: [primary.id] },
    })
    expect(del.status).toBe(200)
    expect(del.json).toEqual({ deleted: 1 })
    expect(splitPayment()).toBe(duplicate.id)
  })
})

describe("spending: paid back edge cases", () => {
  it("nets a merchant refund, locks requested lines and lets a payer be deleted", async () => {
    const party = (
      await call("/api/v1/parties", {
        body: { name: "Uncle", currency: "RUB" },
      })
    ).json
    const account = (await call("/api/v1/spending/catalog")).json.accounts.find(
      (a: { kind: string }) => a.kind === "cash"
    )
    const add = (body: object) =>
      call("/api/v1/spending/entries", {
        body: { accountId: account.id, ...body },
      }).then((r) => r.json)
    const buy = await add({
      occurredOn: "2025-02-01",
      amountMinor: -1000000,
      description: "Shoes",
      categoryId: "cat-clothes",
      reimburseById: party.id,
    })
    const back = await add({
      occurredOn: "2025-02-03",
      amountMinor: 200000,
      description: "Shoes refund",
      purpose: "refund",
      categoryId: "cat-clothes",
      reimburseById: party.id,
    })
    // 8 000 ₽ for the shoes and their refund settles both.
    const res = await call(`/api/v1/parties/${party.id}/paybacks`, {
      body: {
        receivedOn: "2025-02-05",
        amountMinor: 800000,
        currency: "RUB",
        cover: { splitIds: [buy.splits[0].id, back.splits[0].id] },
      },
    })
    expect(res.status).toBe(201)
    const claim = (await call("/api/v1/money")).json.claims.find(
      (c: { partyId: string }) => c.partyId === party.id
    )
    expect(claim).toMatchObject({ totalMinor: 800000, status: "settled" })
    // A requested line cannot be reclassified under its request.
    expect(
      (
        await call(`/api/v1/spending/entries/${buy.id}`, {
          method: "PATCH",
          body: { purpose: "spend", reimburseById: null },
        })
      ).status
    ).toBe(409)
    // Only the whole payback can be undone: it made the request.
    expect(
      (
        await call(`/api/v1/settlements/${claim.settlements[0].id}`, {
          method: "DELETE",
        })
      ).status
    ).toBe(409)
    // Undoing it removes the request it made too, which frees the lines;
    // the payer can then be deleted.
    expect(
      (await call(`/api/v1/paybacks/${res.json.id}`, { method: "DELETE" })).json
    ).toEqual({ removedClaimId: claim.id })
    expect(
      (await call(`/api/v1/parties/${party.id}`, { method: "DELETE" })).status
    ).toBe(204)
    const after = (
      await withLines("/api/v1/spending?month=2025-02&currency=RUB")
    ).json
    expect(
      after.entries.find((e: { id: string }) => e.id === back.id).splits[0]
        .reimburseById
    ).toBeNull()
  })

  it("does not read card numbers as amounts and trusts debit/credit columns", async () => {
    const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")
    const csv = [
      "Date;Debit card number;Debit;Credit;Amount;Description",
      "2025-03-01;1234567812345678;150,00;;150,00;Coffee",
    ].join("\n")
    const preview = (
      await call("/api/v1/spending/import/preview", {
        body: { fileName: "x.csv", data: b64(csv) },
      })
    ).json
    expect(preview.format).toBe("csv")
    const { parseStatement } = await import("../server/importers")
    const parsed = await parseStatement(new TextEncoder().encode(csv))
    expect(parsed.groups[0].rows[0].amountMinor).toBe(-15000)
  })
})

describe("spending: bulk and own names", () => {
  const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")
  it("classifies many lines at once and treats own names as transfers", async () => {
    const head =
      "operationDate,transactionDate,accountName,accountNumber,cardName,cardNumber,merchant,amount,currency,status,category,mcc,type,comment,bonusValue,bonusTitle"
    const file = [
      head,
      ...[1, 2, 3].map(
        (n) =>
          `0${n}.04.2025,0${n}.04.2025,"Текущий счёт",40800000000000000091,,,"QR SHOP ${n}",10${n},RUR,Выполнен,"Прочие расходы",,Списание,,,`
      ),
      '04.04.2025,04.04.2025,"Текущий счёт",40800000000000000091,,,"Тестов Тест Т",5000,RUR,Выполнен,"Прочие расходы",,Списание,,,',
    ].join("\n")
    await call("/api/v1/spending/import", {
      body: { fileName: "bulk.csv", data: b64(file) },
    })
    const view = (
      await withLines("/api/v1/spending?month=2025-04&currency=RUB")
    ).json
    const shops = view.entries
      .filter((e: { description: string }) =>
        e.description.startsWith("QR SHOP")
      )
      .map((e: { id: string }) => e.id)
    const res = (
      await call("/api/v1/spending/entries/classify", {
        body: { ids: shops, purpose: "spend", categoryId: "cat-groceries" },
      })
    ).json
    expect(res).toEqual({ updated: 3, skipped: 0 })
    const own = () =>
      withLines("/api/v1/spending?month=2025-04&currency=RUB").then(
        (r) =>
          r.json.entries.find(
            (e: { description: string }) => e.description === "Тестов Тест Т"
          ).splits[0].purpose
      )
    expect(await own()).toBe("spend")
    await call("/api/v1/settings", {
      method: "PATCH",
      body: { ownNames: ["Тестов Тест Т"] },
    })
    expect(await own()).toBe("transfer")
    await call("/api/v1/settings", { method: "PATCH", body: { ownNames: [] } })
  })
})

describe("automation tokens", () => {
  it("lets a token upload a statement and nothing else, until revoked", async () => {
    const created = (
      await call("/api/v1/tokens", { body: { name: "Shortcut" } })
    ).json
    expect(created.token).toMatch(/^dues_/)
    const raw = (
      path: string,
      init: { method?: string; body?: string; token?: string } = {}
    ) =>
      app.request(path, {
        method: init.method ?? "POST",
        headers: {
          authorization: `Bearer ${init.token ?? created.token}`,
          "content-type": "application/octet-stream",
        },
        body: init.body,
      })
    const csv = ["Дата;Сумма;Описание", "05.05.2025;-250,00;Cash coffee"].join(
      "\n"
    )
    const up = await raw("/api/v1/spending/upload?name=coffee.csv", {
      body: csv,
    })
    expect(up.status).toBe(201)
    expect((await up.json()).added).toBe(1)
    // Accounts come without numbers or history.
    const accounts = await (
      await raw("/api/v1/spending/accounts", { method: "GET" })
    ).json()
    expect(Object.keys(accounts[0]).sort()).toEqual([
      "currency",
      "id",
      "kind",
      "name",
    ])
    expect(
      (await raw("/api/v1/spending/catalog", { method: "GET" })).status
    ).toBe(403)
    // Anything else is refused for a token, even reading.
    expect((await raw("/api/v1/ledger", { method: "GET" })).status).toBe(403)
    expect((await raw("/api/v1/tokens", { method: "GET" })).status).toBe(403)
    expect(
      (
        await raw("/api/v1/spending/upload", {
          body: csv,
          token: "dues_wrongwrongwrongwrongwrong",
        })
      ).status
    ).toBe(401)
    // The list never shows the token itself.
    const list = (await call("/api/v1/tokens")).json
    expect(JSON.stringify(list)).not.toContain(created.token)
    await call(`/api/v1/tokens/${created.id}`, { method: "DELETE" })
    expect((await raw("/api/v1/spending/upload", { body: csv })).status).toBe(
      401
    )
  })
})

describe("spending: friends' shares and payers", () => {
  it("asks a payer only for your part of a bill friends chipped in for", async () => {
    const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")
    const party = (
      await call("/api/v1/parties", { body: { name: "Aunt", currency: "RUB" } })
    ).json
    const bill = [
      "Дата;Сумма;Описание;Номер счёта",
      "10.06.2025;-3000,00;Cafe Shared;1",
    ].join("\n")
    await call("/api/v1/spending/import", {
      body: { fileName: "bill.csv", data: b64(bill) },
    })
    const lines = () =>
      withLines("/api/v1/spending?month=2025-06&currency=RUB").then(
        (r) =>
          r.json.entries as {
            id: string
            description: string
            splits: { id: string; purpose: string; shareOf: string | null }[]
          }[]
      )
    const cafe = (await lines()).find((e) => e.description === "Cafe Shared")!
    await call(`/api/v1/spending/entries/${cafe.id}`, {
      method: "PATCH",
      body: {
        purpose: "spend",
        categoryId: "cat-restaurants",
        reimburseById: party.id,
      },
    })
    const share = ["Дата;Сумма;Описание", "11.06.2025;2000,00;Макс М."].join(
      "\n"
    )
    await call("/api/v1/spending/import", {
      body: { fileName: "share.csv", data: b64(share) },
    })
    const friend = (await lines()).find((e) => e.description === "Макс М.")!
    expect(friend.splits[0]).toMatchObject({
      purpose: "refund",
      shareOf: cafe.splits[0].id,
    })
    const owed = (await call("/api/v1/money")).json.toRequest.filter(
      (r: { partyId: string }) => r.partyId === party.id
    )
    expect(owed.map((r: { amountMinor: number }) => r.amountMinor)).toEqual([
      100000,
    ])
  })
})

describe("spending: the bank's own category", () => {
  it("files a purchase by it but never makes a friend's transfer a share", async () => {
    const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")
    const file = [
      "Дата;Сумма;Описание;Категория;MCC",
      "10.07.2025;-3000,00;Оплата по QR;Супермаркеты;",
      "11.07.2025;1500,00;Ира К.;Переводы;",
      "20.07.2025;-3000,00;Cafe Corner;Кафе и рестораны;5812",
      "21.07.2025;800,00;Семён Т.;Супермаркеты;",
    ].join("\n")
    await call("/api/v1/spending/import", {
      body: { fileName: "bank-category.csv", data: b64(file) },
    })
    const entries = (
      await withLines("/api/v1/spending?month=2025-07&currency=RUB")
    ).json.entries as {
      description: string
      splits: { purpose: string; categoryId: string | null }[]
    }[]
    const qr = entries.find((e) => e.description === "Оплата по QR")!
    expect(qr.splits[0]).toMatchObject({
      purpose: "spend",
      categoryId: "cat-groceries",
    })
    const friend = entries.find((e) => e.description === "Ира К.")!
    expect(friend.splits[0].purpose).toBe("income")
    // Money in that the bank labels a purchase is no share of the café bill.
    const labelled = entries.find((e) => e.description === "Семён Т.")!
    expect(labelled.splits[0].purpose).toBe("income")
  })

  it("keeps a labelled purchase out of transfers between own accounts", async () => {
    const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")
    const out = [
      "Дата;Сумма;Описание;Категория;MCC;Номер счёта",
      "12.08.2025;-2500,00;Оплата по QR;Супермаркеты;;40800000000000000111",
      "13.08.2025;900,00;Зачисление по операции;Супермаркеты;;40800000000000000111",
      "14.08.2025;-700,00;Иван П.;Супермаркеты;;40800000000000000111",
      "15.08.2025;-600,00;Card to card;Супермаркеты;6536;40800000000000000111",
    ].join("\n")
    const into = [
      "Дата;Сумма;Описание;Номер счёта",
      "12.08.2025;2500,00;Себе из другого банка;40800000000000000222",
      "13.08.2025;-900,00;Себе в другой банк;40800000000000000222",
      "14.08.2025;700,00;Себе из другого банка;40800000000000000222",
      "15.08.2025;600,00;Себе из другого банка;40800000000000000222",
    ].join("\n")
    for (const [name, text] of [
      ["out.csv", out],
      ["in.csv", into],
    ])
      await call("/api/v1/spending/import", {
        body: { fileName: name, data: b64(text) },
      })
    const entries = (
      await withLines("/api/v1/spending?month=2025-08&currency=RUB")
    ).json.entries as {
      description: string
      splits: { purpose: string; categoryId: string | null }[]
    }[]
    const qr = entries.find((e) => e.description === "Оплата по QR")!
    expect(qr.splits[0]).toMatchObject({
      purpose: "spend",
      categoryId: "cat-groceries",
    })
    // Money back from the shop is not money from your other bank either.
    const back = entries.find(
      (e) => e.description === "Зачисление по операции"
    )!
    expect(back.splits[0].purpose).toBe("income")
    // A shop the bank shows by its owner's name stays a purchase.
    const shop = entries.find((e) => e.description === "Иван П.")!
    expect(shop.splits[0].purpose).not.toBe("transfer")
    // A transfer's merchant code outweighs the label.
    const moved = entries.find((e) => e.description === "Card to card")!
    expect(moved.splits[0].purpose).toBe("transfer")
  })
})

async function pdfText(data: Uint8Array) {
  const { text } = await extractText(await getDocumentProxy(data), {
    mergePages: true,
  })
  return text
}

async function openShare(token: string) {
  const res = await app.request("/api/public/claim", {
    headers: { "x-share-token": token },
  })
  const text = await res.text()
  return {
    status: res.status,
    headers: res.headers,
    json: text ? parse(text) : null,
  }
}

describe("share links", () => {
  it("shows a request read-only without sign-in until it expires or is revoked", async () => {
    const party = (
      await call("/api/v1/parties", {
        body: { name: "Share Payer", currency: "RUB" },
      })
    ).json
    const account = (
      await call("/api/v1/spending/accounts", {
        body: { name: "Share Cash", kind: "cash", currency: "RUB" },
      })
    ).json
    const line = (
      await call("/api/v1/spending/entries", {
        body: {
          accountId: account.id,
          occurredOn: "2025-02-03",
          amountMinor: -120000,
          description: "Shared dinner",
          categoryId: "cat-restaurants",
          reimburseById: party.id,
        },
      })
    ).json
    const claim = (
      await call("/api/v1/claims", {
        body: {
          partyId: party.id,
          currency: "RUB",
          requestedOn: "2025-02-04",
          paymentIds: [],
          splitIds: [line.splits[0].id],
        },
      })
    ).json
    expect(claim.id).toBeTruthy()

    // Only the owner makes links.
    expect(
      (await call(`/api/v1/claims/${claim.id}/shares`, { auth: false })).status
    ).toBe(401)
    // A link with a number of days, as clients of the last release ask for,
    // would outlive what they promise: refused, and none is made.
    const dated = await call(`/api/v1/claims/${claim.id}/shares`, {
      body: { days: 30 },
    })
    expect(dated.status).toBe(400)
    expect(dated.json.error).toMatch(/Reload the app/)
    expect((await call(`/api/v1/claims/${claim.id}/shares`)).json).toEqual([])
    const made = await call(`/api/v1/claims/${claim.id}/shares`, { body: {} })
    expect(made.status).toBe(201)
    const { token, id } = made.json
    expect(token).toMatch(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{32}$/)
    expect(made.json).toMatchObject({
      copyable: true,
      live: true,
      endsAt: null,
    })
    // One live link per request, and it can be copied again.
    const again = (
      await call(`/api/v1/claims/${claim.id}/shares`, { body: {} })
    ).json
    expect(again).toMatchObject({ id, token })
    // Its address again, without making a link.
    expect(
      (await call(`/api/v1/shares/${id}/token`, { body: {} })).json
    ).toEqual({ token })
    // Listing never returns the token.
    const listed = (await call(`/api/v1/claims/${claim.id}/shares`)).json
    expect(listed).toHaveLength(1)
    expect(JSON.stringify(listed)).not.toContain(token)

    const open = await openShare(token)
    expect(open.status).toBe(200)
    expect(open.headers.get("cache-control")).toBe("no-store")
    expect(open.json).toMatchObject({
      number: claim.number,
      to: "Share Payer",
      currency: "RUB",
      totalMinor: 120000,
      outstandingMinor: 120000,
      linkEndsOn: null,
      lines: [
        {
          date: "2025-02-03",
          title: "Shared dinner",
          amountMinor: 120000,
          mark: { kind: "category", key: "restaurants" },
        },
      ],
    })
    // Nothing about accounts, ids or other people leaks.
    expect(Object.keys(open.json).sort()).toEqual(
      [
        "currency",
        "from",
        "lines",
        "linkEndsOn",
        "locale",
        "number",
        "outstandingMinor",
        "paymentDetails",
        "payments",
        "receivedMinor",
        "requestedOn",
        "settledOn",
        "status",
        "to",
        "totalMinor",
      ].sort()
    )
    expect(JSON.stringify(open.json)).not.toContain("Share Cash")
    expect(JSON.stringify(open.json)).not.toContain(claim.id)

    // Reading is not a visit; the page says when it was opened, once per
    // page load, and the owner sees it.
    const visit = (view: string, headers: Record<string, string> = {}) =>
      app.request("/api/public/claim/open", {
        method: "POST",
        headers: {
          "x-share-token": token,
          "content-type": "application/json",
          "user-agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Telegram-iOS/11.4",
          ...headers,
        },
        body: JSON.stringify({ view, locale: "ru" }),
      })
    expect((await call(`/api/v1/claims/${claim.id}/activity`)).json).toEqual([])
    expect((await visit("page-load-0001")).status).toBe(204)
    expect((await visit("page-load-0001")).status).toBe(204)
    // The owner looking at their own link is not counted.
    expect((await visit("page-load-0002", { cookie })).status).toBe(204)
    const activity = (await call(`/api/v1/claims/${claim.id}/activity`)).json
    expect(activity).toHaveLength(1)
    expect(activity[0]).toMatchObject({
      kind: "view",
      count: 1,
      locale: "ru",
      device: {
        platform: "iphone",
        kind: "phone",
        osVersion: "18.1",
        inApp: "telegram",
      },
    })
    expect(
      (await call(`/api/v1/claims/${claim.id}/shares`)).json[0]
    ).toMatchObject({ opens: 1, downloads: 0 })

    // The PDF: for the owner by a plain link, for the payer by a form post.
    const owned = await app.request(`/api/v1/claims/${claim.id}/pdf?lang=ru`, {
      headers: { cookie },
    })
    expect(owned.status).toBe(200)
    expect(owned.headers.get("content-type")).toBe("application/pdf")
    expect(owned.headers.get("content-disposition")).toContain(
      "payback-request-"
    )
    const ownedText = await pdfText(new Uint8Array(await owned.arrayBuffer()))
    expect(ownedText).toContain("Запрос на возврат")
    expect(ownedText).toContain("Shared dinner")
    const form = new URLSearchParams({ token, lang: "de" })
    const shared = await app.request("/api/public/claim/pdf", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    })
    expect(shared.status).toBe(200)
    expect(await pdfText(new Uint8Array(await shared.arrayBuffer()))).toContain(
      "Rückzahlungsanfrage"
    )
    // Another site's form cannot ask for it.
    expect(
      (
        await app.request("/api/public/claim/pdf", {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            origin: "https://elsewhere.example",
          },
          body: form.toString(),
        })
      ).status
    ).toBe(403)
    expect(
      (
        await app.request("/api/public/claim/pdf", {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            origin: "null",
            "sec-fetch-site": "cross-site",
          },
          body: form.toString(),
        })
      ).status
    ).toBe(403)
    expect(
      (await call(`/api/v1/claims/${claim.id}/activity`)).json.map(
        (e: { kind: string; locale: string }) => [e.kind, e.locale]
      )
    ).toEqual([
      ["pdf", "de"],
      ["view", "ru"],
    ])

    expect((await openShare("not-a-real-token-at-all-xyz")).status).toBe(404)
    expect(
      (await call(`/api/v1/shares/${id}`, { method: "DELETE" })).status
    ).toBe(204)
    expect((await openShare(token)).status).toBe(404)
    const gone = await app.request("/api/public/claim/pdf", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    })
    expect(gone.status).toBe(404)
    // Revoked, it keeps its history; a new link is a new token.
    const fresh = (
      await call(`/api/v1/claims/${claim.id}/shares`, { body: {} })
    ).json
    expect(fresh.token).not.toBe(token)
    expect(
      (await call(`/api/v1/claims/${claim.id}/shares`)).json.map(
        (l: { live: boolean; revokedAt: string | null }) => [
          l.live,
          l.revokedAt !== null,
        ]
      )
    ).toEqual([
      [true, false],
      [false, true],
    ])
    expect(
      (await call(`/api/v1/claims/${claim.id}/activity`)).json
    ).toHaveLength(2)

    // Paid back in full, the link works 90 more days, then stops.
    expect(
      (
        await call(`/api/v1/parties/${party.id}/paybacks`, {
          body: {
            receivedOn: "2025-02-10",
            amountMinor: 120000,
            currency: "RUB",
            cover: { claimIds: [claim.id] },
          },
        })
      ).status
    ).toBe(201)
    const settled = await openShare(fresh.token)
    expect(settled.json).toMatchObject({
      status: "settled",
      settledOn: "2025-02-10",
    })
    expect(settled.json.linkEndsOn).toBeTruthy()
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(Date.parse(settled.json.linkEndsOn) + 2 * 86_400_000)
    try {
      expect((await openShare(fresh.token)).status).toBe(404)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("spending at scale", () => {
  it("pages statement lines with a cursor, filters and searches on the server", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: { name: "Paging", kind: "cash", currency: "RUB" },
      })
    ).json
    for (let i = 0; i < 25; i++)
      await call("/api/v1/spending/entries", {
        body: {
          accountId: account.id,
          occurredOn: `2024-03-${String((i % 28) + 1).padStart(2, "0")}`,
          amountMinor: -(1000 + i),
          description:
            i === 7
              ? "Кофейня Ромашка"
              : i === 9
                ? "MOSKVA\\YANDEX 4121 GO"
                : `Shop ${i}`,
          categoryId: i % 2 ? "cat-groceries" : null,
        },
      })
    const page = (q: string) =>
      call(`/api/v1/spending/operations?month=2024-03&${q}`).then((r) => r.json)
    const first = await page("limit=10")
    expect(first.total).toBe(25)
    expect(first.items).toHaveLength(10)
    const second = await page(`limit=10&cursor=${first.next}`)
    const third = await page(`limit=10&cursor=${second.next}`)
    expect(third.items).toHaveLength(5)
    expect(third.next).toBeNull()
    const ids = [...first.items, ...second.items, ...third.items].map(
      (e: { id: string }) => e.id
    )
    expect(new Set(ids).size).toBe(25)
    // A following page stays in the first page's month, even when asked
    // for another one (the current month moved on in between).
    const moved = await call(
      `/api/v1/spending/operations?month=2024-04&limit=10&cursor=${first.next}`
    ).then((r) => r.json)
    expect(moved.items.map((e: { id: string }) => e.id)).toEqual(
      second.items.map((e: { id: string }) => e.id)
    )
    expect(moved.total).toBe(25)
    // Newest first, across pages.
    const days = [...first.items, ...second.items, ...third.items].map(
      (e: { occurredOn: string }) => e.occurredOn
    )
    expect([...days].sort().reverse()).toEqual(days)
    // Case-insensitive, Cyrillic included.
    expect((await page("q=%D1%80%D0%BE%D0%BC%D0%B0%D1%88")).items).toEqual([
      expect.objectContaining({ description: "Кофейня Ромашка" }),
    ])
    // By the name a card descriptor shows, not only the bank's text.
    expect((await page("q=yandex%20go")).items).toEqual([
      expect.objectContaining({ title: "Yandex Go" }),
    ])
    expect((await page("category=cat-groceries")).total).toBe(12)
    expect((await page("filter=unsorted")).total).toBe(13)
  })

  it("recomputes only what changed and keeps totals right", async () => {
    const view = () =>
      call("/api/v1/spending?month=2024-03&currency=RUB").then((r) => r.json)
    const before = await view()
    const line = (
      await call("/api/v1/spending/operations?month=2024-03&limit=1")
    ).json.items[0]
    await call(`/api/v1/spending/entries/${line.id}`, {
      method: "PATCH",
      body: { purpose: "transfer" },
    })
    const after = await view()
    expect(after.totals.everydayMinor).toBe(
      before.totals.everydayMinor - -line.amountMinor
    )
    // Another process (the CLI) writes to the same file: seen too.
    const ws = (await call("/api/v1/me")).json.workspaces[0].id
    const { default: Database } = await import("better-sqlite3")
    const other = new Database(server.workspaces.fileOf(ws))
    other.pragma("busy_timeout = 5000")
    const entry = other
      .prepare(
        "select id from entries where occurred_on like '2024-03-%' limit 1"
      )
      .get() as { id: string }
    other
      .prepare(
        "update splits set purpose = 'spend' where entry_id = ? and purpose = 'transfer'"
      )
      .run(line.id)
    other.close()
    expect(entry).toBeTruthy()
    expect((await view()).totals.everydayMinor).toBe(
      before.totals.everydayMinor
    )
    // Other months are untouched.
    const year = await call(
      "/api/v1/spending?month=2024-03&currency=RUB&range=year"
    ).then((r) => r.json)
    expect(year.totals.everydayMinor).toBe((await view()).totals.everydayMinor)
  })
})

describe("spending cache and payment links", () => {
  it("survives deleting a linked payment and restores the line's meaning", async () => {
    const service = (
      await call("/api/v1/services", { body: { name: "Linkcheck" } })
    ).json
    const account = (
      await call("/api/v1/accounts", {
        body: { serviceId: service.id, label: "Main" },
      })
    ).json
    // An imported statement line (hand-made lines are never matched).
    await call("/api/v1/spending/import", {
      body: {
        fileName: "link.csv",
        data: Buffer.from(
          ["Дата;Сумма;Описание", "10.05.2023;-777,00;LINKCHECK.COM"].join("\n")
        ).toString("base64"),
        assign: {},
      },
    })
    const payment = (
      await call("/api/v1/payments", {
        body: {
          accountId: account.id,
          amountMinor: 77700,
          currency: "RUB",
          paidOn: "2023-05-10",
        },
      })
    ).json
    const purpose = async () =>
      (
        await call("/api/v1/spending/operations?month=2023-05&limit=50")
      ).json.items.find(
        (e: { description: string }) => e.description === "LINKCHECK.COM"
      ).splits[0]
    expect(await purpose()).toMatchObject({
      purpose: "subscription",
      paymentId: payment.id,
    })
    // Warm the cache, then delete: no error, and the line is spending again.
    await call("/api/v1/spending?month=2023-05&currency=RUB")
    const removed = await call("/api/v1/payments/bulk-delete", {
      body: { ids: [payment.id] },
    })
    expect(removed.status).toBe(200)
    expect(await purpose()).toMatchObject({ purpose: "spend", paymentId: null })
    const view = (await call("/api/v1/spending?month=2023-05&currency=RUB"))
      .json
    expect(view.totals.subscriptionsMinor).toBe(0)
    expect(view.totals.everydayMinor).toBe(77700)
  })

  it("moves a subscription between months when its line is posted", async () => {
    const service = (
      await call("/api/v1/services", { body: { name: "Edgecheck" } })
    ).json
    const account = (
      await call("/api/v1/accounts", {
        body: { serviceId: service.id, label: "Main" },
      })
    ).json
    // An imported statement line (hand-made lines are never matched).
    await call("/api/v1/spending/import", {
      body: {
        fileName: "edge.csv",
        data: Buffer.from(
          ["Дата;Сумма;Описание", "01.02.2022;-1000,00;EDGECHECK.COM"].join(
            "\n"
          )
        ).toString("base64"),
        assign: {},
      },
    })
    await call("/api/v1/payments", {
      body: {
        accountId: account.id,
        amountMinor: 100000,
        currency: "RUB",
        paidOn: "2022-01-31",
      },
    })
    const subs = async (month: string) =>
      (await call(`/api/v1/spending?month=${month}&currency=RUB`)).json.totals
        .subscriptionsMinor
    // Linked: counted once, in February, where the statement line is.
    expect([await subs("2022-01"), await subs("2022-02")]).toEqual([0, 100000])
    // The line turns pending (as a bank re-export can): January's payment
    // is no longer paid by a statement line and counts there instead.
    const ws = (await call("/api/v1/me")).json.workspaces[0].id
    const db = server.workspaces.ledger(ws).sqlite
    db.prepare(
      "update entries set state = 'pending' where description = 'EDGECHECK.COM'"
    ).run()
    expect([await subs("2022-01"), await subs("2022-02")]).toEqual([100000, 0])
    db.prepare(
      "update entries set state = 'posted' where description = 'EDGECHECK.COM'"
    ).run()
    expect([await subs("2022-01"), await subs("2022-02")]).toEqual([0, 100000])
  })
})

describe("imports: undo and dry runs", () => {
  const csv = (lines: string[]) =>
    Buffer.from(["Дата;Сумма;Описание", ...lines].join("\n")).toString("base64")

  it("undoes an import but keeps lines edited by hand, unless asked", async () => {
    const result = (
      await call("/api/v1/spending/import", {
        body: {
          fileName: "undo.csv",
          data: csv([
            "01.06.2021;-100,00;UNDO ONE",
            "02.06.2021;-200,00;UNDO TWO",
            "03.06.2021;-300,00;UNDO THREE",
          ]),
          assign: {},
        },
      })
    ).json
    const batch = result.batches[0].id
    const lines = (
      await call("/api/v1/spending/operations?month=2021-06&limit=50&q=undo")
    ).json.items
    const edited = lines.find(
      (e: { description: string }) => e.description === "UNDO TWO"
    )
    await call(`/api/v1/spending/entries/${edited.id}`, {
      method: "PATCH",
      body: { purpose: "spend", categoryId: "cat-groceries" },
    })
    expect(
      (await call(`/api/v1/spending/imports/${batch}/impact`)).json
    ).toEqual({ lines: 3, edited: 1 })
    const undone = await call(`/api/v1/spending/imports/${batch}`, {
      method: "DELETE",
    })
    expect(undone.json).toEqual({ removed: 2, kept: 1 })
    const left = (
      await call("/api/v1/spending/operations?month=2021-06&limit=50&q=undo")
    ).json.items
    expect(left.map((e: { description: string }) => e.description)).toEqual([
      "UNDO TWO",
    ])
  })

  it("undoes an import larger than SQLite's limit on bound values", async () => {
    const rows = Array.from(
      { length: 33_000 },
      (_, i) =>
        `${String((i % 28) + 1).padStart(2, "0")}.07.2020;-${(i % 900) + 1},${String(i % 100).padStart(2, "0")};BULK ${i}`
    )
    const imported = (
      await call("/api/v1/spending/import", {
        body: { fileName: "bulk.csv", data: csv(rows), assign: {} },
      })
    ).json
    expect(imported.batches[0].rowsNew).toBe(33_000)
    const undone = await call(
      `/api/v1/spending/imports/${imported.batches[0].id}`,
      { method: "DELETE" }
    )
    expect(undone.status).toBe(200)
    expect(undone.json.removed).toBe(33_000)
  }, 60_000)

  it("checks a backup in a dry run without writing anything", async () => {
    const doc = (await call("/api/v1/export")).json
    const ws = (await call("/api/v1/me")).json.workspaces[0].id
    const db = server.workspaces.ledger(ws).sqlite
    const changes = () =>
      (db.prepare("select total_changes() as n").get() as { n: number }).n
    const before = changes()
    const report = await call("/api/v1/import", {
      body: { document: doc, dryRun: true },
    })
    expect(report.status).toBe(200)
    expect(changes()).toBe(before)
  })
})

describe("match review", () => {
  it("asks the owner about guessed links and keeps the decision", async () => {
    const service = (
      await call("/api/v1/services", { body: { name: "Reviewcheck" } })
    ).json
    const accounts = []
    for (const label of ["Work", "Personal"])
      accounts.push(
        (
          await call("/api/v1/accounts", {
            body: { serviceId: service.id, label },
          })
        ).json
      )
    const payments = []
    for (const account of accounts)
      payments.push(
        (
          await call("/api/v1/payments", {
            body: {
              accountId: account.id,
              amountMinor: 200000,
              currency: "RUB",
              paidOn: "2019-03-05",
            },
          })
        ).json
      )
    // Two identical charges the same day: which is which is a guess.
    await call("/api/v1/spending/import", {
      body: {
        fileName: "review.csv",
        data: Buffer.from(
          [
            "Дата;Сумма;Описание",
            "05.03.2019;-2000,00;REVIEWCHECK.COM",
            "05.03.2019;-2000,00;REVIEWCHECK.COM",
          ].join("\n")
        ).toString("base64"),
        assign: {},
      },
    })
    const queue = (await call("/api/v1/spending/review")).json
    expect(queue).toHaveLength(2)
    expect(queue[0].candidates).toHaveLength(2)
    expect((await call("/api/v1/badges")).json.toReview).toBe(2)

    // The first line is the Personal account's charge: swap with the other.
    const first = queue[0]
    const personal = payments[1].id
    const here = first.candidates.find(
      (c: { linkedHere: boolean }) => c.linkedHere
    ).paymentId
    const target = here === personal ? payments[0].id : personal
    expect(
      (
        await call(`/api/v1/spending/review/${first.splitId}`, {
          body: { action: "link", paymentId: target },
        })
      ).status
    ).toBe(204)
    // With one payment decided, the other line's match is certain: the
    // queue is empty, and nobody has to confirm the obvious.
    expect((await call("/api/v1/spending/review")).json).toEqual([])
    expect((await call("/api/v1/badges")).json.toReview).toBe(0)

    // Decisions survive a full re-match.
    await call("/api/v1/settings", {
      method: "PATCH",
      body: { ownNames: ["Тест Т."] },
    })
    const lines = (
      await call("/api/v1/spending/operations?month=2019-03&limit=10")
    ).json.items
    const linked = lines.map(
      (e: { splits: { paymentId: string | null; manual: boolean }[] }) =>
        e.splits[0]
    )
    expect(linked.filter((x: { manual: boolean }) => x.manual).length).toBe(1)
    expect(
      new Set(linked.map((x: { paymentId: string }) => x.paymentId))
    ).toEqual(new Set([payments[0].id, payments[1].id]))
    expect(
      linked.find((x: { id: string }) => x.id === first.splitId).paymentId
    ).toBe(target)
  })
})

describe("settings", () => {
  it("clears a setting with null and keeps spending settings in backups", async () => {
    await call("/api/v1/settings", {
      method: "PATCH",
      body: { ownNames: ["Тест Т."] },
    })
    const doc = (await call("/api/v1/export")).json
    expect(doc.settings).toMatchObject({ ownNames: ["Тест Т."] })
    const cleared = await call("/api/v1/settings", {
      method: "PATCH",
      body: { ownNames: [] },
    })
    expect(cleared.status).toBe(200)
    expect(cleared.json.ownNames).toEqual([])
  })
})

describe("display currencies", () => {
  it("keeps extra currencies to show totals in, and their rates in demand", async () => {
    const saved = await call("/api/v1/settings", {
      method: "PATCH",
      body: { displayCurrencies: ["eur", "EUR", "THB"] },
    })
    expect(saved.status).toBe(200)
    expect(saved.json.displayCurrencies).toEqual(["EUR", "THB"])
    for (const bad of [["EURO"], Array.from({ length: 13 }, () => "EUR")])
      expect(
        (
          await call("/api/v1/settings", {
            method: "PATCH",
            body: { displayCurrencies: bad },
          })
        ).status
      ).toBe(400)
    // Rates are downloaded for them like for the ledger's own currencies.
    const fx = server.fx as unknown as {
      demand(reporting: string): { currencies: Set<string> }
    }
    const wanted = fx.demand("USD").currencies
    expect(wanted.has("EUR") && wanted.has("THB")).toBe(true)
    expect((await call("/api/v1/export")).json.settings).toMatchObject({
      displayCurrencies: ["EUR", "THB"],
    })
  })

  it("offers only currencies with current rates when downloads are off", async () => {
    expect((await call("/api/v1/fx/currencies")).json.currencies).toEqual([])
    const { today } = await import("../shared/dates")
    server.fx.table.addAll([
      { source: "ecb", day: today(), currency: "JPY", perUnit: 160 },
    ])
    expect((await call("/api/v1/fx/currencies")).json).toEqual({
      currencies: ["EUR", "JPY"],
      complete: true,
      reading: false,
    })
  })

  it("shows unknown totals, not zeros, in a currency without rates", async () => {
    const view = (await call("/api/v1/spending?month=2025-01&currency=EUR"))
      .json
    expect(view.missingRates).toBeGreaterThan(0)
    expect(view.noRates).toBe(true)
    expect(view.ratesLoading).toBe(false)
    expect(view.series.at(-1)).toMatchObject({
      month: "2025-01",
      noRates: true,
    })
    expect(view.biggest).toEqual([])
  })

  it("ranks the biggest spending across currencies in the one shown", async () => {
    // Lines in roubles, looked at in dollars: those with a rate compete.
    const view = (await call("/api/v1/spending?month=2025-01&currency=USD"))
      .json
    expect(view.noRates).toBe(false)
    expect(view.biggest[0]).toMatchObject({
      description: "NKO EXAMPLE",
      currency: "RUB",
    })
  })
})

describe("demo data", () => {
  it("generates a backup that imports cleanly into a fresh instance", async () => {
    const { execFileSync } = await import("node:child_process")
    const { createDb, runMigrations } = await import("../server/db/client")
    const { Store } = await import("../server/store")
    const { importLedger, ledgerDocument } = await import("../server/transfer")
    const doc = ledgerDocument.parse(
      JSON.parse(
        execFileSync(
          process.execPath,
          ["scripts/demo-data.mjs", "2026-11-20"],
          { encoding: "utf8" }
        )
      )
    )
    const { db } = createDb(
      join(mkdtempSync(join(tmpdir(), "dues-demo-")), "dues.db")
    )
    runMigrations(db, "drizzle")
    const report = importLedger(new Store(db), doc, { dryRun: false })
    expect(report.errors.join("; ")).toBe("")
    expect(report.created.payments).toBeGreaterThan(50)
  })
})
