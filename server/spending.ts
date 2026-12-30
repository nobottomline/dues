import { createHash, randomUUID } from "node:crypto"
import {
  effectiveMcc,
  merchantKey,
  parseCardDescriptor,
} from "../shared/merchant"
import { isSafePattern } from "../shared/regex-safety"
import {
  and,
  asc,
  between,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm"
import type { z } from "zod"
import {
  addDays,
  addMonths,
  diffDays,
  monthKey,
  type IsoDate,
} from "../shared/dates"
import {
  entryTitle,
  classify,
  compileClassifier,
  type Classification,
  type ClassifyInput,
  DEFAULT_CATEGORIES,
  emptyTotals,
  categoryId,
  matchPayments,
  matchSharedBills,
  paymentFitsLine,
  PAYMENT_WINDOW_DAYS,
  pairTransfers,
  SHARED_BILL_DAYS,
  mergeRecurring,
  type RecurringPart,
  SUBSCRIPTION_LIKE,
  TRANSFER_MCC,
  BUILTIN_RULES,
  categoryForBank,
  categoryFromBankOnly,
  LABEL_FITS_SUBSCRIPTION,
  labelRulesOutSubscription,
  RESELLERS_RULE,
  vagueService,
  cleanDescription,
  ruleRuns,
  type Category,
  type Entry,
  type MoneyAccount,
  type MoneyAccountKind,
  type Rule,
  type Split,
  type SpendingTotals,
  type bulkClassifyInput,
  type entryClassifyInput,
  type manualEntryInput,
  type moneyAccountInput,
  type moneyAccountPatch,
  type RuleInput,
} from "../shared/spending"
import type { CardLines } from "../shared/card-totals"
import {
  probableRenewals,
  RENEWAL_EARLY_DAYS,
  RENEWAL_LATE_DAYS,
  type ProbableRenewal,
  type UnexplainedLine,
} from "../shared/probable-renewals"
import type { MethodKind, Payment, PaymentMethod } from "../shared/domain"
import type { Db } from "./db/client"
import {
  accounts as ledgerAccounts,
  categories,
  claimLines,
  entries,
  importBatches,
  moneyAccounts,
  paymentMethods,
  payments,
  rules,
  services as ledgerServices,
  splits,
} from "./db/schema"
import {
  parseStatement,
  type ParsedStatement,
  type StagedGroup,
} from "./importers"
import { ConflictError, NotFoundError, type Store } from "./store"
import {
  type BudgetItem,
  budgetMonth,
  budgetWindow,
  firstMonth,
  REFUND_HOPS,
  type BudgetAssignment,
  type BudgetMonth,
  type BudgetPayment,
  type PaymentLine,
} from "../shared/budgets"

export type Convert = (
  amountMinor: number,
  from: string,
  to: string,
  day: string
) => number | null

const now = () => new Date().toISOString()

export type ImportPreview = {
  format: ParsedStatement["format"]
  fileHash: string
  groups: {
    key: string
    name: string
    kind: StagedGroup["kind"]
    institution: string
    currency: string
    identifiers: string[]
    periodFrom: string | null
    periodTo: string | null
    rows: number
    accountId: string | null
    /** Lines not in Dues yet: they will be added. */
    newRows: number
    /** Lines someone added by hand: the bank's line joins them. */
    handRows: number
    alreadyImported: boolean
  }[]
}

export type ImportResult = {
  batches: {
    id: string
    accountId: string
    rowsNew: number
    /** Lines joined with ones added by hand (no new line). */
    rowsMerged: number
    /** Lines already here from another export format of the account. */
    rowsElsewhere: number
    rowsUpdated: number
  }[]
  transfersPaired: number
  paymentsMatched: number
}

/**
 * Everyday spending: money accounts, statement imports, rules, matching
 * and monthly summaries. Lives beside the subscription ledger in the same
 * database; it reads subscription payments to match bank charges to them.
 */
/** Creates the built-in categories that are missing (idempotent). */
export function ensureDefaultCategories(db: Db) {
  for (const c of DEFAULT_CATEGORIES) {
    db.insert(categories)
      .values({
        id: categoryId(c.key),
        key: c.key,
        kind: c.kind,
        parentId: c.parent ? categoryId(c.parent) : null,
      })
      .onConflictDoNothing()
      .run()
  }
}

export type OperationsFilter =
  "all" | "spend" | "subscription" | "transfer" | "income" | "unsorted"

export type OperationsPage = {
  items: (Entry & {
    /** What friends sent back for this bill. */
    returnedMinor: number
    /** For a friend's share: the bill it pays. */
    shareBill: { description: string; occurredOn: string } | null
  })[]
  /** Matching lines, counted up to OPERATIONS_COUNT_CAP + 1. */
  total: number
  next: string | null
}

export const OPERATIONS_COUNT_CAP = 10_000

const encodeCursor = (key: string[]) =>
  Buffer.from(JSON.stringify(key)).toString("base64url")
function decodeCursor(cursor: string): string[] | null {
  try {
    const key = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))
    // The last line's sort key, then the period (absent before it was kept).
    return Array.isArray(key) &&
      (key.length === 4 || key.length === 6) &&
      key.every((k) => typeof k === "string")
      ? key
      : null
  } catch {
    return null
  }
}

export type MatchReview = {
  splitId: string
  occurredOn: string
  description: string
  amountMinor: number
  currency: string
  account: string | null
  candidates: {
    paymentId: string
    service: string
    account: string | null
    plan: string | null
    paidOn: string
    amountMinor: number
    currency: string
    linkedHere: boolean
    linkedElsewhere: boolean
    /** Confirming it writes the bank's figure into the payment. */
    settles: boolean
  }[]
}

/** Currencies whose month totals are kept at once (any may be asked for). */
const MONTH_CACHE_CURRENCIES = 6
/**
 * Months kept per currency, least recently read dropped first: over two
 * centuries of history, so switching between all time and a single month
 * never thrashes the cache.
 */
const MONTH_CACHE_MONTHS = 2500
/** Cached budget months kept per workspace (LRU). */
const BUDGET_CACHE_SIZE = 24
/** Cached capped operations counts kept per revision (LRU). */
const OPS_COUNT_CACHE_SIZE = 16
/** Maximum `outside` charges returned when `view({ slim: true })`. */
const SLIM_OUTSIDE_CAP = 50
/**
 * The earliest month views reach back to. A mistyped year (0026 for 2026)
 * would otherwise stretch all time over two thousand empty years.
 */
export const FIRST_LEDGER_MONTH = "1900-01"

/**
 * Days around a line written by hand that a scoped matching pass rereads:
 * more than a transfer's two legs or a charge and its payment can be apart
 * (three days each way), with room for a leg that gives up its partner.
 */
const MATCH_MARGIN_DAYS = 7
/** How long after a charge its full return is still taken for its own. */
const RETURN_DAYS = 30
/** Separate windows a scoped pass takes before the full pass is cheaper. */
const MATCH_MAX_WINDOWS = 32
/** Max fixed-point iterations or total days spanned before falling back to full match. */
const MATCH_MAX_ITERATIONS = 16
const MATCH_MAX_SPAN_DAYS = 180

function mergeRanges(list: [IsoDate, IsoDate][]): [IsoDate, IsoDate][] {
  if (!list.length) return []
  const sorted = [...list].sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
  )
  const out: [IsoDate, IsoDate][] = [[sorted[0][0], sorted[0][1]]]
  for (let i = 1; i < sorted.length; i++) {
    const prev = out[out.length - 1]
    const cur = sorted[i]
    if (cur[0] <= addDays(prev[1], 1)) {
      if (cur[1] > prev[1]) prev[1] = cur[1]
    } else {
      out.push([cur[0], cur[1]])
    }
  }
  return out
}

function totalSpanDays(list: [IsoDate, IsoDate][]): number {
  let days = 0
  for (const [from, to] of list) days += diffDays(from, to) + 1
  return days
}

function inRangeList(day: IsoDate, list: [IsoDate, IsoDate][]): boolean {
  return list.some(([from, to]) => day >= from && day <= to)
}

/** Disjoint border strips `margin` days outside each range in a merged list. */
function borderRanges(
  ranges: [IsoDate, IsoDate][],
  margin: number
): [IsoDate, IsoDate][] {
  const bands: [IsoDate, IsoDate][] = []
  for (let i = 0; i < ranges.length; i++) {
    const [from, to] = ranges[i]
    let leftStart = addDays(from, -margin)
    const leftEnd = addDays(from, -1)
    if (i > 0 && leftStart <= ranges[i - 1][1])
      leftStart = addDays(ranges[i - 1][1], 1)
    if (leftStart <= leftEnd) bands.push([leftStart, leftEnd])
    const rightStart = addDays(to, 1)
    let rightEnd = addDays(to, margin)
    if (i + 1 < ranges.length && rightEnd >= ranges[i + 1][0])
      rightEnd = addDays(ranges[i + 1][0], -1)
    if (rightStart <= rightEnd) bands.push([rightStart, rightEnd])
  }
  return mergeRanges(bands)
}

/** What the views need of one month, computed once per change. */
type MonthFacts = {
  totals: SpendingTotals
  missing: number
  /** Something of the month was converted into the currency. */
  counted: boolean
  unclassified: number
  /** The largest spending, by its amount in the view's currency. */
  biggest: { entry: Entry; valueMinor: number }[]
  /** Digital charges per merchant, for "Looks like subscriptions". */
  recurring: Map<string, RecurringPart>
}

/** Every `entries` column except `raw` (which no read path ever inspects). */
const ENTRY_COLS = {
  id: entries.id,
  accountId: entries.accountId,
  methodId: entries.methodId,
  occurredOn: entries.occurredOn,
  occurredAt: entries.occurredAt,
  postedOn: entries.postedOn,
  state: entries.state,
  amountMinor: entries.amountMinor,
  currency: entries.currency,
  merchantMinor: entries.merchantMinor,
  merchantCurrency: entries.merchantCurrency,
  description: entries.description,
  counterparty: entries.counterparty,
  mcc: entries.mcc,
  bankCategory: entries.bankCategory,
  bankRef: entries.bankRef,
  cashbackMinor: entries.cashbackMinor,
  payee: entries.payee,
  note: entries.note,
  importId: entries.importId,
  fingerprint: entries.fingerprint,
  fromManual: entries.fromManual,
  handDescription: entries.handDescription,
  handPayee: entries.handPayee,
  handMethodId: entries.handMethodId,
  handMerchantMinor: entries.handMerchantMinor,
  handMerchantCurrency: entries.handMerchantCurrency,
  budgetId: entries.budgetId,
  repeatDays: entries.repeatDays,
  offBudget: entries.offBudget,
  createdAt: entries.createdAt,
  updatedAt: entries.updatedAt,
}

type EntryRow = Omit<typeof entries.$inferSelect, "raw">

/** A split with its statement line, as matching sees it. */
type MatchRow = {
  split: typeof splits.$inferSelect
  entry: EntryRow
}

/** The kind of account a card or wallet draws on, made on its first use. */
const ACCOUNT_KIND_OF_METHOD = {
  card: "card",
  bank: "current",
  cash: "cash",
  wallet: "wallet",
  crypto: "wallet",
  other: "current",
} as const satisfies Record<MethodKind, MoneyAccountKind>

/**
 * Payments to look for lines of: by what was charged, and by the merchant's
 * price for one recorded with a face value.
 */
function withPrices<
  T extends {
    paidOn: string
    amountMinor: number
    faceAmountMinor?: number | null
  },
>(pending: T[]): { paidOn: string; amountMinor: number }[] {
  return [
    ...pending,
    ...pending.flatMap((p) =>
      p.faceAmountMinor == null
        ? []
        : [{ paidOn: p.paidOn, amountMinor: p.faceAmountMinor }]
    ),
  ]
}

/**
 * Whether a payment could be a line's charge, as the owner is offered it
 * and as a link they make is checked: the money (the charge, the merchant's
 * amount or the face value), its direction, the days between them, and a
 * card that is neither another one nor drawing on another account.
 */
function couldBe(
  p: {
    kind: string
    paidOn: string
    amountMinor: number
    currency: string
    faceAmountMinor?: number | null
    faceCurrency?: string | null
    methodId?: string | null
  },
  entry: {
    accountId: string
    occurredOn: string
    amountMinor: number
    currency: string
    merchantMinor?: number | null
    merchantCurrency?: string | null
    methodId?: string | null
  },
  methodAccount: Map<string, string | null>
) {
  const card = p.methodId ? methodAccount.get(p.methodId) : null
  return (
    (p.kind === "refund") === entry.amountMinor > 0 &&
    paymentFitsLine(p, entry) !== null &&
    !(p.methodId && entry.methodId && p.methodId !== entry.methodId) &&
    Math.abs(Date.parse(p.paidOn) - Date.parse(entry.occurredOn)) /
      86_400_000 <=
      PAYMENT_WINDOW_DAYS &&
    (!card || card === entry.accountId)
  )
}

/**
 * What confirming a line writes into its payment: the bank's figure where
 * the payment held the rate's estimate (`price`) or was written in the
 * merchant's currency (`merchant`, its price then kept as the face value).
 */
function settlePatch(
  p: {
    amountMinor: number
    currency: string
    faceAmountMinor: number | null
    faceCurrency: string | null
  },
  /** The currency of the payment's card, when it has one. */
  card: string | null | undefined,
  entry: {
    amountMinor: number
    currency: string
    merchantMinor?: number | null
    merchantCurrency?: string | null
  }
) {
  const charged = Math.abs(entry.amountMinor)
  if (p.currency === entry.currency && p.amountMinor === charged) return null
  const fit = paymentFitsLine(p, entry)
  // Only a card charged in the line's currency (or not set yet) can take
  // the line's figure.
  if (card && card !== entry.currency) return null
  // An estimate, or an older record in a third currency, next to the
  // merchant's price: the bank's figure in the line's currency.
  if (fit === "price")
    return p.currency === entry.currency
      ? { amountMinor: charged }
      : { amountMinor: charged, currency: entry.currency }
  if (fit === "merchant" && p.currency !== entry.currency)
    return {
      amountMinor: charged,
      currency: entry.currency,
      ...(p.faceAmountMinor === null
        ? { faceAmountMinor: p.amountMinor, faceCurrency: p.currency }
        : {}),
    }
  return null
}

/**
 * Guessed links the owner is asked about: on whole posted lines, the only
 * ones that can be a payment's charge (see resolveMatch). The badge and the
 * queue count the same.
 */
const REVIEWABLE = sql`${splits.matchDoubt} = 1 and ${splits.manual} = 0 and ${entries.state} = 'posted' and ${splits.amountMinor} = ${entries.amountMinor}`

/**
 * Fast JS check matching card descriptors (`PLACE\NAME` or `YANDEX 4121 ...`)
 * before invoking the parser, so search calls it only where it can matter.
 */
const CARD_DESCRIPTOR_RE = /yandex[^a-z]*\d{4}/i

/**
 * A card ending no card in the ledger has: still a card, so a row naming it
 * is not a row naming none (it never takes another card's hand line).
 */
function unknownCard(last4: string | null | undefined) {
  return last4 ? `ending:${last4}` : undefined
}

export class SpendingStore {
  constructor(
    readonly db: Db,
    readonly ledger: Store
  ) {
    ensureDefaultCategories(db)
    // SQLite's lower() folds ASCII only; search needs Cyrillic too.
    db.$client.function("ulower", { deterministic: true }, (value: unknown) =>
      typeof value === "string" ? value.toLowerCase() : value
    )
    // The name read from a card descriptor ("MOSKVA\YANDEX 4121 GO" is
    // "Yandex Go"), so search finds a line by the title it shows.
    db.$client.function(
      "card_merchant",
      { deterministic: true },
      (description: unknown, mcc: unknown) =>
        typeof description === "string" &&
        parseCardDescriptor(description, typeof mcc === "string" ? mcc : null)
          ? cleanDescription(description, typeof mcc === "string" ? mcc : null)
          : null
    )
    // Single combined search predicate: 1 C++<->JS crossing per row instead of 4.
    db.$client.function(
      "entry_matches",
      { deterministic: true },
      (
        description: unknown,
        counterparty: unknown,
        payee: unknown,
        needle: unknown
      ) => {
        if (typeof needle !== "string" || !needle) return 1
        if (
          typeof description === "string" &&
          description.toLowerCase().includes(needle)
        )
          return 1
        if (
          typeof counterparty === "string" &&
          counterparty.toLowerCase().includes(needle)
        )
          return 1
        if (typeof payee === "string" && payee.toLowerCase().includes(needle))
          return 1
        if (
          typeof description === "string" &&
          (description.includes("\\") ||
            CARD_DESCRIPTOR_RE.test(description)) &&
          parseCardDescriptor(description)
        )
          return cleanDescription(description).toLowerCase().includes(needle)
            ? 1
            : 0
        return 0
      }
    )
  }

  /* ------------------------------ Accounts ------------------------------ */

  private accountsWatch: import("better-sqlite3").Statement | null = null
  private dataVersionStmt: import("better-sqlite3").Statement | null = null
  private revStmt: import("better-sqlite3").Statement | null = null
  private txSeq = 0
  private busiest: { version: string; currency: string | null } | null = null
  private accountsCache: { version: string; accounts: MoneyAccount[] } | null =
    null

  private readDataVersion(): number {
    this.dataVersionStmt ??= this.db.$client
      .prepare("pragma data_version")
      .pluck()
    return this.dataVersionStmt.get() as number
  }

  /**
   * Consolidated temp-trigger revision counters for spending views, budgets,
   * bounds, operations counts, and catalog metadata. One trigger per table/op
   * keeps bulk-import overhead minimal, and temp writes roll back atomically
   * with any transaction rollback.
   */
  private revisions(): {
    ops: number
    budget: number
    bounds: number
    catalog: number
    spending: number
  } | null {
    const sqlite = this.db.$client
    if (!this.revStmt) {
      if (sqlite.inTransaction) return null
      const trigger = (table: string, op: string, body: string) =>
        `create temp trigger if not exists spending_rev_${table}_${op} after ${op} on main.${table} begin update spending_revisions set ${body}; end;`
      const triggerAll = (table: string, body: string) =>
        ["insert", "update", "delete"].map((op) => trigger(table, op, body))
      sqlite.exec(
        [
          "create temp table if not exists spending_revisions (ops integer not null, budget integer not null, bounds integer not null, catalog integer not null, spending integer not null);",
          "insert into spending_revisions select 0, 0, 0, 0, 0 where not exists (select 1 from spending_revisions);",
          trigger(
            "entries",
            "insert",
            "ops = ops + 1, budget = budget + 1, bounds = bounds + 1, spending = spending + 1"
          ),
          trigger(
            "entries",
            "delete",
            "ops = ops + 1, budget = budget + 1, bounds = bounds + 1, spending = spending + 1"
          ),
          trigger(
            "entries",
            "update",
            "ops = ops + 1, budget = budget + 1, bounds = bounds + (old.occurred_on is not new.occurred_on), spending = spending + 1"
          ),
          ...triggerAll(
            "splits",
            "ops = ops + 1, budget = budget + 1, spending = spending + 1"
          ),
          trigger(
            "payments",
            "insert",
            "budget = budget + 1, bounds = bounds + 1, spending = spending + 1"
          ),
          trigger(
            "payments",
            "delete",
            "budget = budget + 1, bounds = bounds + 1, spending = spending + 1"
          ),
          trigger(
            "payments",
            "update",
            "budget = budget + 1, bounds = bounds + (old.paid_on is not new.paid_on or old.status is not new.status or old.duplicate_of_id is not new.duplicate_of_id or old.from_balance is not new.from_balance), spending = spending + 1"
          ),
          ...triggerAll(
            "budgets",
            "ops = ops + 1, budget = budget + 1, bounds = bounds + 1, spending = spending + 1"
          ),
          ...triggerAll(
            "budget_amounts",
            "budget = budget + 1, bounds = bounds + 1, spending = spending + 1"
          ),
          ...triggerAll(
            "budget_month_ends",
            "budget = budget + 1, spending = spending + 1"
          ),
          ...triggerAll(
            "accounts",
            "budget = budget + 1, spending = spending + 1"
          ),
          ...triggerAll(
            "services",
            "budget = budget + 1, spending = spending + 1"
          ),
          ...triggerAll(
            "plans",
            "budget = budget + 1, spending = spending + 1"
          ),
          // A card's currency rules out renewals it could not have paid.
          ...triggerAll(
            "payment_methods",
            "budget = budget + 1, spending = spending + 1"
          ),
          ...triggerAll(
            "money_accounts",
            "catalog = catalog + 1, spending = spending + 1"
          ),
          ...triggerAll(
            "categories",
            "ops = ops + 1, catalog = catalog + 1, spending = spending + 1"
          ),
          ...triggerAll("rules", "catalog = catalog + 1"),
          ...triggerAll("import_batches", "catalog = catalog + 1"),
          ...triggerAll("settings", "spending = spending + 1"),
          ...triggerAll("claim_lines", "spending = spending + 1"),
          ...triggerAll("claim_split_lines", "spending = spending + 1"),
        ].join("\n")
      )
      this.revStmt = sqlite.prepare(
        "select ops, budget, bounds, catalog, spending from temp.spending_revisions"
      )
    }
    return this.revStmt.get() as {
      ops: number
      budget: number
      bounds: number
      catalog: number
      spending: number
    }
  }

  private opsVersion(): string | null {
    const rev = this.revisions()
    return rev === null ? null : `${this.readDataVersion()}|${rev.ops}`
  }

  private budgetVersion(): string | null {
    const rev = this.revisions()
    return rev === null ? null : `${this.readDataVersion()}|${rev.budget}`
  }

  private boundsVersion(): string | null {
    const rev = this.revisions()
    return rev === null ? null : `${this.readDataVersion()}|${rev.bounds}`
  }

  /** Revision tag covering spending views, budgets, bounds and badges. */
  spendingRevision(): string {
    const rev = this.revisions()
    if (rev === null) return `tx:${++this.txSeq}`
    return `${this.readDataVersion()}|${rev.spending}`
  }

  /** Revision tag covering `/spending/catalog` (accounts, categories, rules, imports). */
  catalogRevision(): string {
    const acc = this.accountsVersion()
    const rev = this.revisions()
    if (acc === null || rev === null) return `tx:${++this.txSeq}`
    return `${acc}|${rev.catalog}`
  }

  /** Revision tag covering `cardFacts()` (posted card lines & explained payments). */
  cardRevision(): string {
    const key = this.cardVersion()
    return key ?? `tx:${++this.txSeq}`
  }

  /**
   * Revision counter for `listAccounts()` and `busiestCurrency()`, tracked by
   * temp triggers on `money_accounts` and `entries`. SQLite rolls temp table
   * writes back atomically on transaction rollback, and writes to unrelated
   * tables never thrash the cache. Returns `null` if called for the first time
   * inside a transaction (avoiding temp DDL that a rollback would drop).
   */
  private accountsVersion(): string | null {
    const sqlite = this.db.$client
    if (!this.accountsWatch) {
      if (sqlite.inTransaction) return null
      const entryCols = "account_id, occurred_on, state, amount_minor"
      sqlite.exec(
        [
          "create temp table if not exists accounts_revision (n integer not null);",
          "insert into accounts_revision select 0 where not exists (select 1 from accounts_revision);",
          ...["insert", "update", "delete"].map(
            (op) =>
              `create temp trigger if not exists accounts_revision_money_accounts_${op} after ${op} on main.money_accounts begin update accounts_revision set n = n + 1; end;`
          ),
          ...["insert", "update", "delete"].map(
            (op) =>
              `create temp trigger if not exists accounts_revision_entries_${op} after ${op === "update" ? `update of ${entryCols}` : op} on main.entries${
                op === "update"
                  ? ` when ${entryCols
                      .split(", ")
                      .map((c) => `old.${c} is not new.${c}`)
                      .join(" or ")}`
                  : ""
              } begin update accounts_revision set n = n + 1; end;`
          ),
        ].join("\n")
      )
      this.accountsWatch = sqlite
        .prepare("select n from temp.accounts_revision")
        .pluck()
    }
    return `${this.readDataVersion()}|${this.accountsWatch.get() as number}`
  }

  /**
   * The currency of the accounts holding the most lines (ties: the first
   * account by name). Derived from `listAccounts()` (already cached by
   * `accounts_revision`) instead of running a second full index scan.
   */
  busiestCurrency(): string | null {
    const version = this.accountsVersion()
    if (version !== null && this.busiest?.version === version)
      return this.busiest.currency
    const byCurrency = new Map<string, number>()
    for (const a of this.listAccounts())
      byCurrency.set(
        a.currency,
        (byCurrency.get(a.currency) ?? 0) + a.entryCount
      )
    const currency = [...byCurrency].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
    if (version !== null && !this.db.$client.inTransaction)
      this.busiest = { version, currency }
    return currency
  }

  /** Account metadata only (no aggregate entry scan); for hot internal callers. */
  listAccountMeta(): Pick<
    MoneyAccount,
    | "id"
    | "name"
    | "kind"
    | "institution"
    | "currency"
    | "identifiers"
    | "archivedAt"
  >[] {
    return this.db
      .select()
      .from(moneyAccounts)
      .orderBy(asc(moneyAccounts.name))
      .all()
      .map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        institution: a.institution,
        currency: a.currency,
        identifiers: a.identifiers ?? [],
        archivedAt: a.archivedAt,
      }))
  }

  listAccounts(): MoneyAccount[] {
    const version = this.accountsVersion()
    if (version !== null && this.accountsCache?.version === version)
      return this.accountsCache.accounts.map((a) => ({
        ...a,
        identifiers: [...a.identifiers],
      }))
    const stats = new Map(
      this.db
        .select({
          accountId: entries.accountId,
          count: sql<number>`count(*)`,
          first: sql<string>`min(${entries.occurredOn})`,
          last: sql<string>`max(${entries.occurredOn})`,
          flow: sql<number>`total(case when ${entries.state} = 'posted' then ${entries.amountMinor} else 0 end)`,
        })
        .from(entries)
        .groupBy(entries.accountId)
        .all()
        .map((r) => [r.accountId, r])
    )
    const accounts = this.listAccountMeta().map((a) => {
      const s = stats.get(a.id)
      return {
        ...a,
        entryCount: s?.count ?? 0,
        firstOn: s?.first ?? null,
        lastOn: s?.last ?? null,
        flowMinor: s?.flow ?? 0,
      }
    })
    if (version !== null && !this.db.$client.inTransaction)
      this.accountsCache = { version, accounts }
    return accounts.map((a) => ({ ...a, identifiers: [...a.identifiers] }))
  }

  createAccount(input: z.output<typeof moneyAccountInput>): MoneyAccount {
    const id = randomUUID()
    this.db
      .insert(moneyAccounts)
      .values({ id, ...input, institution: input.institution ?? null })
      .run()
    this.linkCards(id, input.identifiers)
    const row = this.db
      .select()
      .from(moneyAccounts)
      .where(eq(moneyAccounts.id, id))
      .get()!
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      institution: row.institution,
      currency: row.currency,
      identifiers: row.identifiers ?? [],
      archivedAt: row.archivedAt,
      entryCount: 0,
      firstOn: null,
      lastOn: null,
      flowMinor: 0,
    }
  }

  updateAccount(
    id: string,
    patch: z.output<typeof moneyAccountPatch>
  ): MoneyAccount {
    const { archived, ...rest } = patch
    const before = this.db
      .select()
      .from(moneyAccounts)
      .where(eq(moneyAccounts.id, id))
      .get()
    if (!before) throw new NotFoundError("Account not found")
    if (rest.currency !== undefined && rest.currency !== before.currency) {
      // Its lines are in the old currency: changing it would misstate them.
      const used = this.db
        .select({ id: entries.id })
        .from(entries)
        .where(eq(entries.accountId, id))
        .limit(1)
        .get()
      if (used)
        throw new ConflictError(
          "An account with operations keeps its currency; add another account for the new one"
        )
      // Its cards are charged in the account's currency.
      this.db
        .update(paymentMethods)
        .set({ currency: rest.currency, updatedAt: now() })
        .where(eq(paymentMethods.accountId, id))
        .run()
    }
    this.db
      .update(moneyAccounts)
      .set({
        ...rest,
        ...(archived === undefined
          ? {}
          : { archivedAt: archived ? now() : null }),
        updatedAt: now(),
      })
      .where(eq(moneyAccounts.id, id))
      .run()
    if (rest.identifiers) this.linkCards(id, rest.identifiers)
    return this.listAccounts().find((a) => a.id === id)!
  }

  deleteAccount(id: string) {
    const used =
      this.db
        .select({ c: sql<number>`count(*)` })
        .from(entries)
        .where(eq(entries.accountId, id))
        .get()?.c ?? 0
    if (used > 0)
      throw new ConflictError(
        "Delete or undo the imports of this account first"
      )
    this.db.delete(moneyAccounts).where(eq(moneyAccounts.id, id)).run()
  }

  /**
   * A card added or renamed after its account's statement: the one account
   * that answers to its ending, in a currency it can be charged in, is the
   * one it draws on.
   */
  linkCard(methodId: string) {
    const method = this.db
      .select()
      .from(paymentMethods)
      .where(eq(paymentMethods.id, methodId))
      .get()
    if (!method?.last4 || method.accountId) return
    const ending = `*${method.last4}`
    const answering = this.listAccountMeta().filter(
      (a) =>
        !a.archivedAt &&
        a.identifiers.includes(ending) &&
        (!method.currency || method.currency === a.currency)
    )
    if (answering.length !== 1) return
    this.db
      .update(paymentMethods)
      .set({
        accountId: answering[0].id,
        currency: answering[0].currency,
        updatedAt: now(),
      })
      .where(eq(paymentMethods.id, method.id))
      .run()
  }

  /**
   * Cards whose last four digits appear among the identifiers draw on the
   * account and take its currency. A card set to another currency is a
   * different card with the same ending, so it stays apart.
   */
  private linkCards(accountId: string, identifiers: string[]) {
    const endings = identifiers
      .map((i) => /^\*(\d{4})$/.exec(i)?.[1])
      .filter(Boolean) as string[]
    if (!endings.length) return
    const account = this.db
      .select({ currency: moneyAccounts.currency })
      .from(moneyAccounts)
      .where(eq(moneyAccounts.id, accountId))
      .get()
    if (!account) return
    this.db
      .update(paymentMethods)
      .set({ accountId, currency: account.currency, updatedAt: now() })
      .where(
        and(
          inArray(paymentMethods.last4, endings),
          isNull(paymentMethods.accountId),
          or(
            isNull(paymentMethods.currency),
            eq(paymentMethods.currency, account.currency)
          )
        )
      )
      .run()
  }

  /* ---------------------------- Categories ------------------------------ */

  listCategories(): Category[] {
    return this.db
      .select({
        id: categories.id,
        key: categories.key,
        name: categories.name,
        parentId: categories.parentId,
        kind: categories.kind,
      })
      .from(categories)
      .where(isNull(categories.archivedAt))
      .all()
  }

  createCategory(input: {
    name: string
    parentId?: string | null
    kind: "expense" | "income"
  }): Category {
    const id = randomUUID()
    this.db
      .insert(categories)
      .values({
        id,
        name: input.name,
        parentId: input.parentId ?? null,
        kind: input.kind,
      })
      .run()
    return this.listCategories().find((c) => c.id === id)!
  }

  /* ------------------------------- Rules -------------------------------- */

  listRules(): Rule[] {
    return this.db
      .select()
      .from(rules)
      .orderBy(desc(rules.priority), asc(rules.createdAt))
      .all()
      .map((r) => ({
        id: r.id,
        field: r.field,
        op: r.op,
        value: r.value,
        direction: r.direction,
        purpose: r.purpose,
        categoryId: r.categoryId,
        partyId: r.partyId,
        payee: r.payee,
        priority: r.priority,
        ...(ruleRuns(r) ? {} : { problem: "unsafe" as const }),
      }))
  }

  /** Stored rules that match nothing (`Rule.problem`), for the start log. */
  unsafeRuleCount(): number {
    return this.db
      .select({ op: rules.op, value: rules.value })
      .from(rules)
      .where(eq(rules.op, "regex"))
      .all()
      .filter((r) => !ruleRuns(r)).length
  }

  createRule(input: RuleInput, apply = true): Rule {
    // Owner regexes run over every statement line (shared/regex-safety.ts).
    if (input.op === "regex" && !isSafePattern(input.value))
      throw new ConflictError("Invalid or unsafe pattern")
    const id = randomUUID()
    this.db
      .insert(rules)
      .values({ id, ...input })
      .run()
    if (apply) this.match()
    return this.listRules().find((r) => r.id === id)!
  }

  deleteRule(id: string) {
    this.db.delete(rules).where(eq(rules.id, id)).run()
    this.match()
  }

  /** See `categoryFromBankOnly`; rules are read once per pass. */
  private bankOnlyCategory() {
    const named = new Set(
      [...this.classificationRules(), ...BUILTIN_RULES]
        .filter((r) => r.categoryId)
        .map((r) => r.id)
    )
    return (r: {
      split: typeof splits.$inferSelect
      entry: Pick<EntryRow, "description" | "mcc" | "bankCategory">
    }) => categoryFromBankOnly(r.split, r.entry, (id) => named.has(id))
  }

  /**
   * Owner rules plus one implicit rule: a line that names one of the
   * owner's own cards ("Альфа-Банк *1234") moves money between own accounts.
   */
  private classificationRules(): Rule[] {
    const endings = new Set<string>()
    for (const a of this.db
      .select({ ids: moneyAccounts.identifiers })
      .from(moneyAccounts)
      .all())
      for (const i of a.ids ?? [])
        if (/^\*\d{4}$/.test(i)) endings.add(i.slice(1))
    for (const m of this.ledger.listMethods())
      if (m.last4 && /^\d{4}$/.test(m.last4)) endings.add(m.last4)
    const own: Rule[] = endings.size
      ? [
          {
            id: "builtin-own-card",
            builtin: true,
            field: "text",
            op: "regex",
            value: `\\*(${[...endings].join("|")})\\b`,
            direction: "any",
            purpose: "transfer",
            categoryId: null,
            partyId: null,
            payee: null,
            priority: -50,
          },
        ]
      : []
    // Names the owner told us they appear under: money to or from them is a transfer.
    const names: Rule[] = (this.ledger.getSettings().ownNames ?? []).map(
      (name, i) => ({
        id: `builtin-own-name-${i}`,
        builtin: true,
        field: "text",
        op: "equals",
        value: name,
        direction: "any",
        purpose: "transfer",
        categoryId: null,
        partyId: null,
        payee: null,
        priority: 40,
      })
    )
    return [...this.listRules(), ...names, ...own]
  }

  /* ------------------------------ Imports ------------------------------- */

  private matchAccount(group: StagedGroup): string | null {
    // Only an account in the statement's currency can take its lines.
    const accounts = this.db
      .select()
      .from(moneyAccounts)
      .all()
      .filter((a) => !group.currency || a.currency === group.currency)
    // Account numbers and bank keys identify an account; card endings only
    // when nothing stronger is present.
    const strong = group.identifiers.filter((i) => !i.startsWith("*"))
    for (const a of accounts)
      if (strong.some((i) => (a.identifiers ?? []).includes(i))) return a.id
    const cards = group.identifiers.filter((i) => i.startsWith("*"))
    for (const a of accounts)
      if (cards.length && cards.every((i) => (a.identifiers ?? []).includes(i)))
        return a.id
    return null
  }

  /**
   * Holds of the account nothing was decided on (no owner's split, no
   * payment, no request): only these may give way to a hand-added line
   * when they settle.
   */
  private untouchedHolds(accountId: string): Set<string> {
    const claimed = this.ledger.claimedSplitIds()
    const touched = new Set<string>()
    const holds = new Set<string>()
    for (const r of this.db
      .select({ entry: entries.id, split: splits })
      .from(entries)
      .innerJoin(splits, eq(splits.entryId, entries.id))
      .where(
        and(
          eq(entries.accountId, accountId),
          // Literal state so SQLite uses the partial index entries_pending_account_idx.
          sql`${entries.state} = 'pending'`
        )
      )
      .all()) {
      holds.add(r.entry)
      if (r.split.manual || r.split.paymentId || claimed.has(r.split.id))
        touched.add(r.entry)
    }
    for (const id of touched) holds.delete(id)
    return holds
  }

  /**
   * The card a statement line names by its last four digits: the one
   * drawing on this account, else the only unlinked one in the statement's
   * currency. Two cards that could both be it are left for the owner.
   */
  private statementCard(
    cards: PaymentMethod[],
    accountId: string,
    currency: string,
    last4: string | null | undefined
  ) {
    if (!last4) return undefined
    const ending = cards.filter((m) => m.last4 === last4)
    const own = ending.filter((m) => m.accountId === accountId)
    if (own.length) return own.length === 1 ? own[0] : undefined
    const loose = ending.filter(
      (m) => !m.accountId && (m.currency === null || m.currency === currency)
    )
    return loose.length === 1 ? loose[0] : undefined
  }

  /**
   * Which statement rows are lines someone already added by hand on the
   * account (same day and amount), by row index. Only posted rows join, and
   * only when it is clear which hand line is which: one candidate on each
   * side, or several hand lines that are indistinguishable (same name and
   * classification, not linked to a payment). Anything else stays apart:
   * a visible duplicate can be fixed, a silent wrong join cannot.
   */
  private planHandJoins<
    Row extends { occurredOn: string; amountMinor: number; state: string },
  >(
    accountId: string,
    rows: Row[],
    /** The card a row names, when known: a hand line on another card is not it. */
    cardOf: (row: Row) => string | undefined = () => undefined
  ) {
    type Hand = {
      id: string
      description: string
      payee: string | null
      sig: string
      linked: boolean
      card: string | null
    }
    const posted = rows.filter((r) => r.state === "posted")
    if (!posted.length) return new Map<number, Hand>()
    let minDay = posted[0].occurredOn
    let maxDay = posted[0].occurredOn
    for (const r of posted) {
      if (r.occurredOn < minDay) minDay = r.occurredOn
      if (r.occurredOn > maxDay) maxDay = r.occurredOn
    }
    const hand = new Map<string, Hand[]>()
    const found = this.db
      .select({
        id: entries.id,
        on: entries.occurredOn,
        createdAt: entries.createdAt,
        amount: entries.amountMinor,
        description: entries.description,
        payee: entries.payee,
        // Its own card, else the card of the payment it is linked to.
        card: sql<
          string | null
        >`coalesce(${entries.methodId}, (select ${payments.methodId} from ${payments} where ${payments.id} = ${splits.paymentId}))`,
        merchantMinor: entries.merchantMinor,
        merchantCurrency: entries.merchantCurrency,
        purpose: splits.purpose,
        categoryId: splits.categoryId,
        partyId: splits.partyId,
        reimburseById: splits.reimburseById,
        paymentId: splits.paymentId,
        splitCount: sql<number>`(select count(*) from splits s2 where s2.entry_id = ${entries.id})`,
      })
      .from(entries)
      .innerJoin(splits, eq(splits.entryId, entries.id))
      .where(
        and(
          eq(entries.accountId, accountId),
          between(entries.occurredOn, minDay, maxDay),
          sql`${entries.state} = 'posted'`,
          // Exact predicate of entries_manual_account_idx so SQLite uses the partial index.
          sql`${entries.fingerprint} glob 'manual:*'`
        )
      )
      .all()
    found.sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
    )
    for (const r of found) {
      if (r.splitCount !== 1) continue
      const key = `${r.on}|${r.amount}`
      const item: Hand = {
        id: r.id,
        description: r.description,
        payee: r.payee,
        sig: JSON.stringify([
          r.card,
          r.merchantMinor,
          r.merchantCurrency,
          r.description,
          r.payee,
          r.purpose,
          r.categoryId,
          r.partyId,
          r.reimburseById,
        ]),
        linked: r.paymentId !== null,
        card: r.card,
      }
      const list = hand.get(key)
      if (list) list.push(item)
      else hand.set(key, [item])
    }
    const byKey = new Map<string, number[]>()
    rows.forEach((row, index) => {
      if (row.state !== "posted") return
      const key = `${row.occurredOn}|${row.amountMinor}`
      const list = byKey.get(key)
      if (list) list.push(index)
      else byKey.set(key, [index])
    })
    const joins = new Map<number, Hand>()
    // One to one, or identical hand lines enough for every row (then it
    // does not matter which row gets which).
    const taken = new Set<Hand>()
    const pair = (indexes: number[], candidates: Hand[]) => {
      const clear =
        candidates.length > 0 &&
        indexes.length > 0 &&
        ((indexes.length === 1 && candidates.length === 1) ||
          (candidates.length >= indexes.length &&
            candidates.every((c) => c.sig === candidates[0].sig && !c.linked)))
      if (!clear) return
      indexes.slice(0, candidates.length).forEach((index, n) => {
        joins.set(index, candidates[n])
        taken.add(candidates[n])
      })
    }
    for (const [key, indexes] of byKey) {
      const hands = hand.get(key) ?? []
      if (!hands.length) continue
      // Each known card's rows meet that card's hand lines first: two cards
      // are two different charges.
      const cardOfRow = new Map(indexes.map((i) => [i, cardOf(rows[i])]))
      const cards = new Set(
        [...cardOfRow.values()].filter((c): c is string => !!c)
      )
      for (const card of cards)
        pair(
          indexes.filter((i) => cardOfRow.get(i) === card),
          hands.filter((c) => c.card === card)
        )
      // A row of a card no hand line names meets hand lines with no card
      // (a card that has hand lines of its own, ambiguous or not, never
      // takes another's); a row naming no card meets whichever is left.
      const handCards = new Set(hands.map((c) => c.card))
      pair(
        indexes.filter((i) => {
          const card = cardOfRow.get(i)
          return !joins.has(i) && !!card && !handCards.has(card)
        }),
        hands.filter((c) => !c.card && !taken.has(c))
      )
      // Hand lines of a card whose own rows are still unpaired here stay
      // for them.
      const contested = new Set(
        indexes
          .filter((i) => !joins.has(i) && cardOfRow.get(i))
          .map((i) => cardOfRow.get(i))
      )
      pair(
        indexes.filter((i) => !joins.has(i) && !cardOfRow.get(i)),
        hands.filter((c) => !taken.has(c) && !(c.card && contested.has(c.card)))
      )
    }
    return joins
  }

  /**
   * Rows already in the ledger from a statement of another format (the same
   * account exported as CSV and as XLSX or PDF: different fingerprints, same
   * operations). An operation is its day and amount; as many rows of a day
   * and amount are skipped as the other export already brought, so a third
   * identical charge the other file did not have is still added.
   */
  private elsewhere<
    R extends {
      occurredOn: string
      occurredAt: string | null
      amountMinor: number
      state: string
    },
  >(
    accountId: string,
    format: string,
    rows: R[],
    /** The card a row names, when known: a line on another card is not it. */
    cardOf: (row: R) => string | undefined = () => undefined
  ): { skip: Set<R>; settle: Map<R, string> } {
    type Other = {
      id: string
      at: string | null
      pending: boolean
      card: string | null
    }
    const skip = new Set<R>()
    const settle = new Map<R, string>()
    const activeRows = rows.filter((r) => r.state !== "void")
    if (!activeRows.length) return { skip, settle }
    let minDay = activeRows[0].occurredOn
    let maxDay = activeRows[0].occurredOn
    for (const r of activeRows) {
      if (r.occurredOn < minDay) minDay = r.occurredOn
      if (r.occurredOn > maxDay) maxDay = r.occurredOn
    }
    const have = new Map<string, Other[]>()
    const found = this.db.all(
      sql`select e.id as id, e.occurred_on as day, e.amount_minor as amount,
                 e.occurred_at as at, e.state as state, e.method_id as card
            from entries e left join import_batches b on b.id = e.import_id
           where e.account_id = ${accountId}
             and e.occurred_on between ${minDay} and ${maxDay}
             and e.state != 'void'
             and e.fingerprint not glob 'manual:*'
             and (b.format is null or b.format != ${format})`
    ) as {
      id: string
      day: string
      amount: number
      at: string | null
      state: string
      card: string | null
    }[]
    for (const r of found) {
      const key = `${r.day}|${r.amount}`
      const item: Other = {
        id: r.id,
        at: r.at,
        pending: r.state === "pending",
        card: r.card,
      }
      const list = have.get(key)
      if (list) list.push(item)
      else have.set(key, [item])
    }
    const minute = (at: string | null) => at?.slice(0, 16) ?? null
    const byKey = new Map<string, R[]>()
    for (const row of activeRows) {
      const key = `${row.occurredOn}|${row.amountMinor}`
      const list = byKey.get(key)
      if (list) list.push(row)
      else byKey.set(key, [row])
    }
    for (const [key, list] of byKey) {
      const others = [...(have.get(key) ?? [])]
      if (!others.length) continue
      // Rows whose time matches an existing line take it first, so with
      // several equal operations on one day the right ones are recognised.
      const ordered = [
        ...list.filter((r) =>
          others.some((o) => o.at && minute(o.at) === minute(r.occurredAt))
        ),
        ...list.filter(
          (r) =>
            !others.some((o) => o.at && minute(o.at) === minute(r.occurredAt))
        ),
      ]
      for (const row of ordered) {
        if (!others.length) break
        // Two known cards that differ are two different operations.
        const card = cardOf(row)
        const fits = (o: Other) => !card || !o.card || o.card === card
        const sameTime = (o: Other) =>
          !!o.at && minute(o.at) === minute(row.occurredAt)
        // Its own card's line first, then one at its time, then any.
        let index = card
          ? others.findIndex((o) => o.card === card && sameTime(o))
          : -1
        if (index < 0 && card) index = others.findIndex((o) => o.card === card)
        if (index < 0) index = others.findIndex((o) => fits(o) && sameTime(o))
        if (index < 0) index = others.findIndex(fits)
        if (index < 0) continue
        const [other] = others.splice(index, 1)
        skip.add(row)
        // A hold from the other export, now posted in this one.
        if (other.pending && row.state === "posted") settle.set(row, other.id)
      }
    }
    return { skip, settle }
  }

  /** Each group of a statement goes to its own account, chosen or matched. */
  private distinctTargets(
    groups: ParsedStatement["groups"],
    assign: Record<string, string | "new">
  ) {
    const targets = groups
      .map((g) => assign[g.key] ?? this.matchAccount(g))
      .filter((v): v is string => !!v && v !== "new")
    if (new Set(targets).size !== targets.length)
      throw new ConflictError(
        "Two accounts of the statement cannot go to the same account"
      )
  }

  async previewImport(
    bytes: Uint8Array,
    /** Accounts chosen for the statement's groups, as for the import. */
    assign: Record<string, string | "new"> = {}
  ): Promise<ImportPreview> {
    const parsed = await parseStatement(bytes)
    const fileHash = createHash("sha256").update(bytes).digest("hex")
    this.distinctTargets(parsed.groups, assign)
    return {
      format: parsed.format,
      fileHash,
      groups: parsed.groups.map((g) => {
        const chosen = assign[g.key]
        const accountId =
          chosen === "new" ? null : (chosen ?? this.matchAccount(g))
        const known = new Map<
          string,
          { id: string; fp: string; card: string | null; state: string }
        >()
        if (accountId) {
          const fps = [
            ...new Set(
              g.rows.flatMap((r) =>
                r.legacyFingerprint
                  ? [r.fingerprint, r.legacyFingerprint]
                  : [r.fingerprint]
              )
            ),
          ]
          for (let i = 0; i < fps.length; i += 500) {
            for (const r of this.db
              .select({
                id: entries.id,
                fp: entries.fingerprint,
                card: entries.methodId,
                state: entries.state,
              })
              .from(entries)
              .where(
                and(
                  eq(entries.accountId, accountId),
                  inArray(entries.fingerprint, fps.slice(i, i + 500))
                )
              )
              .all()) {
              known.set(r.fp, r)
            }
          }
        }
        const knownFor = (r: (typeof g.rows)[number]) =>
          known.get(r.fingerprint) ??
          (r.legacyFingerprint ? known.get(r.legacyFingerprint) : undefined)
        const done = accountId
          ? Boolean(
              this.db
                .select({ id: importBatches.id })
                .from(importBatches)
                .where(
                  and(
                    eq(importBatches.fileHash, fileHash),
                    eq(importBatches.accountId, accountId)
                  )
                )
                .get()
            )
          : false
        const unseen = g.rows.filter((r) => !knownFor(r))
        const cards = this.ledger.listMethods()
        const other = accountId
          ? this.elsewhere(
              accountId,
              parsed.format,
              unseen,
              (row) =>
                this.statementCard(cards, accountId, g.currency, row.cardLast4)
                  ?.id
            ).skip
          : new Set()
        // The import's candidates: new rows, and holds that settle now
        // (either may join a line added by hand).
        const fresh = g.rows.filter((r) => {
          if (other.has(r)) return false
          const k = knownFor(r)
          return !k || (k.state === "pending" && r.state !== "pending")
        })
        const free = accountId
          ? this.untouchedHolds(accountId)
          : new Set<string>()
        const joinable = fresh.filter((r) => {
          const k = knownFor(r)
          return !k || free.has(k.id)
        })
        const joins = accountId
          ? this.planHandJoins(
              accountId,
              joinable,
              (row) =>
                this.statementCard(cards, accountId, g.currency, row.cardLast4)
                  ?.id ??
                knownFor(row)?.card ??
                unknownCard(row.cardLast4)
            )
          : new Map()
        const handRows = joins.size
        const joined = new Set([...joins.keys()].map((i) => joinable[i]))
        // Rows that add a line: new ones no hand line takes.
        const newRows = fresh.filter(
          (r) => !knownFor(r) && !joined.has(r)
        ).length
        return {
          key: g.key,
          name: g.name,
          kind: g.kind,
          institution: g.institution,
          currency: g.currency,
          identifiers: g.identifiers,
          periodFrom: g.periodFrom,
          periodTo: g.periodTo,
          rows: g.rows.length,
          accountId,
          newRows,
          handRows,
          alreadyImported: done,
        }
      }),
    }
  }

  /**
   * Imports a statement. Each group goes to the account it was matched or
   * assigned to (or a new account). New lines are classified; a pending line
   * whose posted version arrives is updated in place, and pending lines that
   * a newer statement for the same days no longer contains are released.
   * Then transfers and subscription charges are matched across accounts.
   */
  async commitImport(
    bytes: Uint8Array,
    fileName: string | null,
    assign: Record<string, string | "new">,
    /** Called right before writing (after the slow parse). */
    beforeWrite?: () => void
  ): Promise<ImportResult> {
    const parsed = await parseStatement(bytes)
    const fileHash = createHash("sha256").update(bytes).digest("hex")
    this.distinctTargets(parsed.groups, assign)
    beforeWrite?.()
    return this.ledger.transaction(() => {
      const batches: ImportResult["batches"] = []
      let cached: ((line: ClassifyInput) => Classification) | null = null
      // Recomputed after a new account adds its card endings.
      const classifyLine = (line: ClassifyInput) =>
        (cached ??= compileClassifier(this.classificationRules()))(line)
      // An import makes no payback requests: read the requested lines once.
      let requested: Set<string> | null = null
      for (const g of parsed.groups) {
        let accountId = assign[g.key] ?? this.matchAccount(g) ?? "new"
        let pendingIdentifiers: string[] | null = null
        if (accountId === "new") {
          accountId = this.createAccount({
            name: g.name,
            kind: g.kind,
            institution: g.institution,
            currency: g.currency,
            identifiers: g.identifiers,
          }).id
          cached = null
        } else {
          const account = this.db
            .select()
            .from(moneyAccounts)
            .where(eq(moneyAccounts.id, accountId))
            .get()
          if (!account) throw new NotFoundError("Account not found")
          if (account.currency !== g.currency)
            throw new ConflictError(
              `The statement is in ${g.currency}, the account in ${account.currency}`
            )
          // Remember the statement's identifiers for next time (written only
          // if this file has not already been imported for the account).
          const ids = [
            ...new Set([...(account.identifiers ?? []), ...g.identifiers]),
          ]
          if (ids.length !== (account.identifiers ?? []).length)
            pendingIdentifiers = ids
        }
        if (
          this.db
            .select({ id: importBatches.id })
            .from(importBatches)
            .where(
              and(
                eq(importBatches.fileHash, fileHash),
                eq(importBatches.accountId, accountId)
              )
            )
            .get()
        ) {
          continue
        }
        if (pendingIdentifiers) {
          this.db
            .update(moneyAccounts)
            .set({ identifiers: pendingIdentifiers, updatedAt: now() })
            .where(eq(moneyAccounts.id, accountId))
            .run()
          this.linkCards(accountId, pendingIdentifiers)
          cached = null
        }
        const batchId = randomUUID()
        const existing = new Map<
          string,
          {
            id: string
            fp: string
            state: string
            amountMinor: number
            card: string | null
          }
        >()
        {
          const fps = [
            ...new Set(
              g.rows.flatMap((r) =>
                r.legacyFingerprint
                  ? [r.fingerprint, r.legacyFingerprint]
                  : [r.fingerprint]
              )
            ),
          ]
          for (let i = 0; i < fps.length; i += 500) {
            for (const r of this.db
              .select({
                id: entries.id,
                fp: entries.fingerprint,
                state: entries.state,
                amountMinor: entries.amountMinor,
                card: entries.methodId,
              })
              .from(entries)
              .where(
                and(
                  eq(entries.accountId, accountId),
                  inArray(entries.fingerprint, fps.slice(i, i + 500))
                )
              )
              .all()) {
              existing.set(r.fp, r)
            }
          }
        }
        const existingFor = (r: (typeof g.rows)[number]) =>
          existing.get(r.fingerprint) ??
          (r.legacyFingerprint ? existing.get(r.legacyFingerprint) : undefined)
        let rowsNew = 0
        let rowsElsewhere = 0
        let rowsUpdated = 0
        let rowsMerged = 0
        // Read after this group's account exists: a new account links its
        // cards as it is made.
        const cards = this.ledger.listMethods()
        const cardFor = (last4: string | null | undefined) =>
          this.statementCard(cards, accountId, g.currency, last4)
        const postedDetails = (row: (typeof g.rows)[number]) => {
          const card = cardFor(row.cardLast4)?.id
          return {
            ...(card ? { methodId: card } : {}),
            ...(row.merchantCurrency != null && row.merchantMinor != null
              ? {
                  merchantMinor: row.merchantMinor,
                  merchantCurrency: row.merchantCurrency,
                }
              : {}),
          }
        }
        // New rows, and holds that settle now: either may be a line someone
        // already added by hand.
        // Already here from another export format of the same account.
        const { skip: other, settle } = this.elsewhere(
          accountId,
          parsed.format,
          g.rows.filter((r) => !existingFor(r)),
          (row) => cardFor(row.cardLast4)?.id
        )
        const fresh = g.rows.filter((r) => {
          if (other.has(r)) return false
          const known = existingFor(r)
          return !known || (known.state === "pending" && r.state !== "pending")
        })
        // A hold settling into a hand line keeps its card when the posted
        // line names none.
        const free = this.untouchedHolds(accountId)
        const joinable = fresh.filter((r) => {
          const k = existingFor(r)
          return !k || free.has(k.id)
        })
        const joins = this.planHandJoins(
          accountId,
          joinable,
          (row) =>
            cardFor(row.cardLast4)?.id ??
            existingFor(row)?.card ??
            unknownCard(row.cardLast4)
        )
        const joinOf = new Map(
          [...joins].map(([index, hand]) => [joinable[index], hand])
        )
        this.db
          .insert(importBatches)
          .values({
            id: batchId,
            format: parsed.format,
            fileName,
            fileHash,
            accountId,
            periodFrom: g.periodFrom,
            periodTo: g.periodTo,
            rowsTotal: g.rows.length,
            rowsNew: 0,
          })
          .run()
        // The bank's details join a line added by hand, which keeps its
        // classification and its name (undo gives the old ones back).
        const joinHand = (
          row: (typeof g.rows)[number],
          added: { id: string; description: string; payee: string | null },
          /** The card of the hold this line settles, if the line names none. */
          holdCard: string | null = null
        ) => {
          const method =
            cardFor(row.cardLast4) ?? (holdCard ? { id: holdCard } : undefined)
          this.db
            .update(entries)
            .set({
              // The card and the price the owner wrote stay unless the
              // bank's line names its own.
              methodId: method?.id ?? sql`${entries.methodId}`,
              occurredAt: row.occurredAt,
              postedOn: row.postedOn,
              state: row.state,
              // The bank's price replaces the owner's only as a whole.
              ...(row.merchantCurrency != null && row.merchantMinor != null
                ? {
                    merchantMinor: row.merchantMinor,
                    merchantCurrency: row.merchantCurrency,
                  }
                : {}),
              description: row.description,
              counterparty: row.counterparty,
              mcc: row.mcc,
              bankCategory: row.bankCategory,
              bankRef: row.bankRef,
              cashbackMinor: row.cashbackMinor,
              importId: batchId,
              fingerprint: row.fingerprint,
              raw: row.raw,
              payee: added.payee ?? added.description.slice(0, 80),
              fromManual: true,
              handDescription: added.description,
              handPayee: added.payee,
              // Read before this update replaces them (SQLite evaluates
              // every right-hand side against the row as it was).
              handMethodId: sql`${entries.methodId}`,
              handMerchantMinor: sql`${entries.merchantMinor}`,
              handMerchantCurrency: sql`${entries.merchantCurrency}`,
              updatedAt: now(),
            })
            .where(eq(entries.id, added.id))
            .run()
          rowsMerged += 1
        }
        const seen = new Set<string>()
        // Prepare the hot insert statements once per group so large imports
        // (tens of thousands of lines) do not rebuild SQL and re-prepare on
        // every row.
        const sqlite = this.db.$client
        const insertEntryStmt = sqlite.prepare(
          `insert into entries (
            id, account_id, method_id, occurred_on, occurred_at, posted_on, state,
            amount_minor, currency, merchant_minor, merchant_currency, description,
            counterparty, mcc, bank_category, bank_ref, cashback_minor, payee,
            import_id, fingerprint, raw
          ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        const insertSplitStmt = sqlite.prepare(
          `insert into splits (
            id, entry_id, amount_minor, purpose, category_id, party_id, rule_id
          ) values (?, ?, ?, ?, ?, ?, ?)`
        )
        for (const row of g.rows) {
          seen.add(row.fingerprint)
          if (row.legacyFingerprint) seen.add(row.legacyFingerprint)
          if (other.has(row)) {
            const hold = settle.get(row)
            if (hold) {
              this.db
                .update(entries)
                .set({
                  state: "posted",
                  postedOn: row.postedOn,
                  // The posted line's card and merchant price are the
                  // bank's last word; the hold's stay where it names none.
                  ...postedDetails(row),
                  updatedAt: now(),
                })
                .where(eq(entries.id, hold))
                .run()
              rowsUpdated += 1
            } else rowsElsewhere += 1
            continue
          }
          const known = existingFor(row)
          if (known) {
            // A hold settling into a line someone added by hand: the hand
            // line takes the bank's details and the untouched hold goes.
            const added = joinOf.get(row)
            if (added) {
              const own = this.db
                .select()
                .from(splits)
                .where(eq(splits.entryId, known.id))
                .all()
              const claimed = (requested ??= this.ledger.claimedSplitIds())
              if (
                own.every(
                  (x) => !x.manual && !x.paymentId && !claimed.has(x.id)
                )
              ) {
                const decision = this.db
                  .select({
                    budgetId: entries.budgetId,
                    off: entries.offBudget,
                  })
                  .from(entries)
                  .where(eq(entries.id, known.id))
                  .get()
                this.db.delete(entries).where(eq(entries.id, known.id)).run()
                joinHand(row, added, known.card)
                // The hold's budget decision moves to the line that stays.
                // A decision made on that line itself is the later word on
                // the same charge, so it wins over the hold's.
                if (decision && (decision.budgetId || decision.off))
                  this.db
                    .update(entries)
                    .set({
                      budgetId: decision.budgetId,
                      offBudget: decision.off,
                    })
                    .where(
                      and(
                        eq(entries.id, added.id),
                        sql`${entries.budgetId} is null`,
                        eq(entries.offBudget, false)
                      )
                    )
                    .run()
                continue
              }
            }
            // Only holds change: a posted line is final, whatever a later file says.
            const settled = known.state === "pending" && row.state !== "pending"
            // A bank reference can settle for a different amount than its hold.
            const resized =
              known.state === "pending" && known.amountMinor !== row.amountMinor
            if (settled || resized) {
              this.db
                .update(entries)
                .set({
                  state: row.state,
                  postedOn: row.postedOn,
                  amountMinor: row.amountMinor,
                  // The posted line's card and merchant price are the
                  // bank's last word; the hold's stay where it names none.
                  ...postedDetails(row),
                  updatedAt: now(),
                })
                .where(eq(entries.id, known.id))
                .run()
              if (resized) {
                const own = this.db
                  .select()
                  .from(splits)
                  .where(eq(splits.entryId, known.id))
                  .all()
                if (own.length === 1) {
                  this.db
                    .update(splits)
                    .set({
                      amountMinor: row.amountMinor,
                      paymentId: own[0].manual ? own[0].paymentId : null,
                      updatedAt: now(),
                    })
                    .where(eq(splits.id, own[0].id))
                    .run()
                } else if (own.length > 1) {
                  // Preserve sum(splits.amountMinor) === row.amountMinor by
                  // scaling splits proportionally and applying any rounding
                  // remainder to the largest-magnitude split.
                  const oldTotal = own.reduce(
                    (sum, s) => sum + s.amountMinor,
                    0
                  )
                  const scaled =
                    oldTotal !== 0
                      ? own.map((s) =>
                          Math.round(
                            (s.amountMinor * row.amountMinor) / oldTotal
                          )
                        )
                      : own.map((s) => s.amountMinor)
                  const diff =
                    row.amountMinor - scaled.reduce((a, b) => a + b, 0)
                  if (diff !== 0) {
                    let target = own.length - 1
                    for (let i = own.length - 2; i >= 0; i--) {
                      if (
                        Math.abs(own[i].amountMinor) >
                        Math.abs(own[target].amountMinor)
                      )
                        target = i
                    }
                    scaled[target] += diff
                  }
                  const ts = now()
                  for (let i = 0; i < own.length; i++) {
                    const next = scaled[i] === 0 ? 0 : scaled[i]
                    if (next === own[i].amountMinor) continue
                    this.db
                      .update(splits)
                      .set({
                        amountMinor: next,
                        paymentId: own[i].manual ? own[i].paymentId : null,
                        updatedAt: ts,
                      })
                      .where(eq(splits.id, own[i].id))
                      .run()
                  }
                }
              }
              rowsUpdated += 1
            }
            continue
          }
          const method = cardFor(row.cardLast4)
          // Added by hand before the statement came: the bank's details
          // join that line, which keeps its classification and its name.
          const added = joinOf.get(row)
          if (added) {
            joinHand(row, added)
            continue
          }
          const id = randomUUID()
          const c = classifyLine(row)
          insertEntryStmt.run(
            id,
            accountId,
            method?.id ?? null,
            row.occurredOn,
            row.occurredAt ?? null,
            row.postedOn ?? null,
            row.state,
            row.amountMinor,
            row.currency,
            row.merchantMinor ?? null,
            row.merchantCurrency ?? null,
            row.description,
            row.counterparty ?? null,
            row.mcc ?? null,
            row.bankCategory ?? null,
            row.bankRef ?? null,
            row.cashbackMinor ?? null,
            c.payee ?? null,
            batchId,
            row.fingerprint,
            row.raw == null ? null : JSON.stringify(row.raw)
          )
          insertSplitStmt.run(
            randomUUID(),
            id,
            row.amountMinor,
            c.purpose,
            c.categoryId ?? null,
            c.partyId ?? null,
            c.ruleId ?? null
          )
          rowsNew += 1
        }
        // Holds the bank dropped or replaced within the covered days.
        if (g.periodFrom && g.periodTo) {
          const pendingHolds = this.db
            .select({
              id: entries.id,
              fp: entries.fingerprint,
              format: importBatches.format,
            })
            .from(entries)
            .leftJoin(importBatches, eq(importBatches.id, entries.importId))
            .where(
              and(
                eq(entries.accountId, accountId),
                sql`${entries.state} = 'pending'`,
                between(entries.occurredOn, g.periodFrom, g.periodTo)
              )
            )
            .all()
          for (const e of pendingHolds) {
            // Only this export format's own holds: another format's lines
            // carry other fingerprints and are not "missing" from this file.
            if (seen.has(e.fp) || e.format !== parsed.format) continue
            this.db
              .update(entries)
              .set({ state: "void", updatedAt: now() })
              .where(eq(entries.id, e.id))
              .run()
          }
        }
        this.db
          .update(importBatches)
          .set({ rowsNew })
          .where(eq(importBatches.id, batchId))
          .run()
        batches.push({
          id: batchId,
          accountId,
          rowsNew,
          rowsUpdated,
          rowsMerged,
          rowsElsewhere,
        })
      }
      const changed = batches.some(
        (b) => b.rowsNew > 0 || b.rowsUpdated > 0 || b.rowsMerged > 0
      )
      const matched = changed
        ? this.match()
        : { transfersPaired: 0, paymentsMatched: 0 }
      return { batches, ...matched }
    })
  }

  listImports() {
    return this.db
      .select()
      .from(importBatches)
      .orderBy(desc(importBatches.createdAt))
      .all()
  }

  /** Removes everything a batch added; lines the owner edited go too. */
  /** What undoing an import would remove, for the confirmation. */
  importImpact(id: string) {
    const batch = this.db
      .select()
      .from(importBatches)
      .where(eq(importBatches.id, id))
      .get()
    if (!batch) throw new NotFoundError("Import not found")
    const lines = this.db
      .select({ n: sql<number>`count(*)` })
      .from(entries)
      .where(eq(entries.importId, id))
      .get()!.n
    const edited = this.db
      .select({ n: sql<number>`count(distinct ${splits.entryId})` })
      .from(splits)
      .innerJoin(entries, eq(entries.id, splits.entryId))
      .where(and(eq(entries.importId, id), eq(splits.manual, true)))
      .get()!.n
    return { lines, edited }
  }

  /**
   * Removes what an import added. Lines edited by hand are kept by default
   * (they only stop belonging to the import), so undo never loses work.
   * Subqueries by import id keep it to a few statements at any size.
   */
  undoImport(id: string, options: { keepEdited?: boolean } = {}) {
    const keepEdited = options.keepEdited ?? true
    return this.ledger.transaction(() => {
      const batch = this.db
        .select()
        .from(importBatches)
        .where(eq(importBatches.id, id))
        .get()
      if (!batch) throw new NotFoundError("Import not found")
      const inBatch = this.db
        .select({ id: entries.id })
        .from(entries)
        .where(eq(entries.importId, id))
      // Lines the owner decided about: a split they classified, or a
      // budget they assigned the line to.
      const edited = this.db
        .select({ id: splits.entryId })
        .from(splits)
        .where(and(inArray(splits.entryId, inBatch), eq(splits.manual, true)))
        .union(
          this.db
            .select({ id: entries.id })
            .from(entries)
            .where(
              and(
                eq(entries.importId, id),
                sql`(${entries.budgetId} is not null or ${entries.offBudget})`
              )
            )
        )
      // Lines someone added by hand before this import are never removed.
      const doomed = this.db
        .select({ id: entries.id })
        .from(entries)
        .where(
          and(
            eq(entries.importId, id),
            eq(entries.fromManual, false),
            keepEdited ? notInArray(entries.id, edited) : undefined
          )
        )
      const claimed = this.ledger.claimedSplitIds()
      if (
        claimed.size &&
        this.db
          .select({ id: splits.id })
          .from(splits)
          .where(inArray(splits.entryId, doomed))
          .all()
          .some((r) => claimed.has(r.id))
      )
        throw new ConflictError(
          "Some lines of this import are part of a payback request; delete the request first"
        )
      // Transfer partners of removed lines lose their pairing.
      const groups = this.db
        .select({ g: splits.transferGroup })
        .from(splits)
        .where(
          and(
            inArray(splits.entryId, doomed),
            sql`${splits.transferGroup} is not null`
          )
        )
      this.db
        .update(splits)
        .set({ transferGroup: null })
        .where(inArray(splits.transferGroup, groups))
        .run()
      const removed = this.db
        .delete(entries)
        .where(inArray(entries.id, doomed))
        .run().changes
      const restored = this.db
        .update(entries)
        .set({
          fingerprint: sql`'manual:' || ${entries.id}`,
          description: sql`coalesce(${entries.handDescription}, ${entries.description})`,
          // A name changed after the import stays.
          payee: sql`case when ${entries.payee} is coalesce(${entries.handPayee}, substr(${entries.handDescription}, 1, 80)) then ${entries.handPayee} else ${entries.payee} end`,
          state: "posted",
          // The card and the price the owner wrote come back.
          methodId: sql`(select ${paymentMethods.id} from ${paymentMethods} where ${paymentMethods.id} = ${entries.handMethodId})`,
          occurredAt: null,
          postedOn: null,
          merchantMinor: sql`${entries.handMerchantMinor}`,
          merchantCurrency: sql`${entries.handMerchantCurrency}`,
          counterparty: null,
          mcc: null,
          bankCategory: null,
          bankRef: null,
          cashbackMinor: null,
          raw: null,
          fromManual: false,
          handDescription: null,
          handPayee: null,
          handMethodId: null,
          handMerchantMinor: null,
          handMerchantCurrency: null,
          importId: null,
          updatedAt: now(),
        })
        .where(and(eq(entries.importId, id), eq(entries.fromManual, true)))
        .run().changes
      // Kept lines no longer belong to an import that is gone.
      const kept = this.db
        .update(entries)
        .set({ importId: null })
        .where(eq(entries.importId, id))
        .run().changes
      this.db.delete(importBatches).where(eq(importBatches.id, id)).run()
      // Remaining lines may now pair or classify differently.
      this.match()
      return { removed, kept: kept + restored }
    })
  }

  /* ------------------------------ Entries ------------------------------- */

  private opsCountRev: string | null = null
  private opsCountCache = new Map<string, number>()

  listEntries(range?: { from?: IsoDate; to?: IsoDate }): Entry[] {
    return this.readEntries(range)
  }

  private readEntries(
    range?: { from?: IsoDate; to?: IsoDate },
    opts?: { skipTitle?: boolean }
  ): Entry[] {
    const conditions = []
    if (range?.from) conditions.push(gte(entries.occurredOn, range.from))
    if (range?.to) conditions.push(lte(entries.occurredOn, range.to))
    const rows = this.db
      .select(ENTRY_COLS)
      .from(entries)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(
        desc(entries.occurredOn),
        desc(sql`coalesce(${entries.occurredAt}, '')`),
        desc(entries.createdAt),
        desc(entries.id)
      )
      .all()
    if (!rows.length) return []
    // Splits of these lines only (same range, through the date index).
    const all = this.db
      .select({ s: splits })
      .from(splits)
      .innerJoin(entries, eq(entries.id, splits.entryId))
      .where(conditions.length ? and(...conditions) : undefined)
      .all()
      .map((r) => r.s)
    return this.hydrate(rows, all, opts)
  }

  /** Statement rows and their splits as the API returns them. */
  private hydrate(
    rows: EntryRow[],
    splitRows: (typeof splits.$inferSelect)[],
    opts?: { skipTitle?: boolean }
  ): Entry[] {
    const skipTitle = opts?.skipTitle === true
    const bySplit = new Map<string, Entry["splits"]>()
    for (const s of splitRows) {
      const list = bySplit.get(s.entryId) ?? []
      list.push({
        id: s.id,
        amountMinor: s.amountMinor,
        purpose: s.purpose,
        categoryId: s.categoryId,
        partyId: s.partyId,
        transferGroup: s.transferGroup,
        paymentId: s.paymentId,
        reimburseById: s.reimburseById,
        manual: s.manual,
        ruleId: s.ruleId,
        shareOf: s.shareOf,
        note: s.note,
      })
      bySplit.set(s.entryId, list)
    }
    return rows.map((r) => ({
      id: r.id,
      accountId: r.accountId,
      occurredOn: r.occurredOn,
      occurredAt: r.occurredAt,
      postedOn: r.postedOn,
      state: r.state,
      amountMinor: r.amountMinor,
      currency: r.currency,
      merchantMinor: r.merchantMinor,
      merchantCurrency: r.merchantCurrency,
      methodId: r.methodId,
      description: r.description,
      counterparty: r.counterparty,
      mcc: r.mcc,
      bankCategory: r.bankCategory,
      cashbackMinor: r.cashbackMinor,
      payee: r.payee,
      title: skipTitle ? "" : entryTitle(r),
      note: r.note,
      importId: r.importId,
      budgetId: r.budgetId,
      repeatDays: r.repeatDays,
      offBudget: r.offBudget,
      splits: bySplit.get(r.id) ?? [],
    }))
  }

  /** Splits of the given lines, in insertion order. */
  private splitsOf(ids: string[]) {
    const out: (typeof splits.$inferSelect)[] = []
    for (let i = 0; i < ids.length; i += 500)
      out.push(
        ...this.db
          .select()
          .from(splits)
          .where(inArray(splits.entryId, ids.slice(i, i + 500)))
          .orderBy(asc(sql`rowid`))
          .all()
      )
    return out
  }

  /**
   * One page of statement lines, newest first, filtered on the server so a
   * ledger of any size scrolls the same: a keyset cursor (no OFFSET), the
   * date index, and only this page's splits. Lines carry what friends sent
   * back for them and, for a friend's share, the bill it pays.
   */
  operations(input: {
    from: IsoDate
    to: IsoDate
    filter: OperationsFilter
    category: string | null
    query: string
    cursor: string | null
    limit: number
  }): OperationsPage {
    // A following page keeps the period of the first one, even when the
    // current month has moved on between them.
    const key = input.cursor ? decodeCursor(input.cursor) : null
    const from = key?.[4] ?? input.from
    const to = key?.[5] ?? input.to
    const where: SQL[] = [
      gte(entries.occurredOn, from),
      sql`${entries.occurredOn} < ${to}`,
    ]
    // One split must satisfy the type and the category together. Literal SQL
    // predicates allow SQLite to match the partial indexes `splits_unsorted_idx`,
    // `splits_category_entry_idx` and `splits_non_spend_purpose_idx`.
    const splitConds: SQL[] = []
    const everydayDebit = sql`(s.purpose='subscription' and s.payment_id is null and exists(
      select 1 from entries debit join budgets b on b.id=debit.budget_id
      where debit.id=s.entry_id and b.scope='everyday'))`
    let selectiveSplit = false
    if (input.filter === "unsorted") {
      where.push(sql`${entries.state} = 'posted'`)
      splitConds.push(
        sql`s.purpose in ('spend', 'income') and s.category_id is null and s.payment_id is null and s.transfer_group is null`
      )
      selectiveSplit = true
    } else if (input.filter === "spend") {
      splitConds.push(
        sql`(s.purpose in ('spend', 'fee', 'refund') or ${everydayDebit})`
      )
    } else if (input.filter === "subscription") {
      splitConds.push(sql`s.purpose != 'spend' and s.purpose = 'subscription'`)
      selectiveSplit = true
    } else if (input.filter === "transfer") {
      splitConds.push(sql`s.purpose != 'spend' and s.purpose = 'transfer'`)
      selectiveSplit = true
    } else if (input.filter === "income") {
      splitConds.push(
        sql`s.purpose != 'spend' and s.purpose in ('income', 'reimbursement')`
      )
      selectiveSplit = true
    }
    if (input.category === "uncategorized") {
      // The synthetic category in byCategory is only everyday spending.
      splitConds.push(sql`s.category_id is null and (s.purpose in ('spend','fee') or
        (s.purpose='refund' and s.payment_id is null) or ${everydayDebit})`)
    } else if (input.category) {
      const catIds = [
        input.category,
        ...this.db
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.parentId, input.category))
          .all()
          .map((c) => c.id),
      ]
      splitConds.push(
        sql`s.category_id is not null and s.category_id in (${sql.join(
          catIds.map((id) => sql`${id}`),
          sql`, `
        )})`
      )
      selectiveSplit = true
    }
    if (splitConds.length > 0) {
      const splitBody = sql.join(splitConds, sql` and `)
      if (selectiveSplit) {
        // Probe the selective partial split index first: if only a small set
        // of entries match globally, driving from `splits` avoids scanning
        // hundreds of thousands of `entries` rows.
        const probe = this.db.all(
          sql`select s.entry_id as id from ${splits} s where ${splitBody} limit 2001`
        ) as { id: string }[]
        if (probe.length === 0) return { items: [], total: 0, next: null }
        if (probe.length <= 2000) {
          const unique = [...new Set(probe.map((r) => r.id))]
          if (unique.length <= 500) {
            where.push(inArray(entries.id, unique))
          } else {
            where.push(
              sql`${entries.id} in (select s.entry_id from ${splits} s where ${splitBody})`
            )
          }
        } else {
          where.push(
            sql`exists (select 1 from ${splits} s where s.entry_id = ${entries.id} and ${splitBody})`
          )
        }
      } else {
        where.push(
          sql`exists (select 1 from ${splits} s where s.entry_id = ${entries.id} and ${splitBody})`
        )
      }
    }
    const q = input.query.trim().toLowerCase()
    if (q) {
      where.push(
        sql`entry_matches(${entries.description}, ${entries.counterparty}, ${entries.payee}, ${q}) = 1`
      )
    }
    const order = sql`(${entries.occurredOn}, coalesce(${entries.occurredAt}, ''), ${entries.createdAt}, ${entries.id})`
    const pageWhere = key
      ? [...where, sql`${order} < (${key[0]}, ${key[1]}, ${key[2]}, ${key[3]})`]
      : where
    const rows = this.db
      .select(ENTRY_COLS)
      .from(entries)
      .where(and(...pageWhere))
      .orderBy(
        desc(entries.occurredOn),
        desc(sql`coalesce(${entries.occurredAt}, '')`),
        desc(entries.createdAt),
        desc(entries.id)
      )
      .limit(input.limit + 1)
      .all()
    const more = rows.length > input.limit

    const opsRev = this.opsVersion()
    if (opsRev !== null && this.opsCountRev !== opsRev) {
      this.opsCountCache.clear()
      this.opsCountRev = opsRev
    }
    const countKey = `${from}|${to}|${input.filter}|${input.category ?? ""}|${q}`
    const cachedTotal =
      opsRev !== null ? this.opsCountCache.get(countKey) : undefined
    let total: number
    if (cachedTotal !== undefined) {
      // Touch LRU and reuse without re-running the 10,001-row count scan.
      this.opsCountCache.delete(countKey)
      this.opsCountCache.set(countKey, cachedTotal)
      total = cachedTotal
    } else if (!key && !more) {
      // On page 1 with no next page, the page already holds every matching row.
      total = rows.length
      if (opsRev !== null && !this.db.$client.inTransaction) {
        if (this.opsCountCache.size >= OPS_COUNT_CACHE_SIZE)
          this.opsCountCache.delete(this.opsCountCache.keys().next().value!)
        this.opsCountCache.set(countKey, total)
      }
    } else {
      // Counted up to a cap: an exact count of a filtered million lines is a
      // full scan, and "10 000+" says enough.
      const capped = this.db
        .select({ one: sql`1` })
        .from(entries)
        .where(and(...where))
        .limit(OPERATIONS_COUNT_CAP + 1)
        .as("capped")
      total =
        this.db
          .select({ n: sql<number>`count(*)` })
          .from(capped)
          .get()?.n ?? 0
      if (opsRev !== null && !this.db.$client.inTransaction) {
        if (this.opsCountCache.size >= OPS_COUNT_CACHE_SIZE)
          this.opsCountCache.delete(this.opsCountCache.keys().next().value!)
        this.opsCountCache.set(countKey, total)
      }
    }
    const page = rows.slice(0, input.limit)
    const items = this.hydrate(page, this.splitsOf(page.map((r) => r.id)))

    // What friends sent back for bills on this page...
    const splitIds = items.flatMap((e) => e.splits.map((x) => x.id))
    const returned = new Map<string, number>()
    for (let i = 0; i < splitIds.length; i += 500)
      for (const r of this.db
        .select({ of: splits.shareOf, amount: splits.amountMinor })
        .from(splits)
        .where(inArray(splits.shareOf, splitIds.slice(i, i + 500)))
        .all())
        returned.set(r.of!, (returned.get(r.of!) ?? 0) + r.amount)
    // ...and the bill each share on this page pays (chunked by 500, no raw).
    const billIds = [
      ...new Set(
        items.flatMap((e) =>
          e.splits.map((x) => x.shareOf).filter((x): x is string => !!x)
        )
      ),
    ]
    const bills = new Map<
      string,
      {
        payee: string | null
        description: string
        mcc: string | null
        occurredOn: string
      }
    >()
    for (let i = 0; i < billIds.length; i += 500)
      for (const r of this.db
        .select({
          id: splits.id,
          payee: entries.payee,
          description: entries.description,
          mcc: entries.mcc,
          occurredOn: entries.occurredOn,
        })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        .where(inArray(splits.id, billIds.slice(i, i + 500)))
        .all())
        bills.set(r.id, r)
    const last = page.at(-1)
    return {
      items: items.map((e) => {
        const main = e.splits[0]
        const bill = main?.shareOf ? bills.get(main.shareOf) : undefined
        return {
          ...e,
          returnedMinor: main ? (returned.get(main.id) ?? 0) : 0,
          shareBill: bill
            ? {
                description:
                  bill.payee ?? cleanDescription(bill.description, bill.mcc),
                occurredOn: bill.occurredOn,
              }
            : null,
        }
      }),
      total,
      next:
        more && last
          ? encodeCursor([
              last.occurredOn,
              last.occurredAt ?? "",
              last.createdAt,
              last.id,
              from,
              to,
            ])
          : null,
    }
  }

  /**
   * Which budget a line counts toward, without classifying it again: rules
   * and matching keep deciding what the line is. A line matched to a
   * subscription payment follows the payment; set it there.
   */
  setEntryBudget(id: string, input: BudgetAssignment): Entry {
    return this.ledger.transaction(() => {
      const entry = this.db
        .select({ id: entries.id })
        .from(entries)
        .where(eq(entries.id, id))
        .get()
      if (!entry) throw new NotFoundError("Entry not found")
      if (input.budgetId && input.offBudget)
        throw new ConflictError(
          "A charge left out of budgets cannot count toward one"
        )
      if (
        input.budgetId &&
        !this.ledger.listBudgets().some((b) => b.id === input.budgetId)
      )
        throw new NotFoundError("Budget not found")
      if (
        input.budgetId &&
        this.db
          .select({ id: splits.id })
          .from(splits)
          .where(
            and(
              eq(splits.entryId, id),
              sql`${splits.reimburseById} is not null`
            )
          )
          .get()
      )
        throw new ConflictError(
          "A charge someone pays back counts toward no budget"
        )
      this.db
        .update(entries)
        .set({
          budgetId: input.budgetId,
          offBudget: input.offBudget,
          updatedAt: now(),
        })
        .where(eq(entries.id, id))
        .run()
      return this.hydrate(
        [
          this.db
            .select(ENTRY_COLS)
            .from(entries)
            .where(eq(entries.id, id))
            .get()!,
        ],
        this.splitsOf([id])
      )[0]
    })
  }

  repeatingDebits() {
    return this.db
      .select({
        id: entries.id,
        occurredOn: entries.occurredOn,
        repeatDays: entries.repeatDays,
        amountMinor: entries.amountMinor,
        currency: entries.currency,
        payee: entries.payee,
        counterparty: entries.counterparty,
        description: entries.description,
        mcc: entries.mcc,
      })
      .from(entries)
      .innerJoin(splits, eq(splits.entryId, entries.id))
      .innerJoin(moneyAccounts, eq(moneyAccounts.id, entries.accountId))
      .where(
        and(
          sql`${entries.repeatDays} is not null`,
          sql`${moneyAccounts.archivedAt} is null`,
          eq(entries.state, "posted"),
          sql`${entries.amountMinor}<0`,
          eq(splits.purpose, "subscription"),
          sql`${splits.paymentId} is null and ${splits.amountMinor} = ${entries.amountMinor}`
        )
      )
      .all()
      .map((row) => ({
        id: row.id,
        day: row.occurredOn,
        days: row.repeatDays!,
        name: entryTitle(row),
        amountMinor: -row.amountMinor,
        currency: row.currency,
      }))
  }

  /**
   * The owner decides what a line is. The decision sticks (rules and
   * matching leave it alone); `remember` also turns it into a rule for
   * lines with the same counterparty or description, now and later.
   */
  classifyEntry(id: string, input: z.output<typeof entryClassifyInput>): Entry {
    return this.ledger.transaction(() => {
      const entry = this.classifyOne(id, input)
      if (input.remember !== "no") {
        const value =
          input.remember === "counterparty"
            ? (entry.counterparty ?? entry.description)
            : entry.description
        // The new decision replaces an earlier rule for the same text.
        for (const r of this.listRules()) {
          if (
            r.op === "equals" &&
            r.value === value &&
            r.direction === (entry.amountMinor < 0 ? "out" : "in")
          )
            this.db.delete(rules).where(eq(rules.id, r.id)).run()
        }
        this.createRule(
          {
            field:
              input.remember === "counterparty" && entry.counterparty
                ? "counterparty"
                : "description",
            op: "equals",
            value,
            direction: entry.amountMinor < 0 ? "out" : "in",
            purpose: input.purpose,
            categoryId: input.categoryId ?? null,
            partyId: input.partyId ?? null,
            // A name sticks to a specific counterparty only: a payment
            // processor's description is shared by many shops.
            payee:
              input.remember === "counterparty" && entry.counterparty
                ? input.payee?.trim() || null
                : null,
            priority: 10,
          },
          false
        )
        // A new rule reaches every line: the full pass.
        this.match()
      } else this.matchAround([entry.occurredOn])
      return this.listEntries({
        from: entry.occurredOn,
        to: entry.occurredOn,
      }).find((e) => e.id === id)!
    })
  }

  /** Applies one owner decision to one line, without matching. */
  private classifyOne(
    id: string,
    input: z.output<typeof entryClassifyInput>,
    claimed = this.ledger.claimedSplitIds()
  ) {
    const entry = this.db
      .select(ENTRY_COLS)
      .from(entries)
      .where(eq(entries.id, id))
      .get()
    if (!entry) throw new NotFoundError("Entry not found")
    if (input.payee !== undefined) {
      const payee = input.payee?.trim() || null
      this.db
        .update(entries)
        .set({ payee, updatedAt: now() })
        .where(eq(entries.id, id))
        .run()
      entry.payee = payee
    }
    const own = this.db
      .select()
      .from(splits)
      .where(eq(splits.entryId, id))
      .all()
    if (own.length !== 1)
      throw new ConflictError("Split lines are edited one by one")
    const split = own[0]
    const standalone =
      input.purpose === "subscription" &&
      !split.paymentId &&
      entry.amountMinor < 0
    if (input.repeatDays != null && !standalone)
      throw new ConflictError("Only unmatched subscription debits can repeat")
    const repeatDays =
      standalone && input.repeatDays === undefined
        ? entry.repeatDays
        : (input.repeatDays ?? null)
    if (entry.repeatDays !== repeatDays)
      this.db
        .update(entries)
        .set({ repeatDays, updatedAt: now() })
        .where(eq(entries.id, id))
        .run()
    if (claimed.has(split.id))
      throw new ConflictError(
        "This line is part of a payback request; delete the request first"
      )
    // A charge matched to a subscription is paid back through that subscription payment.
    if (input.reimburseById && split.paymentId)
      throw new ConflictError(
        "Mark the subscription payment as paid back instead"
      )
    const keepsTransfer = input.purpose === "transfer"
    // Saving a paired line as a transfer confirms its pair: an automatic
    // pair (`auto:`) becomes a decided one that matching leaves alone.
    let group = split.transferGroup
    if (keepsTransfer && group?.startsWith("auto:")) {
      const confirmed = randomUUID()
      this.db
        .update(splits)
        .set({ transferGroup: confirmed })
        .where(eq(splits.transferGroup, group))
        .run()
      group = confirmed
    }
    const keepsPayment =
      input.purpose === "subscription" || input.purpose === "refund"
    // Leaving a transfer unpairs the other leg too.
    if (!keepsTransfer && split.transferGroup) {
      this.db
        .update(splits)
        .set({ transferGroup: null })
        .where(eq(splits.transferGroup, split.transferGroup))
        .run()
    }
    this.db
      .update(splits)
      .set({
        purpose: input.purpose,
        categoryId:
          input.purpose === "transfer" || input.purpose === "subscription"
            ? null
            : (input.categoryId ?? null),
        partyId: input.partyId === undefined ? split.partyId : input.partyId,
        reimburseById:
          input.purpose === "spend" ||
          input.purpose === "fee" ||
          input.purpose === "refund"
            ? input.reimburseById === undefined
              ? split.reimburseById
              : input.reimburseById
            : null,
        paymentId: keepsPayment ? split.paymentId : null,
        transferGroup: keepsTransfer ? group : null,
        note: input.note === undefined ? split.note : input.note,
        manual: true,
        ruleId: null,
        shareOf: null,
        updatedAt: now(),
      })
      .where(eq(splits.id, split.id))
      .run()
    return entry
  }

  /**
   * Classifies many lines at once. Lines that cannot take the decision
   * (requested in a payback, split into parts, matched to a subscription
   * payment when a payer is set) are skipped and counted, not failed.
   */
  classifyMany(input: z.output<typeof bulkClassifyInput>): {
    updated: number
    skipped: number
  } {
    let updated = 0
    let skipped = 0
    this.ledger.transaction(() => {
      const claimed = this.ledger.claimedSplitIds()
      const days: IsoDate[] = []
      for (const id of new Set(input.ids)) {
        try {
          const entry = this.classifyOne(
            id,
            { ...input, note: undefined, remember: "no" },
            claimed
          )
          days.push(entry.occurredOn)
          updated += 1
        } catch (error) {
          if (error instanceof ConflictError || error instanceof NotFoundError)
            skipped += 1
          else throw error
        }
      }
      this.matchAround(days)
    })
    return { updated, skipped }
  }

  /**
   * Re-runs rules over every line the owner has not decided, or over those
   * a condition on the lines (a matching window) picks.
   */
  reclassify(scope?: SQL) {
    const classifyLine = compileClassifier(this.classificationRules())
    const rows = this.db
      .select({ split: splits, entry: ENTRY_COLS })
      .from(splits)
      .innerJoin(entries, eq(entries.id, splits.entryId))
      .where(and(eq(splits.manual, false), scope))
      .all()
    for (const { split, entry } of rows) {
      // Matched transfers and subscription charges keep their matches.
      if (split.transferGroup || split.paymentId) continue
      const c = classifyLine(entry)
      // A rule's name applies to lines already imported too.
      if (c.payee && c.payee !== entry.payee)
        this.db
          .update(entries)
          .set({ payee: c.payee, updatedAt: now() })
          .where(eq(entries.id, entry.id))
          .run()
      if (
        c.purpose === split.purpose &&
        c.categoryId === split.categoryId &&
        c.partyId === split.partyId &&
        c.ruleId === split.ruleId &&
        !split.shareOf
      )
        continue
      this.db
        .update(splits)
        .set({
          purpose: c.purpose,
          categoryId: c.categoryId,
          partyId: c.partyId,
          ruleId: c.ruleId,
          shareOf: null,
          updatedAt: now(),
        })
        .where(eq(splits.id, split.id))
        .run()
    }
  }

  /* ------------------------------ Matching ------------------------------ */

  /**
   * Pairs transfers between own accounts and matches bank charges to
   * subscription payments. Only lines the owner has not decided, with one
   * split, take part.
   */
  match(): {
    transfersPaired: number
    paymentsMatched: number
  } {
    return this.runMatch(null)
  }

  /**
   * The same pass over the lines near the given days only, for a write that
   * touched a few lines (one added, deleted or classified by hand, a guessed
   * link decided). Transfer legs and charges sit at most a few days from
   * each other, so a margin of a week around each day covers everything the
   * write can change, and a single edit costs the same on a million lines as
   * on a thousand. Days far apart (a bulk edit across years) make several
   * small windows; past a few dozen the full pass is cheaper.
   */
  private matchAround(days: Iterable<IsoDate>): {
    transfersPaired: number
    paymentsMatched: number
  } {
    const sorted = [...new Set(days)].sort()
    if (!sorted.length) return { transfersPaired: 0, paymentsMatched: 0 }
    const ranges = mergeRanges(
      sorted.map((day): [IsoDate, IsoDate] => [
        addDays(day, -MATCH_MARGIN_DAYS),
        addDays(day, MATCH_MARGIN_DAYS),
      ])
    )
    if (
      ranges.length > MATCH_MAX_WINDOWS ||
      totalSpanDays(ranges) > MATCH_MAX_SPAN_DAYS
    )
      return this.runMatch(null)
    return this.runMatch(ranges)
  }

  /**
   * The matching pass, over the whole ledger (`ranges` null) or over the
   * lines whose day falls in the given ranges (ascending, disjoint).
   */
  private runMatch(
    ranges: [IsoDate, IsoDate][] | null,
    carry?: {
      before: Set<string>
      createdGroups: Set<string>
      paymentsMatched: number
    }
  ): {
    transfersPaired: number
    paymentsMatched: number
  } {
    const bankOnly = this.bankOnlyCategory()
    const inRanges = (
      column: typeof entries.occurredOn,
      list: [IsoDate, IsoDate][] | null
    ) =>
      list
        ? or(...list.map(([from, to]) => between(column, from, to)))
        : undefined
    const before = carry?.before ?? new Set<string>()
    const createdGroups = carry?.createdGroups ?? new Set<string>()
    let totalPaymentsMatched = carry?.paymentsMatched ?? 0
    for (let round = 0; ; round++) {
      if (ranges) {
        ranges = mergeRanges(ranges)
        if (
          round > MATCH_MAX_ITERATIONS ||
          totalSpanDays(ranges) > MATCH_MAX_SPAN_DAYS
        )
          return this.runMatch(null, {
            before,
            createdGroups,
            paymentsMatched: totalPaymentsMatched,
          })
      }
      if (!ranges) {
        // Pairs before this pass, to report only the ones it adds.
        const legs = new Map<string, string[]>()
        for (const r of this.db
          .select({ id: splits.id, g: splits.transferGroup })
          .from(splits)
          .where(sql`${splits.transferGroup} is not null`)
          .all()) {
          const ids = legs.get(r.g!)
          if (ids) ids.push(r.id)
          else legs.set(r.g!, [r.id])
        }
        for (const [g, ids] of legs)
          if (ids.length === 2 && !createdGroups.has(g))
            before.add(ids.sort().join(","))
        // A pair whose other leg is gone (deleted, an import undone) is no pair.
        this.db.run(
          sql`update splits set transfer_group = null where transfer_group in (select transfer_group from splits where transfer_group is not null group by transfer_group having count(*) < 2)`
        )
        // Automatic transfer pairs are rebuilt from scratch every time, so a
        // better rule or a newly imported leg can correct an earlier guess.
        // Pairs the owner made by hand stay.
        // Automatic pairs are marked `auto:`; a hand leg in one is not a decision.
        this.db
          .update(splits)
          .set({ transferGroup: null })
          .where(sql`${splits.transferGroup} like 'auto:%'`)
          .run()
        const kept = this.db
          .select({ g: splits.transferGroup })
          .from(splits)
          .where(
            and(
              eq(splits.manual, true),
              sql`${splits.transferGroup} is not null`
            )
          )
          .all()
          .map((r) => r.g!)
        this.db
          .update(splits)
          .set({ transferGroup: null })
          .where(
            and(
              eq(splits.manual, false),
              sql`${splits.transferGroup} is not null`,
              kept.length ? notInArray(splits.transferGroup, kept) : undefined
            )
          )
          .run()
      } else {
        // Any automatic transfer pair with a leg in the window is dissolved so
        // both legs can re-pair. Expanding by ±3 days around each freed leg
        // repeats to a fixed point (capped with fallback to full match) so
        // multi-hop transfer cascades converge to the exact same connected
        // component as a full match.
        const seenGroups = new Set<string>()
        const freed: string[] = []
        for (let iter = 1; ; iter++) {
          if (
            iter > MATCH_MAX_ITERATIONS ||
            totalSpanDays(ranges) > MATCH_MAX_SPAN_DAYS
          )
            return this.runMatch(null, {
              before,
              createdGroups,
              paymentsMatched: totalPaymentsMatched,
            })
          const groups = [
            ...new Set(
              this.db
                .select({ g: splits.transferGroup })
                .from(splits)
                .innerJoin(entries, eq(entries.id, splits.entryId))
                .where(
                  and(
                    sql`${splits.transferGroup} is not null`,
                    inRanges(entries.occurredOn, ranges)
                  )
                )
                .all()
                .map((r) => r.g!)
                .filter((g) => !seenGroups.has(g))
            ),
          ]
          for (const g of groups) seenGroups.add(g)
          const legs = new Map<
            string,
            { id: string; manual: boolean; day: IsoDate }[]
          >()
          for (let i = 0; i < groups.length; i += 500)
            for (const r of this.db
              .select({
                id: splits.id,
                g: splits.transferGroup,
                manual: splits.manual,
                day: entries.occurredOn,
              })
              .from(splits)
              .innerJoin(entries, eq(entries.id, splits.entryId))
              .where(inArray(splits.transferGroup, groups.slice(i, i + 500)))
              .all()) {
              const list = legs.get(r.g!)
              const leg = { id: r.id, manual: r.manual, day: r.day }
              if (list) list.push(leg)
              else legs.set(r.g!, [leg])
            }
          const added: [IsoDate, IsoDate][] = []
          for (const [g, list] of legs) {
            if (list.length === 2 && !createdGroups.has(g))
              before.add(
                list
                  .map((l) => l.id)
                  .sort()
                  .join(",")
              )
            if (
              list.length >= 2 &&
              !g.startsWith("auto:") &&
              list.some((l) => l.manual)
            )
              continue
            freed.push(g)
            for (const l of list)
              added.push([addDays(l.day, -3), addDays(l.day, 3)])
          }
          // Also follow unpaired transfer legs sitting just outside a window
          // edge that can pair with a same-amount leg inside the window.
          const boundary = borderRanges(ranges, 3)
          const insideAmounts = new Set(
            this.db
              .select({
                currency: entries.currency,
                amount: entries.amountMinor,
              })
              .from(splits)
              .innerJoin(entries, eq(entries.id, splits.entryId))
              .where(
                and(
                  eq(entries.state, "posted"),
                  inRanges(entries.occurredOn, ranges),
                  or(
                    eq(splits.purpose, "transfer"),
                    sql`${splits.transferGroup} is not null`
                  )
                )
              )
              .all()
              .map((r) => `${r.currency}:${Math.abs(r.amount)}`)
          )
          if (insideAmounts.size && boundary.length) {
            for (const r of this.db
              .select({
                day: entries.occurredOn,
                currency: entries.currency,
                amount: entries.amountMinor,
              })
              .from(entries)
              .where(
                and(
                  eq(entries.state, "posted"),
                  inRanges(entries.occurredOn, boundary)
                )
              )
              .all()) {
              if (insideAmounts.has(`${r.currency}:${Math.abs(r.amount)}`))
                added.push([addDays(r.day, -3), addDays(r.day, 3)])
            }
          }
          if (!added.length) break
          const current = ranges
          const next = mergeRanges([...current, ...added])
          const grew =
            next.length !== current.length ||
            next.some(
              (r, i) => r[0] !== current[i][0] || r[1] !== current[i][1]
            )
          ranges = next
          if (!grew) break
        }
        for (let i = 0; i < freed.length; i += 500)
          this.db
            .update(splits)
            .set({ transferGroup: null })
            .where(inArray(splits.transferGroup, freed.slice(i, i + 500)))
            .run()
      }
      const scope = inRanges(entries.occurredOn, ranges)
      this.reclassify(scope)
      const rows = this.db
        .select({ split: splits, entry: ENTRY_COLS })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        .where(
          and(eq(entries.state, "posted"), eq(splits.manual, false), scope)
        )
        .all()
      const single = new Map<string, number>()
      for (const r of rows)
        single.set(r.entry.id, (single.get(r.entry.id) ?? 0) + 1)
      const open = rows.filter(
        (r) =>
          single.get(r.entry.id) === 1 &&
          r.split.amountMinor === r.entry.amountMinor
      )

      // Transfers: flagged legs, plus bare lines nothing has explained (no
      // rule, no category, no merchant code), which may be the other bank's
      // side of a transfer. A purchase is never a transfer leg.
      // A transfer "from/to a person" may be from or to yourself (banks show
      // your own name too), so those lines stay candidates.
      const PERSON_RULES = new Set(["builtin-people", "builtin-people-in"])
      const bare = (r: (typeof open)[number]) => {
        const mcc = effectiveMcc(r.entry)
        // The bank calls it a purchase, money in or out: never a leg, unless
        // its merchant code says it moved money.
        if (
          categoryForBank(r.entry.bankCategory) !== null &&
          !(mcc && TRANSFER_MCC.has(mcc))
        )
          return false
        return (
          (r.split.ruleId === null &&
            r.split.categoryId === null &&
            (!mcc || TRANSFER_MCC.has(mcc))) ||
          (r.split.ruleId !== null && PERSON_RULES.has(r.split.ruleId))
        )
      }
      const candidates = open
        .filter(
          (r) =>
            !r.split.transferGroup &&
            !r.split.paymentId &&
            (r.split.purpose === "transfer" || bare(r))
        )
        .map((r) => ({
          id: r.split.id,
          accountId: r.entry.accountId,
          occurredOn: r.entry.occurredOn,
          amountMinor: r.entry.amountMinor,
          currency: r.entry.currency,
          flagged: r.split.purpose === "transfer",
        }))
      // A line added by hand and called a transfer is one leg waiting for
      // the other (often the bank's line of the other account).
      const handLegs = this.db
        .select({ split: splits, entry: ENTRY_COLS })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        .where(
          and(
            eq(entries.state, "posted"),
            eq(splits.manual, true),
            eq(splits.purpose, "transfer"),
            sql`${splits.transferGroup} is null`,
            sql`${splits.amountMinor} = ${entries.amountMinor}`,
            sql`(select count(*) from splits s2 where s2.entry_id = ${entries.id}) = 1`,
            scope
          )
        )
        .all()
      for (const r of handLegs)
        candidates.push({
          id: r.split.id,
          accountId: r.entry.accountId,
          occurredOn: r.entry.occurredOn,
          amountMinor: r.entry.amountMinor,
          currency: r.entry.currency,
          flagged: true,
        })
      const pairs = pairTransfers(candidates)
      for (const [a, b] of pairs) {
        const group = `auto:${randomUUID()}`
        createdGroups.add(group)
        this.db
          .update(splits)
          .set({
            purpose: "transfer",
            categoryId: null,
            transferGroup: group,
            updatedAt: now(),
          })
          .where(inArray(splits.id, [a, b]))
          .run()
      }

      // Automatic links to payments that no longer fit (edited, voided,
      // deleted) are dropped before matching again.
      const ownerRules = this.classificationRules()
      this.dropUnfitLinks(rows, ownerRules)
      const pairedNow = new Set(pairs.flat())
      // Payments near the window: a charge is at most a few days from its
      // payment.
      const paidNear = ranges
        ? mergeRanges(
            ranges.map(([from, to]): [IsoDate, IsoDate] => [
              addDays(from, -PAYMENT_WINDOW_DAYS),
              addDays(to, PAYMENT_WINDOW_DAYS),
            ])
          )
        : null
      const nearWindow = (day: IsoDate) =>
        !paidNear || inRangeList(day, paidNear)
      // Include rival candidate entries within ±6d of ranges as read-only
      // rivals so matchDoubt agrees with a full match without mutating splits
      // outside ranges (where reclassify did not run).
      const rivals: MatchRow[] = []
      if (ranges) {
        const rivalBands = borderRanges(ranges, 2 * PAYMENT_WINDOW_DAYS)
        if (rivalBands.length) {
          const border = this.db
            .select({ split: splits, entry: ENTRY_COLS })
            .from(splits)
            .innerJoin(entries, eq(entries.id, splits.entryId))
            .where(
              and(
                eq(entries.state, "posted"),
                eq(splits.manual, false),
                sql`${splits.amountMinor} = ${entries.amountMinor}`,
                sql`(select count(*) from splits s2 where s2.entry_id = ${entries.id}) = 1`,
                inRanges(entries.occurredOn, rivalBands)
              )
            )
            .all()
          for (const r of border) rivals.push(r)
        }
      }
      const { matched, refunds, releasedDays } = this.linkPaymentLines(
        open,
        [
          ...this.unlinkedPayments(paidNear),
          ...this.guessHeldPayments().filter(
            (p) =>
              nearWindow(p.paidOn) ||
              (ranges !== null && inRangeList(p.heldOn, ranges))
          ),
        ],
        pairedNow,
        ownerRules,
        rivals
      )
      totalPaymentsMatched += matched.length + refunds.length

      // When an exact match releases a guess-held split, add its day to
      // ranges and re-run so the freed split can re-match another payment
      // or transfer leg.
      if (ranges && releasedDays.length > 0) {
        ranges = mergeRanges([
          ...ranges,
          ...releasedDays.map((day): [IsoDate, IsoDate] => [
            addDays(day, -MATCH_MARGIN_DAYS),
            addDays(day, MATCH_MARGIN_DAYS),
          ]),
        ])
        continue
      }

      // A friend's share of a bill you paid lowers that spending.
      const taken = new Set([
        ...pairedNow,
        ...matched.map(([id]) => id),
        ...refunds.map(([id]) => id),
      ])
      const shares = open
        .filter(
          (r) =>
            !taken.has(r.split.id) &&
            r.entry.amountMinor > 0 &&
            r.split.ruleId === "builtin-people-in" &&
            r.split.purpose === "income" &&
            // Money the bank calls a purchase is no friend's share.
            categoryForBank(r.entry.bankCategory) === null
        )
        .map((r) => ({
          id: r.split.id,
          occurredOn: r.entry.occurredOn,
          amountMinor: r.entry.amountMinor,
          currency: r.entry.currency,
        }))
      // Bills include lines the owner edited (a note or a category does not
      // stop a friend's share). A share follows its bill by a few days, so
      // the window's bills start that much earlier.
      const allSpend = !shares.length
        ? []
        : this.db
            .select({ split: splits, entry: ENTRY_COLS })
            .from(splits)
            .innerJoin(entries, eq(entries.id, splits.entryId))
            .where(
              and(
                eq(entries.state, "posted"),
                eq(splits.purpose, "spend"),
                inRanges(
                  entries.occurredOn,
                  ranges?.map(([from, to]): [IsoDate, IsoDate] => [
                    addDays(from, -SHARED_BILL_DAYS),
                    to,
                  ]) ?? null
                )
              )
            )
            .all()
      // A bill already in a payback request has a fixed amount: no shares attach to it.
      const requested = this.ledger.claimedSplitIds()
      const bills = allSpend
        .filter(
          (r) =>
            r.entry.amountMinor < 0 &&
            !taken.has(r.split.id) &&
            !requested.has(r.split.id)
        )
        .map((r) => ({
          id: r.split.id,
          occurredOn: r.entry.occurredOn,
          amountMinor: r.split.amountMinor,
          currency: r.entry.currency,
          // A category only the bank's label gave is too weak to turn
          // someone's transfer into their share of this bill.
          categoryId: bankOnly(r) ? null : r.split.categoryId,
          takenMinor: 0,
        }))
      if (ranges && bills.length) {
        // Shares outside the window keep their bills: only what they leave
        // of a bill can be shared again.
        const byId = new Map(bills.map((b) => [b.id, b]))
        const ids = [...byId.keys()]
        for (let i = 0; i < ids.length; i += 500)
          for (const r of this.db
            .select({
              of: splits.shareOf,
              n: sql<number>`total(${splits.amountMinor})`,
            })
            .from(splits)
            .where(inArray(splits.shareOf, ids.slice(i, i + 500)))
            .groupBy(splits.shareOf)
            .all())
            byId.get(r.of!)!.takenMinor = r.n
      }
      const billCategory = new Map(bills.map((b) => [b.id, b.categoryId]))
      for (const [share, bill] of matchSharedBills(shares, bills)) {
        this.db
          .update(splits)
          .set({
            purpose: "refund",
            categoryId: billCategory.get(bill) ?? null,
            ruleId: "builtin-shared-bill",
            shareOf: bill,
            updatedAt: now(),
          })
          .where(eq(splits.id, share))
          .run()
      }
      return {
        // Pairs are rebuilt each time: count only those that were not there.
        transfersPaired: pairs.filter(
          (pair) => !before.has([...pair].sort().join(","))
        ).length,
        paymentsMatched: totalPaymentsMatched,
      }
    }
  }

  /**
   * After ledger payments change, only payment links need another look: no
   * reclassifying, no transfer pairing. Looks at lines already linked and at
   * lines near an unlinked payment with its amount (an indexed date range),
   * so it costs the same on a thousand lines as on a million.
   * When `days` is given, narrows the scan to merged `±3d` windows around
   * those days (expanding to any freed split's day if one was unlinked).
   */
  relinkPayments(days?: IsoDate[]): { paymentsMatched: number } {
    return this.ledger.transaction(() => {
      let ranges: [IsoDate, IsoDate][] | null = null
      if (days && days.length > 0) {
        const merged = mergeRanges(
          days.map((day): [IsoDate, IsoDate] => [
            addDays(day, -PAYMENT_WINDOW_DAYS),
            addDays(day, PAYMENT_WINDOW_DAYS),
          ])
        )
        if (
          merged.length <= MATCH_MAX_WINDOWS &&
          totalSpanDays(merged) <= MATCH_MAX_SPAN_DAYS
        )
          ranges = merged
      }
      const rangeFilter = ranges
        ? or(
            ...ranges.map(([from, to]) => between(entries.occurredOn, from, to))
          )
        : undefined
      const linked = this.db
        .select({ split: splits, entry: ENTRY_COLS })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        .where(
          and(
            eq(entries.state, "posted"),
            eq(splits.manual, false),
            sql`${splits.paymentId} is not null`,
            rangeFilter
          )
        )
        .all()
      const freedDays: IsoDate[] = []
      let freed = this.dropUnfitLinks(linked, undefined, freedDays)
      // A deleted payment leaves its lines without a link (the foreign key
      // clears it) but still called a subscription or refund: classify them
      // again, as the full pass would.
      const classifyLine = compileClassifier(this.classificationRules())
      for (const r of this.db
        .select({ split: splits, entry: ENTRY_COLS })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        // Literal terms, so SQLite can use the matching partial index.
        .where(
          sql`${splits.paymentId} is null and ${splits.manual} = 0 and ${splits.shareOf} is null and ${splits.purpose} in ('subscription', 'refund')`
        )
        .all()) {
        const c = classifyLine(r.entry)
        if (
          c.purpose === r.split.purpose &&
          c.categoryId === r.split.categoryId
        )
          continue
        this.db
          .update(splits)
          .set({
            purpose: c.purpose,
            categoryId: c.categoryId,
            partyId: c.partyId,
            ruleId: c.ruleId,
            updatedAt: now(),
          })
          .where(eq(splits.id, r.split.id))
          .run()
        freedDays.push(r.entry.occurredOn)
        freed += 1
      }
      // A line set free may be one leg of a transfer, or a friend's bill:
      // pairing is the match pass's job.
      if (freed > 0) {
        if (ranges && days)
          return {
            paymentsMatched: this.matchAround([...days, ...freedDays])
              .paymentsMatched,
          }
        return { paymentsMatched: this.match().paymentsMatched }
      }
      const pending = [
        ...this.unlinkedPayments(ranges),
        ...this.guessHeldPayments().filter(
          (p) =>
            !ranges ||
            inRangeList(p.paidOn, ranges) ||
            inRangeList(p.heldOn, ranges)
        ),
      ]
      const near = new Map(
        this.linesNearPayments(withPrices(pending)).map((r) => [r.split.id, r])
      )
      if (near.size === 0) return { paymentsMatched: 0 }
      // Only whole lines (one split covering the amount) can be a charge.
      const ids = [...new Set([...near.values()].map((r) => r.entry.id))]
      const counts = new Map<string, number>()
      for (let i = 0; i < ids.length; i += 500)
        for (const r of this.db
          .select({ id: splits.entryId, n: sql<number>`count(*)` })
          .from(splits)
          .where(inArray(splits.entryId, ids.slice(i, i + 500)))
          .groupBy(splits.entryId)
          .all())
          counts.set(r.id, r.n)
      const open = [...near.values()].filter(
        (r) =>
          counts.get(r.entry.id) === 1 &&
          r.split.amountMinor === r.entry.amountMinor
      )
      const { matched, refunds, releasedDays } = this.linkPaymentLines(
        open,
        pending,
        new Set()
      )
      if (releasedDays.length > 0) {
        const extra = this.matchAround(releasedDays)
        return {
          paymentsMatched:
            matched.length + refunds.length + extra.paymentsMatched,
        }
      }
      return { paymentsMatched: matched.length + refunds.length }
    })
  }

  /**
   * Links matching made by a guess, each with every payment that fits the
   * line (same amount, a few days apart, the card's account), so the owner
   * can confirm, pick another, or say it is not a subscription at all.
   */
  /** How many guessed links wait for the owner (index-backed count). */
  reviewCount() {
    return this.db
      .select({ n: sql<number>`count(*)` })
      .from(splits)
      .innerJoin(entries, eq(entries.id, splits.entryId))
      .where(REVIEWABLE)
      .get()!.n
  }

  reviewQueue(limit?: number): MatchReview[] {
    const query = this.db
      .select({ split: splits, entry: ENTRY_COLS })
      .from(splits)
      .innerJoin(entries, eq(entries.id, splits.entryId))
      .where(REVIEWABLE)
      .orderBy(desc(entries.occurredOn))
    const rows = (limit !== undefined ? query.limit(limit) : query).all()
    if (!rows.length) return []
    const accounts = new Map(this.ledger.listAccounts().map((a) => [a.id, a]))
    const services = new Map(this.ledger.listServices().map((x) => [x.id, x]))
    const plans = new Map(this.ledger.listPlans().map((x) => [x.id, x]))
    const methods = this.ledger.listMethods()
    const methodAccount = new Map(methods.map((m) => [m.id, m.accountId]))
    const cardCurrency = new Map(methods.map((m) => [m.id, m.currency]))
    // Only payments within the window of a line in the queue can be one of
    // its candidates: read those days, not the whole ledger.
    const lineDays = [...new Set(rows.map((r) => r.entry.occurredOn))].sort()
    const windows: [IsoDate, IsoDate][] = []
    for (const day of lineDays) {
      const from = addDays(day, -PAYMENT_WINDOW_DAYS)
      const to = addDays(day, PAYMENT_WINDOW_DAYS)
      const last = windows.at(-1)
      if (last && from <= addDays(last[1], 1)) last[1] = to
      else windows.push([from, to])
    }
    const paid: (typeof payments.$inferSelect)[] = []
    for (let i = 0; i < windows.length; i += 200)
      paid.push(
        ...this.db
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.status, "paid"),
              isNull(payments.duplicateOfId),
              // Paid from a balance at the service: no bank line pays it.
              eq(payments.fromBalance, false),
              or(
                ...windows
                  .slice(i, i + 200)
                  .map(([from, to]) => between(payments.paidOn, from, to))
              )
            )
          )
          // The ledger's order, which ties between candidates keep.
          .orderBy(
            desc(payments.paidOn),
            desc(payments.createdAt),
            desc(payments.id)
          )
          .all()
      )
    const paidIds = paid.map((p) => p.id)
    const claimed = new Set<string>()
    for (let i = 0; i < paidIds.length; i += 500)
      for (const r of this.db
        .select({ id: claimLines.paymentId })
        .from(claimLines)
        .where(inArray(claimLines.paymentId, paidIds.slice(i, i + 500)))
        .all())
        claimed.add(r.id)
    const linkedTo = new Map<string, string>()
    for (let i = 0; i < paidIds.length; i += 500)
      for (const r of this.db
        .select({ id: splits.id, payment: splits.paymentId })
        .from(splits)
        .where(inArray(splits.paymentId, paidIds.slice(i, i + 500)))
        .all())
        linkedTo.set(r.payment!, r.id)
    const lineAccounts = new Map(
      this.listAccountMeta().map((a) => [a.id, a.name])
    )
    // Index candidate payments by (refund, currency, amount) and by face value,
    // each bucket sorted by day so lookup is O(log P) per review row instead of
    // scanning all payments with repeated Date.parse calls.
    type IndexedPayment = {
      p: typeof payments.$inferSelect
      day: number
      order: number
    }
    const dayNum = (d: string) => Date.parse(d) / 86_400_000
    const byMoney = new Map<string, IndexedPayment[]>()
    const byFace = new Map<string, IndexedPayment[]>()
    const pushIdx = (
      map: Map<string, IndexedPayment[]>,
      key: string,
      item: IndexedPayment
    ) => {
      const list = map.get(key)
      if (list) list.push(item)
      else map.set(key, [item])
    }
    for (let i = 0; i < paid.length; i++) {
      const p = paid[i]
      const item: IndexedPayment = { p, day: dayNum(p.paidOn), order: i }
      const isRefund = p.kind === "refund" ? 1 : 0
      pushIdx(byMoney, `${isRefund}|${p.currency}|${p.amountMinor}`, item)
      if (p.faceCurrency && p.faceAmountMinor != null)
        pushIdx(
          byFace,
          `${isRefund}|${p.faceCurrency}|${p.faceAmountMinor}`,
          item
        )
    }
    for (const map of [byMoney, byFace])
      for (const list of map.values()) list.sort((a, b) => a.day - b.day)
    const lowerBoundDay = (list: IndexedPayment[], target: number) => {
      let lo = 0
      let hi = list.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (list[mid].day < target) lo = mid + 1
        else hi = mid
      }
      return lo
    }
    return rows.map(({ split, entry }) => {
      const isRefund = entry.amountMinor > 0 ? 1 : 0
      const entryDay = dayNum(entry.occurredOn)
      const buckets: (IndexedPayment[] | undefined)[] = [
        byMoney.get(
          `${isRefund}|${entry.currency}|${Math.abs(entry.amountMinor)}`
        ),
      ]
      if (entry.merchantMinor && entry.merchantCurrency) {
        const merchant = Math.abs(entry.merchantMinor)
        buckets.push(
          byMoney.get(`${isRefund}|${entry.merchantCurrency}|${merchant}`),
          byFace.get(`${isRefund}|${entry.merchantCurrency}|${merchant}`)
        )
      }
      const seenIds = new Set<string>()
      const matched: IndexedPayment[] = []
      for (const list of buckets) {
        if (!list) continue
        for (
          let i = lowerBoundDay(list, entryDay - PAYMENT_WINDOW_DAYS);
          i < list.length && list[i].day <= entryDay + PAYMENT_WINDOW_DAYS;
          i++
        ) {
          const item = list[i]
          if (seenIds.has(item.p.id)) continue
          const card = item.p.methodId
            ? methodAccount.get(item.p.methodId)
            : null
          if (
            (item.p.methodId &&
              entry.methodId &&
              item.p.methodId !== entry.methodId) ||
            (card && card !== entry.accountId)
          )
            continue
          seenIds.add(item.p.id)
          matched.push(item)
        }
      }
      const candidates = matched
        .sort(
          (a, b) =>
            Math.abs(a.day - entryDay) - Math.abs(b.day - entryDay) ||
            a.order - b.order
        )
        .map(({ p }) => {
          const account = accounts.get(p.accountId)
          const owner = linkedTo.get(p.id)
          return {
            paymentId: p.id,
            service: services.get(account?.serviceId ?? "")?.name ?? "—",
            account: account?.label ?? null,
            plan: p.planId ? (plans.get(p.planId)?.name ?? null) : null,
            paidOn: p.paidOn,
            amountMinor: p.amountMinor,
            currency: p.currency,
            linkedHere: owner === split.id,
            linkedElsewhere: !!owner && owner !== split.id,
            // Confirming it writes the bank's figure into the payment (a
            // payment a request was made from keeps its own).
            settles:
              !claimed.has(p.id) &&
              settlePatch(
                p,
                p.methodId ? cardCurrency.get(p.methodId) : null,
                entry
              ) !== null,
          }
        })
      return {
        splitId: split.id,
        occurredOn: entry.occurredOn,
        description:
          entry.payee ?? cleanDescription(entry.description, entry.mcc),
        amountMinor: entry.amountMinor,
        currency: entry.currency,
        account: lineAccounts.get(entry.accountId) ?? null,
        candidates,
      }
    })
  }

  /**
   * The owner's decision on a guessed link, kept for good (the line becomes
   * manual, so re-imports and re-matching leave it alone):
   * - confirm: the guess was right;
   * - link: it is this payment instead (taken from another line if needed);
   * - unlink: it is not a subscription charge.
   */
  resolveMatch(
    splitId: string,
    decision:
      | { action: "confirm" }
      | { action: "unlink" }
      | { action: "link"; paymentId: string }
  ) {
    return this.ledger.transaction(() => {
      const row = this.db
        .select({ split: splits, entry: ENTRY_COLS })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        .where(eq(splits.id, splitId))
        .get()
      if (!row) throw new NotFoundError("Line not found")
      const days = [row.entry.occurredOn]
      // A hold may still change or be voided, and a part of a line is not
      // a charge: neither is a payment's charge.
      if (
        decision.action !== "unlink" &&
        (row.entry.state !== "posted" ||
          row.split.amountMinor !== row.entry.amountMinor)
      )
        throw new ConflictError(
          "Only a whole posted line can be a payment's charge"
        )
      if (decision.action === "confirm") {
        this.db
          .update(splits)
          .set({ manual: true, matchDoubt: false, updatedAt: now() })
          .where(eq(splits.id, splitId))
          .run()
        if (row.split.paymentId)
          this.settleCharge(row.split.paymentId, row.entry)
        return
      }
      if (decision.action === "unlink") {
        const c = classify(row.entry, this.classificationRules())
        this.db
          .update(splits)
          .set({
            paymentId: null,
            matchDoubt: false,
            manual: true,
            purpose: c.purpose === "subscription" ? "spend" : c.purpose,
            categoryId: c.categoryId,
            ruleId: c.ruleId,
            updatedAt: now(),
          })
          .where(eq(splits.id, splitId))
          .run()
      } else {
        const payment = this.db
          .select()
          .from(payments)
          .where(eq(payments.id, decision.paymentId))
          .get()
        if (!payment) throw new NotFoundError("Payment not found")
        // The same test the candidates passed.
        if (
          payment.status !== "paid" ||
          payment.duplicateOfId ||
          payment.fromBalance ||
          !couldBe(
            payment,
            row.entry,
            new Map(this.ledger.listMethods().map((m) => [m.id, m.accountId]))
          )
        )
          throw new ConflictError("This payment is not this line's charge")
        const held = this.db
          .select({ split: splits, day: entries.occurredOn })
          .from(splits)
          .innerJoin(entries, eq(entries.id, splits.entryId))
          .where(eq(splits.paymentId, decision.paymentId))
          .get()
        const holder = held?.split
        if (holder && holder.id !== splitId) {
          days.push(held.day)
          if (holder.manual)
            throw new ConflictError(
              "That payment is already confirmed for another line"
            )
          // The other line gives the payment up and is matched again below.
          this.db
            .update(splits)
            .set({ paymentId: null, matchDoubt: false, updatedAt: now() })
            .where(eq(splits.id, holder.id))
            .run()
        }
        this.db
          .update(splits)
          .set({
            paymentId: decision.paymentId,
            purpose: payment.kind === "refund" ? "refund" : "subscription",
            categoryId: null,
            manual: true,
            matchDoubt: false,
            updatedAt: now(),
          })
          .where(eq(splits.id, splitId))
          .run()
        this.settleCharge(decision.paymentId, row.entry)
      }
      // A freed payment or line may now match something else; both sit
      // within a few days of this line (or of the line that gave the
      // payment up).
      this.matchAround(days)
    })
  }

  /**
   * The owner said this line is the payment's charge, so the bank's figure
   * becomes the payment's amount where the payment held a price: an
   * estimate next to a face value, or an older record written in the
   * merchant's currency (which then becomes the face value). A payment a
   * request was made from keeps what the request was based on.
   */
  private settleCharge(
    paymentId: string,
    entry: { amountMinor: number; currency: string } & Partial<{
      merchantMinor: number | null
      merchantCurrency: string | null
    }>
  ) {
    const p = this.db
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId))
      .get()
    if (!p) return
    const card = p.methodId
      ? this.db
          .select({ currency: paymentMethods.currency })
          .from(paymentMethods)
          .where(eq(paymentMethods.id, p.methodId))
          .get()?.currency
      : null
    const patch = settlePatch(p, card, entry)
    if (!patch) return
    try {
      this.ledger.updatePayment(p.id, patch)
    } catch (error) {
      // Requested from a payer, or a card in yet another currency: the
      // link stands and the payment stays as the owner wrote it.
      if (!(error instanceof ConflictError)) throw error
    }
  }

  /** Drops automatic payment links that no longer fit their payment. */
  /** Returns how many links it dropped. */
  private dropUnfitLinks(
    rows: MatchRow[],
    ownerRules?: Rule[],
    freedDays?: IsoDate[]
  ) {
    let dropped = 0
    let classifyLine: ((line: MatchRow["entry"]) => Classification) | null =
      null
    const methodAccount = new Map(
      this.ledger.listMethods().map((m) => [m.id, m.accountId])
    )
    // Only the payments these lines point at, not the whole ledger.
    const linked = [
      ...new Set(
        rows.flatMap((r) =>
          r.split.paymentId && !r.split.manual ? [r.split.paymentId] : []
        )
      ),
    ]
    const ledgerById = new Map<string, typeof payments.$inferSelect>()
    for (let i = 0; i < linked.length; i += 500)
      for (const p of this.db
        .select()
        .from(payments)
        .where(inArray(payments.id, linked.slice(i, i + 500)))
        .all())
        ledgerById.set(p.id, p)
    for (const r of rows) {
      if (!r.split.paymentId || r.split.manual) continue
      const p = ledgerById.get(r.split.paymentId)
      // The rule the candidates and the owner's links follow.
      const fits =
        !!p &&
        p.status === "paid" &&
        !p.duplicateOfId &&
        !p.fromBalance &&
        couldBe(p, r.entry, methodAccount)
      if (!fits) {
        dropped += 1
        freedDays?.push(r.entry.occurredOn)
        this.db
          .update(splits)
          .set({ paymentId: null, matchDoubt: false, updatedAt: now() })
          .where(eq(splits.id, r.split.id))
          .run()
        r.split.paymentId = null
        classifyLine ??= compileClassifier(
          ownerRules ?? this.classificationRules()
        )
        const c = classifyLine(r.entry)
        this.db
          .update(splits)
          .set({
            purpose: c.purpose,
            categoryId: c.categoryId,
            partyId: c.partyId,
            ruleId: c.ruleId,
          })
          .where(eq(splits.id, r.split.id))
          .run()
        Object.assign(r.split, {
          purpose: c.purpose,
          categoryId: c.categoryId,
          ruleId: c.ruleId,
        })
      }
    }
    return dropped
  }

  private paymentsById(ids: string[]) {
    const out: (typeof payments.$inferSelect)[] = []
    for (let i = 0; i < ids.length; i += 500)
      out.push(
        ...this.db
          .select()
          .from(payments)
          .where(inArray(payments.id, ids.slice(i, i + 500)))
          .all()
      )
    return out
  }

  /** Paid ledger payments no statement line is linked to yet. */
  /**
   * Posted automatic lines within PAYMENT_WINDOW_DAYS of a payment of their
   * amount (or merchant amount). Few distinct (amount, day) pairs: an
   * indexed query each; many (a large ledger): one pass over the lines of
   * the span, checked against the payments by binary search.
   */
  private linesNearPayments(
    pending: { paidOn: string; amountMinor: number }[]
  ): MatchRow[] {
    if (!pending.length) return []
    const daysOf = new Map<number, string[]>()
    for (const p of pending) {
      const days = daysOf.get(p.amountMinor)
      if (days) days.push(p.paidOn)
      else daysOf.set(p.amountMinor, [p.paidOn])
    }
    let pairs = 0
    for (const [amount, days] of daysOf) {
      const unique = [...new Set(days)].sort()
      daysOf.set(amount, unique)
      pairs += unique.length
    }
    const sqlite = this.db.$client
    const lines = `from splits s join entries e on e.id = s.entry_id
      where e.state = 'posted' and s.manual = 0 and e.occurred_on between ? and ?`
    const ids = new Set<string>()
    if (pairs <= 256) {
      const near = sqlite
        .prepare(
          `select s.id ${lines} and (abs(e.amount_minor) = ? or abs(e.merchant_minor) = ?)`
        )
        .pluck()
      for (const [amount, days] of daysOf)
        for (const day of days)
          for (const id of near.all(
            addDays(day, -PAYMENT_WINDOW_DAYS),
            addDays(day, PAYMENT_WINDOW_DAYS),
            amount,
            amount
          ) as string[])
            ids.add(id)
    } else {
      let first = "9999-12-31"
      let last = "0000-01-01"
      for (const days of daysOf.values()) {
        if (days[0] < first) first = days[0]
        if (days.at(-1)! > last) last = days.at(-1)!
      }
      // A payment of this amount within the window of a line's day.
      const shifted = new Map<string, [string, string]>()
      const fits = (amount: number | null, on: string) => {
        const days = amount === null ? undefined : daysOf.get(amount)
        if (!days) return false
        let window = shifted.get(on)
        if (!window) {
          window = [
            addDays(on, -PAYMENT_WINDOW_DAYS),
            addDays(on, PAYMENT_WINDOW_DAYS),
          ]
          shifted.set(on, window)
        }
        let lo = 0
        let hi = days.length
        while (lo < hi) {
          const mid = (lo + hi) >> 1
          if (days[mid] < window[0]) lo = mid + 1
          else hi = mid
        }
        return lo < days.length && days[lo] <= window[1]
      }
      const scan = sqlite.prepare(
        `select s.id as id, e.occurred_on as day, abs(e.amount_minor) as amount,
          abs(e.merchant_minor) as merchant ${lines}`
      )
      for (const row of scan.iterate(
        addDays(first, -PAYMENT_WINDOW_DAYS),
        addDays(last, PAYMENT_WINDOW_DAYS)
      ) as Iterable<{
        id: string
        day: string
        amount: number
        merchant: number | null
      }>)
        if (fits(row.amount, row.day) || fits(row.merchant, row.day))
          ids.add(row.id)
    }
    const all = [...ids]
    const rows: MatchRow[] = []
    for (let i = 0; i < all.length; i += 500)
      rows.push(
        ...this.db
          .select({ split: splits, entry: ENTRY_COLS })
          .from(splits)
          .innerJoin(entries, eq(entries.id, splits.entryId))
          .where(inArray(splits.id, all.slice(i, i + 500)))
          .all()
      )
    return rows
  }

  /** Paid payments no line is linked to, all or those paid in the ranges. */
  private unlinkedPayments(ranges?: [IsoDate, IsoDate][] | null) {
    const methodAccount = new Map(
      this.ledger.listMethods().map((m) => [m.id, m.accountId])
    )
    return this.db
      .select({
        id: payments.id,
        kind: payments.kind,
        paidOn: payments.paidOn,
        amountMinor: payments.amountMinor,
        currency: payments.currency,
        faceAmountMinor: payments.faceAmountMinor,
        faceCurrency: payments.faceCurrency,
        methodId: payments.methodId,
      })
      .from(payments)
      .where(
        and(
          eq(payments.status, "paid"),
          isNull(payments.duplicateOfId),
          eq(payments.fromBalance, false),
          // No line linked to it yet (the partial payment index).
          sql`not exists (select 1 from ${splits} where ${splits.paymentId} = ${payments.id})`,
          ranges
            ? or(
                ...ranges.map(([from, to]) =>
                  between(payments.paidOn, from, to)
                )
              )
            : undefined
        )
      )
      .orderBy(asc(sql`${payments}.rowid`))
      .all()
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        paidOn: p.paidOn,
        amountMinor: p.amountMinor,
        currency: p.currency,
        faceAmountMinor: p.faceAmountMinor,
        faceCurrency: p.faceCurrency,
        methodId: p.methodId,
        methodAccountId: p.methodId
          ? (methodAccount.get(p.methodId) ?? null)
          : null,
      }))
  }

  /**
   * Payments held by a line only through a guess on its price or merchant
   * amount (not the owner's word): a line charging exactly the payment's
   * amount may take them, and the guessed line is let go.
   */
  private guessHeldPayments() {
    const methodAccount = new Map(
      this.ledger.listMethods().map((m) => [m.id, m.accountId])
    )
    const rows = this.db
      .select({ split: splits, entry: ENTRY_COLS, payment: payments })
      .from(splits)
      .innerJoin(entries, eq(entries.id, splits.entryId))
      .innerJoin(payments, eq(payments.id, splits.paymentId))
      .where(and(eq(splits.matchDoubt, true), eq(splits.manual, false)))
      .all()
    return rows
      .filter(
        (r) =>
          r.payment.status === "paid" &&
          !r.payment.duplicateOfId &&
          !r.payment.fromBalance &&
          // A guess on the price, or a line that took the payment only
          // because no other charge of that amount was there yet.
          (paymentFitsLine(r.payment, r.entry) !== "amount" ||
            vagueService({ ...r.split, categoryId: "cat-services" }, r.entry))
      )
      .map(({ split, entry, payment: p }) => ({
        id: p.id,
        kind: p.kind,
        paidOn: p.paidOn,
        amountMinor: p.amountMinor,
        currency: p.currency,
        faceAmountMinor: p.faceAmountMinor,
        faceCurrency: p.faceCurrency,
        methodId: p.methodId,
        methodAccountId: p.methodId
          ? (methodAccount.get(p.methodId) ?? null)
          : null,
        heldBy: split.id as string | undefined,
        heldOn: entry.occurredOn,
        weak: true,
      }))
  }

  /**
   * Links lines to payments of the same amount within a few days: charges
   * to payments, credits to ledger refunds. Writes the links.
   */
  private linkPaymentLines(
    open: MatchRow[],
    ledgerPayments: (ReturnType<SpendingStore["unlinkedPayments"]>[number] & {
      heldBy?: string
      weak?: boolean
    })[],
    pairedNow: Set<string>,
    ownerRules?: Rule[],
    rivals: MatchRow[] = []
  ) {
    const bankOnly = this.bankOnlyCategory()
    let classifyLine: ((line: MatchRow["entry"]) => Classification) | null =
      null
    const heldBy = new Map(
      ledgerPayments.flatMap((p) => (p.heldBy ? [[p.id, p.heldBy]] : []))
    )
    // A guess-held payment taken by an exact line lets its old line go,
    // which is then explained afresh.
    const releasedDays: IsoDate[] = []
    const release = (paymentId: string, takenBy: string) => {
      const held = heldBy.get(paymentId)
      if (!held || held === takenBy) return
      const old = this.db
        .select({ split: splits, entry: ENTRY_COLS })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        .where(eq(splits.id, held))
        .get()
      if (!old || old.split.paymentId !== paymentId) return
      classifyLine ??= compileClassifier(
        ownerRules ?? this.classificationRules()
      )
      const c = classifyLine(old.entry)
      const res = this.db
        .update(splits)
        .set({
          paymentId: null,
          matchDoubt: false,
          purpose: c.purpose,
          categoryId: c.categoryId,
          partyId: c.partyId,
          ruleId: c.ruleId,
          updatedAt: now(),
        })
        // Only while it still holds this payment: earlier in this pass it
        // may have taken an exact one of its own.
        .where(and(eq(splits.id, held), eq(splits.paymentId, paymentId)))
        .run()
      if (res.changes > 0) releasedDays.push(old.entry.occurredOn)
    }
    // One order for the full and the scoped pass, so ties resolve the same.
    open = [...open].sort(
      (a, b) =>
        a.entry.occurredOn.localeCompare(b.entry.occurredOn) ||
        a.split.id.localeCompare(b.split.id)
    )
    // Only digital purchases, unexplained lines, or lines a rule called a
    // subscription can be one: a grocery bill of the same amount cannot.
    // One filed under a code that says nothing takes a payment of exactly
    // its amount, as a guess.
    // A line held only by a guess on the price gives way to a payment of
    // exactly its amount (the owner's own links never do).
    const allRows = rivals.length ? [...open, ...rivals] : open
    const guessed = new Map(
      this.paymentsById(
        allRows
          .filter(
            (r) => r.split.paymentId && r.split.matchDoubt && !r.split.manual
          )
          .map((r) => r.split.paymentId!)
      ).map((p) => [p.id, p])
    )
    const weak = (r: MatchRow) => {
      const held = r.split.paymentId ? guessed.get(r.split.paymentId) : null
      return !!held && paymentFitsLine(held, r.entry) !== "amount"
    }
    const eligible = (r: MatchRow) =>
      (!r.split.paymentId || weak(r)) &&
      !r.split.transferGroup &&
      !pairedNow.has(r.split.id) &&
      (r.split.purpose === "subscription" ||
        ((r.split.purpose === "spend" ||
          r.split.purpose === "refund" ||
          r.split.purpose === "income") &&
          // Digital purchases, or lines nothing has explained yet.
          (r.split.categoryId === null
            ? !labelRulesOutSubscription(r.entry)
            : SUBSCRIPTION_LIKE.has(r.split.categoryId) ||
              // A label alone that fits a subscription (cinema, courses)
              // does not rule one out; a groceries label does.
              (LABEL_FITS_SUBSCRIPTION.has(r.split.categoryId) &&
                bankOnly(r)) ||
              vagueService(r.split, r.entry))))
    const line = (r: MatchRow) => ({
      id: r.split.id,
      accountId: r.entry.accountId,
      occurredOn: r.entry.occurredOn,
      amountMinor: r.entry.amountMinor,
      currency: r.entry.currency,
      merchantMinor: r.entry.merchantMinor,
      merchantCurrency: r.entry.merchantCurrency,
      methodId: r.entry.methodId,
      weak: weak(r),
      vague: vagueService(r.split, r.entry),
    })
    const bySplit = new Map(open.map((r) => [r.split.id, r]))
    const byPayment = new Map(ledgerPayments.map((p) => [p.id, p]))
    const cardCurrency = new Map(
      this.ledger.listMethods().map((m) => [m.id, m.currency])
    )
    const openIds = new Set(open.map((r) => r.split.id))
    const borderRivals = rivals.filter((r) => !openIds.has(r.split.id))
    const rank = { amount: 0, merchant: 1, price: 2 } as const
    type MatchLine = ReturnType<typeof line>
    const hasBorderRival = (
      paymentId: string,
      matchedLine: MatchLine,
      rivalLines: MatchLine[]
    ) => {
      if (!rivalLines.length) return false
      const p = byPayment.get(paymentId)
      if (!p) return false
      const by = paymentFitsLine(p, matchedLine)
      if (!by) return false
      for (const other of rivalLines) {
        if (other.vague && !matchedLine.vague) continue
        if (
          Math.abs(diffDays(p.paidOn, other.occurredOn)) > PAYMENT_WINDOW_DAYS
        )
          continue
        if (p.methodAccountId !== null && p.methodAccountId !== other.accountId)
          continue
        if (p.methodId && other.methodId && p.methodId !== other.methodId)
          continue
        const fit = paymentFitsLine(p, other)
        if (fit !== null && rank[fit] <= rank[by]) return true
      }
      return false
    }
    const charges = open
      .filter((r) => r.entry.amountMinor < 0 && eligible(r))
      .map(line)
    const chargeById = new Map(charges.map((l) => [l.id, l]))
    const chargeRivals = borderRivals
      .filter((r) => r.entry.amountMinor < 0 && eligible(r))
      .map(line)
    const matched = matchPayments(
      charges,
      ledgerPayments.filter((p) => p.kind !== "refund")
    )
    // A record written in the merchant's currency on a card charged in the
    // line's (or not yet set): the link goes to the owner, whose confirmation writes the
    // bank's figure into it. Matching itself never rewrites a payment, so
    // undoing the import leaves the ledger as it was.
    const toSettle = (splitId: string, paymentId: string) => {
      const row = bySplit.get(splitId)
      const p = byPayment.get(paymentId)
      const card = p?.methodId ? cardCurrency.get(p.methodId) : undefined
      return (
        !!row &&
        !!p?.methodId &&
        // A card in the line's currency, or one whose currency is not set.
        (card === null || card === row.entry.currency) &&
        p.currency !== row.entry.currency &&
        paymentFitsLine(p, row.entry) === "merchant"
      )
    }
    const displacedPayments = new Set<string>()
    const takenPayments = new Set<string>()
    for (const [splitId, paymentId, doubtful] of matched) {
      takenPayments.add(paymentId)
      const prevPaymentId = bySplit.get(splitId)?.split.paymentId
      if (prevPaymentId && prevPaymentId !== paymentId)
        displacedPayments.add(prevPaymentId)
      release(paymentId, splitId)
      this.db
        .update(splits)
        .set({
          purpose: "subscription",
          categoryId: null,
          shareOf: null,
          paymentId,
          matchDoubt:
            doubtful ||
            hasBorderRival(paymentId, chargeById.get(splitId)!, chargeRivals) ||
            toSettle(splitId, paymentId),
          updatedAt: now(),
        })
        .where(eq(splits.id, splitId))
        .run()
    }
    // Refunds of subscription charges: the bank's credit is the same money
    // as the ledger's refund, so it is linked and counted once.
    const creditLine = (r: MatchRow) => ({
      ...line(r),
      amountMinor: -r.entry.amountMinor,
      merchantMinor: r.entry.merchantMinor
        ? -Math.abs(r.entry.merchantMinor)
        : null,
    })
    const credits = open
      .filter((r) => r.entry.amountMinor > 0 && eligible(r))
      .map(creditLine)
    const creditById = new Map(credits.map((l) => [l.id, l]))
    const creditRivals = borderRivals
      .filter((r) => r.entry.amountMinor > 0 && eligible(r))
      .map(creditLine)
    const refunds = matchPayments(
      credits,
      ledgerPayments.filter((p) => p.kind === "refund")
    )
    for (const [splitId, paymentId, doubtful] of refunds) {
      takenPayments.add(paymentId)
      const prevPaymentId = bySplit.get(splitId)?.split.paymentId
      if (prevPaymentId && prevPaymentId !== paymentId)
        displacedPayments.add(prevPaymentId)
      release(paymentId, splitId)
      this.db
        .update(splits)
        .set({
          purpose: "refund",
          categoryId: null,
          shareOf: null,
          paymentId,
          matchDoubt:
            doubtful ||
            hasBorderRival(paymentId, creditById.get(splitId)!, creditRivals) ||
            toSettle(splitId, paymentId),
          updatedAt: now(),
        })
        .where(eq(splits.id, splitId))
        .run()
    }
    // When an exact payment steals a guess-held split and the displaced
    // guess-held payment wasn't re-matched in this pass (e.g. its only other
    // candidate is another guess), surface its day so the caller can re-match.
    for (const oldPaymentId of displacedPayments) {
      if (takenPayments.has(oldPaymentId)) continue
      const displaced = guessed.get(oldPaymentId)
      if (displaced) releasedDays.push(displaced.paidOn)
    }
    return { matched, refunds, releasedDays }
  }

  /** An operation entered by hand (cash, a missing statement). */
  addEntry(input: z.output<typeof manualEntryInput>): Entry {
    return this.ledger.transaction(() => {
      const { account, linkedCard } = this.entryAccount(
        input.accountId,
        input.methodId
      )
      if (input.currency && input.currency !== account.currency)
        throw new ConflictError(
          `The account is in ${account.currency} now: check the amount`
        )
      if (input.merchantCurrency === account.currency)
        throw new ConflictError(
          `The account is in ${account.currency}: enter the amount alone`
        )
      if (input.budgetId && input.offBudget)
        throw new ConflictError(
          "A charge left out of budgets cannot count toward one"
        )
      if (input.budgetId && input.reimburseById)
        throw new ConflictError(
          "A charge someone pays back counts toward no budget"
        )
      if (
        input.budgetId &&
        !this.ledger.listBudgets().some((b) => b.id === input.budgetId)
      )
        throw new NotFoundError("Budget not found")
      const id = randomUUID()
      this.db
        .insert(entries)
        .values({
          id,
          accountId: account.id,
          occurredOn: input.occurredOn,
          amountMinor: input.amountMinor,
          currency: account.currency,
          merchantMinor: input.merchantMinor
            ? Math.sign(input.amountMinor) * input.merchantMinor
            : null,
          merchantCurrency: input.merchantCurrency ?? null,
          methodId: input.methodId ?? null,
          description: input.description,
          note: input.note ?? null,
          fingerprint: `manual:${id}`,
          budgetId: input.budgetId ?? null,
          offBudget: input.offBudget ?? false,
        })
        .run()
      const income = input.amountMinor > 0
      this.db
        .insert(splits)
        .values({
          id: randomUUID(),
          entryId: id,
          amountMinor: input.amountMinor,
          purpose: input.purpose ?? (income ? "income" : "spend"),
          categoryId: input.categoryId ?? null,
          partyId: input.partyId ?? null,
          reimburseById: input.reimburseById ?? null,
          manual: true,
        })
        .run()
      // Binding a card to an account for the first time can invalidate
      // earlier matches anywhere in the ledger, so run a full pass once.
      if (linkedCard) this.match()
      else this.matchAround([input.occurredOn])
      return this.listEntries({
        from: input.occurredOn,
        to: input.occurredOn,
      }).find((e) => e.id === id)!
    })
  }

  /**
   * The account a hand-added line lands in. A card draws on one account in
   * its own currency: the one it is linked to, the one named (which it is
   * then linked to), or one made for it on first use.
   */
  private entryAccount(accountId?: string, methodId?: string | null) {
    const byId = (id: string) => {
      const found = this.db
        .select()
        .from(moneyAccounts)
        .where(eq(moneyAccounts.id, id))
        .get()
      if (!found) throw new NotFoundError("Account not found")
      return found
    }
    if (!methodId) return { account: byId(accountId!), linkedCard: false }
    const method = this.db
      .select()
      .from(paymentMethods)
      .where(eq(paymentMethods.id, methodId))
      .get()
    if (!method) throw new NotFoundError("Payment method not found")
    if (method.accountId) {
      if (accountId && accountId !== method.accountId)
        throw new ConflictError("This card draws on another account")
      return { account: byId(method.accountId), linkedCard: false }
    }
    let account
    if (accountId) {
      account = byId(accountId)
      if (method.currency && method.currency !== account.currency)
        throw new ConflictError(
          `This card is charged in ${method.currency}, the account is in ${account.currency}`
        )
    } else {
      // An account that already answers to the card's ending (from its
      // statement) is the one it draws on, when the currency agrees.
      const ending = method.last4 ? `*${method.last4}` : null
      const answering = ending
        ? this.listAccountMeta().filter(
            (a) => !a.archivedAt && a.identifiers.includes(ending)
          )
        : []
      if (
        answering.length === 1 &&
        (!method.currency || method.currency === answering[0].currency)
      )
        account = byId(answering[0].id)
      else {
        if (!method.currency)
          throw new ConflictError("Set the card's currency first")
        const id = this.createAccount({
          name: method.label,
          kind: ACCOUNT_KIND_OF_METHOD[method.kind],
          institution: method.institution,
          currency: method.currency,
          identifiers: [],
        }).id
        // Its statement finds it by the card's ending, unless another
        // account (archived ones too) answers to it; set directly, so no
        // other card with the same ending is tied to it on the way.
        if (
          ending &&
          !this.listAccountMeta().some((a) => a.identifiers.includes(ending))
        )
          this.db
            .update(moneyAccounts)
            .set({ identifiers: [ending] })
            .where(eq(moneyAccounts.id, id))
            .run()
        account = byId(id)
      }
    }
    this.db
      .update(paymentMethods)
      .set({
        accountId: account.id,
        currency: account.currency,
        updatedAt: now(),
      })
      .where(eq(paymentMethods.id, method.id))
      .run()
    return { account, linkedCard: true }
  }

  private cardVersion(): string | null {
    const sqlite = this.db.$client
    if (!this.cardWatch) {
      if (sqlite.inTransaction) return null
      sqlite.exec(
        [
          "create temp table if not exists card_revision (n integer not null);",
          "insert into card_revision select 0 where not exists (select 1 from card_revision);",
          // Edits that cannot move a card's money (a note, a category, a
          // payee) leave the aggregates alone.
          ...Object.entries({
            entries: "amount_minor, currency, method_id, state, occurred_on",
            splits: "amount_minor, purpose, payment_id, entry_id",
          }).flatMap(([table, columns]) =>
            ["insert", "update", "delete"].map(
              (op) =>
                `create temp trigger if not exists card_revision_${table}_${op} after ${op === "update" ? `update of ${columns}` : op} on main.${table}${
                  // Saving a value unchanged (a form sends every field)
                  // is not a change.
                  op === "update"
                    ? ` when ${columns
                        .split(", ")
                        .map((c) => `old.${c} is not new.${c}`)
                        .join(" or ")}`
                    : ""
                } begin update card_revision set n = n + 1; end;`
            )
          ),
        ].join("\n")
      )
      this.cardWatch = sqlite
        .prepare("select n from temp.card_revision")
        .pluck()
    }
    return `${this.cardWatch.get() as number}|${this.readDataVersion()}`
  }

  /**
   * What card totals read from the statement side: the posted lines paid
   * with a card, and the payments those lines already count. Kept until a
   * line or split changes (temporary triggers on this connection) or
   * another process writes the file (`data_version`).
   */
  cardFacts(): { lines: CardLines[]; explained: Set<string> } {
    const key = this.cardVersion()
    if (key === null) {
      return {
        lines: this.cardLines(),
        explained: this.paymentsExplainedOnCard(),
      }
    }
    if (this.cardCache?.key === key) return this.cardCache
    const facts = {
      lines: this.cardLines(),
      explained: this.paymentsExplainedOnCard(),
    }
    if (!this.db.$client.inTransaction) this.cardCache = { key, ...facts }
    return facts
  }
  private cardWatch: import("better-sqlite3").Statement | null = null
  private cardCache: {
    key: string
    lines: CardLines[]
    explained: Set<string>
  } | null = null

  /**
   * Posted lines paid with a card, per card, currency and day: what was
   * spent (charges, fees, subscriptions) less what came back (refunds).
   * Transfers, income and paybacks are not spending.
   */
  private cardLines(): CardLines[] {
    return this.db.$client
      .prepare(
        `select e.method_id as methodId, e.currency as currency,
          e.occurred_on as day, total(s.amount_minor) as minor,
          count(distinct e.id) as count
        from entries e join splits s on s.entry_id = e.id
        where e.method_id is not null and e.state = 'posted'
          and s.purpose in ('spend', 'subscription', 'fee', 'refund')
        group by e.method_id, e.currency, e.occurred_on`
      )
      .all() as CardLines[]
  }

  /**
   * Payments a posted line paid with a card already counts: the bank's line
   * says which card the money left, so the payment adds nothing more to
   * any card. A payment whose line names no card still counts on its own.
   */
  private paymentsExplainedOnCard(): Set<string> {
    return new Set(
      this.db.$client
        .prepare(
          `select distinct s.payment_id from splits s
            join entries e on e.id = s.entry_id
          where s.payment_id is not null and e.state = 'posted'
            and e.method_id is not null
            and s.purpose in ('spend', 'subscription', 'fee', 'refund')`
        )
        .pluck()
        .all() as string[]
    )
  }

  /** Only operations entered by hand can be deleted; statement lines come back on re-import. */
  deleteEntry(id: string) {
    return this.ledger.transaction(() => {
      const entry = this.db
        .select({
          id: entries.id,
          occurredOn: entries.occurredOn,
          fingerprint: entries.fingerprint,
        })
        .from(entries)
        .where(eq(entries.id, id))
        .get()
      if (!entry) throw new NotFoundError("Entry not found")
      if (!entry.fingerprint.startsWith("manual:"))
        throw new ConflictError(
          "Statement lines cannot be deleted; undo their import instead"
        )
      const claimed = this.ledger.claimedSplitIds()
      if (
        this.db
          .select({ id: splits.id })
          .from(splits)
          .where(eq(splits.entryId, id))
          .all()
          .some((r) => claimed.has(r.id))
      ) {
        throw new ConflictError("The operation is part of a payback request")
      }
      this.db.delete(entries).where(eq(entries.id, id)).run()
      // Its transfer partner, if any, is free to pair again.
      this.matchAround([entry.occurredOn])
    })
  }

  /** Posted lines in [from, to) that still need a category (for the navigation badge). */
  unclassifiedBetween(from: IsoDate, to: IsoDate): number {
    return (
      this.db
        .select({ c: sql<number>`count(*)` })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        .where(
          and(
            gte(entries.occurredOn, from),
            sql`${entries.occurredOn} < ${to}`,
            sql`${entries.state} = 'posted'`,
            // Literal predicate matching the partial index `splits_unsorted_idx`.
            sql`${splits.purpose} in ('spend', 'income') and ${splits.categoryId} is null and ${splits.paymentId} is null and ${splits.transferGroup} is null`
          )
        )
        .get()?.c ?? 0
    )
  }

  /** Short descriptions of statement splits, for payback requests. */
  describeSplits(
    ids: string[],
    opts?: { includePublicTitle?: boolean; forDocument?: boolean }
  ) {
    if (!ids.length) return []
    const forDocument = opts?.forDocument === true
    const includePublicTitle = opts?.includePublicTitle !== false
    const accounts = forDocument
      ? null
      : new Map(
          this.db
            .select({ id: moneyAccounts.id, name: moneyAccounts.name })
            .from(moneyAccounts)
            .all()
            .map((a) => [a.id, a.name])
        )
    // In batches: SQLite caps the number of bound values per statement.
    const unique = [...new Set(ids)]
    const rows: {
      splitId: string
      amountMinor: number
      categoryId: string | null
      accountId: string
      occurredOn: string
      currency: string
      payee: string | null
      counterparty: string | null
      description: string
      mcc: string | null
    }[] = []
    for (let i = 0; i < unique.length; i += 500)
      rows.push(
        ...this.db
          .select({
            splitId: splits.id,
            amountMinor: splits.amountMinor,
            categoryId: splits.categoryId,
            accountId: entries.accountId,
            occurredOn: entries.occurredOn,
            currency: entries.currency,
            payee: entries.payee,
            counterparty: entries.counterparty,
            description: entries.description,
            mcc: entries.mcc,
          })
          .from(splits)
          .innerJoin(entries, eq(entries.id, splits.entryId))
          .where(inArray(splits.id, unique.slice(i, i + 500)))
          .all()
      )
    return rows.map((r) => ({
      splitId: r.splitId,
      description: forDocument ? "" : entryTitle(r),
      // For people outside: the owner's name for it or the merchant line,
      // never the counterparty, which can carry a bank transfer comment.
      ...(includePublicTitle
        ? {
            publicTitle: r.payee ?? cleanDescription(r.description, r.mcc),
          }
        : {}),
      occurredOn: r.occurredOn,
      amountMinor: r.amountMinor,
      currency: r.currency,
      categoryId: r.categoryId,
      account: accounts?.get(r.accountId) ?? null,
    }))
  }

  /* ------------------------------ Summary ------------------------------- */

  /**
   * Totals for a month, a year or all time. The chart shows the twelve
   * months up to the period's end (or every month for all time); the
   * operations list covers the period.
   */
  /** The months a view covers: [first, end) and the month it ends with. */
  period(
    month: string,
    range: "month" | "year" | "all",
    today: IsoDate,
    known?: ReturnType<SpendingStore["bounds"]>
  ) {
    const anchor = `${month}-01` as IsoDate
    if (range === "all") {
      const { first, last } = known ?? this.bounds(today)
      const end = `${monthKey(addMonths(`${last}-01`, 1))}-01` as IsoDate
      return { first: `${first}-01` as IsoDate, end, lastMonth: last }
    }
    const first = (
      range === "month" ? anchor : `${month.slice(0, 4)}-01-01`
    ) as IsoDate
    const end = (
      range === "month"
        ? monthKey(addMonths(anchor, 1)) + "-01"
        : `${Number(month.slice(0, 4)) + 1}-01-01`
    ) as IsoDate
    return { first, end, lastMonth: monthKey(addMonths(end, -1)) }
  }

  /**
   * The months there is anything to show: from the first statement line,
   * counted ledger payment or month a budget ran to the last, always
   * including the current month. A budget whose month starts late shows
   * days of the next calendar month, so its own month must be reachable
   * even when nothing else happened in it.
   * Future-dated records stretch it forward, at most a year: further out is
   * almost surely a mistyped date, and all time would add up every month in
   * between. Importing older statements stretches it back.
   */
  private boundsCache: {
    key: string
    value: { first: string; last: string; current: string }
  } | null = null

  bounds(today: IsoDate) {
    const rev = this.boundsVersion()
    const cacheKey = rev !== null ? `${rev}|${today}` : null
    if (cacheKey !== null && this.boundsCache?.key === cacheKey)
      return { ...this.boundsCache.value }
    // Statement lines can run to many thousands: their edge comes straight
    // from the date index. Ledger payments are few enough to scan.
    const edge = (order: typeof asc) =>
      [
        this.db
          .select({ on: entries.occurredOn })
          .from(entries)
          .orderBy(order(entries.occurredOn))
          .limit(1)
          .get()?.on,
        // Only payments the totals count (see countsTowardTotals).
        this.db
          .select({ on: payments.paidOn })
          .from(payments)
          .where(
            and(
              eq(payments.status, "paid"),
              isNull(payments.duplicateOfId),
              eq(payments.fromBalance, false)
            )
          )
          .orderBy(order(payments.paidOn))
          .limit(1)
          .get()?.on,
      ].flatMap((on) => (on ? [on.slice(0, 7)] : []))
    const current = monthKey(today)
    const horizon = monthKey(addMonths(`${current}-01`, 12))
    // Only a budget that ran: one called off before it started adds no month.
    const budgetMonths = this.ledger.listBudgets().flatMap((b) => {
      const first = firstMonth(b)
      return first ? [first] : []
    })
    const last = [current, ...edge(desc)].sort().at(-1) ?? current
    const first = [current, ...edge(asc), ...budgetMonths].sort()[0] ?? current
    const value = {
      first: first > FIRST_LEDGER_MONTH ? first : FIRST_LEDGER_MONTH,
      last: last < horizon ? last : horizon,
      current,
    }
    if (cacheKey !== null && !this.db.$client.inTransaction)
      this.boundsCache = { key: cacheKey, value }
    return { ...value }
  }

  /**
   * Months whose totals may have changed since they were computed. SQLite
   * triggers on this connection note the month of every line, split and
   * payment that is written, whatever code wrote it.
   */
  private watchChanges() {
    if (this.watching) return
    this.watching = true
    const month = (expr: string) => `substr(${expr}, 1, 7)`
    // Each month is noted once, however many rows a bulk write touches
    // (an import of a million lines notes a few dozen months). A plain
    // existence check, not INSERT OR IGNORE: a conflict clause on the
    // statement that fires a trigger would override one inside it.
    const note = (select: string) =>
      `insert into dirty_months select distinct m from (${select}) where m is not null and not exists (select 1 from dirty_months d where d.month = m);`
    const value = (expr: string) => note(`select ${month(expr)} as m`)
    const fromEntry = (id: string) =>
      note(
        `select ${month("occurred_on")} as m from main.entries where id = ${id}`
      )
    const fromPayment = (id: string) =>
      note(
        `select ${month("paid_on")} as m from main.payments where id = ${id}`
      )
    const entryCols = [
      "occurred_on",
      "state",
      "amount_minor",
      "currency",
      "description",
      "counterparty",
      "mcc",
      "payee",
      "account_id",
      "method_id",
      "merchant_minor",
      "merchant_currency",
      "occurred_at",
      "posted_on",
      "bank_category",
      "bank_ref",
      "cashback_minor",
      "note",
      "import_id",
      "repeat_days",
      "budget_id",
      "off_budget",
    ]
    const splitCols = [
      "entry_id",
      "amount_minor",
      "purpose",
      "category_id",
      "party_id",
      "transfer_group",
      "payment_id",
      "reimburse_by_id",
      "manual",
      "rule_id",
      "match_doubt",
      "share_of",
      "note",
    ]
    const paymentCols = [
      "paid_on",
      "amount_minor",
      "currency",
      "kind",
      "status",
      "duplicate_of_id",
      "from_balance",
    ]
    const changed = (cols: string[]) =>
      cols.map((c) => `old.${c} is not new.${c}`).join(" or ")
    this.db.$client.exec(`
      create temp table if not exists dirty_months (month text primary key);
      create temp trigger if not exists dues_budget_scope after update of scope on main.budgets
        when old.scope is not new.scope begin
        ${note("select substr(occurred_on,1,7) as m from main.entries where budget_id=new.id")} end;
      create temp trigger if not exists dues_entries_ins after insert on main.entries begin
        ${value("new.occurred_on")} end;
      create temp trigger if not exists dues_entries_upd after update of ${entryCols.join(", ")} on main.entries
        when ${changed(entryCols)} begin
        ${value("old.occurred_on")} ${value("new.occurred_on")}
        -- A line turning posted or pending changes which payments count as
        -- paid by the statement, in the payments' months too.
        ${note(`select ${month("p.paid_on")} as m from main.splits s join main.payments p on p.id = s.payment_id where s.entry_id = new.id and old.state is not new.state`)} end;
      create temp trigger if not exists dues_entries_del after delete on main.entries begin
        ${value("old.occurred_on")} end;
      create temp trigger if not exists dues_splits_ins after insert on main.splits begin
        ${fromEntry("new.entry_id")} ${fromPayment("new.payment_id")} end;
      create temp trigger if not exists dues_splits_upd after update of ${splitCols.join(", ")} on main.splits
        when ${changed(splitCols)} begin
        ${fromEntry("old.entry_id")} ${fromEntry("new.entry_id")}
        ${fromPayment("old.payment_id")} ${fromPayment("new.payment_id")} end;
      create temp trigger if not exists dues_splits_del after delete on main.splits begin
        ${fromEntry("old.entry_id")} ${fromPayment("old.payment_id")} end;
      create temp trigger if not exists dues_payments_ins after insert on main.payments begin
        ${value("new.paid_on")} end;
      create temp trigger if not exists dues_payments_upd after update of ${paymentCols.join(", ")} on main.payments
        when ${changed(paymentCols)} begin
        ${value("old.paid_on")} ${value("new.paid_on")} end;
      create temp trigger if not exists dues_payments_del after delete on main.payments begin
        ${value("old.paid_on")} end;
    `)
  }

  private watching = false
  private dataVersion = -1
  private drainDirtyStmt: import("better-sqlite3").Statement | null = null
  private monthStreamStmt: import("better-sqlite3").Statement | null = null
  /** Month totals per currency and rates version, computed once each. */
  private monthCache = new Map<string, Map<string, MonthFacts>>()
  private budgetCacheRev: string | null = null
  private budgetCache = new Map<string, BudgetMonth>()

  /**
   * Totals for the given months (ascending), from the cache where it is
   * still valid; only months written since are computed again, so a large
   * ledger costs what its changed months cost.
   */
  private monthTotals(
    months: string[],
    currency: string,
    ratesVersion: number,
    convert: Convert
  ) {
    this.watchChanges()
    // Another process (the CLI importing a statement) wrote to this file:
    // the triggers above only see this connection, so start over.
    const version = this.readDataVersion()
    if (version !== this.dataVersion) {
      if (this.dataVersion !== -1) this.monthCache.clear()
      this.dataVersion = version
    }
    this.drainDirtyStmt ??= this.db.$client.prepare(
      "delete from dirty_months returning month"
    )
    const dirty = new Set(
      (this.drainDirtyStmt.all() as { month: string | null }[]).map(
        (d) => d.month
      )
    )
    for (const cached of this.monthCache.values())
      for (const m of dirty) if (m) cached.delete(m)
    const key = `${currency}|${ratesVersion}`
    let cached = this.monthCache.get(key)
    if (cached) {
      // Most recently used last, so the oldest currency is dropped first.
      this.monthCache.delete(key)
      this.monthCache.set(key, cached)
    } else {
      // New rates: conversions made with the old ones are of no use.
      for (const k of this.monthCache.keys())
        if (!k.endsWith(`|${ratesVersion}`)) this.monthCache.delete(k)
      // Any currency may be asked for: keep the few in use.
      while (this.monthCache.size >= MONTH_CACHE_CURRENCIES)
        this.monthCache.delete(this.monthCache.keys().next().value!)
      cached = new Map()
      this.monthCache.set(key, cached)
    }
    // Read months move to the end, so the oldest-read go first below.
    for (const m of months) {
      const facts = cached.get(m)
      if (facts) {
        cached.delete(m)
        cached.set(m, facts)
      }
    }
    const missing = months.filter((m) => !cached.has(m))
    // Contiguous runs of missing months, each loaded with one range query.
    const runs: string[][] = []
    for (const m of missing) {
      const run = runs.at(-1)
      if (run && monthKey(addMonths(`${run.at(-1)}-01`, 1)) === m) run.push(m)
      else runs.push([m])
    }
    if (runs.length) {
      // Stream lightweight columns in exact `entries_order_idx` descending
      // order so multi-split entries stay contiguous and we never allocate
      // full `Entry` objects or run `entryTitle()` regexes for 250k+ rows.
      const everyday = new Set(
        this.ledger
          .listBudgets()
          .filter((b) => b.scope === "everyday")
          .map((b) => b.id)
      )
      this.monthStreamStmt ??= this.db.$client.prepare(
        `select e.id as id, e.budget_id as budgetId, e.occurred_on as occurredOn,
                e.amount_minor as amountMinor, e.currency as currency,
                e.description as description, e.mcc as mcc, e.payee as payee,
                s.amount_minor as splitAmount, s.purpose as purpose,
                s.category_id as categoryId, s.party_id as partyId,
                s.transfer_group as transferGroup, s.payment_id as paymentId,
                s.reimburse_by_id as reimburseById
           from entries e
           join splits s on s.entry_id = e.id
          where e.occurred_on >= ? and e.occurred_on < ? and e.state = 'posted'
          order by e.occurred_on desc, coalesce(e.occurred_at, '') desc, e.created_at desc, e.id desc`
      )
      type StreamRow = {
        budgetId: string | null
        id: string
        occurredOn: IsoDate
        amountMinor: number
        currency: string
        description: string
        mcc: string | null
        payee: string | null
        splitAmount: number
        purpose: Split["purpose"]
        categoryId: string | null
        partyId: string | null
        transferGroup: string | null
        paymentId: string | null
        reimburseById: string | null
      }
      for (const run of runs) {
        const from = `${run[0]}-01` as IsoDate
        const to = `${monthKey(addMonths(`${run.at(-1)}-01`, 1))}-01` as IsoDate
        const monthMap = new Map<string, SpendingTotals>()
        const missingByMonth = new Map<string, number>()
        const unsorted = new Map<string, number>()
        const largestIds = new Map<
          string,
          { id: string; valueMinor: number }[]
        >()
        const recurring = new Map<string, Map<string, RecurringPart>>()
        const seenAllocated = new Set<string>()
        const bucket = (m: string) => {
          let t = monthMap.get(m)
          if (!t) monthMap.set(m, (t = emptyTotals()))
          return t
        }
        const miss = (m: string) =>
          missingByMonth.set(m, (missingByMonth.get(m) ?? 0) + 1)

        // Per-entry accumulator across contiguous splits of the same entry.
        let curId = ""
        let curMonth = ""
        let curAmountMinor = 0
        let curCurrency = ""
        let curOccurredOn = "" as IsoDate
        let curUnclassified = false
        let curSpendOrSub = false
        const flushEntry = () => {
          if (!curId) return
          if (curUnclassified)
            unsorted.set(curMonth, (unsorted.get(curMonth) ?? 0) + 1)
          if (curAmountMinor < 0 && curSpendOrSub) {
            const valueMinor = convert(
              curAmountMinor,
              curCurrency,
              currency,
              curOccurredOn
            )
            if (valueMinor !== null) {
              let top = largestIds.get(curMonth)
              if (!top) {
                top = [{ id: curId, valueMinor }]
                largestIds.set(curMonth, top)
              } else if (
                top.length < 3 ||
                valueMinor < top[top.length - 1].valueMinor
              ) {
                top.push({ id: curId, valueMinor })
                top.sort((a, b) => a.valueMinor - b.valueMinor)
                if (top.length > 3) top.length = 3
              }
            }
          }
        }

        for (const row of this.monthStreamStmt.iterate(
          from,
          to
        ) as Iterable<StreamRow>) {
          const isFirstSplit = row.id !== curId
          if (isFirstSplit) {
            flushEntry()
            curId = row.id
            curMonth = row.occurredOn.slice(0, 7)
            curAmountMinor = row.amountMinor
            curCurrency = row.currency
            curOccurredOn = row.occurredOn
            curUnclassified = false
            curSpendOrSub = false
            // "Looks like subscriptions": only the entry's first split,
            // matching `recurringParts()` in shared/spending.ts.
            if (
              row.purpose === "spend" &&
              !row.paymentId &&
              row.amountMinor < 0 &&
              row.categoryId &&
              SUBSCRIPTION_LIKE.has(row.categoryId)
            ) {
              const name =
                row.payee?.trim().toLocaleLowerCase("ru") ??
                merchantKey(row.description)
              const rkey = `${row.currency}|${name}`
              let groups = recurring.get(curMonth)
              if (!groups) recurring.set(curMonth, (groups = new Map()))
              const part = groups.get(rkey)
              if (!part) {
                groups.set(rkey, {
                  count: 1,
                  totalMinor: -row.amountMinor,
                  firstOn: row.occurredOn,
                  firstId: row.id,
                  lastOn: row.occurredOn,
                  name: row.payee ?? cleanDescription(row.description, row.mcc),
                  currency: row.currency,
                  categoryId: row.categoryId,
                })
              } else {
                part.count += 1
                part.totalMinor -= row.amountMinor
                if (row.occurredOn > part.lastOn) {
                  part.lastOn = row.occurredOn
                  part.name =
                    row.payee ?? cleanDescription(row.description, row.mcc)
                  part.categoryId = row.categoryId
                }
                if (
                  row.occurredOn < part.firstOn ||
                  (row.occurredOn === part.firstOn && row.id < part.firstId)
                ) {
                  part.firstOn = row.occurredOn
                  part.firstId = row.id
                }
              }
            }
          }
          if (row.paymentId) seenAllocated.add(row.paymentId)
          if (
            !curUnclassified &&
            (row.purpose === "spend" || row.purpose === "income") &&
            !row.categoryId &&
            !row.paymentId &&
            !row.transferGroup
          )
            curUnclassified = true
          if (
            !curSpendOrSub &&
            (row.purpose === "spend" || row.purpose === "subscription")
          )
            curSpendOrSub = true
          if (
            row.purpose === "adjustment" ||
            (row.purpose === "transfer" && row.splitAmount >= 0)
          )
            continue
          const value = convert(
            row.splitAmount,
            row.currency,
            currency,
            row.occurredOn
          )
          if (value === null) {
            miss(curMonth)
            continue
          }
          const t = bucket(curMonth)
          const out = -value
          const category = row.categoryId ?? "uncategorized"
          const everydaySub =
            row.purpose === "subscription" &&
            !row.paymentId &&
            row.budgetId &&
            everyday.has(row.budgetId)
          switch (everydaySub ? "spend" : row.purpose) {
            case "spend":
            case "fee":
              t.everydayMinor += out
              t.byCategory[category] = (t.byCategory[category] ?? 0) + out
              if (row.reimburseById) t.reimbursableMinor += out
              break
            case "refund":
              if (row.paymentId) t.subscriptionsMinor += out
              else {
                t.everydayMinor += out
                t.byCategory[category] = (t.byCategory[category] ?? 0) + out
                if (row.reimburseById) t.reimbursableMinor += out
              }
              break
            case "subscription":
              t.subscriptionsMinor += out
              break
            case "income": {
              t.incomeMinor += value
              const partyKey = row.partyId ?? "none"
              t.incomeByParty[partyKey] =
                (t.incomeByParty[partyKey] ?? 0) + value
              t.incomeByCategory[category] =
                (t.incomeByCategory[category] ?? 0) + value
              const sourceKey = row.partyId
                ? `party:${row.partyId}`
                : `category:${category}`
              t.incomeBySource[sourceKey] =
                (t.incomeBySource[sourceKey] ?? 0) + value
              break
            }
            case "transfer":
              if (value < 0) t.transfersMinor += out
              break
            case "reimbursement":
              t.reimbursedMinor += value
              break
            case "receivable":
              t.lentMinor += out
              break
          }
        }
        flushEntry()

        // Only the run's payments, through the paid-day index. Payments
        // already matched to a posted entry inside [from, to) are already
        // in `seenAllocated`; only check SQL for the remaining ones (handles
        // cross-month links accurately without per-row EXISTS).
        const paid = this.db
          .select({
            id: payments.id,
            paidOn: payments.paidOn,
            amountMinor: payments.amountMinor,
            currency: payments.currency,
            kind: payments.kind,
          })
          .from(payments)
          .where(
            and(
              gte(payments.paidOn, from),
              sql`${payments.paidOn} < ${to}`,
              eq(payments.status, "paid"),
              isNull(payments.duplicateOfId),
              eq(payments.fromBalance, false)
            )
          )
          .all()
        const unseenPaymentIds = paid
          .filter((p) => !seenAllocated.has(p.id))
          .map((p) => p.id)
        for (let i = 0; i < unseenPaymentIds.length; i += 500) {
          for (const r of this.db
            .select({ paymentId: splits.paymentId })
            .from(splits)
            .innerJoin(entries, eq(entries.id, splits.entryId))
            .where(
              and(
                inArray(splits.paymentId, unseenPaymentIds.slice(i, i + 500)),
                eq(entries.state, "posted")
              )
            )
            .all()) {
            if (r.paymentId) seenAllocated.add(r.paymentId)
          }
        }
        for (const p of paid) {
          if (seenAllocated.has(p.id)) continue
          const pm = p.paidOn.slice(0, 7)
          const value = convert(p.amountMinor, p.currency, currency, p.paidOn)
          if (value === null) {
            miss(pm)
            continue
          }
          bucket(pm).subscriptionsMinor += p.kind === "refund" ? -value : value
        }

        // Hydrate full Entry objects (with `entryTitle()`) ONLY for the <=3
        // biggest winners per month.
        const biggestIds = new Set<string>()
        for (const top of largestIds.values())
          for (const item of top) biggestIds.add(item.id)
        const hydratedById = new Map<string, Entry>()
        if (biggestIds.size) {
          const idList = [...biggestIds]
          const entryRows: EntryRow[] = []
          for (let i = 0; i < idList.length; i += 500)
            entryRows.push(
              ...this.db
                .select(ENTRY_COLS)
                .from(entries)
                .where(inArray(entries.id, idList.slice(i, i + 500)))
                .all()
            )
          for (const e of this.hydrate(entryRows, this.splitsOf(idList)))
            hydratedById.set(e.id, e)
        }
        for (const m of run) {
          const topIds = largestIds.get(m) ?? []
          cached.set(m, {
            totals: monthMap.get(m) ?? emptyTotals(),
            missing: missingByMonth.get(m) ?? 0,
            counted: monthMap.has(m),
            unclassified: unsorted.get(m) ?? 0,
            biggest: topIds.flatMap(({ id, valueMinor }) => {
              const entry = hydratedById.get(id)
              return entry ? [{ entry, valueMinor }] : []
            }),
            recurring: recurring.get(m) ?? new Map(),
          })
        }
      }
    }
    const limit = Math.max(MONTH_CACHE_MONTHS, months.length)
    for (const m of cached.keys()) {
      if (cached.size <= limit) break
      cached.delete(m)
    }
    return cached
  }

  /**
   * Of these ledger payments, those a posted statement line paid. When
   * `paymentLines` is passed, also fills the line metadata needed by budget
   * attribution in the same batched join (eliminating a duplicate scan).
   */
  private allocatedAmong(
    ids: string[],
    paymentLines?: Map<string, PaymentLine>
  ): Set<string> {
    const allocated = new Set<string>()
    for (let i = 0; i < ids.length; i += 500)
      for (const row of this.db
        .select({
          paymentId: splits.paymentId,
          occurredOn: entries.occurredOn,
          currency: entries.currency,
          budgetId: entries.budgetId,
          offBudget: entries.offBudget,
          reimburseById: splits.reimburseById,
        })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        .where(
          and(
            inArray(splits.paymentId, ids.slice(i, i + 500)),
            eq(entries.state, "posted")
          )
        )
        .all()) {
        if (!row.paymentId) continue
        allocated.add(row.paymentId)
        paymentLines?.set(row.paymentId, {
          occurredOn: row.occurredOn,
          currency: row.currency,
          budgetId: row.budgetId,
          offBudget: row.offBudget,
          reimburseById: row.reimburseById,
        })
      }
    return allocated
  }

  /**
   * The ledger payments a month of budgets reads: those paid in the month,
   * those its lines and the bills its friends' shares pay are linked to,
   * and the charges any of them refunds. Not the whole ledger, so a month
   * costs the same whatever the length of the history.
   */
  private budgetPayments(
    from: IsoDate,
    to: IsoDate,
    lines: Entry[]
  ): Map<string, BudgetPayment> {
    const query = () =>
      this.db
        .select({
          id: payments.id,
          paidOn: payments.paidOn,
          amountMinor: payments.amountMinor,
          currency: payments.currency,
          kind: payments.kind,
          status: payments.status,
          duplicateOfId: payments.duplicateOfId,
          fromBalance: payments.fromBalance,
          refundOfId: payments.refundOfId,
          reimburseById: payments.reimburseById,
          budgetId: payments.budgetId,
          offBudget: payments.offBudget,
          title: ledgerServices.name,
        })
        .from(payments)
        .leftJoin(ledgerAccounts, eq(ledgerAccounts.id, payments.accountId))
        .leftJoin(
          ledgerServices,
          eq(ledgerServices.id, ledgerAccounts.serviceId)
        )
    const found = new Map<string, BudgetPayment>()
    const keep = (
      rows: (Omit<BudgetPayment, "title"> & { title: string | null })[]
    ) =>
      rows.map((r) => {
        const p = { ...r, title: r.title ?? "" }
        found.set(p.id, p)
        return p
      })
    // In the ledger's order: outside charges of one day keep it.
    keep(
      query()
        .where(and(gte(payments.paidOn, from), lte(payments.paidOn, to)))
        .orderBy(
          desc(payments.paidOn),
          desc(payments.createdAt),
          desc(payments.id)
        )
        .all()
    )
    const shares = lines.flatMap((e) =>
      e.splits.flatMap((x) => (x.shareOf ? [x.shareOf] : []))
    )
    const billPayments: string[] = []
    for (let i = 0; i < shares.length; i += 500)
      for (const r of this.db
        .select({ id: splits.paymentId })
        .from(splits)
        .where(inArray(splits.id, shares.slice(i, i + 500)))
        .all())
        if (r.id) billPayments.push(r.id)
    const load = (ids: string[]) => {
      const missing = [...new Set(ids)].filter((id) => !found.has(id))
      const loaded: BudgetPayment[] = []
      for (let i = 0; i < missing.length; i += 500)
        loaded.push(
          ...keep(
            query()
              .where(inArray(payments.id, missing.slice(i, i + 500)))
              .all()
          )
        )
      return loaded
    }
    load([
      ...lines.flatMap((e) =>
        e.splits.flatMap((x) => (x.paymentId ? [x.paymentId] : []))
      ),
      ...billPayments,
    ])
    // The charges refunds return, as far back as a month of budgets looks.
    let reached = [...found.values()]
    for (let hop = 0; hop < REFUND_HOPS && reached.length; hop++)
      reached = load(
        reached.flatMap((p) => (p.refundOfId ? [p.refundOfId] : []))
      )
    return found
  }

  /**
   * Undecided digital lines of these days that look like a renewal nobody
   * recorded (shared/probable-renewals.ts). The days around them are read
   * too: a charge competes for a subscription with those next to it,
   * whichever month is asked about.
   */
  private probableRenewals(
    from: IsoDate,
    to: IsoDate,
    read: Entry[],
    convert: Convert
  ): Map<string, ProbableRenewal> {
    // Most months have no such line: nothing more to read then.
    if (
      !read.some((e) =>
        e.splits.some(
          (s) =>
            s.purpose === "spend" &&
            !s.paymentId &&
            !s.manual &&
            (s.ruleId === null || s.ruleId === RESELLERS_RULE) &&
            s.categoryId !== null &&
            SUBSCRIPTION_LIKE.has(s.categoryId)
        )
      )
    )
      return new Map()
    const reach = RENEWAL_EARLY_DAYS + RENEWAL_LATE_DAYS
    const first = addDays(from, -reach)
    const last = addDays(to, reach)
    const charges = this.db
      .select({
        id: entries.id,
        accountId: entries.accountId,
        occurredOn: entries.occurredOn,
        amountMinor: sql<number>`-${entries.amountMinor}`,
        currency: entries.currency,
        methodId: entries.methodId,
      })
      .from(entries)
      .innerJoin(splits, eq(splits.entryId, entries.id))
      .where(
        and(
          between(entries.occurredOn, first, last),
          eq(entries.state, "posted"),
          sql`${entries.amountMinor} < 0`,
          isNull(entries.budgetId),
          eq(entries.offBudget, false),
          eq(splits.purpose, "spend"),
          inArray(splits.categoryId, [...SUBSCRIPTION_LIKE]),
          // A rule knows the merchant and the owner knows the line; the
          // built-in one for resellers only knows that it sells anything.
          or(isNull(splits.ruleId), eq(splits.ruleId, RESELLERS_RULE)),
          eq(splits.manual, false),
          isNull(splits.paymentId),
          isNull(splits.transferGroup),
          isNull(splits.reimburseById),
          eq(splits.amountMinor, entries.amountMinor)
        )
      )
      .all()
    const lines = this.withoutReturned(charges)
    if (lines.length === 0) return new Map()
    // Every period that ends near these lines, however long ago it was
    // paid, and what was paid since: a later period is the renewal. One
    // without dates of its own lasts its account's interval.
    const periodsFrom = addDays(first, -reach)
    const accounts = this.ledger.listAccounts()
    const days = { day: 1, week: 7, month: 31, year: 366 }
    const longest = Math.max(
      0,
      ...accounts.map((a) => a.intervalCount * days[a.intervalUnit])
    )
    const periods = this.db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.kind, "subscription"),
          eq(payments.status, "paid"),
          isNull(payments.duplicateOfId),
          lte(payments.paidOn, addDays(last, reach)),
          or(
            gte(payments.periodEnd, periodsFrom),
            gte(
              sql`coalesce(${payments.periodStart}, ${payments.paidOn})`,
              addDays(periodsFrom, -longest)
            )
          )
        )
      )
      .all() as Payment[]
    if (periods.length === 0) return new Map()
    // However long ago they were made.
    const refunds = this.db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.kind, "refund"),
          sql`${payments.refundOfId} is not null`
        )
      )
      .all() as Payment[]
    const cards = new Map(this.ledger.listMethods().map((m) => [m.id, m]))
    return probableRenewals({
      lines,
      accounts,
      payments: [...periods, ...refunds],
      card: (id) => cards.get(id),
      convert,
    })
  }

  /**
   * Charges less those the bank returned in full: the two cancel out where
   * they are. Each return answers for one charge (a retried payment leaves
   * the attempt that went through), and one that has its own explanation,
   * a friend's share or a recorded refund, answers for none.
   */
  private withoutReturned(charges: UnexplainedLine[]): UnexplainedLine[] {
    if (charges.length === 0) return charges
    const open = new Map<string, UnexplainedLine[]>()
    const byDay = [...charges].sort((a, b) =>
      a.occurredOn < b.occurredOn ? -1 : a.occurredOn > b.occurredOn ? 1 : 0
    )
    for (const c of byDay) {
      const key = `${c.accountId}|${c.amountMinor}`
      const same = open.get(key)
      if (same) same.push(c)
      else open.set(key, [c])
    }
    const credits = this.db
      .select({
        accountId: entries.accountId,
        occurredOn: entries.occurredOn,
        amountMinor: entries.amountMinor,
        bankCategory: entries.bankCategory,
      })
      .from(entries)
      .innerJoin(splits, eq(splits.entryId, entries.id))
      .where(
        and(
          between(
            entries.occurredOn,
            byDay[0].occurredOn,
            addDays(byDay.at(-1)!.occurredOn, RETURN_DAYS)
          ),
          eq(entries.state, "posted"),
          sql`${entries.amountMinor} > 0`,
          eq(splits.purpose, "refund"),
          eq(splits.amountMinor, entries.amountMinor),
          isNull(splits.shareOf),
          isNull(splits.paymentId),
          or(
            isNull(splits.categoryId),
            inArray(splits.categoryId, [...SUBSCRIPTION_LIKE])
          )
        )
      )
      .orderBy(asc(entries.occurredOn), asc(entries.id))
      .all()
    const returned = new Set<string>()
    for (const credit of credits) {
      if (labelRulesOutSubscription(credit)) continue
      const same = open.get(`${credit.accountId}|${credit.amountMinor}`)
      const at =
        same?.findIndex(
          (c) =>
            c.occurredOn <= credit.occurredOn &&
            diffDays(c.occurredOn, credit.occurredOn) <= RETURN_DAYS
        ) ?? -1
      if (at >= 0) returned.add(same!.splice(at, 1)[0].id)
    }
    return charges.filter((c) => !returned.has(c.id))
  }

  budgetPage(
    q: { month: string; budgetId: string; offset: number; limit: number },
    today: IsoDate,
    convert: Convert
  ) {
    const items: BudgetItem[] = []
    this.budgetMonth(q.month, today, convert, undefined, { ...q, items })
    const end = q.offset + q.limit
    return {
      items: items.slice(q.offset, end),
      next: end < items.length ? end : null,
    }
  }

  /**
   * One month of budgets, cached per `(budgetRevision, dataVersion, ratesVersion, month, today)`
   * in a bounded 24-entry LRU. On cache miss it reads only the calendar month
   * and the whole of each period it shows, computing `entryTitle()` lazily
   * only for charges that end up in `outside`.
   */
  budgetMonth(
    month: string,
    today: IsoDate,
    convert: Convert,
    ratesVersion?: number,
    detail?: {
      budgetId: string
      items: BudgetItem[]
      offset: number
      limit: number
    }
  ): BudgetMonth {
    const spied =
      this.listEntries !== SpendingStore.prototype.listEntries ||
      this.budgetPayments !== SpendingStore.prototype.budgetPayments ||
      this.allocatedAmong !== SpendingStore.prototype.allocatedAmong
    const rev =
      !detail && !spied && ratesVersion !== undefined
        ? this.budgetVersion()
        : null
    const cacheKey = rev !== null ? `${ratesVersion}|${month}|${today}` : null
    if (rev !== null && this.budgetCacheRev !== rev) {
      this.budgetCache.clear()
      this.budgetCacheRev = rev
    }
    if (cacheKey !== null) {
      const hit = this.budgetCache.get(cacheKey)
      if (hit) {
        this.budgetCache.delete(cacheKey)
        this.budgetCache.set(cacheKey, hit)
        return hit
      }
    }
    const budgets = this.ledger.listBudgets()
    const { from, to } = budgetWindow(budgets, month, today)
    const lazyTitle = this.listEntries === SpendingStore.prototype.listEntries
    const lines = lazyTitle
      ? this.readEntries({ from, to }, { skipTitle: true })
      : this.listEntries({ from, to })
    const payments = this.budgetPayments(from, to, lines)
    const paymentLines = new Map<string, PaymentLine>()
    const allocated = this.allocatedAmong([...payments.keys()], paymentLines)
    // Fallback only if allocatedAmong was overridden without populating paymentLines.
    const missingLineIds = [...allocated].filter((id) => !paymentLines.has(id))
    for (let i = 0; i < missingLineIds.length; i += 500) {
      for (const row of this.db
        .select({
          paymentId: splits.paymentId,
          occurredOn: entries.occurredOn,
          currency: entries.currency,
          budgetId: entries.budgetId,
          offBudget: entries.offBudget,
          reimburseById: splits.reimburseById,
        })
        .from(splits)
        .innerJoin(entries, eq(entries.id, splits.entryId))
        .where(
          and(
            inArray(splits.paymentId, missingLineIds.slice(i, i + 500)),
            eq(entries.state, "posted")
          )
        )
        .all()) {
        if (row.paymentId)
          paymentLines.set(row.paymentId, {
            occurredOn: row.occurredOn,
            currency: row.currency,
            budgetId: row.budgetId,
            offBudget: row.offBudget,
            reimburseById: row.reimburseById,
          })
      }
    }
    // Batch-preload bills referenced by friends' shares (`shareOf`), reusing
    // any bills already present in this window's lines.
    const billsBySplit = new Map<string, { entry: Entry; split: Split }>()
    for (const entry of lines)
      for (const split of entry.splits)
        billsBySplit.set(split.id, { entry, split })
    const missingShareIds = [
      ...new Set(
        lines.flatMap((e) =>
          e.splits.flatMap((s) =>
            s.shareOf && !billsBySplit.has(s.shareOf) ? [s.shareOf] : []
          )
        )
      ),
    ]
    if (missingShareIds.length) {
      const entryIds = new Set<string>()
      for (let i = 0; i < missingShareIds.length; i += 500) {
        for (const r of this.db
          .select({ entryId: splits.entryId })
          .from(splits)
          .where(inArray(splits.id, missingShareIds.slice(i, i + 500)))
          .all()) {
          entryIds.add(r.entryId)
        }
      }
      const uniqueEntryIds = [...entryIds]
      const entryRows: EntryRow[] = []
      for (let i = 0; i < uniqueEntryIds.length; i += 500) {
        entryRows.push(
          ...this.db
            .select(ENTRY_COLS)
            .from(entries)
            .where(inArray(entries.id, uniqueEntryIds.slice(i, i + 500)))
            .all()
        )
      }
      if (entryRows.length) {
        const hydrated = this.hydrate(
          entryRows,
          this.splitsOf(entryRows.map((r) => r.id)),
          { skipTitle: true }
        )
        for (const entry of hydrated)
          for (const split of entry.splits)
            billsBySplit.set(split.id, { entry, split })
      }
    }
    const result = budgetMonth({
      onItem: detail
        ? (id, item) => {
            if (id === detail.budgetId) detail.items.push(item)
          }
        : undefined,
      month,
      budgets,
      today,
      entries: lines,
      payments,
      allocated,
      line: (paymentId) => paymentLines.get(paymentId) ?? null,
      bill: (splitId) => billsBySplit.get(splitId) ?? null,
      renewals: budgets.length
        ? this.probableRenewals(from, to, lines, convert)
        : undefined,
      convert,
    })
    if (detail) {
      detail.items.sort(
        (a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id)
      )
      const byId = new Map(lines.map((e) => [e.id, e]))
      for (const item of detail.items.slice(
        detail.offset,
        detail.offset + detail.limit
      )) {
        if (item.target === "entry") item.title = entryTitle(byId.get(item.id)!)
      }
    }
    if (lazyTitle && result.outside.some((o) => o.target === "entry")) {
      const entryById = new Map(lines.map((e) => [e.id, e]))
      for (const o of result.outside) {
        if (o.target !== "entry") continue
        const entry = entryById.get(o.id)
        if (entry) o.title = entryTitle(entry)
      }
    }
    if (cacheKey !== null && !this.db.$client.inTransaction) {
      if (this.budgetCache.size >= BUDGET_CACHE_SIZE)
        this.budgetCache.delete(this.budgetCache.keys().next().value!)
      this.budgetCache.set(cacheKey, result)
    }
    return result
  }

  /**
   * Totals for a month, a year or all time, the chart's months, and what
   * the page shows beside them. Statement lines themselves come from
   * operations(), a page at a time.
   */
  view(input: {
    month: string
    range: "month" | "year" | "all"
    currency: string
    today: IsoDate
    convert: Convert
    /** Changes when exchange rates change (FxService.version). */
    ratesVersion: number
    /** Slim UI response: strips historical per-month maps and caps `budgets.outside`. */
    slim?: boolean
  }) {
    const bounds = this.bounds(input.today)
    const { first, end, lastMonth } = this.period(
      input.month,
      input.range,
      input.today,
      bounds
    )
    const chartFrom =
      input.range === "all" ? first : addMonths(`${lastMonth}-01`, -11)
    const start = chartFrom < first ? chartFrom : first
    const months: string[] = []
    for (
      let key = monthKey(start);
      key <= lastMonth;
      key = monthKey(addMonths(`${key}-01`, 1))
    )
      months.push(key)
    // "Looks like subscriptions": the twelve months that end with the
    // period, never past the current month (all time ends with it too),
    // merged from the same cached months as the totals.
    const recentTo =
      input.range === "all" || lastMonth > bounds.current
        ? bounds.current
        : lastMonth
    const recent: string[] = []
    for (let i = 11; i >= 0; i--)
      recent.push(monthKey(addMonths(`${recentTo}-01`, -i)))
    const cached = this.monthTotals(
      [...new Set([...months, ...recent])].sort(),
      input.currency,
      input.ratesVersion,
      input.convert
    )
    const totals = emptyTotals()
    let missingRates = 0
    let counted = false
    for (const m of months)
      if (m >= monthKey(first)) {
        mergeTotals(totals, cached.get(m)!.totals)
        missingRates += cached.get(m)!.missing
        counted ||= cached.get(m)!.counted
      }
    const chartMonths = months.filter((m) => m >= monthKey(chartFrom))
    const prevIdx = chartMonths.length - 2
    const series = chartMonths.map((m, idx) => {
      const facts = cached.get(m)!
      // A month whose lines had no rate at all is unknown, not zero.
      const noRates = facts.missing > 0 && !facts.counted
      if (!input.slim) return { month: m, totals: facts.totals, noRates }
      const t = facts.totals
      return {
        month: m,
        totals: {
          everydayMinor: t.everydayMinor,
          subscriptionsMinor: t.subscriptionsMinor,
          incomeMinor: t.incomeMinor,
          transfersMinor: t.transfersMinor,
          reimbursedMinor: t.reimbursedMinor,
          lentMinor: t.lentMinor,
          reimbursableMinor: t.reimbursableMinor,
          // Keep `byCategory` only on the single previous month for MonthReview.
          byCategory: idx === prevIdx ? t.byCategory : {},
          incomeByParty: {},
          incomeByCategory: {},
          incomeBySource: {},
        },
        noRates,
      }
    })

    let unclassified = 0
    let top: MonthFacts["biggest"] = []
    for (const m of months)
      if (m >= monthKey(first)) {
        const facts = cached.get(m)!
        unclassified += facts.unclassified
        top = [...top, ...facts.biggest]
          .sort((a, b) => a.valueMinor - b.valueMinor)
          .slice(0, 3)
      }
    const biggest = top.map((b) => b.entry)
    const rawBudgets =
      input.range === "month"
        ? this.budgetMonth(
            input.month,
            input.today,
            input.convert,
            input.ratesVersion
          )
        : null
    const budgets =
      rawBudgets && input.slim
        ? {
            ...rawBudgets,
            usage: rawBudgets.usage.map((u) => ({
              ...u,
              budget: { ...u.budget, amounts: [], ends: [] },
            })),
            outside:
              rawBudgets.outside.length > SLIM_OUTSIDE_CAP
                ? rawBudgets.outside.slice(0, SLIM_OUTSIDE_CAP)
                : rawBudgets.outside,
            outsideTotal: rawBudgets.outside.length,
          }
        : rawBudgets
    return {
      month: input.month,
      range: input.range,
      from: first,
      to: end,
      bounds,
      currency: input.currency,
      totals,
      // Newest month first, as lines are listed: equal charges keep the
      // order of their latest line.
      recurring: mergeRecurring(
        recent.map((m) => cached.get(m)!.recurring).reverse()
      ).slice(0, 8),
      series,
      biggest,
      unclassified,
      missingRates,
      // Lines are there but none has a rate into this currency: the totals
      // are unknown, not zero.
      noRates: missingRates > 0 && !counted,
      budgets,
    }
  }
}

function mergeTotals(into: SpendingTotals, t: SpendingTotals) {
  for (const key of [
    "everydayMinor",
    "subscriptionsMinor",
    "incomeMinor",
    "transfersMinor",
    "reimbursedMinor",
    "lentMinor",
    "reimbursableMinor",
  ] as const)
    into[key] += t[key]
  for (const key of [
    "byCategory",
    "incomeByParty",
    "incomeByCategory",
    "incomeBySource",
  ] as const) {
    for (const [k, v] of Object.entries(t[key]))
      into[key][k] = (into[key][k] ?? 0) + v
  }
}
