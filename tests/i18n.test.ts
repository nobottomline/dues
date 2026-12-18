import { describe, expect, it } from "vitest"
import { en } from "../src/i18n/en"
import { loadCatalog } from "../src/i18n/catalogs"
import { DELIVERY_COPY } from "../shared/delivery-copy"
import { LANGUAGE_IDS, isLocale, preferredLocale } from "../shared/locales"
import { BRANCH, formatMessage, PLURAL } from "../shared/message-format"
import { ru } from "../src/i18n/ru"

describe("formatMessage", () => {
  it("picks the English plural form", () => {
    const m = en["payments.deleteConfirm"]
    expect(formatMessage(m, { count: 1 }, "en")).toBe(
      "Delete 1 payment? This cannot be undone."
    )
    expect(formatMessage(m, { count: 3 }, "en")).toBe(
      "Delete 3 payments? This cannot be undone."
    )
  })

  it("picks the Russian plural form", () => {
    const m = ru["payments.deleteConfirm"]
    const at = (count: number) => formatMessage(m, { count }, "ru")
    expect(at(1)).toBe("Удалить 1 платёж? Это необратимо.")
    expect(at(3)).toBe("Удалить 3 платежа? Это необратимо.")
    expect(at(5)).toBe("Удалить 5 платежей? Это необратимо.")
    expect(at(21)).toBe("Удалить 21 платёж? Это необратимо.")
  })

  it("prefers an exact branch and keeps other placeholders", () => {
    const m = "{n, plural, =0 {nothing} one {# file} other {# files}} in {dir}"
    expect(formatMessage(m, { n: 0, dir: "a" }, "en")).toBe("nothing in a")
    expect(formatMessage(m, { n: 2, dir: "a" }, "en")).toBe("2 files in a")
    expect(formatMessage(m, { dir: "a" }, "en")).toBe(
      "{n, plural, =0 {nothing} one {# file} other {# files}} in a"
    )
  })

  it("writes numbers the locale's way, in plural blocks and out", () => {
    const m = "{count, plural, one {# line} other {# lines}} · {count}"
    const ru1234 = new Intl.NumberFormat("ru").format(1234)
    expect(formatMessage(m, { count: 1234 }, "en")).toBe("1,234 lines · 1,234")
    expect(formatMessage(m, { count: 1234 }, "ru")).toBe(
      `${ru1234} lines · ${ru1234}`
    )
    expect(formatMessage(m, { count: 1.5 }, "ru")).toBe("1,5 lines · 1,5")
    // Two counts in one message read alike in both languages.
    const shown = { shown: 1000, total: 1234 }
    expect(formatMessage(en["payments.shownOf"], shown, "en")).toBe(
      "1,000 of 1,234 payments"
    )
    expect(formatMessage(ru["payments.shownOf"], shown, "ru")).toBe(
      `Платежей: ${new Intl.NumberFormat("ru").format(1000)} из ${ru1234}`
    )
    // A string is shown as given; one that is not a number picks `other`.
    expect(formatMessage(m, { count: "7" }, "en")).toBe("7 lines · 7")
    expect(formatMessage(m, { count: "1 234" }, "en")).toBe(
      "1 234 lines · 1 234"
    )
    expect(formatMessage(m, { count: "$&" }, "en")).toBe("$& lines · $&")
  })

  it("agrees nouns with the count in both languages", () => {
    const en1 = (key: keyof typeof en, params: Record<string, number>) =>
      formatMessage(en[key], params, "en")
    const ru1 = (key: keyof typeof ru, params: Record<string, number>) =>
      formatMessage(ru[key], params, "ru")
    expect(en1("spending.missingRates", { count: 1 })).toBe(
      "1 operation is left out because the required daily exchange rates are unavailable."
    )
    expect(en1("spending.missingRates", { count: 2 })).toBe(
      "2 operations are left out because the required daily exchange rates are unavailable."
    )
    expect(en1("workspace.people", { count: 1 })).toBe("1 person")
    expect(en1("spending.operationsMany", { count: 10_000 })).toBe(
      "More than 10,000 lines"
    )
    expect(
      en1("spending.imported", { rows: 1, transfers: 0, payments: 2 })
    ).toBe(
      "1 new operation · 0 transfers paired · 2 subscription charges matched"
    )
    const missing = (count: number) => ru1("spending.missingRates", { count })
    expect([1, 2, 5, 21].map(missing)).toEqual(
      ["1 операцию", "2 операции", "5 операций", "21 операцию"].map(
        (operations) =>
          `Не удалось учесть ${operations}: нет курсов валют на нужные даты.`
      )
    )
    const incomplete = (count: number) => ru1("overview.incomplete", { count })
    expect(incomplete(1)).toBe(
      "Для 1 платежа ещё нет курса, он не вошёл в итоги."
    )
    expect(incomplete(21)).toBe(
      "Для 21 платежа ещё нет курса, они не вошли в итоги."
    )
    expect(incomplete(2)).toBe(
      "Для 2 платежей ещё нет курса, они не вошли в итоги."
    )
    expect(incomplete(5)).toBe(
      "Для 5 платежей ещё нет курса, они не вошли в итоги."
    )
    const days = (days: number) => ru1("people.linkCopied", { days })
    expect([1, 2, 5, 22, 111].map(days)).toEqual(
      ["1 день", "2 дня", "5 дней", "22 дня", "111 дней"].map(
        (d) => `Ссылка скопирована. Одноразовая, действует ${d}.`
      )
    )
    expect(ru1("payments.deleteConfirm", { count: 1.5 })).toBe(
      "Удалить 1,5 платежа? Это необратимо."
    )
    expect(ru1("form.periodYears", { count: 5 })).toBe("5 лет")
    expect(ru1("spending.operationsMany", { count: 10_000 })).toBe(
      `Больше ${new Intl.NumberFormat("ru").format(10_000)} операций`
    )
  })

  it("keeps words for exactly one apart from the category one", () => {
    // Russian "one" also covers 21, 31…: a text without the number is `=1`.
    expect(formatMessage(ru["notify.failing"], { count: 1 }, "ru")).toBe(
      "Последняя доставка не удалась"
    )
    expect(formatMessage(ru["notify.failing"], { count: 21 }, "ru")).toBe(
      "21 доставка не удалась"
    )
    expect(formatMessage(en["notify.failing"], { count: 1 }, "en")).toBe(
      "Last delivery failed"
    )
  })
})

/** Parameters that carry a count. */
const COUNTS =
  "count|n|days|total|rows|shown|payments|accounts|services|months|skipped|kept|transfers|updated|mb"
/** A count left outside a plural block, and the one or two words after it. */
const BARE = new RegExp(
  `\\{(?:${COUNTS})\\}\\s+(\\p{L}+)(?:\\s+(\\p{L}+))?`,
  "gu"
)

describe("messages", () => {
  const locales = [
    ["en", en],
    ["ru", ru],
  ] as const

  it("leave no count to a noun that does not agree with it", () => {
    // Words that read right after any number, and units ("12 mo", "40 MB").
    // "more" and "new" only end a phrase: "3 more", not "3 more characters".
    const ending = new Set(["more", "new"])
    const fine = {
      en: new Set([
        "selected",
        "new",
        "already",
        "joined",
        "more",
        "of",
        "you",
        "to",
        "renewing",
        "mo",
        "yr",
        "d",
        "MB",
      ]),
      ru: new Set(["мес", "дн", "МБ", "из"]),
    }
    const bare: string[] = []
    for (const [locale, messages] of locales)
      for (const [key, m] of Object.entries(messages))
        for (const [, word, next] of m.replace(PLURAL, "").matchAll(BARE))
          if (!fine[locale].has(word) || (ending.has(word) && next))
            bare.push(`${locale} ${key}: "${word}${next ? ` ${next}` : ""}"`)
    expect(bare).toEqual([])
  })
})

function sameKeys(
  source: Record<string, string>,
  catalog: Record<string, string>
) {
  expect(Object.keys(catalog).sort()).toEqual(Object.keys(source).sort())
}

function placeholders(template: string) {
  return [
    ...new Set([...template.matchAll(/\{(\w+)[,}]/g)].map(([, name]) => name)),
  ].sort()
}

function checkCatalog(
  locale: string,
  source: Record<string, string>,
  catalog: Record<string, string>
) {
  sameKeys(source, catalog)
  const rules = new Intl.PluralRules(locale)
  const categories = rules.resolvedOptions().pluralCategories
  for (const [key, message] of Object.entries(catalog)) {
    const id = `${locale} ${key}`
    expect(message.trim(), id).not.toBe("")
    expect(placeholders(message), id).toEqual(placeholders(source[key]))
    const remainder = message.replace(PLURAL, "")
    expect(remainder, id).not.toMatch(/\{\w+\s*,/)
    const plurals = [...message.matchAll(PLURAL)]
    for (const [, name, body] of plurals) {
      const parts = [...body.matchAll(BRANCH)]
      const branches = new Map(parts.map(([, form, text]) => [form, text]))
      expect(branches.size, `${id} ${name}`).toBe(parts.length)
      for (const form of categories)
        expect(
          branches.get(form)?.trim(),
          `${id} ${name}: ${form}`
        ).toBeTruthy()
      for (const [form, text] of branches) {
        expect(
          categories.includes(form as Intl.LDMLPluralRule) ||
            /^=\d+$/.test(form),
          `${id} ${name}: ${form}`
        ).toBe(true)
        if (
          !form.startsWith("=") &&
          rules.select(21) === form &&
          form === "one"
        )
          expect(text, `${id} one also means 21`).toContain("#")
      }
    }
    for (const [, name, body] of source[key].matchAll(PLURAL)) {
      const required = [...body.matchAll(BRANCH)].filter(([, branch]) =>
        branch.startsWith("=")
      )
      for (const [, branch] of required)
        expect(
          plurals.some(
            ([, operand, translated]) =>
              operand === name &&
              [...translated.matchAll(BRANCH)].some(
                ([, form]) => form === branch
              )
          ),
          `${id} ${name}: preserve the exact ${branch} case`
        ).toBe(true)
    }
    if (plurals.length)
      expect(
        formatMessage(
          message,
          Object.fromEntries(placeholders(message).map((name) => [name, 2])),
          locale
        ),
        id
      ).not.toMatch(/[{}]/)
  }
}

describe("locale catalog contracts", () => {
  it.each(LANGUAGE_IDS)(
    "%s has complete UI and delivery catalogs",
    async (locale) => {
      expect(Intl.PluralRules.supportedLocalesOf([locale])).toEqual([locale])
      checkCatalog(locale, en, (await loadCatalog(locale)).messages)
      for (const surface of ["reminder", "calendar"] as const)
        checkCatalog(
          locale,
          DELIVERY_COPY.en[surface],
          DELIVERY_COPY[locale][surface]
        )
    }
  )

  it("checks browser preferences in order and ignores unknown or malformed tags", () => {
    expect(preferredLocale(["en-GB", "ru-RU"])).toBe("en")
    expect(preferredLocale(["unknown", "ru-RU", "en"])).toBe("ru")
    expect(preferredLocale(["en_US", "ru"])).toBe("ru")
    expect(preferredLocale(["zh-TW", "ru"])).toBe("ru")
    expect(preferredLocale([])).toBe("en")
    expect(isLocale("toString")).toBe(false)
    expect(isLocale("__proto__")).toBe(false)
  })

  it("matches regional preferences without silently switching Chinese scripts", () => {
    expect(preferredLocale(["fr-CA", "en"])).toBe("fr")
    expect(preferredLocale(["pt-br", "en"])).toBe("pt-BR")
    expect(preferredLocale(["pt-PT", "fr"])).toBe("fr")
    expect(preferredLocale(["zh-CN", "en"])).toBe("zh-Hans")
    expect(preferredLocale(["zh-Hans-SG", "en"])).toBe("zh-Hans")
    expect(preferredLocale(["zh-Hant", "ja-JP"])).toBe("ja")
    expect(preferredLocale(["zh-Latn", "en"])).toBe("en")
    expect(preferredLocale(["zh-HK", "de-CH"])).toBe("de")
  })
})
