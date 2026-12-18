import {
  brotliCompressSync,
  constants as zlibConstants,
  gzipSync,
} from "node:zlib"
import type Database from "better-sqlite3"
import type { AccountSummary, LedgerRow, Overview } from "../shared/analytics"
import {
  budgetLookup,
  inheritedPayer,
  type Budget,
  type BudgetLookup,
} from "../shared/budgets"
import {
  addDays,
  addMonths,
  dayNumber,
  today,
  type IsoDate,
} from "../shared/dates"
import { amountQueryForms, amountSearchText } from "../shared/money"
import { nextRenewal } from "../shared/renewal"
import type { Account, Plan, Service } from "../shared/domain"
import {
  countedReporting,
  needsReview,
  type AccountHints,
  type LedgerSummary,
  type MethodTotal,
  type PaymentsFilter,
  type PaymentsMonth,
  type PaymentsPage,
} from "../shared/ledger-reads"
import {
  agentSubscriptions,
  pageContext,
  subscriptionRows,
  type AgentSubscriptions,
  type SubscriptionRows,
} from "./agent-reads"
import type { FxService } from "./fx/sync"
import type { Store } from "./store"
import { buildLedgerViewWithAccounts, type LedgerView } from "./views"

/** Tables where any write invalidates the derived ledger views. */
const WATCHED_ALL = [
  "plans",
  "accounts",
  "payments",
  // Who pays a renewal back depends on the budget it will count toward
  // and on that budget's period on the renewal's day (paused, started
  // late or ended early).
  "budgets",
  "budget_amounts",
  "budget_month_ends",
]
/** Filtered lists kept per revision, so the next page is a binary search. */
const FILTERS_KEPT = 8
/**
 * Views kept in memory across workspaces: at most this many, holding at
 * most this many payments together (a 100 k ledger's view is ~100 MB).
 */
const VIEWS_KEPT = 8
const ROWS_KEPT = 300_000
const RECENT = 8
const EMPTY_ROWS: LedgerRow[] = []

export type CompressedSummary = {
  json: string
  br: Buffer
  gzip: Buffer
  etag: string
}

export type ServiceSummary = {
  reportingCurrency: string
  asOf: string
  summaries: AccountSummary[]
  hints: Record<string, AccountHints>
}

type SummaryCore = Omit<LedgerSummary, "summaries" | "hints">

type State = {
  key: string
  view: LedgerView
  accounts: Map<string, Account>
  /** Rows grouped by account in `view.rows` order (for account hints). */
  viewByAccount: Map<string, LedgerRow[]>
  byId: Map<string, LedgerRow>
  /** The rows in the order pages use (compareDesc), for binary search. */
  ordered: LedgerRow[]
  /** Rows grouped by account in `ordered` order (built lazily when reordered). */
  byAccount?: Map<string, LedgerRow[]>
  /** Rows grouped by service in `ordered` order (built lazily on first filter). */
  byService?: Map<string, LedgerRow[]>
  /** Account summaries grouped by service (built lazily on serviceSummary). */
  summariesByService?: Map<string, AccountSummary[]>
  /** Lower-cased search text of every row, built on the first search. */
  haystacks?: Map<string, string>
  filtered: Map<string, LedgerRow[]>
  /** Month totals per filter key, so repeated page-1 reads skip the scan. */
  monthTotals: Map<string, PaymentsMonth[]>
  /** Shared fields of summary() and summarySlim(), computed once. */
  summaryCore?: SummaryCore
  /** Per-account hints computed on demand and reused by summary(). */
  accountHints: Map<string, AccountHints>
  summary?: LedgerSummary
  /** The summary serialized once per revision. */
  summaryJson?: string
  summaryCompressed?: CompressedSummary
  summarySlim?: LedgerSummary
  summarySlimJson?: string
  summarySlimCompressed?: CompressedSummary
  summaryOverview?: LedgerSummary
  summaryOverviewJson?: string
  summaryOverviewCompressed?: CompressedSummary
  /** Services and plans by id, for names (a rename bumps the revision). */
  names?: { services: Map<string, Service>; plans: Map<string, Plan> }
  /** Every account as agents read it (GET /subscriptions). */
  subscriptions?: SubscriptionRows
}

/**
 * The subscription read model of one workspace, kept until something it
 * depends on changes. Temporary triggers on the ledger's own connection
 * count writes to the tables it reads, whatever code wrote them; a write
 * from another process (the CLI) changes `PRAGMA data_version`; new rates
 * change the FX version; midnight in the workspace's zone changes `asOf`.
 */
export class LedgerReads {
  private state: State | null = null
  private revision: Database.Statement
  private dataVersion: Database.Statement

  constructor(
    private store: Store,
    sqlite: Database.Database,
    private fx: FxService
  ) {
    const bump = "update ledger_reads_revision set n = n + 1;"
    sqlite.exec(
      [
        "create temp table if not exists ledger_reads_revision (n integer not null);",
        "insert into ledger_reads_revision select 0 where not exists (select 1 from ledger_reads_revision);",
        ...WATCHED_ALL.flatMap((table) =>
          ["insert", "update", "delete"].map(
            (op) =>
              `create temp trigger if not exists ledger_reads_${table}_${op} after ${op} on main.${table} begin ${bump} end;`
          )
        ),
        // Only reportingCurrency and timeZone affect the derived ledger views;
        // editing themes, displayCurrencies, ownNames or spendingCurrency does not.
        `create temp trigger if not exists ledger_reads_settings_insert after insert on main.settings when new.key in ('reportingCurrency', 'timeZone') begin ${bump} end;`,
        `create temp trigger if not exists ledger_reads_settings_update after update on main.settings when new.key in ('reportingCurrency', 'timeZone') or old.key in ('reportingCurrency', 'timeZone') begin ${bump} end;`,
        `create temp trigger if not exists ledger_reads_settings_delete after delete on main.settings when old.key in ('reportingCurrency', 'timeZone') begin ${bump} end;`,
        // A card's currency decides which of its payments need the bank's figure;
        // label, institution and last4 do not affect any derived LedgerRow.
        `create temp trigger if not exists ledger_reads_payment_methods_insert after insert on main.payment_methods begin ${bump} end;`,
        `create temp trigger if not exists ledger_reads_payment_methods_update after update of currency on main.payment_methods when old.currency is not new.currency begin ${bump} end;`,
        `create temp trigger if not exists ledger_reads_payment_methods_delete after delete on main.payment_methods begin ${bump} end;`,
        // Only name (search haystacks) and grace_days (account summaries) affect
        // LedgerView; notes, color, icon, website and category do not.
        `create temp trigger if not exists ledger_reads_services_insert after insert on main.services begin ${bump} end;`,
        `create temp trigger if not exists ledger_reads_services_update after update of name, grace_days on main.services when old.name is not new.name or old.grace_days is not new.grace_days begin ${bump} end;`,
        `create temp trigger if not exists ledger_reads_services_delete after delete on main.services begin ${bump} end;`,
      ].join("\n")
    )
    this.revision = sqlite
      .prepare("select n from temp.ledger_reads_revision")
      .pluck()
    this.dataVersion = sqlite.prepare("pragma data_version").pluck()
  }

  private currentKey(): { key: string; asOf: IsoDate } {
    const asOf = today(this.store.getSettings().timeZone)
    const key = [
      this.revision.get(),
      this.dataVersion.get(),
      this.fx.version,
      asOf,
    ].join(":")
    return { key, asOf: asOf as IsoDate }
  }

  private current(): State {
    const { key, asOf } = this.currentKey()
    if (this.state?.key === key) {
      touch(this)
      return this.state
    }
    const {
      view,
      accounts,
      byAccount: viewByAccount,
    } = buildLedgerViewWithAccounts(this.store, this.fx, asOf)
    const ordered = inPageOrder(view.rows)
    this.state = {
      key,
      view,
      accounts,
      viewByAccount,
      byId: new Map(view.rows.map((r) => [r.id, r])),
      ordered,
      byAccount: ordered === view.rows ? viewByAccount : undefined,
      accountHints: new Map(),
      filtered: new Map(),
      monthTotals: new Map(),
    }
    touch(this)
    return this.state
  }

  /** Drops the cached view (memory pressure from other workspaces). */
  forget() {
    this.state = null
  }

  /** Current revision key (`revision:dataVersion:fxVersion:asOf`) for ETags. */
  etag(): string {
    const { key } = this.currentKey()
    if (this.state?.key === key) touch(this)
    return key
  }

  /** summary() as JSON, serialized once per revision. */
  summaryJson(): string {
    const state = this.current()
    return (state.summaryJson ??= JSON.stringify(this.summary()))
  }

  /** summarySlim() as JSON, serialized once per revision. */
  summarySlimJson(): string {
    const state = this.current()
    return (state.summarySlimJson ??= JSON.stringify(this.summarySlim()))
  }

  /** summaryOverview() as JSON, serialized once per revision. */
  summaryOverviewJson(): string {
    const state = this.current()
    return (state.summaryOverviewJson ??= JSON.stringify(
      this.summaryOverview()
    ))
  }

  /** Pre-compressed full summary (brotli + gzip), cached lazily per revision. */
  summaryCompressed(): CompressedSummary {
    const state = this.current()
    return (state.summaryCompressed ??= compressSummary(
      this.summaryJson(),
      state.key
    ))
  }

  /** Pre-compressed slim summary (brotli + gzip), cached lazily per revision. */
  summarySlimCompressed(): CompressedSummary {
    const state = this.current()
    return (state.summarySlimCompressed ??= compressSummary(
      this.summarySlimJson(),
      state.key
    ))
  }

  /** Pre-compressed overview-only summary (brotli + gzip), cached lazily per revision. */
  summaryOverviewCompressed(): CompressedSummary {
    const state = this.current()
    return (state.summaryOverviewCompressed ??= compressSummary(
      this.summaryOverviewJson(),
      state.key
    ))
  }

  /** How many payments the cached view holds (for the memory budget). */
  get size() {
    return this.state?.view.rows.length ?? 0
  }

  /** The whole ledger: every payment, as the API has always served it. */
  view(): LedgerView {
    return this.current().view
  }

  private core(state: State): SummaryCore {
    if (state.summaryCore) return state.summaryCore
    const { view, accounts } = state
    const month = view.asOf.slice(0, 7)
    const channels: string[] = []
    const seenChannels = new Set<string>()
    const currencies = new Set<string>()
    const methods = new Map<string | null, MethodTotal>()
    for (const r of view.rows) {
      currencies.add(r.currency)
      if (r.channel && !seenChannels.has(r.channel)) {
        seenChannels.add(r.channel)
        channels.push(r.channel)
      }
      const value = countedReporting(r)
      if (value !== null) {
        let m = methods.get(r.methodId)
        if (!m) {
          m = {
            methodId: r.methodId,
            monthMinor: 0,
            allMinor: 0,
            count: 0,
          }
          methods.set(r.methodId, m)
        }
        m.allMinor += value
        m.count += 1
        if (r.paidOn.startsWith(month)) m.monthMinor += value
      }
    }
    const payers: Record<string, string> = Object.create(null)
    let budgets: Budget[] | null = null
    let lookup: BudgetLookup | null = null
    for (const s of view.summaries)
      for (const renewal of s.renewals) {
        const row = state.byId.get(renewal.paymentId)
        if (!row || row.fromBalance) continue
        const account = accounts.get(row.accountId)
        const basePayer = row.reimburseById ?? account?.reimburseById ?? null
        if (!basePayer) continue
        if (!budgets) {
          budgets = this.store.listBudgets()
          lookup = budgetLookup(budgets)
        }
        const party = inheritedPayer(
          budgets,
          basePayer,
          {
            // The day the renewal form would fill in.
            day: account
              ? nextRenewal(row, account, view.asOf).paidOn
              : renewal.dueOn,
            currency: renewal.currency,
            kind: "subscription",
            budgetId: row.budgetId,
            offBudget: row.offBudget,
          },
          lookup!
        )
        if (party) payers[renewal.paymentId] = party
      }
    state.summaryCore = {
      reportingCurrency: view.reportingCurrency,
      asOf: view.asOf,
      overview: { ...view.overview, monthly: chartMonths(view.overview) },
      paymentCount: view.rows.length,
      recent: view.rows.slice(0, RECENT),
      channels,
      currencies: [...currencies],
      methods: [...methods.values()],
      payers,
    }
    return state.summaryCore
  }

  private hintsFor(
    state: State,
    accountId: string,
    rows: LedgerRow[]
  ): AccountHints {
    let hint = state.accountHints.get(accountId)
    if (!hint) {
      hint = computeAccountHints(rows)
      state.accountHints.set(accountId, hint)
    }
    return hint
  }

  summary(): LedgerSummary {
    const state = this.current()
    if (state.summary) return state.summary
    const core = this.core(state)
    // Without a prototype: an imported id like "constructor" is a key
    // like any other.
    const hints: Record<string, AccountHints> = Object.create(null)
    for (const [accountId, rows] of state.viewByAccount) {
      hints[accountId] = this.hintsFor(state, accountId, rows)
    }
    state.summary = {
      ...core,
      summaries: state.view.summaries,
      hints,
    }
    return state.summary
  }

  /**
   * Slim summary for initial screen loads: trims account timeline segments to
   * the recent 12 months, drops plan change history, and omits per-account form
   * hints (fetched on demand via accountHints() or serviceSummary()).
   */
  summarySlim(): LedgerSummary {
    const state = this.current()
    if (state.summarySlim) return state.summarySlim
    const core = this.core(state)
    const cutoff = addMonths(`${state.view.asOf.slice(0, 7)}-01`, -11)
    const summaries = state.view.summaries.map((s) =>
      s.segments.length === 0 && s.changes.length === 0
        ? s
        : {
            ...s,
            segments: s.segments.filter((seg) => seg.end > cutoff),
            changes: [],
          }
    )
    state.summarySlim = {
      ...core,
      summaries,
      hints: Object.create(null),
    }
    return state.summarySlim
  }

  /**
   * Compact summary for Overview & Payments (~20 KB instead of multi-MB):
   * drops account summaries/hints and keeps only the top services, top
   * upcoming renewals, and their payers.
   */
  summaryOverview(): LedgerSummary {
    const state = this.current()
    if (state.summaryOverview) return state.summaryOverview
    const core = this.core(state)
    const asOf = state.view.asOf
    const until = addDays(asOf, 14)
    let soonCount = 0
    let soonCurrency: string | null = null
    let mixedCurrency = false
    let soonNativeMinor = 0
    let soonReportingMinor = 0
    let soonHasUnpriced = false
    for (const u of core.overview.upcoming) {
      if (u.dueOn < asOf || u.dueOn > until) continue
      soonCount++
      if (soonCurrency === null) soonCurrency = u.currency
      else if (soonCurrency !== u.currency) mixedCurrency = true
      soonNativeMinor += u.amountMinor
      if (u.reportingMinor === null) soonHasUnpriced = true
      else soonReportingMinor += u.reportingMinor
    }
    const upcoming = core.overview.upcoming.slice(0, 12)
    const payers: Record<string, string> = Object.create(null)
    for (const u of upcoming) {
      const p = core.payers[u.paymentId]
      if (p) payers[u.paymentId] = p
    }
    state.summaryOverview = {
      ...core,
      overview: {
        ...core.overview,
        services: core.overview.services.slice(0, 7),
        upcoming,
      },
      channels: core.channels.slice(0, 50),
      payers,
      summaries: [],
      hints: Object.create(null),
      soonRenewals: {
        count: soonCount,
        currency: mixedCurrency ? null : soonCurrency,
        nativeMinor: mixedCurrency ? 0 : soonNativeMinor,
        reportingMinor: soonReportingMinor,
        hasUnpriced: soonHasUnpriced,
      },
    }
    return state.summaryOverview
  }

  private names(state: State) {
    return (state.names ??= {
      services: new Map(this.store.listServices().map((s) => [s.id, s])),
      plans: new Map(this.store.listPlans().map((p) => [p.id, p])),
    })
  }

  /**
   * Subscriptions as agents read them: one self-describing row per
   * account with names, status, next charge and exact decimals. Built
   * once per revision; `include` only filters.
   */
  subscriptions(include: "current" | "all"): AgentSubscriptions {
    const state = this.current()
    if (!state.subscriptions) {
      const { services, plans } = this.names(state)
      state.subscriptions = subscriptionRows({
        asOf: state.view.asOf as IsoDate,
        reportingCurrency: state.view.reportingCurrency,
        overview: state.view.overview,
        summaries: state.view.summaries,
        accounts: state.accounts,
        services,
        plans,
        rowsByAccount: state.viewByAccount,
      })
    }
    return agentSubscriptions(state.subscriptions, include)
  }

  /** Full summaries (all segments & changes) and hints for one service's accounts. */
  serviceSummary(serviceId: string): ServiceSummary {
    const state = this.current()
    if (!state.summariesByService) {
      const map = new Map<string, AccountSummary[]>()
      for (const s of state.view.summaries) {
        let list = map.get(s.serviceId)
        if (!list) map.set(s.serviceId, (list = []))
        list.push(s)
      }
      state.summariesByService = map
    }
    const summaries = state.summariesByService.get(serviceId) ?? []
    const hints: Record<string, AccountHints> = Object.create(null)
    for (const s of summaries) {
      const rows = state.viewByAccount.get(s.accountId)
      if (rows && rows.length > 0)
        hints[s.accountId] = this.hintsFor(state, s.accountId, rows)
    }
    return {
      reportingCurrency: state.view.reportingCurrency,
      asOf: state.view.asOf,
      summaries,
      hints,
    }
  }

  /** Payment-form defaults for one account, computed lazily in O(accountPayments). */
  accountHints(accountId: string): AccountHints | null {
    const state = this.current()
    const rows = state.viewByAccount.get(accountId)
    if (!rows || rows.length === 0) return null
    return this.hintsFor(state, accountId, rows)
  }

  /**
   * One page of payments, newest first, filtered and searched here so the
   * app never holds the whole ledger. The order is total (paid day, when
   * recorded, id), so a cursor never skips or repeats a record.
   */
  page(
    filter: PaymentsFilter,
    cursor: string | null,
    limit: number
  ): PaymentsPage {
    return this.pageOf(this.current(), filter, cursor, limit)
  }

  /**
   * A page with the names and currency decimals its records need, for
   * tokens: read from the same revision as the page itself.
   */
  pageWithContext(
    filter: PaymentsFilter,
    cursor: string | null,
    limit: number
  ) {
    const state = this.current()
    const page = this.pageOf(state, filter, cursor, limit)
    return {
      ...page,
      ...pageContext(page.items, state.view.reportingCurrency, {
        accounts: state.accounts,
        ...this.names(state),
      }),
    }
  }

  private pageOf(
    state: State,
    filter: PaymentsFilter,
    cursor: string | null,
    limit: number
  ): PaymentsPage {
    const q = filter.q?.trim().toLowerCase() ?? ""
    const key = filterKey(filter, q)
    const rows = this.filtered(state, filter, q, key)
    let start = 0
    const after = cursor ? decodeCursor(cursor) : null
    if (after) {
      // First row that sorts after the cursor (rows are in descending order).
      let lo = 0
      let hi = rows.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (compareDesc(rows[mid], after) <= 0) lo = mid + 1
        else hi = mid
      }
      start = lo
    }
    const items = rows.slice(start, start + limit)
    const last = items.at(-1)
    const page: PaymentsPage = {
      currency: state.view.reportingCurrency,
      items,
      next:
        last && start + limit < rows.length
          ? encodeCursor([last.paidOn, last.createdAt, last.id])
          : null,
      total: rows.length,
    }
    if (!cursor) {
      let months = state.monthTotals.get(key)
      if (months) {
        state.monthTotals.delete(key)
        state.monthTotals.set(key, months)
      } else {
        months = monthTotals(rows)
        state.monthTotals.set(key, months)
        if (state.monthTotals.size > FILTERS_KEPT)
          state.monthTotals.delete(state.monthTotals.keys().next().value!)
      }
      page.months = months
    }
    return page
  }

  /** Records by id, in the order asked; unknown ids are left out. */
  byIds(ids: string[]): LedgerRow[] {
    const { byId } = this.current()
    return ids.flatMap((id) => {
      const row = byId.get(id)
      return row ? [row] : []
    })
  }

  /**
   * Records a payment may duplicate: the same service, within a month
   * either way, closest first, not already a duplicate themselves.
   */
  duplicates(id: string): LedgerRow[] {
    const state = this.current()
    const { byId, accounts } = state
    const row = byId.get(id)
    if (!row) return []
    const serviceId = accounts.get(row.accountId)?.serviceId
    const targetDay = dayNumber(row.paidOn)
    const minDay = addDays(row.paidOn, -31)
    const maxDay = addDays(row.paidOn, 31)
    const pool =
      serviceId !== undefined && state.byService
        ? (state.byService.get(serviceId) ?? EMPTY_ROWS)
        : state.ordered
    // Binary search for the first row with paidOn <= maxDay (ordered DESC).
    let lo = 0
    let hi = pool.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (pool[mid].paidOn > maxDay) lo = mid + 1
      else hi = mid
    }
    const matches: { row: LedgerRow; dist: number }[] = []
    for (let i = lo; i < pool.length; i++) {
      const r = pool[i]
      if (r.paidOn < minDay) break
      if (
        r.id === row.id ||
        r.duplicateOfId ||
        accounts.get(r.accountId)?.serviceId !== serviceId
      )
        continue
      const dist = Math.abs(dayNumber(r.paidOn) - targetDay)
      if (dist <= 31) matches.push({ row: r, dist })
    }
    matches.sort((a, b) => a.dist - b.dist)
    return matches.slice(0, 12).map((m) => m.row)
  }

  private rowsByAccount(state: State, accountId: string): LedgerRow[] {
    if (!state.byAccount) {
      const map = new Map<string, LedgerRow[]>()
      for (const r of state.ordered) {
        const list = map.get(r.accountId)
        if (list) list.push(r)
        else map.set(r.accountId, [r])
      }
      state.byAccount = map
    }
    return state.byAccount.get(accountId) ?? EMPTY_ROWS
  }

  private rowsByService(state: State, serviceId: string): LedgerRow[] {
    if (!state.byService) {
      const map = new Map<string, LedgerRow[]>()
      for (const r of state.ordered) {
        const sid = state.accounts.get(r.accountId)?.serviceId
        if (!sid) continue
        const list = map.get(sid)
        if (list) list.push(r)
        else map.set(sid, [r])
      }
      state.byService = map
    }
    return state.byService.get(serviceId) ?? EMPTY_ROWS
  }

  private filtered(
    state: State,
    filter: PaymentsFilter,
    q: string,
    key: string
  ): LedgerRow[] {
    const kept = state.filtered.get(key)
    if (kept) {
      // Most recently used last, so the oldest goes first.
      state.filtered.delete(key)
      state.filtered.set(key, kept)
      return kept
    }
    let base: LedgerRow[]
    if (filter.account) {
      base =
        filter.service &&
        state.accounts.get(filter.account)?.serviceId !== filter.service
          ? EMPTY_ROWS
          : this.rowsByAccount(state, filter.account)
    } else if (filter.service) {
      base = this.rowsByService(state, filter.service)
    } else {
      base = state.ordered
    }
    let rows: LedgerRow[]
    if (
      !filter.kind &&
      (!filter.view || filter.view === "all") &&
      !filter.refundable &&
      !q
    ) {
      rows = base
    } else {
      const haystacks = q ? this.haystacks(state) : null
      // A typed amount matches however the person's locale writes it.
      const needles = q ? [...new Set([q, ...amountQueryForms(q)])] : []
      rows = base.filter((r) => {
        if (filter.kind && r.kind !== filter.kind) return false
        if (filter.view === "excluded" && r.counts) return false
        if (filter.view === "review" && !needsReview(r)) return false
        if (filter.refundable && (r.kind === "refund" || r.status !== "paid"))
          return false
        if (haystacks) {
          const haystack = haystacks.get(r.id)!
          if (!needles.some((n) => haystack.includes(n))) return false
        }
        return true
      })
    }
    state.filtered.set(key, rows)
    if (state.filtered.size > FILTERS_KEPT)
      state.filtered.delete(state.filtered.keys().next().value!)
    return rows
  }

  /**
   * The text a search looks in: what the payments list shows of a row,
   * the amounts with all their minor digits ("18.40", not "18.4"). Kept
   * with the state, so a write, new rates or another reporting currency
   * build it again.
   */
  private haystacks(state: State): Map<string, string> {
    if (state.haystacks) return state.haystacks
    const reporting = state.view.reportingCurrency
    const { services, plans } = this.names(state)
    const out = new Map<string, string>()
    for (const r of state.view.rows) {
      const account = state.accounts.get(r.accountId)
      const service = account ? services.get(account.serviceId) : undefined
      const plan = r.planId ? plans.get(r.planId) : undefined
      out.set(
        r.id,
        [
          service?.name,
          account?.label,
          account?.login,
          plan?.name,
          r.channel,
          r.note,
          r.sourceTitle,
          r.externalId,
          r.paidOn,
          amountSearchText(r.amountMinor, r.currency),
          r.creditAmountMinor != null && r.creditCurrency
            ? amountSearchText(r.creditAmountMinor, r.creditCurrency)
            : null,
          r.currency !== reporting && r.reportingMinor !== null
            ? amountSearchText(r.reportingMinor, reporting)
            : null,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
      )
    }
    state.haystacks = out
    return out
  }
}

function filterKey(filter: PaymentsFilter, q: string): string {
  return JSON.stringify([
    filter.service ?? "",
    filter.account ?? "",
    filter.kind ?? "",
    filter.view ?? "all",
    filter.refundable ?? false,
    q,
  ])
}

function compressSummary(json: string, etag: string): CompressedSummary {
  let buf: Buffer | null = null
  let br: Buffer | null = null
  let gzip: Buffer | null = null
  const raw = () => (buf ??= Buffer.from(json, "utf8"))
  return {
    json,
    etag,
    get br() {
      if (!br) {
        const b = raw()
        br = brotliCompressSync(b, {
          params: {
            [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
            [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
            [zlibConstants.BROTLI_PARAM_SIZE_HINT]: b.length,
          },
        })
      }
      return br
    },
    get gzip() {
      if (!gzip) gzip = gzipSync(raw(), { level: 6 })
      return gzip
    },
  }
}

/** Payment-form defaults for one account from its rows (newest first). */
function computeAccountHints(rows: LedgerRow[]): AccountHints {
  const hint: AccountHints = {
    renewFrom: null,
    byKind: {},
    methodId: null,
    reimburseById: null,
    budgetId: null,
    offBudget: false,
  }
  let paidSeen = false
  let renewEnd: string | undefined
  for (const r of rows) {
    if (r.status === "paid") {
      // The latest paid record of any kind that money left a card for
      // (one paid from the service's balance has no card, payer or budget).
      if (!r.fromBalance && !paidSeen) {
        paidSeen = true
        hint.methodId = r.methodId
        hint.reimburseById = r.reimburseById
        hint.budgetId = r.budgetId
        hint.offBudget = r.offBudget
      }
      hint.byKind[r.kind] ??= {
        planId: r.planId,
        amountMinor: r.amountMinor,
        currency: r.currency,
        faceAmountMinor: r.faceAmountMinor,
        faceCurrency: r.faceCurrency,
        creditAmountMinor: r.creditAmountMinor,
        creditCurrency: r.creditCurrency,
        channel: r.channel,
        fromBalance: r.fromBalance,
      }
    }
    // The period that ends last; on a tie, the first in the list.
    if (
      r.kind === "subscription" &&
      r.inEffect &&
      r.coverStart &&
      r.coverEnd &&
      r.coverEnd > r.coverStart
    ) {
      if (renewEnd === undefined || r.coverEnd > renewEnd) {
        renewEnd = r.coverEnd
        hint.renewFrom = r.id
      }
    }
  }
  return hint
}

/**
 * The spending chart stacks the four biggest services of its range (12 or
 * 24 months, or all) over one "other" band. Only services that make a top
 * four of some range are broken out; the rest stay in each month's total.
 */
export const CHART_RANGES = [12, 24, Infinity]
export const CHART_TOP = 4

function chartMonths(overview: Overview): Overview["monthly"] {
  const keep = new Set<string>()
  for (const range of CHART_RANGES) {
    const totals = new Map<string, number>()
    for (const point of overview.monthly.slice(-range))
      for (const [id, v] of Object.entries(point.byService))
        totals.set(id, (totals.get(id) ?? 0) + v)
    for (const [id] of [...totals]
      .sort((a, b) => b[1] - a[1])
      .slice(0, CHART_TOP))
      keep.add(id)
  }
  return overview.monthly.map((point) => ({
    ...point,
    byService: Object.fromEntries(
      Object.entries(point.byService).filter(([id]) => keep.has(id))
    ),
  }))
}

/** Newest first by paid day, then by when recorded, then by id. */
function compareDescFields(
  paidOnA: string,
  createdAtA: string,
  idA: string,
  paidOnB: string,
  createdAtB: string,
  idB: string
): number {
  if (paidOnA !== paidOnB) return paidOnA > paidOnB ? -1 : 1
  if (createdAtA !== createdAtB) return createdAtA > createdAtB ? -1 : 1
  if (idA !== idB) return idA > idB ? -1 : 1
  return 0
}

function compareDesc(
  r: Pick<LedgerRow, "paidOn" | "createdAt" | "id">,
  key: [string, string, string]
): number {
  return compareDescFields(r.paidOn, r.createdAt, r.id, key[0], key[1], key[2])
}

function compareDescRows(
  a: Pick<LedgerRow, "paidOn" | "createdAt" | "id">,
  b: Pick<LedgerRow, "paidOn" | "createdAt" | "id">
): number {
  return compareDescFields(
    a.paidOn,
    a.createdAt,
    a.id,
    b.paidOn,
    b.createdAt,
    b.id
  )
}

/**
 * The rows in page order. SQLite already sorts them so, except where it
 * compares ids as UTF-8 bytes and JavaScript as UTF-16 (ids with
 * characters beyond U+FFFF, from an import): then sort here, so a cursor's
 * binary search and the list agree.
 */
function inPageOrder(rows: LedgerRow[]): LedgerRow[] {
  for (let i = 1; i < rows.length; i++) {
    if (compareDescRows(rows[i - 1], rows[i]) > 0)
      return [...rows].sort(compareDescRows)
  }
  return rows
}

function monthTotals(rows: LedgerRow[]): PaymentsMonth[] {
  const months: PaymentsMonth[] = []
  for (const r of rows) {
    const month = r.paidOn.slice(0, 7)
    let last = months.at(-1)
    if (last?.month !== month) {
      last = { month, count: 0, totalMinor: 0 }
      months.push(last)
    }
    last.count += 1
    last.totalMinor += countedReporting(r) ?? 0
  }
  return months
}

function encodeCursor(key: [string, string, string]): string {
  return Buffer.from(JSON.stringify(key), "utf8").toString("base64url")
}

function decodeCursor(cursor: string): [string, string, string] | null {
  try {
    const key = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))
    return Array.isArray(key) &&
      key.length === 3 &&
      key.every((k) => typeof k === "string")
      ? (key as [string, string, string])
      : null
  } catch {
    return null
  }
}

/** Most recently used last: the views kept in memory. */
const inMemory = new Set<LedgerReads>()
function touch(reads: LedgerReads) {
  inMemory.delete(reads)
  inMemory.add(reads)
  let rows = 0
  for (const kept of inMemory) rows += kept.size
  // The view just used always stays.
  while (
    inMemory.size > 1 &&
    (inMemory.size > VIEWS_KEPT || rows > ROWS_KEPT)
  ) {
    const oldest = inMemory.values().next().value!
    rows -= oldest.size
    inMemory.delete(oldest)
    oldest.forget()
  }
}

const readsOf = new WeakMap<Database.Database, LedgerReads>()

/** A closed ledger's view leaves memory with it. */
export function forgetReads(sqlite: Database.Database) {
  const reads = readsOf.get(sqlite)
  if (!reads) return
  inMemory.delete(reads)
  reads.forget()
  readsOf.delete(sqlite)
}

/** The read model of a workspace ledger (one per open connection). */
export function ledgerReads(
  ledger: { store: Store; sqlite: Database.Database },
  fx: FxService
): LedgerReads {
  let reads = readsOf.get(ledger.sqlite)
  if (!reads) {
    reads = new LedgerReads(ledger.store, ledger.sqlite, fx)
    readsOf.set(ledger.sqlite, reads)
  }
  return reads
}
