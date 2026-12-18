import { CircleDashedIcon, SparklesIcon } from "lucide-react"
import { memo, useCallback, useMemo, useRef } from "react"
import { Money } from "@/components/app/money"
import { RuledList, Section } from "@/components/app/page"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import {
  ChartContainer,
  StackedBarChart,
  type ChartConfig,
} from "@/components/ui/chart"
import { useI18n } from "@/i18n"
import { type SpendingView } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { keepInPlace } from "@/lib/keep-in-place"
import { useLookups, useSpendingCatalogScoped } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { CATEGORY_ICON, useCategoryLabel } from "@/features/spending/shared"

const SERIES: string[] = ["everyday", "subscriptions"]

type MonthBarRow = {
  month: string
  everyday: number | null
  subscriptions: number | null
  everydayNet: number | null
  subscriptionsNet: number | null
  total: number
}

export const MonthChart = memo(function MonthChart({
  view,
  onPick,
}: {
  view: SpendingView
  onPick: (month: string) => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const chart = useRef<HTMLDivElement>(null)
  const config = useMemo<ChartConfig>(
    () => ({
      everyday: { label: t("spending.everyday"), color: "var(--chart-1)" },
      subscriptions: {
        label: t("spending.subscriptions"),
        color: "var(--chart-2)",
      },
    }),
    [t]
  )
  // A month without any rate into this currency is a gap, not a zero.
  // Bars stack non-negative amounts while the tooltip and ARIA announcement
  // both report the real net figures (including net-refund months).
  const data = useMemo<MonthBarRow[]>(
    () =>
      view.series.map((s) => ({
        month: s.month,
        everyday: s.noRates ? null : Math.max(s.totals.everydayMinor, 0),
        subscriptions: s.noRates
          ? null
          : Math.max(s.totals.subscriptionsMinor, 0),
        everydayNet: s.noRates ? null : s.totals.everydayMinor,
        subscriptionsNet: s.noRates ? null : s.totals.subscriptionsMinor,
        total: s.totals.everydayMinor + s.totals.subscriptionsMinor,
      })),
    [view.series]
  )
  const formatX = useCallback((m: string) => f.month(m), [f])
  const formatY = useCallback(
    (v: number) => f.money(v, view.currency, { compact: true }),
    [f, view.currency]
  )
  const formatAriaItem = useCallback(
    (row: MonthBarRow) =>
      `${f.monthYear(row.month)}: ${row.everydayNet === null ? "—" : f.money(row.total, view.currency)}`,
    [f, view.currency]
  )
  const handlePick = useCallback(
    (row: MonthBarRow) => {
      // The month picked brings its budgets and review above the
      // chart: the chart stays under the pointer.
      if (chart.current) keepInPlace(chart.current)
      onPick(row.month)
    },
    [onPick]
  )
  const renderTooltip = useCallback(
    (row: MonthBarRow) => (
      <div className="max-w-full min-w-48 rounded-2xl glass p-3 text-[12px]">
        <div className="mb-2 flex items-baseline justify-between gap-4">
          <span className="font-medium">{f.monthYear(row.month)}</span>
          <span className="shrink-0 font-figure font-medium">
            {row.everydayNet === null ? "—" : f.money(row.total, view.currency)}
          </span>
        </div>
        <div className="flex justify-between gap-4 text-muted-foreground">
          <span>{t("spending.everyday")}</span>
          <span className="font-figure text-foreground">
            {row.everydayNet === null
              ? "—"
              : f.money(row.everydayNet, view.currency)}
          </span>
        </div>
        <div className="flex justify-between gap-4 text-muted-foreground">
          <span>{t("spending.subscriptions")}</span>
          <span className="font-figure text-foreground">
            {row.subscriptionsNet === null
              ? "—"
              : f.money(row.subscriptionsNet, view.currency)}
          </span>
        </div>
      </div>
    ),
    [f, t, view.currency]
  )
  return (
    <Section title={t("spending.byMonth")}>
      <div className="border-t pt-4">
        <div className="mb-3 flex gap-4">
          {Object.entries(config).map(([key, c]) => (
            <span
              key={key}
              className="flex items-center gap-1.5 text-[12px] text-muted-foreground"
            >
              <span
                className="size-2 rounded-full"
                style={{ background: c.color as string }}
              />
              {c.label}
            </span>
          ))}
        </div>
        <ChartContainer
          ref={chart}
          config={config}
          className="aspect-auto h-56 w-full"
        >
          <StackedBarChart
            data={data}
            xKey="month"
            series={SERIES}
            formatX={formatX}
            formatY={formatY}
            ariaLabel={t("spending.byMonth")}
            formatAriaItem={formatAriaItem}
            onPick={handlePick}
            renderTooltip={renderTooltip}
          />
        </ChartContainer>
      </div>
    </Section>
  )
})

export const Categories = memo(function Categories({
  view,
  selected,
  onSelect,
}: {
  view: SpendingView
  selected: string | null
  onSelect: (id: string) => void
}) {
  const { t } = useI18n()
  const sp = useSpendingCatalogScoped()
  const label = useCategoryLabel()
  const byId = useMemo(
    () => new Map((sp.data?.categories ?? []).map((c) => [c.id, c])),
    [sp.data?.categories]
  )
  const totals = view.totals.byCategory
  const rows = useMemo(() => {
    // Roll subcategories up into their group for the overview list.
    const groups = new Map<string, number>()
    for (const [id, value] of Object.entries(totals)) {
      const c = byId.get(id)
      const group = c?.parentId ?? id
      groups.set(group, (groups.get(group) ?? 0) + value)
    }
    return [...groups.entries()]
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
  }, [byId, totals])
  const reveal = useReveal(rows, {
    initial: 8,
    step: 15,
    reset: `${view.month}|${view.range}`,
  })
  const max = rows[0]?.[1] ?? 1
  return (
    <Section
      title={t("spending.categories")}
      action={
        <span className="text-[12px] text-muted-foreground">
          {t("spending.everyday")}
        </span>
      }
    >
      {rows.length === 0 ? (
        <p className="border-y py-8 text-center text-[13px] text-muted-foreground">
          {t("spending.noSpending")}
        </p>
      ) : (
        <RuledList>
          {reveal.visible.map(([id, value], i) => {
            const c = byId.get(id)
            const Icon = (c?.key && CATEGORY_ICON[c.key]) || CircleDashedIcon
            return (
              <li key={id} className={freshRow(reveal, i)}>
                <button
                  type="button"
                  aria-pressed={selected === id}
                  onClick={() => onSelect(id)}
                  className={cn(
                    "-mx-2 flex h-12 w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 text-left transition-colors outline-none hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40",
                    selected === id && "bg-wash-strong hover:bg-wash-strong"
                  )}
                >
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="mb-1 flex items-baseline justify-between gap-3 text-[13.5px]">
                      <span className="truncate">{label(c)}</span>
                      <Money
                        whole
                        minor={value}
                        currency={view.currency}
                        className="font-figure text-[13px]"
                      />
                    </span>
                    <span className="block h-1 overflow-hidden rounded-full bg-wash-strong">
                      <span
                        className="block h-full rounded-full bg-brand/80"
                        style={{ width: `${(value / max) * 100}%` }}
                      />
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
          <ShowMore reveal={reveal} flush />
        </RuledList>
      )}
    </Section>
  )
})

export const Recurring = memo(function Recurring({
  view,
}: {
  view: SpendingView
}) {
  const { t } = useI18n()
  const f = useFormat()
  if (view.recurring.length === 0) return null
  return (
    <Section title={t("spending.recurring")}>
      <p className="-mt-1 mb-2 text-[12.5px] text-muted-foreground">
        {t("spending.recurringHint")}
      </p>
      <RuledList>
        {view.recurring.map((r) => (
          <li key={r.key} className="flex items-center gap-3 py-2.5">
            <SparklesIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">
                {r.name}
              </span>
              <span className="block text-[12px] text-muted-foreground">
                {t("spending.recurringMeta", {
                  count: r.count,
                  months: r.months,
                  date: f.dateSmart(r.lastOn),
                })}
              </span>
            </span>
            <span className="text-right text-[12px] text-muted-foreground">
              ~
              <Money
                whole
                minor={r.averageMinor}
                currency={r.currency}
                className="font-figure text-[13px] text-foreground"
              />
            </span>
          </li>
        ))}
      </RuledList>
    </Section>
  )
})

export const IncomeSources = memo(function IncomeSources({
  view,
}: {
  view: SpendingView
}) {
  const { t } = useI18n()
  const lookups = useLookups()
  const sp = useSpendingCatalogScoped()
  const label = useCategoryLabel()
  const byId = useMemo(
    () => new Map((sp.data?.categories ?? []).map((c) => [c.id, c])),
    [sp.data?.categories]
  )
  const incomeBySource = view.totals.incomeBySource
  const rows = useMemo(() => {
    const list: [string, string, number][] = []
    for (const [sourceKey, value] of Object.entries(incomeBySource)) {
      if (value <= 0) continue
      const colon = sourceKey.indexOf(":")
      const kind = colon >= 0 ? sourceKey.slice(0, colon) : sourceKey
      const id = colon >= 0 ? sourceKey.slice(colon + 1) : ""
      const name =
        kind === "party"
          ? (lookups.parties.get(id)?.name ?? "?")
          : id === "uncategorized"
            ? t("spending.uncategorized")
            : label(byId.get(id))
      list.push([sourceKey, name, value])
    }
    list.sort((a, b) => b[2] - a[2])
    return list
  }, [incomeBySource, lookups.parties, byId, t, label])
  const reveal = useReveal(rows, {
    initial: 8,
    step: 15,
    reset: `${view.month}|${view.range}`,
  })
  if (!rows.length) return null
  const max = rows[0]?.[2] ?? 1
  return (
    <Section title={t("spending.incomeSources")}>
      <RuledList>
        {reveal.visible.map(([sourceKey, name, value], i) => (
          <li key={sourceKey} className={cn("py-2.5", freshRow(reveal, i))}>
            <span className="mb-1 flex items-baseline justify-between gap-3 text-[13.5px]">
              <span className="truncate">{name}</span>
              <Money
                whole
                minor={value}
                currency={view.currency}
                className="font-figure text-[13px] text-positive"
              />
            </span>
            <span className="block h-1 overflow-hidden rounded-full bg-wash-strong">
              <span
                className="block h-full rounded-full bg-positive/70"
                style={{ width: `${(value / max) * 100}%` }}
              />
            </span>
          </li>
        ))}
        <ShowMore reveal={reveal} flush />
      </RuledList>
    </Section>
  )
})
