import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"

// Statements meeting lines someone (or an agent) added by hand: transfers
// pair with them, the bank's line joins them instead of arriving twice,
// and the import says only what it did itself.

const ORIGIN = "http://localhost:5173"
type App = {
  request: (path: string, init?: RequestInit) => Response | Promise<Response>
}
let app: App
let cookie = ""
let sqlite: import("better-sqlite3").Database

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
  return { status: res.status, json: (text ? JSON.parse(text) : null) as never }
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64")
const csv = (...lines: string[]) => ["Дата;Сумма;Описание", ...lines].join("\n")

async function importInto(accountId: string, file: string) {
  const key = (
    (
      await call("/api/v1/spending/import/preview", {
        body: { fileName: "s.csv", data: b64(file) },
      })
    ).json as { groups: { key: string }[] }
  ).groups[0].key
  const preview = (
    await call("/api/v1/spending/import/preview", {
      body: {
        fileName: "s.csv",
        data: b64(file),
        assign: { [key]: accountId },
      },
    })
  ).json as { groups: { key: string; newRows: number; handRows: number }[] }
  const result = (
    await call("/api/v1/spending/import", {
      body: {
        fileName: "s.csv",
        data: b64(file),
        assign: { [preview.groups[0].key]: accountId },
      },
    })
  ).json as {
    batches: { id: string; rowsNew: number; rowsMerged: number }[]
    transfersPaired: number
  }
  return { preview: preview.groups[0], result }
}

const lines = (accountId: string) =>
  sqlite
    .prepare(
      `select e.id, e.description, e.payee, e.fingerprint, e.import_id as importId,
              s.purpose, s.category_id as categoryId, s.transfer_group as pair
         from entries e join splits s on s.entry_id = e.id
        where e.account_id = ? order by e.occurred_on, e.amount_minor`
    )
    .all(accountId) as {
    id: string
    description: string
    payee: string | null
    fingerprint: string
    importId: string | null
    purpose: string
    categoryId: string | null
    pair: string | null
  }[]

let current = ""
let savings = ""

beforeAll(async () => {
  process.env.DUES_FX_SYNC = "0"
  process.env.DUES_FETCH_ICONS = "0"
  const { openServer } = await import("../server/server")
  const { createApp } = await import("../server/app")
  const { createOwner } = await import("../server/auth")
  const server = await openServer({
    dataDir: mkdtempSync(join(tmpdir(), "dues-hand-")),
    migrationsDir: join(process.cwd(), "drizzle"),
    controlMigrationsDir: join(process.cwd(), "drizzle-control"),
    authSecret: "hand-secret-hand-secret-hand-secret",
  })
  const user = await createOwner(server.auth, {
    name: "Owner",
    username: "owner",
    password: "owner password 1",
  })
  const ws = server.control.createWorkspace(user.id, "Home", (l) =>
    l.store.updateSettings({ reportingCurrency: "RUB" })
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
  const account = async (name: string) =>
    (
      await call("/api/v1/spending/accounts", {
        body: { name, kind: "current", currency: "RUB" },
      })
    ).json as { id: string }
  current = (await account("Current")).id
  savings = (await account("Savings")).id
})

describe("statements and hand-added lines", () => {
  it("pairs a statement's transfer with its hand-added other leg", async () => {
    const added = await call("/api/v1/spending/entries", {
      body: {
        accountId: current,
        occurredOn: "2026-11-21",
        amountMinor: 250000,
        description: "From savings",
        purpose: "transfer",
      },
    })
    expect(added.status).toBe(201)
    const { result } = await importInto(
      savings,
      csv("21.11.2026;-2500,00;Перевод на текущий счёт")
    )
    expect(result.transfersPaired).toBe(1)
    const [out] = lines(savings)
    const [into] = lines(current)
    expect(out.pair).not.toBeNull()
    expect(out.pair).toBe(into.pair)
  })

  it("joins the bank's line to one added by hand instead of doubling it", async () => {
    await call("/api/v1/spending/entries", {
      body: {
        accountId: current,
        occurredOn: "2026-11-20",
        amountMinor: -83000,
        description: "Coffee with Anna",
        purpose: "spend",
        categoryId: "cat-restaurants",
      },
    })
    const file = csv(
      "20.11.2026;-830,00;KOFEINYA 24",
      "20.11.2026;-100,00;METRO",
      "21.11.2026;2500,00;Перевод со сберегательного счёта"
    )
    const { preview, result } = await importInto(current, file)
    expect(preview.newRows).toBe(1)
    expect(preview.handRows).toBe(2)
    expect(result.batches[0].rowsNew).toBe(1)
    expect(result.batches[0].rowsMerged).toBe(2)
    // The transfer was already paired: nothing new to report.
    expect(result.transfersPaired).toBe(0)
    const now = lines(current)
    expect(now).toHaveLength(3)
    const coffee = now.find((l) => l.description === "KOFEINYA 24")!
    expect(coffee.payee).toBe("Coffee with Anna")
    expect(coffee.categoryId).toBe("cat-restaurants")
    expect(coffee.importId).not.toBeNull()
    expect(now.find((l) => l.purpose === "transfer")!.pair).not.toBeNull()

    // The same statement again adds nothing.
    const again = await importInto(current, file + "\n")
    expect(again.preview.newRows).toBe(0)
    expect(again.preview.handRows).toBe(0)
    expect(lines(current)).toHaveLength(3)

    // A backup keeps knowing which lines were added by hand.
    const res = await app.request("/api/v1/export", { headers: { cookie } })
    const { ledgerDocument } = await import("../server/transfer")
    const doc = ledgerDocument.parse(await res.json())
    const joined = doc.spending!.entries.find(
      (e) => e.description === "KOFEINYA 24"
    )!
    expect(joined.fromManual).toBe(true)
    expect(joined.handDescription).toBe("Coffee with Anna")

    // A name given after the import outlives its undo.
    await call(`/api/v1/spending/entries/${coffee.id}`, {
      method: "PATCH",
      body: {
        purpose: "spend",
        categoryId: "cat-restaurants",
        payee: "Cafe Lumen",
      },
    })

    // Undoing the import, even dropping edited lines, gives back what was
    // added by hand, as it was.
    const undo = await call(
      `/api/v1/spending/imports/${result.batches[0].id}?keepEdited=false`,
      { method: "DELETE" }
    )
    expect(undo.status).toBeLessThan(300)
    const after = lines(current)
    expect(after).toHaveLength(2)
    expect(after.every((l) => l.fingerprint.startsWith("manual:"))).toBe(true)
    const coffeeAgain = after.find((l) => l.purpose === "spend")!
    expect(coffeeAgain.description).toBe("Coffee with Anna")
    expect(coffeeAgain.payee).toBe("Cafe Lumen")
    expect(after.find((l) => l.purpose === "transfer")!.pair).not.toBeNull()
  })

  it("never guesses which of several different hand lines a bank line is", async () => {
    for (const categoryId of ["cat-groceries", "cat-taxi"])
      await call("/api/v1/spending/entries", {
        body: {
          accountId: savings,
          occurredOn: "2026-11-23",
          amountMinor: -50000,
          description: "Something",
          purpose: "spend",
          categoryId,
        },
      })
    const { preview, result } = await importInto(
      savings,
      csv("23.11.2026;-500,00;SHOP ONE", "23.11.2026;-500,00;SHOP TWO")
    )
    expect(preview.handRows).toBe(0)
    expect(result.batches[0].rowsMerged).toBe(0)
    expect(result.batches[0].rowsNew).toBe(2)
  })

  it("joins indistinguishable hand lines one to one", async () => {
    for (let i = 0; i < 2; i++)
      await call("/api/v1/spending/entries", {
        body: {
          accountId: savings,
          occurredOn: "2026-11-24",
          amountMinor: -7700,
          description: "Metro top-up",
          purpose: "spend",
        },
      })
    const { result } = await importInto(
      savings,
      csv("24.11.2026;-77,00;TROIKA", "24.11.2026;-77,00;TROIKA 2")
    )
    expect(result.batches[0].rowsMerged).toBe(2)
    expect(result.batches[0].rowsNew).toBe(0)
  })

  it("does not pick one of two different bank lines for a single hand line", async () => {
    await call("/api/v1/spending/entries", {
      body: {
        accountId: savings,
        occurredOn: "2026-11-25",
        amountMinor: -12000,
        description: "Lunch",
        purpose: "spend",
      },
    })
    const { result } = await importInto(
      savings,
      csv("25.11.2026;-120,00;CAFE ONE", "25.11.2026;-120,00;CAFE TWO")
    )
    expect(result.batches[0].rowsMerged).toBe(0)
    expect(result.batches[0].rowsNew).toBe(2)
  })

  it("saving a paired line as a transfer confirms its pair", async () => {
    const [out] = lines(savings).filter((l) => l.purpose === "transfer")
    expect(out.pair?.startsWith("auto:")).toBe(true)
    await call(`/api/v1/spending/entries/${out.id}`, {
      method: "PATCH",
      body: { purpose: "transfer" },
    })
    const now = lines(savings).find((l) => l.id === out.id)!
    expect(now.pair).not.toBeNull()
    expect(now.pair!.startsWith("auto:")).toBe(false)
    const partner = lines(current).find((l) => l.purpose === "transfer")!
    expect(partner.pair).toBe(now.pair)
  })
})

describe("the same account exported in two formats", () => {
  it("adds only operations the other export did not have", async () => {
    const both = (
      (await call("/api/v1/spending/accounts", {
        body: { name: "Twice", kind: "current", currency: "RUB" },
      })) as { json: { id: string } }
    ).json.id
    await importInto(
      both,
      csv(
        "10.11.2026;-77,00;METRO",
        "10.11.2026;-77,00;METRO",
        "11.11.2026;-500,00;SHOP"
      )
    )
    const head =
      "operationDate,transactionDate,accountName,accountNumber,cardName,cardNumber,merchant,amount,currency,status,category,mcc,type,comment,bonusValue,bonusTitle"
    const alfa = [
      head,
      '10.11.2026,10.11.2026,"Текущий счёт",40800000000000000077,,,"Mos.Transport",77,RUR,Выполнен,"Транспорт",4111,Списание,,,',
      '10.11.2026,10.11.2026,"Текущий счёт",40800000000000000077,,,"Mos.Transport",77,RUR,Выполнен,"Транспорт",4111,Списание,,,',
      '10.11.2026,10.11.2026,"Текущий счёт",40800000000000000077,,,"Mos.Transport",77,RUR,Выполнен,"Транспорт",4111,Списание,,,',
      '11.11.2026,11.11.2026,"Текущий счёт",40800000000000000077,,,"Shop",500,RUR,Выполнен,"Супермаркеты",5411,Списание,,,',
    ].join("\n")
    const { preview, result } = await importInto(both, alfa)
    expect(preview.newRows).toBe(1)
    expect(result.batches[0].rowsNew).toBe(1)
    expect(lines(both)).toHaveLength(4)
  })
})

describe("T-Bank statement PDF", () => {
  it("reads operations across lines and pages", async () => {
    const { parsePdfLines } = await import("../server/importers")
    const parsed = parsePdfLines([
      "АКЦИОНЕРНОЕ ОБЩЕСТВО «ТБАНК»",
      "Справка о движении средств",
      "Номер лицевого счета: 40817810000000000001",
      "Движение средств за период с 01.10.2026 по 20.10.2026",
      "Дата и время  Дата  Сумма в валюте  Сумма операции  Описание  Номер",
      "операции  списания  операции  в валюте карты  операции  карты",
      "14.10.2026  14.10.2026  -615.00 ₽  -615.00 ₽  Оплата в KNIZHNAYA LAVKA g Moskva 0042",
      "11:26  11:41  RUS",
      "14.10.2026  14.10.2026  +615.00 ₽  +615.00 ₽  Пополнение. Система  0042",
      "11:26  11:26  быстрых платежей",
      "АО «ТБанк» универсальная лицензия Банка России № 2673",
      "БИК 044525974 ИНН 7710140679 КПП 771301001",
      "1",
      "Дата и время  Дата  Сумма в валюте  Сумма операции  Описание  Номер",
      "операции  списания  операции  в валюте карты  операции  карты",
      "09.10.2026  09.10.2026  -2 840.00 ₽  -2 840.00 ₽  Оплата в TEATR KUKOL  0042",
      "19:52  20:05  MOSCOW RUS",
      "01.10.2026  01.10.2026  +12.00 ₽  +12.00 ₽  Кэшбэк за обычные  —",
      "08:15  08:15  покупки",
      "Пополнения:  627,00 ₽",
      "Расходы:  3 455,00 ₽",
    ])
    expect(parsed.format).toBe("tbank-pdf")
    const g = parsed.groups[0]
    expect(g.identifiers).toContain("*0042")
    expect(
      g.rows.map((r) => [r.occurredAt, r.amountMinor, r.description])
    ).toEqual([
      ["2026-10-14T11:26:00", -61500, "Оплата в KNIZHNAYA LAVKA g Moskva RUS"],
      ["2026-10-14T11:26:00", 61500, "Пополнение. Система быстрых платежей"],
      ["2026-10-09T19:52:00", -284000, "Оплата в TEATR KUKOL MOSCOW RUS"],
      ["2026-10-01T08:15:00", 1200, "Кэшбэк за обычные покупки"],
    ])
  })

  it("refuses a statement whose operations do not add up to its totals", async () => {
    const { parsePdfLines } = await import("../server/importers")
    expect(() =>
      parsePdfLines([
        "АКЦИОНЕРНОЕ ОБЩЕСТВО «ТБАНК»",
        "Справка о движении средств",
        "Движение средств за период с 01.10.2026 по 20.10.2026",
        "14.10.2026  14.10.2026  -615.00 ₽  -615.00 ₽  Оплата в KNIZHNAYA LAVKA 0042",
        "11:26  11:41  RUS",
        "Пополнения:  0,00 ₽",
        "Расходы:  1 230,00 ₽",
      ])
    ).toThrow(/totals do not match/)
  })
})
