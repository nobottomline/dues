/*
 * Card descriptors
 * ----------------
 * Card networks pass the acquirer's terminal name, not a brand. Alfa-Bank
 * writes it as `PLACE\NAME` ("MOSKVA\FRESHMARKET 28514K"), payment facilitators
 * put their own prefix in front ("RK", "Y M"), and Yandex hides the real
 * merchant code inside the name ("YANDEX 4121 GO" under the aggregate code
 * 3990). The ledger keeps the bank's text verbatim; this module reads it
 * for display, search and classification only, so better parsing reaches
 * every line already imported. When a part is not certainly noise, it is
 * kept: a name a little too long beats a name with a word missing.
 */

export type CardDescriptor = {
  /** The merchant as a person would write it: "Freshmarket", "Yandex Go". */
  name: string
  /** Where the terminal is registered, as the bank wrote it. */
  place: string | null
  /** A merchant code carried inside the name, for aggregate codes. */
  mcc: string | null
}

/** Merchant codes that stand for a whole platform rather than a purchase. */
const AGGREGATE_MCC = new Set(["3990"])

/** Platforms known to write the real merchant code inside the name. */
const CODE_IN_NAME = new Set(["YANDEX"])

/** Prefixes payment facilitators put in front of the shop's name. */
const FACILITATOR = /^(?:RK|Y ?M)[\s*]+(?=\S)/i

/** Legal forms and common abbreviations that stay in capitals. */
const KEEP_UPPER = new Set([
  "IP",
  "OOO",
  "AO",
  "PAO",
  "ZAO",
  "LLC",
  "ИП",
  "ООО",
  "АО",
  "ПАО",
  "ЗАО",
  "НКО",
  "ОАО",
  "НАО",
  "АНО",
  "ГУП",
  "МУП",
  "ФГУП",
  "ГБУ",
  "ГКУ",
  "УФК",
  "АЗС",
  "ЕИРЦ",
  "ТЦ",
])

/** Country codes acquirers append to a name ("OZON RU"). */
const COUNTRY_TAIL = /\s+(?:RU|RUS)$/i

/**
 * `PLACE\NAME`. The place is letters only (a city, optionally after the
 * "g " of "город"), so a name that merely contains a backslash is left
 * alone. A pending copy of the same line sometimes uses a forward slash,
 * but so do other banks' descriptors the other way round
 * ("SPOTIFY/STOCKHOLM", "LONDON/GB"); a forward slash is read only in
 * front of a platform that carries its code in the name.
 */
const BACKSLASH = /^(?:g\s+)?(\p{L}[\p{L} .'-]{0,30}?)\s*\\\s*(\S.*)$/u
const SLASH = /^(?:g\s+)?(\p{L}[\p{L} .'-]{0,30}?)\s*\/\s*(\S.*)$/u

function split(text: string): { place: string; rest: string } | null {
  const back = BACKSLASH.exec(text)
  if (back) {
    // "RU\MOSCOW\SHOP": the shop is the last part.
    const rest = back[2].split("\\").at(-1)?.trim()
    return rest ? { place: back[1].trim(), rest } : null
  }
  const slash = SLASH.exec(text)
  if (slash && codeInName(withoutFacilitator(slash[2])))
    return { place: slash[1].trim(), rest: slash[2].trim() }
  return null
}

/**
 * Reads a card descriptor. Returns null when the text is not one, so
 * transfers, bank wording and clean names from other banks pass through.
 */
export function parseCardDescriptor(
  text: string,
  mcc?: string | null
): CardDescriptor | null {
  const { parts, rest } = body(text)
  const embedded = aggregate(rest, mcc)
  // Without a place, only a code inside the name makes it a descriptor.
  if (!parts && !embedded) return null
  let name = embedded ? embedded.name : rest
  name = withoutCodes(name).replace(/^www\./i, "")
  name = name.replace(COUNTRY_TAIL, "").trim() || name
  return {
    name: readableCase(name),
    place: parts ? readableCase(parts.place) : null,
    mcc: embedded?.mcc ?? null,
  }
}

/**
 * Which merchant a line is, for grouping: its text after the place and the
 * facilitator, numbers kept, so one shop written from two cities is one
 * shop and two contracts are two.
 */
export function merchantKey(description: string): string {
  // "YANDEX*5815*PLUS" and "YANDEX 5815 PLUS" are one merchant.
  const key = body(description)
    .rest.replace(/[\s*]+/g, " ")
    .trim()
  // "HOSTING RU" and "HOSTING" are one merchant too.
  return (key.replace(COUNTRY_TAIL, "") || key).toLocaleLowerCase("ru")
}

/** The merchant code that classifies a line: the real one inside an aggregate. */
export function effectiveMcc(line: {
  description: string
  mcc: string | null
}): string | null {
  return aggregate(body(line.description).rest, line.mcc)?.mcc ?? line.mcc
}

/** The text after the place and the facilitator's prefix. */
function body(text: string) {
  const s = text.replace(/\s+/g, " ").trim()
  const parts = split(s)
  return { parts, rest: withoutFacilitator(parts?.rest ?? s) }
}

/**
 * "YANDEX 4121 GO" or "YANDEX*5815*PLUS": the merchant is "YANDEX GO" and
 * its code 4121. The name loses the code whatever the line's own code is;
 * the code inside counts only where the line's is the aggregate 3990 or
 * missing, as some exports leave it.
 */
function codeInName(name: string) {
  const m = /^([A-Za-z]+)[\s*]+(\d{4})[\s*]+(\S.*)$/.exec(name.trim())
  return m && CODE_IN_NAME.has(m[1].toUpperCase()) ? m : null
}

function aggregate(name: string, mcc: string | null | undefined) {
  const m = codeInName(name)
  if (!m) return null
  const code = mcc?.trim()
  return {
    name: `${m[1]} ${m[3]}`,
    mcc: code && !AGGREGATE_MCC.has(code) ? null : m[2],
  }
}

function withoutFacilitator(name: string) {
  const rest = name.replace(FACILITATOR, "")
  return /\p{L}/u.test(rest) ? rest : name
}

/**
 * Store and terminal numbers ("FRESHMARKET 28514K", "CAFE 2093 4", "K274 artclub")
 * say nothing to a person. What goes: at the end, a code mixing letters
 * and digits or plain numbers with four digits or more; in front, a code
 * of three digits or more before a name written in lower case (a code in
 * capitals before capitals, "A101 MAGAZACILIK", is the brand). A word
 * always remains, so "Studio 54", "Cafe 365", "T2 Mobile", "21 Vek" and a
 * name that is itself a code ("VDK9") survive.
 */
function withoutCodes(name: string) {
  const words = name.split(" ")
  const numbering = (w: string) => /^(?=.*\d)[A-Za-z0-9]{1,8}$/.test(w)
  const digits = (ws: string[]) => ws.join("").replace(/\D/g, "").length
  let end = words.length
  while (end > 0 && numbering(words[end - 1])) end -= 1
  const tail = words.slice(end)
  const mixed = tail.some((w) => /[A-Za-z]/.test(w))
  let kept = digits(tail) >= (mixed ? 3 : 4) ? words.slice(0, end) : words
  const first = kept[0] ?? ""
  if (
    /[A-Za-z]/.test(first) &&
    numbering(first) &&
    digits([first]) >= 3 &&
    !/\p{Lu}/u.test(kept.slice(1).join(" ")) &&
    /\p{Ll}/u.test(kept.slice(1).join(" "))
  )
    kept = kept.slice(1)
  return kept.some((w) => /\p{L}{2}/u.test(w)) ? kept.join(" ") : name
}

const isUpper = (s: string) => /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s)

/**
 * Terminal names arrive in capitals or all in lower case. Those become
 * "Pizza Planet", "Coca-Cola" and "Shaurmaland"; a name the merchant wrote in
 * mixed case ("Bistro Park Mytishchi", "Studio eLka") is kept as written. Legal
 * forms ("OOO", "ООО"), codes ("QZT7VXN") and abbreviations without a
 * vowel ("KFC", "MM", "МТС") stay in capitals; "ПЯТЁРОЧКА" becomes
 * "Пятёрочка". Only a hyphen or a star starts a new capital: "Ozon.ru",
 * "Mcdonald's".
 */
function readableCase(name: string) {
  if (!isUpper(name))
    return /\p{Lu}/u.test(name)
      ? name
      : name.charAt(0).toUpperCase() + name.slice(1)
  return name
    .split(" ")
    .map((w) =>
      KEEP_UPPER.has(w) ||
      /[\d&]/.test(w) ||
      /^[B-DF-HJ-NP-TV-XZ]{2,4}$/.test(w) ||
      /^[БВГДЖЗЙКЛМНПРСТФХЦЧШЩ]{2,4}$/.test(w) ||
      !/\p{L}/u.test(w)
        ? w
        : w
            .toLowerCase()
            .replace(/(^|[-*])(\p{L})/gu, (_, sep, c) => sep + c.toUpperCase())
    )
    .join(" ")
}
