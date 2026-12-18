import { Link } from "@tanstack/react-router"
import { memo, useMemo } from "react"
import type { Entry } from "@shared/spending"
import { Money } from "@/components/app/money"
import { Section } from "@/components/app/page"
import { useI18n } from "@/i18n"
import { type SpendingView } from "@/lib/api"
import { useFormat } from "@/lib/format"
import {
  useLookups,
  useMoneyOwed,
  useOverviewSummary,
  useSpendingCatalogScoped,
} from "@/lib/queries"
import { cn } from "@/lib/utils"
import {
  useCategoryLabel,
  addDaysIso,
  wholeMinor,
} from "@/features/spending/shared"

const MAX_OWED = 5

/**
 * The month at a glance: how it compares with the month before, the
 * biggest spending, and what is coming (renewals, money owed to you).
 */
export const MonthReview = memo(function MonthReview({
  view,
}: {
  view: SpendingView
}) {
  const { t } = useI18n()
  const f = useFormat()
  const sp = useSpendingCatalogScoped()
  const ledger = useOverviewSummary()
  const lookups = useLookups()
  const owedQuery = useMoneyOwed()
  const label = useCategoryLabel()
  const byId = useMemo(
    () => new Map((sp.data?.categories ?? []).map((c) => [c.id, c])),
    [sp.data?.categories]
  )
  const now = view.totals
  const previous =
    view.series.length > 1 ? view.series[view.series.length - 2] : null
  // A month without any rate into this currency has no total to compare.
  const unknown = view.noRates || !!previous?.noRates
  const before = previous && !unknown ? previous.totals : null
  const spent = now.everydayMinor + now.subscriptionsMinor
  const spentBefore = before
    ? before.everydayMinor + before.subscriptionsMinor
    : 0
  const change = spentBefore > 0 ? (spent - spentBefore) / spentBefore : null

  // Categories (rolled up to groups) that grew the most.
  const growth = useMemo(() => {
    const group = (id: string) => byId.get(id)?.parentId ?? id
    const sum = (record: Record<string, number>) => {
      const out = new Map<string, number>()
      for (const [id, v] of Object.entries(record)) {
        const g = group(id)
        out.set(g, (out.get(g) ?? 0) + v)
      }
      return out
    }
    const nowGroups = sum(now.byCategory)
    const beforeGroups = before
      ? sum(before.byCategory)
      : new Map<string, number>()
    return [...nowGroups]
      .map(([id, v]) => [id, v - (beforeGroups.get(id) ?? 0)] as const)
      .filter(([id, d]) => d > 0 && id !== "uncategorized")
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
  }, [byId, now.byCategory, before])

  // The server picks them, per month, so a long period costs nothing here.
  const biggest = view.biggest

  const asOf = ledger.data?.asOf ?? ""
  const soonSummary = ledger.data?.soonRenewals
  const upcoming = ledger.data?.overview.upcoming
  const soonFallback = useMemo(() => {
    if (soonSummary || !asOf || !upcoming) return []
    const until = addDaysIso(asOf, 14)
    return upcoming.filter((u) => u.dueOn >= asOf && u.dueOn <= until)
  }, [soonSummary, asOf, upcoming])
  const soonCount = soonSummary ? soonSummary.count : soonFallback.length
  // In the page's currency when every renewal is in it, else in the reporting one.
  const sameCurrency = soonSummary
    ? soonSummary.count === 0 || soonSummary.currency === view.currency
    : soonFallback.every((u) => u.currency === view.currency)
  const soonCurrency = sameCurrency
    ? view.currency
    : (ledger.data?.reportingCurrency ?? view.currency)
  const soonTotal = soonSummary
    ? sameCurrency
      ? soonSummary.nativeMinor
      : soonSummary.reportingMinor
    : soonFallback.reduce(
        (s, u) => s + (sameCurrency ? u.amountMinor : (u.reportingMinor ?? 0)),
        0
      )
  // Renewals without a rate cannot be added up honestly.
  const unpriced = soonSummary
    ? !sameCurrency && soonSummary.hasUnpriced
    : !sameCurrency && soonFallback.some((u) => u.reportingMinor === null)
  // Subscription charges read better by their service than by the processor.
  const nameOf = (e: Entry) => {
    const payment = e.splits[0]?.paymentId
      ? view.payments?.[e.splits[0].paymentId]
      : undefined
    const account = payment
      ? lookups.accounts.get(payment.accountId)
      : undefined
    const service = account
      ? lookups.services.get(account.serviceId)
      : undefined
    const plan = payment?.planId ? lookups.plans.get(payment.planId) : undefined
    return service
      ? [service.name, plan?.name].filter(Boolean).join(" ")
      : e.title
  }
  // Owed per payer and currency: amounts in different currencies are not added up.
  const owed = useMemo(() => {
    const out: {
      partyId: string
      name: string
      currency: string
      amount: number
    }[] = []
    for (const p of owedQuery.data?.parties ?? []) {
      const byCurrency = new Map<string, number>()
      for (const [cur, v] of Object.entries(p.requested))
        byCurrency.set(cur, (byCurrency.get(cur) ?? 0) + v)
      for (const [cur, v] of Object.entries(p.unrequested))
        byCurrency.set(cur, (byCurrency.get(cur) ?? 0) + v)
      for (const [currency, amount] of byCurrency)
        if (amount > 0)
          out.push({ partyId: p.id, name: p.name, currency, amount })
    }
    return out
  }, [owedQuery.data])
  const visibleOwed = owed.slice(0, MAX_OWED)
  const hiddenOwed = owed.length - visibleOwed.length

  return (
    <Section title={t("review.title", { month: f.monthYear(view.month) })}>
      <div className="grid gap-6 border-t pt-4 text-[13px] md:grid-cols-3">
        <div>
          <div className="mb-2 text-[12px] text-muted-foreground">
            {t("review.compare")}
          </div>
          {unknown ? (
            <p className="text-muted-foreground">—</p>
          ) : change === null ? (
            <p className="text-muted-foreground">{t("review.noCompare")}</p>
          ) : (
            <p>
              <span
                className={cn(
                  "font-medium",
                  change > 0 ? "text-negative" : "text-positive"
                )}
              >
                {Math.round(change * 100) === 0 ? "" : change > 0 ? "+" : "−"}
                {Math.abs(Math.round(change * 100))}%
              </span>{" "}
              {t("review.vsLast", {
                amount: f.money(
                  wholeMinor(spentBefore, view.currency),
                  view.currency,
                  { trimZeroFraction: true }
                ),
              })}
            </p>
          )}
          {!unknown &&
            growth.map(([id, d]) => (
              <p key={id} className="mt-1 text-muted-foreground">
                {label(byId.get(id))}:{" "}
                <span className="text-foreground">
                  +
                  {f.money(wholeMinor(d, view.currency), view.currency, {
                    trimZeroFraction: true,
                  })}
                </span>
              </p>
            ))}
        </div>
        <div>
          <div className="mb-2 text-[12px] text-muted-foreground">
            {t("review.biggest")}
          </div>
          {biggest.length === 0 && <p className="text-muted-foreground">—</p>}
          {biggest.map((e) => (
            <p key={e.id} className="flex justify-between gap-3">
              <span className="truncate">{nameOf(e)}</span>
              <Money
                whole
                minor={-e.amountMinor}
                currency={e.currency}
                className="shrink-0 font-figure"
              />
            </p>
          ))}
        </div>
        <div>
          <div className="mb-2 text-[12px] text-muted-foreground">
            {t("review.ahead")}
          </div>
          <p>
            {soonCount > 0
              ? unpriced
                ? t("review.renewalsCount", { count: soonCount })
                : t("review.renewals", {
                    count: soonCount,
                    amount: f.money(
                      wholeMinor(soonTotal, soonCurrency),
                      soonCurrency,
                      { trimZeroFraction: true }
                    ),
                  })
              : t("review.noRenewals")}
          </p>
          {visibleOwed.map(({ partyId, name, currency, amount }) => (
            <p key={`${partyId}-${currency}`} className="mt-1">
              {t("review.owed", {
                name: lookups.parties.get(partyId)?.name ?? name ?? "?",
              })}{" "}
              <Money
                whole
                minor={amount}
                currency={currency}
                className="font-figure text-brand"
              />
            </p>
          ))}
          {hiddenOwed > 0 && (
            <p className="mt-1">
              <Link
                to="/money"
                className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t("list.more", { count: hiddenOwed })}
              </Link>
            </p>
          )}
        </div>
      </div>
    </Section>
  )
})
