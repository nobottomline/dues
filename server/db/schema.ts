import { sql } from "drizzle-orm"
import {
  type AnySQLiteColumn,
  blob,
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core"
import {
  INTERVAL_UNITS,
  PAYMENT_KINDS,
  PAYMENT_STATUSES,
  RENEWAL_MODES,
} from "../../shared/domain"
import { BUDGET_SCOPES } from "../../shared/budgets"
import {
  ENTRY_STATES,
  MONEY_ACCOUNT_KINDS,
  RULE_DIRECTIONS,
  RULE_FIELDS,
  RULE_OPS,
  SPLIT_PURPOSES,
} from "../../shared/spending"

const timestamps = {
  createdAt: text("created_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
}

export const services = sqliteTable(
  "services",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    website: text("website"),
    category: text("category"),
    color: text("color"),
    /**
     * `si:<slug>` for a bundled Simple Icons glyph, `custom` for an image in
     * service_icons, `none` for the monogram, null when not decided yet.
     */
    icon: text("icon"),
    /**
     * Days access usually lasts after a paid period ends. A payment within
     * this window continues the subscription; null means the app default.
     */
    graceDays: integer("grace_days"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [uniqueIndex("services_name_unique").on(sql`lower(${t.name})`)]
)

/** Uploaded or fetched service images, kept out of the services row. */
export const serviceIcons = sqliteTable("service_icons", {
  serviceId: text("service_id")
    .primaryKey()
    .references(() => services.id, { onDelete: "cascade" }),
  mime: text("mime").notNull(),
  data: blob("data", { mode: "buffer" }).notNull(),
  source: text("source"),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
})

export const plans = sqliteTable(
  "plans",
  {
    id: text("id").primaryKey(),
    serviceId: text("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    rank: integer("rank").notNull().default(0),
    priceMinor: integer("price_minor"),
    currency: text("currency"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("plans_service_name_unique").on(
      t.serviceId,
      sql`lower(${t.name})`
    ),
    index("plans_order_idx").on(t.serviceId, t.rank, t.name),
  ]
)

export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    serviceId: text("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    login: text("login"),
    intervalUnit: text("interval_unit", { enum: INTERVAL_UNITS })
      .notNull()
      .default("month"),
    intervalCount: integer("interval_count").notNull().default(1),
    renewal: text("renewal", { enum: RENEWAL_MODES })
      .notNull()
      .default("manual"),
    notes: text("notes"),
    /** Defaults copied onto new payments of this account. */
    defaultMethodId: text("default_method_id").references(
      () => paymentMethods.id,
      { onDelete: "set null" }
    ),
    reimburseById: text("reimburse_by_id").references(() => parties.id, {
      onDelete: "set null",
    }),
    /** Identity verified with documents (KYC) at the service. */
    kycVerified: integer("kyc_verified", { mode: "boolean" })
      .notNull()
      .default(false),
    /** The service banned the account; paid time after the ban is lost. */
    banned: integer("banned", { mode: "boolean" }).notNull().default(false),
    bannedOn: text("banned_on"),
    archivedAt: text("archived_at"),
    ...timestamps,
  },
  (t) => [
    index("accounts_service_idx").on(t.serviceId),
    index("accounts_order_idx").on(t.serviceId, sql`lower(${t.label})`),
    check("accounts_interval_count_positive", sql`${t.intervalCount} > 0`),
  ]
)

/**
 * Places money lives (a current account, savings, a transit card, cash).
 * `identifiers` are account numbers or card masks that statement importers
 * use to recognise the account.
 */
export const moneyAccounts = sqliteTable("money_accounts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: MONEY_ACCOUNT_KINDS })
    .notNull()
    .default("current"),
  institution: text("institution"),
  currency: text("currency").notNull(),
  identifiers: text("identifiers", { mode: "json" })
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'`),
  archivedAt: text("archived_at"),
  ...timestamps,
})

/** Cards, bank accounts and wallets payments are made from. */
export const paymentMethods = sqliteTable(
  "payment_methods",
  {
    id: text("id").primaryKey(),
    label: text("label").notNull(),
    kind: text("kind", {
      enum: ["card", "bank", "cash", "wallet", "crypto", "other"],
    })
      .notNull()
      .default("card"),
    institution: text("institution"),
    last4: text("last4"),
    currency: text("currency"),
    /** The money account this card draws on, when known. */
    accountId: text("account_id").references(() => moneyAccounts.id, {
      onDelete: "set null",
    }),
    archivedAt: text("archived_at"),
    ...timestamps,
  },
  (t) => [index("payment_methods_label_idx").on(sql`lower(${t.label})`)]
)

/** People or organisations who pay some charges back (parents, employer). */
export const parties = sqliteTable(
  "parties",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    currency: text("currency"),
    note: text("note"),
    /** The language requests are written in for this payer (a UI locale). */
    locale: text("locale"),
    /** How this payer can pay back: shown on the request and its PDF. */
    paymentDetails: text("payment_details"),
    archivedAt: text("archived_at"),
    ...timestamps,
  },
  (t) => [uniqueIndex("parties_name_unique").on(sql`lower(${t.name})`)]
)

/**
 * A monthly amount someone sets aside for a kind of spending. The rule
 * (scope, charge currencies) is the budget's identity and holds for every
 * month; amounts are dated in budget_amounts.
 */
export const budgets = sqliteTable(
  "budgets",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    /** Who funds it (parents, an employer), if anyone. */
    partyId: text("party_id").references(() => parties.id, {
      onDelete: "restrict",
    }),
    /** What it takes on its own; `manual` takes only assigned charges. */
    scope: text("scope", { enum: BUDGET_SCOPES }).notNull(),
    /** Charge currencies the automatic rule takes; empty means any. */
    currencies: text("currencies", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    currency: text("currency").notNull(),
    ...timestamps,
  },
  (t) => [index("budgets_party_idx").on(t.partyId)]
)

/**
 * The amount of a budget from a month on, until the next row. A null
 * amount pauses the budget from that month. Each month's period starts on
 * `start_day` (the last day of a shorter month) and runs until the next
 * month's starts; a null day follows the row before it, so moving a day
 * carries to the months that never chose one of their own. A month's
 * own end lives in budget_month_ends.
 */
export const budgetAmounts = sqliteTable(
  "budget_amounts",
  {
    budgetId: text("budget_id")
      .notNull()
      .references(() => budgets.id, { onDelete: "cascade" }),
    /** `YYYY-MM`. */
    fromMonth: text("from_month").notNull(),
    startDay: integer("start_day"),
    amountMinor: integer("amount_minor"),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.budgetId, t.fromMonth] }),
    check(
      "budget_amounts_start_day",
      sql`${t.startDay} is null or ${t.startDay} between 1 and 31`
    ),

    check(
      "budget_amounts_amount_positive",
      sql`${t.amountMinor} is null or ${t.amountMinor} > 0`
    ),
  ]
)

/**
 * The day one month's period of a budget ends, when it ends before the
 * next one starts: that month's money ran out. It belongs to that month
 * alone, apart from the amounts, which hold from a month on.
 */
export const budgetMonthEnds = sqliteTable(
  "budget_month_ends",
  {
    budgetId: text("budget_id")
      .notNull()
      .references(() => budgets.id, { onDelete: "cascade" }),
    /** `YYYY-MM`. */
    month: text("month").notNull(),
    /** `YYYY-MM-DD`. */
    endsOn: text("ends_on").notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.budgetId, t.month] })]
)

export const payments = sqliteTable(
  "payments",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    planId: text("plan_id").references(() => plans.id, {
      onDelete: "set null",
    }),
    kind: text("kind", { enum: PAYMENT_KINDS })
      .notNull()
      .default("subscription"),
    status: text("status", { enum: PAYMENT_STATUSES })
      .notNull()
      .default("paid"),
    paidOn: text("paid_on").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    periodStart: text("period_start"),
    periodEnd: text("period_end"),
    seats: integer("seats").notNull().default(1),
    channel: text("channel"),
    externalId: text("external_id"),
    /** Where the record came from: `manual` or `import:<format>`. */
    source: text("source").notNull().default("manual"),
    sourceTitle: text("source_title"),
    sourceUrl: text("source_url"),
    faceAmountMinor: integer("face_amount_minor"),
    faceCurrency: text("face_currency"),
    /**
     * A top-up's credit at the service when it is not the whole charge (a
     * fee the service kept); null when all of it became credit.
     */
    creditAmountMinor: integer("credit_amount_minor"),
    creditCurrency: text("credit_currency"),
    methodId: text("method_id").references(() => paymentMethods.id, {
      onDelete: "set null",
    }),
    /** Who is expected to pay this charge back, if anyone. */
    reimburseById: text("reimburse_by_id").references(() => parties.id, {
      onDelete: "set null",
    }),
    refundOfId: text("refund_of_id").references(
      (): AnySQLiteColumn => payments.id,
      { onDelete: "set null" }
    ),
    duplicateOfId: text("duplicate_of_id").references(
      (): AnySQLiteColumn => payments.id,
      { onDelete: "set null" }
    ),
    /** The budget the owner assigned this charge to; null decides by rules. */
    budgetId: text("budget_id").references(() => budgets.id, {
      onDelete: "restrict",
    }),
    /** Left out of every budget (paid from the owner's own money). */
    offBudget: integer("off_budget", { mode: "boolean" })
      .notNull()
      .default(false),
    /**
     * Paid from credit kept at the service (a top-up), not from a card: it
     * buys its period but is no spending of its own; the top-up was.
     */
    fromBalance: integer("from_balance", { mode: "boolean" })
      .notNull()
      .default(false),
    note: text("note"),
    ...timestamps,
  },
  (t) => [
    index("payments_account_paid_idx").on(t.accountId, t.paidOn),
    // The ledger's total order (paid day, when recorded, id), newest first
    // by a reverse scan; also serves every range on the paid day.
    index("payments_order_idx").on(t.paidOn, t.createdAt, t.id),
    // Counted payments by status and day (bounds, month totals, review queue).
    index("payments_counted_paid_idx")
      .on(t.status, t.paidOn)
      .where(sql`${t.duplicateOfId} is null`),
    index("payments_counted_active_idx")
      .on(t.status, t.fromBalance, t.paidOn)
      .where(sql`${t.duplicateOfId} is null`),
    index("payments_reimburse_active_idx")
      .on(t.status, t.fromBalance, t.paidOn, t.createdAt, t.id, t.reimburseById)
      .where(
        sql`${t.reimburseById} is not null and ${t.duplicateOfId} is null`
      ),
    // FX demand loose index scans by currency and face currency.
    index("payments_currency_paid_idx").on(t.currency, t.paidOn),
    index("payments_face_currency_idx")
      .on(t.faceCurrency, t.paidOn)
      .where(sql`${t.faceCurrency} is not null`),
    // Rare references: partial indexes keep counters and deletes cheap.
    index("payments_reimburse_idx")
      .on(t.reimburseById)
      .where(sql`${t.reimburseById} is not null`),
    index("payments_duplicate_idx")
      .on(t.duplicateOfId)
      .where(sql`${t.duplicateOfId} is not null`),
    index("payments_budget_idx")
      .on(t.budgetId)
      .where(sql`${t.budgetId} is not null`),
    index("payments_method_idx")
      .on(t.methodId)
      .where(sql`${t.methodId} is not null`),
    // Re-importing the same file must not create duplicates.
    uniqueIndex("payments_source_external_unique")
      .on(t.source, t.externalId)
      .where(sql`${t.externalId} is not null`),
    check("payments_amount_non_negative", sql`${t.amountMinor} >= 0`),
    check("payments_seats_positive", sql`${t.seats} > 0`),
  ]
)

/**
 * Daily reference rates. `perUnit` is how many units of the source's pivot
 * currency one unit of `currency` is worth on `day` (CBR pivots on RUB, ECB
 * on EUR). Cross rates are computed through the pivot.
 */
export const fxRates = sqliteTable(
  "fx_rates",
  {
    source: text("source").notNull(),
    day: text("day").notNull(),
    currency: text("currency").notNull(),
    perUnit: real("per_unit").notNull(),
    fetchedAt: text("fetched_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  },
  (t) => [primaryKey({ columns: [t.source, t.currency, t.day] })]
)

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
})

/** Append-only change log so edits can be reviewed and undone by hand. */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: text("at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    /** The user (or token) that made the change, when known. */
    actor: text("actor"),
    before: text("before", { mode: "json" }),
    after: text("after", { mode: "json" }),
  },
  (t) => [index("audit_entity_idx").on(t.entity, t.entityId)]
)

/** A request to a party to pay back a set of charges. */
export const claims = sqliteTable(
  "claims",
  {
    id: text("id").primaryKey(),
    partyId: text("party_id")
      .notNull()
      .references(() => parties.id, { onDelete: "restrict" }),
    currency: text("currency").notNull(),
    requestedOn: text("requested_on").notNull(),
    note: text("note"),
    /** The request's number in this workspace: 1, 2, 3… in creation order. */
    number: integer("number").notNull(),
    ...timestamps,
  },
  (t) => [
    index("claims_party_idx").on(t.partyId),
    index("claims_order_idx").on(t.requestedOn, t.createdAt),
    uniqueIndex("claims_number_unique").on(t.number),
  ]
)

/**
 * One charge inside a claim, with the agreed amount in the claim currency
 * (converted at the charge day's rate when the claim was made). A payment
 * can belong to one claim only.
 */
export const claimLines = sqliteTable(
  "claim_lines",
  {
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    paymentId: text("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    amountMinor: integer("amount_minor").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.claimId, t.paymentId] }),
    uniqueIndex("claim_lines_payment_unique").on(t.paymentId),
  ]
)

/**
 * Money that arrived from a party: one transfer, in the currency it came
 * in. Settlements spread it over requests; what they leave unused is kept
 * by the owner (rounding or a gift), never silently.
 */
export const paybacks = sqliteTable(
  "paybacks",
  {
    id: text("id").primaryKey(),
    partyId: text("party_id")
      .notNull()
      .references(() => parties.id, { onDelete: "restrict" }),
    receivedOn: text("received_on").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    note: text("note"),
    /** The request this payback made of charges not requested before. */
    createdClaimId: text("created_claim_id").references(() => claims.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (t) => [
    index("paybacks_party_idx").on(t.partyId),
    index("paybacks_order_idx").on(t.receivedOn, t.createdAt),
    uniqueIndex("paybacks_created_claim_unique")
      .on(t.createdClaimId)
      .where(sql`${t.createdClaimId} is not null`),
    check("paybacks_amount_positive", sql`${t.amountMinor} > 0`),
  ]
)

/**
 * The part of a payback applied to one claim: `amountMinor` in the claim
 * currency, `sourceMinor` taken from the payback in its own currency.
 * `receivedOn` repeats the payback day for readers of single settlements.
 */
export const settlements = sqliteTable(
  "settlements",
  {
    id: text("id").primaryKey(),
    paybackId: text("payback_id")
      .notNull()
      .references(() => paybacks.id, { onDelete: "cascade" }),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "restrict" }),
    receivedOn: text("received_on").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    sourceMinor: integer("source_minor").notNull(),
    note: text("note"),
    ...timestamps,
  },
  (t) => [
    index("settlements_claim_idx").on(t.claimId),
    index("settlements_payback_idx").on(t.paybackId),
    index("settlements_order_idx").on(t.receivedOn, t.createdAt),
    check("settlements_amount_positive", sql`${t.amountMinor} > 0`),
    check("settlements_source_positive", sql`${t.sourceMinor} > 0`),
  ]
)

/* ---------------------------- Everyday spending ---------------------------- */

/** Spending and income categories; built-ins carry a translation `key`. */
export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    key: text("key"),
    name: text("name"),
    parentId: text("parent_id").references(
      (): AnySQLiteColumn => categories.id,
      {
        onDelete: "set null",
      }
    ),
    kind: text("kind", { enum: ["expense", "income"] }).notNull(),
    archivedAt: text("archived_at"),
    ...timestamps,
  },
  (t) => [
    index("categories_parent_idx")
      .on(t.parentId)
      .where(sql`${t.parentId} is not null`),
  ]
)

/** Owner rules: how lines matching a pattern are classified. */
export const rules = sqliteTable(
  "rules",
  {
    id: text("id").primaryKey(),
    field: text("field", { enum: RULE_FIELDS }).notNull().default("text"),
    op: text("op", { enum: RULE_OPS }).notNull().default("contains"),
    value: text("value").notNull(),
    direction: text("direction", { enum: RULE_DIRECTIONS })
      .notNull()
      .default("any"),
    purpose: text("purpose", { enum: SPLIT_PURPOSES }),
    categoryId: text("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    partyId: text("party_id").references(() => parties.id, {
      onDelete: "set null",
    }),
    payee: text("payee"),
    priority: integer("priority").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("rules_order_idx").on(t.priority, t.createdAt)]
)

/** One imported statement file. Re-uploading the same file is a no-op. */
export const importBatches = sqliteTable(
  "import_batches",
  {
    id: text("id").primaryKey(),
    format: text("format").notNull(),
    fileName: text("file_name"),
    fileHash: text("file_hash").notNull(),
    accountId: text("account_id").references(() => moneyAccounts.id, {
      onDelete: "set null",
    }),
    periodFrom: text("period_from"),
    periodTo: text("period_to"),
    rowsTotal: integer("rows_total").notNull(),
    rowsNew: integer("rows_new").notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("import_batches_file_unique").on(t.fileHash, t.accountId),
    index("import_batches_created_idx").on(t.createdAt),
  ]
)

/** A line of a statement (or a manual operation), stored verbatim. */
export const entries = sqliteTable(
  "entries",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => moneyAccounts.id, { onDelete: "restrict" }),
    methodId: text("method_id").references(() => paymentMethods.id, {
      onDelete: "set null",
    }),
    occurredOn: text("occurred_on").notNull(),
    occurredAt: text("occurred_at"),
    postedOn: text("posted_on"),
    state: text("state", { enum: ENTRY_STATES }).notNull().default("posted"),
    /** Signed, in the account currency: outflows are negative. */
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    merchantMinor: integer("merchant_minor"),
    merchantCurrency: text("merchant_currency"),
    description: text("description").notNull(),
    counterparty: text("counterparty"),
    mcc: text("mcc"),
    bankCategory: text("bank_category"),
    bankRef: text("bank_ref"),
    cashbackMinor: integer("cashback_minor"),
    payee: text("payee"),
    note: text("note"),
    importId: text("import_id").references(() => importBatches.id, {
      onDelete: "set null",
    }),
    /** Stable identity within the account, so re-imports add only new lines. */
    fingerprint: text("fingerprint").notNull(),
    raw: text("raw", { mode: "json" }),
    /**
     * Added by hand first, then brought by a statement and joined with the
     * bank's line. Undoing that import makes it a hand-added line again.
     */
    fromManual: integer("from_manual", { mode: "boolean" })
      .notNull()
      .default(false),
    /** What the hand-added line said before the bank's line joined it. */
    handDescription: text("hand_description"),
    handPayee: text("hand_payee"),
    /** The card and the price the hand-added line had, for undoing the import. */
    handMethodId: text("hand_method_id"),
    handMerchantMinor: integer("hand_merchant_minor"),
    handMerchantCurrency: text("hand_merchant_currency"),
    repeatDays: integer("repeat_days"),
    /** The budget the owner assigned this line to; null decides by rules. */
    budgetId: text("budget_id").references(() => budgets.id, {
      onDelete: "restrict",
    }),
    /** Left out of every budget (paid from the owner's own money). */
    offBudget: integer("off_budget", { mode: "boolean" })
      .notNull()
      .default(false),
    ...timestamps,
  },
  (t) => [
    index("entries_repeat_idx")
      .on(t.repeatDays)
      .where(sql`${t.repeatDays} is not null`),
    uniqueIndex("entries_account_fingerprint_unique").on(
      t.accountId,
      t.fingerprint
    ),
    // Card totals read only the lines a card is named on.
    index("entries_method_idx")
      .on(t.methodId)
      .where(sql`${t.methodId} is not null`),
    // Undoing an import, and the operations list's exact order (keyset).
    index("entries_import_idx").on(t.importId),
    // Deleting a budget or a card checks these references.
    index("entries_budget_idx")
      .on(t.budgetId)
      .where(sql`${t.budgetId} is not null`),
    index("entries_hand_method_idx")
      .on(t.handMethodId)
      .where(sql`${t.handMethodId} is not null`),
    // Pending holds of an account (untouchedHolds and dropped-hold sweep).
    index("entries_pending_account_idx")
      .on(t.accountId, t.occurredOn)
      .where(sql`${t.state} = 'pending'`),
    // Hand-added lines of an account in a statement's date range (planHandJoins).
    index("entries_manual_account_idx")
      .on(t.accountId, t.occurredOn)
      .where(sql`${t.fingerprint} glob 'manual:*'`),
    // FX demand loose index scans by currency and merchant currency.
    index("entries_currency_occurred_idx").on(t.currency, t.occurredOn),
    index("entries_merchant_currency_idx")
      .on(t.merchantCurrency, t.occurredOn)
      .where(sql`${t.merchantCurrency} is not null`),
    // Card totals read only posted lines a card is named on (covering scan).
    index("entries_method_card_idx")
      .on(t.methodId, t.currency, t.occurredOn, t.id)
      .where(sql`${t.methodId} is not null and ${t.state} = 'posted'`),
    // Account summary aggregates (listAccounts) without heap lookups.
    index("entries_account_summary_idx").on(
      t.accountId,
      t.occurredOn,
      t.state,
      t.amountMinor
    ),
    index("entries_order_idx").on(
      t.occurredOn,
      sql`coalesce(${t.occurredAt}, '')`,
      t.createdAt,
      t.id
    ),
  ]
)

/** What an entry means. Splits of an entry sum to its amount. */
export const splits = sqliteTable(
  "splits",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    amountMinor: integer("amount_minor").notNull(),
    purpose: text("purpose", { enum: SPLIT_PURPOSES }).notNull(),
    categoryId: text("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    partyId: text("party_id").references(() => parties.id, {
      onDelete: "set null",
    }),
    /** Legs of one transfer between own accounts share this id. */
    transferGroup: text("transfer_group"),
    /** The subscription payment this charge paid. */
    paymentId: text("payment_id").references(() => payments.id, {
      onDelete: "set null",
    }),
    /** Who promised to pay this spending back (parents, an employer). */
    reimburseById: text("reimburse_by_id").references(() => parties.id, {
      onDelete: "set null",
    }),
    /** Set by the owner: rules and matching leave it alone. */
    manual: integer("manual", { mode: "boolean" }).notNull().default(false),
    /** The rule that classified it (owner rule id or `builtin-*`), if any. */
    ruleId: text("rule_id"),
    /**
     * Set when matching linked it to a payment by a guess (another payment or
     * line fitted too); the owner confirms or changes it in the review.
     */
    matchDoubt: integer("match_doubt", { mode: "boolean" })
      .notNull()
      .default(false),
    /** For a friend's share: the bill split it pays part of. */
    shareOf: text("share_of"),
    note: text("note"),
    ...timestamps,
  },
  (t) => [
    index("splits_entry_idx").on(t.entryId),
    // Most lines are no transfer leg; every lookup names a group.
    index("splits_transfer_idx")
      .on(t.transferGroup)
      .where(sql`${t.transferGroup} is not null`),
    index("splits_party_idx")
      .on(t.partyId)
      .where(sql`${t.partyId} is not null`),
    // Paybacks and friends' shares are rare among splits: partial indexes
    // keep the Money page and counters fast on large ledgers.
    index("splits_reimburse_idx")
      .on(t.reimburseById)
      .where(sql`${t.reimburseById} is not null`),
    index("splits_share_of_idx")
      .on(t.shareOf)
      .where(sql`${t.shareOf} is not null`),
    // The review queue of guessed payment links.
    index("splits_doubt_idx")
      .on(t.entryId)
      .where(sql`match_doubt = 1`),
    // Lines a deleted payment left behind (see relinkPayments).
    index("splits_unlinked_charge_idx")
      .on(t.entryId)
      .where(
        sql`payment_id is null and manual = 0 and share_of is null and purpose in ('subscription', 'refund')`
      ),
    // Card spending totals cover entry_id, amount_minor, purpose without heap reads.
    index("splits_entry_spend_idx")
      .on(t.entryId, t.amountMinor, t.purpose)
      .where(sql`${t.purpose} in ('spend', 'subscription', 'fee', 'refund')`),
    index("splits_unsorted_idx")
      .on(t.entryId, t.transferGroup)
      .where(
        sql`${t.purpose} in ('spend', 'income') and ${t.categoryId} is null and ${t.paymentId} is null`
      ),
    index("splits_category_entry_idx")
      .on(t.categoryId, t.entryId)
      .where(sql`${t.categoryId} is not null`),
    index("splits_non_spend_purpose_idx")
      .on(t.purpose, t.entryId)
      .where(sql`${t.purpose} != 'spend'`),
    index("splits_doubt_review_idx")
      .on(t.entryId, t.amountMinor)
      .where(sql`${t.matchDoubt} = 1 and ${t.manual} = 0`),
    index("splits_payment_spend_idx")
      .on(t.paymentId, t.entryId)
      .where(
        sql`${t.paymentId} is not null and ${t.purpose} in ('spend', 'subscription', 'fee', 'refund')`
      ),
    uniqueIndex("splits_payment_unique")
      .on(t.paymentId)
      .where(sql`${t.paymentId} is not null`),
  ]
)

/** Statement lines (splits) requested from a payer, beside subscription payments. */
export const claimSplitLines = sqliteTable(
  "claim_split_lines",
  {
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    splitId: text("split_id")
      .notNull()
      .references(() => splits.id, { onDelete: "restrict" }),
    amountMinor: integer("amount_minor").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.claimId, t.splitId] }),
    uniqueIndex("claim_split_lines_split_unique").on(t.splitId),
  ]
)

/**
 * Everyone's token generation until their first password reset, and the
 * one tokens made before generations existed carry, so they keep working.
 */
export const FIRST_TOKEN_GENERATION = "0"

/**
 * Personal access tokens for automations (iOS Shortcuts, scripts). Only a
 * hash is stored; a token can upload statements and add operations, nothing
 * else.
 */
export const apiTokens = sqliteTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull().unique(),
    lastUsedAt: text("last_used_at"),
    /** Who made it; the token acts for them and dies with their access. */
    createdBy: text("created_by"),
    /**
     * What it may do, comma-separated: `read`, `write`, `statements`. Tokens
     * made before scopes existed keep `statements` (upload and add lines).
     */
    scopes: text("scopes").notNull().default("statements"),
    /** After this instant the token no longer works; null = until deleted. */
    expiresAt: text("expires_at"),
    /**
     * Set while the token is switched off: it is refused like a deleted one
     * but keeps its name, access and expiry, and can be switched back on.
     */
    disabledAt: text("disabled_at"),
    /**
     * When the current secret was issued: at creation, then at each
     * regeneration. Null for tokens from before this column (their
     * `createdAt`).
     */
    issuedAt: text("issued_at"),
    /**
     * The maker's token generation when it was made (control database,
     * `token_generations`). A password reset moves the maker on, so the
     * token stops working in every workspace without opening a ledger.
     */
    generation: text("generation").notNull().default(FIRST_TOKEN_GENERATION),
    ...timestamps,
  },
  (t) => [
    index("api_tokens_created_idx").on(t.createdAt),
    index("api_tokens_maker_idx")
      .on(t.createdBy)
      .where(sql`${t.createdBy} is not null`),
  ]
)

/**
 * Results of writes sent with an Idempotency-Key, so a retried request
 * (an agent, a flaky network) returns the first answer instead of writing
 * twice. Kept for a day. `status` is null while the first request runs.
 */
export const idempotencyKeys = sqliteTable(
  "idempotency_keys",
  {
    actor: text("actor").notNull(),
    key: text("key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    status: integer("status"),
    contentType: text("content_type"),
    body: text("body"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  },
  (t) => [
    primaryKey({ columns: [t.actor, t.key] }),
    // Expired keys are swept by age.
    index("idempotency_keys_created_idx").on(t.createdAt),
  ]
)

/**
 * Read-only links to a payback request, for whoever pays it back (no account
 * needed). Only a hash of the token is stored; links expire and can be revoked.
 */
export const shareLinks = sqliteTable(
  "share_links",
  {
    id: text("id").primaryKey(),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    hash: text("hash").notNull().unique(),
    /**
     * Links made before tokens were derived from their id: a fixed end, and
     * the token cannot be shown again. Derived links have none: they live
     * while the request is open and a while after it is paid back.
     */
    expiresAt: text("expires_at"),
    /** The token is derived from the id (server/shares.ts), so it can be copied again. */
    derived: integer("derived", { mode: "boolean" }).notNull().default(false),
    /**
     * Made with this design: its page shows the payer's payment details.
     * Never changes, unlike `derived` (a lost key or an end clears that).
     */
    full: integer("full", { mode: "boolean" }).notNull().default(false),
    revokedAt: text("revoked_at"),
    lastOpenedAt: text("last_opened_at"),
    ...timestamps,
  },
  (t) => [
    index("share_links_claim_idx").on(t.claimId),
    // One live copyable link per request. Older links stay until they end.
    uniqueIndex("share_links_live_unique")
      .on(t.claimId)
      .where(sql`${t.derived} = 1 and ${t.revokedAt} is null`),
  ]
)

/**
 * What happened to a share link: opened, or its PDF downloaded, by someone
 * not signed in to the workspace. One row per device and network within
 * half an hour, with a count. The address is kept for 30 days only; the
 * rest goes with the link.
 */
export const shareLinkEvents = sqliteTable(
  "share_link_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    linkId: text("link_id")
      .notNull()
      .references(() => shareLinks.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["view", "pdf"] }).notNull(),
    at: text("at").notNull(),
    lastAt: text("last_at").notNull(),
    count: integer("count").notNull().default(1),
    /** The page or PDF language. */
    locale: text("locale"),
    /** Parsed from the user agent: browser, OS, kind, in-app browser. */
    device: text("device", { mode: "json" }),
    /** Raw user agent, cut to 400 characters. */
    userAgent: text("user_agent"),
    /** City and country from the offline database, when there is one. */
    place: text("place", { mode: "json" }),
    ip: text("ip"),
    /** A keyed hash of the address's network (/24 or /48): groups visits. */
    network: text("network"),
  },
  (t) => [
    index("share_link_events_link_idx").on(t.linkId, t.at),
    // The latest visit of a link (repeats within half an hour fold into it).
    index("share_link_events_link_last_idx").on(t.linkId, t.lastAt),
    // Covering index for link open/download counts grouped by kind.
    index("share_link_events_link_kind_idx").on(t.linkId, t.kind, t.count),
    // Addresses still kept, for forgetting them after 30 days.
    index("share_link_events_address_idx")
      .on(t.lastAt)
      .where(sql`${t.ip} is not null or ${t.userAgent} is not null`),
  ]
)
