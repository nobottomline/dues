/**
 * Reference exchange-rate sources.
 *
 * - CBR (Bank of Russia) publishes official daily rates of ~40 currencies
 *   against RUB. It is the authoritative source for anything involving RUB;
 *   the ECB suspended its RUB reference rate in March 2022.
 * - ECB via Frankfurter publishes ~30 currencies against EUR.
 *
 * Both return a series of `{ day, currency, perUnit }`, where `perUnit` is
 * the value of one unit of `currency` in the provider's pivot currency.
 */

export type RatePoint = { day: string; currency: string; perUnit: number }

export interface RateProvider {
  readonly id: "cbr" | "ecb"
  readonly pivot: string
  fetchRange(
    currencies: string[],
    from: string,
    to: string
  ): Promise<RatePoint[]>
}

const USER_AGENT = "Dues/0.1 (self-hosted subscription ledger)"
const TIMEOUT_MS = 20_000

async function fetchWithTimeout(url: string): Promise<Response> {
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "*/*" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`${new URL(url).host} responded ${response.status}`)
  }
  return response
}

/* --------------------------------- CBR --------------------------------- */

function toCbrDate(iso: string): string {
  const [y, m, d] = iso.split("-")
  return `${d}/${m}/${y}`
}

function fromCbrDate(text: string): string {
  const [d, m, y] = text.split(".")
  return `${y}-${m}-${d}`
}

function parseCbrNumber(text: string): number {
  return Number(text.replace(",", "."))
}

async function fetchCbrXml(url: string): Promise<string> {
  const response = await fetchWithTimeout(url)
  const buffer = await response.arrayBuffer()
  // The service answers in windows-1251.
  return new TextDecoder("windows-1251").decode(buffer)
}

export const cbrProvider: RateProvider & {
  currencyIds(): Promise<Map<string, string>>
} = {
  id: "cbr",
  pivot: "RUB",

  async currencyIds() {
    const xml = await fetchCbrXml("https://www.cbr.ru/scripts/XML_daily.asp")
    const ids = new Map<string, string>()
    for (const match of xml.matchAll(
      /<Valute ID="([^"]+)">[\s\S]*?<CharCode>([A-Z]{3})<\/CharCode>/g
    )) {
      ids.set(match[2], match[1])
    }
    return ids
  },

  async fetchRange(currencies, from, to) {
    const wanted = currencies.filter((c) => c !== "RUB")
    if (wanted.length === 0) return []
    const ids = await this.currencyIds()
    const points: RatePoint[] = []
    for (const currency of wanted) {
      const id = ids.get(currency)
      if (!id) continue
      const url =
        "https://www.cbr.ru/scripts/XML_dynamic.asp" +
        `?date_req1=${toCbrDate(from)}&date_req2=${toCbrDate(to)}` +
        `&VAL_NM_RQ=${id}`
      const xml = await fetchCbrXml(url)
      for (const record of xml.matchAll(
        /<Record Date="([\d.]+)"[^>]*>[\s\S]*?<Nominal>(\d+)<\/Nominal>[\s\S]*?<Value>([\d,]+)<\/Value>/g
      )) {
        const nominal = Number(record[2])
        const value = parseCbrNumber(record[3])
        if (!nominal || !Number.isFinite(value) || value <= 0) continue
        points.push({
          day: fromCbrDate(record[1]),
          currency,
          perUnit: value / nominal,
        })
      }
    }
    return points
  },
}

/* --------------------------------- ECB --------------------------------- */

/** Currencies in the ECB reference set (stable since 2022). */
export const ECB_CURRENCIES = new Set([
  "EUR",
  "USD",
  "JPY",
  "BGN",
  "CZK",
  "DKK",
  "GBP",
  "HUF",
  "PLN",
  "RON",
  "SEK",
  "CHF",
  "ISK",
  "NOK",
  "TRY",
  "AUD",
  "BRL",
  "CAD",
  "CNY",
  "HKD",
  "IDR",
  "ILS",
  "INR",
  "KRW",
  "MXN",
  "MYR",
  "NZD",
  "PHP",
  "SGD",
  "THB",
  "ZAR",
])

export const ecbProvider: RateProvider = {
  id: "ecb",
  pivot: "EUR",

  async fetchRange(currencies, from, to) {
    const wanted = currencies.filter(
      (c) => c !== "EUR" && ECB_CURRENCIES.has(c)
    )
    if (wanted.length === 0) return []
    const url =
      `https://api.frankfurter.dev/v1/${from}..${to}` +
      `?base=EUR&symbols=${wanted.join(",")}`
    const response = await fetchWithTimeout(url)
    const body = (await response.json()) as {
      rates?: Record<string, Record<string, number>>
    }
    const points: RatePoint[] = []
    for (const [day, rates] of Object.entries(body.rates ?? {})) {
      for (const [currency, eurToCurrency] of Object.entries(rates)) {
        if (eurToCurrency > 0) {
          points.push({ day, currency, perUnit: 1 / eurToCurrency })
        }
      }
    }
    return points
  },
}
