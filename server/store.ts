import { actor } from "./actor"
import { randomUUID } from "node:crypto"
import type Database from "better-sqlite3"
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core"
import {
  and,
  asc,
  eq,
  getTableColumns,
  inArray,
  isNull,
  or,
  sql,
} from "drizzle-orm"
import {
  claimInput,
  paybackInput,
  paybackPreviewInput,
  methodInput,
  methodPatch,
  partyInput,
  partyPatch,
  settlementInput,
  type Claim,
  type Party,
  type Payback,
  type PaybackPlan,
  type PaymentMethod,
  composePaymentInput,
  accountInput,
  accountPatch,
  paymentInput,
  paymentPatch,
  paymentRules,
  BALANCE_KINDS,
  type PaymentKind,
  planInput,
  planPatch,
  serviceInput,
  type Account,
  type Payment,
  type Plan,
  type Service,
} from "../shared/domain"
import { SERVICE_PALETTE } from "../shared/palette"
import { minorDigits } from "../shared/money"
import { isLocale } from "../shared/locales"
import type { Db } from "./db/client"
import {
  accounts,
  auditLog,
  budgetAmounts,
  budgetMonthEnds,
  budgets,
  claimLines,
  claimSplitLines,
  entries,
  rules,
  splits,
  claims,
  parties,
  moneyAccounts,
  paymentMethods,
  paybacks,
  payments,
  plans,
  serviceIcons,
  services,
  settings,
  settlements,
  shareLinks,
} from "./db/schema"
import { brandIcon, matchBrandIcon } from "./icons"
import { normalizeCustomThemes, type CustomTheme } from "../shared/theme"
import { intervalFromPeriod } from "../shared/renewal"
import { catalogEntry, type CatalogCategory } from "../shared/catalog"
import {
  budgetAmountInput,
  budgetEndInput,
  budgetInput,
  budgetMonthInput,
  MAX_BUDGET_ENDS,
  budgetPatch,
  clampDay,
  amountIn,
  findOverlap,
  nextMonth,
  periodOf,
  periodStart,
  previousMonth,
  firstMonth,
  inheritedPayer,
  type Budget,
} from "../shared/budgets"
import { addInterval, monthKey, today } from "../shared/dates"
import type { z } from "zod"

export class NotFoundError extends Error {}
export class ConflictError extends Error {
  constructor(
    message: string,
    /** Data a client can act on, sent beside the message. */
    readonly details?: unknown
  ) {
    super(message)
  }
}

/** A historical conversion: the rate of the day, or null without one. */
type Convert = (
  amountMinor: number,
  from: string,
  to: string,
  day: string
) => number | null

const now = () => new Date().toISOString()

type ServiceIn = z.output<typeof serviceInput>
type PlanIn = z.output<typeof planInput>
type AccountIn = z.output<typeof accountInput>
type PaymentIn = z.output<typeof paymentInput>
type PaymentPatch = z.output<typeof paymentPatch>
type ComposeIn = z.output<typeof composePaymentInput>
type PlanPatch = z.output<typeof planPatch>
type AccountPatch = z.output<typeof accountPatch>

export type AppSettings = {
  reportingCurrency: string
  timeZone: string
  /** Currency of the spending pages; null follows the reporting currency. */
  spendingCurrency: string | null
  /**
   * More currencies the spending totals can be shown in, besides the
   * ledger's own. Their rates are kept like those of the ledger's currencies.
   */
  displayCurrencies: string[]
  /** How the owner's own name appears in statements (transfers to yourself). */
  ownNames: string[]
  /** Custom themes, validated against shared/theme.ts on write. */
  themes: CustomTheme[]
}

const DEFAULT_SETTINGS: AppSettings = {
  reportingCurrency: "USD",
  timeZone: "UTC",
  spendingCurrency: null,
  displayCurrencies: [],
  ownNames: [],
  themes: [],
}

/**
 * Data access for the ledger. Every write goes through here so invariants
 * (same-service plan, existing account, audit trail) live in one place.
 */
export class Store {
  constructor(readonly db: Db) {}

  private audit(
    entity: string,
    entityId: string,
    action: string,
    before: unknown,
    after: unknown
  ) {
    this.db
      .insert(auditLog)
      .values({
        entity,
        entityId,
        action,
        before: before ?? null,
        after: after ?? null,
        actor: actor.getStore() ?? null,
      })
      .run()
  }

  transaction<T>(fn: () => T): T {
    return this.db.transaction(() => fn(), { behavior: "immediate" })
  }

  /* ------------------------------ Settings ------------------------------ */

  private dataVersionStmt?: Database.Statement
  private settingsRevStmt?: Database.Statement
  private settingsCache?: { key: string; value: AppSettings }
  private budgetsRevStmt?: Database.Statement
  private budgetsCache?: { key: string; value: Budget[] }

  private dataVersion(): unknown {
    return (this.dataVersionStmt ??= this.db.$client
      .prepare("pragma data_version")
      .pluck()).get()
  }

  private ensureSettingsWatch(): boolean {
    if (this.settingsRevStmt) return true
    const sqlite = this.db.$client
    if (sqlite.inTransaction) return false
    const bump = "update store_settings_revision set n = n + 1;"
    sqlite.exec(
      [
        "create temp table if not exists store_settings_revision (n integer not null);",
        "insert into store_settings_revision select 0 where not exists (select 1 from store_settings_revision);",
        ...["insert", "update", "delete"].map(
          (op) =>
            `create temp trigger if not exists store_settings_${op} after ${op} on main.settings begin ${bump} end;`
        ),
      ].join("\n")
    )
    this.settingsRevStmt = sqlite
      .prepare("select n from temp.store_settings_revision")
      .pluck()
    return true
  }

  private ensureBudgetsWatch(): boolean {
    if (this.budgetsRevStmt) return true
    const sqlite = this.db.$client
    if (sqlite.inTransaction) return false
    const bump = "update store_budgets_revision set n = n + 1;"
    sqlite.exec(
      [
        "create temp table if not exists store_budgets_revision (n integer not null);",
        "insert into store_budgets_revision select 0 where not exists (select 1 from store_budgets_revision);",
        ...["budgets", "budget_amounts", "budget_month_ends"].flatMap((table) =>
          ["insert", "update", "delete"].map(
            (op) =>
              `create temp trigger if not exists store_budgets_${table}_${op} after ${op} on main.${table} begin ${bump} end;`
          )
        ),
      ].join("\n")
    )
    this.budgetsRevStmt = sqlite
      .prepare("select n from temp.store_budgets_revision")
      .pluck()
    return true
  }

  getSettings(): AppSettings {
    const key = this.ensureSettingsWatch()
      ? `${this.settingsRevStmt!.get()}:${this.dataVersion()}`
      : null
    if (key !== null && this.settingsCache?.key === key)
      return cloneSettings(this.settingsCache.value)
    const rows = this.db.select().from(settings).all()
    const out: Record<string, unknown> = { ...DEFAULT_SETTINGS }
    for (const row of rows) out[row.key] = row.value
    const result = out as AppSettings
    if (result.themes) result.themes = normalizeCustomThemes(result.themes)
    if (key !== null && !this.db.$client.inTransaction) {
      this.settingsCache = { key, value: result }
      return cloneSettings(result)
    }
    return result
  }

  /** Inserts or replaces one custom theme by id (no whole-list overwrite). */
  saveTheme(theme: CustomTheme): AppSettings {
    return this.transaction(() => {
      const list = this.getSettings().themes ?? []
      const next = list.some((t) => t.id === theme.id)
        ? list.map((t) => (t.id === theme.id ? theme : t))
        : [...list, theme]
      if (next.length > 24) throw new ConflictError("Up to 24 custom themes")
      return this.updateSettings({ themes: next })
    })
  }

  deleteTheme(id: string): AppSettings {
    return this.transaction(() =>
      this.updateSettings({
        themes: (this.getSettings().themes ?? []).filter((t) => t.id !== id),
      })
    )
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    this.transaction(() => {
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) continue
        // null clears a setting back to its default.
        if (value === null) {
          this.db.delete(settings).where(eq(settings.key, key)).run()
          continue
        }
        this.db
          .insert(settings)
          .values({ key, value })
          .onConflictDoUpdate({ target: settings.key, set: { value } })
          .run()
      }
    })
    return this.getSettings()
  }

  /* ------------------------------ Catalog ------------------------------- */

  private static readonly SERVICE_COLUMNS = {
    id: services.id,
    name: services.name,
    website: services.website,
    category: services.category,
    color: services.color,
    icon: services.icon,
    graceDays: services.graceDays,
    iconVersion: serviceIcons.updatedAt,
    notes: services.notes,
    createdAt: services.createdAt,
  }

  private static readonly PLAN_COLUMNS = {
    id: plans.id,
    serviceId: plans.serviceId,
    name: plans.name,
    rank: plans.rank,
    priceMinor: plans.priceMinor,
    currency: plans.currency,
  }

  private static readonly ACCOUNT_COLUMNS = {
    id: accounts.id,
    serviceId: accounts.serviceId,
    label: accounts.label,
    login: accounts.login,
    intervalUnit: accounts.intervalUnit,
    intervalCount: accounts.intervalCount,
    renewal: accounts.renewal,
    notes: accounts.notes,
    kycVerified: accounts.kycVerified,
    banned: accounts.banned,
    bannedOn: accounts.bannedOn,
    defaultMethodId: accounts.defaultMethodId,
    reimburseById: accounts.reimburseById,
    archivedAt: accounts.archivedAt,
    createdAt: accounts.createdAt,
  }

  listServices(): Service[] {
    return this.listServiceRows().map((s) => ({
      ...s,
      iconBg: brandBackground(s.icon),
    }))
  }

  getService(id: string): Service | null {
    const row = this.db
      .select(Store.SERVICE_COLUMNS)
      .from(services)
      .leftJoin(serviceIcons, eq(serviceIcons.serviceId, services.id))
      .where(eq(services.id, id))
      .get()
    return row ? { ...row, iconBg: brandBackground(row.icon) } : null
  }

  listServicesByIds(ids: string[]): Service[] {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return []
    const out: Service[] = []
    for (let i = 0; i < unique.length; i += 500) {
      for (const s of this.db
        .select(Store.SERVICE_COLUMNS)
        .from(services)
        .leftJoin(serviceIcons, eq(serviceIcons.serviceId, services.id))
        .where(inArray(services.id, unique.slice(i, i + 500)))
        .all()) {
        out.push({ ...s, iconBg: brandBackground(s.icon) })
      }
    }
    return out
  }

  private listServiceRows() {
    return this.db
      .select(Store.SERVICE_COLUMNS)
      .from(services)
      .leftJoin(serviceIcons, eq(serviceIcons.serviceId, services.id))
      .orderBy(asc(sql`lower(${services.name})`))
      .all()
  }

  listPlans(): Plan[] {
    return this.db
      .select(Store.PLAN_COLUMNS)
      .from(plans)
      .orderBy(asc(plans.serviceId), asc(plans.rank), asc(plans.name))
      .all()
  }

  getPlan(id: string): Plan | null {
    return (
      this.db
        .select(Store.PLAN_COLUMNS)
        .from(plans)
        .where(eq(plans.id, id))
        .get() ?? null
    )
  }

  listAccounts(): Account[] {
    return this.db
      .select(Store.ACCOUNT_COLUMNS)
      .from(accounts)
      .orderBy(asc(accounts.serviceId), asc(sql`lower(${accounts.label})`))
      .all()
  }

  getAccount(id: string): Account | null {
    return (
      this.db
        .select(Store.ACCOUNT_COLUMNS)
        .from(accounts)
        .where(eq(accounts.id, id))
        .get() ?? null
    )
  }

  /**
   * Every payment, newest first in a total order (pages of payments rely on
   * it, see server/ledger-reads.ts). Read with one prepared statement and
   * plain column aliases, several times faster on a large ledger than the
   * query builder; columns with a mapped type (booleans) are mapped here.
   */
  listPayments(): Payment[] {
    if (!this.paymentsInOrder) {
      const columns = Object.entries(getTableColumns(payments))
      this.paymentsInOrder = this.db.$client.prepare(
        `select ${columns
          .map(([key, column]) => `"${column.name}" as "${key}"`)
          .join(
            ", "
          )} from payments order by paid_on desc, created_at desc, id desc`
      )
      this.paymentsMapped = columns.filter(
        ([, column]) =>
          !["SQLiteText", "SQLiteInteger", "SQLiteReal"].includes(
            column.columnType
          )
      )
    }
    const rows = this.paymentsInOrder.all() as Record<string, unknown>[]
    if (this.paymentsMapped?.length)
      for (const row of rows)
        for (const [key, column] of this.paymentsMapped)
          if (row[key] !== null) row[key] = column.mapFromDriverValue(row[key])
    return rows as Payment[]
  }
  private paymentsMapped?: [string, AnySQLiteColumn][]
  private paymentsInOrder?: Database.Statement

  /** What a statement line shows of the payments it is linked to. */
  paymentRefs(
    ids: string[]
  ): Record<string, { accountId: string; planId: string | null }> {
    const out: Record<string, { accountId: string; planId: string | null }> =
      Object.create(null)
    const unique = [...new Set(ids)]
    for (let i = 0; i < unique.length; i += 500)
      for (const p of this.db
        .select({
          id: payments.id,
          accountId: payments.accountId,
          planId: payments.planId,
        })
        .from(payments)
        .where(inArray(payments.id, unique.slice(i, i + 500)))
        .all())
        out[p.id] = { accountId: p.accountId, planId: p.planId }
    return out
  }

  /** Minimal payment details by id, for payback requests without loading the ledger. */
  paymentSummaryByIds(ids: string[]): Record<
    string,
    {
      accountId: string
      planId: string | null
      kind: PaymentKind
      refundOfId: string | null
      paidOn: string
      amountMinor: number
      currency: string
    }
  > {
    const out: Record<
      string,
      {
        accountId: string
        planId: string | null
        kind: PaymentKind
        refundOfId: string | null
        paidOn: string
        amountMinor: number
        currency: string
      }
    > = Object.create(null)
    const unique = [...new Set(ids)]
    for (let i = 0; i < unique.length; i += 500)
      for (const p of this.db
        .select({
          id: payments.id,
          accountId: payments.accountId,
          planId: payments.planId,
          kind: payments.kind,
          refundOfId: payments.refundOfId,
          paidOn: payments.paidOn,
          amountMinor: payments.amountMinor,
          currency: payments.currency,
        })
        .from(payments)
        .where(inArray(payments.id, unique.slice(i, i + 500)))
        .all())
        out[p.id] = {
          accountId: p.accountId,
          planId: p.planId,
          kind: p.kind,
          refundOfId: p.refundOfId,
          paidOn: p.paidOn,
          amountMinor: p.amountMinor,
          currency: p.currency,
        }
    return out
  }

  private requireService(id: string) {
    const row = this.db.select().from(services).where(eq(services.id, id)).get()
    if (!row) throw new NotFoundError("Service not found")
    return row
  }

  private requireAccount(id: string) {
    const row = this.db.select().from(accounts).where(eq(accounts.id, id)).get()
    if (!row) throw new NotFoundError("Account not found")
    return row
  }

  private requirePlan(id: string) {
    const row = this.db.select().from(plans).where(eq(plans.id, id)).get()
    if (!row) throw new NotFoundError("Plan not found")
    return row
  }

  private requirePayment(id: string) {
    const row = this.db.select().from(payments).where(eq(payments.id, id)).get()
    if (!row) throw new NotFoundError("Payment not found")
    return row
  }

  private nextColor(): string {
    const used =
      this.db
        .select({ c: sql<number>`count(*)` })
        .from(services)
        .get()?.c ?? 0
    return SERVICE_PALETTE[used % SERVICE_PALETTE.length]
  }

  private uniqueViolation(error: unknown): boolean {
    return (
      error instanceof Error && /UNIQUE constraint failed/.test(error.message)
    )
  }

  createService(input: ServiceIn): Service {
    const id = randomUUID()
    try {
      this.db
        .insert(services)
        .values({
          id,
          ...input,
          color: input.color ?? this.nextColor(),
          icon: input.icon ?? this.suggestIcon(input.name, input.website),
        })
        .run()
    } catch (error) {
      if (this.uniqueViolation(error))
        throw new ConflictError("A service with this name already exists")
      throw error
    }
    const created = this.requireService(id)
    this.audit("service", id, "create", null, created)
    return this.getService(id)!
  }

  private suggestIcon(name: string, website?: string | null): string | null {
    const match = matchBrandIcon(name, website)
    return match ? `si:${match.slug}` : null
  }

  /** Stores an uploaded or fetched image and switches the service to it. */
  setCustomIcon(
    id: string,
    icon: { mime: string; data: Buffer; source: string | null }
  ) {
    this.requireService(id)
    this.transaction(() => {
      const values = { serviceId: id, ...icon, updatedAt: now() }
      this.db
        .insert(serviceIcons)
        .values(values)
        .onConflictDoUpdate({ target: serviceIcons.serviceId, set: values })
        .run()
      this.db
        .update(services)
        .set({ icon: "custom", updatedAt: now() })
        .where(eq(services.id, id))
        .run()
      this.audit("service", id, "icon", null, {
        mime: icon.mime,
        source: icon.source,
        bytes: icon.data.length,
      })
    })
    return this.getService(id)!
  }

  getCustomIcon(id: string) {
    return this.db
      .select()
      .from(serviceIcons)
      .where(eq(serviceIcons.serviceId, id))
      .get()
  }

  getCustomIconsByServiceIds(
    ids: string[]
  ): Map<string, typeof serviceIcons.$inferSelect> {
    const out = new Map<string, typeof serviceIcons.$inferSelect>()
    const unique = [...new Set(ids)]
    for (let i = 0; i < unique.length; i += 500) {
      for (const row of this.db
        .select()
        .from(serviceIcons)
        .where(inArray(serviceIcons.serviceId, unique.slice(i, i + 500)))
        .all()) {
        out.set(row.serviceId, row)
      }
    }
    return out
  }

  /** Services that never had an icon decided, for the startup backfill. */
  servicesWithoutIcon(): Service[] {
    return this.db
      .select(Store.SERVICE_COLUMNS)
      .from(services)
      .leftJoin(serviceIcons, eq(serviceIcons.serviceId, services.id))
      .where(isNull(services.icon))
      .orderBy(asc(sql`lower(${services.name})`))
      .all()
      .map((s) => ({ ...s, iconBg: null }))
  }

  updateService(id: string, patch: Partial<ServiceIn>): Service {
    const before = this.requireService(id)
    try {
      this.db
        .update(services)
        .set({ ...patch, updatedAt: now() })
        .where(eq(services.id, id))
        .run()
      if (patch.icon !== undefined && patch.icon !== "custom") {
        this.db.delete(serviceIcons).where(eq(serviceIcons.serviceId, id)).run()
      }
    } catch (error) {
      if (this.uniqueViolation(error))
        throw new ConflictError("A service with this name already exists")
      throw error
    }
    this.audit("service", id, "update", before, this.requireService(id))
    return this.getService(id)!
  }

  deleteService(id: string) {
    const before = this.requireService(id)
    const used = this.db
      .select({ c: sql<number>`count(*)` })
      .from(payments)
      .innerJoin(accounts, eq(payments.accountId, accounts.id))
      .where(eq(accounts.serviceId, id))
      .get()?.c
    if (used)
      throw new ConflictError(
        "This service still has payments. Move or delete them first."
      )
    this.db.delete(services).where(eq(services.id, id)).run()
    this.audit("service", id, "delete", before, null)
  }

  createPlan(input: PlanIn): Plan {
    this.requireService(input.serviceId)
    const id = randomUUID()
    try {
      this.db
        .insert(plans)
        .values({ id, ...input })
        .run()
    } catch (error) {
      if (this.uniqueViolation(error))
        throw new ConflictError(
          "This service already has a plan with this name"
        )
      throw error
    }
    this.audit("plan", id, "create", null, this.requirePlan(id))
    return this.getPlan(id)!
  }

  updatePlan(id: string, patch: PlanPatch): Plan {
    const before = this.requirePlan(id)
    try {
      this.db
        .update(plans)
        .set({ ...patch, updatedAt: now() })
        .where(eq(plans.id, id))
        .run()
    } catch (error) {
      if (this.uniqueViolation(error))
        throw new ConflictError(
          "This service already has a plan with this name"
        )
      throw error
    }
    this.audit("plan", id, "update", before, this.requirePlan(id))
    return this.getPlan(id)!
  }

  deletePlan(id: string) {
    const before = this.requirePlan(id)
    this.db.delete(plans).where(eq(plans.id, id)).run()
    this.audit("plan", id, "delete", before, null)
  }

  createAccount(input: AccountIn): Account {
    this.requireService(input.serviceId)
    const id = randomUUID()
    const { archived, ...rest } = input
    this.db
      .insert(accounts)
      .values({ id, ...rest, archivedAt: archived ? now() : null })
      .run()
    this.audit("account", id, "create", null, this.requireAccount(id))
    return this.getAccount(id)!
  }

  updateAccount(id: string, patch: AccountPatch): Account {
    const before = this.requireAccount(id)
    const { archived, ...rest } = patch
    const values: Partial<typeof accounts.$inferInsert> = {
      ...rest,
      updatedAt: now(),
    }
    if (rest.banned === false) values.bannedOn = null
    if (archived !== undefined)
      values.archivedAt = archived ? (before.archivedAt ?? now()) : null
    this.db.update(accounts).set(values).where(eq(accounts.id, id)).run()
    this.audit("account", id, "update", before, this.requireAccount(id))
    return this.getAccount(id)!
  }

  deleteAccount(id: string) {
    const before = this.requireAccount(id)
    const used = this.db
      .select({ c: sql<number>`count(*)` })
      .from(payments)
      .where(eq(payments.accountId, id))
      .get()?.c
    if (used)
      throw new ConflictError(
        "This account still has payments. Move or delete them first."
      )
    this.db.delete(accounts).where(eq(accounts.id, id)).run()
    this.audit("account", id, "delete", before, null)
  }

  /* ------------------------------ Payments ------------------------------ */

  private validatePaymentLinks(
    p: {
      id?: string
      accountId: string
      planId?: string | null
      methodId?: string | null
      currency?: string
      reimburseById?: string | null
      refundOfId?: string | null
      duplicateOfId?: string | null
      budgetId?: string | null
      offBudget?: boolean
      kind?: string
      fromBalance?: boolean
      creditAmountMinor?: number | null
      creditCurrency?: string | null
    },
    checkCard = true
  ) {
    const account = this.requireAccount(p.accountId)
    if (!paymentRules.creditComplete(p))
      throw new ConflictError(
        "The credited amount needs both an amount and a currency"
      )
    if (!paymentRules.creditOnTopUp(p))
      throw new ConflictError("Only a top-up adds credit to the balance")
    // Paid from credit at the service: no money left a card or the owner's
    // budgets, and nobody pays it back; the top-up carried all of that.
    if (p.fromBalance) {
      if (p.kind && !BALANCE_KINDS.includes(p.kind as PaymentKind))
        throw new ConflictError(
          "A top-up adds to the balance; it cannot be paid from it"
        )
      if (p.methodId)
        throw new ConflictError(
          "A charge paid from the balance has no card: the top-up was paid with one"
        )
      if (p.reimburseById)
        throw new ConflictError(
          "A charge paid from the balance is paid back with the top-up, not on its own"
        )
      if (p.budgetId)
        throw new ConflictError(
          "A charge paid from the balance counts toward no budget: the top-up does"
        )
      if (
        p.id &&
        this.db
          .select({ id: splits.id })
          .from(splits)
          .where(and(eq(splits.paymentId, p.id), eq(splits.manual, true)))
          .get()
      )
        throw new ConflictError(
          "Unlink the statement line before marking this payment as paid from the balance"
        )
    }
    if (p.planId) {
      const plan = this.requirePlan(p.planId)
      if (plan.serviceId !== account.serviceId) {
        throw new ConflictError(
          "The plan belongs to a different service than the account"
        )
      }
    }
    if (p.methodId) {
      const method = this.db
        .select({ currency: paymentMethods.currency })
        .from(paymentMethods)
        .where(eq(paymentMethods.id, p.methodId))
        .get()
      if (!method) throw new NotFoundError("Payment method not found")
      // What left the card is in the card's currency; a price in another
      // one is the face value. Older records are only flagged for review.
      if (
        checkCard &&
        method.currency &&
        p.currency !== undefined &&
        p.currency !== method.currency
      )
        throw new ConflictError(
          `This card is charged in ${method.currency}: record what the card was charged in ${method.currency} and put the price in ${p.currency} as the face value`
        )
    }
    if (
      p.reimburseById &&
      !this.db
        .select({ id: parties.id })
        .from(parties)
        .where(eq(parties.id, p.reimburseById))
        .get()
    ) {
      throw new NotFoundError("Party not found")
    }
    if (p.budgetId) {
      if (
        !this.db
          .select({ id: budgets.id })
          .from(budgets)
          .where(eq(budgets.id, p.budgetId))
          .get()
      )
        throw new NotFoundError("Budget not found")
      if (p.offBudget)
        throw new ConflictError(
          "A charge left out of budgets cannot count toward one"
        )
      if (p.reimburseById)
        throw new ConflictError(
          "A charge someone pays back counts toward no budget"
        )
    }
    for (const link of [p.refundOfId, p.duplicateOfId]) {
      if (!link) continue
      if (link === p.id)
        throw new ConflictError("A payment cannot link to itself")
      const target = this.requirePayment(link)
      if (target.duplicateOfId) {
        throw new ConflictError(
          "Link to the primary record, not to another duplicate"
        )
      }
    }
  }

  /**
   * A refund linked to a charge carries that charge's payer, so it offsets
   * the payer's queue; unlinking it drops the inherited payer.
   */
  private refundPayer<
    T extends {
      kind?: string
      fromBalance?: boolean
      refundOfId?: string | null
      reimburseById?: string | null
    },
  >(merged: T, before?: T): T {
    if (merged.kind !== "refund" || merged.fromBalance) return merged
    if (merged.refundOfId)
      return {
        ...merged,
        reimburseById: this.requirePayment(merged.refundOfId).reimburseById,
      }
    if (before?.refundOfId && before.reimburseById === merged.reimburseById)
      return { ...merged, reimburseById: null }
    return merged
  }

  createPayment(input: PaymentIn, source = "manual"): Payment {
    input = this.refundPayer(input)
    this.validatePaymentLinks(input)
    const id = randomUUID()
    this.db
      .insert(payments)
      .values({ id, ...input, source })
      .run()
    const created = this.requirePayment(id)
    this.audit("payment", id, "create", null, created)
    return created as Payment
  }

  updatePayment(id: string, patch: PaymentPatch): Payment {
    const before = this.requirePayment(id)
    {
      const merged = this.refundPayer(
        { ...before, ...patch } as typeof before,
        before
      )
      if (
        merged.reimburseById !== before.reimburseById ||
        patch.reimburseById !== undefined
      )
        patch = { ...patch, reimburseById: merged.reimburseById }
    }
    // A requested charge keeps what the request was based on. One indexed
    // lookup, not every request's lines: bulk edits call this per payment.
    if (this.isClaimedPayment(id)) {
      const locked = [
        "reimburseById",
        "amountMinor",
        "currency",
        "status",
        "kind",
        "duplicateOfId",
        "fromBalance",
      ] as const
      const changed = locked.filter(
        (key) => patch[key] !== undefined && patch[key] !== before[key]
      )
      if (changed.length)
        throw new ConflictError(
          "This charge is part of a payback request. Delete the request first."
        )
    }
    const merged = { ...before, ...patch, id }
    if (!paymentRules.periodOrdered(merged)) {
      throw new ConflictError("Period end must not be before its start")
    }
    if (!paymentRules.faceComplete(merged)) {
      throw new ConflictError("Face value needs both an amount and a currency")
    }
    // Only a change to the money or the card meets the card's currency:
    // editing a note on an older record keeps working.
    this.validatePaymentLinks(
      merged,
      (["amountMinor", "currency", "methodId"] as const).some(
        (key) => patch[key] !== undefined && patch[key] !== before[key]
      )
    )
    if (patch.duplicateOfId) {
      const dependents = this.db
        .select({ c: sql<number>`count(*)` })
        .from(payments)
        .where(eq(payments.duplicateOfId, id))
        .get()?.c
      if (dependents)
        throw new ConflictError(
          "Other records are linked to this payment as duplicates"
        )
    }
    this.db
      .update(payments)
      .set({ ...patch, updatedAt: now() })
      .where(eq(payments.id, id))
      .run()
    const after = this.requirePayment(id)
    this.audit("payment", id, "update", before, after)
    return after as Payment
  }

  bulkUpdatePayments(ids: string[], patch: PaymentPatch): number {
    const unique = [...new Set(ids)]
    return this.transaction(() => {
      for (const id of unique) this.updatePayment(id, patch)
      return unique.length
    })
  }

  /**
   * Moves payments to another account in one transaction. Plans are per
   * service: a payment keeps its plan when it stays within the service and
   * loses it when it moves to another one.
   */
  movePayments(ids: string[], accountId: string): number {
    const unique = [...new Set(ids)]
    const target = this.requireAccount(accountId)
    return this.transaction(() => {
      for (const id of unique) {
        const payment = this.requirePayment(id)
        const plan = payment.planId ? this.requirePlan(payment.planId) : null
        this.updatePayment(id, {
          accountId,
          planId: plan && plan.serviceId === target.serviceId ? plan.id : null,
        })
      }
      return unique.length
    })
  }

  /** The paid-on dates of the given payment ids (batched for large lists). */
  paymentDates(ids: string[]): string[] {
    if (ids.length === 0) return []
    const unique = [...new Set(ids)]
    const dates = new Set<string>()
    for (let i = 0; i < unique.length; i += 500) {
      const chunk = unique.slice(i, i + 500)
      for (const row of this.db
        .select({ paidOn: payments.paidOn })
        .from(payments)
        .where(inArray(payments.id, chunk))
        .all())
        dates.add(row.paidOn)
    }
    return [...dates]
  }

  /**
   * The paid-on dates of the given payments and any duplicates pointing to them
   * (deleting a primary clears `duplicateOfId` via ON DELETE SET NULL, making
   * those duplicates eligible for statement matching again).
   */
  paymentDatesWithDuplicates(ids: string[]): string[] {
    if (ids.length === 0) return []
    const unique = [...new Set(ids)]
    const dates = new Set<string>()
    for (let i = 0; i < unique.length; i += 500) {
      const chunk = unique.slice(i, i + 500)
      for (const row of this.db
        .select({ paidOn: payments.paidOn })
        .from(payments)
        .where(
          or(
            inArray(payments.id, chunk),
            inArray(payments.duplicateOfId, chunk)
          )
        )
        .all())
        dates.add(row.paidOn)
    }
    return [...dates]
  }

  deletePayments(ids: string[]): number {
    if (ids.length === 0) return 0
    return this.transaction(() => {
      const unique = [...new Set(ids)]
      for (let i = 0; i < unique.length; i += 500) {
        const chunk = unique.slice(i, i + 500)
        const claimed = this.db
          .select({ id: claimLines.paymentId })
          .from(claimLines)
          .where(inArray(claimLines.paymentId, chunk))
          .limit(1)
          .get()
        if (claimed)
          throw new ConflictError(
            "Cannot delete a payment that is part of a payback request"
          )
      }
      let deleted = 0
      for (let i = 0; i < unique.length; i += 500) {
        const chunk = unique.slice(i, i + 500)
        const rows = this.db
          .select()
          .from(payments)
          .where(inArray(payments.id, chunk))
          .all()
        for (const row of rows) {
          this.db.delete(payments).where(eq(payments.id, row.id)).run()
          this.audit("payment", row.id, "delete", row, null)
          deleted++
        }
      }
      return deleted
    })
  }

  /** Resolves (or creates) service, account and plan, then writes the payment. */
  composePayment(input: ComposeIn): Payment {
    return this.transaction(() => {
      const svc = input.service
      let serviceId: string
      // The client thought this service was new, but it already exists
      // (another tab, or a template matching an existing name).
      let reusedByName = false
      if ("id" in svc) {
        serviceId = this.requireService(svc.id).id
      } else {
        const template = svc.template ? catalogEntry(svc.template) : undefined
        if (svc.template && !template)
          throw new ConflictError("Unknown catalog template")
        const name = template?.name ?? svc.name
        const lower = name.toLowerCase()
        let found = this.db
          .select({ id: services.id })
          .from(services)
          .where(sql`lower(${services.name}) = lower(${name})`)
          .get()
        if (!found && hasNonAscii(name)) {
          found = this.db
            .select({ id: services.id, name: services.name })
            .from(services)
            .all()
            .find((s) => s.name.toLowerCase() === lower)
        }
        reusedByName = Boolean(found)
        serviceId =
          found?.id ??
          this.createService({
            name,
            website: template?.website ?? null,
            category: template ? categoryLabel(template.category) : null,
            icon: template?.icon ? `si:${template.icon}` : undefined,
          }).id
      }

      let accountId: string
      if (input.account && "id" in input.account) {
        const account = this.requireAccount(input.account.id)
        if (account.serviceId !== serviceId)
          throw new ConflictError("The account belongs to a different service")
        accountId = account.id
      } else {
        const own = this.db
          .select({ id: accounts.id, label: accounts.label })
          .from(accounts)
          .where(eq(accounts.serviceId, serviceId))
          .orderBy(asc(sql`lower(${accounts.label})`))
          .all()
        const label = input.account?.label
        let match = label
          ? own.find((a) => a.label.toLowerCase() === label.toLowerCase())
          : own.length === 1
            ? own[0]
            : undefined
        // The default label sent for a "new" service must not split history
        // off an existing single account.
        if (!match && reusedByName && own.length === 1) match = own[0]
        if (!match && own.length > 1 && (!label || reusedByName)) {
          throw new ConflictError(
            "Choose which account this payment belongs to"
          )
        }
        // A first payment with an explicit year (or N months) sets the
        // account's billing interval, so later renewals follow it.
        const implied =
          input.payment.periodStart && input.payment.periodEnd
            ? intervalFromPeriod(
                input.payment.periodStart,
                input.payment.periodEnd
              )
            : null
        accountId =
          match?.id ??
          this.createAccount({
            serviceId,
            label: label ?? "Main",
            intervalUnit: implied?.unit ?? "month",
            intervalCount: implied?.count ?? 1,
            renewal: input.payment.kind === "subscription" ? "manual" : "off",
            kycVerified: false,
            banned: false,
          }).id
      }
      // An account opened by a top-up does not renew; its first subscription
      // that takes effect (often bought from that balance) makes it one that
      // does, at the interval its period implies. One the owner switched off
      // holds other records or none, and stays off.
      if (
        !input.id &&
        input.payment.kind === "subscription" &&
        input.payment.status === "paid" &&
        !input.payment.duplicateOfId
      ) {
        const account = this.requireAccount(accountId)
        const kinds =
          account.renewal === "off"
            ? this.db
                .selectDistinct({ kind: payments.kind })
                .from(payments)
                .where(eq(payments.accountId, accountId))
                .all()
                .map((k) => k.kind)
            : []
        if (
          kinds.includes("top_up") &&
          kinds.every((k) => k === "top_up" || k === "refund")
        ) {
          const implied =
            input.payment.periodStart && input.payment.periodEnd
              ? intervalFromPeriod(
                  input.payment.periodStart,
                  input.payment.periodEnd
                )
              : null
          this.updateAccount(accountId, {
            renewal: "manual",
            ...(implied
              ? { intervalUnit: implied.unit, intervalCount: implied.count }
              : {}),
          })
        }
      }

      let planId: string | null = null
      if (input.plan && "id" in input.plan) {
        const plan = this.requirePlan(input.plan.id)
        if (plan.serviceId !== serviceId)
          throw new ConflictError("The plan belongs to a different service")
        planId = plan.id
      } else if (input.plan) {
        const name = input.plan.name
        const servicePlans = this.db
          .select({ id: plans.id, name: plans.name, rank: plans.rank })
          .from(plans)
          .where(eq(plans.serviceId, serviceId))
          .all()
        const existing = servicePlans.find(
          (p) => p.name.toLowerCase() === name.toLowerCase()
        )
        const maxRank = servicePlans.reduce(
          (max, p) => (p.rank > max ? p.rank : max),
          0
        )
        planId =
          existing?.id ??
          this.createPlan({ serviceId, name, rank: maxRank + 10 }).id
      }

      const payment = { ...input.payment, accountId, planId }

      // Paid from the service's balance: no card or payer to inherit.
      if (!input.id && !payment.fromBalance) {
        // New charges inherit the account's card and who pays it back,
        // unless the form chose explicitly.
        const account = this.requireAccount(accountId)
        if (payment.methodId === undefined)
          payment.methodId = account.defaultMethodId
        // A payer who funds the budget this charge counts toward already
        // paid for it: inheriting them would ask for the money twice.
        if (payment.reimburseById === undefined && payment.kind !== "refund")
          payment.reimburseById = inheritedPayer(
            this.listBudgets(),
            account.reimburseById,
            {
              day: payment.paidOn,
              currency: payment.currency,
              kind: payment.kind,
              budgetId: payment.budgetId,
              offBudget: payment.offBudget,
            }
          )
      }
      if (input.refund && !input.replacesPaymentId)
        throw new ConflictError(
          "A prorated refund needs the subscription being replaced"
        )
      let replaced: Payment | null = null
      if (input.replacesPaymentId) {
        if (
          input.id ||
          payment.kind !== "subscription" ||
          payment.status !== "paid" ||
          payment.duplicateOfId
        )
          throw new ConflictError(
            "Only a new subscription can replace an earlier period"
          )
        const target = this.requirePayment(input.replacesPaymentId)
        if (target.accountId !== accountId)
          throw new ConflictError(
            "The replaced payment belongs to a different account"
          )
        if (
          target.kind !== "subscription" ||
          target.status !== "paid" ||
          target.duplicateOfId
        )
          throw new ConflictError(
            "Only a paid subscription period can be replaced"
          )
        const account = this.requireAccount(accountId)
        const oldStart = target.periodStart ?? target.paidOn
        const oldEnd =
          target.periodEnd ??
          addInterval(oldStart, account.intervalUnit, account.intervalCount)
        const changeDay = payment.periodStart ?? payment.paidOn
        if (changeDay < oldStart)
          throw new ConflictError(
            "The new plan cannot start before the replaced period started"
          )
        if (changeDay >= oldEnd)
          throw new ConflictError(
            "The replaced period already ended before the new plan starts"
          )
        this.updatePayment(target.id, {
          periodStart: oldStart,
          periodEnd: changeDay,
        })
        replaced = target as Payment
      }

      const saved = input.id
        ? this.updatePayment(input.id, payment)
        : this.createPayment(payment)

      if (replaced && input.refund) {
        const fromBalance = Boolean(input.refund.fromBalance)
        this.createPayment({
          accountId,
          planId: null,
          kind: "refund",
          status: input.refund.status,
          paidOn: input.refund.paidOn ?? payment.paidOn,
          amountMinor: input.refund.amountMinor,
          currency: input.refund.currency,
          faceAmountMinor: input.refund.faceAmountMinor ?? null,
          faceCurrency: input.refund.faceCurrency ?? null,
          seats: 1,
          refundOfId: replaced.id,
          fromBalance,
          methodId: fromBalance
            ? null
            : input.refund.methodId !== undefined
              ? input.refund.methodId
              : replaced.methodId,
          externalId: input.refund.externalId ?? null,
          note: input.refund.note ?? null,
        })
      }

      if (
        input.endRefundedPeriod &&
        saved.kind === "refund" &&
        saved.refundOfId &&
        !saved.duplicateOfId &&
        (saved.status === "paid" || saved.status === "pending")
      ) {
        const target = this.requirePayment(saved.refundOfId)
        if (target.kind === "subscription") {
          const targetAccount = this.requireAccount(target.accountId)
          const oldStart = target.periodStart ?? target.paidOn
          const oldEnd =
            target.periodEnd ??
            addInterval(
              oldStart,
              targetAccount.intervalUnit,
              targetAccount.intervalCount
            )
          const full =
            (target.amountMinor > 0 &&
              saved.currency === target.currency &&
              saved.amountMinor >= target.amountMinor) ||
            (target.faceAmountMinor != null &&
              target.faceAmountMinor > 0 &&
              target.faceCurrency != null &&
              ((saved.faceCurrency === target.faceCurrency &&
                (saved.faceAmountMinor ?? 0) >= target.faceAmountMinor) ||
                (saved.currency === target.faceCurrency &&
                  saved.amountMinor >= target.faceAmountMinor)))
          const cutDay = full
            ? oldStart
            : saved.paidOn < oldStart
              ? oldStart
              : saved.paidOn
          if (cutDay < oldEnd)
            this.updatePayment(target.id, {
              periodStart: oldStart,
              periodEnd: cutDay,
            })
        }
      }
      return saved
    })
  }

  /* ------------------------------- Budgets ------------------------------- */

  /**
   * Budgets with their amounts, each month's period start resolved: a row
   * without a day of its own follows the row before it, and the first
   * without one starts on the 1st.
   */
  listBudgets(): Budget[] {
    const key = this.ensureBudgetsWatch()
      ? `${this.budgetsRevStmt!.get()}:${this.dataVersion()}`
      : null
    if (key !== null && this.budgetsCache?.key === key)
      return this.budgetsCache.value.slice()
    const amounts = this.db
      .select()
      .from(budgetAmounts)
      .orderBy(asc(budgetAmounts.budgetId), asc(budgetAmounts.fromMonth))
      .all()
    const ends = this.db
      .select()
      .from(budgetMonthEnds)
      .orderBy(asc(budgetMonthEnds.budgetId), asc(budgetMonthEnds.month))
      .all()
    const amountsByBudget = new Map<string, Budget["amounts"]>()
    for (const a of amounts) {
      let rows = amountsByBudget.get(a.budgetId)
      if (!rows) amountsByBudget.set(a.budgetId, (rows = []))
      rows.push({
        fromMonth: a.fromMonth,
        startDay: a.startDay ?? rows.at(-1)?.startDay ?? 1,
        ownStart: a.startDay !== null,
        amountMinor: a.amountMinor,
      })
    }
    const endsByBudget = new Map<string, Budget["ends"]>()
    for (const e of ends) {
      let rows = endsByBudget.get(e.budgetId)
      if (!rows) endsByBudget.set(e.budgetId, (rows = []))
      rows.push({ month: e.month, endsOn: e.endsOn })
    }
    const list = this.db
      .select()
      .from(budgets)
      .orderBy(asc(budgets.createdAt), asc(budgets.id))
      .all()
      .map((b) => ({
        id: b.id,
        name: b.name,
        partyId: b.partyId,
        scope: b.scope,
        currencies: b.currencies,
        currency: b.currency,
        createdAt: b.createdAt,
        amounts: amountsByBudget.get(b.id) ?? [],
        ends: endsByBudget.get(b.id) ?? [],
      }))
    if (key !== null && !this.db.$client.inTransaction) {
      this.budgetsCache = { key, value: list }
      return list.slice()
    }
    return list
  }

  /**
   * Budgets as they are written, with the day left out where the month
   * follows the one before it: what a backup carries, so a restored
   * ledger answers the next edit the way this one would.
   */
  listBudgetsAsWritten() {
    return this.listBudgets().map((b) => ({
      ...b,
      amounts: b.amounts.map((a) => ({
        fromMonth: a.fromMonth,
        startDay: a.ownStart ? a.startDay : null,
        amountMinor: a.amountMinor,
      })),
    }))
  }

  private requireBudget(id: string): Budget {
    const budget = this.listBudgets().find((b) => b.id === id)
    if (!budget) throw new NotFoundError("Budget not found")
    return budget
  }

  /** The current month on the workspace's clock. */
  private currentMonth() {
    return monthKey(today(this.getSettings().timeZone))
  }

  /** Every charge counts toward at most one budget. */
  private checkBudgets() {
    const overlap = findOverlap(this.listBudgets())
    if (overlap)
      throw new ConflictError(
        `Two budgets would count the same charges from ${overlap.day}. Stop one of them before that day, or narrow its currencies.`,
        { budgets: [overlap.a.id, overlap.b.id], day: overlap.day }
      )
  }

  private requireParty(id: string | null | undefined) {
    if (
      id &&
      !this.db
        .select({ id: parties.id })
        .from(parties)
        .where(eq(parties.id, id))
        .get()
    )
      throw new NotFoundError("Party not found")
  }

  /**
   * Every end a budget names is the end its period actually has: on or
   * after the day it starts and before the next period begins. A write
   * that would leave one cut short or past its start, here or in a month
   * whose neighbours moved, is refused rather than quietly reshaped.
   */
  private checkEnds(budget: Budget) {
    for (const end of budget.ends) {
      const period = periodOf(budget, end.month)
      if (period && period.to === end.endsOn && end.endsOn >= period.from)
        continue
      const next = periodStart(budget, nextMonth(end.month))
      throw new ConflictError(
        period
          ? `The period of ${end.month} is set to end on ${end.endsOn}, but it starts on ${period.from} and the next one starts on ${next}. Move its end or the next start first.`
          : `The budget has no period in ${end.month} to end on ${end.endsOn}. Give that month an amount first.`,
        { month: end.month, endsOn: end.endsOn, nextStart: next }
      )
    }
  }

  /**
   * A month's end is its own: on or after the day its period starts, and
   * no later than the month after it, where a late start can carry it.
   */
  private checkEnd(month: string, begins: string, endsOn: string) {
    if (endsOn < begins || monthKey(endsOn) > nextMonth(month))
      throw new ConflictError(
        `A month's period ends between the day it starts, ${begins}, and the end of the month after it.`,
        { begins }
      )
  }

  createBudget(input: z.output<typeof budgetInput>): Budget {
    return this.transaction(() => {
      if (input.endsOn)
        this.checkEnd(
          input.fromMonth,
          clampDay(input.fromMonth, input.startDay ?? 1),
          input.endsOn
        )
      this.requireParty(input.partyId)
      const id = randomUUID()
      this.db
        .insert(budgets)
        .values({
          id,
          name: input.name?.trim() || null,
          partyId: input.partyId ?? null,
          scope: input.scope,
          currencies: input.scope === "manual" ? [] : (input.currencies ?? []),
          currency: input.currency,
        })
        .run()
      this.db
        .insert(budgetAmounts)
        .values({
          budgetId: id,
          fromMonth: input.fromMonth,
          startDay: input.startDay ?? null,
          amountMinor: input.amountMinor,
        })
        .run()
      if (input.endsOn)
        this.db
          .insert(budgetMonthEnds)
          .values({
            budgetId: id,
            month: input.fromMonth,
            endsOn: input.endsOn,
          })
          .run()
      this.checkBudgets()
      const created = this.requireBudget(id)
      this.checkEnds(created)
      this.audit("budget", id, "create", null, created)
      return created
    })
  }

  /**
   * Renames a budget, or changes its rule while it has no past: the rule
   * decides what past months counted, so changing it then would rewrite
   * them. Stop the budget and start another one instead.
   */
  updateBudget(id: string, patch: z.output<typeof budgetPatch>): Budget {
    return this.transaction(() => {
      const before = this.requireBudget(id)
      const rule = {
        partyId: patch.partyId,
        scope: patch.scope,
        currencies: patch.currencies,
        currency: patch.currency,
      }
      const changes = Object.entries(rule).some(
        ([key, value]) =>
          value !== undefined &&
          JSON.stringify(value) !==
            JSON.stringify(before[key as keyof typeof rule])
      )
      const first = firstMonth(before)
      if (changes && first !== null && first < this.currentMonth())
        throw new ConflictError(
          "This budget already counted past months. Stop it and start a new one to change what it counts."
        )
      this.requireParty(patch.partyId)
      const scope = patch.scope ?? before.scope
      this.db
        .update(budgets)
        .set({
          ...(patch.name !== undefined
            ? { name: patch.name?.trim() || null }
            : {}),
          ...(patch.partyId !== undefined ? { partyId: patch.partyId } : {}),
          scope,
          currencies:
            scope === "manual" ? [] : (patch.currencies ?? before.currencies),
          ...(patch.currency ? { currency: patch.currency } : {}),
          updatedAt: now(),
        })
        .where(eq(budgets.id, id))
        .run()
      this.checkBudgets()
      const after = this.requireBudget(id)
      this.audit("budget", id, "update", before, after)
      return after
    })
  }

  /**
   * Sets the amount from a month on (until the next change), the day its
   * periods start and the day they end. Without a day, the month keeps
   * the one it had, so changing an amount never moves a period; with one,
   * the months that never got a day of their own follow it. A month given
   * a start of its own and no end runs until the next period starts.
   *
   * Null stops the budget. A stop ends a period, so it takes effect where
   * that period begins, never on a day of the caller's choosing and never
   * on a period that has already begun: the days a budget counted stay
   * counted, and the months before it keep their amounts.
   */
  setBudgetAmount(
    id: string,
    input: z.output<typeof budgetAmountInput>,
    /** Off inside setBudgetMonth, which checks and records once. */
    { checkEnds = true, record = true } = {}
  ) {
    return this.transaction(() => {
      const before = this.requireBudget(id)
      const existing = before.amounts.find(
        (a) => a.fromMonth === input.fromMonth
      )
      const existed = existing !== undefined
      // What the month starts on today, and what it keeps when no day is
      // given: a row of its own, else the day it follows.
      const earlier = before.amounts
        .filter((a) => a.fromMonth < input.fromMonth)
        .at(-1)
      const was = existing?.startDay ?? earlier?.startDay ?? 1
      const stopping = input.amountMinor === null
      // Stopping a month no amount covers writes no boundary of its own,
      // which would stand in the way of starting again later; what was
      // scheduled after it still goes, because stopping stops.
      if (stopping && amountIn(before, input.fromMonth) === null) {
        const scheduled = before.amounts.filter(
          (a) => a.fromMonth > input.fromMonth && a.amountMinor !== null
        )
        if (scheduled.length === 0) return before
        // Only what has yet to begin can be called off; a month the budget
        // is already counting is stopped from that month itself.
        const begun = scheduled
          .map((a) => clampDay(a.fromMonth, a.startDay))
          .find((day) => day <= today(this.getSettings().timeZone))
        if (begun !== undefined)
          throw new ConflictError(
            `This budget runs again from ${begun}; the days it counted keep what they counted. Stop it from a month that has not begun.`,
            { began: begun }
          )
        this.db
          .delete(budgetAmounts)
          .where(
            and(
              eq(budgetAmounts.budgetId, id),
              sql`${budgetAmounts.fromMonth} > ${input.fromMonth}`
            )
          )
          .run()
        this.dropEnds(id, input.fromMonth)
        const after = this.requireBudget(id)
        if (record) this.audit("budget", id, "amount", before, after)
        return after
      }
      // A day given for a month is that month's own, whether or not it
      // moves the period. When it falls where the month already begins,
      // the day already written stands, so the same request twice leaves
      // the same ledger and a short month that moved a day (the 31st in
      // February) is not rewritten as the 28th.
      const sameStart =
        input.startDay !== undefined &&
        (existing === undefined
          ? // Nothing is written for this month yet, so the day asked for
            // is the day it takes, even where a short month would put it
            // on the same date as the one it follows.
            input.startDay === was
          : clampDay(input.fromMonth, input.startDay) ===
            clampDay(input.fromMonth, existing.startDay))
      // A stop that has taken effect is a boundary: starting the budget
      // again takes it back from that very day (the owner undoing a stop)
      // or from a month after it, never from a later day of the same
      // month, which would hand the days between to the month before.
      if (
        !stopping &&
        existing?.amountMinor === null &&
        input.startDay !== undefined &&
        !sameStart
      ) {
        const stopped = clampDay(input.fromMonth, existing.startDay)
        if (stopped <= today(this.getSettings().timeZone))
          throw new ConflictError(
            `This budget stopped on ${stopped}. Start it again from that day or from a later month.`,
            { stopped }
          )
      }
      // A stop ends the month's period where it begins, whatever day the
      // caller names, and writes that day down so later edits leave this
      // boundary where it is. Everything else keeps the day the month
      // follows unless another is given, and the months that follow it
      // move along with it; a move that would carry a start past a
      // month's end is refused (checkEnds) rather than reshaped.
      const startDay = stopping
        ? was
        : input.startDay === undefined
          ? null
          : sameStart
            ? was
            : input.startDay
      if (stopping) {
        const begins = clampDay(input.fromMonth, was)
        if (begins <= today(this.getSettings().timeZone))
          throw new ConflictError(
            `A budget stops where one of its months begins, and this one began on ${begins}; the days it counted keep what they counted. Stop it from a month that has not begun.`,
            { began: begins }
          )
        // Already stopped before this month: there is nothing to end, and
        // a second boundary would only stand in the way of starting again.
        if (amountIn(before, previousMonth(input.fromMonth)) === null) {
          this.db
            .delete(budgetAmounts)
            .where(
              and(
                eq(budgetAmounts.budgetId, id),
                sql`${budgetAmounts.fromMonth} >= ${input.fromMonth}`
              )
            )
            .run()
          this.dropEnds(id, input.fromMonth)
          const after = this.requireBudget(id)
          if (record) this.audit("budget", id, "amount", before, after)
          return after
        }
      }
      const row = and(
        eq(budgetAmounts.budgetId, id),
        eq(budgetAmounts.fromMonth, input.fromMonth)
      )
      this.db
        .insert(budgetAmounts)
        .values({
          budgetId: id,
          fromMonth: input.fromMonth,
          startDay,
          amountMinor: input.amountMinor,
        })
        .onConflictDoUpdate({
          target: [budgetAmounts.budgetId, budgetAmounts.fromMonth],
          set: {
            // Without a day of its own the month keeps the one it had.
            ...(startDay === null ? {} : { startDay }),
            amountMinor: input.amountMinor,
            updatedAt: now(),
          },
        })
        .run()
      // Stopping stops: amounts scheduled after it go too. A positive
      // amount keeps later rows, scheduled changes included.
      if (stopping) {
        this.db
          .delete(budgetAmounts)
          .where(
            and(
              eq(budgetAmounts.budgetId, id),
              sql`${budgetAmounts.fromMonth} > ${input.fromMonth}`
            )
          )
          .run()
        // A stopped month has no period to end, nor do the ones after it.
        this.dropEnds(id, input.fromMonth)
      }
      // A new row that repeats the amount before it and takes no day of
      // its own says nothing. A row that was there stays: it holds later
      // months apart from the one before, and so does a day chosen for
      // this month or written down by a stop.
      const previous = before.amounts
        .filter((a) => a.fromMonth < input.fromMonth)
        .at(-1)
      if (
        !existed &&
        startDay === null &&
        (previous?.amountMinor ?? null) === input.amountMinor
      )
        this.db.delete(budgetAmounts).where(row).run()
      this.checkBudgets()
      const after = this.requireBudget(id)
      if (checkEnds) this.checkEnds(after)
      if (record) this.audit("budget", id, "amount", before, after)
      return after
    })
  }

  /** Takes away the ends of a month and the ones after it. */
  private dropEnds(id: string, fromMonth: string) {
    this.db
      .delete(budgetMonthEnds)
      .where(
        and(
          eq(budgetMonthEnds.budgetId, id),
          sql`${budgetMonthEnds.month} >= ${fromMonth}`
        )
      )
      .run()
  }

  /**
   * Ends one month's period on a day before the next one starts (that
   * month's money ran out), or with null lets it run until then again.
   * The amounts are untouched: an end belongs to its month alone.
   */
  setBudgetEnd(
    id: string,
    input: z.output<typeof budgetEndInput>,
    { checkEnds = true, record = true } = {}
  ) {
    return this.transaction(() => {
      const before = this.requireBudget(id)
      const where = and(
        eq(budgetMonthEnds.budgetId, id),
        eq(budgetMonthEnds.month, input.month)
      )
      if (input.endsOn === null)
        this.db.delete(budgetMonthEnds).where(where).run()
      else {
        if (
          before.ends.length >= MAX_BUDGET_ENDS &&
          !before.ends.some((e) => e.month === input.month)
        )
          throw new ConflictError(
            `A budget keeps at most ${MAX_BUDGET_ENDS} months that end early.`
          )
        const period = periodOf(before, input.month)
        if (!period)
          throw new ConflictError(
            `The budget has no period in ${input.month} to end. Give that month an amount first.`
          )
        this.checkEnd(input.month, period.from, input.endsOn)
        this.db
          .insert(budgetMonthEnds)
          .values({ budgetId: id, month: input.month, endsOn: input.endsOn })
          .onConflictDoUpdate({
            target: [budgetMonthEnds.budgetId, budgetMonthEnds.month],
            set: { endsOn: input.endsOn, updatedAt: now() },
          })
          .run()
      }
      const after = this.requireBudget(id)
      if (checkEnds) this.checkEnds(after)
      if (record) this.audit("budget", id, "end", before, after)
      return after
    })
  }

  /**
   * One month of a budget in a single step: its amount and start, then
   * its end, checked together, so moving both never has to pass through a
   * state where one refuses the other.
   */
  setBudgetMonth(id: string, input: z.output<typeof budgetMonthInput>) {
    return this.transaction(() => {
      const before = this.requireBudget(id)
      const inner = { checkEnds: false, record: false }
      if (input.amount) this.setBudgetAmount(id, input.amount, inner)
      if (input.end) this.setBudgetEnd(id, input.end, inner)
      const after = this.requireBudget(id)
      this.checkEnds(after)
      this.audit("budget", id, "month", before, after)
      return after
    })
  }

  /**
   * Deletes a budget nothing depends on: no assigned charges and no past
   * months (those would change). Otherwise stop it from a month.
   */
  deleteBudget(id: string) {
    this.transaction(() => {
      const before = this.requireBudget(id)
      const first = firstMonth(before)
      if (first !== null && first < this.currentMonth())
        throw new ConflictError(
          "This budget already counted past months. Stop it instead."
        )
      const assigned =
        this.db
          .select({ id: payments.id })
          .from(payments)
          .where(eq(payments.budgetId, id))
          .get() ??
        this.db
          .select({ id: entries.id })
          .from(entries)
          .where(eq(entries.budgetId, id))
          .get()
      if (assigned)
        throw new ConflictError(
          "Charges are assigned to this budget. Move them first or stop the budget."
        )
      this.db.delete(budgets).where(eq(budgets.id, id)).run()
      this.audit("budget", id, "delete", before, null)
    })
  }

  /* ------------------------- Methods and parties ------------------------ */

  private static readonly METHOD_COLUMNS = {
    id: paymentMethods.id,
    label: paymentMethods.label,
    kind: paymentMethods.kind,
    institution: paymentMethods.institution,
    last4: paymentMethods.last4,
    currency: paymentMethods.currency,
    accountId: paymentMethods.accountId,
    archivedAt: paymentMethods.archivedAt,
  }

  private static readonly PARTY_COLUMNS = {
    id: parties.id,
    name: parties.name,
    currency: parties.currency,
    note: parties.note,
    locale: parties.locale,
    paymentDetails: parties.paymentDetails,
    archivedAt: parties.archivedAt,
  }

  listMethods(): PaymentMethod[] {
    return this.db
      .select(Store.METHOD_COLUMNS)
      .from(paymentMethods)
      .orderBy(asc(sql`lower(${paymentMethods.label})`))
      .all()
  }

  getMethod(id: string): PaymentMethod | null {
    return (
      this.db
        .select(Store.METHOD_COLUMNS)
        .from(paymentMethods)
        .where(eq(paymentMethods.id, id))
        .get() ?? null
    )
  }

  createMethod(input: z.output<typeof methodInput>): PaymentMethod {
    const id = randomUUID()
    const { archived, ...rest } = input
    this.db
      .insert(paymentMethods)
      .values({ id, ...rest, archivedAt: archived ? now() : null })
      .run()
    this.audit("method", id, "create", null, rest)
    return this.getMethod(id)!
  }

  updateMethod(id: string, patch: z.output<typeof methodPatch>): PaymentMethod {
    const before = this.getMethod(id)
    if (!before) throw new NotFoundError("Payment method not found")
    const { archived, ...rest } = patch
    // A card that draws on an account is charged in the account's currency.
    if (before.accountId && rest.currency !== undefined) {
      const account = this.db
        .select({ name: moneyAccounts.name, currency: moneyAccounts.currency })
        .from(moneyAccounts)
        .where(eq(moneyAccounts.id, before.accountId))
        .get()
      if (account && rest.currency !== account.currency)
        throw new ConflictError(
          `This card draws on ${account.name}, which is in ${account.currency}`
        )
    }
    const values: Partial<typeof paymentMethods.$inferInsert> = {
      ...rest,
      updatedAt: now(),
    }
    if (archived !== undefined)
      values.archivedAt = archived ? (before.archivedAt ?? now()) : null
    this.db
      .update(paymentMethods)
      .set(values)
      .where(eq(paymentMethods.id, id))
      .run()
    this.audit("method", id, "update", before, values)
    return this.getMethod(id)!
  }

  deleteMethod(id: string) {
    this.transaction(() => {
      // Payments keep their history; they just lose the card reference.
      this.db
        .update(payments)
        .set({ methodId: null })
        .where(eq(payments.methodId, id))
        .run()
      this.db
        .update(accounts)
        .set({ defaultMethodId: null })
        .where(eq(accounts.defaultMethodId, id))
        .run()
      this.db
        .update(entries)
        .set({ methodId: null })
        .where(eq(entries.methodId, id))
        .run()
      // An undone import must not bring the card back.
      this.db
        .update(entries)
        .set({ handMethodId: null })
        .where(eq(entries.handMethodId, id))
        .run()
      this.db.delete(paymentMethods).where(eq(paymentMethods.id, id)).run()
      this.audit("method", id, "delete", null, null)
    })
  }

  listParties(): Party[] {
    return this.db
      .select(Store.PARTY_COLUMNS)
      .from(parties)
      .orderBy(asc(sql`lower(${parties.name})`))
      .all()
      .map((p) => ({ ...p, locale: isLocale(p.locale) ? p.locale : null }))
  }

  getParty(id: string): Party | null {
    const row = this.db
      .select(Store.PARTY_COLUMNS)
      .from(parties)
      .where(eq(parties.id, id))
      .get()
    return row
      ? { ...row, locale: isLocale(row.locale) ? row.locale : null }
      : null
  }

  createParty(input: z.output<typeof partyInput>): Party {
    const id = randomUUID()
    const { archived, ...rest } = input
    try {
      this.db
        .insert(parties)
        .values({ id, ...rest, archivedAt: archived ? now() : null })
        .run()
    } catch (error) {
      if (this.uniqueViolation(error))
        throw new ConflictError("A payer with this name already exists")
      throw error
    }
    this.audit("party", id, "create", null, rest)
    return this.getParty(id)!
  }

  updateParty(id: string, patch: z.output<typeof partyPatch>): Party {
    const before = this.getParty(id)
    if (!before) throw new NotFoundError("Party not found")
    const { archived, ...rest } = patch
    const values: Partial<typeof parties.$inferInsert> = {
      ...rest,
      updatedAt: now(),
    }
    if (archived !== undefined)
      values.archivedAt = archived ? (before.archivedAt ?? now()) : null
    try {
      this.db.update(parties).set(values).where(eq(parties.id, id)).run()
    } catch (error) {
      if (this.uniqueViolation(error))
        throw new ConflictError("A payer with this name already exists")
      throw error
    }
    this.audit("party", id, "update", before, values)
    return this.getParty(id)!
  }

  deleteParty(id: string) {
    const used =
      (this.db
        .select({ c: sql<number>`count(*)` })
        .from(claims)
        .where(eq(claims.partyId, id))
        .get()?.c ?? 0) +
      (this.db
        .select({ c: sql<number>`count(*)` })
        .from(paybacks)
        .where(eq(paybacks.partyId, id))
        .get()?.c ?? 0)
    if (used)
      throw new ConflictError(
        "This payer has requests. Delete them first or archive the payer."
      )
    if (
      this.db
        .select({ id: budgets.id })
        .from(budgets)
        .where(eq(budgets.partyId, id))
        .get()
    )
      throw new ConflictError(
        "This payer funds a budget. Archive the payer instead."
      )
    this.transaction(() => {
      this.db
        .update(payments)
        .set({ reimburseById: null })
        .where(eq(payments.reimburseById, id))
        .run()
      this.db
        .update(accounts)
        .set({ reimburseById: null })
        .where(eq(accounts.reimburseById, id))
        .run()
      // Columns added by ALTER TABLE cannot cascade in SQLite; clear them here.
      this.db
        .update(splits)
        .set({ reimburseById: null })
        .where(eq(splits.reimburseById, id))
        .run()
      this.db
        .update(splits)
        .set({ partyId: null })
        .where(eq(splits.partyId, id))
        .run()
      this.db
        .update(rules)
        .set({ partyId: null })
        .where(eq(rules.partyId, id))
        .run()
      this.db.delete(parties).where(eq(parties.id, id)).run()
      this.audit("party", id, "delete", null, null)
    })
  }

  /* ------------------------------- Claims -------------------------------- */

  private claimStmts?: {
    allClaims: Database.Statement
    oneClaim: Database.Statement
    partyClaims: Database.Statement
    allLines: Database.Statement
    oneLines: Database.Statement
    allSplitLines: Database.Statement
    oneSplitLines: Database.Statement
    allSettlements: Database.Statement
    oneSettlements: Database.Statement
    partyLines: Database.Statement
    partySplitLines: Database.Statement
    partySettlements: Database.Statement
  }
  private paybackStmts?: {
    allPaybacks: Database.Statement
    allAllocations: Database.Statement
  }
  private reimbursableSplitsCountStmt?: Database.Statement

  private getClaimStmts() {
    if (!this.claimStmts) {
      const s = this.db.$client
      this.claimStmts = {
        allClaims: s.prepare(
          `select id, party_id as partyId, currency, requested_on as requestedOn, note, number
           from claims order by requested_on desc, created_at desc`
        ),
        oneClaim: s.prepare(
          `select id, party_id as partyId, currency, requested_on as requestedOn, note, number
           from claims where id = ?`
        ),
        partyClaims: s.prepare(
          `select id, party_id as partyId, currency, requested_on as requestedOn, note, number
           from claims where party_id = ? order by requested_on desc, created_at desc`
        ),
        allLines: s.prepare(
          `select claim_id as claimId, payment_id as paymentId, amount_minor as amountMinor
           from claim_lines order by rowid asc`
        ),
        oneLines: s.prepare(
          `select claim_id as claimId, payment_id as paymentId, amount_minor as amountMinor
           from claim_lines where claim_id = ? order by rowid asc`
        ),
        partyLines: s.prepare(
          `select l.claim_id as claimId, l.payment_id as paymentId, l.amount_minor as amountMinor
           from claim_lines l join claims c on c.id = l.claim_id
           where c.party_id = ? order by l.rowid asc`
        ),
        allSplitLines: s.prepare(
          `select claim_id as claimId, split_id as splitId, amount_minor as amountMinor
           from claim_split_lines order by rowid asc`
        ),
        oneSplitLines: s.prepare(
          `select claim_id as claimId, split_id as splitId, amount_minor as amountMinor
           from claim_split_lines where claim_id = ? order by rowid asc`
        ),
        partySplitLines: s.prepare(
          `select l.claim_id as claimId, l.split_id as splitId, l.amount_minor as amountMinor
           from claim_split_lines l join claims c on c.id = l.claim_id
           where c.party_id = ? order by l.rowid asc`
        ),
        allSettlements: s.prepare(
          `select st.id, st.claim_id as claimId, st.payback_id as paybackId,
                  st.received_on as receivedOn, st.amount_minor as amountMinor,
                  st.source_minor as sourceMinor, coalesce(st.note, p.note) as note
           from settlements st left join paybacks p on p.id = st.payback_id
           order by st.received_on asc, st.created_at asc`
        ),
        oneSettlements: s.prepare(
          `select st.id, st.claim_id as claimId, st.payback_id as paybackId,
                  st.received_on as receivedOn, st.amount_minor as amountMinor,
                  st.source_minor as sourceMinor, coalesce(st.note, p.note) as note
           from settlements st left join paybacks p on p.id = st.payback_id
           where st.claim_id = ?
           order by st.received_on asc, st.created_at asc`
        ),
        partySettlements: s.prepare(
          `select st.id, st.claim_id as claimId, st.payback_id as paybackId,
                  st.received_on as receivedOn, st.amount_minor as amountMinor,
                  st.source_minor as sourceMinor, coalesce(st.note, p.note) as note
           from settlements st
           join claims c on c.id = st.claim_id
           left join paybacks p on p.id = st.payback_id
           where c.party_id = ?
           order by st.received_on asc, st.created_at asc`
        ),
      }
    }
    return this.claimStmts
  }

  listClaims(): Claim[] {
    return this.readClaims()
  }

  /** One request, read by its key (a share link, a document). */
  getClaim(id: string): Claim | null {
    return this.readClaims({ id })[0] ?? null
  }

  /** Every request, or one by id or party, with its lines and money received. */
  private readClaims(filter?: { id?: string; partyId?: string }): Claim[] {
    type ClaimRow = {
      id: string
      partyId: string
      currency: string
      requestedOn: string
      note: string | null
      number: number
    }
    type LineRow = {
      claimId: string
      paymentId: string
      amountMinor: number
    }
    type SplitLineRow = {
      claimId: string
      splitId: string
      amountMinor: number
    }
    type SettlementRow = {
      id: string
      claimId: string
      paybackId: string
      receivedOn: string
      amountMinor: number
      sourceMinor: number
      note: string | null
    }
    const stmts = this.getClaimStmts()
    let rows: ClaimRow[]
    let lines: LineRow[]
    let splitLines: SplitLineRow[]
    let received: SettlementRow[]
    if (filter?.id !== undefined) {
      rows = stmts.oneClaim.all(filter.id) as ClaimRow[]
      if (!rows.length) return []
      lines = stmts.oneLines.all(filter.id) as LineRow[]
      splitLines = stmts.oneSplitLines.all(filter.id) as SplitLineRow[]
      received = stmts.oneSettlements.all(filter.id) as SettlementRow[]
    } else if (filter?.partyId !== undefined) {
      rows = stmts.partyClaims.all(filter.partyId) as ClaimRow[]
      if (!rows.length) return []
      lines = stmts.partyLines.all(filter.partyId) as LineRow[]
      splitLines = stmts.partySplitLines.all(filter.partyId) as SplitLineRow[]
      received = stmts.partySettlements.all(filter.partyId) as SettlementRow[]
    } else {
      rows = stmts.allClaims.all() as ClaimRow[]
      if (!rows.length) return []
      lines = stmts.allLines.all() as LineRow[]
      splitLines = stmts.allSplitLines.all() as SplitLineRow[]
      received = stmts.allSettlements.all() as SettlementRow[]
    }
    // Grouped once by request, in the order read.
    const group = <T extends { claimId: string }>(list: T[]) => {
      const by = new Map<string, T[]>()
      for (const item of list) {
        const own = by.get(item.claimId)
        if (own) own.push(item)
        else by.set(item.claimId, [item])
      }
      return by
    }
    const linesOf = group(lines)
    const splitLinesOf = group(splitLines)
    const receivedOf = group(received)
    return rows.map((c) => {
      const own = [
        ...(linesOf.get(c.id) ?? []).map((l) => ({
          paymentId: l.paymentId as string | null,
          splitId: null as string | null,
          amountMinor: l.amountMinor,
        })),
        ...(splitLinesOf.get(c.id) ?? []).map((l) => ({
          paymentId: null,
          splitId: l.splitId,
          amountMinor: l.amountMinor,
        })),
      ]
      const paid = receivedOf.get(c.id) ?? []
      let totalMinor = 0
      for (const l of own) totalMinor += l.amountMinor
      let receivedMinor = 0
      for (const r of paid) receivedMinor += r.amountMinor
      return {
        id: c.id,
        partyId: c.partyId,
        currency: c.currency,
        requestedOn: c.requestedOn,
        note: c.note,
        number: c.number,
        lines: own,
        settlements: paid,
        totalMinor,
        receivedMinor,
        outstandingMinor: Math.max(totalMinor - receivedMinor, 0),
        status:
          receivedMinor <= 0
            ? "requested"
            : receivedMinor >= totalMinor
              ? "settled"
              : "partial",
      }
    })
  }

  /** Whether a payment is part of some claim (the unique payment index). */
  isClaimedPayment(id: string): boolean {
    return !!this.db
      .select({ id: claimLines.paymentId })
      .from(claimLines)
      .where(eq(claimLines.paymentId, id))
      .get()
  }

  /** Payment ids that are already part of some claim. */
  claimedPaymentIds(): Set<string> {
    return new Set(
      this.db
        .select({ id: claimLines.paymentId })
        .from(claimLines)
        .all()
        .map((r) => r.id)
    )
  }

  /** Statement splits that are already part of some claim. */
  claimedSplitIds(): Set<string> {
    return new Set(
      this.db
        .select({ id: claimSplitLines.splitId })
        .from(claimSplitLines)
        .all()
        .map((r) => r.id)
    )
  }

  /**
   * Count of unrequested reimbursable statement lines, matching
   * `reimbursableSplits().length` without hydrating entry rows or raw JSON.
   */
  countReimbursableSplits(): number {
    this.reimbursableSplitsCountStmt ??= this.db.$client
      .prepare(
        `select count(*) from splits s
         join entries e on e.id = s.entry_id
         where s.reimburse_by_id is not null
           and e.state = 'posted'
           and not exists (select 1 from claim_split_lines c where c.split_id = s.id)
           and (-s.amount_minor - coalesce((select sum(sh.amount_minor) from splits sh where sh.share_of is not null and sh.share_of = s.id), 0)) != 0`
      )
      .pluck()
    return (this.reimbursableSplitsCountStmt.get() as number) ?? 0
  }

  /**
   * Statement lines someone promised to pay back and that are not requested
   * yet: posted spending (or its refunds) marked with a payer. Amounts are
   * positive for money owed.
   */
  reimbursableSplits(partyId?: string) {
    const rows = this.db
      .select({
        splitId: splits.id,
        partyId: splits.reimburseById,
        amountMinor: splits.amountMinor,
        occurredOn: entries.occurredOn,
        createdAt: entries.createdAt,
        currency: entries.currency,
        payee: entries.payee,
        counterparty: entries.counterparty,
        description: entries.description,
      })
      .from(splits)
      .innerJoin(entries, eq(entries.id, splits.entryId))
      .where(
        and(
          sql`${splits.reimburseById} is not null`,
          partyId ? eq(splits.reimburseById, partyId) : undefined,
          eq(entries.state, "posted"),
          sql`not exists (select 1 from ${claimSplitLines} where ${claimSplitLines.splitId} = ${splits.id})`
        )
      )
      .all()
    if (rows.length === 0) return []
    // Friends' shares already paid part of a bill; only the rest is owed.
    const shared = new Map<string, number>()
    const ids = rows.map((r) => r.splitId)
    for (let i = 0; i < ids.length; i += 500) {
      for (const s of this.db
        .select({
          of: splits.shareOf,
          total: sql<number>`sum(${splits.amountMinor})`,
        })
        .from(splits)
        .where(
          and(
            sql`${splits.shareOf} is not null`,
            inArray(splits.shareOf, ids.slice(i, i + 500))
          )
        )
        .groupBy(splits.shareOf)
        .all()) {
        if (s.of !== null) shared.set(s.of, s.total)
      }
    }
    return rows
      .map((r) => ({
        splitId: r.splitId,
        partyId: r.partyId!,
        occurredOn: r.occurredOn,
        createdAt: r.createdAt,
        // Spending is negative on the statement; what is owed is its opposite,
        // less what friends sent back for it.
        owedMinor: -r.amountMinor - (shared.get(r.splitId) ?? 0),
        currency: r.currency,
        description: r.payee ?? r.counterparty ?? r.description,
      }))
      .filter((r) => r.owedMinor !== 0)
  }

  /**
   * The lines of a request in `currency`. Each snapshots its charge at the
   * rate of the charge day, so later rate changes never alter what was
   * asked for. Refunds count against the total.
   */
  private claimLinesFor(
    partyId: string,
    paymentIds: string[],
    splitIds: string[],
    currency: string,
    convert: Convert
  ) {
    const claimed = this.claimedPaymentIds()
    const open = new Map(
      this.reimbursableSplits(partyId).map((r) => [r.splitId, r])
    )
    const splitLines = [...new Set(splitIds)]
      .map((splitId) => {
        const line = open.get(splitId)
        if (!line)
          throw new ConflictError(
            "A statement line is not owed by this payer or is already requested"
          )
        const amount = convert(
          line.owedMinor,
          line.currency,
          currency,
          line.occurredOn
        )
        if (amount === null)
          throw new ConflictError(
            `No exchange rate for ${line.currency} on ${line.occurredOn}`
          )
        return { splitId, amountMinor: amount }
      })
      // A line worth less than one unit after conversion is not claimed (it stays open).
      .filter((l) => l.amountMinor !== 0)
    const lines = [...new Set(paymentIds)]
      .map((paymentId) => {
        const p = this.requirePayment(paymentId)
        if (claimed.has(paymentId))
          throw new ConflictError(
            "A payment is already part of another request"
          )
        if (p.status !== "paid" || p.duplicateOfId || p.fromBalance)
          throw new ConflictError("Only paid, counted charges can be requested")
        if (p.reimburseById !== partyId)
          throw new ConflictError("A charge is assigned to a different payer")
        const amount = convert(p.amountMinor, p.currency, currency, p.paidOn)
        if (amount === null)
          throw new ConflictError(
            `No exchange rate for ${p.currency} on ${p.paidOn}`
          )
        return {
          paymentId,
          amountMinor: p.kind === "refund" ? -amount : amount,
        }
      })
      // A payment worth less than one unit after conversion is not claimed (it stays open).
      .filter((l) => l.amountMinor !== 0)
    const totalMinor =
      lines.reduce((sum, l) => sum + l.amountMinor, 0) +
      splitLines.reduce((sum, l) => sum + l.amountMinor, 0)
    return { lines, splitLines, totalMinor }
  }

  /** Creates a claim (see claimLinesFor for how its lines are valued). */
  createClaim(input: z.output<typeof claimInput>, convert: Convert): Claim {
    return this.transaction(() => {
      if (!this.getParty(input.partyId))
        throw new NotFoundError("Party not found")
      if (input.paymentIds.length + (input.splitIds ?? []).length === 0)
        throw new ConflictError("Nothing to request")
      const { lines, splitLines, totalMinor } = this.claimLinesFor(
        input.partyId,
        input.paymentIds,
        input.splitIds ?? [],
        input.currency,
        convert
      )
      if (totalMinor <= 0)
        throw new ConflictError("The request total must be positive")
      const id = randomUUID()
      this.db
        .insert(claims)
        .values({
          id,
          number: this.nextClaimNumber(),
          partyId: input.partyId,
          currency: input.currency,
          requestedOn: input.requestedOn,
          note: input.note ?? null,
        })
        .run()
      for (const line of lines)
        this.db
          .insert(claimLines)
          .values({ claimId: id, ...line })
          .run()
      for (const line of splitLines)
        this.db
          .insert(claimSplitLines)
          .values({ claimId: id, ...line })
          .run()
      this.audit("claim", id, "create", null, { ...input, lines })
      return this.getClaim(id)!
    })
  }

  /** The next request number: one past the highest ever kept. */
  nextClaimNumber(): number {
    return (
      (this.db
        .select({ n: sql<number | null>`max(${claims.number})` })
        .from(claims)
        .get()?.n ?? 0) + 1
    )
  }

  deleteClaim(id: string) {
    this.transaction(() => {
      const claim = this.getClaim(id)
      if (!claim) throw new NotFoundError("Request not found")
      if (claim.settlements.length)
        throw new ConflictError("Undo the money received for it first")
      this.db.delete(claims).where(eq(claims.id, id)).run()
      this.audit("claim", id, "delete", claim, null)
    })
  }

  /** Every payback, newest first, with how it was applied. */
  listPaybacks(): Payback[] {
    if (!this.paybackStmts) {
      const s = this.db.$client
      this.paybackStmts = {
        allPaybacks: s.prepare(
          `select id, party_id as partyId, received_on as receivedOn,
                  amount_minor as amountMinor, currency, note,
                  created_claim_id as createdClaimId
           from paybacks order by received_on desc, created_at desc`
        ),
        // In the order the money was applied: oldest request first.
        allAllocations: s.prepare(
          `select st.id as settlementId, st.payback_id as paybackId,
                  st.claim_id as claimId, st.amount_minor as amountMinor,
                  st.source_minor as sourceMinor
           from settlements st join claims c on c.id = st.claim_id
           order by c.requested_on asc, c.created_at asc, c.id asc`
        ),
      }
    }
    const rows = this.paybackStmts.allPaybacks.all() as {
      id: string
      partyId: string
      receivedOn: string
      amountMinor: number
      currency: string
      note: string | null
      createdClaimId: string | null
    }[]
    if (!rows.length) return []
    const ordered = this.paybackStmts.allAllocations.all() as {
      settlementId: string
      paybackId: string
      claimId: string
      amountMinor: number
      sourceMinor: number
    }[]
    const parts = new Map<string, Payback["allocations"]>()
    for (const s of ordered) {
      let list = parts.get(s.paybackId)
      if (!list) parts.set(s.paybackId, (list = []))
      list.push({
        settlementId: s.settlementId,
        claimId: s.claimId,
        amountMinor: s.amountMinor,
        sourceMinor: s.sourceMinor,
      })
    }
    return rows.map((p) => {
      const allocations = parts.get(p.id) ?? []
      let used = 0
      for (const a of allocations) used += a.sourceMinor
      return {
        id: p.id,
        partyId: p.partyId,
        receivedOn: p.receivedOn,
        amountMinor: p.amountMinor,
        currency: p.currency,
        note: p.note,
        leftoverMinor: p.amountMinor - used,
        createdClaimId: p.createdClaimId,
        allocations,
      }
    })
  }

  /** Payments a payer owes that no request holds yet, oldest first. */
  private unrequestedPayments(partyId: string) {
    return this.listUnrequestedPayments(partyId).reverse()
  }

  /**
   * Paid charges someone is to pay back that no request holds yet (not
   * duplicates), newest first; of one payer when given.
   */
  listUnrequestedPayments(partyId?: string): Payment[] {
    return this.db
      .select()
      .from(payments)
      .where(this.unrequested(partyId))
      .orderBy(
        sql`${payments.paidOn} desc`,
        sql`${payments.createdAt} desc`,
        sql`${payments.id} desc`
      )
      .all() as Payment[]
  }

  countUnrequestedPayments(): number {
    return (
      this.db
        .select({ n: sql<number>`count(*)` })
        .from(payments)
        .where(this.unrequested())
        .get()?.n ?? 0
    )
  }

  private unrequested(partyId?: string) {
    return and(
      sql`${payments.reimburseById} is not null`,
      partyId ? eq(payments.reimburseById, partyId) : undefined,
      eq(payments.status, "paid"),
      sql`${payments.duplicateOfId} is null`,
      eq(payments.fromBalance, false),
      sql`not exists (select 1 from ${claimLines} where ${claimLines.paymentId} = ${payments.id})`
    )
  }

  /**
   * How money received from a payer would be applied; writes nothing.
   *
   * The money pays only what was chosen (`cover`): the chosen open requests
   * oldest first, then one new request of the chosen charges not requested
   * yet (each payment with its own refunds), made only if the money reaches
   * it. A request is settled when the money covers it in full (converted at
   * the rate of the day it arrived); the last one reached may be paid in
   * part. Whatever is left is the leftover, never applied to anything else.
   */
  planPayback(
    partyId: string,
    input: z.output<typeof paybackPreviewInput>,
    convert: Convert,
    fallbackCurrency: string
  ): PaybackPlan {
    const party = this.getParty(partyId)
    if (!party) throw new NotFoundError("Party not found")
    const partyCurrency = party.currency ?? fallbackCurrency
    const day = input.receivedOn
    const rate = (amount: number, from: string, to: string, on: string) => {
      if (from === to) return amount
      const value = convert(amount, from, to, on)
      if (value === null)
        throw new ConflictError(`No exchange rate for ${from}/${to} on ${on}`)
      return value
    }

    let remaining = input.amountMinor
    const allocations: PaybackPlan["allocations"] = []
    const apply = (
      claimId: string | null,
      currency: string,
      outstanding: number
    ) => {
      if (remaining <= 0) return
      // A debt never costs less than one minor unit of the money received.
      const need = Math.max(1, rate(outstanding, currency, input.currency, day))
      if (need <= remaining) {
        allocations.push({
          claimId,
          amountMinor: outstanding,
          currency,
          sourceMinor: need,
          partial: false,
        })
        remaining -= need
        return
      }
      // Less than it costs never settles it, even when rounding says so.
      const credited = Math.min(
        outstanding - 1,
        rate(remaining, input.currency, currency, day)
      )
      // Worth less than one unit of this request's currency: try the next.
      if (credited <= 0) return
      allocations.push({
        claimId,
        amountMinor: credited,
        currency,
        sourceMinor: remaining,
        partial: true,
      })
      remaining = 0
    }

    // readClaims is newest first; reversed it is oldest first, ties by creation.
    const open = this.readClaims({ partyId })
      .filter((c) => c.outstandingMinor > 0)
      .reverse()
    let newClaim: PaybackPlan["newClaim"] = null
    const cover = input.cover
    const chosen = new Set(cover.claimIds)
    for (const id of chosen)
      if (!open.some((c) => c.id === id))
        throw new ConflictError(
          "A chosen request is paid already or belongs to another payer"
        )
    for (const c of open)
      if (chosen.has(c.id)) apply(c.id, c.currency, c.outstandingMinor)
    if (cover.paymentIds.length + cover.splitIds.length > 0) {
      const pool = this.unrequestedPayments(partyId)
      const owed = new Set(pool.map((p) => p.id))
      for (const id of cover.paymentIds)
        if (!owed.has(id))
          throw new ConflictError(
            "A chosen charge is requested already or not owed by this payer"
          )
      const picked = new Set(cover.paymentIds)
      for (const p of pool)
        if (p.kind === "refund" && p.refundOfId && picked.has(p.refundOfId))
          picked.add(p.id)
      const { lines, splitLines, totalMinor } = this.claimLinesFor(
        partyId,
        [...picked],
        cover.splitIds,
        partyCurrency,
        convert
      )
      if (totalMinor <= 0)
        throw new ConflictError(
          "The chosen charges and refunds leave nothing owed"
        )
      // Only the lines a request would hold (a line worth nothing stays open).
      newClaim = {
        paymentIds: lines.map((l) => l.paymentId),
        splitIds: splitLines.map((l) => l.splitId),
        currency: partyCurrency,
        totalMinor,
      }
    }
    if (newClaim) apply(null, newClaim.currency, newClaim.totalMinor)

    return {
      currency: input.currency,
      amountMinor: input.amountMinor,
      allocations,
      newClaim: allocations.some((a) => a.claimId === null) ? newClaim : null,
      leftoverMinor: remaining,
      // Rounding left by a request in another currency: worth less than
      // one unit of every request it paid. Never assumed without a rate.
      dust:
        remaining > 0 &&
        allocations.length > 0 &&
        allocations.every(
          (a) =>
            a.currency !== input.currency &&
            convert(remaining, input.currency, a.currency, day) === 0
        ),
    }
  }

  /**
   * Records money received from a payer as planned by planPayback, in one
   * transaction. A leftover is written only when `keepMinor` names it
   * exactly (rounding dust, see planPayback, is kept as is);
   * otherwise nothing is written and the conflict carries the plan.
   */
  recordPayback(
    partyId: string,
    input: z.output<typeof paybackInput>,
    convert: Convert,
    fallbackCurrency: string
  ) {
    return this.transaction(() => {
      const plan = this.planPayback(partyId, input, convert, fallbackCurrency)
      const fmt = (minor: number) =>
        `${(minor / 10 ** minorDigits(input.currency)).toFixed(minorDigits(input.currency))} ${input.currency}`
      if (plan.allocations.length === 0)
        throw new ConflictError("This money pays for nothing that is owed", {
          plan,
        })
      if (
        input.keepMinor !== undefined
          ? input.keepMinor !== plan.leftoverMinor
          : plan.leftoverMinor > 0 && !plan.dust
      )
        throw new ConflictError(
          plan.leftoverMinor > 0
            ? `${fmt(plan.leftoverMinor)} is more than this pays for. Choose more to cover, or keep it as rounding or a gift (keepMinor).`
            : "Nothing is left over to keep",
          { leftoverMinor: plan.leftoverMinor, currency: input.currency, plan }
        )
      let createdClaimId: string | null = null
      if (plan.newClaim) {
        const made = this.createClaim(
          {
            partyId,
            paymentIds: plan.newClaim.paymentIds,
            splitIds: plan.newClaim.splitIds,
            currency: plan.newClaim.currency,
            requestedOn: input.receivedOn,
            note: null,
          },
          convert
        )
        if (made.totalMinor !== plan.newClaim.totalMinor)
          throw new Error("A new request differs from its plan")
        createdClaimId = made.id
      }
      const id = this.insertPayback(
        {
          partyId,
          receivedOn: input.receivedOn,
          amountMinor: input.amountMinor,
          currency: input.currency,
          note: input.note ?? null,
          createdClaimId,
        },
        plan.allocations.map((a) => ({
          claimId: a.claimId ?? createdClaimId!,
          amountMinor: a.amountMinor,
          sourceMinor: a.sourceMinor,
        }))
      )
      const allocations = plan.allocations.map((a) => ({
        ...a,
        claimId: a.claimId ?? createdClaimId!,
      }))
      this.audit("payback", id, "create", null, {
        ...input,
        partyId,
        allocations,
        createdClaimId,
      })
      return {
        id,
        currency: input.currency,
        amountMinor: input.amountMinor,
        applied: allocations.map((a) => ({
          claimId: a.claimId,
          amountMinor: a.amountMinor,
          currency: a.currency,
        })),
        allocations,
        leftoverMinor: plan.leftoverMinor,
        createdClaimId,
      }
    })
  }

  private insertPayback(
    row: {
      partyId: string
      receivedOn: string
      amountMinor: number
      currency: string
      note: string | null
      createdClaimId: string | null
    },
    parts: { claimId: string; amountMinor: number; sourceMinor: number }[]
  ) {
    const id = randomUUID()
    this.db
      .insert(paybacks)
      .values({ id, ...row })
      .run()
    for (const part of parts)
      this.db
        .insert(settlements)
        .values({
          id: randomUUID(),
          paybackId: id,
          receivedOn: row.receivedOn,
          note: null,
          ...part,
        })
        .run()
    return id
  }

  /** Money received against one request: a payback with a single part. */
  addSettlement(input: z.output<typeof settlementInput>): Claim {
    return this.transaction(() => {
      const claim = this.getClaim(input.claimId)
      if (!claim) throw new NotFoundError("Request not found")
      if (input.amountMinor > claim.outstandingMinor)
        throw new ConflictError("More than what is still owed")
      const id = this.insertPayback(
        {
          partyId: claim.partyId,
          receivedOn: input.receivedOn,
          amountMinor: input.amountMinor,
          currency: claim.currency,
          note: input.note ?? null,
          createdClaimId: null,
        },
        [
          {
            claimId: claim.id,
            amountMinor: input.amountMinor,
            sourceMinor: input.amountMinor,
          },
        ]
      )
      this.audit("payback", id, "create", null, {
        ...input,
        partyId: claim.partyId,
      })
      return this.getClaim(input.claimId)!
    })
  }

  /**
   * Undoes a payback: every part of it goes. The request it made of
   * charges not requested before goes too, unless other money was received
   * for it or a live link shows it to the payer.
   */
  deletePayback(id: string): { removedClaimId: string | null } {
    return this.transaction(() => {
      const row = this.db
        .select()
        .from(paybacks)
        .where(eq(paybacks.id, id))
        .get()
      if (!row) throw new NotFoundError("Payback not found")
      const parts = this.db
        .select()
        .from(settlements)
        .where(eq(settlements.paybackId, id))
        .all()
      this.db.delete(paybacks).where(eq(paybacks.id, id)).run()
      let removedClaimId: string | null = null
      const made = row.createdClaimId
      if (made) {
        const others = this.db
          .select({ c: sql<number>`count(*)` })
          .from(settlements)
          .where(eq(settlements.claimId, made))
          .get()?.c
        // A request someone may be looking at stays: a live link shows it.
        const links = this.db
          .select({ c: sql<number>`count(*)` })
          .from(shareLinks)
          .where(
            and(
              eq(shareLinks.claimId, made),
              isNull(shareLinks.revokedAt),
              or(
                eq(shareLinks.derived, true),
                sql`${shareLinks.expiresAt} > ${new Date().toISOString()}`
              )
            )
          )
          .get()?.c
        if (!others && !links) {
          this.deleteClaim(made)
          removedClaimId = made
        }
      }
      this.audit("payback", id, "delete", { ...row, parts }, null)
      return { removedClaimId }
    })
  }

  /**
   * Kept for API clients: removes a payback made of this one part only,
   * in the request's currency with nothing kept and no request made.
   */
  deleteSettlement(id: string) {
    this.transaction(() => {
      const row = this.db
        .select()
        .from(settlements)
        .where(eq(settlements.id, id))
        .get()
      if (!row) throw new NotFoundError("Received payment not found")
      const payback = this.db
        .select()
        .from(paybacks)
        .where(eq(paybacks.id, row.paybackId))
        .get()!
      const allocations = this.db
        .select({ sourceMinor: settlements.sourceMinor })
        .from(settlements)
        .where(eq(settlements.paybackId, row.paybackId))
        .all()
      const leftoverMinor =
        payback.amountMinor - allocations.reduce((s, a) => s + a.sourceMinor, 0)
      const claim = this.db
        .select({ currency: claims.currency })
        .from(claims)
        .where(eq(claims.id, row.claimId))
        .get()
      if (
        allocations.length !== 1 ||
        leftoverMinor !== 0 ||
        payback.createdClaimId !== null ||
        payback.currency !== claim?.currency
      )
        throw new ConflictError(
          "This is part of a larger payback; undo the whole payback"
        )
      this.deletePayback(payback.id)
    })
  }

  findPaymentBySource(source: string, externalId: string) {
    return this.db
      .select()
      .from(payments)
      .where(
        and(eq(payments.source, source), eq(payments.externalId, externalId))
      )
      .get()
  }
}

function hasNonAscii(text: string): boolean {
  for (let i = 0; i < text.length; i++)
    if (text.charCodeAt(i) > 0x7f) return true
  return false
}

function cloneSettings(s: AppSettings): AppSettings {
  return {
    ...s,
    displayCurrencies: Array.isArray(s.displayCurrencies)
      ? [...s.displayCurrencies]
      : s.displayCurrencies,
    ownNames: Array.isArray(s.ownNames) ? [...s.ownNames] : s.ownNames,
    themes: Array.isArray(s.themes) ? [...s.themes] : s.themes,
  }
}

/** Brand color behind a bundled glyph (Cursor on black, Spotify on green). */
function brandBackground(icon: string | null): string | null {
  if (!icon?.startsWith("si:")) return null
  const hex = brandIcon(icon.slice(3))?.hex
  return hex ? `#${hex.toUpperCase()}` : null
}

const CATEGORY_LABELS: Record<CatalogCategory, string> = {
  ai: "AI",
  video: "Video",
  music: "Music",
  cloud: "Cloud",
  developer: "Developer tools",
  hosting: "Hosting",
  design: "Design",
  productivity: "Productivity",
  security: "Security",
  games: "Games",
  social: "Social",
  learning: "Learning",
  health: "Health",
}

function categoryLabel(category: CatalogCategory): string {
  return CATEGORY_LABELS[category]
}
