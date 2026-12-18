import { memo, useCallback } from "react"
import {
  ChartContainer,
  StackedBarChart,
  type ChartConfig,
} from "@/components/ui/chart"
import { useI18n } from "@/i18n"
import { useFormat } from "@/lib/format"

/**
 * The overview's spend by month as stacked bars, by the series the page
 * worked out.
 */
export const SpendBars = memo(function SpendBars({
  data,
  keys,
  config,
  currency,
}: {
  data: Record<string, number | string>[]
  keys: string[]
  config: ChartConfig
  currency: string
}) {
  const { t } = useI18n()
  const f = useFormat()
  const formatX = useCallback((m: string) => f.month(m), [f])
  const formatY = useCallback(
    (v: number) => f.money(v, currency, { compact: true }),
    [f, currency]
  )
  const formatAriaItem = useCallback(
    (row: Record<string, number | string>) =>
      `${f.monthYear(String(row.month))}: ${f.money(Number(row.total ?? 0), currency)}`,
    [f, currency]
  )
  const renderTooltip = useCallback(
    (row: Record<string, number | string>) => {
      const entries = keys
        .map((key) => ({ key, value: Number(row[key] ?? 0) }))
        .filter((e) => e.value > 0)
        .sort((a, b) => b.value - a.value)
      const total = Number(row.total ?? 0)
      return (
        <div className="max-w-full min-w-52 rounded-2xl glass p-3 text-[12px]">
          <div className="mb-2 flex items-baseline justify-between gap-4">
            <span className="font-medium">
              {f.monthYear(String(row.month))}
            </span>
            <span className="shrink-0 font-figure font-medium">
              {f.money(total, currency)}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            {entries.map((e) => (
              <div
                key={e.key}
                className="flex items-center justify-between gap-4"
              >
                <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: `var(--color-${e.key})` }}
                  />
                  <span className="truncate">{config[e.key]?.label}</span>
                </span>
                <span className="shrink-0 font-figure">
                  {f.money(e.value, currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )
    },
    [f, currency, keys, config]
  )
  return (
    <ChartContainer config={config} className="aspect-auto h-60 w-full md:h-72">
      <StackedBarChart
        data={data}
        xKey="month"
        series={keys}
        formatX={formatX}
        formatY={formatY}
        ariaLabel={t("overview.spendByMonth")}
        formatAriaItem={formatAriaItem}
        renderTooltip={renderTooltip}
      />
    </ChartContainer>
  )
})
