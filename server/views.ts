import {
  buildLedger,
  buildOverview,
  DEFAULT_GRACE_DAYS,
  summarizeAccount,
  type AccountSummary,
  type LedgerRow,
  type Overview,
} from "../shared/analytics"
import { today, type IsoDate } from "../shared/dates"
import type { Account } from "../shared/domain"
import type { FxService } from "./fx/sync"
import type { Store } from "./store"

export type LedgerView = {
  reportingCurrency: string
  asOf: string
  rows: LedgerRow[]
  summaries: AccountSummary[]
  overview: Overview
}

export type LedgerViewWithAccounts = {
  view: LedgerView
  accounts: Map<string, Account>
  byAccount: Map<string, LedgerRow[]>
}

/**
 * Builds every derived read model in one pass, returning the account map and
 * per-account row index alongside the view so callers do not re-query them.
 */
export function buildLedgerViewWithAccounts(
  store: Store,
  fx: FxService,
  asOf?: IsoDate
): LedgerViewWithAccounts {
  const settings = store.getSettings()
  const day: IsoDate = asOf ?? today(settings.timeZone)
  const reporting = settings.reportingCurrency
  const services = store.listServices()
  const plans = store.listPlans()
  const accounts = store.listAccounts()
  const payments = store.listPayments()

  const accountMap = new Map(accounts.map((a) => [a.id, a]))
  const planMap = new Map(plans.map((p) => [p.id, p]))
  const table = fx.table

  const rows = buildLedger(
    payments,
    accountMap,
    (amount, currency, paidOn) =>
      table.convert(amount, currency, reporting, paidOn)?.amountMinor ?? null
  )
  // A card with a currency is charged in it; anything else was recorded at
  // the merchant's price and needs the bank's figure.
  const cardCurrency = new Map(
    store
      .listMethods()
      .filter((m) => m.currency)
      .map((m) => [m.id, m.currency!])
  )
  for (const r of rows) {
    const card = r.methodId ? cardCurrency.get(r.methodId) : undefined
    if (
      card &&
      (r.status === "paid" || r.status === "pending") &&
      !r.duplicateOfId &&
      r.currency !== card
    )
      r.offCard = true
  }
  // Forward-looking numbers use the most recent known rate.
  const convertNow = (amount: number, currency: string) =>
    table.convert(amount, currency, reporting, day, true)?.amountMinor ?? null

  const grace = new Map(
    services.map((s) => [s.id, s.graceDays ?? DEFAULT_GRACE_DAYS])
  )
  // Each account summarizes only its own rows, in the ledger's order.
  const byAccount = new Map<string, LedgerRow[]>()
  for (const r of rows) {
    const own = byAccount.get(r.accountId)
    if (own) own.push(r)
    else byAccount.set(r.accountId, [r])
  }
  const summaries = accounts.map((a) =>
    summarizeAccount(
      a,
      byAccount.get(a.id) ?? [],
      planMap,
      day,
      convertNow,
      grace.get(a.serviceId)
    )
  )
  const overview = buildOverview({
    services,
    accounts,
    ledger: rows,
    summaries,
    reportingCurrency: reporting,
    asOf: day,
    convertNow,
  })
  return {
    view: {
      reportingCurrency: reporting,
      asOf: day,
      rows,
      summaries,
      overview,
    },
    accounts: accountMap,
    byAccount,
  }
}

/**
 * Builds every derived read model in one pass. It runs once per change to
 * the ledger: server/ledger-reads.ts keeps the result until then.
 */
export function buildLedgerView(
  store: Store,
  fx: FxService,
  asOf?: IsoDate
): LedgerView {
  return buildLedgerViewWithAccounts(store, fx, asOf).view
}
