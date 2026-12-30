import { isNotNull, sql } from "drizzle-orm"
import { z } from "zod"
import {
  INTERVAL_UNITS,
  METHOD_KINDS,
  BALANCE_KINDS,
  PAYMENT_KINDS,
  PAYMENT_STATUSES,
  RENEWAL_MODES,
  isoDate,
  paymentRules,
} from "../shared/domain"
import {
  accounts,
  budgetAmounts,
  budgetMonthEnds,
  budgets,
  categories,
  claimLines,
  claimSplitLines,
  claims,
  entries,
  importBatches,
  moneyAccounts,
  parties,
  paybacks,
  paymentMethods,
  payments,
  plans,
  rules,
  serviceIcons,
  services,
  settlements,
  splits,
} from "./db/schema"
import {
  categoryId,
  DEFAULT_CATEGORIES,
  ENTRY_STATES,
  MONEY_ACCOUNT_KINDS,
  ruleInput,
  SPLIT_PURPOSES,
} from "../shared/spending"
import { ensureDefaultCategories } from "./spending"
import { MAX_ICON_BYTES, sniffImage, validIconDimensions } from "./image"
import { normalizeCustomThemes } from "../shared/theme"
import { customThemeSchema } from "../shared/theme-schema"
import type { Store } from "./store"
import {
  BUDGET_SCOPES,
  endsOn,
  findOverlap,
  MAX_BUDGET_ENDS,
  monthString,
  periodOf,
  startDay,
} from "../shared/budgets"
import { monthKey, today } from "../shared/dates"
import { isLocale } from "../shared/locales"
import { clipText, STATEMENT_TEXT_MAX } from "../shared/limits"
import { webUrl } from "../shared/web-url"
import { MAX_MINOR } from "../shared/money"

/**
 * Versioned, self-describing JSON document used for backups, migration
 * between instances and scripted imports. Entities keep their ids so a
 * re-import is idempotent: existing ids are skipped, never overwritten.
 */
export const LEDGER_FORMAT = "dues.ledger"
/**
 * 2 added paybacks (money received, spread over requests); 3 added budgets
 * (settings.allowance of older documents becomes one); 4 dated a budget
 * month's start day and 5 the day it ends, and 6 added a top-up's credit,
 * each of which an older reader would drop.
 */
export const LEDGER_VERSION = 6

/**
 * Ids are kept as written; the app escapes them in URLs. Not "." or "..",
 * which a URL resolves as dot segments even escaped, nor control
 * characters, which proxies refuse in a path: no request could reach such
 * a record.
 */
const id = z
  .string()
  .min(1)
  .max(64)
  .refine((v) => v !== "." && v !== "..", "An id cannot be . or ..")
  .refine(
    (v) => ![...v].some((c) => c < " " || c === "\u007f"),
    "An id cannot hold control characters"
  )
  // A lone surrogate is no character: SQLite would store U+FFFD instead,
  // and no URL can carry it.
  .refine((v) => !/\p{Cs}/u.test(v), "An id must be valid Unicode")
const text = (max: number) => z.string().max(max).nullable().optional()
/** A statement line's bank text: cut to what a line keeps. */
const bankText = (max: number) =>
  z.string().transform((value) => clipText(value, max))
/**
 * A link from a backup. A web address is stored as a form would store it;
 * anything else was written before addresses were checked and is kept as
 * the live ledger keeps it, shown as text and never opened.
 */
const webLinkText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => {
      if (!value.trim()) return null
      const url = webUrl(value)
      return url && url.length <= max ? url : value
    })
    .nullable()
    .optional()
/**
 * Backups may carry historical or retired ISO-4217 codes (EEK, BYR, XAU, XBT)
 * that older ledgers accepted and the current runtime's active list omits.
 */
const backupCurrencyCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter currency code")
const backupDisplayCurrencies = z
  .array(backupCurrencyCode)
  .max(12)
  .transform((list) => [...new Set(list)])

export const ledgerDocument = z.object({
  format: z.literal(LEDGER_FORMAT),
  version: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(LEDGER_VERSION),
  ]),
  exportedAt: z.string().optional(),
  settings: z
    .object({
      reportingCurrency: backupCurrencyCode.optional(),
      timeZone: z.string().optional(),
      spendingCurrency: backupCurrencyCode.nullable().optional(),
      displayCurrencies: backupDisplayCurrencies.optional(),
      allowance: z
        .object({
          partyId: id.nullable(),
          amountMinor: z.number().int().positive().max(MAX_MINOR),
          currency: backupCurrencyCode,
          covers: z.enum(["everyday", "everything"]).optional(),
        })
        .nullable()
        .optional(),
      ownNames: z.array(z.string().trim().min(2).max(80)).max(10).optional(),
      themes: z
        .array(
          customThemeSchema.extend({
            id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
          })
        )
        .max(24)
        .optional(),
    })
    .optional(),
  services: z
    .array(
      z.object({
        id,
        name: z.string().trim().min(1).max(80),
        website: webLinkText(200),
        category: text(40),
        color: text(7),
        icon: z
          .string()
          .regex(/^(si:[a-z0-9]+|none|custom)$/)
          .nullable()
          .optional(),
        graceDays: z.number().int().min(0).max(60).nullable().optional(),
        notes: text(2000),
      })
    )
    .default([]),
  serviceIcons: z
    .array(
      z.object({
        serviceId: id,
        mime: z.string().max(40),
        data: z.base64().max(Math.ceil((MAX_ICON_BYTES * 4) / 3) + 4),
        source: text(500),
      })
    )
    .default([]),
  plans: z
    .array(
      z.object({
        id,
        serviceId: id,
        name: z.string().trim().min(1).max(60),
        rank: z.number().int().min(0).max(1000).default(0),
        priceMinor: z
          .number()
          .int()
          .min(0)
          .max(MAX_MINOR)
          .nullable()
          .optional(),
        currency: backupCurrencyCode.nullable().optional(),
      })
    )
    .default([]),
  accounts: z
    .array(
      z.object({
        id,
        serviceId: id,
        label: z.string().trim().min(1).max(80),
        login: text(160),
        intervalUnit: z.enum(INTERVAL_UNITS).default("month"),
        intervalCount: z.number().int().min(1).max(120).default(1),
        renewal: z.enum(RENEWAL_MODES).default("manual"),
        notes: text(2000),
        kycVerified: z.boolean().default(false),
        banned: z.boolean().default(false),
        bannedOn: isoDate.nullable().optional(),
        archivedAt: text(40),
        defaultMethodId: id.nullable().optional(),
        reimburseById: id.nullable().optional(),
      })
    )
    .default([]),
  methods: z
    .array(
      z.object({
        id,
        label: z.string().trim().min(1).max(60),
        kind: z.enum(METHOD_KINDS).default("card"),
        institution: text(60),
        last4: z
          .string()
          .regex(/^\d{4}$/)
          .nullable()
          .optional(),
        currency: backupCurrencyCode.nullable().optional(),
        accountId: id.nullable().optional(),
        archivedAt: text(40),
      })
    )
    .default([]),
  /** Everyday spending: accounts, statement lines and how they were classified. */
  spending: z
    .object({
      accounts: z
        .array(
          z.object({
            id,
            name: z.string().trim().min(1).max(80),
            kind: z.enum(MONEY_ACCOUNT_KINDS),
            institution: text(80),
            currency: backupCurrencyCode,
            identifiers: z.array(z.string().max(40)).max(10).default([]),
            archivedAt: text(40),
          })
        )
        .default([]),
      categories: z
        .array(
          z.object({
            id,
            key: text(40),
            name: text(60),
            parentId: id.nullable().optional(),
            kind: z.enum(["expense", "income"]),
            archivedAt: text(40),
          })
        )
        .default([]),
      // Saved rules from older backups keep restoring even if a pattern is
      // now rejected for new rules; compiled() safely skips unsafe patterns.
      rules: z.array(ruleInput.extend({ id })).default([]),
      imports: z
        .array(
          z.object({
            id,
            format: z.string().max(40),
            fileName: text(200),
            fileHash: z.string().max(128),
            accountId: id.nullable().optional(),
            periodFrom: isoDate.nullable().optional(),
            periodTo: isoDate.nullable().optional(),
            rowsTotal: z.number().int().nonnegative(),
            rowsNew: z.number().int().nonnegative(),
          })
        )
        .default([]),
      entries: z
        .array(
          z.object({
            id,
            accountId: id,
            methodId: id.nullable().optional(),
            occurredOn: isoDate,
            occurredAt: text(40),
            postedOn: isoDate.nullable().optional(),
            state: z.enum(ENTRY_STATES),
            amountMinor: z.number().int().min(-MAX_MINOR).max(MAX_MINOR),
            currency: backupCurrencyCode,
            merchantMinor: z
              .number()
              .int()
              .min(-MAX_MINOR)
              .max(MAX_MINOR)
              .nullable()
              .optional(),
            merchantCurrency: backupCurrencyCode.nullable().optional(),
            // Bank texts longer than a line keeps were stored whole by
            // releases before the cut: cut the same way, not refused, with
            // the line's identity (`fingerprint`) as the backup has it.
            description: bankText(STATEMENT_TEXT_MAX.description),
            counterparty: bankText(STATEMENT_TEXT_MAX.counterparty).nullish(),
            mcc: bankText(STATEMENT_TEXT_MAX.mcc).nullish(),
            bankCategory: bankText(STATEMENT_TEXT_MAX.bankCategory).nullish(),
            bankRef: bankText(STATEMENT_TEXT_MAX.bankRef).nullish(),
            cashbackMinor: z
              .number()
              .int()
              .min(-MAX_MINOR)
              .max(MAX_MINOR)
              .nullable()
              .optional(),
            payee: text(120),
            note: text(1000),
            importId: id.nullable().optional(),
            fingerprint: z.string().min(1).max(128),
            raw: z.record(z.string(), z.string()).nullable().optional(),
            // A line added by hand that a statement joined (older backups: no).
            fromManual: z.boolean().default(false),
            handDescription: z.string().max(500).nullable().optional(),
            handPayee: text(120),
            handMethodId: id.nullable().optional(),
            handMerchantMinor: z
              .number()
              .int()
              .min(-MAX_MINOR)
              .max(MAX_MINOR)
              .nullable()
              .optional(),
            handMerchantCurrency: backupCurrencyCode.nullable().optional(),
            budgetId: id.nullable().optional(),
            repeatDays: z.number().int().min(1).max(3650).nullable().optional(),
            offBudget: z.boolean().default(false),
            splits: z
              .array(
                z.object({
                  id,
                  amountMinor: z.number().int().min(-MAX_MINOR).max(MAX_MINOR),
                  purpose: z.enum(SPLIT_PURPOSES),
                  categoryId: id.nullable().optional(),
                  partyId: id.nullable().optional(),
                  transferGroup: text(64),
                  paymentId: id.nullable().optional(),
                  reimburseById: id.nullable().optional(),
                  manual: z.boolean().default(false),
                  ruleId: text(64),
                  /** A payment link matching guessed; the owner confirms it. */
                  matchDoubt: z.boolean().optional(),
                  shareOf: text(64),
                  note: text(500),
                })
              )
              .min(1),
          })
        )
        .max(1_000_000)
        .default([]),
    })
    .optional(),
  parties: z
    .array(
      z.object({
        id,
        name: z.string().trim().min(1).max(60),
        currency: backupCurrencyCode.nullable().optional(),
        note: text(500),
        locale: z
          .string()
          .nullable()
          .optional()
          // A language this server does not have is dropped, not refused.
          .transform((l) => (isLocale(l) ? l : null)),
        paymentDetails: text(500),
        archivedAt: text(40),
      })
    )
    .default([]),
  claims: z
    .array(
      z.object({
        id,
        partyId: id,
        currency: backupCurrencyCode,
        requestedOn: isoDate,
        note: text(1000),
        /** Missing in older backups (or 0): numbered on import. */
        number: z.number().int().min(0).optional(),
        lines: z
          .array(
            z.object({
              paymentId: id.nullable().optional(),
              splitId: id.nullable().optional(),
              amountMinor: z.number().int().min(-MAX_MINOR).max(MAX_MINOR),
            })
          )
          .min(1)
          .refine(
            (lines) =>
              lines.every((l) => Boolean(l.paymentId) !== Boolean(l.splitId)),
            "Each line names a payment or a statement line"
          ),
        settlements: z
          .array(
            z.object({
              id,
              /** Missing in version 1: each part was a payback of its own. */
              paybackId: id.optional(),
              receivedOn: isoDate,
              amountMinor: z.number().int().positive().max(MAX_MINOR),
              /** Taken from the payback, in its currency (version 2). */
              sourceMinor: z
                .number()
                .int()
                .positive()
                .max(MAX_MINOR)
                .optional(),
              note: text(500),
            })
          )
          .default([]),
      })
    )
    .default([]),
  paybacks: z
    .array(
      z.object({
        id,
        partyId: id,
        receivedOn: isoDate,
        amountMinor: z.number().int().positive().max(MAX_MINOR),
        currency: backupCurrencyCode,
        note: text(500),
        createdClaimId: id.nullable().optional(),
      })
    )
    .default([]),
  payments: z
    .array(
      z.object({
        id,
        accountId: id,
        planId: id.nullable().optional(),
        kind: z.enum(PAYMENT_KINDS).default("subscription"),
        status: z.enum(PAYMENT_STATUSES).default("paid"),
        paidOn: isoDate,
        amountMinor: z.number().int().min(0).max(MAX_MINOR),
        currency: backupCurrencyCode,
        periodStart: isoDate.nullable().optional(),
        periodEnd: isoDate.nullable().optional(),
        seats: z.number().int().min(1).max(1000).default(1),
        channel: text(80),
        externalId: text(120),
        source: z.string().max(60).default("import:json"),
        sourceTitle: text(500),
        sourceUrl: webLinkText(500),
        faceAmountMinor: z
          .number()
          .int()
          .min(0)
          .max(MAX_MINOR)
          .nullable()
          .optional(),
        faceCurrency: backupCurrencyCode.nullable().optional(),
        creditAmountMinor: z
          .number()
          .int()
          .min(0)
          .max(MAX_MINOR)
          .nullable()
          .optional(),
        creditCurrency: backupCurrencyCode.nullable().optional(),
        refundOfId: id.nullable().optional(),
        methodId: id.nullable().optional(),
        reimburseById: id.nullable().optional(),
        duplicateOfId: id.nullable().optional(),
        budgetId: id.nullable().optional(),
        offBudget: z.boolean().default(false),
        fromBalance: z.boolean().default(false),
        note: text(2000),
      })
    )
    .default([]),
  budgets: z
    .array(
      z.object({
        id,
        name: z.string().trim().max(60).nullable().optional(),
        partyId: id.nullable().optional(),
        scope: z.enum(BUDGET_SCOPES),
        currencies: z.array(backupCurrencyCode).max(20).default([]),
        currency: backupCurrencyCode,
        amounts: z
          .array(
            z.object({
              fromMonth: monthString,
              /**
               * The day the month's period starts on; missing or null, it
               * follows the row before it (version 3 and older had none).
               */
              startDay: startDay.nullable().default(null),
              amountMinor: z
                .number()
                .int()
                .positive()
                .max(MAX_MINOR)
                .nullable(),
            })
          )
          .max(1200)
          .default([]),
        /** Months that ended early (version 4 and older had none). */
        ends: z
          .array(z.object({ month: monthString, endsOn }))
          .max(MAX_BUDGET_ENDS)
          .default([]),
        createdAt: z.string().max(40).optional(),
      })
    )
    .max(200)
    .default([]),
})

export type LedgerDocument = z.output<typeof ledgerDocument>

export type ImportReport = {
  dryRun: boolean
  created: Record<"services" | "plans" | "accounts" | "payments", number>
  skipped: Record<"services" | "plans" | "accounts" | "payments", number>
  errors: string[]
}

export function exportLedger(store: Store) {
  const settings = store.getSettings()
  return {
    format: LEDGER_FORMAT,
    version: LEDGER_VERSION,
    exportedAt: new Date().toISOString(),
    settings,
    services: store
      .listServices()
      .map(({ createdAt: _c, iconVersion: _v, iconBg: _b, ...s }) => s),
    serviceIcons: store
      .listServices()
      .filter((s) => s.icon === "custom")
      .map((s) => store.getCustomIcon(s.id))
      .filter((i) => i !== undefined)
      .map((i) => ({
        serviceId: i.serviceId,
        mime: i.mime,
        data: i.data.toString("base64"),
        source: i.source,
      })),
    plans: store.listPlans(),
    accounts: store.listAccounts().map(({ createdAt: _c, ...a }) => a),
    payments: store
      .listPayments()
      .map(({ createdAt: _c, updatedAt: _u, ...p }) => p),
    methods: store.listMethods(),
    parties: store.listParties(),
    claims: store.listClaims().map((c) => ({
      id: c.id,
      partyId: c.partyId,
      currency: c.currency,
      requestedOn: c.requestedOn,
      note: c.note,
      number: c.number,
      lines: c.lines,
      settlements: c.settlements.map(({ claimId: _c, ...s }) => s),
    })),
    paybacks: store
      .listPaybacks()
      .map(({ leftoverMinor: _l, allocations: _a, ...p }) => p),
    budgets: store.listBudgetsAsWritten(),
    spending: exportSpending(store),
  }
}

function exportSpending(store: Store) {
  const db = store.db
  const allSplits = db.select().from(splits).all()
  const byEntry = new Map<string, typeof allSplits>()
  for (const s of allSplits) {
    const list = byEntry.get(s.entryId)
    if (list) list.push(s)
    else byEntry.set(s.entryId, [s])
  }
  return {
    accounts: db
      .select()
      .from(moneyAccounts)
      .all()
      .map(({ createdAt: _c, updatedAt: _u, ...a }) => a),
    // Built-in categories are recreated by every instance; custom ones travel.
    categories: db
      .select()
      .from(categories)
      .all()
      .filter((c) => !c.key)
      .map(({ createdAt: _c, updatedAt: _u, ...c }) => c),
    rules: db
      .select()
      .from(rules)
      .all()
      .map(({ createdAt: _c, updatedAt: _u, ...r }) => r),
    imports: db
      .select()
      .from(importBatches)
      .all()
      .map(({ createdAt: _c, updatedAt: _u, ...b }) => b),
    entries: db
      .select()
      .from(entries)
      .all()
      .map(({ createdAt: _c, updatedAt: _u, raw, ...e }) => ({
        ...e,
        raw: (raw ?? null) as Record<string, string> | null,
        splits: (byEntry.get(e.id) ?? []).map(
          ({ createdAt: _c2, updatedAt: _u2, entryId: _e, ...s }) => s
        ),
      })),
  }
}

/** SQLite's lower() folds ASCII only; checks mirror it to match the indexes. */
const foldAscii = (name: string) =>
  name.replace(/[A-Z]/g, (ch) => ch.toLowerCase())

function knownZone(zone: string | undefined): zone is string {
  if (!zone) return false
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The document's time zone when this runtime knows it, else the ledger's. */
function importZone(zone: string | undefined, store: Store) {
  return knownZone(zone) ? zone : store.getSettings().timeZone
}

export function importLedger(
  store: Store,
  doc: LedgerDocument,
  options: { dryRun: boolean }
): ImportReport {
  const report: ImportReport = {
    dryRun: options.dryRun,
    created: { services: 0, plans: 0, accounts: 0, payments: 0 },
    skipped: { services: 0, plans: 0, accounts: 0, payments: 0 },
    errors: [],
  }

  // The ledger's payments, read once: nothing below writes before the
  // checks are done.
  const existingPayments = store.listPayments()
  const existing = {
    services: new Set(store.listServices().map((s) => s.id)),
    plans: new Set(store.listPlans().map((p) => p.id)),
    accounts: new Set(store.listAccounts().map((a) => a.id)),
    payments: new Set(existingPayments.map((p) => p.id)),
  }
  const known = {
    services: new Set([...existing.services, ...doc.services.map((s) => s.id)]),
    plans: new Set([...existing.plans, ...doc.plans.map((p) => p.id)]),
    accounts: new Set([...existing.accounts, ...doc.accounts.map((a) => a.id)]),
    payments: new Set([...existing.payments, ...doc.payments.map((p) => p.id)]),
  }

  // Names and ids are unique as SQLite's lower() folds them (ASCII only),
  // across the ledger and the new rows in the document alike. Rows whose id
  // already exists in the ledger are skipped on write, so they never claim a
  // name for a different new row.
  const nameToId = new Map(
    store.listServices().map((s) => [foldAscii(s.name), s.id])
  )
  const docServiceIds = new Set<string>()
  const docNames = new Map<string, string>()
  for (const s of doc.services) {
    if (existing.services.has(s.id)) continue
    if (docServiceIds.has(s.id)) {
      report.errors.push(`Service id "${s.id}" appears twice in the file`)
      continue
    }
    docServiceIds.add(s.id)
    const name = foldAscii(s.name)
    const owner = nameToId.get(name)
    if (owner && owner !== s.id)
      report.errors.push(
        `Service "${s.name}" already exists with a different id`
      )
    const twin = docNames.get(name)
    if (twin && twin !== s.id)
      report.errors.push(`Service "${s.name}" appears twice in the file`)
    docNames.set(name, s.id)
  }

  const checkUniqueIds = (label: string, items: { id: string }[]) => {
    const seen = new Set<string>()
    for (const item of items) {
      if (seen.has(item.id))
        report.errors.push(`${label} id "${item.id}" appears twice in the file`)
      seen.add(item.id)
    }
  }
  const checkAmount = (what: string, value: number | null | undefined) => {
    if (value != null && Math.abs(value) > MAX_MINOR)
      report.errors.push(`${what}: amount exceeds maximum`)
  }
  checkUniqueIds("Plan", doc.plans)
  checkUniqueIds("Account", doc.accounts)
  checkUniqueIds("Payment method", doc.methods)
  checkUniqueIds("Payer", doc.parties)
  checkUniqueIds("Payment", doc.payments)
  {
    const seenIconServices = new Set<string>()
    for (const icon of doc.serviceIcons) {
      if (seenIconServices.has(icon.serviceId))
        report.errors.push(
          `Icon for service "${icon.serviceId}" appears twice in the file`
        )
      seenIconServices.add(icon.serviceId)
    }
  }

  // Resolve which service every plan and account belongs to, across the
  // existing ledger and the document, to apply the same invariants as
  // ordinary writes.
  const planService = new Map(store.listPlans().map((p) => [p.id, p.serviceId]))
  const accountService = new Map(
    store.listAccounts().map((a) => [a.id, a.serviceId])
  )
  for (const p of doc.plans)
    if (!planService.has(p.id)) planService.set(p.id, p.serviceId)
  for (const a of doc.accounts)
    if (!accountService.has(a.id)) accountService.set(a.id, a.serviceId)
  const duplicateOf = new Map<string, string | null>(
    existingPayments.map((p) => [p.id, p.duplicateOfId])
  )
  for (const p of doc.payments)
    if (!duplicateOf.has(p.id)) duplicateOf.set(p.id, p.duplicateOfId ?? null)

  // Decide once what gets created, so the preview and the commit agree.
  // A payment whose (source, externalId) already exists is skipped, and
  // links to it are redirected to the record that already holds it.
  const paymentAlias = new Map<string, string>()
  const externalOwner = new Map<string, string>()
  for (const p of existingPayments)
    if (p.externalId)
      externalOwner.set(JSON.stringify([p.source, p.externalId]), p.id)
  const createPayments: typeof doc.payments = []
  // Primaries first, so a duplicate never claims the external id of the
  // record it duplicates.
  const byPrimaryFirst = [...doc.payments].sort(
    (a, b) =>
      Number(Boolean(a.duplicateOfId || a.refundOfId)) -
      Number(Boolean(b.duplicateOfId || b.refundOfId))
  )
  for (const p of byPrimaryFirst) {
    if (existing.payments.has(p.id)) continue
    if (p.externalId) {
      const key = JSON.stringify([p.source, p.externalId])
      const owner = externalOwner.get(key)
      if (owner) {
        paymentAlias.set(p.id, owner)
        continue
      }
      externalOwner.set(key, p.id)
    }
    createPayments.push(p)
  }
  const resolve = (id: string | null | undefined) =>
    id ? (paymentAlias.get(id) ?? id) : id
  const resolvedPayments = createPayments.map((p) => ({
    ...p,
    refundOfId: resolve(p.refundOfId) ?? null,
    duplicateOfId: resolve(p.duplicateOfId) ?? null,
  }))
  const create = {
    services: doc.services.filter((x) => !existing.services.has(x.id)),
    plans: doc.plans.filter((x) => !existing.plans.has(x.id)),
    accounts: doc.accounts.filter((x) => !existing.accounts.has(x.id)),
    payments: resolvedPayments,
  }

  const knownMethods = new Set([
    ...store.listMethods().map((m) => m.id),
    ...doc.methods.map((m) => m.id),
  ])
  const knownParties = new Set([
    ...store.listParties().map((p) => p.id),
    ...doc.parties.map((p) => p.id),
  ])
  const existingMethods = new Set(store.listMethods().map((m) => m.id))
  const existingParties = new Set(store.listParties().map((p) => p.id))
  const existingClaims = new Set(store.listClaims().map((c) => c.id))
  const claimedPayments = store.claimedPaymentIds()
  const newMethods = doc.methods.filter((m) => !existingMethods.has(m.id))
  const newParties = doc.parties.filter((p) => !existingParties.has(p.id))
  const newClaims = doc.claims.filter((c) => !existingClaims.has(c.id))
  for (const a of doc.accounts) {
    if (a.defaultMethodId && !knownMethods.has(a.defaultMethodId))
      report.errors.push(`Account ${a.id}: unknown payment method`)
    if (a.reimburseById && !knownParties.has(a.reimburseById))
      report.errors.push(`Account ${a.id}: unknown payer`)
  }
  const partyNames = new Map(
    store.listParties().map((p) => [foldAscii(p.name), p.id])
  )
  for (const p of newParties) {
    const owner = partyNames.get(foldAscii(p.name))
    if (owner && owner !== p.id)
      report.errors.push(`Payer "${p.name}" already exists with a different id`)
    partyNames.set(foldAscii(p.name), p.id)
  }
  // Spending: references must resolve, splits must add up, and a line that
  // is already here under another id (same account and fingerprint) is skipped.
  const sp = doc.spending

  // Budgets. Older documents carry one undated allowance setting instead:
  // it becomes a budget from the document's first month, as the database
  // migration does, unless that budget is here already.
  const docBudgets = [...doc.budgets]
  const legacy = doc.settings?.allowance
  // Budgets already here (or in the document) supersede the old setting.
  if (legacy && docBudgets.length === 0 && store.listBudgets().length === 0) {
    const first = [
      ...doc.payments.map((p) => p.paidOn),
      ...(sp?.entries ?? []).map((e) => e.occurredOn),
    ].sort()[0]
    docBudgets.push({
      id: "allowance",
      name: null,
      partyId:
        legacy.partyId && knownParties.has(legacy.partyId)
          ? legacy.partyId
          : null,
      scope: legacy.covers === "everything" ? "all" : "everyday",
      currencies: [],
      currency: legacy.currency,
      amounts: [
        {
          fromMonth:
            first?.slice(0, 7) ??
            monthKey(today(importZone(doc.settings?.timeZone, store))),
          startDay: null,
          amountMinor: legacy.amountMinor,
        },
      ],
      ends: [],
    })
  }
  const existingBudgets = store.listBudgets()
  const haveBudgets = new Set(existingBudgets.map((b) => b.id))
  const newBudgets = docBudgets
    .filter((b) => !haveBudgets.has(b.id))
    .map((b) => ({
      ...b,
      name: b.name ?? null,
      partyId: b.partyId ?? null,
      currencies: b.scope === "manual" ? [] : b.currencies,
      amounts: [...b.amounts].sort((x, y) =>
        x.fromMonth < y.fromMonth ? -1 : 1
      ),
      ends: [...b.ends].sort((x, y) => (x.month < y.month ? -1 : 1)),
      createdAt: b.createdAt ?? new Date().toISOString(),
    }))
  const knownBudgets = new Set([...haveBudgets, ...docBudgets.map((b) => b.id)])
  if (new Set(docBudgets.map((b) => b.id)).size !== docBudgets.length)
    report.errors.push("Two budgets share an id")
  for (const b of newBudgets) {
    if (b.partyId && !knownParties.has(b.partyId))
      report.errors.push(`Budget ${b.id}: unknown payer`)
    if (new Set(b.amounts.map((a) => a.fromMonth)).size !== b.amounts.length)
      report.errors.push(`Budget ${b.id}: two amounts for the same month`)
    if (new Set(b.ends.map((e) => e.month)).size !== b.ends.length)
      report.errors.push(`Budget ${b.id}: two ends for the same month`)
  }
  // A day of its own, else the one the row before it starts on. A stop is
  // a boundary the owner set: it keeps the day it had when it was written,
  // so a later edit of an earlier month cannot drag it over days already
  // counted.
  const resolved = newBudgets.map((b) => ({
    ...b,
    amounts: b.amounts.reduce<
      {
        fromMonth: string
        startDay: number
        amountMinor: number | null
      }[]
    >((rows, a) => {
      rows.push({
        fromMonth: a.fromMonth,
        startDay: a.startDay ?? rows.at(-1)?.startDay ?? 1,
        amountMinor: a.amountMinor,
      })
      return rows
    }, []),
  }))
  const written = new Map(
    resolved.map((b) => [
      b.id,
      new Map(
        // A stop keeps the day it starts on, as the ledger writes it.
        b.amounts.map((a) => [
          a.fromMonth,
          a.amountMinor === null
            ? a.startDay
            : (newBudgets
                .find((x) => x.id === b.id)!
                .amounts.find((x) => x.fromMonth === a.fromMonth)?.startDay ??
              null),
        ])
      ),
    ])
  )
  for (const b of resolved)
    for (const e of b.ends) {
      const period = periodOf(b, e.month)
      if (!period || period.to !== e.endsOn || e.endsOn < period.from)
        report.errors.push(
          `Budget ${b.id}: the period of ${e.month} cannot end on ${e.endsOn}`
        )
    }
  const overlap = findOverlap([...existingBudgets, ...resolved])
  if (overlap)
    report.errors.push(
      `Budgets ${overlap.a.id} and ${overlap.b.id} would count the same charges from ${overlap.day}`
    )
  const checkAssignment = (
    what: string,
    x: { budgetId?: string | null; offBudget?: boolean }
  ) => {
    if (x.budgetId && !knownBudgets.has(x.budgetId))
      report.errors.push(`${what}: unknown budget`)
    if (x.budgetId && x.offBudget)
      report.errors.push(`${what}: both in a budget and left out of budgets`)
  }

  const spendingPlan = {
    accounts: [] as NonNullable<typeof sp>["accounts"],
    categories: [] as NonNullable<typeof sp>["categories"],
    rules: [] as NonNullable<typeof sp>["rules"],
    imports: [] as NonNullable<typeof sp>["imports"],
    entries: [] as NonNullable<typeof sp>["entries"],
  }
  const haveAccounts = new Set(
    store.db
      .select({ id: moneyAccounts.id })
      .from(moneyAccounts)
      .all()
      .map((r) => r.id)
  )
  const knownMoneyAccountIds = new Set([
    ...haveAccounts,
    ...(sp?.accounts.map((a) => a.id) ?? []),
  ])
  for (const m of doc.methods)
    if (m.accountId && !knownMoneyAccountIds.has(m.accountId))
      report.errors.push(`Payment method ${m.id}: unknown account`)
  if (sp) {
    const db = store.db
    // Built-in categories count as present without being written here:
    // a dry run must not touch the database (they are created on apply).
    const haveCategories = new Set([
      ...DEFAULT_CATEGORIES.map((c) => categoryId(c.key)),
      ...db
        .select({ id: categories.id })
        .from(categories)
        .all()
        .map((r) => r.id),
    ])
    const haveRules = new Set(
      db
        .select({ id: rules.id })
        .from(rules)
        .all()
        .map((r) => r.id)
    )
    const existingImportRows = db
      .select({
        id: importBatches.id,
        fileHash: importBatches.fileHash,
        accountId: importBatches.accountId,
      })
      .from(importBatches)
      .all()
    const haveImports = new Set(existingImportRows.map((r) => r.id))
    const seenImportFiles = new Set(
      existingImportRows
        .filter((r) => r.accountId !== null)
        .map((r) => `${r.fileHash}|${r.accountId}`)
    )
    const haveEntries = new Set(
      db
        .select({ id: entries.id })
        .from(entries)
        .all()
        .map((r) => r.id)
    )
    const haveFingerprints = new Set(
      db
        .select({ a: entries.accountId, f: entries.fingerprint })
        .from(entries)
        .all()
        .map((r) => `${r.a}|${r.f}`)
    )
    const knownPayments = new Set([
      ...existing.payments,
      ...doc.payments.map((p) => p.id),
    ])
    spendingPlan.accounts = sp.accounts.filter((a) => !haveAccounts.has(a.id))
    checkUniqueIds("Spending account", sp.accounts)
    checkUniqueIds("Category", sp.categories)
    checkUniqueIds("Rule", sp.rules)
    checkUniqueIds("Import", sp.imports)
    checkUniqueIds("Entry", sp.entries)
    // An account here in another currency than the backup's cannot take
    // the backup's lines: they would read as money in the wrong currency.
    const hereCurrency = new Map(
      db
        .select({ id: moneyAccounts.id, currency: moneyAccounts.currency })
        .from(moneyAccounts)
        .all()
        .map((r) => [r.id, r.currency])
    )
    const accountCurrency = new Map(hereCurrency)
    for (const a of sp.accounts) {
      const here = hereCurrency.get(a.id)
      if (here && here !== a.currency)
        report.errors.push(
          `Account ${a.id}: in ${here} here, ${a.currency} in the backup`
        )
      else if (!accountCurrency.has(a.id)) accountCurrency.set(a.id, a.currency)
    }
    const accountIds = new Set([
      ...haveAccounts,
      ...sp.accounts.map((a) => a.id),
    ])
    spendingPlan.categories = sp.categories.filter(
      (c) => !haveCategories.has(c.id)
    )
    const categoryIds = new Set([
      ...haveCategories,
      ...sp.categories.map((c) => c.id),
    ])
    const categoryParent = new Map<string, string | null>(
      db
        .select({ id: categories.id, parentId: categories.parentId })
        .from(categories)
        .all()
        .map((r) => [r.id, r.parentId])
    )
    for (const c of spendingPlan.categories)
      if (!categoryParent.has(c.id))
        categoryParent.set(c.id, c.parentId ?? null)
    for (const c of spendingPlan.categories) {
      if (c.parentId && !categoryIds.has(c.parentId))
        report.errors.push(`Category ${c.id}: unknown parent`)
      if (c.parentId) {
        const visited = new Set([c.id])
        let cur: string | null = c.parentId
        while (cur) {
          if (visited.has(cur)) {
            report.errors.push(`Category ${c.id}: parent cycle`)
            break
          }
          visited.add(cur)
          cur = categoryParent.get(cur) ?? null
        }
      }
    }
    spendingPlan.rules = sp.rules.filter((r) => !haveRules.has(r.id))
    for (const r of spendingPlan.rules) {
      if (r.categoryId && !categoryIds.has(r.categoryId))
        report.errors.push(`Rule ${r.id}: unknown category`)
      if (r.partyId && !knownParties.has(r.partyId))
        report.errors.push(`Rule ${r.id}: unknown payer`)
    }
    spendingPlan.imports = sp.imports.filter((b) => !haveImports.has(b.id))
    for (const b of spendingPlan.imports) {
      if (b.accountId) {
        if (!accountIds.has(b.accountId))
          report.errors.push(`Import ${b.id}: unknown account`)
        const fileKey = `${b.fileHash}|${b.accountId}`
        if (seenImportFiles.has(fileKey))
          report.errors.push(
            `Import ${b.id}: file ${b.fileHash} is already imported for account ${b.accountId}`
          )
        seenImportFiles.add(fileKey)
      }
    }
    const importIds = new Set([...haveImports, ...sp.imports.map((b) => b.id)])
    const seenFingerprints = new Set(haveFingerprints)
    const seenSplitIds = new Set(
      db
        .select({ id: splits.id })
        .from(splits)
        .all()
        .map((r) => r.id)
    )
    // A payment is paid by one statement line at most (an index enforces
    // it): checked here, so a preview reports it instead of the commit.
    // A charge paid from the service's balance is paid by no line.
    const balancePaid = new Set(
      [...existingPayments, ...doc.payments]
        .filter((p) => p.fromBalance)
        .map((p) => p.id)
    )
    const linkedPayments = new Set(
      db
        .select({ id: splits.paymentId })
        .from(splits)
        .where(isNotNull(splits.paymentId))
        .all()
        .map((r) => r.id!)
    )
    for (const e of sp.entries) {
      if (haveEntries.has(e.id)) continue
      const key = `${e.accountId}|${e.fingerprint}`
      if (seenFingerprints.has(key)) continue
      seenFingerprints.add(key)
      if (!accountIds.has(e.accountId))
        report.errors.push(`Entry ${e.id}: unknown account`)
      else if (
        accountCurrency.has(e.accountId) &&
        accountCurrency.get(e.accountId) !== e.currency
      )
        report.errors.push(
          `Entry ${e.id}: currency ${e.currency} does not match account currency ${accountCurrency.get(e.accountId)}`
        )
      checkAmount(`Entry ${e.id}`, e.amountMinor)
      checkAmount(`Entry ${e.id}`, e.merchantMinor)
      checkAmount(`Entry ${e.id}`, e.cashbackMinor)
      checkAmount(`Entry ${e.id}`, e.handMerchantMinor)
      if (e.methodId && !knownMethods.has(e.methodId))
        report.errors.push(`Entry ${e.id}: unknown payment method`)
      if (e.importId && !importIds.has(e.importId))
        report.errors.push(`Entry ${e.id}: unknown import`)
      if (e.splits.reduce((sum, s) => sum + s.amountMinor, 0) !== e.amountMinor)
        report.errors.push(`Entry ${e.id}: splits do not add up`)
      checkAssignment(`Entry ${e.id}`, e)
      for (const s of e.splits) {
        if (seenSplitIds.has(s.id))
          report.errors.push(`Entry ${e.id}: duplicate split id ${s.id}`)
        seenSplitIds.add(s.id)
        checkAmount(`Entry ${e.id} split ${s.id}`, s.amountMinor)
        if (s.categoryId && !categoryIds.has(s.categoryId))
          report.errors.push(`Entry ${e.id}: unknown category`)
        if (s.partyId && !knownParties.has(s.partyId))
          report.errors.push(`Entry ${e.id}: unknown payer`)
        if (s.reimburseById && !knownParties.has(s.reimburseById))
          report.errors.push(`Entry ${e.id}: unknown payer`)
        if (s.paymentId && !knownPayments.has(s.paymentId))
          report.errors.push(`Entry ${e.id}: unknown payment`)
        const paid = resolve(s.paymentId)
        if (paid) {
          if (balancePaid.has(paid))
            report.errors.push(
              `Entry ${e.id}: payment ${paid} was paid from the balance, not by this line`
            )
          if (linkedPayments.has(paid))
            report.errors.push(
              `Entry ${e.id}: payment ${paid} is already linked to another line`
            )
          linkedPayments.add(paid)
        }
      }
      spendingPlan.entries.push(e)
    }
  }

  // Statement lines a request may name: existing splits and the splits that
  // will actually be inserted (skipping duplicate entries agrees with commit).
  const splitPayers = new Map<string, string | null>(
    store.db
      .select({ id: splits.id, payer: splits.reimburseById })
      .from(splits)
      .all()
      .map((r) => [r.id, r.payer])
  )
  for (const e of spendingPlan.entries)
    for (const x of e.splits)
      if (!splitPayers.has(x.id)) splitPayers.set(x.id, x.reimburseById ?? null)
  const claimedSplits = store.claimedSplitIds()

  // Eligibility of claim lines: the charge must be paid and counted.
  const paymentState = new Map<
    string,
    {
      status: string
      duplicateOfId: string | null
      reimburseById: string | null
      fromBalance: boolean
    }
  >()
  for (const p of existingPayments)
    paymentState.set(p.id, {
      status: p.status,
      duplicateOfId: p.duplicateOfId,
      reimburseById: p.reimburseById,
      fromBalance: p.fromBalance,
    })
  for (const p of doc.payments) {
    if (!paymentState.has(p.id))
      paymentState.set(p.id, {
        status: p.status,
        duplicateOfId: p.duplicateOfId ?? null,
        reimburseById: p.reimburseById ?? null,
        fromBalance: p.fromBalance,
      })
  }
  const claimIdsInDoc = new Set<string>()
  for (const c of doc.claims) {
    if (claimIdsInDoc.has(c.id))
      report.errors.push(`Request ${c.id} appears more than once`)
    claimIdsInDoc.add(c.id)
  }
  const settlementIds = new Set(
    store.listClaims().flatMap((c) => c.settlements.map((x) => x.id))
  )
  /** Received parts to write, before their paybacks are resolved. */
  const incoming: (z.output<
    typeof ledgerDocument
  >["claims"][number]["settlements"][number] & {
    claimId: string
    partyId: string
    claimCurrency: string
  })[] = []
  const claimedInDoc = new Set<string>()
  for (const c of newClaims) {
    if (!knownParties.has(c.partyId))
      report.errors.push(`Request ${c.id}: unknown payer`)
    const total = c.lines.reduce((sum, l) => sum + l.amountMinor, 0)
    if (total <= 0)
      report.errors.push(`Request ${c.id}: the total must be positive`)
    if (c.settlements.reduce((sum, x) => sum + x.amountMinor, 0) > total)
      report.errors.push(`Request ${c.id}: more received than requested`)
    for (const x of c.settlements) {
      if (settlementIds.has(x.id))
        report.errors.push(
          `Request ${c.id}: duplicate received payment ${x.id}`
        )
      settlementIds.add(x.id)
      incoming.push({
        ...x,
        claimId: c.id,
        partyId: c.partyId,
        claimCurrency: c.currency,
      })
    }
    for (const line of c.lines) {
      if (line.splitId) {
        const payer = splitPayers.get(line.splitId)
        if (payer === undefined)
          report.errors.push(
            `Request ${c.id}: unknown statement line ${line.splitId}`
          )
        else if (claimedSplits.has(line.splitId))
          report.errors.push(
            `Request ${c.id}: statement line ${line.splitId} is already requested`
          )
        else if (payer !== c.partyId)
          report.errors.push(
            `Request ${c.id}: statement line ${line.splitId} belongs to another payer`
          )
        claimedSplits.add(line.splitId)
        continue
      }
      if (!line.paymentId) continue
      const target = resolve(line.paymentId) ?? line.paymentId
      const state = paymentState.get(target) ?? paymentState.get(line.paymentId)
      if (!known.payments.has(line.paymentId))
        report.errors.push(`Request ${c.id}: unknown payment ${line.paymentId}`)
      else if (claimedPayments.has(target) || claimedInDoc.has(target))
        report.errors.push(
          `Request ${c.id}: payment ${line.paymentId} is already requested`
        )
      else if (
        !state ||
        state.status !== "paid" ||
        state.duplicateOfId ||
        state.fromBalance
      )
        report.errors.push(
          `Request ${c.id}: payment ${line.paymentId} is not a paid, counted charge`
        )
      else if (state.reimburseById !== c.partyId)
        report.errors.push(
          `Request ${c.id}: payment ${line.paymentId} belongs to another payer`
        )
      claimedInDoc.add(target)
    }
  }
  // Paybacks recorded after an earlier import merge into existing requests.
  const existingClaimList = store.listClaims()
  for (const c of doc.claims.filter((x) => existingClaims.has(x.id))) {
    const current = existingClaimList.find((x) => x.id === c.id)!
    let outstanding = current.outstandingMinor
    for (const x of c.settlements) {
      const same = current.settlements.find((y) => y.id === x.id)
      if (same) {
        // Already here: skipped, but only when it is the same record.
        if (
          same.amountMinor !== x.amountMinor ||
          same.receivedOn !== x.receivedOn ||
          (x.paybackId !== undefined && x.paybackId !== same.paybackId) ||
          (x.sourceMinor !== undefined && x.sourceMinor !== same.sourceMinor)
        )
          report.errors.push(
            `Request ${c.id}: received payment ${x.id} differs from the one already here`
          )
        continue
      }
      if (settlementIds.has(x.id)) {
        report.errors.push(
          `Request ${c.id}: duplicate received payment ${x.id}`
        )
        continue
      }
      if (x.amountMinor > outstanding) {
        report.errors.push(
          `Request ${c.id}: received payment ${x.id} exceeds what is owed`
        )
        continue
      }
      outstanding -= x.amountMinor
      settlementIds.add(x.id)
      incoming.push({
        ...x,
        claimId: c.id,
        partyId: current.partyId,
        claimCurrency: current.currency,
      })
    }
  }
  const paybackPlan = planPaybacks(store, doc, incoming, {
    knownParties,
    claimParties: new Map([
      ...existingClaimList.map((c) => [c.id, c.partyId] as const),
      ...newClaims.map((c) => [c.id, c.partyId] as const),
    ]),
    errors: report.errors,
  })
  // Themes restore as saved: ids that a newer built-in took are renamed,
  // and contrast is enforced when a theme is edited, not when it is
  // restored (checks can tighten between versions).
  if (doc.settings?.themes)
    doc.settings.themes = normalizeCustomThemes(doc.settings.themes)

  // Referential checks, so a dry run reports every problem at once. Only
  // records that will be written are checked against write invariants.
  const planNames = new Set(
    store.listPlans().map((p) => `${p.serviceId}\u0000${foldAscii(p.name)}`)
  )
  for (const p of create.plans) {
    checkAmount(`Plan ${p.id}`, p.priceMinor)
    if (!known.services.has(p.serviceId))
      report.errors.push(`Plan ${p.id}: unknown service ${p.serviceId}`)
    const key = `${p.serviceId}\u0000${foldAscii(p.name)}`
    if (planNames.has(key))
      report.errors.push(
        `Plan ${p.id}: "${p.name}" already exists for this service`
      )
    planNames.add(key)
  }
  for (const a of create.accounts)
    if (!known.services.has(a.serviceId))
      report.errors.push(`Account ${a.id}: unknown service ${a.serviceId}`)
  const finalDuplicateOf = new Map(duplicateOf)
  const paymentLinks = new Map<string, string[]>()
  for (const p of existingPayments) {
    const links: string[] = []
    if (p.refundOfId) links.push(p.refundOfId)
    if (p.duplicateOfId) links.push(p.duplicateOfId)
    if (links.length) paymentLinks.set(p.id, links)
  }
  for (const p of create.payments) {
    finalDuplicateOf.set(p.id, p.duplicateOfId)
    const links: string[] = []
    if (p.refundOfId) links.push(p.refundOfId)
    if (p.duplicateOfId) links.push(p.duplicateOfId)
    if (links.length) paymentLinks.set(p.id, links)
  }
  for (const b of newBudgets)
    for (const a of b.amounts) checkAmount(`Budget ${b.id}`, a.amountMinor)
  for (const p of doc.paybacks) checkAmount(`Payback ${p.id}`, p.amountMinor)
  for (const c of newClaims) {
    for (const l of c.lines) checkAmount(`Request ${c.id}`, l.amountMinor)
    for (const x of c.settlements) {
      checkAmount(`Request ${c.id}`, x.amountMinor)
      checkAmount(`Request ${c.id}`, x.sourceMinor)
    }
  }
  for (const p of create.payments) {
    checkAmount(`Payment ${p.id}`, p.amountMinor)
    checkAmount(`Payment ${p.id}`, p.faceAmountMinor)
    checkAmount(`Payment ${p.id}`, p.creditAmountMinor)
    if (!known.accounts.has(p.accountId))
      report.errors.push(`Payment ${p.id}: unknown account ${p.accountId}`)
    if (p.planId && !known.plans.has(p.planId))
      report.errors.push(`Payment ${p.id}: unknown plan ${p.planId}`)
    if (
      p.planId &&
      planService.get(p.planId) !== accountService.get(p.accountId)
    )
      report.errors.push(
        `Payment ${p.id}: plan ${p.planId} belongs to another service than account ${p.accountId}`
      )
    for (const [field, link] of [
      ["refund", p.refundOfId],
      ["duplicate", p.duplicateOfId],
    ] as const) {
      if (!link) continue
      if (link === p.id) report.errors.push(`Payment ${p.id}: links to itself`)
      else if (!known.payments.has(link))
        report.errors.push(`Payment ${p.id}: unknown linked payment ${link}`)
      else if (field === "duplicate" && finalDuplicateOf.get(link))
        report.errors.push(
          `Payment ${p.id}: duplicates ${link}, which is itself a duplicate`
        )
    }
    // Detect refund/duplicate link cycles (e.g. A -> B -> A) before insert.
    if (
      (p.refundOfId && p.refundOfId !== p.id) ||
      (p.duplicateOfId && p.duplicateOfId !== p.id)
    ) {
      const seen = new Set<string>()
      const stack = (paymentLinks.get(p.id) ?? []).filter((id) => id !== p.id)
      while (stack.length) {
        const cur = stack.pop()!
        if (cur === p.id) {
          report.errors.push(`Payment ${p.id}: linked payment cycle`)
          break
        }
        if (seen.has(cur)) continue
        seen.add(cur)
        for (const next of paymentLinks.get(cur) ?? []) stack.push(next)
      }
    }
    if (p.methodId && !knownMethods.has(p.methodId))
      report.errors.push(`Payment ${p.id}: unknown payment method`)
    if (p.reimburseById && !knownParties.has(p.reimburseById))
      report.errors.push(`Payment ${p.id}: unknown payer`)
    checkAssignment(`Payment ${p.id}`, p)
    if (p.budgetId && p.reimburseById)
      report.errors.push(
        `Payment ${p.id}: paid back by someone and in a budget at once`
      )
    if (p.fromBalance) {
      if (!BALANCE_KINDS.includes(p.kind))
        report.errors.push(
          `Payment ${p.id}: a top-up cannot be paid from the balance`
        )
      if (p.methodId || p.reimburseById || p.budgetId)
        report.errors.push(
          `Payment ${p.id}: paid from the balance, yet with a card, a payer or a budget`
        )
    }
    if (p.periodStart && p.periodEnd && p.periodStart > p.periodEnd)
      report.errors.push(`Payment ${p.id}: period ends before it starts`)
    if ((p.faceAmountMinor == null) !== (p.faceCurrency == null))
      report.errors.push(
        `Payment ${p.id}: face value needs both amount and currency`
      )
    if (!paymentRules.creditComplete(p))
      report.errors.push(
        `Payment ${p.id}: the credited amount needs both amount and currency`
      )
    if (!paymentRules.creditOnTopUp(p))
      report.errors.push(`Payment ${p.id}: only a top-up adds credit`)
  }

  const icons = doc.serviceIcons.flatMap((icon) => {
    const data = Buffer.from(icon.data, "base64")
    const mime = sniffImage(data)
    if (
      !mime ||
      data.length > MAX_ICON_BYTES ||
      !validIconDimensions(data, mime)
    ) {
      report.errors.push(
        `Icon for service ${icon.serviceId}: not a supported image`
      )
      return []
    }
    if (!known.services.has(icon.serviceId)) {
      report.errors.push(`Icon for unknown service ${icon.serviceId}`)
      return []
    }
    // Existing services keep their current icon.
    if (existing.services.has(icon.serviceId)) return []
    return [
      { serviceId: icon.serviceId, mime, data, source: icon.source ?? null },
    ]
  })
  const withIcon = new Set(icons.map((i) => i.serviceId))
  create.services = create.services.map((s) =>
    s.icon === "custom" && !withIcon.has(s.id) ? { ...s, icon: null } : s
  )

  for (const key of ["services", "plans", "accounts", "payments"] as const) {
    report.created[key] = create[key].length
    report.skipped[key] = doc[key].length - create[key].length
  }
  if (report.errors.length > 0 && !options.dryRun) {
    report.created = { services: 0, plans: 0, accounts: 0, payments: 0 }
  }
  if (report.errors.length > 0 || options.dryRun) return report

  const write = () => {
    const db = store.db
    // Spending rows may refer to built-in categories: make sure they exist.
    ensureDefaultCategories(db)
    if (doc.settings) {
      // The old allowance setting became a budget above.
      const { themes, allowance: _allowance, ...rest } = doc.settings
      // A zone this runtime does not know would break every dated view.
      if (rest.timeZone !== undefined && !knownZone(rest.timeZone))
        delete rest.timeZone
      store.updateSettings(rest)
      // Themes merge by id; existing ones are kept.
      const have = new Set((store.getSettings().themes ?? []).map((t) => t.id))
      for (const theme of themes ?? [])
        if (!have.has(theme.id)) store.saveTheme(theme)
    }
    // Money accounts first: cards point at them.
    for (const a of spendingPlan.accounts)
      db.insert(moneyAccounts)
        .values({
          ...a,
          institution: a.institution ?? null,
          archivedAt: a.archivedAt ?? null,
        })
        .run()
    for (const m of newMethods) db.insert(paymentMethods).values(m).run()
    for (const p of newParties) db.insert(parties).values(p).run()
    for (const { amounts, ends, ...b } of newBudgets) {
      db.insert(budgets).values(b).run()
      for (const a of amounts)
        db.insert(budgetAmounts)
          .values({
            budgetId: b.id,
            ...a,
            startDay: written.get(b.id)?.get(a.fromMonth) ?? null,
          })
          .run()
      for (const e of ends)
        db.insert(budgetMonthEnds)
          .values({ budgetId: b.id, ...e })
          .run()
    }
    for (const s of create.services) db.insert(services).values(s).run()
    for (const icon of icons) db.insert(serviceIcons).values(icon).run()
    for (const p of create.plans) db.insert(plans).values(p).run()
    for (const a of create.accounts) db.insert(accounts).values(a).run()
    // Insert every payment after the payments it links to (refunds can
    // point at records that are themselves duplicates).
    const pending = new Map(create.payments.map((p) => [p.id, p]))
    const insert = (p: (typeof create.payments)[number]) => {
      pending.delete(p.id)
      for (const link of [p.refundOfId, p.duplicateOfId]) {
        const target = link ? pending.get(link) : undefined
        if (target) insert(target)
      }
      db.insert(payments).values(p).run()
    }
    // Inserting a payment removes it (and what it links to) from `pending`;
    // a Map skips entries deleted during iteration.
    for (const p of pending.values()) if (pending.has(p.id)) insert(p)
    // Cards from a backup follow the rule migration 0021 set: a card on an
    // account is charged in its currency, one without a currency takes the
    // single currency its charges were recorded in. Payments stay as they
    // were written; those in another currency show under "Needs review".
    for (const m of newMethods) {
      if (m.accountId) {
        db.run(
          sql`update ${paymentMethods} set currency = (select currency from ${moneyAccounts} where id = ${m.accountId}) where id = ${m.id}`
        )
      } else if (!m.currency) {
        db.run(
          sql`update ${paymentMethods} set currency = (select min(currency) from ${payments} where method_id = ${m.id} and status in ('paid', 'pending')) where id = ${m.id} and (select count(distinct currency) from ${payments} where method_id = ${m.id} and status in ('paid', 'pending')) = 1`
        )
      }
    }
    // Imported requests keep their number unless this ledger already uses
    // it; the rest are numbered after the highest one.
    const numbers = new Set(store.listClaims().map((c) => c.number))
    let nextNumber = [
      ...numbers,
      ...newClaims.map((c) => c.number ?? 0),
    ].reduce((a, b) => Math.max(a, b), 0)
    for (const c of newClaims) {
      const number =
        c.number && !numbers.has(c.number) ? c.number : ++nextNumber
      numbers.add(number)
      db.insert(claims)
        .values({
          id: c.id,
          number,
          partyId: c.partyId,
          currency: c.currency,
          requestedOn: c.requestedOn,
          note: c.note ?? null,
        })
        .run()
      for (const line of c.lines) {
        if (line.paymentId)
          db.insert(claimLines)
            .values({
              claimId: c.id,
              paymentId: resolve(line.paymentId) ?? line.paymentId,
              amountMinor: line.amountMinor,
            })
            .run()
      }
    }
    for (const p of paybackPlan.paybacks) db.insert(paybacks).values(p).run()
    for (const x of paybackPlan.settlements)
      db.insert(settlements).values(x).run()
    // Spending lines last: their splits point at payments, payers and categories.
    const pendingCategories = new Map(
      spendingPlan.categories.map((c) => [c.id, c])
    )
    const insertCategory = (c: (typeof spendingPlan.categories)[number]) => {
      pendingCategories.delete(c.id)
      const parent = c.parentId ? pendingCategories.get(c.parentId) : undefined
      if (parent) insertCategory(parent)
      db.insert(categories)
        .values({
          id: c.id,
          key: c.key ?? null,
          name: c.name ?? null,
          parentId: c.parentId ?? null,
          kind: c.kind,
          archivedAt: c.archivedAt ?? null,
        })
        .run()
    }
    for (const c of pendingCategories.values())
      if (pendingCategories.has(c.id)) insertCategory(c)
    for (const r of spendingPlan.rules)
      db.insert(rules)
        .values({
          ...r,
          categoryId: r.categoryId ?? null,
          partyId: r.partyId ?? null,
          payee: r.payee ?? null,
          purpose: r.purpose ?? null,
        })
        .run()
    for (const b of spendingPlan.imports)
      db.insert(importBatches)
        .values({
          ...b,
          fileName: b.fileName ?? null,
          accountId: b.accountId ?? null,
          periodFrom: b.periodFrom ?? null,
          periodTo: b.periodTo ?? null,
        })
        .run()
    for (const { splits: lines, ...e } of spendingPlan.entries) {
      db.insert(entries)
        .values({
          ...e,
          raw: e.raw ?? null,
          // A card the backup does not hold is not brought back by an undo.
          handMethodId:
            e.handMethodId && knownMethods.has(e.handMethodId)
              ? e.handMethodId
              : null,
        })
        .run()
      for (const s of lines)
        db.insert(splits)
          .values({
            ...s,
            shareOf: s.shareOf && splitPayers.has(s.shareOf) ? s.shareOf : null,
            entryId: e.id,
            paymentId: s.paymentId
              ? (resolve(s.paymentId) ?? s.paymentId)
              : null,
          })
          .run()
    }
    // Requested statement lines, once their splits exist.
    for (const c of newClaims)
      for (const line of c.lines)
        if (line.splitId)
          db.insert(claimSplitLines)
            .values({
              claimId: c.id,
              splitId: line.splitId,
              amountMinor: line.amountMinor,
            })
            .run()
  }

  try {
    store.transaction(write)
  } catch (error) {
    report.errors.push(error instanceof Error ? error.message : String(error))
    report.created = { services: 0, plans: 0, accounts: 0, payments: 0 }
    report.skipped = { services: 0, plans: 0, accounts: 0, payments: 0 }
  }
  return report
}

/**
 * Resolves the paybacks behind the received parts being imported. A part
 * from a version 1 backup becomes a payback of its own with the same id,
 * so importing the file again changes nothing. Paybacks already here must
 * match the file; a new one must pay for something and never apply more
 * than it brought.
 */
function planPaybacks(
  store: Store,
  doc: z.output<typeof ledgerDocument>,
  incoming: (z.output<
    typeof ledgerDocument
  >["claims"][number]["settlements"][number] & {
    claimId: string
    partyId: string
    claimCurrency: string
  })[],
  ctx: {
    knownParties: Set<string>
    claimParties: Map<string, string>
    errors: string[]
  }
) {
  // Version 2 names the payback of every part and what was taken from it,
  // also for parts already here (which are then skipped).
  if (doc.version >= 2)
    for (const c of doc.claims)
      for (const x of c.settlements)
        if (x.paybackId === undefined || x.sourceMinor === undefined)
          ctx.errors.push(
            `Received payment ${x.id}: a version 2 backup names its payback and source amount`
          )
  const existing = new Map(store.listPaybacks().map((p) => [p.id, p]))
  const used = new Map(
    [...existing.values()].map((p) => [p.id, p.amountMinor - p.leftoverMinor])
  )
  const made = new Set(
    [...existing.values()].map((p) => p.createdClaimId).filter(Boolean)
  )
  const fresh = new Map<
    string,
    {
      id: string
      partyId: string
      receivedOn: string
      amountMinor: number
      currency: string
      note: string | null
      createdClaimId: string | null
    }
  >()
  const seen = new Set<string>()
  for (const p of doc.paybacks) {
    if (seen.has(p.id))
      ctx.errors.push(`Payback ${p.id} appears more than once`)
    seen.add(p.id)
    const here = existing.get(p.id)
    if (here) {
      if (
        here.partyId !== p.partyId ||
        here.receivedOn !== p.receivedOn ||
        here.amountMinor !== p.amountMinor ||
        here.currency !== p.currency ||
        here.createdClaimId !== (p.createdClaimId ?? null)
      )
        ctx.errors.push(`Payback ${p.id} differs from the one already here`)
      continue
    }
    if (!ctx.knownParties.has(p.partyId))
      ctx.errors.push(`Payback ${p.id}: unknown payer`)
    const createdClaimId = p.createdClaimId ?? null
    if (createdClaimId) {
      if (ctx.claimParties.get(createdClaimId) !== p.partyId)
        ctx.errors.push(
          `Payback ${p.id}: the request it made is unknown or another payer's`
        )
      if (made.has(createdClaimId))
        ctx.errors.push(
          `Payback ${p.id}: another payback made request ${createdClaimId}`
        )
      made.add(createdClaimId)
    }
    fresh.set(p.id, { ...p, note: p.note ?? null, createdClaimId })
  }

  const parts: {
    id: string
    paybackId: string
    claimId: string
    receivedOn: string
    amountMinor: number
    sourceMinor: number
    note: null
  }[] = []
  for (const x of incoming) {
    const paybackId = x.paybackId ?? x.id
    if (!x.paybackId && !existing.has(paybackId) && !fresh.has(paybackId))
      fresh.set(paybackId, {
        id: paybackId,
        partyId: x.partyId,
        receivedOn: x.receivedOn,
        amountMinor: x.amountMinor,
        currency: x.claimCurrency,
        note: x.note ?? null,
        createdClaimId: null,
      })
    // A payback already here is complete: a file cannot spend what it kept.
    if (existing.has(paybackId)) {
      ctx.errors.push(
        `Received payment ${x.id}: payback ${paybackId} is already here without it (a payback is recorded and undone whole)`
      )
      continue
    }
    const payback = fresh.get(paybackId)
    if (!payback) {
      ctx.errors.push(`Received payment ${x.id}: unknown payback ${paybackId}`)
      continue
    }
    const sourceMinor = x.sourceMinor ?? x.amountMinor
    if (payback.partyId !== x.partyId)
      ctx.errors.push(
        `Received payment ${x.id}: its payback came from another payer`
      )
    if (x.receivedOn !== payback.receivedOn)
      ctx.errors.push(
        `Received payment ${x.id}: its day differs from its payback's`
      )
    if (payback.currency === x.claimCurrency && sourceMinor !== x.amountMinor)
      ctx.errors.push(
        `Received payment ${x.id}: amounts in one currency must match`
      )
    used.set(paybackId, (used.get(paybackId) ?? 0) + sourceMinor)
    parts.push({
      id: x.id,
      paybackId,
      claimId: x.claimId,
      receivedOn: payback.receivedOn,
      amountMinor: x.amountMinor,
      sourceMinor,
      note: null,
    })
  }
  // A payback made the request it names only if it paid part of it.
  for (const p of fresh.values())
    if (
      p.createdClaimId &&
      !parts.some((x) => x.paybackId === p.id && x.claimId === p.createdClaimId)
    )
      ctx.errors.push(
        `Payback ${p.id}: it pays nothing of the request it says it made`
      )
  for (const p of [...existing.values(), ...fresh.values()]) {
    const applied = used.get(p.id) ?? 0
    if (fresh.has(p.id) && applied <= 0)
      ctx.errors.push(`Payback ${p.id} pays for no request`)
    if (applied > p.amountMinor)
      ctx.errors.push(`Payback ${p.id}: more applied than received`)
  }
  return { paybacks: [...fresh.values()], settlements: parts }
}
