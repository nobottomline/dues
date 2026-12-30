import { z } from "zod"
import { currencyCode, PAYMENT_KINDS } from "../shared/domain"
import { TOKEN_SCOPES } from "./tokens"

// Request shapes shared by the routes (server/app.ts) and the published
// contract (server/agent-api.ts: OpenAPI and MCP tools).

const month = z
  .string()
  .regex(/^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/)
  .describe("Calendar month, YYYY-MM. Defaults to the current month.")
const range = z
  .enum(["month", "year", "all"])
  .default("month")
  .describe("The month, its year to date, or all time.")

export const spendingQuery = z.object({
  month: month.optional(),
  range,
  currency: currencyCode
    .optional()
    .describe("Currency for the totals (ISO 4217). Defaults to the ledger's."),
})

export const budgetItemsQuery = z.object({
  month,
  budgetId: z.string().min(1).max(200),
  offset: z.coerce
    .number()
    .int()
    .min(0)
    .max(Number.MAX_SAFE_INTEGER)
    .default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
})

export const operationsQuery = z.object({
  month: month.optional(),
  range,
  filter: z
    .enum(["all", "spend", "subscription", "transfer", "income", "unsorted"])
    .default("all")
    .describe("Which statement lines: by purpose, or `unsorted` ones."),
  category: z.string().max(80).optional().describe("A category id."),
  q: z.string().max(120).default("").describe("Search in descriptions."),
  cursor: z
    .string()
    .max(2000)
    .optional()
    .describe("`next` of the previous page."),
  limit: z.coerce.number().int().min(1).max(500).default(100),
})

/** A page of payments as callers send it (the published contract). */
export const paymentsFilter = z.object({
  q: z
    .string()
    .max(120)
    .optional()
    .describe("Search in what the payments list shows of a payment."),
  service: z.string().max(80).optional().describe("A service id."),
  account: z.string().max(80).optional().describe("An account id."),
  kind: z.enum(PAYMENT_KINDS).optional(),
  view: z
    .enum(["all", "review", "excluded"])
    .optional()
    .describe(
      "`review`: payments that need a look; `excluded`: those that do not count (void, duplicates)."
    ),
  refundable: z
    .enum(["0", "1"])
    .optional()
    .describe("`1`: only paid charges, no refunds (what a refund can return)."),
  cursor: z
    .string()
    .max(2000)
    .optional()
    .describe("`next` of the previous page."),
  limit: z.coerce.number().int().min(1).max(500).default(100),
})

export const paymentsQuery = paymentsFilter.extend({
  refundable: paymentsFilter.shape.refundable.transform((v) => v === "1"),
})

export const subscriptionsQuery = z.object({
  include: z
    .enum(["current", "all"])
    .default("current")
    .describe(
      "`current` (default): subscriptions still paid for (active, due_soon, grace, scheduled). `all`: also expired, ended, one_time, empty and banned accounts."
    ),
})

/** `?id=a&id=b`: one parameter per id (the route reads them as a list). */
export const paymentsLookupQuery = z.object({
  id: z
    .array(z.string().min(1))
    .min(1)
    .max(500)
    .describe("Payment ids, one `id` parameter each (up to 500)."),
})

export const categoryInput = z.object({
  name: z.string().trim().min(1).max(60),
  parentId: z.string().nullable().optional(),
  kind: z.enum(["expense", "income"]),
})

export const statementUpload = z.object({
  fileName: z.string().max(200).nullable().optional(),
  data: z
    .string()
    .min(1)
    .max(20 * 1024 * 1024)
    .describe("The statement file (CSV, XLSX or PDF), base64-encoded."),
})

export const statementCommit = statementUpload.extend({
  assign: z
    .record(z.string().max(200), z.string().max(60))
    .default({})
    .describe(
      "Optional: statement account key -> existing account id, from the preview."
    ),
})

export const uploadQuery = z.object({
  name: z.string().max(200).optional().describe("The file name."),
})

export const reviewDecision = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }),
  z.object({ action: z.literal("unlink") }),
  z.object({ action: z.literal("link"), paymentId: z.string().min(1) }),
])

/** Days until a token stops working; null = until deleted. */
const expiresInDays = z.number().int().min(1).max(366).nullable().default(null)

export const tokenInput = z.object({
  name: z.string().trim().min(1).max(60),
  // Tokens made by older clients only upload statements, as before.
  scopes: z.array(z.enum(TOKEN_SCOPES)).min(1).max(3).default(["statements"]),
  expiresInDays,
})

/** Rename, change access, or switch off or on; at least one of them. */
export const tokenPatch = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    scopes: z.array(z.enum(TOKEN_SCOPES)).min(1).max(3).optional(),
    disabled: z.boolean().optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, "Nothing to change")

/** A new secret's expiry, always chosen: null means it never expires. */
export const tokenRegenerate = z
  .object({ expiresInDays: z.number().int().min(1).max(366).nullable() })
  .strict()
