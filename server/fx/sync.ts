import { sql } from "drizzle-orm"
import { addDays, today, type IsoDate } from "../../shared/dates"
import { RateTable, type RateRow, type RateSource } from "../../shared/fx"
import type { Db } from "../db/client"
import { fxRates } from "../db/schema"
import { logger } from "../logger"
import {
  cbrProvider,
  ECB_CURRENCIES,
  ecbProvider,
  type RateProvider,
} from "./providers"

const providers: Record<RateSource, RateProvider> = {
  cbr: cbrProvider,
  ecb: ecbProvider,
}

/**
 * Currencies the reference sources no longer publish (BGN became the euro
 * in 2026): kept for the history they have, never offered to show new
 * totals in.
 */
const RETIRED = new Set(["BGN"])

/** Lead time fetched before the first payment so weekends resolve. */
const LEAD_DAYS = 10

/** Earliest day each provider publishes historical rates from. */
const PROVIDER_MIN_DAY: Record<RateSource, IsoDate> = {
  ecb: "1999-01-04",
  cbr: "1992-07-01",
}

export class FxService {
  table = new RateTable()
  private syncing: Promise<SyncReport> | null = null
  /**
   * Date range already asked of each source per currency when a fetch
   * succeeded, so late-starting series (AED, GEL) do not re-backfill on
   * every sync.
   */
  private checkedRange = new Map<string, { from: IsoDate; to: IsoDate }>()
  lastSync: SyncReport | null = null

  /**
   * `db` holds the rates; `ledgers` lists the ledgers whose currencies and
   * dates decide what to download (every workspace on the server).
   */
  constructor(
    private db: Db,
    private ledgers: () => Db[] = () => [db as Db]
  ) {
    this.reload()
  }

  /** Changes whenever the rates do, so cached conversions can expire. */
  version = 0

  reload() {
    this.version += 1
    const rows = this.db.select().from(fxRates).all()
    this.table = new RateTable(
      rows.map((r): RateRow => ({
        source: r.source as RateSource,
        day: r.day,
        currency: r.currency,
        perUnit: r.perUnit,
      }))
    )
  }

  /**
   * Latest relevant calendar day across UTC, CBR (Europe/Moscow), the host
   * clock, and configured workspace time zones. When `ledgers` is omitted
   * (e.g. `convertible()`), uses Pacific/Kiritimati (UTC+14) as the upper
   * bound so closed workspace databases are not force-opened on read.
   */
  private referenceToday(ledgers?: Db[]): IsoDate {
    let latest = today("UTC")
    const consider = (tz?: string) => {
      try {
        const d = today(tz)
        if (d > latest) latest = d
      } catch {
        // Ignore invalid stored time zone strings.
      }
    }
    consider("Europe/Moscow")
    consider()
    if (ledgers) {
      for (const ledger of ledgers) {
        const row = ledger.get<{ tz: string | null }>(
          sql`select json_extract(value, '$') as tz from settings where key = 'timeZone'`
        )
        if (row?.tz) consider(row.tz)
      }
    } else {
      consider("Pacific/Kiritimati")
    }
    return latest
  }

  /**
   * Currencies that appear anywhere in the ledger, the ones its settings
   * show money in (reporting, spending, and those added to show totals
   * in), and any a form asks about before the ledger holds them.
   */
  private demand(
    reporting: string,
    extra?: { currencies: string[]; since: IsoDate },
    refToday?: IsoDate,
    ledgers: Db[] = this.ledgers()
  ): {
    currencies: Set<string>
    since: IsoDate
  } {
    const end = refToday ?? this.referenceToday(ledgers)
    const rows = ledgers.flatMap((ledger) =>
      ledger.all<{ currency: string | null; since: string | null }>(
        sql`with recursive
          p_cur(currency) as (
            select min(currency) from payments
            union all
            select (select min(currency) from payments where currency > p_cur.currency)
            from p_cur where p_cur.currency is not null
          ),
          p_face(currency) as (
            select min(face_currency) from payments where face_currency is not null
            union all
            select (select min(face_currency) from payments where face_currency is not null and face_currency > p_face.currency)
            from p_face where p_face.currency is not null
          ),
          e_cur(currency) as (
            select min(currency) from entries
            union all
            select (select min(currency) from entries where currency > e_cur.currency)
            from e_cur where e_cur.currency is not null
          ),
          e_merch(currency) as (
            select min(merchant_currency) from entries where merchant_currency is not null
            union all
            select (select min(merchant_currency) from entries where merchant_currency is not null and merchant_currency > e_merch.currency)
            from e_merch where e_merch.currency is not null
          )
          select currency, (select min(paid_on) from payments where currency = p_cur.currency) as since
            from p_cur where currency is not null
          union all
          select currency, (select min(paid_on) from payments where face_currency is not null and face_currency = p_face.currency) as since
            from p_face where currency is not null
          union all
          select currency, null as since from parties where currency is not null
          union all
          select currency, (select min(occurred_on) from entries where currency = e_cur.currency) as since
            from e_cur where currency is not null
          union all
          select currency, (select min(occurred_on) from entries where merchant_currency is not null and merchant_currency = e_merch.currency) as since
            from e_merch where currency is not null
          union all
          select currency, null as since from payment_methods where currency is not null
          union all
          select currency, null as since from money_accounts
          union all
          select currency, min(requested_on) as since from claims group by currency
          union all
          select currency, min(received_on) as since from paybacks group by currency
          union all
          select b.currency, min(a.from_month) || '-01' as since from budgets b
            left join budget_amounts a on a.budget_id = b.id group by b.currency
          union all
          select json_extract(value, '$') as currency, null as since from settings
            where key in ('reportingCurrency', 'spendingCurrency')
          union all
          select j.value as currency, null as since from settings, json_each(settings.value) j
            where settings.key = 'displayCurrencies'`
      )
    )
    const currencies = new Set<string>([
      reporting,
      ...(extra?.currencies ?? []),
    ])
    let since = extra && extra.since < end ? extra.since : end
    for (const row of rows) {
      if (row.currency) currencies.add(row.currency)
      if (row.since && row.since < since) since = row.since
    }
    return { currencies, since }
  }

  /** Which source should provide each currency. */
  private plan(currencies: Set<string>): Record<RateSource, string[]> {
    const plan: Record<RateSource, string[]> = { cbr: [], ecb: [] }
    const nonRub = [...currencies].filter((c) => c !== "RUB")
    if (currencies.has("RUB")) plan.cbr.push(...nonRub)
    const ecbSet = nonRub.filter((c) => c !== "EUR" && ECB_CURRENCIES.has(c))
    // ECB is needed when at least two non-RUB currencies must be crossed.
    if (nonRub.length >= 2) plan.ecb.push(...ecbSet)
    // Currencies the ECB does not publish fall back to CBR cross rates.
    const orphans = nonRub.filter((c) => c !== "EUR" && !ECB_CURRENCIES.has(c))
    if (nonRub.length >= 2 && orphans.length > 0) {
      for (const c of nonRub) if (!plan.cbr.includes(c)) plan.cbr.push(c)
    }
    return plan
  }

  /** A download is running: rates may still arrive. */
  get busy(): boolean {
    return this.syncing !== null
  }

  /** The Bank of Russia's list, when last read (null: the read failed). */
  /** The Bank of Russia's list, as last read well (null: never). */
  private published: Set<string> | null = null
  /** When the list may be read again: a day after a good read, ten minutes after a failed one. */
  private nextRead = 0
  private publishing: Promise<void> | null = null

  /**
   * Reads the currencies the Bank of Russia publishes. Its list changes now
   * and then: once a day is enough, and a failed read waits ten minutes
   * before the next try instead of holding every request up.
   */
  private refreshPublished(): Promise<void> {
    if (this.publishing) return this.publishing
    if (Date.now() < this.nextRead) return Promise.resolve()
    this.publishing = cbrProvider
      .currencyIds()
      .then((ids) => {
        // A page that is not the list (a block page, an error page) reads
        // as no currencies: a failure, not an empty list.
        if (ids.size === 0) throw new Error("no currencies in the list")
        this.published = new Set(["RUB", ...ids.keys()])
        this.nextRead = Date.now() + 86_400_000
      })
      .catch((error: unknown) => {
        logger.warn({ error: String(error) }, "fx currency list failed")
        // An older list still holds until the next try.
        this.nextRead = Date.now() + 600_000
      })
      .finally(() => {
        this.publishing = null
      })
    return this.publishing
  }

  /**
   * Currencies amounts can be shown in: those whose rates are current here
   * and, when rates are downloaded (`online`), every currency a source
   * publishes, since choosing one fetches its history. Without the Bank
   * of Russia's list the ECB's stands alone.
   */
  async convertible(
    online: boolean
  ): Promise<{ currencies: string[]; complete: boolean; reading: boolean }> {
    const codes = this.table.currentCurrencies(this.referenceToday())
    if (online) {
      // Only a list never read is waited for; an older one is used as it
      // is while the next read runs.
      const read = this.refreshPublished()
      if (!this.published)
        await Promise.race([
          read,
          new Promise((resolve) => setTimeout(resolve, 2_000)),
        ])
      for (const c of ECB_CURRENCIES) if (!RETIRED.has(c)) codes.add(c)
      for (const c of this.published ?? []) codes.add(c)
    }
    return {
      // XDR is a basket, not money anyone spends.
      currencies: [...codes]
        .filter((c) => /^[A-Z]{3}$/.test(c) && c !== "XDR")
        .sort(),
      // Without the Bank of Russia's list, more may follow later...
      complete: !online || this.published !== null,
      // ...and soon, while it is being read.
      reading: online && this.publishing !== null,
    }
  }

  sync(
    reporting: string,
    extra?: { currencies: string[]; since: IsoDate }
  ): Promise<SyncReport> {
    // A sync already running may not know these currencies: they get a
    // pass of their own once it ends.
    if (this.syncing && extra)
      return this.syncing
        .catch(() => null)
        .then(() => this.sync(reporting, extra))
    if (!this.syncing) {
      this.syncing = this.doSync(reporting, extra).finally(() => {
        this.syncing = null
      })
    }
    return this.syncing
  }

  private async doSync(
    reporting: string,
    extra?: { currencies: string[]; since: IsoDate }
  ): Promise<SyncReport> {
    const ledgers = this.ledgers()
    const end = this.referenceToday(ledgers)
    const { currencies, since } = this.demand(reporting, extra, end, ledgers)
    const plan = this.plan(currencies)
    const report: SyncReport = {
      at: new Date().toISOString(),
      inserted: 0,
      errors: [],
    }

    for (const source of Object.keys(plan) as RateSource[]) {
      const provider = providers[source]
      const minDay = PROVIDER_MIN_DAY[source]
      const rawWant = addDays(since, -LEAD_DAYS)
      const wantFrom: IsoDate = rawWant < minDay ? minDay : rawWant
      // Group currencies by the first day each one is missing from.
      const byStart = new Map<IsoDate, string[]>()
      for (const currency of plan[source]) {
        const first = this.table.firstDay(source, currency)
        const last = this.table.lastDay(source, currency)
        const prev = this.checkedRange.get(`${source}:${currency}`)
        let from: IsoDate | null
        // Series start on the first business day on or after the request, so
        // allow a week of slack before treating the history as missing.
        if (!first || !last) {
          if (prev && prev.from <= addDays(wantFrom, 7))
            from = prev.to < end ? addDays(prev.to, 1) : null
          else from = wantFrom
        } else {
          const earliest = prev && prev.from < first ? prev.from : first
          if (earliest > addDays(wantFrom, 7)) from = wantFrom
          else if (last < end) from = addDays(last, 1)
          else from = null
        }
        if (!from || from > end) continue
        const list = byStart.get(from) ?? []
        list.push(currency)
        byStart.set(from, list)
      }
      for (const [from, list] of byStart) {
        try {
          const points = await provider.fetchRange(list, from, end)
          if (points.length) {
            const sqlite = this.db.$client
            // Better Auth runs async transactions on the shared control
            // connection: yield briefly while one is open so fx_rates
            // writes never nest inside it.
            for (
              let attempt = 0;
              sqlite.inTransaction && attempt < 40;
              attempt++
            ) {
              await new Promise((resolve) => setTimeout(resolve, 25))
            }
            if (sqlite.inTransaction)
              throw new Error("database transaction busy")
            const upsert = sqlite.prepare(
              `insert into fx_rates (source, day, currency, per_unit)
               values (?, ?, ?, ?)
               on conflict (source, currency, day) do update set per_unit = excluded.per_unit`
            )
            sqlite
              .transaction(() => {
                for (const p of points)
                  upsert.run(source, p.day, p.currency, p.perUnit)
              })
              .immediate()
            report.inserted += points.length
          }
          for (const c of list) {
            const key = `${source}:${c}`
            const prev = this.checkedRange.get(key)
            this.checkedRange.set(key, {
              from: prev && prev.from < from ? prev.from : from,
              to: prev && prev.to > end ? prev.to : end,
            })
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          report.errors.push(`${source}: ${message}`)
          logger.warn(
            { source, currencies: list, error: message },
            "fx sync failed"
          )
        }
      }
    }
    if (report.inserted > 0) this.reload()
    // Ready before anyone opens the list of currencies to show totals in.
    void this.refreshPublished()
    this.lastSync = report
    logger.info(
      { inserted: report.inserted, errors: report.errors.length },
      "fx sync done"
    )
    return report
  }
}

export type SyncReport = { at: string; inserted: number; errors: string[] }
