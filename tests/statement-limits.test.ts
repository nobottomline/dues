import { strToU8, zipSync } from "fflate"
import { describe, expect, it, vi } from "vitest"
import { STATEMENT_TEXT_MAX } from "../shared/limits"
import {
  parsePdfLines,
  parseStatement,
  StatementError,
} from "../server/importers"
import { readFirstSheet } from "../server/importers/xlsx"

// What a hostile or broken statement file can make the importers do: every
// text they pass on is bounded, and every line is read in linear time.
// Synthetic files only.

/** An XLSX whose cells name shared strings by index. */
function xlsx(strings: string[], rows: number[][]) {
  const sheet = rows
    .map(
      (r) => `<row>${r.map((i) => `<c t="s"><v>${i}</v></c>`).join("")}</row>`
    )
    .join("")
  return zipSync({
    "xl/sharedStrings.xml": strToU8(
      `<sst>${strings.map((s) => `<si><t>${s}</t></si>`).join("")}</sst>`
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet><sheetData>${sheet}</sheetData></worksheet>`
    ),
  })
}

const elapsed = (run: () => unknown) => {
  const started = performance.now()
  try {
    run()
  } catch {
    // Refusing is fine; the time it takes is what is measured.
  }
  return performance.now() - started
}

describe("spreadsheet limits", () => {
  it("refuses a shared string longer than any statement cell, at once", () => {
    // ~20 KB compressed, 20 MB inflated, named by every row.
    const bytes = xlsx(
      ["a b ".repeat(5_000_000), "01.01.2026"],
      Array.from({ length: 2_000 }, () => [1, 0, 0])
    )
    expect(bytes.length).toBeLessThan(100_000)
    const started = performance.now()
    expect(() => readFirstSheet(bytes)).toThrow(
      "The file does not look like a statement"
    )
    expect(performance.now() - started).toBeLessThan(2_000)
  })

  it("refuses a sheet whose cells add up to more text than it may hold", () => {
    // Each string is a fair cell; named 40 times a row by 1 000 rows, they
    // would make 360 million characters out of a small file.
    const bytes = xlsx(
      ["x".repeat(9_000)],
      Array.from({ length: 1_000 }, () => Array<number>(40).fill(0))
    )
    expect(() => readFirstSheet(bytes)).toThrow("The spreadsheet is too large")
  })

  it("still reads cells up to the limit", () => {
    const cell = "y".repeat(10_000)
    expect(readFirstSheet(xlsx([cell], [[0]]))).toEqual([[cell]])
  })
})

describe("statement texts", () => {
  it("cuts every bank text a line keeps, whatever the file holds", async () => {
    const long = "Оплата ".repeat(1_400) // 9 800 characters, under the CSV field cap
    const csv = [
      "Дата;Сумма;Описание;Контрагент;Категория;MCC",
      `01.11.2026;-100,00;${long};${long};${long};${"5".repeat(40)}`,
    ].join("\n")
    const parsed = await parseStatement(new TextEncoder().encode(csv))
    const [row] = parsed.groups[0].rows
    expect(row.description).toHaveLength(STATEMENT_TEXT_MAX.description)
    expect(row.counterparty).toHaveLength(STATEMENT_TEXT_MAX.counterparty)
    expect(row.bankCategory).toHaveLength(STATEMENT_TEXT_MAX.bankCategory)
    expect(row.mcc).toHaveLength(STATEMENT_TEXT_MAX.mcc)
    for (const value of Object.values(row.raw))
      expect(value.length).toBeLessThanOrEqual(STATEMENT_TEXT_MAX.raw)
  })

  it("identifies a line by its whole text, whatever a line keeps", async () => {
    // Lines with long texts imported before texts were cut must keep their
    // identity, or a re-import adds them again and counts them twice.
    const head = "Перевод по СБП ".repeat(40) // 600 characters
    const csv = (tail: string) =>
      new TextEncoder().encode(
        [
          "Дата;Сумма;Описание;Контрагент",
          `01.11.2026;-100,00;${head}${tail};${head}${tail}`,
        ].join("\n")
      )
    const fingerprint = async (
      parse: typeof parseStatement,
      bytes: Uint8Array
    ) => (await parse(bytes)).groups[0].rows[0].fingerprint
    const one = await fingerprint(parseStatement, csv("один"))
    // Texts that differ only past the cut are different lines.
    expect(await fingerprint(parseStatement, csv("два"))).not.toBe(one)
    // The cut itself takes no part in a line's identity.
    vi.resetModules()
    vi.doMock("../shared/limits", async (original) => {
      const actual = await original<typeof import("../shared/limits")>()
      return {
        ...actual,
        STATEMENT_TEXT_MAX: {
          ...actual.STATEMENT_TEXT_MAX,
          description: 50,
          counterparty: 50,
        },
      }
    })
    try {
      const cut = await import("../server/importers")
      const parsed = await cut.parseStatement(csv("один"))
      expect(parsed.groups[0].rows[0].description).toHaveLength(50)
      expect(await fingerprint(cut.parseStatement, csv("один"))).toBe(one)
    } finally {
      vi.doUnmock("../shared/limits")
      vi.resetModules()
    }
  })

  it("cuts the column names the bank's own row is kept under", async () => {
    const name = `${"Колонка ".repeat(1_200)}x` // 9 601 characters
    const csv = [
      `Дата;Сумма;Описание;${name}`,
      "01.11.2026;-100,00;Кофе;значение",
    ].join("\n")
    const parsed = await parseStatement(new TextEncoder().encode(csv))
    const keys = Object.keys(parsed.groups[0].rows[0].raw)
    expect(keys).toContain(name.slice(0, STATEMENT_TEXT_MAX.bankCategory))
    for (const key of keys)
      expect(key.length).toBeLessThanOrEqual(STATEMENT_TEXT_MAX.bankCategory)
  })

  it("never cuts a character in half", async () => {
    // The 500th code unit is the first half of an emoji.
    const text = `${"a".repeat(STATEMENT_TEXT_MAX.description - 1)}😀 tail`
    const csv = ["Дата;Сумма;Описание", `01.11.2026;-100,00;${text}`].join("\n")
    const parsed = await parseStatement(new TextEncoder().encode(csv))
    const { description } = parsed.groups[0].rows[0]
    expect(description).toBe("a".repeat(STATEMENT_TEXT_MAX.description - 1))
    expect(description.isWellFormed()).toBe(true)
  })

  it("keeps a statement's texts as they were when they fit", async () => {
    const csv = [
      "Дата;Сумма;Описание;Контрагент",
      "01.11.2026;-100,00;Кофе у дома;ИП Пример",
    ].join("\n")
    const parsed = await parseStatement(new TextEncoder().encode(csv))
    expect(parsed.groups[0].rows[0]).toMatchObject({
      description: "Кофе у дома",
      counterparty: "ИП Пример",
    })
  })
})

describe("Sber operation headers", () => {
  const sber = (...lines: string[]) =>
    parsePdfLines(["СберБанк", "2. РАСШИФРОВКА ОПЕРАЦИЙ", ...lines])
  const read = (...lines: string[]) =>
    sber(...lines).groups[0].rows.map((r) => [r.amountMinor, r.bankCategory])

  it("reads a category that ends in a digit", () => {
    expect(
      read(
        "01.01.2026 12:00 Т2 500,00 10 000,00",
        "01.01.2026 123456 T2 MOBILE. Операция по карте ****1111"
      )
    ).toEqual([[-50000, "Т2"]])
  })

  it("lets the balances decide which digits belong to the amount", () => {
    // Newest first: each balance is the next one's plus this amount.
    expect(
      read(
        "03.01.2026 10:00 Связь 4 500,00 9 500,00",
        "03.01.2026 123456 MOBILE",
        "02.01.2026 10:00 Перевод 5 100,00 10 000,00",
        "02.01.2026 123457 Перевод другу",
        "01.01.2026 10:00 Зарплата +15 100,00 15 100,00",
        "01.01.2026 123458 Заработная плата"
      )
    ).toEqual([
      [-50000, "Связь 4"],
      [-510000, "Перевод"],
      [1510000, "Зарплата"],
    ])
    // Oldest first, the same.
    expect(
      read(
        "01.01.2026 10:00 Зарплата +15 100,00 15 100,00",
        "01.01.2026 123458 Заработная плата",
        "02.01.2026 10:00 Перевод 5 100,00 10 000,00",
        "02.01.2026 123457 Перевод другу",
        "03.01.2026 10:00 Связь 4 500,00 9 500,00",
        "03.01.2026 123456 MOBILE"
      )
    ).toEqual([
      [1510000, "Зарплата"],
      [-510000, "Перевод"],
      [-50000, "Связь 4"],
    ])
  })

  it("settles the oldest operation with the summary's opening balance", () => {
    const operations = [
      "02.01.2026 10:00 Связь 4 500,00 9 500,00",
      "02.01.2026 123456 MOBILE",
      "01.01.2026 10:00 Перевод 5 100,00 10 000,00",
      "01.01.2026 123457 Перевод другу",
    ]
    // Columns as Sber has laid them out over the years.
    for (const summary of [
      [
        "ОСТАТОК НА 01.01.2026 ВСЕГО ПОПОЛНЕНИЙ ВСЕГО СПИСАНИЙ ОСТАТОК НА 02.01.2026",
        "15 100,00 0,00 5 600,00 9 500,00",
      ],
      [
        "ОСТАТОК НА 01.01.2026 ОСТАТОК НА 02.01.2026 ВСЕГО СПИСАНИЙ ВСЕГО ПОПОЛНЕНИЙ",
        "15 100,00 9 500,00 5 600,00 0,00",
      ],
      ["Остаток на 01.01.2026 15 100,00 Остаток на 02.01.2026 9 500,00"],
      ["Входящий остаток Исходящий остаток", "15 100,00 9 500,00"],
    ])
      expect(
        parsePdfLines([
          "СберБанк",
          ...summary,
          "2. РАСШИФРОВКА ОПЕРАЦИЙ",
          ...operations,
        ]).groups[0].rows.map((r) => [r.amountMinor, r.bankCategory])
      ).toEqual([
        [-50000, "Связь 4"],
        [-510000, "Перевод"],
      ])
    // The opening balance says the other reading: 100,00 under "Перевод 5".
    expect(
      parsePdfLines([
        "СберБанк",
        "Входящий остаток Исходящий остаток",
        "10 100,00 9 500,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        ...operations,
      ]).groups[0].rows.map((r) => [r.amountMinor, r.bankCategory])
    ).toEqual([
      [-50000, "Связь 4"],
      [-10000, "Перевод 5"],
    ])
    // A statement of one operation.
    expect(
      parsePdfLines([
        "СберБанк",
        "ОСТАТОК НА 01.01.2026 ОСТАТОК НА 31.01.2026 ВСЕГО СПИСАНИЙ ВСЕГО ПОПОЛНЕНИЙ",
        "9 336,82 4 236,82 5 100,00 0,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "29.01.2026 18:02 Перевод 5 100,00 4 236,82",
        "29.01.2026 804275 Перевод другу",
      ]).groups[0].rows.map((r) => r.amountMinor)
    ).toEqual([-510000])
  })

  it("guesses neither reading when nothing settles it", () => {
    const refusal = (day: string, line: number) =>
      new StatementError(
        `Could not read the Sber operation of ${day} on line ${line}: the statement's opening balance or totals were not found or do not match`
      )
    // One operation, no summary: 5 100,00, or 100,00 under "Перевод 5".
    expect(() =>
      sber("29.10.2026 18:02 Перевод 5 100,00 4 236,82", "29.10.2026 804275 X")
    ).toThrow(refusal("2026-10-29", 3))
    // The oldest of several, no summary.
    expect(() =>
      sber(
        "02.01.2026 10:00 Транспорт 46,00 9 954,00",
        "02.01.2026 123456 METRO",
        "01.01.2026 10:00 Перевод 5 100,00 10 000,00",
        "01.01.2026 123457 Перевод другу"
      )
    ).toThrow(refusal("2026-01-01", 5))
    // A summary with one dated balance does not say whether it opens the
    // period or closes it.
    expect(() =>
      parsePdfLines([
        "СберБанк",
        "Остаток на 01.01.2026 15 100,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "01.01.2026 10:00 Перевод 5 100,00 10 000,00",
        "01.01.2026 123457 Перевод другу",
      ])
    ).toThrow(refusal("2026-01-01", 4))
    // An opening balance that neither reading leads from.
    expect(() =>
      parsePdfLines([
        "СберБанк",
        "Входящий остаток Исходящий остаток",
        "20 000,00 10 000,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "01.01.2026 10:00 Перевод 5 100,00 10 000,00",
        "01.01.2026 123457 Перевод другу",
      ])
    ).toThrow(refusal("2026-01-01", 5))
  })

  it("takes the one reading whose category Sber prints, and no other", () => {
    // "Перевод с карты" is a Sber category; "Перевод с карты 5" is not.
    expect(
      read(
        "29.10.2026 18:02 Перевод с карты 5 100,00 4 236,82",
        "29.10.2026 804275 Перевод другу"
      )
    ).toEqual([[-510000, "Перевод с карты"]])
    // Written in other capitals and spacing, the same category.
    expect(
      read(
        "29.10.2026 18:02 ПРОЧИЕ  операции 1 200,00 4 236,82",
        "29.10.2026 804275 X"
      )
    ).toEqual([[-120000, "ПРОЧИЕ операции"]])
  })

  it("settles the oldest operation by the period's totals", () => {
    // No balances in the summary, only what came in and went out.
    expect(
      parsePdfLines([
        "СберБанк",
        "СУММА ПОПОЛНЕНИЙ СУММА СПИСАНИЙ СУММА СПИСАНИЙ БАНКА",
        "0,00 5 146,00 0,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "02.01.2026 10:00 Транспорт 46,00 4 190,82",
        "02.01.2026 123456 METRO",
        "01.01.2026 10:00 Перевод 5 100,00 4 236,82",
        "01.01.2026 123457 Перевод другу",
      ]).groups[0].rows.map((r) => r.amountMinor)
    ).toEqual([-4600, -510000])
  })

  it("reads the summary in every layout it comes in", () => {
    const operations = [
      "2. РАСШИФРОВКА ОПЕРАЦИЙ",
      "02.01.2026 10:00 Связь 4 500,00 9 500,00",
      "02.01.2026 123456 MOBILE",
      "01.01.2026 10:00 Перевод 5 100,00 10 000,00",
      "01.01.2026 123457 Перевод другу",
    ]
    const layouts = [
      // One figure a line.
      ["Остаток на 01.01.2026 15 100,00", "Остаток на 02.01.2026 9 500,00"],
      // Dated balances out of order: the earlier day opens the period.
      ["Остаток на 02.01.2026 9 500,00", "Остаток на 01.01.2026 15 100,00"],
      ["ОСТАТОК НА 02.01.2026 ОСТАТОК НА 01.01.2026", "9 500,00 15 100,00"],
      ["Входящий остаток 15 100,00", "Исходящий остаток 9 500,00"],
      ["Исходящий остаток: 9 500,00 ₽", "Входящий остаток: 15 100,00 ₽"],
      ["Входящий остаток на 01.01.2026: 15 100,00 руб."],
      [
        "ОСТАТОК СРЕДСТВ НА 01.01.2026 ОСТАТОК СРЕДСТВ НА 02.01.2026",
        "15 100,00 9 500,00",
      ],
      // A contents line names the operations before the summary.
      [
        "1. Сводка 2. Расшифровка операций",
        "ОСТАТОК НА 01.01.2026 ОСТАТОК НА 02.01.2026",
        "15 100,00 9 500,00",
      ],
    ]
    for (const summary of layouts)
      expect(
        parsePdfLines([
          "СберБанк",
          ...summary,
          ...operations,
        ]).groups[0].rows.map((r) => r.amountMinor),
        summary.join(" / ")
      ).toEqual([-50000, -510000])
  })

  it("checks the operations against a closing balance on a line of its own", () => {
    const statement = (closing: string) =>
      parsePdfLines([
        "СберБанк",
        "Входящий остаток 1 000,00",
        `Исходящий остаток ${closing}`,
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "01.01.2026 10:00 Транспорт 46,00 954,00",
        "01.01.2026 123456 METRO",
      ])
    expect(statement("954,00").groups[0].rows).toHaveLength(1)
    expect(() => statement("900,00")).toThrow(
      new StatementError(
        "Could not read every operation of this Sber statement (its balances do not match)"
      )
    )
  })

  it("trusts the totals over balances that disagree with them", () => {
    // Some statements print balances that do not match their own totals
    // (Ev2geny/Sberbank2Excel#52); the operations match the totals.
    expect(
      parsePdfLines([
        "СберБанк",
        "ОСТАТОК НА 01.01.2026 ВСЕГО ПОПОЛНЕНИЙ ВСЕГО СПИСАНИЙ ОСТАТОК НА 02.01.2026",
        "1 200,00 0,00 46,00 954,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "01.01.2026 10:00 Транспорт 46,00 954,00",
        "01.01.2026 123456 METRO",
      ]).groups[0].rows.map((r) => r.amountMinor)
    ).toEqual([-4600])
  })

  it("refuses a second line whose operation was not read", () => {
    // A header in a shape this reader does not know: its line is passed
    // over, so its second line has no operation and the file is refused
    // instead of losing the operation.
    expect(() =>
      sber(
        "02.01.2026 10:00 Супермаркеты 92,00 954,00 ¤",
        "02.01.2026 123456 SHOP",
        "01.01.2026 10:00 Транспорт 46,00 1 046,00",
        "01.01.2026 123457 METRO"
      )
    ).toThrow(
      new StatementError(
        "Could not read the Sber operation of 2026-01-02 on line 4"
      )
    )
  })

  it("reads currency marks, an amount abroad and times with seconds", () => {
    const rows = sber(
      "03.01.2026 10:00:15 Супермаркеты 92,00 954,00 ₽",
      "03.01.2026 123456 SHOP ₽",
      "02.01.2026 10:00 Путешествия 1 234,56 1 046,00 RUB",
      "02.01.2026 123457 HOTEL EXAMPLE 15,00 $",
      "01.01.2026 10:00 Отдых и развлечения 1 000,00 2 280,56 12,50 €",
      "01.01.2026 123458 MUSEUM",
      "31.12.2025 10:00 Прочие расходы 100,00 руб. 3 280,56 руб.",
      "31.12.2025 123459 SHOP 24 1 234,56 €"
    ).groups[0].rows
    expect(
      rows.map((r) => [
        r.occurredAt,
        r.amountMinor,
        r.merchantMinor,
        r.merchantCurrency,
        r.description,
      ])
    ).toEqual([
      ["2026-01-03T10:00:15", -9200, null, null, "SHOP"],
      ["2026-01-02T10:00:00", -123456, -1500, "USD", "HOTEL EXAMPLE"],
      ["2026-01-01T10:00:00", -100000, -1250, "EUR", "MUSEUM"],
      // Digits before an amount abroad may be the merchant's: kept as text.
      ["2025-12-31T10:00:00", -10000, null, null, "SHOP 24 1 234,56 €"],
    ])
  })

  it("orders a purchase and its reversal in one minute by the summary", () => {
    // 500,00 under "Связь 1", or 1 500,00: which balance came before says,
    // and the balances chain both ways, the times are one.
    const operations = [
      "2. РАСШИФРОВКА ОПЕРАЦИЙ",
      "01.01.2026 10:00 Связь 1 500,00 1 500,00",
      "01.01.2026 123456 MOBILE",
      "01.01.2026 10:00 Возврат +500,00 2 000,00",
      "01.01.2026 123457 MOBILE",
    ]
    // Closed at 2 000,00: the list is oldest first, opened at 2 000,00.
    expect(
      parsePdfLines([
        "СберБанк",
        "Входящий остаток Исходящий остаток",
        "2 000,00 2 000,00",
        ...operations,
      ]).groups[0].rows.map((r) => [r.amountMinor, r.bankCategory])
    ).toEqual([
      [-50000, "Связь 1"],
      [50000, "Возврат"],
    ])
    // Without a summary nothing says which came first.
    expect(() => parsePdfLines(["СберБанк", ...operations])).toThrow(
      new StatementError(
        "Could not read the Sber operation of 2026-01-01 on line 3"
      )
    )
  })

  it("does not fall back on category names when the summary contradicts every reading", () => {
    // "Перевод с карты" is a Sber category, but the opening balance fits
    // neither 5 100,00 nor 100,00: the summary is wrong or misread.
    expect(() =>
      parsePdfLines([
        "СберБанк",
        "Входящий остаток 20 000,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "29.10.2026 18:02 Перевод с карты 5 100,00 4 236,82",
        "29.10.2026 804275 Перевод другу",
      ])
    ).toThrow(
      new StatementError(
        "Could not read the Sber operation of 2026-10-29 on line 4: the statement's opening balance or totals were not found or do not match"
      )
    )
  })

  it("reads an amount abroad in the minor units of its own currency", () => {
    const rows = sber(
      "03.01.2026 10:00 Путешествия 1 000,00 7 000,00 150,00 JPY",
      "03.01.2026 123456 HOTEL TOKYO",
      "02.01.2026 10:00 Путешествия 1 000,00 8 000,00",
      "02.01.2026 123457 SOUK KUWAIT 15,00 KWD",
      "01.01.2026 10:00 Путешествия 1 000,00 9 000,00 12,50 USD",
      "01.01.2026 123458 SHOP"
    ).groups[0].rows
    expect(rows.map((r) => [r.merchantMinor, r.merchantCurrency])).toEqual([
      [-150, "JPY"],
      [-15000, "KWD"],
      [-1250, "USD"],
    ])
    // A fraction a currency has no units for is not rounded into one.
    expect(
      sber(
        "01.01.2026 10:00 Путешествия 1 000,00 9 000,00",
        "01.01.2026 123458 HOTEL TOKYO 150,50 JPY"
      ).groups[0].rows.map((r) => [r.merchantMinor, r.description])
    ).toEqual([[null, "HOTEL TOKYO 150,50 JPY"]])
  })

  it("reads a refund abroad whose amount carries its plus", () => {
    expect(
      sber(
        "02.01.2026 10:00 Возврат +1 000,00 11 000,00 +12,50 €",
        "02.01.2026 123456 SHOP",
        "01.01.2026 10:00 Прочие расходы 500,00 10 000,00",
        "01.01.2026 123457 SHOP +3,00 €"
      ).groups[0].rows.map((r) => [r.amountMinor, r.merchantMinor])
    ).toEqual([
      [100000, 1250],
      // A plus on a debit's amount abroad: kept as text, not read.
      [-50000, null],
    ])
  })

  it("keeps a zero amount abroad at zero", () => {
    const [row] = sber(
      "01.01.2026 10:00 Прочие операции 46,00 1 000,00 0,00 USD",
      "01.01.2026 123456 CHECK"
    ).groups[0].rows
    expect(Object.is(row.merchantMinor, 0)).toBe(true)
  })

  it("keeps a ruble mark that follows no amount in the merchant's name", () => {
    // "КАССА Р." keeps its "Р"; only the trailing dot goes, as for any name.
    expect(
      sber(
        "01.01.2026 10:00 Прочие расходы 500,00 1 000,00",
        "01.01.2026 123456 КАССА Р."
      ).groups[0].rows[0].description
    ).toBe("КАССА Р")
    // The sign alone after the card is no part of it.
    expect(
      sber(
        "01.01.2026 10:00 Прочие расходы 500,00 1 000,00",
        "01.01.2026 123456 SHOP. Операция по карте ****1234 ₽"
      ).groups[0].rows.map((r) => [r.description, r.cardLast4])
    ).toEqual([["SHOP", "1234"]])
  })

  it("reads no summary from the operations of a statement without the heading", () => {
    // A merchant's text that reads like a summary is no summary.
    expect(
      parsePdfLines([
        "СберБанк",
        "02.01.2026 10:00 Транспорт 46,00 954,00",
        "02.01.2026 123456 METRO",
        // The second line of a merchant's text, broken over two.
        "Сумма пополнений 1 000,00 Сумма списаний 50,00",
        "01.01.2026 10:00 Транспорт 46,00 1 000,00",
        "01.01.2026 123457 METRO",
      ]).groups[0].rows.map((r) => r.amountMinor)
    ).toEqual([-4600, -4600])
  })

  it("reads no summary from columns that have a figure without a label", () => {
    // "КОЛИЧЕСТВО ОПЕРАЦИЙ" has no label of ours, and its 5 runs into the
    // first balance: the line is no summary, so nothing contradicts.
    expect(
      parsePdfLines([
        "СберБанк",
        "КОЛИЧЕСТВО ОПЕРАЦИЙ ОСТАТОК НА 01.01.2026 ОСТАТОК НА 02.01.2026",
        "5 500,00 5 000,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "01.01.2026 10:00 Транспорт 46,00 954,00",
        "01.01.2026 123456 METRO",
      ]).groups[0].rows.map((r) => r.amountMinor)
    ).toEqual([-4600])
  })

  it("signs an amount abroad by the operation, a ruble amount of zero too", () => {
    const abroad = (header: string, detail = "01.01.2026 123456 SHOP") =>
      sber(`01.01.2026 10:00 Прочие операции ${header}`, detail).groups[0]
        .rows[0].merchantMinor
    // An unsigned 0,00 is a debit, "+0,00" a credit.
    expect(abroad("0,00 1 000,00 -5,00 USD")).toBe(-500)
    expect(abroad("0,00 1 000,00 5,00 USD")).toBe(-500)
    expect(Object.is(abroad("+0,00 1 000,00 +0,00 USD"), 0)).toBe(true)
    expect(abroad("+0,00 1 000,00", "01.01.2026 123456 SHOP 5,00 USD")).toBe(
      500
    )
    // A sign that contradicts the operation: refused on its first line,
    // kept as text on its second.
    const refusal = new StatementError(
      "Could not read the Sber operation of 2026-01-01 on line 3"
    )
    expect(() => abroad("+0,00 1 000,00 -5,00 USD")).toThrow(refusal)
    expect(() => abroad("0,00 1 000,00 +1,00 USD")).toThrow(refusal)
    const [row] = sber(
      "01.01.2026 10:00 Прочие операции +0,00 1 000,00",
      "01.01.2026 123456 SHOP -5,00 USD"
    ).groups[0].rows
    expect([row.merchantMinor, row.description]).toEqual([
      null,
      "SHOP -5,00 USD",
    ])
  })

  it("reads an amount abroad only while it fits the ledger", () => {
    // On the first line, after the balance, where its digits start is sure.
    const abroad = (amount: string) =>
      sber(
        `01.01.2026 10:00 Путешествия 46,00 1 000,00 ${amount}`,
        "01.01.2026 123456 SHOP"
      ).groups[0].rows.map((r) => [r.merchantMinor, r.description])[0]
    expect(abroad("900 000 000 000,00 KWD")).toEqual([
      -900_000_000_000_000,
      "SHOP",
    ])
    // Past the largest amount the ledger holds: kept as text.
    expect(abroad("9 000 000 000 000,00 KWD")).toEqual([
      null,
      "SHOP 9 000 000 000 000,00 KWD",
    ])
    expect(abroad("1 000 000 000 000 000,00 KWD")).toEqual([
      null,
      "SHOP 1 000 000 000 000 000,00 KWD",
    ])
    expect(abroad("12,34 BHD")).toEqual([-12340, "SHOP"])
    expect(abroad("1 500,00 JPY")).toEqual([-1500, "SHOP"])
  })

  it("keeps an amount abroad that cannot be read in the description", () => {
    expect(
      sber(
        "01.01.2026 10:00 Путешествия 1 000,00 9 000,00 150,50 JPY",
        "01.01.2026 123456 HOTEL TOKYO"
      ).groups[0].rows.map((r) => [r.merchantMinor, r.description])
    ).toEqual([[null, "HOTEL TOKYO 150,50 JPY"]])
  })

  it("reads a sign that stands apart from an amount abroad", () => {
    expect(
      sber(
        "02.01.2026 10:00 Возврат +1 000,00 11 000,00",
        "02.01.2026 123456 SHOP + 3,00 €",
        "01.01.2026 10:00 Прочие расходы 500,00 10 000,00",
        "01.01.2026 123457 SHOP 24 - 3,00 €"
      ).groups[0].rows.map((r) => [r.merchantMinor, r.description])
    ).toEqual([
      [300, "SHOP"],
      [-300, "SHOP 24"],
    ])
  })

  it("reads the totals and balances of the newer layouts", () => {
    const statement = (inflow: string) =>
      parsePdfLines([
        "СберБанк",
        "ОСТАТОК ПО СЧЁТУ НА 01.01.2026 1 100,00",
        "ОСТАТОК ПО СЧЁТУ НА 02.01.2026 1 054,00",
        `Пополнение ${inflow}`,
        "Списание 46,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "02.01.2026 10:00 Транспорт 46,00 1 054,00",
        "02.01.2026 123456 METRO",
      ])
    expect(statement("0,00").groups[0].rows).toHaveLength(1)
    // An operation that did not come through shows against the totals.
    expect(() => statement("500,00")).toThrow(
      new StatementError(
        "Could not read every operation of this Sber statement (its balances do not match)"
      )
    )
    // The balances alone settle the oldest operation.
    expect(
      parsePdfLines([
        "СберБанк",
        "ОСТАТОК ПО СЧЁТУ НА 01.01.2026 6 100,00",
        "ОСТАТОК ПО СЧЁТУ НА 02.01.2026 1 000,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "01.01.2026 10:00 Перевод 5 100,00 1 000,00",
        "01.01.2026 123456 Перевод другу",
      ]).groups[0].rows.map((r) => r.amountMinor)
    ).toEqual([-510000])
  })

  it("never writes a debit of 0,00 as minus zero", () => {
    const [row] = sber(
      "01.01.2026 10:00 Прочие операции 0,00 -0,00",
      "01.01.2026 123456 CHECK"
    ).groups[0].rows
    expect(Object.is(row.amountMinor, 0)).toBe(true)
  })

  it("refuses operations that do not add up to the summary's balances", () => {
    expect(() =>
      parsePdfLines([
        "СберБанк",
        "ОСТАТОК НА 01.01.2026 ВСЕГО ПОПОЛНЕНИЙ ВСЕГО СПИСАНИЙ ОСТАТОК НА 03.01.2026",
        "1 046,00 0,00 138,00 908,00",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        // The operation of 02.01 between these two did not come through.
        "03.01.2026 10:00 Транспорт 46,00 908,00",
        "03.01.2026 123456 METRO",
        "01.01.2026 10:00 Транспорт 46,00 1 000,00",
        "01.01.2026 123458 METRO",
      ])
    ).toThrow(
      new StatementError(
        "Could not read every operation of this Sber statement (its balances do not match)"
      )
    )
  })

  it("tells the order from the balances, not the times", () => {
    // All in one minute, newest first.
    expect(
      read(
        "01.01.2026 10:00 Связь 4 500,00 9 500,00",
        "01.01.2026 123456 MOBILE",
        "01.01.2026 10:00 Перевод 5 100,00 10 000,00",
        "01.01.2026 123457 Перевод другу",
        "01.01.2026 10:00 Зарплата +15 100,00 15 100,00",
        "01.01.2026 123458 Заработная плата"
      )
    ).toEqual([
      [-50000, "Связь 4"],
      [-510000, "Перевод"],
      [1510000, "Зарплата"],
    ])
    // Oldest first by balance, listed in the order they were processed:
    // the first was authorised after the last.
    expect(
      read(
        "03.01.2026 09:00 Зарплата +15 100,00 15 100,00",
        "03.01.2026 123458 Заработная плата",
        "02.01.2026 10:00 Перевод 5 100,00 10 000,00",
        "03.01.2026 123457 Перевод другу",
        "02.01.2026 11:00 Связь 4 500,00 9 500,00",
        "03.01.2026 123456 MOBILE"
      )
    ).toEqual([
      [1510000, "Зарплата"],
      [-510000, "Перевод"],
      [-50000, "Связь 4"],
    ])
  })

  it("passes over dates and times that start no operation", () => {
    expect(
      parsePdfLines([
        "СберБанк",
        "Выписка по счёту дебетовой карты",
        "Период: 01.01.2026 00:00 — 31.01.2026 23:59",
        "01.01.2026 00:00 — 31.01.2026 23:59",
        "18.12.2026 10:22 Дата формирования",
        "2. РАСШИФРОВКА ОПЕРАЦИЙ",
        "02.01.2026 10:00 Транспорт 46,00 954,00",
        "18.12.2026 10:22 Страница 1 из 3",
        "02.01.2026 123456 METRO",
        "18.12.2026 10:22 Страница 2 из 3",
        "01.01.2026 10:00 Транспорт 46,00 1 000,00",
        "01.01.2026 123457 METRO",
        "18.12.2026 10:22 Страница 3 из 3",
      ]).groups[0].rows.map((r) => [r.occurredOn, r.amountMinor])
    ).toEqual([
      ["2026-01-02", -4600],
      ["2026-01-01", -4600],
    ])
  })

  it("reads negative balances and refunds", () => {
    const rows = (...lines: string[]) =>
      read(...lines).map(([amount]) => amount)
    // A balance below zero, written three ways.
    expect(
      rows(
        "03.01.2026 10:00 Транспорт 46,00 - 1 046,00",
        "03.01.2026 123456 METRO",
        "02.01.2026 10:00 Транспорт 500,00 \u22121 000,00",
        "02.01.2026 123457 METRO",
        "01.01.2026 10:00 Транспорт 46,00 -500,00",
        "01.01.2026 123458 METRO"
      )
    ).toEqual([-4600, -50000, -4600])
    // A refund marked with its own sign after the category's dash.
    expect(
      read(
        "02.01.2026 10:00 Возврат - +500,00 10 500,00",
        "02.01.2026 123456 SHOP",
        "01.01.2026 10:00 Супермаркеты 500,00 10 000,00",
        "01.01.2026 123457 SHOP"
      )
    ).toEqual([
      [50000, "Возврат -"],
      [-50000, "Супермаркеты"],
    ])
  })

  it("refuses the file rather than drop or guess an operation", () => {
    const refusal = (day: string, line: number) =>
      new StatementError(
        `Could not read the Sber operation of ${day} on line ${line}`
      )
    // Neither 4 500,00 nor 500,00 leads from 9 000,00 to 9 500,00.
    expect(() =>
      sber(
        "03.01.2026 10:00 Связь 4 500,00 9 500,00",
        "03.01.2026 123456 MOBILE",
        "02.01.2026 10:00 Перевод 1 000,00 9 000,00",
        "02.01.2026 123457 Перевод другу"
      )
    ).toThrow(refusal("2026-01-03", 3))
    // No balance after the amount.
    expect(() =>
      sber("01.01.2026 12:00 Супермаркеты 500,00", "01.01.2026 123456 SHOP")
    ).toThrow(refusal("2026-01-01", 3))
    // An operation without the line that names it.
    expect(() =>
      sber(
        "02.01.2026 10:00 Транспорт 46,00 954,00",
        "01.01.2026 10:00 Транспорт 46,00 1 000,00",
        "01.01.2026 123456 METRO"
      )
    ).toThrow(refusal("2026-01-02", 3))
    expect(() =>
      sber(
        "02.01.2026 10:00 Транспорт 46,00 954,00",
        "02.01.2026 123456 METRO",
        "01.01.2026 10:00 Транспорт 46,00 1 000,00"
      )
    ).toThrow(refusal("2026-01-01", 5))
  })
})

describe("PDF statement lines", () => {
  // Shapes that made the old amount patterns try every split of a run of
  // digits: seconds for one line, growing with the square of its length.
  const tails = {
    digitsAndSpaces: "1 ".repeat(60_000) + "x",
    digitGroups: "a " + "111 ".repeat(30_000) + "x",
    amounts: "a " + "1,11 ".repeat(24_000) + "x",
    signs: "+ 1 ".repeat(30_000) + "x",
    dots: ". ".repeat(60_000) + "x",
    groupsBeforeAmount: "a " + "111 ".repeat(30_000) + "111,11 1,00",
    groupsInBalance: "a 1,00 " + "111 ".repeat(30_000) + "111,11",
  }

  it.each(Object.entries(tails))("reads %s in linear time", (_, tail) => {
    const sber = [
      "sberbank",
      `01.01.2026 10:00 ${tail}`,
      `01.01.2026 123456 ${tail}`,
    ]
    const tbank = [
      "ТБАНК Справка о движении средств",
      "Движение средств за период",
      `22.11.2026 22.11.2026 -752.00 ₽ -752.00 ₽ ${tail}`,
      `Пополнения: ${tail}`,
    ]
    // Quadratic matching took seconds here; linear takes milliseconds.
    expect(elapsed(() => parsePdfLines(sber))).toBeLessThan(500)
    expect(elapsed(() => parsePdfLines(tbank))).toBeLessThan(500)
  })

  it("still reads grouped, signed and plain amounts", () => {
    const parsed = parsePdfLines([
      "СберБанк",
      "ОСТАТОК НА 29.10.2026 ОСТАТОК НА 05.11.2026 ВСЕГО СПИСАНИЙ ВСЕГО ПОПОЛНЕНИЙ",
      "9 336,82 1 112 031,82 5 146,00 1 107 841,00",
      "2. РАСШИФРОВКА ОПЕРАЦИЙ",
      "05.11.2026 09:15 Прочие операции +1 107 841,00 1 112 031,82",
      "05.11.2026 521757 Заработная плата. Операция по счету ****5685",
      "30.10.2026 18:02 Связь 4G 46,00 4190,82",
      "30.10.2026 804274 MOBILE . . . ",
      "29.10.2026 18:02 Перевод 5 100,00 4 236,82",
      "29.10.2026 804275 Перевод другу",
    ])
    expect(
      parsed.groups[0].rows.map((r) => [
        r.amountMinor,
        r.bankCategory,
        r.description,
      ])
    ).toEqual([
      [110784100, "Прочие операции", "Заработная плата"],
      [-4600, "Связь 4G", "MOBILE"],
      // The opening balance says the digits before it are the amount's.
      [-510000, "Перевод", "Перевод другу"],
    ])
  })
})
