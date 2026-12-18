import { strToU8, zipSync } from "fflate"
import { describe, expect, it } from "vitest"
import {
  amountMinor,
  parseCsv,
  parseStatement,
  StatementError,
} from "../server/importers"
import { readFirstSheet } from "../server/importers/xlsx"
import {
  classify,
  matchPayments,
  pairTransfers,
  spendingByMonth,
  type Entry,
} from "../shared/spending"

// Synthetic statements in the banks' export layouts. No real people or accounts.
const TBANK = [
  '"Имя счёта";"Номер карты";"Дата операции";"Сумма операции";"Валюта операции";"Сумма в валюте счёта";"Валюта счёта";"Статус";"Категория по-умолчанию";"Ваша категория";"MCC";"Описание";"Сообщение";"Округление";"Сумма операции с округлением";"Бонусы (включая кэшбэк)";"Учёт в аналитике"',
  '"Black";"*1111";"16.11.2026 08:37:12";"-77,00";"RUB";"-77,00";"RUB";"Ок";"Местный транспорт";"";"4111";"Московский метрополитен";"";"0,00";"-77,00";"0,00";"Да"',
  '"Black";"";"16.11.2026 08:21:47";"77,00";"RUB";"77,00";"RUB";"Ок";"Переводы";"";"";"Себе из другого банка";"";"0,00";"77,00";"0,00";"Да"',
  '"Black";"*1111";"18.11.2026 12:00:00";"-10,00";"USD";"-950,50";"RUB";"Ок";"Сервис";"";"5734";"Example Cloud";"";"0,00";"-950,50";"3,00";"Да"',
  '"Black";"*1111";"18.11.2026 12:05:00";"-500,00";"RUB";"-500,00";"RUB";"Ошибка";"Сервис";"";"5734";"Example Cloud";"";"0,00";"-500,00";"0,00";"Нет"',
].join("\r\n")

const ALFA = [
  "operationDate,transactionDate,accountName,accountNumber,cardName,cardNumber,merchant,amount,currency,status,category,mcc,type,comment,bonusValue,bonusTitle",
  '16.11.2026,16.11.2026,"Текущий счёт",40800000000000000001,,,"Тест Тестович Т",77,RUR,Выполнен,"Прочие расходы",,Списание,,,',
  '16.11.2026,,"Текущий счёт",40800000000000000001,,,"MOSKVA/YANDEX 4121 GO",397,RUR,"В обработке","Прочие расходы",4121,Списание,,,',
  '15.10.2026,16.10.2026,"Текущий счёт",40800000000000000001,"Карта МИР",220000******2222,"NKO EXAMPLE",1875,RUR,Выполнен,"Прочие расходы",5816,Списание,,,',
  '15.10.2026,16.10.2026,"Текущий счёт",40800000000000000001,"Карта МИР",220000******2222,"NKO EXAMPLE",1875,RUR,Выполнен,"Прочие расходы",5816,Списание,,,',
  '22.10.2026,22.10.2026,"Текущий счёт",40800000000000000001,,,"Петров Пётр Петрович",40000,RUR,,"Пополнения",,Пополнение,"Перевод денежных средств",,',
  '21.10.2026,21.10.2026,"Текущий счёт",40800000000000000001,,,"Иван П.",350.5,RUR,Выполнен,"Прочие расходы",,Списание,,,',
].join("\n")

const enc = (s: string) => new TextEncoder().encode(s)

function xlsx(rows: string[][]): Uint8Array {
  const strings: string[] = []
  const index = (s: string) => {
    const i = strings.indexOf(s)
    return i >= 0 ? i : strings.push(s) - 1
  }
  const col = (i: number) => String.fromCharCode(65 + i)
  const sheet = rows
    .map(
      (r, ri) =>
        `<row r="${ri + 1}">${r.map((c, ci) => (c === "" ? "" : `<c r="${col(ci)}${ri + 1}" t="s"><v>${index(c)}</v></c>`)).join("")}</row>`
    )
    .join("")
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  return zipSync({
    "xl/sharedStrings.xml": strToU8(
      `<sst>${strings.map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>`
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet><sheetData>${sheet}</sheetData></worksheet>`
    ),
  })
}

describe("statement parsing", () => {
  it("reads CSV quoting and Russian amounts", async () => {
    expect(parseCsv('a;"b;c";"d ""e"""\r\n1;2;3', ";")).toEqual([
      ["a", "b;c", 'd "e"'],
      ["1", "2", "3"],
    ])
    expect(amountMinor("-1 234,50", "RUB")).toBe(-123450)
    expect(amountMinor("4260", "RUB")).toBe(426000)
    expect(amountMinor("287.35", "RUB")).toBe(28735)
    expect(amountMinor("1.5e3", "RUB")).toBe(150000)
    expect(amountMinor("1.25E5", "RUB")).toBe(12500000)
    expect(amountMinor("1E+3", "RUB")).toBe(100000)
    expect(amountMinor("1e3", "RUB")).toBeNull()
  })

  it("parses a T-Bank export with foreign charges, cashback and declined lines", async () => {
    const p = await parseStatement(enc(TBANK))
    expect(p.format).toBe("tbank-csv")
    const [g] = p.groups
    expect(g.identifiers).toEqual(["tbank:Black:RUB", "tbank:Black", "*1111"])
    expect(g.rows.map((r) => r.amountMinor)).toEqual([
      -7700, 7700, -95050, -50000,
    ])
    expect(g.rows[2]).toMatchObject({
      merchantMinor: -1000,
      merchantCurrency: "USD",
      cashbackMinor: 300,
      occurredAt: "2026-11-18T12:00:00",
    })
    expect(g.rows[3].state).toBe("void")
  })

  it("parses Alfa-Bank CSV: signs, holds, card endings and identical charges", async () => {
    const p = await parseStatement(enc(ALFA))
    expect(p.format).toBe("alfa-csv")
    const [g] = p.groups
    expect(g.kind).toBe("current")
    expect(g.identifiers).toEqual(["40800000000000000001", "*2222"])
    expect(g.rows.map((r) => r.amountMinor)).toEqual([
      -7700, -39700, -187500, -187500, 4000000, -35050,
    ])
    expect(g.rows[1].state).toBe("pending")
    // Two identical charges on one day stay two lines.
    expect(new Set(g.rows.map((r) => r.fingerprint)).size).toBe(6)
    // The posted version of a hold (written with another slash) keeps its identity.
    const posted = await parseStatement(
      enc(
        ALFA.replace("MOSKVA/YANDEX", "MOSKVA\\\\YANDEX")
          .replace('16.11.2026,,"Текущий', '16.11.2026,17.11.2026,"Текущий')
          .replace('"В обработке"', "Выполнен")
      )
    )
    expect(posted.groups[0].rows[1].fingerprint).toBe(g.rows[1].fingerprint)
    expect(posted.groups[0].rows[1].state).toBe("posted")
  })

  it("parses an Alfa-Bank XLSX statement by its headers", async () => {
    const file = xlsx([
      ["Выписка по счету"],
      ["Номер счета", "40800000000000000002"],
      ["Валюта счета", "RUR"],
      ["Тип счета", "Альфа-Счёт на ежедневный остаток"],
      [],
      [
        "Дата операции",
        "Дата проводки",
        "",
        "Код",
        "Категория",
        "Описание",
        "Сумма в валюте счета",
        "Статус ",
      ],
      [
        "30.09.2026",
        "30.09.2026",
        "",
        "B01",
        "Прочие операции",
        "Внутрибанковский перевод между счетами",
        "140 000",
        "Выполнен",
      ],
      [
        "03.10.2026",
        "03.10.2026",
        "",
        "B02",
        "Прочие операции",
        "Внутрибанковский перевод между счетами",
        "-2 000,50",
        "Выполнен",
      ],
    ])
    const p = await parseStatement(file)
    expect(p.format).toBe("alfa-xlsx")
    expect(p.groups[0]).toMatchObject({
      kind: "savings",
      currency: "RUB",
      identifiers: ["40800000000000000002"],
    })
    expect(p.groups[0].rows.map((r) => [r.amountMinor, r.fingerprint])).toEqual(
      [
        [14000000, "ref:B01"],
        [-200050, "ref:B02"],
      ]
    )
  })

  it("rejects unknown files", async () => {
    await expect(parseStatement(enc("hello,world\n1,2"))).rejects.toThrow(
      /Unknown/
    )
  })
})

describe("classification and matching", () => {
  const line = (
    description: string,
    amountMinor: number,
    mcc: string | null = null
  ) => ({
    description,
    amountMinor,
    counterparty: null,
    mcc,
    bankCategory: null,
  })

  it("applies owner rules first, then built-in rules, then merchant codes", async () => {
    expect(classify(line("Себе из другого банка", 7700), []).purpose).toBe(
      "transfer"
    )
    expect(
      classify(line("MOSKVA\\YANDEX 4121 GO", -48000), []).categoryId
    ).toBe("cat-taxi")
    expect(classify(line("Some Grocery", -12000, "5411"), []).categoryId).toBe(
      "cat-groceries"
    )
    expect(classify(line("Иван П.", -35050), []).categoryId).toBe("cat-people")
    expect(classify(line("Unknown shop", -100), [])).toMatchObject({
      purpose: "spend",
      categoryId: null,
    })
    const owner = [
      {
        id: "r1",
        field: "text" as const,
        op: "equals" as const,
        value: "Петров Пётр Петрович",
        direction: "in" as const,
        purpose: "income" as const,
        categoryId: "cat-allowance",
        partyId: "p1",
        payee: null,
        priority: 10,
      },
    ]
    expect(
      classify(line("Петров Пётр Петрович", 4000000), owner)
    ).toMatchObject({
      purpose: "income",
      categoryId: "cat-allowance",
      partyId: "p1",
    })
  })

  it("pairs transfer legs globally, preferring flagged pairs and closer days", async () => {
    const pairs = pairTransfers([
      {
        id: "a-early",
        accountId: "A",
        occurredOn: "2026-11-17",
        amountMinor: -7700,
        currency: "RUB",
        flagged: true,
      },
      {
        id: "a-late",
        accountId: "A",
        occurredOn: "2026-11-19",
        amountMinor: -7700,
        currency: "RUB",
        flagged: true,
      },
      {
        id: "b-late",
        accountId: "B",
        occurredOn: "2026-11-19",
        amountMinor: 7700,
        currency: "RUB",
        flagged: true,
      },
      {
        id: "b-early",
        accountId: "B",
        occurredOn: "2026-11-17",
        amountMinor: 7700,
        currency: "RUB",
        flagged: true,
      },
      // An unflagged charge of the same amount must not steal the leg.
      {
        id: "a-shop",
        accountId: "A",
        occurredOn: "2026-10-13",
        amountMinor: -15400,
        currency: "RUB",
        flagged: false,
      },
      {
        id: "a-self",
        accountId: "A",
        occurredOn: "2026-10-13",
        amountMinor: -15400,
        currency: "RUB",
        flagged: true,
      },
      {
        id: "b-in",
        accountId: "B",
        occurredOn: "2026-10-13",
        amountMinor: 15400,
        currency: "RUB",
        flagged: true,
      },
    ])
    expect(pairs).toEqual(
      expect.arrayContaining([
        ["a-early", "b-early"],
        ["a-late", "b-late"],
        ["a-self", "b-in"],
      ])
    )
    expect(pairs).toHaveLength(3)
  })

  it("matches identical charges to identical payments one to one", async () => {
    const out = [1, 2, 3].map((n) => ({
      id: `e${n}`,
      accountId: "A",
      occurredOn: "2026-10-15",
      amountMinor: -187500,
      currency: "RUB",
    }))
    const pays = [1, 2].map((n) => ({
      id: `p${n}`,
      paidOn: "2026-10-15",
      amountMinor: 187500,
      currency: "RUB",
      methodAccountId: null,
    }))
    expect(matchPayments(out, pays)).toHaveLength(2)
    // A payment made with another account's card is not matched.
    expect(
      matchPayments(out, [{ ...pays[0], methodAccountId: "B" }])
    ).toHaveLength(0)
  })

  it("counts a matched subscription charge once and never counts transfers", async () => {
    const entry = (
      id: string,
      amountMinor: number,
      purpose: Entry["splits"][number]["purpose"],
      extra: Partial<Entry["splits"][number]> = {}
    ): Entry => ({
      id,
      accountId: "A",
      occurredOn: "2026-10-23",
      occurredAt: null,
      postedOn: null,
      state: "posted",
      amountMinor,
      currency: "RUB",
      merchantMinor: null,
      merchantCurrency: null,
      methodId: null,
      description: id,
      counterparty: null,
      mcc: null,
      bankCategory: null,
      cashbackMinor: null,
      payee: null,
      title: id,
      note: null,
      importId: null,
      budgetId: null,
      offBudget: false,
      splits: [
        {
          id: `s-${id}`,
          amountMinor,
          purpose,
          categoryId: purpose === "spend" ? "cat-taxi" : null,
          partyId: null,
          transferGroup: null,
          paymentId: null,
          reimburseById: null,
          manual: false,
          ruleId: null,
          shareOf: null,
          note: null,
          ...extra,
        },
      ],
    })
    const { months } = spendingByMonth({
      entries: [
        entry("taxi", -50000, "spend"),
        entry("sub", -187500, "subscription", { paymentId: "p1" }),
        entry("move", -1000000, "transfer"),
        entry("in", 1000000, "transfer"),
      ],
      payments: [
        {
          id: "p1",
          paidOn: "2026-10-23",
          amountMinor: 187500,
          currency: "RUB",
          refund: false,
        },
        {
          id: "p2",
          paidOn: "2026-10-25",
          amountMinor: 100000,
          currency: "RUB",
          refund: false,
        },
      ],
      convert: (a) => a,
    })
    const t = months.get("2026-10")!
    expect(t.everydayMinor).toBe(50000)
    expect(t.subscriptionsMinor).toBe(187500 + 100000)
    expect(t.transfersMinor).toBe(1000000)
    expect(t.incomeMinor).toBe(0)
  })
})

describe("shared bills", () => {
  it("treats a friend's transfer after a bigger café bill as their share", async () => {
    const { matchSharedBills } = await import("../shared/spending")
    const bills = [
      {
        id: "cafe",
        occurredOn: "2026-11-15",
        amountMinor: -294000,
        currency: "RUB",
        categoryId: "cat-restaurants",
      },
      {
        id: "metro",
        occurredOn: "2026-11-16",
        amountMinor: -7700,
        currency: "RUB",
        categoryId: "cat-public_transport",
      },
    ]
    const shares = [
      {
        id: "max",
        occurredOn: "2026-11-17",
        amountMinor: 175500,
        currency: "RUB",
      },
      {
        id: "anna",
        occurredOn: "2026-11-17",
        amountMinor: 100000,
        currency: "RUB",
      },
      // Too much is left over: not a share of this bill.
      {
        id: "big",
        occurredOn: "2026-11-17",
        amountMinor: 50000,
        currency: "RUB",
      },
      // Too late.
      {
        id: "late",
        occurredOn: "2026-11-25",
        amountMinor: 1000,
        currency: "RUB",
      },
    ]
    expect(matchSharedBills(shares, bills)).toEqual([
      ["max", "cafe"],
      ["anna", "cafe"],
    ])
  })
})

describe("more banks", () => {
  it("parses Sber PDF text: header and detail lines, signs and card", async () => {
    const { parsePdfLines } = await import("../server/importers")
    const lines = [
      "СберБанк",
      "Номер счёта 40800 00000 00000 00003",
      "2. РАСШИФРОВКА ОПЕРАЦИЙ",
      "05.11.2026 09:15 Прочие операции +107 841,00 112 031,82",
      "05.11.2026 521757 Заработная плата. Операция по счету ****5685",
      "30.10.2026 18:02 Транспорт 46,00 4 190,82",
      "30.10.2026 804274 TRANSKART.RU KAZAN RUS. Операция по карте ****5838",
      "Продолжение на следующей странице",
    ]
    const p = parsePdfLines(lines)
    expect(p.format).toBe("sber-pdf")
    const [g] = p.groups
    expect(g.identifiers).toEqual(["40800000000000000003", "*5685", "*5838"])
    expect(
      g.rows.map((r) => [
        r.amountMinor,
        r.description,
        r.bankCategory,
        r.occurredAt,
      ])
    ).toEqual([
      [10784100, "Заработная плата", "Прочие операции", "2026-11-05T09:15:00"],
      [-4600, "TRANSKART.RU KAZAN RUS", "Транспорт", "2026-10-30T18:02:00"],
    ])
  })

  it("reads other banks' CSV by their column names (credit/debit columns, header below a preamble)", async () => {
    const vtb = [
      "Выписка по счёту;;;",
      "Номер счёта;40800000000000000004;;",
      "Дата операции;Дата обработки;Сумма операции;Валюта операции;Сумма пересчитанная в валюту счета;Валюта счета;Основание;Статус",
      "18.11.2026 12:30:00;19.11.2026;-1 250,30;RUB;-1 250,30;RUB;Оплата товаров SHOP;Исполнена",
      "17.11.2026 09:00:00;17.11.2026;5 000,00;RUB;5 000,00;RUB;Зачисление;Исполнена",
    ].join("\n")
    const p = await parseStatement(new TextEncoder().encode(vtb))
    expect(p.format).toBe("csv")
    expect(
      p.groups[0].rows.map((r) => [r.occurredOn, r.amountMinor, r.description])
    ).toEqual([
      ["2026-11-18", -125030, "Оплата товаров SHOP"],
      ["2026-11-17", 500000, "Зачисление"],
    ])
    const business = [
      "Дата;Сумма по дебету;Сумма по кредиту;Назначение платежа",
      "01.11.2026;300,00;;Комиссия",
      "02.11.2026;;1000,00;Оплата по счёту",
    ].join("\n")
    const b = await parseStatement(new TextEncoder().encode(business))
    expect(b.groups[0].rows.map((r) => r.amountMinor)).toEqual([-30000, 100000])
  })

  it("extracts text from a real PDF", async () => {
    const { pdfLines } = await import("../server/importers/pdf")
    // A minimal one-page PDF with two lines of text.
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
      "STREAM",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    const content =
      "BT /F1 12 Tf 20 150 Td (05.11.2026 09:15 Test +1,00 2,00) Tj 0 -20 Td (Second line) Tj ET"
    let pdf = "%PDF-1.4\n"
    const offsets: number[] = []
    objects.forEach((body, i) => {
      offsets.push(pdf.length)
      const value =
        body === "STREAM"
          ? `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
          : body
      pdf += `${i + 1} 0 obj\n${value}\nendobj\n`
    })
    const xref = pdf.length
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
    expect(await pdfLines(new TextEncoder().encode(pdf))).toEqual([
      "05.11.2026 09:15 Test +1,00 2,00",
      "Second line",
    ])
  })

  it("parses malformed unclosed <c > XML in XLSX linearly without ReDoS hang", () => {
    const sheet = `<worksheet><sheetData><row>${"<c >".repeat(50_000)}</row></sheetData></worksheet>`
    const bytes = zipSync({ "xl/worksheets/sheet1.xml": strToU8(sheet) })
    const started = performance.now()
    const rows = readFirstSheet(bytes)
    expect(performance.now() - started).toBeLessThan(200)
    expect(rows).toEqual([[]])
  })

  it("handles decimal precision, scientific notation, RUB alias, invalid currency, empty op currency, and multi-currency grouping", async () => {
    expect(amountMinor("12.349999999999999", "USD")).toBe(1235)
    expect(amountMinor("1.5E+3", "USD")).toBe(150000)

    expect(() => amountMinor("10.00", "ZZZ")).toThrow(StatementError)
    await expect(
      parseStatement(
        enc(
          [
            "Date;Amount;Currency;Description",
            "2026-03-01;-10.00;ZZZ;Invalid",
          ].join("\n")
        )
      )
    ).rejects.toThrow(StatementError)

    // "РУБ" normalizes to "RUB" and generic CSV groups rows per currency.
    const multiGeneric = await parseStatement(
      enc(
        [
          "Date;Amount;Currency;Description",
          "2026-03-01;-100.00;РУБ;Кофе",
          "2026-03-02;-25.50;USD;Cloud",
        ].join("\n")
      )
    )
    expect(multiGeneric.groups.map((g) => g.currency).sort()).toEqual([
      "RUB",
      "USD",
    ])
    expect(
      multiGeneric.groups.find((g) => g.currency === "RUB")?.rows[0].amountMinor
    ).toBe(-10000)
    expect(
      multiGeneric.groups.find((g) => g.currency === "USD")?.rows[0].amountMinor
    ).toBe(-2550)

    // T-Bank CSV: empty operation currency inherits account currency (USD),
    // and same account name in two currencies splits into two groups.
    const tbankMulti = [
      '"Имя счёта";"Номер карты";"Дата операции";"Сумма операции";"Валюта операции";"Сумма в валюте счёта";"Валюта счёта";"Статус";"Категория по-умолчанию";"Ваша категория";"MCC";"Описание"',
      '"Travel";"*2222";"19.11.2026 12:00:00";"-15,00";"";"-15,00";"USD";"Ок";"Сервис";"";"5734";"Cloud USD"',
      '"Travel";"*2222";"19.11.2026 13:00:00";"-500,00";"РУБ";"-500,00";"РУБ";"Ок";"Транспорт";"";"4111";"Metro RUB"',
    ].join("\r\n")
    const parsedTbank = await parseStatement(enc(tbankMulti))
    expect(parsedTbank.groups.map((g) => g.currency).sort()).toEqual([
      "RUB",
      "USD",
    ])
    const usdRow = parsedTbank.groups.find((g) => g.currency === "USD")!.rows[0]
    expect(usdRow.currency).toBe("USD")
    expect(usdRow.merchantCurrency).toBeNull()
    expect(usdRow.merchantMinor).toBeNull()

    // Alfa CSV: same account number with rows in two currencies groups per (account, currency).
    const alfaMulti = [
      "operationDate,transactionDate,accountName,accountNumber,cardName,cardNumber,merchant,amount,currency,status,category,mcc,type,comment,bonusValue,bonusTitle",
      '19.11.2026,19.11.2026,"Мультивалютный",40800000000000000099,,,"Shop RU",100,РУБ,Выполнен,"Прочие расходы",,Списание,,,',
      '19.11.2026,19.11.2026,"Мультивалютный",40800000000000000099,,,"Shop US",10,USD,Выполнен,"Прочие расходы",,Списание,,,',
    ].join("\n")
    const parsedAlfa = await parseStatement(enc(alfaMulti))
    expect(parsedAlfa.groups.map((g) => g.currency).sort()).toEqual([
      "RUB",
      "USD",
    ])
  })

  it("preserves split sum invariant when a multi-split pending entry resizes on settlement", async () => {
    const { eq } = await import("drizzle-orm")
    const { createDb, runMigrations } = await import("../server/db/client")
    const { splits } = await import("../server/db/schema")
    const { Store } = await import("../server/store")
    const { SpendingStore } = await import("../server/spending")
    const { moneyAccountInput } = await import("../shared/spending")
    const { db } = createDb(":memory:")
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const spending = new SpendingStore(db, store)
    const acc = spending.createAccount(
      moneyAccountInput.parse({ name: "Card", currency: "USD" })
    )
    const alfaXlsx = (status: string, amount: string, postedOn: string) =>
      xlsx([
        ["Выписка по счету"],
        ["Номер счёта", "40800000000000000042"],
        ["Валюта счёта", "USD"],
        ["Тип счёта", "Текущий счёт"],
        [
          "Дата операции",
          "Дата проводки",
          "Код",
          "Категория",
          "Описание",
          "Сумма в валюте счёта",
          "Статус",
        ],
        ["01.04.2026", postedOn, "HOLD-42", "Отели", "HOTEL", amount, status],
      ])
    await spending.commitImport(
      alfaXlsx("В обработке", "-100.00", ""),
      "hold.xlsx",
      { "alfa:40800000000000000042": acc.id }
    )
    const hold = spending.listEntries()[0]
    expect(hold.state).toBe("pending")
    // Split the pending entry into 3 unequal parts summing to -10000.
    db.delete(splits).where(eq(splits.entryId, hold.id)).run()
    db.insert(splits)
      .values([
        { id: "sp-1", entryId: hold.id, amountMinor: -5000, purpose: "spend" },
        { id: "sp-2", entryId: hold.id, amountMinor: -3333, purpose: "spend" },
        { id: "sp-3", entryId: hold.id, amountMinor: -1667, purpose: "spend" },
      ])
      .run()
    // Settlement arrives with a resized amount that produces rounding remainder.
    await spending.commitImport(
      alfaXlsx("Выполнен", "-105.01", "03.04.2026"),
      "settled.xlsx",
      { "alfa:40800000000000000042": acc.id }
    )
    const settled = spending.listEntries().find((e) => e.id === hold.id)!
    expect(settled.state).toBe("posted")
    expect(settled.amountMinor).toBe(-10501)
    expect(settled.splits).toHaveLength(3)
    expect(settled.splits.reduce((s, x) => s + x.amountMinor, 0)).toBe(-10501)
  })

  it("deduplicates re-imported rows whose legacy DB fingerprint used truncated minor units", async () => {
    const { createHash } = await import("node:crypto")
    const { createDb, runMigrations } = await import("../server/db/client")
    const { entries, splits } = await import("../server/db/schema")
    const { Store } = await import("../server/store")
    const { SpendingStore } = await import("../server/spending")
    const { moneyAccountInput } = await import("../shared/spending")
    const { db } = createDb(":memory:")
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const spending = new SpendingStore(db, store)
    const acc = spending.createAccount(
      moneyAccountInput.parse({ name: "Legacy Card", currency: "RUB" })
    )
    // Simulate a row imported by an older Dues release that truncated
    // -12.349999999999999 to -1234 instead of rounding to -1235.
    const legacyBase = "2026-04-10|-1234|RUB|coffeeshop|#0"
    const legacyFp = createHash("sha256")
      .update(legacyBase)
      .digest("base64url")
      .slice(0, 32)
    db.insert(entries)
      .values({
        id: "legacy-1",
        accountId: acc.id,
        occurredOn: "2026-04-10",
        amountMinor: -1234,
        currency: "RUB",
        description: "Coffee Shop",
        fingerprint: legacyFp,
      })
      .run()
    db.insert(splits)
      .values({
        id: "legacy-s1",
        entryId: "legacy-1",
        amountMinor: -1234,
        purpose: "spend",
      })
      .run()

    const csv = enc(
      [
        "date,description,amount,currency",
        "2026-04-10,Coffee Shop,-12.349999999999999,RUB",
        "2026-04-11,Bakery,-50.00,RUB",
      ].join("\n")
    )
    const preview = await spending.previewImport(csv, {
      "csv:statement": acc.id,
    })
    expect(preview.groups[0].newRows).toBe(1)

    const committed = await spending.commitImport(csv, "overlap.csv", {
      "csv:statement": acc.id,
    })
    expect(committed.batches[0].rowsNew).toBe(1)
    const all = spending.listEntries()
    expect(all).toHaveLength(2)
    expect(all.filter((e) => e.description === "Coffee Shop")).toHaveLength(1)
  })

  it("never takes a rounded amount in scientific notation for an older import", async () => {
    const { createHash } = await import("node:crypto")
    const { createDb, runMigrations } = await import("../server/db/client")
    const { entries, splits } = await import("../server/db/schema")
    const { Store } = await import("../server/store")
    const { SpendingStore } = await import("../server/spending")
    const { moneyAccountInput } = await import("../shared/spending")
    const { db } = createDb(":memory:")
    runMigrations(db, "drizzle")
    const store = new Store(db)
    const spending = new SpendingStore(db, store)
    const acc = spending.createAccount(
      moneyAccountInput.parse({ name: "Sheet Card", currency: "RUB" })
    )
    // A real operation of -12,34, imported before.
    const fingerprint = createHash("sha256")
      .update("2026-04-10|-1234|RUB|coffeeshop|#0")
      .digest("base64url")
      .slice(0, 32)
    db.insert(entries)
      .values({
        id: "earlier-1",
        accountId: acc.id,
        occurredOn: "2026-04-10",
        amountMinor: -1234,
        currency: "RUB",
        description: "Coffee Shop",
        fingerprint,
      })
      .run()
    db.insert(splits)
      .values({
        id: "earlier-s1",
        entryId: "earlier-1",
        amountMinor: -1234,
        purpose: "spend",
      })
      .run()
    // Another one of -12,349 the same day, written as a spreadsheet writes
    // floats. Older releases could not read scientific notation at all, so
    // no earlier import of it can carry the truncated -1234: it is new.
    const csv = enc(
      [
        "date,description,amount,currency",
        "2026-04-10,Coffee Shop,-1.2349E+1,RUB",
      ].join("\n")
    )
    const preview = await spending.previewImport(csv, {
      "csv:statement": acc.id,
    })
    expect(preview.groups[0].newRows).toBe(1)
    await spending.commitImport(csv, "sheet.csv", { "csv:statement": acc.id })
    expect(
      spending
        .listEntries()
        .filter((e) => e.description === "Coffee Shop")
        .map((e) => e.amountMinor)
        .sort((a, b) => a - b)
    ).toEqual([-1235, -1234])
  })
})
