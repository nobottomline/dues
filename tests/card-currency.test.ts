import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import type { CardTotal } from "../shared/card-totals"

// Cards in several currencies: a card is charged in its own currency, a
// price in another one is the face value (payments) or the merchant's price
// (spending), and the Money page counts each card in its own currency.

const ORIGIN = "http://localhost:5173"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}
let app: App
let cookie = ""
let sqlite: import("better-sqlite3").Database
let accountId = ""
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

const cards = async () =>
  (await call("/api/v1/money/cards")).json as {
    reportingCurrency: string
    cards: CardTotal[]
  }

beforeAll(async () => {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { createOwner } = await import("../server/auth")
  const server = await openServer({
    dataDir: mkdtempSync(join(tmpdir(), "dues-cards-")),
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "card-secret-card-secret-card-secret",
  })
  // One euro is 1.08 dollars today.
  server.fx.table.addAll([
    { source: "ecb", day: today, currency: "USD", perUnit: 1 / 1.08 },
  ])
  const user = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 1",
  })
  const ws = server.control.createWorkspace(user.id, "Home", (l) =>
    l.store.updateSettings({ reportingCurrency: "EUR" })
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
  const service = (await call("/api/v1/services", { body: { name: "Shop" } }))
    .json
  accountId = (
    await call("/api/v1/accounts", {
      body: { serviceId: service.id, label: "Main" },
    })
  ).json.id
})

describe("cards in their own currency", () => {
  it("takes a payment in the card's currency with the price as face value", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: { label: "Dollar card", kind: "card", currency: "USD" },
      })
    ).json
    const price = await call("/api/v1/payments", {
      body: {
        accountId,
        kind: "one_time",
        paidOn: today,
        amountMinor: 399,
        currency: "EUR",
        methodId: card.id,
      },
    })
    expect(price.status).toBe(409)
    expect(price.json.error).toMatch(/charged in USD/)
    const charged = await call("/api/v1/payments", {
      body: {
        accountId,
        kind: "one_time",
        paidOn: today,
        amountMinor: 431,
        currency: "USD",
        faceAmountMinor: 399,
        faceCurrency: "EUR",
        methodId: card.id,
      },
    })
    expect(charged.status).toBe(201)
    const total = (await cards()).cards.find((c) => c.methodId === card.id)!
    expect(total.currency).toBe("USD")
    expect(total.spent).toEqual([
      { currency: "USD", monthMinor: 431, allMinor: 431, count: 1 },
    ])
    expect(total.offCurrency).toBe(0)
    // 4.31 USD at 1.08 a euro.
    expect(total.reporting.allMinor).toBe(399)
  })

  it("flags an older record in another currency but lets it be edited", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: { label: "Old card", kind: "card" },
      })
    ).json
    const legacy = (
      await call("/api/v1/payments", {
        body: {
          accountId,
          kind: "one_time",
          paidOn: today,
          amountMinor: 1000,
          currency: "EUR",
          methodId: card.id,
        },
      })
    ).json
    // The card learns its currency after the fact.
    expect(
      (
        await call(`/api/v1/methods/${card.id}`, {
          method: "PATCH",
          body: { currency: "USD" },
        })
      ).status
    ).toBe(200)
    const review = (await call("/api/v1/payments?view=review")).json as {
      items: { id: string; offCard?: boolean }[]
    }
    expect(review.items.find((r) => r.id === legacy.id)?.offCard).toBe(true)
    expect(
      (
        await call(`/api/v1/payments/${legacy.id}`, {
          method: "PATCH",
          body: { note: "groceries" },
        })
      ).status
    ).toBe(200)
    expect(
      (
        await call(`/api/v1/payments/${legacy.id}`, {
          method: "PATCH",
          body: { amountMinor: 1100 },
        })
      ).status
    ).toBe(409)
    const total = (await cards()).cards.find((c) => c.methodId === card.id)!
    expect(total.offCurrency).toBe(1)
    expect(total.spent.map((s) => s.currency)).toEqual(["EUR"])
    // Fixed with the bank's figure, it counts in the card's currency.
    expect(
      (
        await call(`/api/v1/payments/${legacy.id}`, {
          method: "PATCH",
          body: {
            amountMinor: 1090,
            currency: "USD",
            faceAmountMinor: 1000,
            faceCurrency: "EUR",
          },
        })
      ).status
    ).toBe(200)
    const fixed = (await cards()).cards.find((c) => c.methodId === card.id)!
    expect(fixed.offCurrency).toBe(0)
    expect(fixed.spent).toEqual([
      { currency: "USD", monthMinor: 1090, allMinor: 1090, count: 1 },
    ])
  })

  it("records spending with a card, priced in another currency", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: { label: "Travel card", kind: "card", currency: "USD" },
      })
    ).json
    const milk = await call("/api/v1/spending/entries", {
      body: {
        methodId: card.id,
        occurredOn: today,
        amountMinor: -217,
        merchantMinor: 200,
        merchantCurrency: "EUR",
        description: "Milk",
      },
    })
    expect(milk.status).toBe(201)
    expect(milk.json.currency).toBe("USD")
    // The card got an account of its own, in its currency, and keeps it.
    const linked = (await call("/api/v1/catalog")).json.methods.find(
      (m: { id: string }) => m.id === card.id
    )
    expect(linked.accountId).toBeTruthy()
    const row = sqlite
      .prepare(
        "select e.currency, e.merchant_minor as m, e.merchant_currency as mc, e.method_id as card, a.currency as ac from entries e join money_accounts a on a.id = e.account_id where e.id = ?"
      )
      .get(milk.json.id)
    expect(row).toEqual({
      currency: "USD",
      m: -200,
      mc: "EUR",
      card: card.id,
      ac: "USD",
    })
    // The same currency twice is a plain amount.
    expect(
      (
        await call("/api/v1/spending/entries", {
          body: {
            methodId: card.id,
            occurredOn: today,
            amountMinor: -100,
            merchantMinor: 100,
            merchantCurrency: "USD",
            description: "Coffee",
          },
        })
      ).status
    ).toBe(409)
    await call("/api/v1/spending/entries", {
      body: {
        methodId: card.id,
        occurredOn: today,
        amountMinor: -431,
        merchantMinor: 399,
        merchantCurrency: "EUR",
        description: "Online order",
      },
    })
    const total = (await cards()).cards.find((c) => c.methodId === card.id)!
    expect(total.spent).toEqual([
      { currency: "USD", monthMinor: 648, allMinor: 648, count: 2 },
    ])
    // The card now draws on a dollar account: another currency is refused.
    expect(
      (
        await call(`/api/v1/methods/${card.id}`, {
          method: "PATCH",
          body: { currency: "EUR" },
        })
      ).status
    ).toBe(409)
    // And the account keeps its currency once it has operations.
    expect(
      (
        await call(`/api/v1/spending/accounts/${linked.accountId}`, {
          method: "PATCH",
          body: { currency: "EUR" },
        })
      ).status
    ).toBe(409)
  })

  it("refuses an amount typed for an account's earlier currency", async () => {
    const made = await call("/api/v1/spending/accounts", {
      body: { name: "Pocket cash", kind: "cash", currency: "USD" },
    })
    expect(made.status).toBe(201)
    const wallet = made.json.id as string
    // Still empty, so its currency can change under a form showing dollars.
    const changed = await call(`/api/v1/spending/accounts/${wallet}`, {
      method: "PATCH",
      body: { kind: "cash", currency: "JPY" },
    })
    expect(changed.status).toBe(200)
    const entry = (currency: string) =>
      call("/api/v1/spending/entries", {
        body: {
          accountId: wallet,
          currency,
          occurredOn: today,
          amountMinor: -450,
          description: "Coffee",
        },
      })
    const refused = await entry("USD")
    expect(refused.status).toBe(409)
    expect(refused.json.error).toBe(
      "The account is in JPY now: check the amount"
    )
    expect(
      sqlite
        .prepare("SELECT count(*) AS n FROM entries WHERE account_id = ?")
        .get(wallet)
    ).toEqual({ n: 0 })
    expect((await entry("JPY")).status).toBe(201)
  })

  it("moves a linked card with its account while the account is empty", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Euro account",
          kind: "current",
          currency: "EUR",
          identifiers: [],
        },
      })
    ).json
    const card = (
      await call("/api/v1/methods", {
        body: { label: "Euro card", kind: "card", last4: "4242" },
      })
    ).json
    // A statement identifier names the card: it draws on the account.
    await call(`/api/v1/spending/accounts/${account.id}`, {
      method: "PATCH",
      body: { identifiers: ["*4242"] },
    })
    const method = () =>
      sqlite
        .prepare(
          "select account_id as a, currency as c from payment_methods where id = ?"
        )
        .get(card.id)
    expect(method()).toEqual({ a: account.id, c: "EUR" })
    expect(
      (
        await call(`/api/v1/spending/accounts/${account.id}`, {
          method: "PATCH",
          body: { currency: "GBP" },
        })
      ).status
    ).toBe(200)
    expect(method()).toEqual({ a: account.id, c: "GBP" })
  })

  it("quotes an amount at the day's reference rate", async () => {
    const quote = (
      await call(`/api/v1/fx/quote?amount=399&from=EUR&to=USD&day=${today}`)
    ).json
    expect(quote.amountMinor).toBe(431)
    expect(quote.source).toBe("ecb")
    const none = (
      await call(`/api/v1/fx/quote?amount=399&from=EUR&to=JPY&day=${today}`)
    ).json
    expect(none.amountMinor).toBeNull()
  })

  // T-Bank CSV: the card's ending, the price and what the account was charged.
  const tbank = (...rows: string[]) =>
    [
      '"Имя счёта";"Номер карты";"Дата операции";"Сумма операции";"Валюта операции";"Сумма в валюте счёта";"Валюта счёта";"Статус";"Категория по-умолчанию";"Ваша категория";"MCC";"Описание";"Сообщение";"Округление";"Сумма операции с округлением";"Бонусы (включая кэшбэк)";"Учёт в аналитике"',
      ...rows,
    ].join("\r\n")
  const ru = (iso: string) => iso.split("-").reverse().join(".")
  const importInto = async (account: string, file: string) => {
    const data = Buffer.from(file).toString("base64")
    const key = (
      await call("/api/v1/spending/import/preview", {
        body: { fileName: "t.csv", data },
      })
    ).json.groups[0].key
    return (
      await call("/api/v1/spending/import", {
        body: { fileName: "t.csv", data, assign: { [key]: account } },
      })
    ).json as { batches: { id: string }[] }
  }

  it("gives a statement line to the card on its account, not another with the same ending", async () => {
    const euro = (
      await call("/api/v1/methods", {
        body: {
          label: "Euro twin",
          kind: "card",
          last4: "4243",
          currency: "EUR",
        },
      })
    ).json
    const dollar = (
      await call("/api/v1/methods", {
        body: {
          label: "Dollar twin",
          kind: "card",
          last4: "4243",
          currency: "USD",
        },
      })
    ).json
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Dollar account",
          kind: "current",
          currency: "USD",
          identifiers: ["*4243"],
        },
      })
    ).json
    const card = (id: string) =>
      sqlite
        .prepare("select account_id as a from payment_methods where id = ?")
        .get(id) as { a: string | null }
    expect(card(dollar.id).a).toBe(account.id)
    expect(card(euro.id).a).toBeNull()
    await importInto(
      account.id,
      tbank(
        `"Black";"*4243";"${ru(today)} 10:00:00";"-3,99";"EUR";"-4,42";"USD";"Ок";"Супермаркеты";"";"5411";"SHOP ONLINE";"";"0,00";"-4,42";"0,00";"Да"`
      )
    )
    const line = sqlite
      .prepare(
        "select method_id as m, amount_minor as a, merchant_minor as mm from entries where account_id = ?"
      )
      .get(account.id)
    expect(line).toEqual({ m: dollar.id, a: -442, mm: -399 })
  })

  it("writes the bank's figure into a payment once the owner confirms the line", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: {
          label: "Bills card",
          kind: "card",
          last4: "7001",
          currency: "USD",
        },
      })
    ).json
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Bills account",
          kind: "current",
          currency: "USD",
          identifiers: ["*7001"],
        },
      })
    ).json
    const service = (
      await call("/api/v1/services", { body: { name: "Stream Box" } })
    ).json
    const login = (
      await call("/api/v1/accounts", {
        body: { serviceId: service.id, label: "Home" },
      })
    ).json
    // Recorded at the rate's estimate, with the price beside it.
    const payment = (
      await call("/api/v1/payments", {
        body: {
          accountId: login.id,
          paidOn: today,
          amountMinor: 1295,
          currency: "USD",
          faceAmountMinor: 1199,
          faceCurrency: "EUR",
          methodId: card.id,
        },
      })
    ).json
    await importInto(
      account.id,
      tbank(
        `"Black";"*7001";"${ru(today)} 09:00:00";"-11,99";"EUR";"-13,02";"USD";"Ок";"Цифровые товары";"";"5815";"STREAM BOX";"";"0,00";"-13,02";"0,00";"Да"`
      )
    )
    const queue = (await call("/api/v1/spending/review")).json as {
      splitId: string
      candidates: { paymentId: string; linkedHere: boolean }[]
    }[]
    const asked = queue.find((q) =>
      q.candidates.some((c) => c.paymentId === payment.id && c.linkedHere)
    )
    expect(asked).toBeTruthy()
    // Counted once, through the bank's line.
    const before = (await cards()).cards.find((c) => c.methodId === card.id)!
    expect(before.spent).toEqual([
      { currency: "USD", monthMinor: 1302, allMinor: 1302, count: 1 },
    ])
    await call(`/api/v1/spending/review/${asked!.splitId}`, {
      body: { action: "confirm" },
    })
    const after = sqlite
      .prepare(
        "select amount_minor as a, currency as c, face_amount_minor as f, face_currency as fc from payments where id = ?"
      )
      .get(payment.id)
    expect(after).toEqual({ a: 1302, c: "USD", f: 1199, fc: "EUR" })
  })

  it("gives a hand-added line its card and price back when the import is undone", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: {
          label: "Kept card",
          kind: "card",
          last4: "7002",
          currency: "USD",
        },
      })
    ).json
    const hand = (
      await call("/api/v1/spending/entries", {
        body: {
          methodId: card.id,
          occurredOn: today,
          amountMinor: -500,
          merchantMinor: 460,
          merchantCurrency: "EUR",
          description: "Bakery",
        },
      })
    ).json
    const account = sqlite
      .prepare("select account_id as a from entries where id = ?")
      .get(hand.id) as { a: string }
    const { batches } = await importInto(
      account.a,
      tbank(
        `"Black";"";"${ru(today)} 08:00:00";"-5,00";"USD";"-5,00";"USD";"Ок";"Супермаркеты";"";"5411";"BAKERY";"";"0,00";"-5,00";"0,00";"Да"`
      )
    )
    const row = () =>
      sqlite
        .prepare(
          "select method_id as m, merchant_minor as mm, merchant_currency as mc, from_manual as f from entries where id = ?"
        )
        .get(hand.id)
    expect(row()).toEqual({ m: card.id, mm: -460, mc: "EUR", f: 1 })
    await call(`/api/v1/spending/imports/${batches[0].id}`, {
      method: "DELETE",
    })
    expect(row()).toEqual({ m: card.id, mm: -460, mc: "EUR", f: 0 })
  })

  it("undoes an import after the hand-added line's card was deleted", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: {
          label: "Gone card",
          kind: "card",
          last4: "7003",
          currency: "USD",
        },
      })
    ).json
    const hand = (
      await call("/api/v1/spending/entries", {
        body: {
          methodId: card.id,
          occurredOn: today,
          amountMinor: -700,
          description: "Florist",
        },
      })
    ).json
    const account = sqlite
      .prepare("select account_id as a from entries where id = ?")
      .get(hand.id) as { a: string }
    const { batches } = await importInto(
      account.a,
      tbank(
        `"Black";"";"${ru(today)} 08:00:00";"-7,00";"USD";"-7,00";"USD";"Ок";"Цветы";"";"5992";"FLORIST";"";"0,00";"-7,00";"0,00";"Да"`
      )
    )
    expect(
      (await call(`/api/v1/methods/${card.id}`, { method: "DELETE" })).status
    ).toBe(204)
    const undo = await call(`/api/v1/spending/imports/${batches[0].id}`, {
      method: "DELETE",
    })
    expect(undo.status).toBe(200)
    expect(
      sqlite
        .prepare(
          "select method_id as m, from_manual as f from entries where id = ?"
        )
        .get(hand.id)
    ).toEqual({ m: null, f: 0 })
  })

  it("ties a new card to the account its statement already made", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Statement first",
          kind: "card",
          currency: "USD",
          identifiers: ["*7004"],
        },
      })
    ).json
    const card = (
      await call("/api/v1/methods", {
        body: { label: "Late card", kind: "card", last4: "7004" },
      })
    ).json
    expect(card.accountId).toBe(account.id)
    expect(card.currency).toBe("USD")
  })

  it("asks before an older record takes the figure of a line that settles it", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: { label: "Legacy card", kind: "card", last4: "7005" },
      })
    ).json
    const service = (
      await call("/api/v1/services", { body: { name: "Old Cloud" } })
    ).json
    const login = (
      await call("/api/v1/accounts", {
        body: { serviceId: service.id, label: "Main" },
      })
    ).json
    // Written at the merchant's price before the card had a currency.
    const payment = (
      await call("/api/v1/payments", {
        body: {
          accountId: login.id,
          paidOn: today,
          amountMinor: 1100,
          currency: "EUR",
          methodId: card.id,
        },
      })
    ).json
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Legacy account",
          kind: "current",
          currency: "USD",
          identifiers: ["*7005"],
        },
      })
    ).json
    expect(
      (
        sqlite
          .prepare("select currency as c from payment_methods where id = ?")
          .get(card.id) as { c: string }
      ).c
    ).toBe("USD")
    const line = `"Black";"*7005";"${ru(today)} 07:00:00";"-11,00";"EUR";"-11,93";"USD";"Ок";"Цифровые товары";"";"5815";"OLD CLOUD";"";"0,00";"-11,93";"0,00";"Да"`
    const record = () =>
      sqlite
        .prepare(
          "select amount_minor as a, currency as c, face_amount_minor as f, face_currency as fc from payments where id = ?"
        )
        .get(payment.id)
    const asked = async () =>
      (
        (await call("/api/v1/spending/review")).json as {
          splitId: string
          candidates: { paymentId: string; linkedHere: boolean }[]
        }[]
      ).find((q) =>
        q.candidates.some((c) => c.paymentId === payment.id && c.linkedHere)
      )
    // Matching never rewrites a payment: undoing the import leaves it be.
    const first = await importInto(account.id, tbank(line))
    expect(record()).toEqual({ a: 1100, c: "EUR", f: null, fc: null })
    expect(await asked()).toBeTruthy()
    await call(`/api/v1/spending/imports/${first.batches[0].id}`, {
      method: "DELETE",
    })
    expect(record()).toEqual({ a: 1100, c: "EUR", f: null, fc: null })
    // The owner confirms, and the bank's figure becomes the record's.
    await importInto(account.id, tbank(line))
    const question = await asked()
    await call(`/api/v1/spending/review/${question!.splitId}`, {
      body: { action: "confirm" },
    })
    expect(record()).toEqual({ a: 1193, c: "USD", f: 1100, fc: "EUR" })
  })

  it("keeps two currencies of one T-Bank account name apart", async () => {
    const { parseStatement } = await import("../server/importers")
    const parsed = await parseStatement(
      Buffer.from(
        tbank(
          `"Black";"*7006";"${ru(today)} 10:00:00";"-4,42";"USD";"-4,42";"USD";"Ок";"";"";"";"A";"";"0,00";"-4,42";"0,00";"Да"`,
          `"Black";"*7007";"${ru(today)} 11:00:00";"-3,00";"EUR";"-3,00";"EUR";"Ок";"";"";"";"B";"";"0,00";"-3,00";"0,00";"Да"`
        )
      )
    )
    expect(
      parsed.groups.map((g) => [g.key, g.currency, g.rows.length])
    ).toEqual([
      ["tbank:Black:USD", "USD", 1],
      ["tbank:Black:EUR", "EUR", 1],
    ])
    // The same rows the other way round give the same accounts.
    const reversed = await parseStatement(
      Buffer.from(
        tbank(
          `"Black";"*7007";"${ru(today)} 11:00:00";"-3,00";"EUR";"-3,00";"EUR";"Ок";"";"";"";"B";"";"0,00";"-3,00";"0,00";"Да"`,
          `"Black";"*7006";"${ru(today)} 10:00:00";"-4,42";"USD";"-4,42";"USD";"Ок";"";"";"";"A";"";"0,00";"-4,42";"0,00";"Да"`
        )
      )
    )
    expect(reversed.groups.map((g) => [g.key, g.identifiers]).sort()).toEqual(
      parsed.groups.map((g) => [g.key, g.identifiers]).sort()
    )
  })

  it("lets a later line charging exactly a payment take it from a guess", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: {
          label: "Guess card",
          kind: "card",
          last4: "7008",
          currency: "USD",
        },
      })
    ).json
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Guess account",
          kind: "current",
          currency: "USD",
          identifiers: ["*7008"],
        },
      })
    ).json
    const service = (
      await call("/api/v1/services", { body: { name: "Twin Price" } })
    ).json
    const login = (
      await call("/api/v1/accounts", {
        body: { serviceId: service.id, label: "Main" },
      })
    ).json
    const payment = (
      await call("/api/v1/payments", {
        body: {
          accountId: login.id,
          paidOn: today,
          amountMinor: 438,
          currency: "USD",
          faceAmountMinor: 399,
          faceCurrency: "EUR",
          methodId: card.id,
        },
      })
    ).json
    const linkOf = () =>
      sqlite
        .prepare(
          "select e.amount_minor as a, s.match_doubt as d from splits s join entries e on e.id = s.entry_id where s.payment_id = ?"
        )
        .get(payment.id)
    // First a line that only shares the price: a guess.
    await importInto(
      account.id,
      tbank(
        `"Black";"*7008";"${ru(today)} 06:00:00";"-3,99";"EUR";"-4,20";"USD";"Ок";"Цифровые товары";"";"5815";"TWIN PRICE";"";"0,00";"-4,20";"0,00";"Да"`
      )
    )
    expect(linkOf()).toEqual({ a: -420, d: 1 })
    // Then the bank's exact charge, in another file: it takes the payment.
    await importInto(
      account.id,
      tbank(
        `"Black";"*7008";"${ru(today)} 06:30:00";"-3,99";"EUR";"-4,38";"USD";"Ок";"Цифровые товары";"";"5815";"TWIN PRICE";"";"0,00";"-4,38";"0,00";"Да"`
      )
    )
    expect(linkOf()).toEqual({ a: -438, d: 0 })
  })

  it("keeps card totals through a note and follows a real change", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: { label: "Cache card", kind: "card", currency: "USD" },
      })
    ).json
    const entry = (
      await call("/api/v1/spending/entries", {
        body: {
          methodId: card.id,
          occurredOn: today,
          amountMinor: -900,
          description: "Gift",
        },
      })
    ).json
    const spent = async () =>
      (await cards()).cards.find((c) => c.methodId === card.id)!.spent
    expect(await spent()).toEqual([
      { currency: "USD", monthMinor: 900, allMinor: 900, count: 1 },
    ])
    // A note leaves the money as it was.
    await call(`/api/v1/spending/entries/${entry.id}`, {
      method: "PATCH",
      body: { purpose: "spend", note: "for a friend" },
    })
    expect(await spent()).toEqual([
      { currency: "USD", monthMinor: 900, allMinor: 900, count: 1 },
    ])
    // Money moved to one's own account is not spending.
    await call(`/api/v1/spending/entries/${entry.id}`, {
      method: "PATCH",
      body: { purpose: "transfer" },
    })
    expect(await spent()).toEqual([])
  })

  it("gives a settled hold the card and price its posted line names", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: {
          label: "Hold card",
          kind: "card",
          last4: "7301",
          currency: "USD",
        },
      })
    ).json
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Hold account",
          kind: "current",
          currency: "USD",
          identifiers: ["*7301"],
        },
      })
    ).json
    const row = (
      status: string,
      cardCell: string,
      price: string,
      priceCurrency: string
    ) =>
      `"Black";"${cardCell}";"${ru(today)} 15:00:00";"${price}";"${priceCurrency}";"-13,80";"USD";"${status}";"Цифровые товары";"";"5815";"HOLD SHOP";"";"0,00";"-13,80";"0,00";"Да"`
    const other = (
      await call("/api/v1/methods", {
        body: {
          label: "Hold card B",
          kind: "card",
          last4: "7302",
          currency: "USD",
        },
      })
    ).json
    await call(`/api/v1/spending/accounts/${account.id}`, {
      method: "PATCH",
      body: { identifiers: ["*7301", "*7302"] },
    })
    // The hold: the other card, a first price.
    await importInto(
      account.id,
      tbank(row("Ожидание", "*7302", "-10,00", "EUR"))
    )
    const line = () =>
      sqlite
        .prepare(
          "select state as s, method_id as m, merchant_minor as mm, merchant_currency as mc from entries where account_id = ?"
        )
        .get(account.id)
    expect(line()).toEqual({ s: "pending", m: other.id, mm: -1000, mc: "EUR" })
    // Posted: the bank names the card and the final price.
    await importInto(account.id, tbank(row("Ок", "*7301", "-11,99", "EUR")))
    expect(line()).toEqual({ s: "posted", m: card.id, mm: -1199, mc: "EUR" })
  })

  it("refuses to take a hold as a payment's charge", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: { name: "Pending account", kind: "current", currency: "USD" },
      })
    ).json
    await importInto(
      account.id,
      tbank(
        `"Black";"";"${ru(today)} 16:00:00";"-7,00";"USD";"-7,00";"USD";"Ожидание";"Цифровые товары";"";"5815";"PENDING TOOL";"";"0,00";"-7,00";"0,00";"Да"`
      )
    )
    const split = sqlite
      .prepare(
        "select s.id from splits s join entries e on e.id = s.entry_id where e.account_id = ?"
      )
      .pluck()
      .get(account.id) as string
    const service = (
      await call("/api/v1/services", { body: { name: "Pending Tool" } })
    ).json
    const login = (
      await call("/api/v1/accounts", {
        body: { serviceId: service.id, label: "Main" },
      })
    ).json
    const payment = (
      await call("/api/v1/payments", {
        body: {
          accountId: login.id,
          paidOn: today,
          amountMinor: 700,
          currency: "USD",
        },
      })
    ).json
    const answer = await call(`/api/v1/spending/review/${split}`, {
      body: { action: "link", paymentId: payment.id },
    })
    expect(answer.status).toBe(409)
    expect(
      (
        await call(`/api/v1/spending/review/${split}`, {
          body: { action: "confirm" },
        })
      ).status
    ).toBe(409)
  })

  it("joins each card's hand-added purchase with its own statement line", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Two cards",
          kind: "current",
          currency: "USD",
          identifiers: ["*7401", "*7402"],
        },
      })
    ).json
    const cards: Record<string, string> = {}
    for (const last4 of ["7401", "7402"])
      cards[last4] = (
        await call("/api/v1/methods", {
          body: {
            label: `Pair ${last4}`,
            kind: "card",
            last4,
            currency: "USD",
          },
        })
      ).json.id
    for (const last4 of ["7401", "7402"])
      await call("/api/v1/spending/entries", {
        body: {
          accountId: account.id,
          methodId: cards[last4],
          occurredOn: today,
          amountMinor: -1000,
          description: `Shop ${last4}`,
        },
      })
    await importInto(
      account.id,
      tbank(
        `"Black";"*7401";"${ru(today)} 09:00:00";"-10,00";"USD";"-10,00";"USD";"Ок";"";"";"";"SHOP A";"";"0,00";"-10,00";"0,00";"Да"`,
        `"Black";"*7402";"${ru(today)} 18:00:00";"-10,00";"USD";"-10,00";"USD";"Ок";"";"";"";"SHOP B";"";"0,00";"-10,00";"0,00";"Да"`
      )
    )
    const lines = sqlite
      .prepare(
        "select method_id as m, from_manual as f from entries where account_id = ? order by method_id"
      )
      .all(account.id)
    expect(lines).toEqual(
      [cards["7401"], cards["7402"]].sort().map((m) => ({ m, f: 1 }))
    )
  })

  it("writes the line's money into an older record in a third currency", async () => {
    const card = (
      await call("/api/v1/methods", {
        body: { label: "Third card", kind: "card", last4: "7501" },
      })
    ).json
    const service = (
      await call("/api/v1/services", { body: { name: "Third Way" } })
    ).json
    const login = (
      await call("/api/v1/accounts", {
        body: { serviceId: service.id, label: "Main" },
      })
    ).json
    const payment = (
      await call("/api/v1/payments", {
        body: {
          accountId: login.id,
          paidOn: today,
          amountMinor: 900,
          currency: "GBP",
          faceAmountMinor: 1050,
          faceCurrency: "EUR",
          methodId: card.id,
        },
      })
    ).json
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Third account",
          kind: "current",
          currency: "USD",
          identifiers: ["*7501"],
        },
      })
    ).json
    await importInto(
      account.id,
      tbank(
        `"Black";"*7501";"${ru(today)} 08:00:00";"-10,50";"EUR";"-11,40";"USD";"Ок";"Цифровые товары";"";"5815";"THIRD WAY";"";"0,00";"-11,40";"0,00";"Да"`
      )
    )
    const queue = (await call("/api/v1/spending/review")).json as {
      splitId: string
      candidates: { paymentId: string; linkedHere: boolean; settles: boolean }[]
    }[]
    const asked = queue.find((q) =>
      q.candidates.some((c) => c.paymentId === payment.id && c.linkedHere)
    )!
    expect(
      asked.candidates.find((c) => c.paymentId === payment.id)!.settles
    ).toBe(true)
    await call(`/api/v1/spending/review/${asked.splitId}`, {
      body: { action: "confirm" },
    })
    expect(
      sqlite
        .prepare(
          "select amount_minor as a, currency as c, face_amount_minor as f, face_currency as fc from payments where id = ?"
        )
        .get(payment.id)
    ).toEqual({ a: 1140, c: "USD", f: 1050, fc: "EUR" })
  })

  it("leaves a card's ambiguous hand lines alone rather than take a cardless one", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Ambiguous",
          kind: "current",
          currency: "USD",
          identifiers: ["*7601"],
        },
      })
    ).json
    const card = (
      await call("/api/v1/methods", {
        body: {
          label: "Amb card",
          kind: "card",
          last4: "7601",
          currency: "USD",
        },
      })
    ).json
    // Two different purchases on the card and one with no card, all $10.
    for (const [description, methodId] of [
      ["Bakery", card.id],
      ["Books", card.id],
      ["Market", null],
    ] as const)
      await call("/api/v1/spending/entries", {
        body: {
          accountId: account.id,
          methodId,
          occurredOn: today,
          amountMinor: -1000,
          description,
        },
      })
    await importInto(
      account.id,
      tbank(
        `"Black";"*7601";"${ru(today)} 10:00:00";"-10,00";"USD";"-10,00";"USD";"Ок";"";"";"";"SHOP";"";"0,00";"-10,00";"0,00";"Да"`
      )
    )
    // Which of the card's two it is cannot be told: none is joined, the
    // bank's line is added beside them and the cardless one stays as it was.
    const lines = sqlite
      .prepare(
        "select description as d, fingerprint like 'manual:%' as hand, from_manual as f from entries where account_id = ? order by description"
      )
      .all(account.id)
    expect(lines).toEqual([
      { d: "Bakery", hand: 1, f: 0 },
      { d: "Books", hand: 1, f: 0 },
      { d: "Market", hand: 1, f: 0 },
      { d: "SHOP", hand: 0, f: 0 },
    ])
  })

  it("previews a hold that settles into a hand-added line as the import does", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: { name: "Preview hold", kind: "current", currency: "USD" },
      })
    ).json
    const row = (status: string) =>
      `"Black";"";"${ru(today)} 11:00:00";"-12,00";"USD";"-12,00";"USD";"${status}";"";"";"";"CINEMA";"";"0,00";"-12,00";"0,00";"Да"`
    await importInto(account.id, tbank(row("Ожидание")))
    await call("/api/v1/spending/entries", {
      body: {
        accountId: account.id,
        occurredOn: today,
        amountMinor: -1200,
        description: "Cinema",
      },
    })
    const file = tbank(row("Ок"))
    const data = Buffer.from(file).toString("base64")
    const key = (
      await call("/api/v1/spending/import/preview", {
        body: { fileName: "h.csv", data },
      })
    ).json.groups[0].key
    const preview = (
      await call("/api/v1/spending/import/preview", {
        body: { fileName: "h.csv", data, assign: { [key]: account.id } },
      })
    ).json as { groups: { newRows: number; handRows: number }[] }
    expect(preview.groups[0]).toMatchObject({ newRows: 0, handRows: 1 })
    // The import does what the preview said.
    const result = (
      await call("/api/v1/spending/import", {
        body: { fileName: "h.csv", data, assign: { [key]: account.id } },
      })
    ).json as { batches: { rowsNew: number; rowsMerged: number }[] }
    expect(result.batches[0]).toMatchObject({ rowsNew: 0, rowsMerged: 1 })
  })

  it("keeps a card's hand line for its own rows over a cardless one", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Contested",
          kind: "current",
          currency: "USD",
          identifiers: ["*7701"],
        },
      })
    ).json
    const card = (
      await call("/api/v1/methods", {
        body: {
          label: "Contested card",
          kind: "card",
          last4: "7701",
          currency: "USD",
        },
      })
    ).json
    const purchase = (
      await call("/api/v1/spending/entries", {
        body: {
          accountId: account.id,
          methodId: card.id,
          occurredOn: today,
          amountMinor: -1500,
          description: "Card purchase",
        },
      })
    ).json
    // Two rows of the card and one naming no card, all $15.
    await importInto(
      account.id,
      tbank(
        `"Black";"*7701";"${ru(today)} 09:00:00";"-15,00";"USD";"-15,00";"USD";"Ок";"";"";"";"ONE";"";"0,00";"-15,00";"0,00";"Да"`,
        `"Black";"*7701";"${ru(today)} 10:00:00";"-15,00";"USD";"-15,00";"USD";"Ок";"";"";"";"TWO";"";"0,00";"-15,00";"0,00";"Да"`,
        `"Black";"";"${ru(today)} 11:00:00";"-15,00";"USD";"-15,00";"USD";"Ок";"";"";"";"THREE";"";"0,00";"-15,00";"0,00";"Да"`
      )
    )
    const hand = sqlite
      .prepare("select from_manual as f from entries where id = ?")
      .get(purchase.id) as { f: number }
    expect(hand.f).toBe(0)
  })

  it("does not let a hold the owner already decided on settle into a hand line", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: { name: "Decided hold", kind: "current", currency: "USD" },
      })
    ).json
    const row = (status: string) =>
      `"Black";"";"${ru(today)} 12:30:00";"-14,00";"USD";"-14,00";"USD";"${status}";"";"";"";"THEATRE";"";"0,00";"-14,00";"0,00";"Да"`
    await importInto(account.id, tbank(row("Ожидание")))
    const hold = sqlite
      .prepare("select id from entries where account_id = ?")
      .pluck()
      .get(account.id) as string
    // The owner sorted the hold.
    await call(`/api/v1/spending/entries/${hold}`, {
      method: "PATCH",
      body: { purpose: "spend", note: "theatre with friends" },
    })
    const hand = (
      await call("/api/v1/spending/entries", {
        body: {
          accountId: account.id,
          occurredOn: today,
          amountMinor: -1400,
          description: "Theatre",
        },
      })
    ).json
    const data = Buffer.from(tbank(row("Ок"))).toString("base64")
    const key = (
      await call("/api/v1/spending/import/preview", {
        body: { fileName: "d.csv", data },
      })
    ).json.groups[0].key
    const preview = (
      await call("/api/v1/spending/import/preview", {
        body: { fileName: "d.csv", data, assign: { [key]: account.id } },
      })
    ).json as { groups: { newRows: number; handRows: number }[] }
    expect(preview.groups[0]).toMatchObject({ newRows: 0, handRows: 0 })
    const result = (
      await call("/api/v1/spending/import", {
        body: { fileName: "d.csv", data, assign: { [key]: account.id } },
      })
    ).json as { batches: { rowsNew: number; rowsMerged: number }[] }
    expect(result.batches[0]).toMatchObject({ rowsNew: 0, rowsMerged: 0 })
    expect(
      sqlite
        .prepare(
          "select from_manual as f, fingerprint like 'manual:%' as m from entries where id = ?"
        )
        .get(hand.id)
    ).toEqual({ f: 0, m: 1 })
  })

  it("keeps a line of a card Dues does not know apart from another card's hand line", async () => {
    const account = (
      await call("/api/v1/spending/accounts", {
        body: {
          name: "Unknown ending",
          kind: "current",
          currency: "USD",
          identifiers: ["*7801"],
        },
      })
    ).json
    const card = (
      await call("/api/v1/methods", {
        body: {
          label: "Known card",
          kind: "card",
          last4: "7801",
          currency: "USD",
        },
      })
    ).json
    const hand = (
      await call("/api/v1/spending/entries", {
        body: {
          accountId: account.id,
          methodId: card.id,
          occurredOn: today,
          amountMinor: -1000,
          description: "Known purchase",
        },
      })
    ).json
    await importInto(
      account.id,
      tbank(
        `"Black";"*9999";"${ru(today)} 13:00:00";"-10,00";"USD";"-10,00";"USD";"Ок";"";"";"";"ELSEWHERE";"";"0,00";"-10,00";"0,00";"Да"`
      )
    )
    expect(
      (
        sqlite
          .prepare("select from_manual as f from entries where id = ?")
          .get(hand.id) as { f: number }
      ).f
    ).toBe(0)
    expect(
      (
        sqlite
          .prepare("select count(*) as n from entries where account_id = ?")
          .get(account.id) as { n: number }
      ).n
    ).toBe(2)
  })
})
