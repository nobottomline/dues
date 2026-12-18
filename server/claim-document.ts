import { inArray } from "drizzle-orm"
import type { ClaimDocument, DocumentMark } from "../shared/claim-document"
import type { Claim } from "../shared/domain"
import type { Db } from "./db/client"
import { accounts, categories, payments, plans } from "./db/schema"
import { brandIcon, loadBrandIcons } from "./icons"
import type { SpendingStore } from "./spending"
import type { Store } from "./store"

/** Raster icons up to this size travel inside the document as data URLs. */
const MAX_INLINE_ICON = 64 * 1024
/** What the PDF can draw too, so the page and the PDF show the same mark. */
const INLINE_TYPES = new Set(["image/png", "image/jpeg"])
/** Stay well below SQLite's bind parameter limit on large claims. */
const CHUNK = 500

export type ClaimDocumentOptions = {
  /**
   * Include inline SVG path data on brand marks (needed by the PDF renderer;
   * the web share page loads `/api/icons/<slug>.svg` instead). Defaults to true
   * so existing callers and PDF rendering keep receiving paths.
   */
  forPdf?: boolean
}

function chunked<R>(ids: string[], query: (chunk: string[]) => R[]): R[] {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return []
  const out: R[] = []
  for (let i = 0; i < unique.length; i += CHUNK) {
    out.push(...query(unique.slice(i, i + CHUNK)))
  }
  return out
}

/** Relative luminance of #RRGGBB, to pick a readable glyph colour. */
function lightness(hex: string): number {
  const n = Number.parseInt(hex.slice(1, 7), 16)
  if (!Number.isFinite(n)) return 0.5
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const glyphOn = (background: string) =>
  lightness(background) > 0.5 ? "#0C0B0A" : "#FFFFFF"
const HEX = /^#[0-9a-f]{6}$/i

/** The same two letters the app's service tiles show. */
function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s.]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return "?"
  if (words.length === 1) return [...words[0]].slice(0, 2).join("")
  return ([...words[0]][0] + [...words[1]][0]).toUpperCase()
}

function readClaimData(
  ledger: { db: Db; store: Store; spending: SpendingStore },
  claim: Claim
) {
  const { db, store, spending } = ledger
  const party = store.getParty(claim.partyId)

  const paymentIds = claim.lines.flatMap((l) =>
    l.paymentId ? [l.paymentId] : []
  )
  const paymentRows = chunked(paymentIds, (chunk) =>
    db
      .select({
        id: payments.id,
        accountId: payments.accountId,
        planId: payments.planId,
        paidOn: payments.paidOn,
        amountMinor: payments.amountMinor,
        currency: payments.currency,
      })
      .from(payments)
      .where(inArray(payments.id, chunk))
      .all()
  )
  const accountIds = [...new Set(paymentRows.map((p) => p.accountId))]
  const accountRows = chunked(accountIds, (chunk) =>
    db
      .select({ id: accounts.id, serviceId: accounts.serviceId })
      .from(accounts)
      .where(inArray(accounts.id, chunk))
      .all()
  )
  const planIds = paymentRows.flatMap((p) => (p.planId ? [p.planId] : []))
  const planNames = new Map(
    chunked(planIds, (chunk) =>
      db
        .select({ id: plans.id, name: plans.name })
        .from(plans)
        .where(inArray(plans.id, chunk))
        .all()
    ).map((p) => [p.id, p.name])
  )
  const serviceIds = [...new Set(accountRows.map((a) => a.serviceId))]
  const serviceList = store.listServicesByIds(serviceIds)
  const services = new Map(serviceList.map((s) => [s.id, s]))
  const customIcons = store.getCustomIconsByServiceIds(
    serviceList.filter((s) => s.icon === "custom").map((s) => s.id)
  )
  const serviceOf = new Map(
    accountRows.map((a) => [a.id, services.get(a.serviceId)])
  )
  const paymentOf = new Map(paymentRows.map((p) => [p.id, p]))

  const splitIds = claim.lines.flatMap((l) => (l.splitId ? [l.splitId] : []))
  const statement = new Map(
    spending.describeSplits(splitIds).map((d) => [d.splitId, d])
  )
  const categoryIds = [...statement.values()].flatMap((d) =>
    d.categoryId ? [d.categoryId] : []
  )
  const categoryKey = new Map(
    chunked(categoryIds, (chunk) =>
      db
        .select({ id: categories.id, key: categories.key })
        .from(categories)
        .where(inArray(categories.id, chunk))
        .all()
    ).map((c) => [c.id, c.key])
  )

  return {
    party,
    paymentOf,
    planNames,
    serviceOf,
    customIcons,
    statement,
    categoryKey,
    needsBrandIcons: serviceList.some((s) => s.icon?.startsWith("si:")),
  }
}

function assembleClaimDocument(
  data: ReturnType<typeof readClaimData>,
  claim: Claim,
  from: string,
  options?: ClaimDocumentOptions
): ClaimDocument {
  const {
    party,
    paymentOf,
    planNames,
    serviceOf,
    customIcons,
    statement,
    categoryKey,
  } = data
  const includePath = options?.forPdf ?? true

  const icons = new Map<string, DocumentMark | null>()
  const markOf = (service: NonNullable<ReturnType<typeof serviceOf.get>>) => {
    if (icons.has(service.id)) return icons.get(service.id) ?? null
    let mark: DocumentMark | null = null
    if (service.icon === "custom") {
      const icon = customIcons.get(service.id)
      if (
        icon &&
        INLINE_TYPES.has(icon.mime) &&
        icon.data.length <= MAX_INLINE_ICON
      )
        mark = {
          kind: "image",
          src: `data:${icon.mime};base64,${icon.data.toString("base64")}`,
        }
    } else if (service.icon?.startsWith("si:")) {
      const brand = brandIcon(service.icon.slice(3))
      if (brand) {
        const background = `#${brand.hex.toUpperCase()}`
        mark = includePath
          ? {
              kind: "brand",
              slug: brand.slug,
              path: brand.path,
              background,
              glyph: glyphOn(background),
            }
          : ({
              kind: "brand",
              slug: brand.slug,
              background,
              glyph: glyphOn(background),
            } as unknown as DocumentMark)
      }
    }
    if (!mark) {
      const background =
        service.color && HEX.test(service.color) ? service.color : "#8A8A8A"
      mark = {
        kind: "monogram",
        text: initials(service.name),
        background,
        glyph: glyphOn(background),
      }
    }
    icons.set(service.id, mark)
    return mark
  }

  const lines = claim.lines
    .map((l) => {
      if (l.splitId) {
        const s = statement.get(l.splitId)
        return {
          date: s?.occurredOn ?? null,
          title: s?.publicTitle ?? "—",
          detail: null,
          amountMinor: l.amountMinor,
          // The line's amount is the payer's part of it, converted when the
          // request was made; the statement figure is not that, so none.
          original: null,
          mark: {
            kind: "category" as const,
            key: (s?.categoryId && categoryKey.get(s.categoryId)) || null,
          },
        }
      }
      const p = l.paymentId ? paymentOf.get(l.paymentId) : undefined
      const service = p ? serviceOf.get(p.accountId) : undefined
      return {
        date: p?.paidOn ?? null,
        title: service?.name ?? "—",
        detail: (p?.planId && planNames.get(p.planId)) || null,
        amountMinor: l.amountMinor,
        // A refund is stored positive and requested as a negative line.
        original:
          p && p.currency !== claim.currency
            ? {
                amountMinor:
                  l.amountMinor < 0 ? -Math.abs(p.amountMinor) : p.amountMinor,
                currency: p.currency,
              }
            : null,
        mark: service
          ? (markOf(service) ?? { kind: "category" as const, key: null })
          : { kind: "category" as const, key: null },
      }
    })
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))

  return {
    number: claim.number,
    from,
    to: party?.name ?? "",
    currency: claim.currency,
    requestedOn: claim.requestedOn,
    status: claim.status,
    settledOn:
      claim.status === "settled"
        ? (claim.settlements.at(-1)?.receivedOn ?? null)
        : null,
    totalMinor: claim.totalMinor,
    receivedMinor: claim.receivedMinor,
    outstandingMinor: claim.outstandingMinor,
    lines,
    payments: claim.settlements.map((s) => ({
      date: s.receivedOn,
      amountMinor: s.amountMinor,
    })),
    // Where to send money, only while some is still owed.
    paymentDetails:
      claim.status === "settled" ? null : (party?.paymentDetails ?? null),
    locale: party?.locale ?? null,
  }
}

/**
 * A request as the payer sees it (shared/claim-document.ts): its own lines
 * only, read by id, with nothing from the ledger the payer has no business
 * seeing. The share page, the PDF and the message all start here.
 */
export function claimDocument(
  ledger: { db: Db; store: Store; spending: SpendingStore },
  claim: Claim,
  from: string,
  options?: ClaimDocumentOptions
): ClaimDocument {
  return assembleClaimDocument(
    readClaimData(ledger, claim),
    claim,
    from,
    options
  )
}

/**
 * Async variant of `claimDocument`: loads the bundled brand icon set only when
 * at least one referenced service uses an `si:` brand glyph.
 */
export async function loadClaimDocument(
  ledger: { db: Db; store: Store; spending: SpendingStore },
  claim: Claim,
  from: string,
  options?: ClaimDocumentOptions
): Promise<ClaimDocument> {
  const data = readClaimData(ledger, claim)
  if (data.needsBrandIcons) await loadBrandIcons()
  return assembleClaimDocument(data, claim, from, options)
}
