import { createHash } from "node:crypto"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it, vi } from "vitest"

// Agents and automations: scoped tokens, the published contract (OpenAPI),
// idempotent writes and the MCP server, all over the same checks.

const ORIGIN = "http://localhost:5173"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}
let app: App
let cookie = ""
let ledgerSql: import("better-sqlite3").Database

async function call(
  path: string,
  init: {
    method?: string
    body?: unknown
    token?: string
    headers?: Record<string, string>
  } = {}
) {
  const headers: Record<string, string> = { ...init.headers }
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
  let json: unknown
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = text
  }
  return { status: res.status, headers: res.headers, json: json as never }
}

const token = async (scopes: string[], expiresInDays: number | null = null) =>
  (
    await call("/api/v1/tokens", {
      body: { name: scopes.join("+"), scopes, expiresInDays },
    })
  ).json as { token: string; id: string; scopes: string[] }

const payment = (amountMinor: number) => ({
  service: { name: "Cursor" },
  plan: { name: "Pro" },
  payment: {
    amountMinor,
    currency: "USD",
    paidOn: "2026-11-01",
    kind: "subscription",
  },
})

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "dues-agents-"))
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { createOwner } = await import("../server/auth")
  const server = await openServer({
    dataDir: dir,
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "agents-secret-agents-secret-agents",
  })
  const user = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 1",
  })
  const ws = server.control.createWorkspace(user.id, "Home", (l) =>
    l.store.updateSettings({ reportingCurrency: "USD" })
  )
  ledgerSql = server.workspaces.ledger(ws.id).sqlite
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
})

describe("scoped tokens", () => {
  it("read tokens read the ledger and nothing else", async () => {
    const t = await token(["read"])
    expect(t.scopes).toEqual(["read"])
    expect((await call("/api/v1/ledger", { token: t.token })).status).toBe(200)
    expect(
      (await call("/api/v1/spending?range=all", { token: t.token })).status
    ).toBe(200)
    const write = await call("/api/v1/payments/compose", {
      token: t.token,
      body: payment(2000),
    })
    expect(write.status).toBe(403)
    expect(write.json).toMatchObject({
      error: expect.stringContaining("write"),
    })
    // Not part of the published API at all, whatever the scope.
    for (const path of [
      "/api/v1/tokens",
      "/api/v1/export",
      "/api/v1/me",
      "/api/v1/workspaces",
    ])
      expect((await call(path, { token: t.token })).status, path).toBe(403)
  })

  it("renames, widens, switches off and regenerates a token in place", async () => {
    const t = await token(["read"], 30)
    const patch = (body: unknown) =>
      call(`/api/v1/tokens/${t.id}`, { method: "PATCH", body })
    const listed = async () =>
      ((await call("/api/v1/tokens")).json as Record<string, unknown>[]).find(
        (row) => row.id === t.id
      )!
    const write = () =>
      call("/api/v1/payments/compose", { token: t.token, body: payment(900) })

    expect((await patch({})).status).toBe(400)
    expect((await patch({ name: "  " })).status).toBe(400)
    expect((await patch({ scopes: [] })).status).toBe(400)
    expect((await write()).status).toBe(403)
    const widened = await patch({ name: "Agent", scopes: ["read", "write"] })
    expect(widened.json).toMatchObject({
      name: "Agent",
      scopes: ["read", "write"],
      disabledAt: null,
    })
    // At once, without a new secret.
    expect((await write()).status).toBe(201)

    // Off: refused like a deleted token, on REST and MCP, but still listed.
    expect((await patch({ disabled: true })).status).toBe(200)
    expect((await call("/api/v1/ledger", { token: t.token })).status).toBe(401)
    const mcp = await app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${t.token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })
    expect(mcp.status).toBe(401)
    expect((await listed()).disabledAt).toEqual(expect.any(String))
    expect((await patch({ disabled: false })).status).toBe(200)
    expect((await call("/api/v1/ledger", { token: t.token })).status).toBe(200)
    const before = await listed()
    expect(before.lastUsedAt).toEqual(expect.any(String))

    // A new secret: the old one stops at once, the token keeps its name,
    // access and id, its expiry starts again, and it is on.
    expect((await patch({ disabled: true })).status).toBe(200)
    // The new expiry is always chosen: a missing one is not "never".
    for (const body of [{}, { expiresIn: 30 }])
      expect(
        (await call(`/api/v1/tokens/${t.id}/regenerate`, { body })).status
      ).toBe(400)
    const made = await call(`/api/v1/tokens/${t.id}/regenerate`, {
      body: { expiresInDays: null },
    })
    expect(made.status).toBe(200)
    const fresh = made.json as Record<string, unknown> & { token: string }
    expect(fresh).toMatchObject({
      id: t.id,
      name: "Agent",
      scopes: ["read", "write"],
      expiresAt: null,
      lastUsedAt: null,
      disabledAt: null,
    })
    expect(fresh.createdAt).toBe(before.createdAt)
    // Its lifetime counts from the new secret, not from when it was made,
    // here three months ago.
    const longAgo = new Date(Date.now() - 90 * 86_400_000).toISOString()
    ledgerSql
      .prepare(
        "update api_tokens set created_at = ?, issued_at = ? where id = ?"
      )
      .run(longAgo, longAgo, t.id)
    const again = (
      await call(`/api/v1/tokens/${t.id}/regenerate`, {
        body: { expiresInDays: 30 },
      })
    ).json as { issuedAt: string; expiresAt: string; token: string }
    expect(
      Math.abs(
        Date.parse(again.expiresAt) -
          Date.parse(again.issuedAt) -
          30 * 86_400_000
      )
    ).toBeLessThan(1000)
    expect(Date.parse(again.issuedAt)).toBeGreaterThan(
      Date.parse(longAgo) + 89 * 86_400_000
    )
    fresh.token = again.token
    expect(fresh.token).not.toBe(t.token)
    expect(fresh.prefix).not.toBe(before.prefix)
    expect((await call("/api/v1/ledger", { token: t.token })).status).toBe(401)
    expect((await call("/api/v1/ledger", { token: fresh.token })).status).toBe(
      200
    )
    expect(
      (
        await call("/api/v1/tokens/00000000-0000-4000-8000-000000000000", {
          method: "PATCH",
          body: { disabled: true },
        })
      ).status
    ).toBe(404)
    // Tokens cannot manage tokens.
    expect(
      (
        await call(`/api/v1/tokens/${t.id}`, {
          token: fresh.token,
          method: "PATCH",
          body: { disabled: true },
        })
      ).status
    ).toBe(403)
  })

  it("old-style tokens keep exactly their statement rights", async () => {
    const t = (await call("/api/v1/tokens", { body: { name: "Shortcut" } }))
      .json as { token: string; scopes: string[] }
    expect(t.scopes).toEqual(["statements"])
    expect(
      (await call("/api/v1/spending/accounts", { token: t.token })).status
    ).toBe(200)
    expect((await call("/api/v1/ledger", { token: t.token })).status).toBe(403)
    // Mapping a statement onto existing accounts needs `write`.
    expect(
      (
        await call("/api/v1/spending/import", {
          token: t.token,
          body: { data: "eA==", assign: {} },
        })
      ).status
    ).toBe(403)
  })

  it("keeps bulk edits and credentials out of reach and out of key storage", async () => {
    const t = await token(["read", "write"])
    expect(
      (
        await call("/api/v1/spending/entries/classify", {
          token: t.token,
          body: { ids: ["x"], purpose: "spend" },
        })
      ).status
    ).toBe(403)
    // A signed-in person issuing a token with a key: nothing is stored.
    await call("/api/v1/tokens", {
      body: { name: "keyed", scopes: ["read"] },
      headers: { "idempotency-key": "token-1" },
    })
    const stored = ledgerSql
      .prepare(
        "select count(*) as n from idempotency_keys where key = 'token-1'"
      )
      .get() as { n: number }
    expect(stored.n).toBe(0)
  })

  it("never reruns a keyed write whose outcome is unknown", async () => {
    const t = await token(["write"])
    const body = JSON.stringify(payment(7700))
    const fingerprint = createHash("sha256")
      .update("POST /api/v1/payments/compose\n")
      .update(body)
      .digest("hex")
    // As if the server stopped after the first attempt began.
    ledgerSql
      .prepare(
        "insert into idempotency_keys (actor, key, fingerprint) values (?, 'crashed', ?)"
      )
      .run(`token:${t.id}`, fingerprint)
    const res = await call("/api/v1/payments/compose", {
      token: t.token,
      body: payment(7700),
      headers: { "idempotency-key": "crashed" },
    })
    expect(res.status).toBe(409)
    expect(res.json).toMatchObject({
      error: expect.stringContaining("did not finish"),
    })
    const n = ledgerSql
      .prepare("select count(*) as n from payments where amount_minor = 7700")
      .get() as { n: number }
    expect(n.n).toBe(0)
  })

  it("write tokens record payments; retries with a key write once", async () => {
    const t = await token(["read", "write"])
    const first = await call("/api/v1/payments/compose", {
      token: t.token,
      body: payment(2000),
      headers: { "idempotency-key": "retry-1" },
    })
    expect(first.status).toBe(201)
    const again = await call("/api/v1/payments/compose", {
      token: t.token,
      body: payment(2000),
      headers: { "idempotency-key": "retry-1" },
    })
    expect(again.status).toBe(201)
    expect(again.headers.get("idempotent-replayed")).toBe("true")
    expect(again.json).toEqual(first.json)
    const count = ledgerSql
      .prepare("select count(*) as n from payments where amount_minor = 2000")
      .get() as { n: number }
    expect(count.n).toBe(1)
    // The same key for something else is refused.
    const other = await call("/api/v1/payments/compose", {
      token: t.token,
      body: payment(2500),
      headers: { "idempotency-key": "retry-1" },
    })
    expect(other.status).toBe(422)
  })

  it("expired, malformed and unknown credentials are refused", async () => {
    const t = await token(["read"], 1)
    ledgerSql
      .prepare("update api_tokens set expires_at = ? where id = ?")
      .run("2000-01-01T00:00:00.000Z", t.id)
    expect((await call("/api/v1/ledger", { token: t.token })).status).toBe(401)
    const basic = await app.request("/api/v1/ledger", {
      headers: { authorization: "Basic abc", cookie },
    })
    expect(basic.status).toBe(401)
    expect(
      (await call("/api/v1/ledger", { token: "dues_nope_nope_nope_nope_nope" }))
        .status
    ).toBe(401)
  })
})

describe("published contract", () => {
  it("serves OpenAPI 3.1 and llms.txt without signing in", async () => {
    const doc = await app.request("/api/v1/openapi.json")
    expect(doc.status).toBe(200)
    const spec = (await doc.json()) as {
      openapi: string
      paths: Record<string, Record<string, { operationId: string }>>
    }
    expect(spec.openapi).toBe("3.1.0")
    expect(spec.paths["/payments/compose"].post.operationId).toBe(
      "record_payment"
    )
    const llms = await app.request("/llms.txt")
    expect(await llms.text()).toContain("/mcp")
  })

  it("says how to retry each idempotent answer", async () => {
    const doc = await app.request("/api/v1/openapi.json")
    const spec = (await doc.json()) as {
      paths: Record<
        string,
        Record<string, { parameters: { name: string; description?: string }[] }>
      >
    }
    const description =
      spec.paths["/services"].post.parameters.find(
        (p) => p.name === "Idempotency-Key"
      )?.description ?? ""
    expect(description).toMatch(/still running[\s\S]*same key/i)
    expect(description).toMatch(/failed or did not finish[\s\S]*new key/i)
    expect(description).toMatch(/stays reserved[\s\S]*new key/i)
    expect(description).toMatch(/applied[\s\S]*do not repeat/i)
    expect(description).not.toMatch(/applied[\s\S]*new key/i)
    // A retryable 503 does not promise the key was freed: a completed
    // request keeps its stored answer, which the retry then returns.
    expect(description).toMatch(/503[\s\S]*same key/i)
    expect(description).not.toMatch(/released/i)
  })

  it("keeps a read-only preview out of the key contract", async () => {
    const doc = await app.request("/api/v1/openapi.json")
    const spec = (await doc.json()) as {
      paths: Record<string, Record<string, { parameters?: { name: string }[] }>>
    }
    const params = (path: string) =>
      spec.paths[path].post.parameters?.map((p) => p.name) ?? []
    // A preview writes nothing, so it neither takes nor documents a key.
    expect(params("/spending/import/preview")).not.toContain("Idempotency-Key")
    expect(params("/spending/import")).toContain("Idempotency-Key")
  })

  it("publishes subscription pages, budgets and requests", async () => {
    const doc = await app.request("/api/v1/openapi.json")
    const spec = (await doc.json()) as {
      tags: { name: string }[]
      paths: Record<
        string,
        Record<
          string,
          {
            operationId: string
            tags: string[]
            parameters?: {
              name: string
              in: string
              schema?: { type?: string }
            }[]
            requestBody?: unknown
          }
        >
      >
    }
    const id = (path: string, method: string) =>
      spec.paths[path]?.[method]?.operationId
    expect(id("/catalog", "get")).toBe("get_catalog")
    expect(id("/templates", "get")).toBe("get_templates")
    expect(id("/ledger/summary", "get")).toBe("get_ledger_summary")
    expect(id("/payments", "get")).toBe("list_payments")
    expect(id("/payments/lookup", "get")).toBe("lookup_payments")
    expect(id("/spending/accounts/{id}", "patch")).toBe("update_money_account")
    expect(id("/claims/{id}/document", "get")).toBe("get_payback_request")
    expect(id("/budgets", "post")).toBe("create_budget")
    expect(id("/budgets/{id}", "patch")).toBe("update_budget")
    for (const [path, op] of [
      ["/budgets/{id}/amount", "set_budget_amount"],
      ["/budgets/{id}/month", "set_budget_month"],
      ["/budgets/{id}/end", "set_budget_end"],
      ["/spending/entries/{id}/budget", "assign_operation_budget"],
    ]) {
      const put = spec.paths[path].put
      expect(put.operationId).toBe(op)
      expect(put.tags).toEqual(["Budgets"])
      expect(put.requestBody).toBeDefined()
      // A write: retries are made safe with a key.
      expect(put.parameters?.map((p) => p.name)).toContain("Idempotency-Key")
    }
    expect(spec.tags.map((t) => t.name)).toContain("Budgets")
    // Several ids, one parameter each; a page names its cursor.
    const lookup = spec.paths["/payments/lookup"].get.parameters ?? []
    expect(lookup.find((p) => p.name === "id")).toMatchObject({
      in: "query",
      schema: { type: "array" },
    })
    const page = spec.paths["/payments"].get.parameters?.map((p) => p.name)
    expect(page).toEqual(expect.arrayContaining(["cursor", "limit", "q"]))
    // Reads take no key.
    expect(
      spec.paths["/payments"].get.parameters?.map((p) => p.name)
    ).not.toContain("Idempotency-Key")
  })

  it("every listed operation is a real route", async () => {
    const { OPERATIONS } = await import("../server/agent-api")
    const t = await token(["read", "write", "statements"])
    for (const op of OPERATIONS) {
      const path = op.path.replace(/:[a-zA-Z]+/g, "missing-id")
      const res = await app.request(`/api/v1${path}`, {
        method: op.method,
        headers: {
          authorization: `Bearer ${t.token}`,
          "content-type": "application/json",
        },
        body: op.method === "GET" ? undefined : "{}",
      })
      const text = await res.text()
      // An unmatched route answers Hono's plain 404; real ones answer JSON.
      expect(text, `${op.method} ${op.path}`).not.toBe("404 Not Found")
      expect(res.status, `${op.method} ${op.path}`).not.toBe(403)
    }
  })
})

describe("MCP", () => {
  const rpc = async (tok: string | null, method: string, params = {}) => {
    const res = await app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        ...(tok ? { authorization: `Bearer ${tok}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    })
    return {
      status: res.status,
      headers: res.headers,
      json: (await res.json()) as never,
    }
  }

  it("needs a token", async () => {
    expect((await rpc(null, "tools/list")).status).toBe(401)
  })

  it("offers the tools a token's scopes allow", async () => {
    const read = await token(["read"])
    const init = await rpc(read.token, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    })
    expect(init.status).toBe(200)
    const list = await rpc(read.token, "tools/list")
    const names = (
      list.json as { result: { tools: { name: string }[] } }
    ).result.tools.map((t) => t.name)
    expect(names).toContain("get_ledger")
    expect(names).not.toContain("record_payment")
    const full = await token(["read", "write"])
    const all = await rpc(full.token, "tools/list")
    const allNames = (
      all.json as { result: { tools: { name: string }[] } }
    ).result.tools.map((t) => t.name)
    expect(allNames).toContain("record_payment")
  })

  it("says how to retry each idempotent answer", async () => {
    const full = await token(["read", "write"])
    const init = await rpc(full.token, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    })
    // Said once, in the server's instructions, not on every write tool.
    const description = (init.json as { result: { instructions: string } })
      .result.instructions
    const list = await rpc(full.token, "tools/list")
    const tools = (
      list.json as {
        result: {
          tools: {
            name: string
            inputSchema: {
              properties?: Record<string, { description?: string }>
            }
          }[]
        }
      }
    ).result.tools
    expect(
      tools.find((t) => t.name === "record_payment")?.inputSchema.properties
        ?.idempotency_key?.description
    ).toMatch(/instructions/)
    expect(description).toMatch(/still running[\s\S]*same key/i)
    expect(description).toMatch(/failed or did not finish[\s\S]*new key/i)
    expect(description).toMatch(/stays reserved[\s\S]*new key/i)
    expect(description).toMatch(/applied[\s\S]*do not repeat/i)
    expect(description).not.toMatch(/applied[\s\S]*new key/i)
    // A retryable 503 does not promise the key was freed.
    expect(description).toMatch(/503[\s\S]*same key/i)
    expect(description).not.toMatch(/released/i)
    // A preview writes nothing, so its tool takes no key.
    expect(
      tools.find((t) => t.name === "preview_statement")?.inputSchema.properties
        ?.idempotency_key
    ).toBeUndefined()
  })

  it("tools call the API with the caller's token", async () => {
    const full = await token(["read", "write"])
    const created = await rpc(full.token, "tools/call", {
      name: "record_payment",
      arguments: { ...payment(4200), idempotency_key: "mcp-1" },
    })
    const result = (
      created.json as {
        result: { isError?: boolean; content: { text: string }[] }
      }
    ).result
    expect(result.isError).toBeFalsy()
    const again = await rpc(full.token, "tools/call", {
      name: "record_payment",
      arguments: { ...payment(4200), idempotency_key: "mcp-1" },
    })
    expect(
      (again.json as { result: { content: { text: string }[] } }).result
        .content[0].text
    ).toBe(result.content[0].text)
    const n = ledgerSql
      .prepare("select count(*) as n from payments where amount_minor = 4200")
      .get() as { n: number }
    expect(n.n).toBe(1)
    const spending = await rpc(full.token, "tools/call", {
      name: "get_spending",
      arguments: { range: "all" },
    })
    expect(
      (spending.json as { result: { isError?: boolean } }).result.isError
    ).toBeFalsy()
  })

  it("never answers an applied write as safe to repeat", async () => {
    const full = await token(["read", "write"])
    const prepare = ledgerSql.prepare.bind(ledgerSql)
    let failed = false
    // The payment commits, then storing its answer fails: the tool gets the
    // applied answer for the write that is in the ledger.
    const spy = vi.spyOn(ledgerSql, "prepare").mockImplementation(((
      source: string
    ) => {
      if (!failed && source.startsWith("update idempotency_keys")) {
        failed = true
        throw new Error("answer store failed")
      }
      return prepare(source)
    }) as typeof ledgerSql.prepare)
    try {
      const res = await rpc(full.token, "tools/call", {
        name: "record_payment",
        arguments: { ...payment(4300), idempotency_key: "mcp-applied" },
      })
      const result = (
        res.json as {
          result: { isError?: boolean; content: { text: string }[] }
        }
      ).result
      expect(result.isError).toBe(true)
      const text = result.content[0].text
      expect(text).toMatch(/applied/i)
      expect(text).toMatch(/do not repeat/i)
      expect(text).not.toMatch(/new key/i)
    } finally {
      spy.mockRestore()
    }
    expect(failed).toBe(true)
    const n = ledgerSql
      .prepare("select count(*) as n from payments where amount_minor = 4300")
      .get() as { n: number }
    expect(n.n).toBe(1)
  })

  it("reads payments by page and by id, and keeps budgets through PUT", async () => {
    const read = await token(["read"])
    const names = (
      (await rpc(read.token, "tools/list")).json as {
        result: { tools: { name: string }[] }
      }
    ).result.tools.map((t) => t.name)
    expect(names).toEqual(
      expect.arrayContaining([
        "get_ledger_summary",
        "get_templates",
        "list_payments",
        "lookup_payments",
        "get_payback_request",
      ])
    )
    expect(names).not.toContain("create_budget")
    expect(names).not.toContain("set_budget_amount")

    const full = await token(["read", "write"])
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await rpc(full.token, "tools/call", {
        name,
        arguments: args,
      })
      const result = (
        res.json as {
          result: { isError?: boolean; content: { text: string }[] }
        }
      ).result
      expect(result.isError, `${name}: ${result.content[0].text}`).toBeFalsy()
      return JSON.parse(result.content[0].text) as never
    }
    await call("record_payment", payment(4400))
    const page = (await call("list_payments", {
      q: "cursor",
      refundable: "1",
      limit: 2,
    })) as { items: { id: string; amountMinor: number }[]; next: unknown }
    const mine = page.items.find((p) => p.amountMinor === 4400)
    expect(mine).toBeDefined()
    const found = (await call("lookup_payments", {
      id: [mine!.id, "no-such-payment"],
    })) as { id: string }[]
    expect(found.map((p) => p.id)).toEqual([mine!.id])
    const summary = (await call("get_ledger_summary", {})) as object
    expect(summary).not.toHaveProperty("rows")
    const templates = (await call("get_templates", {})) as unknown[]
    expect(templates.length).toBeGreaterThan(10)

    const budget = (await call("create_budget", {
      name: "Tools",
      scope: "subscriptions",
      currency: "USD",
      amountMinor: 10000,
      fromMonth: "2099-01",
    })) as { id: string }
    const raised = (await call("set_budget_amount", {
      id: budget.id,
      fromMonth: "2099-03",
      amountMinor: 15000,
    })) as { amounts: { fromMonth: string; amountMinor: number | null }[] }
    expect(raised.amounts.map((a) => [a.fromMonth, a.amountMinor])).toEqual([
      ["2099-01", 10000],
      ["2099-03", 15000],
    ])
    const ended = (await call("set_budget_end", {
      id: budget.id,
      month: "2099-01",
      endsOn: "2099-01-20",
    })) as { ends: { month: string; endsOn: string }[] }
    expect(ended.ends).toEqual([
      expect.objectContaining({ month: "2099-01", endsOn: "2099-01-20" }),
    ])
  })

  it("rate limits rapid POST /mcp calls via tokenCalls", async () => {
    const read = await token(["read"])
    for (let i = 0; i < 600; i++) {
      const res = await rpc(read.token, "ping", {})
      expect(res.status).toBe(200)
    }
    const blocked = await rpc(read.token, "ping", {})
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get("retry-after")).toBeTruthy()
  })
})
