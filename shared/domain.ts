import { z } from "zod"
import { schema } from "./schema"
import { isIsoDate, type IntervalUnit, type IsoDate } from "./dates"
import { isLocale, type Locale } from "./locales"
import { isCurrencyCode, MAX_MINOR, type CurrencyCode } from "./money"
import { webUrl, webUrlProblem } from "./web-url"

/*
 * Domain vocabulary
 * -----------------
 * Service  – a product you pay for (Claude, ChatGPT, Apple Developer Program).
 * Plan     – a tier of a service (Pro, Max 20x). `rank` orders tiers so the
 *            app can tell an upgrade from a downgrade.
 * Account  – one login at a service. A service can have many accounts; each
 *            account carries its own renewal terms and its own history.
 * Payment  – the ledger. Kinds:
 *              subscription – pays for a period of access (renews);
 *              one_time     – a fee or lifetime purchase (no renewal);
 *              top_up       – prepaid credits/balance (OpenRouter +$10, API);
 *                             its credit can be less than the charge;
 *              refund       – money returned, reduces spend.
 *             One row per money movement you made (or a vendor
 *            document you want to keep, such as a void invoice). Everything
 *            else — tier history, active state, run-rate, forecasts — is
 *            derived from payments.
 */

export const INTERVAL_UNITS = ["day", "week", "month", "year"] as const
export const RENEWAL_MODES = ["auto", "manual", "off"] as const
export const PAYMENT_KINDS = [
  "subscription",
  "one_time",
  "top_up",
  "refund",
] as const
export const PAYMENT_STATUSES = ["paid", "pending", "void", "failed"] as const

export type RenewalMode = (typeof RENEWAL_MODES)[number]
export type PaymentKind = (typeof PAYMENT_KINDS)[number]
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

export const isoDate = schema(() =>
  z
    .string()
    .refine(isIsoDate, { message: "Expected a date in YYYY-MM-DD format" })
)

export const currencyCode = schema(() =>
  z
    .string()
    .transform((value) => value.trim().toUpperCase())
    .refine(isCurrencyCode, { message: "Unknown currency code" })
)

/** Extra currencies to show totals in: each once, in the order given. */
export const displayCurrencies = schema(() =>
  z
    .array(currencyCode)
    .max(12)
    .transform((codes) => [...new Set(codes)])
)

/**
 * How long a name or text may be. The forms cap their fields at the same
 * lengths, so a long name stops at the field instead of being refused.
 */
export const TEXT_MAX = {
  serviceName: 80,
  website: 200,
  category: 40,
  notes: 2000,
  planName: 60,
  accountLabel: 80,
  login: 160,
  methodLabel: 60,
  institution: 60,
  payerName: 60,
  payerNote: 500,
  paymentDetails: 500,
  channel: 80,
  externalId: 120,
  sourceUrl: 500,
} as const

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

/**
 * A web address, stored as `webUrl` writes it: as typed, with https added
 * when no scheme was typed. The length counts the stored form.
 */
const optionalWebUrl = (max: number) =>
  z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (value === "") return null
      const problem = webUrlProblem(value, max)
      if (!problem) return webUrl(value)
      ctx.addIssue({
        code: "custom",
        message:
          problem === "tooLong"
            ? `Use an address of at most ${max} characters`
            : "Use an http or https address",
      })
      return z.NEVER
    })
    .nullable()
    .optional()

const hexColor = schema(() =>
  z.string().regex(/^#[0-9a-fA-F]{6}$/, "Expected a #RRGGBB color")
)

export const serviceInput = schema(() =>
  z.object({
    name: z.string().trim().min(1).max(TEXT_MAX.serviceName),
    website: optionalWebUrl(TEXT_MAX.website),
    category: optionalText(TEXT_MAX.category),
    color: hexColor.nullable().optional(),
    /** `si:<slug>` (bundled brand icon) or `none` (monogram). */
    icon: z
      .string()
      .regex(/^(si:[a-z0-9]+|none)$/, "Unknown icon")
      .nullable()
      .optional(),
    /** Days access lasts after a period ends; null uses DEFAULT_GRACE_DAYS. */
    graceDays: z.number().int().min(0).max(60).nullable().optional(),
    notes: optionalText(TEXT_MAX.notes),
  })
)

const planFields = schema(() =>
  z.object({
    serviceId: z.string().min(1),
    name: z.string().trim().min(1).max(TEXT_MAX.planName),
    rank: z.number().int().min(0).max(1000),
    priceMinor: z.number().int().min(0).max(MAX_MINOR).nullable().optional(),
    currency: currencyCode.nullable().optional(),
  })
)
export const planInput = schema(() =>
  planFields.extend({
    rank: planFields.shape.rank.default(0),
  })
)
export const planPatch = schema(() =>
  planFields.omit({ serviceId: true }).partial()
)

const accountFields = schema(() =>
  z.object({
    serviceId: z.string().min(1),
    label: z.string().trim().min(1).max(TEXT_MAX.accountLabel),
    login: optionalText(TEXT_MAX.login),
    intervalUnit: z.enum(INTERVAL_UNITS),
    intervalCount: z.number().int().min(1).max(120),
    renewal: z.enum(RENEWAL_MODES),
    notes: optionalText(TEXT_MAX.notes),
    kycVerified: z.boolean(),
    banned: z.boolean(),
    defaultMethodId: z.string().min(1).nullable().optional(),
    reimburseById: z.string().min(1).nullable().optional(),
    bannedOn: isoDate.nullable().optional(),
    archived: z.boolean().optional(),
  })
)
export const accountInput = schema(() =>
  accountFields.extend({
    intervalUnit: accountFields.shape.intervalUnit.default("month"),
    intervalCount: accountFields.shape.intervalCount.default(1),
    renewal: accountFields.shape.renewal.default("manual"),
    kycVerified: accountFields.shape.kycVerified.default(false),
    banned: accountFields.shape.banned.default(false),
  })
)
export const accountPatch = schema(() =>
  accountFields.omit({ serviceId: true }).partial()
)

const paymentFields = schema(() =>
  z.object({
    accountId: z.string().min(1),
    planId: z.string().min(1).nullable().optional(),
    kind: z.enum(PAYMENT_KINDS),
    status: z.enum(PAYMENT_STATUSES),
    paidOn: isoDate,
    amountMinor: z.number().int().min(0).max(MAX_MINOR),
    currency: currencyCode,
    periodStart: isoDate.nullable().optional(),
    periodEnd: isoDate.nullable().optional(),
    seats: z.number().int().min(1).max(1000),
    channel: optionalText(TEXT_MAX.channel),
    externalId: optionalText(TEXT_MAX.externalId),
    sourceTitle: optionalText(500),
    sourceUrl: optionalWebUrl(TEXT_MAX.sourceUrl),
    faceAmountMinor: z
      .number()
      .int()
      .min(0)
      .max(MAX_MINOR)
      .nullable()
      .optional(),
    faceCurrency: currencyCode.nullable().optional(),
    /**
     * A top-up only: what the service added to its balance, when that is
     * not what was paid for it (a fee kept out of the credit). Empty means
     * the whole charge became credit.
     */
    creditAmountMinor: z
      .number()
      .int()
      .min(0)
      .max(MAX_MINOR)
      .nullable()
      .optional(),
    creditCurrency: currencyCode.nullable().optional(),
    refundOfId: z.string().min(1).nullable().optional(),
    duplicateOfId: z.string().min(1).nullable().optional(),
    methodId: z.string().min(1).nullable().optional(),
    reimburseById: z.string().min(1).nullable().optional(),
    /** The budget it counts toward; null lets the budgets' rules decide. */
    budgetId: z.string().min(1).nullable().optional(),
    /** Left out of every budget (paid from the owner's own money). */
    offBudget: z.boolean().optional(),
    /**
     * Paid from credit kept at the service (an earlier top-up) rather than
     * by card: it buys its period, the top-up was the spending.
     */
    fromBalance: z.boolean().optional(),
    note: optionalText(TEXT_MAX.notes),
  })
)

type PeriodLike = { periodStart?: string | null; periodEnd?: string | null }
type FaceLike = {
  faceAmountMinor?: number | null
  faceCurrency?: string | null
}
type CreditLike = {
  kind?: string
  creditAmountMinor?: number | null
  creditCurrency?: string | null
}

const periodOrdered = (p: PeriodLike) =>
  !p.periodStart || !p.periodEnd || p.periodStart <= p.periodEnd
const faceComplete = (p: FaceLike) =>
  (p.faceAmountMinor == null) === (p.faceCurrency == null)
const creditComplete = (p: CreditLike) =>
  (p.creditAmountMinor == null) === (p.creditCurrency == null)
/** Only a top-up adds credit; a kind left out is checked on the merged row. */
const creditOnTopUp = (p: CreditLike) =>
  p.creditAmountMinor == null || p.kind === undefined || p.kind === "top_up"

const CREDIT_COMPLETE = {
  message: "The credited amount needs both an amount and a currency",
  path: ["creditCurrency"],
}
const CREDIT_ON_TOP_UP = {
  message: "Only a top-up adds credit to the balance",
  path: ["creditAmountMinor"],
}

export const paymentInput = schema(() =>
  paymentFields
    .extend({
      kind: paymentFields.shape.kind.default("subscription"),
      status: paymentFields.shape.status.default("paid"),
      seats: paymentFields.shape.seats.default(1),
    })
    .refine(periodOrdered, {
      message: "Period end must not be before its start",
      path: ["periodEnd"],
    })
    .refine(faceComplete, {
      message: "Face value needs both an amount and a currency",
      path: ["faceCurrency"],
    })
    .refine(creditComplete, CREDIT_COMPLETE)
    .refine(creditOnTopUp, CREDIT_ON_TOP_UP)
)

/**
 * Partial update. No defaults here: an omitted field must stay untouched.
 * Cross-field rules are re-checked by the server on the merged record.
 */
export const paymentPatch = schema(() => paymentFields.partial())

export const paymentRules = {
  periodOrdered,
  faceComplete,
  creditComplete,
  creditOnTopUp,
}

export const servicePatch = schema(() => serviceInput.partial())

export type ServiceInput = z.input<typeof serviceInput>
export type PlanInput = z.input<typeof planInput>
export type AccountInput = z.input<typeof accountInput>
export type PaymentInput = z.input<typeof paymentInput>

/* ----------------------------- Read models ----------------------------- */

export type Service = {
  id: string
  name: string
  website: string | null
  category: string | null
  color: string | null
  /** `si:<slug>`, `custom`, `none` or null (not decided). */
  icon: string | null
  /** Changes whenever a custom image is replaced, for cache busting. */
  iconVersion: string | null
  /** Brand background for bundled glyphs, computed by the server. */
  iconBg?: string | null
  graceDays: number | null
  notes: string | null
  createdAt: string
}

export type Plan = {
  id: string
  serviceId: string
  name: string
  rank: number
  priceMinor: number | null
  currency: CurrencyCode | null
}

export type Account = {
  id: string
  serviceId: string
  label: string
  login: string | null
  intervalUnit: IntervalUnit
  intervalCount: number
  renewal: RenewalMode
  notes: string | null
  kycVerified: boolean
  banned: boolean
  bannedOn: IsoDate | null
  defaultMethodId: string | null
  reimburseById: string | null
  archivedAt: string | null
  createdAt: string
}

export type Payment = {
  id: string
  accountId: string
  planId: string | null
  kind: PaymentKind
  status: PaymentStatus
  paidOn: IsoDate
  amountMinor: number
  currency: CurrencyCode
  periodStart: IsoDate | null
  periodEnd: IsoDate | null
  seats: number
  channel: string | null
  externalId: string | null
  source: string
  sourceTitle: string | null
  sourceUrl: string | null
  faceAmountMinor: number | null
  faceCurrency: CurrencyCode | null
  /** A top-up's credit when it differs from the charge; null: all of it. */
  creditAmountMinor: number | null
  creditCurrency: CurrencyCode | null
  refundOfId: string | null
  duplicateOfId: string | null
  methodId: string | null
  reimburseById: string | null
  budgetId: string | null
  offBudget: boolean
  /** Paid from the service's balance (an earlier top-up), not by card. */
  fromBalance: boolean
  note: string | null
  createdAt: string
  updatedAt: string
}

/**
 * Whether a payment took effect: it was paid and is not the duplicate of
 * another record. Such a payment buys its period, sets the plan and the
 * price, whether or not it is spending of its own.
 */
export function inEffect(
  p: Pick<Payment, "status" | "duplicateOfId">
): boolean {
  return p.status === "paid" && p.duplicateOfId === null
}

/**
 * Whether a payment moves money in the totals. Void and failed documents,
 * pending charges and records linked as the duplicate of another payment
 * are kept for the history but never summed; a charge paid from the
 * service's balance was already counted as the top-up that funded it.
 */
export function countsTowardTotals(
  p: Pick<Payment, "status" | "duplicateOfId" | "fromBalance">
): boolean {
  return inEffect(p) && !p.fromBalance
}

/** Kinds that can be paid from (or, for a refund, returned to) a balance. */
export const BALANCE_KINDS: readonly PaymentKind[] = [
  "subscription",
  "one_time",
  "refund",
]

/** Signed effect on spend: refunds reduce it. */
export function signedAmount(p: Pick<Payment, "kind" | "amountMinor">): number {
  return p.kind === "refund" ? -p.amountMinor : p.amountMinor
}

/* ------------------------- Compose (form) input ------------------------- */

const ref = <T extends z.ZodRawShape>(create: T) =>
  z.union([z.object({ id: z.string().min(1) }), z.object(create)])

/**
 * What the payment form submits: references to existing catalog entries or
 * names of new ones, resolved and written in a single transaction. Passing
 * `id` updates an existing payment instead of creating one.
 */
export const composePaymentInput = schema(() =>
  z.object({
    id: z.string().min(1).optional(),
    /** An existing service, a new one by name, or a catalog template id. */
    service: ref({
      name: z.string().trim().min(1).max(TEXT_MAX.serviceName),
      template: z.string().max(40).optional(),
    }),
    /** Omitted: reuse the service's only account, or create "Main". */
    account: ref({
      label: z.string().trim().min(1).max(TEXT_MAX.accountLabel),
    }).optional(),
    plan: ref({ name: z.string().trim().min(1).max(TEXT_MAX.planName) })
      .nullable()
      .optional(),
    /**
     * Mid-cycle plan change: the active subscription this new one replaces.
     * Its period is trimmed to when the new plan starts, in the same
     * transaction.
     */
    replacesPaymentId: z.string().min(1).nullable().optional(),
    /**
     * Companion prorated refund for `replacesPaymentId`, recorded in the same
     * transaction (pending until it settles on the card, or already paid).
     */
    refund: z
      .object({
        status: z.enum(PAYMENT_STATUSES).default("pending"),
        paidOn: isoDate.optional(),
        amountMinor: z.number().int().positive().max(MAX_MINOR),
        currency: currencyCode,
        faceAmountMinor: z
          .number()
          .int()
          .positive()
          .max(MAX_MINOR)
          .nullable()
          .optional(),
        faceCurrency: currencyCode.nullable().optional(),
        methodId: z.string().min(1).nullable().optional(),
        fromBalance: z.boolean().optional(),
        externalId: optionalText(TEXT_MAX.externalId),
        note: optionalText(TEXT_MAX.notes),
      })
      .refine(faceComplete, {
        message: "Face value needs both an amount and a currency",
        path: ["faceCurrency"],
      })
      .nullable()
      .optional(),
    /**
     * When recording a refund of a subscription, trim the refunded
     * subscription's period to the refund day (or its start on a full refund).
     */
    endRefundedPeriod: z.boolean().optional(),
    payment: paymentFields
      .omit({ accountId: true, planId: true })
      .extend({
        kind: paymentFields.shape.kind.default("subscription"),
        status: paymentFields.shape.status.default("paid"),
        seats: paymentFields.shape.seats.default(1),
      })
      .refine(periodOrdered, {
        message: "Period end must not be before its start",
        path: ["periodEnd"],
      })
      .refine(faceComplete, {
        message: "Face value needs both an amount and a currency",
        path: ["faceCurrency"],
      })
      .refine(creditComplete, CREDIT_COMPLETE)
      .refine(creditOnTopUp, CREDIT_ON_TOP_UP),
  })
)

export type ComposePaymentInput = z.input<typeof composePaymentInput>

/* ------------------------- Money: methods & claims ------------------------ */

export const METHOD_KINDS = [
  "card",
  "bank",
  "cash",
  "wallet",
  "crypto",
  "other",
] as const
export type MethodKind = (typeof METHOD_KINDS)[number]

export const methodInput = schema(() =>
  z.object({
    label: z.string().trim().min(1).max(TEXT_MAX.methodLabel),
    kind: z.enum(METHOD_KINDS).default("card"),
    institution: optionalText(TEXT_MAX.institution),
    last4: z
      .string()
      .trim()
      .regex(/^\d{4}$/, "Four digits")
      .nullable()
      .optional()
      .or(z.literal("").transform(() => null)),
    currency: currencyCode.nullable().optional(),
    archived: z.boolean().optional(),
  })
)
/** What is left out stays as it is: no default fills it in. */
export const methodPatch = schema(() =>
  methodInput.partial().extend({ kind: z.enum(METHOD_KINDS).optional() })
)

/** One of the app's languages (shared/locales.ts). */
export const locale = schema(() =>
  z.string().refine(isLocale, "Unknown language")
)

export const partyInput = schema(() =>
  z.object({
    name: z.string().trim().min(1).max(TEXT_MAX.payerName),
    currency: currencyCode.nullable().optional(),
    note: optionalText(TEXT_MAX.payerNote),
    /** The language requests are written in for this payer. */
    locale: locale.nullable().optional(),
    /** How this payer pays back: a card, a phone number, an IBAN. */
    paymentDetails: optionalText(TEXT_MAX.paymentDetails),
    archived: z.boolean().optional(),
  })
)
export const partyPatch = schema(() => partyInput.partial())

export const claimInput = schema(() =>
  z.object({
    partyId: z.string().min(1),
    paymentIds: z.array(z.string().min(1)).max(500).default([]),
    splitIds: z.array(z.string().min(1)).max(500).default([]),
    currency: currencyCode,
    requestedOn: isoDate,
    note: optionalText(1000),
  })
)

const ids = schema(() => z.array(z.string().min(1)).max(500).default([]))

/**
 * What a payback pays for: open requests and charges not requested yet
 * (which become one new request). A payment brings its own refunds along.
 */
export const paybackCover = schema(() =>
  z.object({
    claimIds: ids,
    paymentIds: ids,
    splitIds: ids,
  })
)

/**
 * Money received from a payer and exactly what it pays for (`cover`):
 * nothing else it owes is ever touched. Money left over is kept only when
 * `keepMinor` names it.
 */
export const paybackInput = schema(() =>
  z.object({
    receivedOn: isoDate,
    amountMinor: z.number().int().positive().max(MAX_MINOR),
    currency: currencyCode,
    note: optionalText(500),
    cover: paybackCover,
    /** The leftover the owner keeps (rounding or a gift); must match exactly. */
    keepMinor: z.number().int().positive().max(MAX_MINOR).optional(),
  })
)
export const paybackPreviewInput = schema(() =>
  paybackInput.omit({ keepMinor: true })
)

export const settlementInput = schema(() =>
  z.object({
    claimId: z.string().min(1),
    receivedOn: isoDate,
    amountMinor: z.number().int().positive().max(MAX_MINOR),
    note: optionalText(500),
  })
)

export type PaymentMethod = {
  id: string
  label: string
  kind: MethodKind
  institution: string | null
  last4: string | null
  currency: CurrencyCode | null
  /** The money account the card draws on, when known. */
  accountId: string | null
  archivedAt: string | null
}

export type Party = {
  id: string
  name: string
  currency: CurrencyCode | null
  note: string | null
  locale: Locale | null
  paymentDetails: string | null
  archivedAt: string | null
}

/** A requested charge: a subscription payment or a statement line (split). */
export type ClaimLine = {
  paymentId: string | null
  splitId: string | null
  amountMinor: number
}
/** The part of a payback applied to one claim, in the claim currency. */
export type Settlement = {
  id: string
  claimId: string
  paybackId: string
  receivedOn: IsoDate
  amountMinor: number
  /** Taken from the payback, in the payback currency. */
  sourceMinor: number
  note: string | null
}

/** Money that arrived from a payer and how it was applied. */
export type Payback = {
  id: string
  partyId: string
  receivedOn: IsoDate
  amountMinor: number
  currency: CurrencyCode
  note: string | null
  /** Kept by the owner: rounding or a gift. */
  leftoverMinor: number
  /** The request this payback made of charges not requested before. */
  createdClaimId: string | null
  allocations: {
    settlementId: string
    claimId: string
    amountMinor: number
    sourceMinor: number
  }[]
}

/** How money would be applied, before anything is written. */
export type PaybackPlan = {
  currency: CurrencyCode
  amountMinor: number
  allocations: {
    /** null: the new request made of charges not requested yet. */
    claimId: string | null
    amountMinor: number
    currency: CurrencyCode
    sourceMinor: number
    /** Less than the request still owes. */
    partial: boolean
  }[]
  newClaim: {
    paymentIds: string[]
    splitIds: string[]
    currency: CurrencyCode
    totalMinor: number
  } | null
  leftoverMinor: number
  /**
   * The leftover is rounding: worth less than one unit of every request it
   * paid, all in another currency. Kept without asking.
   */
  dust: boolean
}

export type Claim = {
  id: string
  /** 1, 2, 3… in this workspace, in the order requests were made. */
  number: number
  partyId: string
  currency: CurrencyCode
  requestedOn: IsoDate
  note: string | null
  lines: ClaimLine[]
  settlements: Settlement[]
  totalMinor: number
  receivedMinor: number
  outstandingMinor: number
  status: "requested" | "partial" | "settled"
}
