import {
  clipText,
  MAX_STATEMENT_BYTES,
  STATEMENT_TEXT_MAX,
} from "../../shared/limits"
import { createHash } from "node:crypto"
import { isIsoDate, type IsoDate } from "../../shared/dates"
import { isCurrencyCode, MAX_MINOR, minorDigits } from "../../shared/money"
import type { EntryState, MoneyAccountKind } from "../../shared/spending"
import { StatementError } from "./errors"
import { pdfLines, StatementReaderFault, StatementWorkerMissing } from "./pdf"
import { isXlsx, readFirstSheet } from "./xlsx"

/*
 * Bank statement importers. Each format turns a file into groups of staged
 * rows, one group per bank account in the file. Rows keep the bank's text
 * verbatim; meaning is decided later by rules and matching.
 */

export type StagedRow = {
  occurredOn: IsoDate
  occurredAt: string | null
  postedOn: IsoDate | null
  state: EntryState
  /** Signed, in the account currency: outflows are negative. */
  amountMinor: number
  currency: string
  merchantMinor: number | null
  merchantCurrency: string | null
  description: string
  counterparty: string | null
  mcc: string | null
  bankCategory: string | null
  bankRef: string | null
  cashbackMinor: number | null
  cardLast4: string | null
  fingerprint: string
  /**
   * Pre-rounding fingerprint when a statement amount rounded up from the
   * truncated value older Dues releases stored; checked on import dedup so
   * overlapping re-imports do not duplicate older rows.
   */
  legacyFingerprint?: string
  raw: Record<string, string>
}

export type StagedGroup = {
  /** Stable key of the bank account inside this file. */
  key: string
  institution: string
  name: string
  kind: MoneyAccountKind
  currency: string
  /** Account numbers and card endings that identify the account. */
  identifiers: string[]
  rows: StagedRow[]
  periodFrom: IsoDate | null
  periodTo: IsoDate | null
}

export type ParsedStatement = { format: StatementFormat; groups: StagedGroup[] }
export type StatementFormat =
  "tbank-csv" | "tbank-pdf" | "alfa-csv" | "alfa-xlsx" | "sber-pdf" | "csv"

export { StatementBusyError, StatementError } from "./errors"

export { MAX_STATEMENT_BYTES }
const MAX_ROWS = 50_000

const isPdf = (b: Uint8Array) =>
  b.length > 4 &&
  b[0] === 0x25 &&
  b[1] === 0x50 &&
  b[2] === 0x44 &&
  b[3] === 0x46

export async function parseStatement(
  bytes: Uint8Array
): Promise<ParsedStatement> {
  if (bytes.length > MAX_STATEMENT_BYTES)
    throw new StatementError("The file is too large")
  if (isPdf(bytes)) {
    let lines: string[]
    try {
      lines = await pdfLines(bytes)
    } catch (error) {
      // The file's own trouble is said as it is; a library failure on it
      // means it cannot be read. A release missing its worker, or code the
      // worker needs, is the server's fault, not the file's.
      if (
        error instanceof StatementError ||
        error instanceof StatementWorkerMissing ||
        error instanceof StatementReaderFault
      )
        throw error
      throw new StatementError("Unreadable PDF")
    }
    return parsePdfLines(lines)
  }
  if (isXlsx(bytes)) {
    let rows: string[][]
    try {
      rows = readFirstSheet(bytes)
    } catch (error) {
      throw new StatementError(
        error instanceof Error ? error.message : "Unreadable spreadsheet"
      )
    }
    if (
      rows.some((r) => r.some((c) => /альфа-?сч|альфа-банк/i.test(c))) ||
      rows.some((r) => r[0] === "Выписка по счету")
    )
      return alfaXlsx(rows)
    throw new StatementError("Unknown spreadsheet layout")
  }
  const text = decodeText(bytes)
  const firstLine = text.slice(0, text.search(/\r?\n/) >>> 0 || text.length)
  if (/operationDate/.test(firstLine) && /accountNumber/.test(firstLine))
    return alfaCsv(parseCsv(text, ","))
  if (
    /Дата операции/.test(firstLine) &&
    /;/.test(firstLine) &&
    /(Сумма в валюте счёта|Сумма платежа)/.test(firstLine) &&
    /Описание/.test(firstLine)
  )
    return tbankCsv(parseCsv(text, ";"))
  return genericCsv(text)
}

/** PDF statements by their text. */
export function parsePdfLines(lines: string[]): ParsedStatement {
  const text = lines.slice(0, 80).join("\n")
  if (
    /ТБАНК|Т-Банк|TBANK/i.test(text) &&
    /Справка о движении средств/i.test(text)
  )
    return tbankPdf(lines)
  if (
    /сбер|sberbank|РАСШИФРОВКА ОПЕРАЦИЙ|Операция по (карте|сч[её]ту)/i.test(
      text
    ) ||
    lines.some((l) => /Операция по (карте|сч[её]ту)/.test(l))
  )
    return sberPdf(lines)
  throw new StatementError(
    "Unknown PDF statement; export CSV or XLSX if your bank offers it"
  )
}

/* --------------------------------- T-Bank --------------------------------- */

// "Справка о движении средств" from the T-Bank app or site. Each operation
// is a line with the operation and posting dates, the amount in the
// operation's currency and in the card's, the start of the description and
// the card's last digits (or a dash), then a line with both times and the
// rest of the description; long descriptions continue on further lines.
const TBANK_SYMBOL: Record<string, string> = {
  "₽": "RUB",
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "¥": "CNY",
}
/**
 * An amount as statements print it: digits in groups of three after the
 * first, two decimals. Every repeat here takes characters the next item
 * cannot, so a line of digits and spaces is read in one pass instead of
 * every way of splitting it.
 */
const amount = (decimal: string) =>
  String.raw`\d+(?:[ \u00a0]\d{3})*${decimal}\d{2}`
/**
 * An amount that starts where its run of digit groups starts: tried at
 * every position of a line, it costs one pass over each run, not one per
 * digit of it.
 */
const amountAnywhere = (decimal: string) =>
  String.raw`(?<!\d[ \u00a0]?)${amount(decimal)}`
const TBANK_AMOUNT = String.raw`([+\-−]\s?${amount("[.,]")})\s*([₽$€£¥]|[A-Z]{3})`
const TBANK_ROW = new RegExp(
  String.raw`^(\d{2}\.\d{2}\.\d{4})\s+(\d{2}\.\d{2}\.\d{4})\s+${TBANK_AMOUNT}\s+${TBANK_AMOUNT}\s+(.*?)\s*(?:\s(\d{4})|\s[—–-])?$`
)
const TBANK_TOTAL = new RegExp(amountAnywhere("[.,]"))
const TBANK_TIMES = /^(\d{2}:\d{2})\s+(\d{2}:\d{2})(?:\s+(.*))?$/
// Page furniture between operations: column headers, the bank's footer,
// page numbers and the totals at the end.
const TBANK_SKIP =
  /^(Дата и время|операции\s+списания|АО «ТБанк»|БИК |\d{1,3}$|Пополнения:|Расходы:|С уважением|Руководитель)/

function tbankPdf(lines: string[]): ParsedStatement {
  const clean = lines.map((l) =>
    l
      .replace(/[\u00a0\u202f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  )
  const account = clean
    .map((l) => /Номер лицевого сч[её]та:?\s*(\d{10,})/i.exec(l)?.[1])
    .find(Boolean)
  const currencyOf = (sign: string) =>
    requireCurrency(normCurrency(TBANK_SYMBOL[sign] ?? sign))
  const groups = new Map<string, StagedGroup>()
  const groupFor = (currency: string) => {
    let group = groups.get(currency)
    if (!group) {
      group = {
        key: `tbank-pdf:${account ?? "card"}:${currency}`,
        institution: "T-Bank",
        name: "T-Bank",
        kind: "card",
        currency,
        identifiers: account ? [account] : [],
        rows: [],
        periodFrom: null,
        periodTo: null,
      }
      groups.set(currency, group)
    }
    return group
  }
  let open: { row: StagedRow; group: StagedGroup } | null = null
  let parts: string[] = []
  let timed = false
  const close = () => {
    if (open) {
      open.row.description = parts.join(" ").replace(/\s+/g, " ").trim()
      open.group.rows.push(open.row)
    }
    open = null
    parts = []
    timed = false
  }
  let started = false
  for (const line of clean) {
    if (!started) {
      if (line.startsWith("Движение средств за период")) started = true
      continue
    }
    if (TBANK_SKIP.test(line)) continue
    const row = TBANK_ROW.exec(line)
    if (row) {
      close()
      const opCurrency = currencyOf(row[4])
      const cardCurrency = currencyOf(row[6])
      const amount = amountMinor(row[5], cardCurrency)
      const date = ruDate(row[1])
      if (amount === null || !date) continue
      const original = amountMinor(row[3], opCurrency)
      const card = row[8] ?? null
      const group = groupFor(cardCurrency)
      if (card && !group.identifiers.includes(`*${card}`))
        group.identifiers.push(`*${card}`)
      parts = [row[7]]
      open = {
        group,
        row: {
          occurredOn: date,
          occurredAt: null,
          postedOn: ruDate(row[2]),
          state: "posted",
          amountMinor: amount,
          currency: cardCurrency,
          merchantMinor: opCurrency !== cardCurrency ? original : null,
          merchantCurrency: opCurrency !== cardCurrency ? opCurrency : null,
          description: "",
          counterparty: null,
          mcc: null,
          bankCategory: null,
          bankRef: null,
          cashbackMinor: null,
          cardLast4: card,
          fingerprint: "",
          raw: { line },
        },
      }
      continue
    }
    if (!open) continue
    const times = TBANK_TIMES.exec(line)
    if (times && !timed) {
      timed = true
      open.row.occurredAt = `${open.row.occurredOn}T${times[1]}:00`
      if (times[3]) parts.push(times[3])
      continue
    }
    parts.push(line)
  }
  close()
  const list = [...groups.values()]
  // The statement ends with its own totals: a row the text did not yield
  // shows up as a difference, and a partial import is worse than none.
  if (list.length <= 1) {
    const group = list[0] ?? groupFor("RUB")
    const total = (label: RegExp) => {
      const line = clean.find((l) => label.test(l))
      const value = line ? TBANK_TOTAL.exec(line.replace(label, ""))?.[0] : null
      return value ? amountMinor(value, group.currency) : null
    }
    const inflow = total(/^Пополнения:/)
    const outflow = total(/^Расходы:/)
    const sum = (sign: 1 | -1) =>
      group.rows
        .filter((r) => Math.sign(r.amountMinor) === sign)
        .reduce((s, r) => s + Math.abs(r.amountMinor), 0)
    if (
      (inflow !== null && inflow !== sum(1)) ||
      (outflow !== null && outflow !== sum(-1))
    )
      throw new StatementError(
        "Could not read every operation of this T-Bank statement (its totals do not match); export CSV from the T-Bank website instead"
      )
  }
  const multi = list.length > 1
  for (const group of list) {
    if (!multi) group.key = `tbank-pdf:${account ?? "card"}`
    const suffix = group.identifiers.length
      ? ` ··${(group.identifiers.find((i) => i.startsWith("*")) ?? group.identifiers[0]).slice(-4)}`
      : ""
    group.name = multi ? `T-Bank${suffix} ${group.currency}` : `T-Bank${suffix}`
  }
  return finish("tbank-pdf", list)
}

/* ---------------------------------- Sber ---------------------------------- */

// Layout as described by dvarkless/russian-bank-pdf-parser (MIT): every
// operation is a header line (date, time, category, signed amount, balance)
// followed by a line with the processing date, the authorisation code and
// the merchant (and, for a purchase abroad, its amount in that currency).
// Credits carry "+", debits no sign. Operations follow the "Расшифровка
// операций" heading, usually newest first. Before it, a summary gives the
// balances at the start and end of the period and the period's totals, in
// layouts that changed over the years (after Ev2geny/Sberbank2Excel, MIT):
//
//   ОСТАТОК НА 01.10.2026 ВСЕГО ПОПОЛНЕНИЙ ВСЕГО СПИСАНИЙ ОСТАТОК НА 31.10.2026
//   10 000,00 107 841,00 5 809,18 112 031,82
//
// A header is read from its end: the balance, then the amount. The amount's
// digit groups may follow a category that ends in a number ("Связь 4 500,00"
// is 4 500,00 or, under "Связь 4", 500,00), so every amount of a thousand
// or more has two readings. See docs/architecture.md (Decisions) for how
// one is chosen without guessing: the balance before the operation, the
// summary, and Sber's own category names, or else the file is refused.
// A header that cannot be read, an operation without its second line, a
// second line without its operation, or operations that do not add up to
// the summary refuse the file: an operation dropped or misread would
// otherwise go unnoticed.
/** A line that starts like an operation header: date, time, the rest. */
const SBER_HEAD = /^(\d{2}\.\d{2}\.\d{4}) (\d{2}:\d{2}(?::\d{2})?) (.+)$/
const SBER_DETAIL = /^(\d{2}\.\d{2}\.\d{4})\s+(\d{6})\s+(.+)$/
const SBER_SUFFIX =
  /\s*\.{1,2}\s*Операция по (?:карте|сч[её]ту)(?:\s*\*{4}(\d{4}))?\s*$/
/** Where the operations start, when the statement has the heading. */
const SBER_OPERATIONS = /РАСШИФРОВКА ОПЕРАЦИЙ/i
/**
 * A summary column: a balance at a day, an incoming or outgoing balance, a
 * total. The bank's own charges come first so that they are not read as
 * all charges.
 */
const SBER_SUMMARY =
  /((?:всего|сумма) списаний банка|остаток(?: средств| по сч[её]ту)? на \d{2}\.\d{2}\.\d{4}|(?:входящий|исходящий) остаток(?: на \d{2}\.\d{2}\.\d{4})?|(?:всего|сумма) (?:пополнений|списаний)|(?:пополнение|списание)(?![а-яё]))/i
/** The last digit group of an amount, with its decimals. */
const DECIMAL_GROUP = /^([+-]?)(\d+),(\d{2})$/
/** The account's own currency written after an amount. */
const RUB_MARK = /^(?:₽|rub|rur|руб\.?|р\.)$/i
const SBER_SYMBOL: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP" }

/**
 * Category names Sber prints, as format knowledge: an amount that two
 * readings split differently is taken under the reading whose category is
 * one of these, when only one is (see `sberReading`). A name missing here
 * can only make a file be refused, never misread. Collected from the public
 * statements and fixtures of dvarkless/russian-bank-pdf-parser (MIT) and
 * Ev2geny/Sberbank2Excel (MIT). Lowercase, single spaces, ё as е.
 */
const SBER_CATEGORIES = new Set([
  "все для дома",
  "выдача наличных",
  "неизвестная категория(+)",
  "отдых и развлечения",
  "перевод с карты",
  "прочие операции",
  "прочие расходы",
  "путешествия",
  "рестораны и кафе",
  "транспорт",
])
const categoryKey = (name: string) =>
  name.replace(/\s+/g, " ").trim().toLocaleLowerCase("ru").replace(/ё/g, "е")

/** A foreign currency written after an amount, or null. */
function foreignCurrency(token: string | undefined): string | null {
  const code = token ? (SBER_SYMBOL[token] ?? token) : ""
  return /^[A-Z]{3}$/.test(code) &&
    code !== "RUB" &&
    code !== "RUR" &&
    isCurrencyCode(code)
    ? code
    : null
}

type SberHeader = {
  line: number
  date: IsoDate
  time: string
  balance: number
  /** Ways to read the category and amount, the most digit groups first. */
  readings: SberReading[]
  /** The amount in the currency of a purchase abroad, when printed here. */
  foreign: SberForeign | null
  /** Such an amount that cannot be read, kept as text for the description. */
  foreignText: string | null
  detail?: {
    line: string
    postedOn: IsoDate | null
    auth: string
    text: string
    /** The text as printed, an amount abroad included. */
    raw: string
    foreign: SberForeign | null
  }
}

/**
 * One way to read a header's category and amount. `credit` keeps the side
 * of an amount of zero, which its number cannot: "+0,00" is a credit.
 */
type SberReading = { category: string; amount: number; credit: boolean }

/** An amount abroad: unsigned, or with the sign the bank printed. */
type SberForeign = { minor: number; currency: string; sign: string }

/**
 * Hundredths of an amount (as `sberGroups` reads every amount) in the minor
 * units of `currency`, or null when its fraction is finer than they go
 * (150,50 JPY), which is no amount to round, or when it is more than the
 * ledger holds.
 */
function foreignMinor(hundredths: number, currency: string): number | null {
  const digits = minorDigits(currency)
  let minor: number
  if (digits >= 2) minor = hundredths * 10 ** (digits - 2)
  else {
    const step = 10 ** (2 - digits)
    if (hundredths % step !== 0) return null
    minor = hundredths / step
  }
  return Number.isSafeInteger(minor) && minor <= MAX_MINOR ? minor : null
}

/** Tokens that are an amount as Sber writes one, whatever its size. */
const AMOUNT_SHAPE = (tokens: string[]) =>
  tokens.length > 0 &&
  DECIMAL_GROUP.test(tokens[tokens.length - 1]) &&
  tokens
    .slice(0, -1)
    .every((t, i) => /^[+-]?\d+$/.test(t) || (i === 0 && /^[+-]$/.test(t)))

/**
 * `[sign]d[ ddd…],dd` split into its tokens: the sign and the kopecks, or
 * null when they are no amount as Sber writes one. A sign may stand alone
 * before the first digit group (`- 1 000,00`).
 */
function sberGroups(tokens: string[]): { sign: string; minor: number } | null {
  if (tokens.length > 1 && /^[+-]$/.test(tokens[0]))
    tokens = [tokens[0] + tokens[1], ...tokens.slice(2)]
  const last = DECIMAL_GROUP.exec(tokens[tokens.length - 1])
  if (!last) return null
  let sign = last[1]
  let digits = last[2]
  if (tokens.length > 1) {
    const first = /^([+-]?)([1-9]\d{0,2})$/.exec(tokens[0])
    const middle = tokens.slice(1, -1)
    if (
      !first ||
      sign ||
      !/^\d{3}$/.test(digits) ||
      middle.some((t) => !/^\d{3}$/.test(t))
    )
      return null
    sign = first[1]
    digits = first[2] + middle.join("") + digits
  } else if (/^0\d/.test(digits)) return null
  const minor = amountMinor(`${digits},${last[3]}`, "RUB")
  return minor === null ? null : { sign, minor: Math.abs(minor) }
}

/** A balance or total as Sber writes one, signed, or null. */
function sberAmount(tokens: string[]): number | null {
  const amount = sberGroups(tokens)
  if (!amount) return null
  // `-0,00` is no amount below zero.
  return amount.sign === "-" && amount.minor ? -amount.minor : amount.minor
}

/**
 * Amounts written one after another ("10 000,00 5 100,00"): each ends at
 * its decimals, so the split is certain. Null when the text is anything
 * else. A colon and the account's currency around them are no part.
 */
function sberAmounts(text: string): number[] | null {
  const tokens = text
    .replace(/:/g, " ")
    .split(" ")
    .filter((t) => t && !RUB_MARK.test(t))
  const out: number[] = []
  let from = 0
  for (let i = 0; i < tokens.length; i++) {
    if (!DECIMAL_GROUP.test(tokens[i])) continue
    const amount = sberAmount(tokens.slice(from, i + 1))
    if (amount === null) return null
    out.push(amount)
    from = i + 1
  }
  return from === tokens.length && out.length ? out : null
}

type SberSummary = {
  opening: number | null
  closing: number | null
  /** Money in less money out over the period, from its totals. */
  net: number | null
}

/**
 * What the summary says, each part null when the statement does not say it
 * once and clearly. Its columns are labelled on one line and their values
 * follow on the next, in the same order, or each value follows its label;
 * a summary may also take several lines, one figure each. Balances at two
 * days are ordered by day, not by where they stand.
 */
function sberSummary(lines: string[]): SberSummary {
  const openings: number[] = []
  const closings: number[] = []
  const dated: { day: string; amount: number }[] = []
  const inflow: number[] = []
  const outflow: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(SBER_SUMMARY)
    // split() with a capture: text, label, text, label, …, text.
    const labels = parts
      .filter((_, k) => k % 2 === 1)
      .map((l) => categoryKey(l))
    if (!labels.length) continue
    const texts = parts.filter((_, k) => k % 2 === 0)
    const blank = (text: string) => !text.replace(/[:\s]/g, "")
    // Text before the first label is a column of ours we cannot name:
    // its figure would run into the first one.
    if (!blank(texts[0])) continue
    const after = texts.slice(1)
    let values: (number | null)[] | null = null
    if (after.every((text) => !blank(text)))
      values = after.map((text) => {
        const amounts = sberAmounts(text)
        return amounts?.length === 1 ? amounts[0] : null
      })
    else if (after.every(blank)) values = sberAmounts(lines[i + 1] ?? "")
    if (!values || values.length !== labels.length || values.includes(null))
      continue
    labels.forEach((label, k) => {
      const value = values[k]!
      const day = ruDate(/\d{2}\.\d{2}\.\d{4}/.exec(label)?.[0])
      if (label.startsWith("входящий")) openings.push(value)
      else if (label.startsWith("исходящий")) closings.push(value)
      else if (label.startsWith("остаток") && day)
        dated.push({ day, amount: value })
      else if (label.endsWith("банка")) return
      else if (/пополнени[йе]$/.test(label)) inflow.push(value)
      else if (/списани[йе]$/.test(label)) outflow.push(value)
    })
  }
  /** The one value said, or null for none or several that disagree. */
  const one = (values: number[]) =>
    values.length && values.every((v) => v === values[0]) ? values[0] : null
  const days = [...new Set(dated.map((d) => d.day))].sort()
  const at = (day: string | undefined) =>
    one(dated.filter((d) => d.day === day).map((d) => d.amount))
  const inn = one(inflow)
  const out = one(outflow)
  return {
    opening: openings.length
      ? one(openings)
      : days.length >= 2
        ? at(days[0])
        : null,
    closing: closings.length
      ? one(closings)
      : days.length >= 2
        ? at(days[days.length - 1])
        : null,
    net: inn !== null && out !== null ? inn - Math.abs(out) : null,
  }
}

/**
 * A header line's date, time, balance and every reading of its category
 * and amount (none when it cannot be read); null for any other line,
 * including a date and time that are followed by no balance (a period, a
 * page footer).
 */
function sberHeader(text: string, line: number): SberHeader | null {
  const head = SBER_HEAD.exec(text)
  const date = head && ruDate(head[1])
  if (!head || !date) return null
  const header: SberHeader = {
    line,
    date,
    time: head[2].length === 5 ? `${head[2]}:00` : head[2],
    balance: 0,
    readings: [],
    foreign: null,
    foreignText: null,
  }
  // The account's currency after an amount says nothing more.
  let tokens = head[3]
    .split(" ")
    .filter(
      (t, i, all) =>
        !(RUB_MARK.test(t) && i > 0 && DECIMAL_GROUP.test(all[i - 1]))
    )
  // An amount in another currency after the balance: all its digit groups
  // follow the balance's decimals, so where it starts is certain.
  const last = tokens[tokens.length - 1]
  const currency = foreignCurrency(last)
  if (currency) {
    tokens = tokens.slice(0, -1)
    let k = tokens.length - 2
    while (k >= 0 && !DECIMAL_GROUP.test(tokens[k])) k--
    const written = tokens.slice(k + 1)
    if (k < 0 || !AMOUNT_SHAPE(written)) return null
    const amount = sberGroups(written)
    const minor = amount && foreignMinor(amount.minor, currency)
    if (amount && minor !== null)
      header.foreign = { minor, currency, sign: amount.sign }
    // Too large, or finer than the currency goes: shown, not read.
    else header.foreignText = [...written, last].join(" ")
    tokens = tokens.slice(0, k + 1)
  }
  if (!DECIMAL_GROUP.test(tokens[tokens.length - 1] ?? "")) return null
  // The balance: its decimals last, back to the amount's decimals. A sign
  // may stand alone before a negative balance (`- 1 000,00`).
  let amountEnd = -1
  for (let i = tokens.length - 2; i >= 1; i--) {
    if (DECIMAL_GROUP.test(tokens[i])) {
      amountEnd = i
      break
    }
    if (tokens[i] === "-") {
      if (i >= 2 && DECIMAL_GROUP.test(tokens[i - 1])) amountEnd = i - 1
      break
    }
    if (!/^[+-]?\d{1,3}$/.test(tokens[i])) break
  }
  const balance = amountEnd > 0 ? sberAmount(tokens.slice(amountEnd + 1)) : null
  if (balance === null) return header
  header.balance = balance
  // The amount: its decimals, then each digit group before them that can
  // be its own, always leaving a category. A sign marks where it starts:
  // its own, or one standing alone before it.
  // Six groups hold any amount there is (`amountMinor` takes 16 digits).
  for (let start = amountEnd; start >= Math.max(1, amountEnd - 6); start--) {
    if (start < amountEnd && !/^[+-]?\d{1,3}$/.test(tokens[start])) break
    const amount = sberGroups(tokens.slice(start, amountEnd + 1))
    const ownSign =
      !amount?.sign && /^[+-]$/.test(tokens[start - 1]) ? tokens[start - 1] : ""
    const sign = amount?.sign || ownSign
    const categoryEnd = ownSign ? start - 1 : start
    if (amount && categoryEnd >= 1) {
      // Fewer digit groups would leave the sign in the category.
      if (sign) header.readings = []
      header.readings.unshift({
        category: tokens.slice(0, categoryEnd).join(" "),
        // A debit of 0,00 is no amount below zero.
        amount: sign === "+" || !amount.minor ? amount.minor : -amount.minor,
        credit: sign === "+",
      })
    }
    if (sign) break
  }
  return header
}

/**
 * A detail line's text, with a currency mark or an amount abroad at its
 * end taken off. The amount is kept only where it cannot have started in
 * the text: after a word, not after digits that may be the merchant's.
 */
function sberDetailText(text: string): {
  text: string
  foreign: SberForeign | null
} {
  const tokens = text.split(" ")
  const last = tokens[tokens.length - 1]
  // A ruble mark after an amount. After a word, a "Р." or "RUB" may be
  // part of the name; the sign ₽ never is, and Sber prints it alone after
  // the card (Ev2geny/Sberbank2Excel#39).
  if (
    tokens.length > 1 &&
    (last === "₽" ||
      (RUB_MARK.test(last) &&
        DECIMAL_GROUP.test(tokens[tokens.length - 2] ?? "")))
  )
    return { text: tokens.slice(0, -1).join(" "), foreign: null }
  const currency = foreignCurrency(last)
  const amount = tokens[tokens.length - 2]
  // A sign may stand apart before it ("+ 3,00 €"), and then marks where
  // the amount starts; without one, digits before it may be the name's.
  const apart = /^[+-]$/.test(tokens[tokens.length - 3] ?? "")
    ? tokens[tokens.length - 3]
    : ""
  if (
    currency &&
    amount &&
    DECIMAL_GROUP.test(amount) &&
    (apart || !/^[+-]?\d{1,3}$/.test(tokens[tokens.length - 3] ?? ""))
  ) {
    const parsed = sberGroups([amount])
    const minor = parsed && foreignMinor(parsed.minor, currency)
    if (parsed && minor !== null && !(apart && parsed.sign))
      return {
        text: tokens.slice(0, apart ? -3 : -2).join(" "),
        foreign: { minor, currency, sign: apart || parsed.sign },
      }
  }
  return { text, foreign: null }
}

/**
 * Which way the operations run: 1 when each one's earlier neighbour is the
 * next in the list (newest first), -1 for the other way, 0 when unknown.
 * The balances say it: each pair of neighbours either chains in one order
 * or the other. On a tie (a purchase and its reversal in one minute) the
 * summary's balances decide, then the times; times alone mislead, as
 * operations of one minute, or listed by when they were processed, do not
 * order by them.
 */
function sberDirection(
  headers: SberHeader[],
  summary: SberSummary
): 1 | -1 | 0 {
  const chains = (later: SberHeader, earlier: number) =>
    later.readings.some((r) => earlier + r.amount === later.balance)
  let newestFirst = 0
  let oldestFirst = 0
  for (let i = 0; i + 1 < headers.length; i++) {
    if (chains(headers[i], headers[i + 1].balance)) newestFirst++
    if (chains(headers[i + 1], headers[i].balance)) oldestFirst++
  }
  if (newestFirst !== oldestFirst) return newestFirst > oldestFirst ? 1 : -1
  const first = headers[0]
  const last = headers[headers.length - 1]
  if (!first || !last || first === last) return 0
  /** 1 or -1 when only one way fits, else 0. */
  const only = (newest: boolean, oldest: boolean) =>
    newest === oldest ? 0 : newest ? 1 : -1
  const { opening, closing } = summary
  const byClosing =
    closing === null
      ? 0
      : only(first.balance === closing, last.balance === closing)
  if (byClosing) return byClosing
  const byOpening =
    opening === null ? 0 : only(chains(last, opening), chains(first, opening))
  if (byOpening) return byOpening
  const key = (h: SberHeader) => `${h.date}T${h.time}`
  if (key(first) === key(last)) return 0
  return key(first) > key(last) ? 1 : -1
}

/**
 * Where the operations start: after the "Расшифровка операций" heading
 * that the operations follow, not one in a list of contents above the
 * summary; the start when there is no such heading.
 */
function sberOperationsStart(lines: string[]): number {
  for (let i = 0; i < lines.length; i++) {
    if (!SBER_OPERATIONS.test(lines[i])) continue
    // Up to the next heading at most, so each line is looked at once.
    for (let j = i + 1; j < lines.length; j++) {
      if (sberHeader(lines[j], j + 1)) return i + 1
      if (SBER_SUMMARY.test(lines[j]) || SBER_OPERATIONS.test(lines[j])) break
    }
  }
  return 0
}

function sberPdf(lines: string[]): ParsedStatement {
  const clean = lines.map((l) =>
    l
      .replace(/[\u00a0\u202f]/g, " ")
      .replace(/\u2212/g, "-")
      .replace(/\s+/g, " ")
      .trim()
  )
  const accountLine = clean.find((l) => /Номер сч[её]та/i.test(l))
  const account = accountLine
    ? (/(\d[\d\s]{15,30}\d)/
        .exec(accountLine.replace(/Номер сч[её]та:?/i, ""))?.[1]
        .replace(/\s/g, "") ?? null)
    : null
  const group: StagedGroup = {
    key: `sber:${account ?? "card"}`,
    institution: "Sber",
    name: account ? `Сбер ··${account.slice(-4)}` : "Сбер",
    kind: "current",
    currency: "RUB",
    identifiers: account ? [account] : [],
    rows: [],
    periodFrom: null,
    periodTo: null,
  }
  const unread = (header: { date: string; line: number }) =>
    new StatementError(
      `Could not read the Sber operation of ${header.date} on line ${header.line}`
    )
  // Dates and times above the operations are the period, the date the
  // statement was made, and the like; the summary is there too.
  const from = sberOperationsStart(clean)
  // Without the heading, the summary is what comes before the first
  // operation: a merchant's text can read like one.
  const first = from
    ? from
    : clean.findIndex(
        (line, i) => !!sberHeader(line, i + 1) || SBER_DETAIL.test(line)
      )
  const summary = sberSummary(
    clean.slice(0, first === -1 ? clean.length : first)
  )
  const headers: SberHeader[] = []
  let pending: SberHeader | null = null
  for (let i = from; i < clean.length; i++) {
    const line = clean[i]
    const header = sberHeader(line, i + 1)
    if (header) {
      if (!header.readings.length) throw unread(header)
      if (pending) throw unread(pending)
      headers.push((pending = header))
      continue
    }
    const detail = SBER_DETAIL.exec(line)
    if (!detail) continue
    // The second line of an operation whose first line was not read: the
    // operation would be lost without a word.
    if (!pending)
      throw unread({ date: ruDate(detail[1]) ?? detail[1], line: i + 1 })
    pending.detail = {
      line,
      postedOn: ruDate(detail[1]),
      auth: detail[2],
      raw: detail[3],
      ...sberDetailText(detail[3]),
    }
    pending = null
  }
  if (pending) throw unread(pending)
  const step = sberDirection(headers, summary)
  // The amount of each operation, or null for the oldest one when its
  // neighbours cannot say (settled below, with every other amount known).
  const amounts = headers.map((header, i) => {
    if (header.readings.length === 1) return header.readings[0]
    const earlier = step ? headers[i + step] : undefined
    if (earlier) {
      // The balance before it settles it, or the reading is wrong.
      const fits = header.readings.filter(
        (r) => earlier.balance + r.amount === header.balance
      )
      if (fits.length !== 1) throw unread(header)
      return fits[0]
    }
    // Only the oldest operation has no earlier neighbour to ask.
    if (headers.length > 1 && step === 0) throw unread(header)
    return null
  })
  const open = amounts.findIndex((a) => a === null)
  if (open !== -1) {
    const header = headers[open]
    const others = amounts.reduce((sum, a) => sum + (a?.amount ?? 0), 0)
    const fits = (fit: (r: SberReading) => boolean) => {
      const found = header.readings.filter(fit)
      return found.length === 1 ? found[0] : null
    }
    const { opening, net } = summary
    amounts[open] =
      opening === null && net === null
        ? // No summary to ask: Sber's own category names. A category
          // ending in a number that is one of them is the only reading
          // Sber could have printed.
          fits((r) => SBER_CATEGORIES.has(categoryKey(r.category)))
        : // The balance the period opened with, then its totals: either
          // one that leaves a single reading settles it. A summary that
          // fits neither reading is wrong or misread, and names prove
          // nothing against it.
          ((opening !== null
            ? fits((r) => opening + r.amount === header.balance)
            : null) ??
          (net !== null ? fits((r) => others + r.amount === net) : null))
    if (!amounts[open])
      throw new StatementError(
        `Could not read the Sber operation of ${header.date} on line ${header.line}: the statement's opening balance or totals were not found or do not match`
      )
  }
  headers.forEach((header, i) => {
    const reading = amounts[i]!
    const detail = header.detail!
    const card = SBER_SUFFIX.exec(detail.text)?.[1] ?? null
    if (card && !group.identifiers.includes(`*${card}`))
      group.identifiers.push(`*${card}`)
    const foreign = header.foreign ?? detail.foreign
    // A sign on the amount abroad must agree with the operation's.
    const agrees = !foreign?.sign || (foreign.sign === "+") === reading.credit
    if (!agrees && header.foreign) throw unread(header)
    const abroad = agrees ? foreign : null
    const text = abroad || !detail.foreign ? detail.text : detail.raw
    group.rows.push({
      occurredOn: header.date,
      occurredAt: `${header.date}T${header.time}`,
      postedOn: detail.postedOn,
      state: "posted",
      amountMinor: reading.amount,
      currency: "RUB",
      merchantMinor: abroad
        ? reading.credit || !abroad.minor
          ? abroad.minor
          : -abroad.minor
        : null,
      merchantCurrency: abroad?.currency ?? null,
      description:
        [trimEnd(text.replace(SBER_SUFFIX, ""), " ."), header.foreignText]
          .filter(Boolean)
          .join(" ") || reading.category,
      counterparty: null,
      mcc: null,
      bankCategory: reading.category,
      bankRef: null,
      cashbackMinor: null,
      cardLast4: card,
      fingerprint: "",
      raw: { line: detail.line, category: reading.category, auth: detail.auth },
    })
  })
  if (!group.rows.length)
    throw new StatementError("No operations found in the Sber statement")
  // The operations make up the summary: its totals where it gives them
  // (some statements print balances that disagree with their own totals,
  // Ev2geny/Sberbank2Excel#52), else the change between its balances.
  const total = group.rows.reduce((sum, row) => sum + row.amountMinor, 0)
  const expected =
    summary.net ??
    (summary.opening !== null && summary.closing !== null
      ? summary.closing - summary.opening
      : null)
  if (expected !== null && total !== expected)
    throw new StatementError(
      "Could not read every operation of this Sber statement (its balances do not match)"
    )
  return finish("sber-pdf", [group])
}

/* ------------------------------ Any bank CSV ------------------------------ */

// Column names across Russian banks (VTB, Raiffeisen, Sber Business, 1C-style
// exports…), in priority order. Approach after codebywater/vypiska (MIT).
const GENERIC: Record<string, string[]> = {
  date: [
    "дата операции",
    "дата совершения операции",
    "дата транзакции",
    "дата проводки",
    "дата списания",
    "дата зачисления",
    "дата платежа",
    "дата",
    "date",
  ],
  credit: ["по кредиту", "приход", "зачисление", "поступление", "credit"],
  debit: ["по дебету", "расход", "списание", "debit"],
  amount: [
    "сумма в валюте сч",
    "сумма пересчитанная в валют",
    "сумма платежа",
    "сумма операции",
    "сумма",
    "amount",
  ],
  currency: [
    "валюта счета",
    "валюта счёта",
    "валюта платежа",
    "валюта операции",
    "валюта",
    "currency",
  ],
  status: ["статус", "status"],
  category: ["категория", "category"],
  mcc: ["mcc"],
  description: [
    "описание операции",
    "назначение платежа",
    "детали операции",
    "описание",
    "назначение",
    "основание",
    "merchant",
    "description",
  ],
  counterparty: [
    "контрагент",
    "наименование контрагента",
    "получатель",
    "плательщик",
    "отправитель",
    "payee",
    "payer",
  ],
}
const NOT_MONEY =
  /остат|баланс|сальдо|лимит|balance|кэшб|бонус|сч[её]т(?! ?сумм)|инн|бик|номер|карт|card|number|№|код/

function genericColumns(header: string[]) {
  const names = header.map((h) =>
    h
      .replace(/^\uFEFF/, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
  )
  const used = new Set<number>()
  const cols: Record<string, number> = {}
  for (const key of [
    "date",
    "credit",
    "debit",
    "amount",
    "currency",
    "status",
    "category",
    "mcc",
    "description",
    "counterparty",
  ]) {
    for (const word of GENERIC[key]) {
      const money = key === "credit" || key === "debit" || key === "amount"
      const i = names.findIndex(
        (n, idx) =>
          !used.has(idx) &&
          (key === "mcc" ? n === word : n.includes(word)) &&
          !(money && NOT_MONEY.test(n) && !/сумм/.test(n))
      )
      if (i >= 0) {
        cols[key] = i
        used.add(i)
        break
      }
    }
  }
  return cols
}

function genericCsv(text: string): ParsedStatement {
  for (const delimiter of [";", ",", "\t"]) {
    let table: string[][]
    try {
      table = parseCsv(text, delimiter)
    } catch {
      continue
    }
    const h = table.slice(0, 50).findIndex((r) => {
      const c = genericColumns(r)
      return (
        c.date !== undefined &&
        (c.amount !== undefined ||
          c.credit !== undefined ||
          c.debit !== undefined) &&
        r.length >= 3
      )
    })
    if (h < 0) continue
    const header = table[h]
    const col = genericColumns(header)
    const groups = new Map<string, StagedGroup>()
    for (const cells of table.slice(h + 1)) {
      const at = ruDateTime(cells[col.date]) ?? isoDateTime(cells[col.date])
      if (!at) continue
      const currency = requireCurrency(
        col.currency !== undefined ? normCurrency(cells[col.currency]) : "RUB"
      )
      // Separate debit/credit columns state the direction; they win over an unsigned amount.
      let value: number | null = null
      let rounded = false
      if (col.credit !== undefined || col.debit !== undefined) {
        const credit =
          col.credit !== undefined
            ? parseAmountMinor(cells[col.credit], currency)
            : null
        const debit =
          col.debit !== undefined
            ? parseAmountMinor(cells[col.debit], currency)
            : null
        if (credit && credit.minor) {
          value = Math.abs(credit.minor)
          rounded = credit.rounded
        } else if (debit && debit.minor) {
          value = -Math.abs(debit.minor)
          rounded = debit.rounded
        }
      }
      if (value === null && col.amount !== undefined) {
        const parsed = parseAmountMinor(
          cells[col.amount]
            ?.replace(/[−–—]/g, "-")
            .replace(/\s?(руб\.?|р\.|₽|rub|rur)$/i, ""),
          currency
        )
        if (parsed) {
          value = parsed.minor
          rounded = parsed.rounded
        }
      }
      if (value === null || value === 0) continue
      const status = col.status !== undefined ? (cells[col.status] ?? "") : ""
      let group = groups.get(currency)
      if (!group) {
        group = {
          key: `csv:statement:${currency}`,
          institution: "",
          name: `Импорт CSV ${currency}`,
          kind: "current",
          currency,
          identifiers: [],
          rows: [],
          periodFrom: null,
          periodTo: null,
        }
        groups.set(currency, group)
      }
      group.rows.push({
        occurredOn: at.date,
        occurredAt: at.time ? `${at.date}T${at.time}` : null,
        postedOn: null,
        state: /отклон|ошибк|failed|declined|отмен/i.test(status)
          ? "void"
          : /обработ|pending|ожида/i.test(status)
            ? "pending"
            : "posted",
        amountMinor: value,
        currency,
        merchantMinor: null,
        merchantCurrency: null,
        description:
          (col.description !== undefined
            ? cells[col.description]
            : ""
          )?.trim() ||
          (col.counterparty !== undefined
            ? cells[col.counterparty]?.trim()
            : "") ||
          "—",
        counterparty:
          col.counterparty !== undefined && col.description !== undefined
            ? clean(cells[col.counterparty])
            : null,
        mcc: col.mcc !== undefined ? clean(cells[col.mcc]) : null,
        bankCategory:
          col.category !== undefined ? clean(cells[col.category]) : null,
        bankRef: null,
        cashbackMinor: null,
        cardLast4: null,
        fingerprint: "",
        ...(rounded ? { legacyFingerprint: "pending" } : {}),
        raw: record(header, cells),
      })
    }
    const list = [...groups.values()]
    if (list.length === 1) {
      list[0].key = "csv:statement"
      list[0].name = "Импорт CSV"
    }
    if (list.length) return finish("csv", list)
  }
  throw new StatementError(
    "Unknown statement format: no date and amount columns found"
  )
}

function isoDateTime(
  value: string | undefined
): { date: IsoDate; time: string | null } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/.exec(
    (value ?? "").trim()
  )
  // "2026-02-30" is no day: the row is not read as one.
  if (!m || !isIsoDate(`${m[1]}-${m[2]}-${m[3]}`)) return null
  return {
    date: `${m[1]}-${m[2]}-${m[3]}`,
    time: m[4] ? (m[4].length === 5 ? `${m[4]}:00` : m[4]) : null,
  }
}

/* --------------------------------- T-Bank -------------------------------- */

function tbankCsv(table: string[][]): ParsedStatement {
  const [header, ...body] = table
  const col = columns(header)
  const date = col("Дата операции")
  const amount = col("Сумма в валюте счёта", "Сумма платежа")
  const currency = col("Валюта счёта", "Валюта платежа")
  const opAmount = col("Сумма операции")
  const opCurrency = col("Валюта операции")
  const status = col("Статус")
  const description = col("Описание")
  if (date < 0 || amount < 0 || description < 0)
    throw new StatementError("Missing T-Bank columns")
  const accountName = col("Имя счёта")
  const card = col("Номер карты")
  const category = col("Ваша категория")
  const defaultCategory = col("Категория по-умолчанию", "Категория")
  const mcc = col("MCC")
  const bonus = col("Бонусы (включая кэшбэк)", "Кэшбэк")
  const payDate = col("Дата платежа")

  const groups = new Map<string, StagedGroup>()
  // An account is its name and currency: one name exported in two
  // currencies is two accounts, whatever order the rows come in. The bare
  // name, which earlier imports remembered, still finds the account in
  // that currency (matching only offers accounts in a statement's own).
  const currencies = new Map<string, Set<string>>()
  for (const cells of body) {
    if (cells.every((c) => !c.trim())) continue
    if (!ruDateTime(cells[date])) continue
    const name = (cells[accountName] ?? "").trim() || "T-Bank"
    const set = currencies.get(name) ?? new Set<string>()
    set.add(requireCurrency(normCurrency(cells[currency])))
    currencies.set(name, set)
  }
  for (const cells of body) {
    if (cells.every((c) => !c.trim())) continue
    const at = ruDateTime(cells[date])
    if (!at) continue
    const name = (cells[accountName] ?? "").trim() || "T-Bank"
    const rowCurrency = requireCurrency(normCurrency(cells[currency]))
    const key = `tbank:${name}:${rowCurrency}`
    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        institution: "T-Bank",
        name:
          (currencies.get(name)?.size ?? 1) > 1
            ? `T-Bank ${name} ${rowCurrency}`
            : `T-Bank ${name}`,
        kind: "card",
        currency: "",
        identifiers: [key, `tbank:${name}`],
        rows: [],
        periodFrom: null,
        periodTo: null,
      }
      groups.set(key, group)
    }
    const acc = rowCurrency
    group.currency ||= acc
    const parsedAmount = parseAmountMinor(cells[amount], acc)
    if (parsedAmount === null) continue
    const minor = parsedAmount.minor
    const opCur =
      opCurrency >= 0
        ? requireCurrency(normCurrency(cells[opCurrency], acc))
        : acc
    const last4 = /(\d{4})\s*$/.exec(cells[card] ?? "")?.[1] ?? null
    if (last4 && !group.identifiers.includes(`*${last4}`))
      group.identifiers.push(`*${last4}`)
    const state = (cells[status] ?? "").trim()
    group.rows.push({
      occurredOn: at.date,
      occurredAt: at.time ? `${at.date}T${at.time}` : null,
      postedOn: payDate >= 0 ? (ruDate(cells[payDate]) ?? null) : null,
      state: /ошибка|failed|отклон/i.test(state)
        ? "void"
        : /ожида|waiting|в обработке/i.test(state)
          ? "pending"
          : "posted",
      amountMinor: minor,
      currency: acc,
      merchantMinor:
        opCur && opCur !== acc ? amountMinor(cells[opAmount], opCur) : null,
      merchantCurrency: opCur && opCur !== acc ? opCur : null,
      description: (cells[description] ?? "").trim(),
      counterparty: null,
      mcc: clean(cells[mcc]),
      bankCategory: clean(cells[category]) ?? clean(cells[defaultCategory]),
      bankRef: null,
      cashbackMinor:
        bonus >= 0 ? nonZero(amountMinor(cells[bonus], acc)) : null,
      cardLast4: last4,
      fingerprint: "",
      ...(parsedAmount.rounded ? { legacyFingerprint: "pending" } : {}),
      raw: record(header, cells),
    })
  }
  return finish("tbank-csv", [...groups.values()])
}

/* --------------------------------- Alfa ---------------------------------- */

function alfaCsv(table: string[][]): ParsedStatement {
  const [header, ...body] = table
  const col = columns(header)
  const need = [
    "operationDate",
    "accountNumber",
    "merchant",
    "amount",
    "currency",
    "type",
  ].map((n) => col(n))
  if (need.some((i) => i < 0))
    throw new StatementError("Missing Alfa-Bank columns")
  const [opDate, accountNumber, merchant, amount, currency, type] = need
  const postDate = col("transactionDate")
  const accountName = col("accountName")
  const card = col("cardNumber")
  const status = col("status")
  const category = col("category")
  const mcc = col("mcc")
  const comment = col("comment")
  const bonus = col("bonusValue")

  const currenciesByAccount = new Map<string, Set<string>>()
  for (const cells of body) {
    if (cells.every((c) => !c.trim())) continue
    if (!ruDate(cells[opDate])) continue
    const number = (cells[accountNumber] ?? "").trim()
    const acc = requireCurrency(normCurrency(cells[currency]))
    let set = currenciesByAccount.get(number)
    if (!set) {
      set = new Set<string>()
      currenciesByAccount.set(number, set)
    }
    set.add(acc)
  }
  const groups = new Map<string, StagedGroup>()
  for (const cells of body) {
    if (cells.every((c) => !c.trim())) continue
    const day = ruDate(cells[opDate])
    if (!day) continue
    const number = (cells[accountNumber] ?? "").trim()
    const acc = requireCurrency(normCurrency(cells[currency]))
    const multi = (currenciesByAccount.get(number)?.size ?? 1) > 1
    const key = multi ? `alfa:${number}:${acc}` : `alfa:${number}`
    let group = groups.get(key)
    if (!group) {
      const label = (cells[accountName] ?? "").trim() || "Счёт"
      group = {
        key,
        institution: "Alfa-Bank",
        name: multi
          ? `Альфа · ${label} ··${number.slice(-4)} ${acc}`
          : `Альфа · ${label} ··${number.slice(-4)}`,
        kind: alfaKind(label),
        currency: acc,
        identifiers: [number],
        rows: [],
        periodFrom: null,
        periodTo: null,
      }
      groups.set(key, group)
    }
    const parsedAmount = parseAmountMinor(cells[amount], acc)
    if (parsedAmount === null) continue
    const value = parsedAmount.minor
    const outflow = /списан|расход|debit/i.test(cells[type] ?? "")
    const last4 = /(\d{4})\s*$/.exec(cells[card] ?? "")?.[1] ?? null
    if (last4 && !group.identifiers.includes(`*${last4}`))
      group.identifiers.push(`*${last4}`)
    const note = clean(cells[comment])
    group.rows.push({
      occurredOn: day,
      occurredAt: null,
      postedOn: postDate >= 0 ? ruDate(cells[postDate]) : null,
      state: /в обработке|обрабатыва|hold/i.test(cells[status] ?? "")
        ? "pending"
        : /отклон|ошибк/i.test(cells[status] ?? "")
          ? "void"
          : "posted",
      amountMinor: outflow ? -Math.abs(value) : Math.abs(value),
      currency: acc,
      merchantMinor: null,
      merchantCurrency: null,
      description: (cells[merchant] ?? "").trim(),
      // The bank's comment names the shop or person behind QR and SBP payments.
      counterparty:
        note && !/^перевод денежных средств$/i.test(note) ? note : null,
      mcc: clean(cells[mcc]),
      bankCategory: clean(cells[category]),
      bankRef: null,
      cashbackMinor:
        bonus >= 0 ? nonZero(amountMinor(cells[bonus], acc)) : null,
      cardLast4: last4,
      fingerprint: "",
      ...(parsedAmount.rounded ? { legacyFingerprint: "pending" } : {}),
      raw: record(header, cells),
    })
  }
  return finish("alfa-csv", [...groups.values()])
}

function alfaXlsx(rows: string[][]): ParsedStatement {
  const field = (label: RegExp) => {
    for (const r of rows) {
      const i = r.findIndex((c) => label.test(c.trim()))
      if (i >= 0)
        return (
          r
            .slice(i + 1)
            .find((c) => c.trim())
            ?.trim() ?? null
        )
    }
    return null
  }
  const number = field(/^Номер сч[её]та$/i)
  if (!number) throw new StatementError("No account number in the statement")
  const currency = requireCurrency(
    normCurrency(field(/^Валюта сч[её]та$/i) ?? "RUB")
  )
  const type = field(/^Тип сч[её]та$/i) ?? "Счёт"
  const h = rows.findIndex((r) =>
    r.some((c) => /^Дата операции$/i.test(c.trim()))
  )
  if (h < 0) throw new StatementError("No operations table in the statement")
  const header = rows[h].map((c) => c.replace(/\s+/g, " ").trim())
  const col = columns(header)
  const opDate = col("Дата операции")
  const postDate = col("Дата проводки")
  const code = col("Код")
  const category = col("Категория")
  const description = col("Описание")
  const amount = col("Сумма в валюте счета", "Сумма в валюте счёта", "Сумма")
  const status = col("Статус")
  if (opDate < 0 || amount < 0 || description < 0)
    throw new StatementError("Missing Alfa-Bank columns")

  const group: StagedGroup = {
    key: `alfa:${number}`,
    institution: "Alfa-Bank",
    name: `Альфа · ${type.replace(/\s+/g, " ")} ··${number.slice(-4)}`,
    kind: alfaKind(type),
    currency,
    identifiers: [number],
    rows: [],
    periodFrom: null,
    periodTo: null,
  }
  for (const cells of rows.slice(h + 1)) {
    const day = ruDate(cells[opDate])
    if (!day) continue
    const parsedAmount = parseAmountMinor(cells[amount], currency)
    if (parsedAmount === null) continue
    const value = parsedAmount.minor
    // Cut here as well: the reference is also the row's identity.
    const ref = clipOrNull(clean(cells[code]), STATEMENT_TEXT_MAX.bankRef)
    group.rows.push({
      occurredOn: day,
      occurredAt: null,
      postedOn: postDate >= 0 ? ruDate(cells[postDate]) : null,
      state: /в обработке|обрабатыва/i.test(cells[status] ?? "")
        ? "pending"
        : /отклон|ошибк/i.test(cells[status] ?? "")
          ? "void"
          : "posted",
      amountMinor: value,
      currency,
      merchantMinor: null,
      merchantCurrency: null,
      description: (cells[description] ?? "").replace(/\s+/g, " ").trim(),
      counterparty: null,
      mcc: null,
      bankCategory: clean(cells[category]),
      bankRef: ref,
      cashbackMinor: null,
      cardLast4: null,
      fingerprint: ref ? `ref:${ref}` : "",
      ...(!ref && parsedAmount.rounded ? { legacyFingerprint: "pending" } : {}),
      raw: record(header, cells),
    })
  }
  return finish("alfa-xlsx", [group])
}

function alfaKind(label: string): MoneyAccountKind {
  if (/ежедневный остаток|накопит|копилк|сбережен|вклад|депозит/i.test(label))
    return "savings"
  if (/кредитн/i.test(label)) return "credit"
  return "current"
}

/* -------------------------------- Helpers -------------------------------- */

/**
 * Identity of a row within its account: the bank reference when there is
 * one, otherwise a hash of when, how much and what, plus the occurrence
 * number among identical rows (four identical charges stay four).
 * Descriptions are normalised, so a pending line and its posted version
 * (which some banks write with different slashes) share an identity. The
 * hash reads the texts as the file has them, before they are cut to what
 * a line keeps: lines stored before texts were cut keep their identity,
 * and two lines that differ only past the cut stay two.
 */
function finish(
  format: StatementFormat,
  groups: StagedGroup[]
): ParsedStatement {
  let count = 0
  for (const g of groups) {
    const seen = new Map<string, number>()
    const legacySeen = new Map<string, number>()
    for (const row of g.rows) {
      count += 1
      if (count > MAX_ROWS) throw new StatementError("Too many rows")
      if (!row.fingerprint) {
        const rounded = row.legacyFingerprint === "pending"
        const hashFor = (amount: number, counts: Map<string, number>) => {
          const base = [
            row.occurredAt ?? row.occurredOn,
            amount,
            row.currency,
            norm(row.description),
            norm(row.counterparty ?? ""),
          ].join("|")
          const n = counts.get(base) ?? 0
          counts.set(base, n + 1)
          return createHash("sha256")
            .update(`${base}#${n}`)
            .digest("base64url")
            .slice(0, 32)
        }
        row.fingerprint = hashFor(row.amountMinor, seen)
        const legacyAmount = rounded
          ? row.amountMinor > 0
            ? row.amountMinor - 1
            : row.amountMinor < 0
              ? row.amountMinor + 1
              : 0
          : row.amountMinor
        const legacyFp = hashFor(legacyAmount, legacySeen)
        if (rounded) row.legacyFingerprint = legacyFp
        else delete row.legacyFingerprint
      } else {
        delete row.legacyFingerprint
      }
      limitTexts(row)
      if (!g.periodFrom || row.occurredOn < g.periodFrom)
        g.periodFrom = row.occurredOn
      if (!g.periodTo || row.occurredOn > g.periodTo)
        g.periodTo = row.occurredOn
    }
    g.currency ||= "RUB"
  }
  return { format, groups: groups.filter((g) => g.rows.length > 0) }
}

/** `text` without the given characters at its end (a loop: no regex to backtrack). */
function trimEnd(text: string, chars: string): string {
  let end = text.length
  while (end > 0 && chars.includes(text[end - 1])) end--
  return text.slice(0, end)
}

const clip = clipText

const clipOrNull = (text: string | null, max: number) =>
  text === null ? null : clip(text, max)

/** Cuts a row's bank texts to what a statement line keeps. */
function limitTexts(row: StagedRow) {
  const max = STATEMENT_TEXT_MAX
  row.description = clip(row.description, max.description)
  row.counterparty = clipOrNull(row.counterparty, max.counterparty)
  row.bankCategory = clipOrNull(row.bankCategory, max.bankCategory)
  row.bankRef = clipOrNull(row.bankRef, max.bankRef)
  row.mcc = clipOrNull(row.mcc, max.mcc)
  for (const [key, value] of Object.entries(row.raw))
    if (value.length > max.raw) row.raw[key] = clip(value, max.raw)
}

const norm = (s: string) =>
  s.toLocaleLowerCase("ru").replace(/[^\p{L}\p{N}]+/gu, "")

function decodeText(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8").decode(bytes)
  // Older exports are Windows-1251; replacement characters give them away.
  const text = utf8.includes("�")
    ? new TextDecoder("windows-1251").decode(bytes)
    : utf8
  return text.replace(/^\uFEFF/, "")
}

const MAX_FIELD = 10_000
const MAX_COLUMNS = 200

/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF. Malformed input is refused. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    if (
      field.length > MAX_FIELD ||
      row.length > MAX_COLUMNS ||
      rows.length > MAX_ROWS + 1
    )
      throw new StatementError("The file does not look like a statement")
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
    } else if (ch === '"' && field.length === 0) quoted = true
    else if (ch === delimiter) {
      row.push(field)
      field = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++
      row.push(field)
      rows.push(row)
      row = []
      field = ""
    } else field += ch
  }
  if (quoted) throw new StatementError("Malformed CSV: an unclosed quote")
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim()))
}

function columns(header: string[]) {
  const names = header.map((h) =>
    h
      .replace(/^\uFEFF/, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
  )
  return (...candidates: string[]) => {
    for (const c of candidates) {
      const i = names.indexOf(c.toLowerCase())
      if (i >= 0) return i
    }
    return -1
  }
}

function ruDate(value: string | undefined): IsoDate | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec((value ?? "").trim())
  const date = m ? `${m[3]}-${m[2]}-${m[1]}` : null
  return date && isIsoDate(date) ? date : null
}

function ruDateTime(
  value: string | undefined
): { date: IsoDate; time: string | null } | null {
  const date = ruDate(value)
  if (!date) return null
  const time =
    /(\d{2}:\d{2}(?::\d{2})?)/.exec((value ?? "").slice(10))?.[1] ?? null
  return { date, time: time && time.length === 5 ? `${time}:00` : time }
}

function parseAmountMinor(
  value: string | undefined,
  currency: string
): { minor: number; rounded: boolean } | null {
  const raw = (value ?? "").replace(/[\s\u00a0\u202f]/g, "").replace(/−/g, "-")
  const match = /^([+-])?([\d.,]+)(?:[eE]([+-]?\d+))?$/.exec(raw)
  if (!match) return null
  const [, sign = "", body, expRaw] = match
  const hasDot = body.includes(".")
  const hasComma = body.includes(",")
  let whole: string
  let frac = ""
  if (hasDot && hasComma) {
    // Mixed separators: the last one marks decimals and the other groups thousands
    // (e.g. "-1,500.00" or "-1.500,00").
    if (expRaw !== undefined) return null
    const lastSep = Math.max(body.lastIndexOf("."), body.lastIndexOf(","))
    const decChar = body[lastSep]
    const head = body.slice(0, lastSep)
    const tail = body.slice(lastSep + 1)
    if (!/^\d+$/.test(tail) || head.includes(decChar)) return null
    const grp = decChar === "." ? "," : "."
    if (!new RegExp(`^\\d{1,3}(?:\\${grp}\\d{3})+$`).test(head)) return null
    whole = head.replaceAll(grp, "")
    frac = tail
  } else if (hasDot || hasComma) {
    const sep = hasDot ? "." : ","
    const pieces = body.split(sep)
    if (pieces.length > 2) {
      // Repeated separator: thousands grouping, no fractional part.
      if (expRaw !== undefined) return null
      if (!new RegExp(`^\\d{1,3}(?:\\${sep}\\d{3}){2,}$`).test(body))
        return null
      whole = pieces.join("")
    } else {
      if (!pieces[0] || !pieces[1]) return null
      whole = pieces[0]
      frac = pieces[1]
    }
  } else {
    whole = body
  }
  // Bare integer + unsigned exponent like "1e3" (no decimal, no +/- sign on
  // exponent) is rejected as non-bank text; XLSX/float scientific forms carry
  // either a decimal ("1.5e3") or an explicit sign ("1E+3", "1E-5").
  if (expRaw !== undefined && !frac && !/^[+-]/.test(expRaw)) return null
  const negative = sign === "-"
  const exp = expRaw ? Number.parseInt(expRaw, 10) : 0
  const digits = minorDigits(requireCurrency(currency))
  const all = whole + frac
  if (/^0+$/.test(all)) return { minor: 0, rounded: false }
  if (!Number.isSafeInteger(exp) || exp > 100) return null
  if (exp < -100) return { minor: 0, rounded: false }
  const intLen = whole.length + exp + digits
  let intPart: string
  let fracPart: string
  if (intLen <= 0) {
    intPart = "0"
    fracPart = "0".repeat(-intLen) + all
  } else if (intLen >= all.length) {
    intPart = all + "0".repeat(intLen - all.length)
    fracPart = ""
  } else {
    intPart = all.slice(0, intLen)
    fracPart = all.slice(intLen)
  }
  const trimmedInt = intPart.replace(/^0+/, "") || "0"
  if (trimmedInt.length > 16) return null
  let minor = Number(trimmedInt)
  // Round half away from zero on the first dropped digit.
  const roundedUp = fracPart.length > 0 && fracPart[0] >= "5"
  if (roundedUp) minor += 1
  // Too many digits to hold exactly is no amount a bank wrote.
  if (!Number.isSafeInteger(minor) || minor > MAX_MINOR) return null
  return {
    minor: negative && minor !== 0 ? -minor : minor,
    // Older Dues releases truncated extra fractional digits instead of
    // rounding, but read no scientific notation at all: such an amount has
    // no truncated twin from an earlier import to look for.
    rounded: roundedUp && expRaw === undefined,
  }
}

/** "−1 234,50", "1234.5", "1.5E+3", "4 260" → minor units; null when not a number. */
export function amountMinor(
  value: string | undefined,
  currency: string
): number | null {
  return parseAmountMinor(value, currency)?.minor ?? null
}

const CURRENCY_ALIASES: Record<string, string> = {
  RUR: "RUB",
  РУБ: "RUB",
  "РУБ.": "RUB",
  "₽": "RUB",
}

const normCurrency = (c: string | undefined, fallback = "RUB") => {
  const v = (c ?? "").trim().toUpperCase()
  if (!v) return fallback
  return CURRENCY_ALIASES[v] ?? v
}

function requireCurrency(code: string): string {
  if (!isCurrencyCode(code))
    throw new StatementError(`Unsupported currency "${code}"`)
  return code
}
const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : null)
const nonZero = (v: number | null) => (v ? Math.abs(v) : null)

/**
 * The bank's own row, by its column names. A header cell can hold up to a
 * field's 10 000 characters; as a key it is cut like a bank category.
 */
function record(header: string[], cells: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  header.forEach((h, i) => {
    const key = clip(
      h.replace(/^\uFEFF/, "").trim(),
      STATEMENT_TEXT_MAX.bankCategory
    )
    if (key && cells[i]) out[key] = cells[i]
  })
  return out
}
