import { LANGUAGES, type Locale } from "@shared/locales"
import { formatMoney, type FormatMoneyOptions } from "@shared/money"
import { useI18n } from "@/i18n"

/** Locale-aware formatters bound to the current UI language. */
export function useFormat() {
  const { locale } = useI18n()
  return formatterFor(locale)
}

export type Formatter = ReturnType<typeof makeFormatter>

/*
 * One set per language for the life of the page: every row of a long list
 * asks for them, and an Intl formatter is costly to make.
 */
const formatters = new Map<Locale, Formatter>()

export function formatterFor(locale: Locale): Formatter {
  let made = formatters.get(locale)
  if (!made) formatters.set(locale, (made = makeFormatter(locale)))
  return made
}

function makeFormatter(locale: Locale) {
  const intl = LANGUAGES[locale].intl
  const day = new Intl.DateTimeFormat(intl, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
  const dayShort = new Intl.DateTimeFormat(intl, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
  const month = new Intl.DateTimeFormat(intl, {
    month: "short",
    timeZone: "UTC",
  })
  const monthYear = new Intl.DateTimeFormat(intl, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
  const percent = new Intl.NumberFormat(intl, {
    style: "percent",
    maximumFractionDigits: 0,
  })
  const number = new Intl.NumberFormat(intl)
  const asDate = (iso: string) =>
    new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00Z`)
  const MAX_CACHE = 4_000
  const dateCache = new Map<string, string>()
  const dateSmartCache = new Map<string, string>()
  const monthCache = new Map<string, string>()
  const monthYearCache = new Map<string, string>()
  const memo = (
    cache: Map<string, string>,
    key: string,
    compute: () => string
  ): string => {
    const hit = cache.get(key)
    if (hit !== undefined) return hit
    const value = compute()
    if (cache.size >= MAX_CACHE) cache.clear()
    cache.set(key, value)
    return value
  }
  return {
    intl,
    money: (minor: number, currency: string, options?: FormatMoneyOptions) =>
      formatMoney(minor, currency, { locale: intl, ...options }),
    date: (iso: string) => memo(dateCache, iso, () => day.format(asDate(iso))),
    /** Drops the year for dates in the current year. */
    dateSmart: (iso: string) => {
      // Asked each time: a page left open runs into the next year.
      const year = new Date().getUTCFullYear()
      return memo(dateSmartCache, `${year}:${iso}`, () =>
        Number(iso.slice(0, 4)) === year
          ? dayShort.format(asDate(iso))
          : day.format(asDate(iso))
      )
    },
    month: (key: string) =>
      memo(monthCache, key, () => month.format(asDate(key)).replace(".", "")),
    monthYear: (key: string) =>
      memo(monthYearCache, key, () =>
        upperFirst(monthYear.format(asDate(key)), intl)
      ),
    /** "1 Nov – 6 Dec", with the years when the two differ. */
    daySpan: (from: string, to: string) =>
      (from.slice(0, 4) === to.slice(0, 4) ? dayShort : day).formatRange(
        asDate(from),
        asDate(to)
      ),
    /** "March 2024 – December 2026", one month when both are the same. */
    monthSpan: (from: string, to: string) =>
      upperFirst(monthYear.formatRange(asDate(from), asDate(to)), intl),
    percent: (value: number) => percent.format(value),
    number: (value: number) => number.format(value),
  }
}

function upperFirst(text: string, intl: string): string {
  return text.charAt(0).toLocaleUpperCase(intl) + text.slice(1)
}
