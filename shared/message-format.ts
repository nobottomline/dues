const pluralRules = new Map<string, Intl.PluralRules>()
function pluralCategory(locale: string, n: number) {
  let rules = pluralRules.get(locale)
  if (!rules) pluralRules.set(locale, (rules = new Intl.PluralRules(locale)))
  return rules.select(n)
}

const numberFormats = new Map<string, Intl.NumberFormat>()
function formatNumber(locale: string, n: number) {
  let format = numberFormats.get(locale)
  if (!format)
    numberFormats.set(locale, (format = new Intl.NumberFormat(locale)))
  return format.format(n)
}

/** `{count, plural, one {# payment} other {# payments}}`; `#` is the number. */
export const PLURAL = /\{(\w+), plural,((?:\s*[\w=]+\s*\{[^{}]*\})+)\s*\}/g
export const BRANCH = /([\w=]+)\s*\{([^{}]*)\}/g

/**
 * Fills a message: plural blocks first, then `{name}` placeholders. Plural
 * branches pick by exact `=n` first, then the locale's plural category, then
 * `other`. A value passed as a number is written the locale's way (1,234 /
 * 1 234), as ICU does; pass a string for anything that is not a quantity.
 */
export function formatMessage(
  template: string,
  params: Record<string, string | number> | undefined,
  locale: string
): string {
  if (!params) return template
  return template
    .replace(PLURAL, (whole, name: string, body: string) => {
      const value = params[name]
      if (value === undefined) return whole
      const n = Number(value)
      const branches = new Map<string, string>()
      for (const [, key, text] of body.matchAll(BRANCH)) branches.set(key, text)
      const text =
        branches.get(`=${n}`) ??
        (Number.isFinite(n) ? branches.get(pluralCategory(locale, n)) : null) ??
        branches.get("other") ??
        ""
      const shown =
        typeof value === "number" ? formatNumber(locale, value) : value
      // A function: a string replacement would read `$&` and the like.
      return text.replaceAll("#", () => shown)
    })
    .replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = params[name]
      if (value === undefined) return `{${name}}`
      return typeof value === "number" ? formatNumber(locale, value) : value
    })
}
