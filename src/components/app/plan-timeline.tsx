import { ArrowDownIcon, ArrowUpIcon } from "lucide-react"
import { memo, useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import type { AccountSummary, PlanSegment } from "@shared/analytics"
import {
  addMonths,
  diffDays,
  maxDate,
  minDate,
  monthRange,
  type IsoDate,
} from "@shared/dates"
import type { Plan } from "@shared/domain"
import { useI18n } from "@/i18n"
import { useFormat } from "@/lib/format"
import { cardTint, cn } from "@/lib/utils"

type Row = { id: string; label: string; summary: AccountSummary; color: string }

type HoveredSegment = {
  rowLabel: string
  segment: PlanSegment
  x: number
  y: number
  placeAbove: boolean
  vw: number
}

/**
 * Gantt-style history of paid coverage. One lane per account; each bar is a
 * continuous stretch on one plan. Higher tiers render denser, so upgrades are
 * visible at a glance; gaps are lapses.
 */
export const PlanTimeline = memo(function PlanTimeline({
  rows,
  plans,
  planStrength,
  asOf,
  months,
  compact,
  labels,
}: {
  rows: Row[]
  plans: Map<string, Plan>
  /** Precomputed O(1) planId -> visual strength map (from useLookups). */
  planStrength?: Map<string, number>
  asOf: IsoDate
  /** Limit the window to the last N months; full history when omitted. */
  months?: number
  compact?: boolean
  /** Render account labels in a column on the left. */
  labels?: boolean
}) {
  const { t } = useI18n()
  const f = useFormat()
  const [hovered, setHovered] = useState<HoveredSegment | null>(null)

  const fallbackStrength = useMemo(
    () => (planStrength ? null : buildPlanStrengthMap(plans)),
    [planStrength, plans]
  )
  const strengthMap = planStrength ?? fallbackStrength!

  // Dismiss the floating hover card if the page or horizontal track scrolls.
  useEffect(() => {
    if (!hovered) return
    const dismiss = () => setHovered(null)
    window.addEventListener("scroll", dismiss, true)
    return () => window.removeEventListener("scroll", dismiss, true)
  }, [hovered])

  const { start, end, ticks } = useMemo(() => {
    let earliest: IsoDate = asOf
    let latest: IsoDate = asOf
    for (const r of rows)
      for (const s of r.summary.segments) {
        earliest = minDate(earliest, s.start)
        latest = maxDate(latest, s.end)
      }
    const windowStart = months
      ? maxDate(earliest, addMonths(`${asOf.slice(0, 7)}-01`, -months + 1))
      : earliest
    const start = `${windowStart.slice(0, 7)}-01`
    const end = addMonths(`${latest.slice(0, 7)}-01`, 1)
    const allTicks = monthRange(start, addMonths(end, -1))
    const step = Math.ceil(allTicks.length / (compact ? 6 : 12))
    return { start, end, ticks: allTicks.filter((_, i) => i % step === 0) }
  }, [rows, asOf, months, compact])

  const laid = useMemo(
    () =>
      rows.map((row) => {
        const lanes: IsoDate[] = []
        const placed = row.summary.segments
          .filter((s) => s.end > start)
          .map((s) => {
            let lane = lanes.findIndex((lastEnd) => lastEnd <= s.start)
            if (lane === -1) {
              lane = lanes.length
              lanes.push(s.end)
            } else lanes[lane] = s.end
            return { segment: s, lane }
          })
        return { row, placed, lanes: Math.max(1, lanes.length) }
      }),
    [rows, start]
  )
  const laneHeight = compact ? 10 : 28
  const laneGap = compact ? 2 : 4
  const heightOf = (lanes: number) => lanes * laneHeight + (lanes - 1) * laneGap

  const span = Math.max(1, diffDays(start, end))
  const pos = (d: IsoDate) =>
    Math.min(100, Math.max(0, (diffDays(start, d) / span) * 100))
  const todayPos = pos(asOf)

  const openTip = (el: HTMLElement, rowLabel: string, segment: PlanSegment) => {
    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth
    const x = Math.min(vw - 12, Math.max(12, rect.left + rect.width / 2))
    const placeAbove = rect.top >= 64
    const y = placeAbove ? rect.top - 6 : rect.bottom + 6
    setHovered({ rowLabel, segment, x, y, placeAbove, vw })
  }

  const hoveredPlan = hovered?.segment.planId
    ? plans.get(hovered.segment.planId)
    : undefined

  const tooltipStyle = (() => {
    if (!hovered) return undefined
    const base: React.CSSProperties = { top: hovered.y }
    if (hovered.x < 140) {
      base.left = Math.max(8, hovered.x - 16)
      if (hovered.placeAbove) base.transform = "translateY(-100%)"
    } else if (hovered.x > hovered.vw - 140) {
      base.right = Math.max(8, hovered.vw - hovered.x - 16)
      if (hovered.placeAbove) base.transform = "translateY(-100%)"
    } else {
      base.left = hovered.x
      base.transform = hovered.placeAbove
        ? "translate(-50%, -100%)"
        : "translateX(-50%)"
    }
    return base
  })()

  const chart = (
    <div className="relative min-w-0">
      {!compact && (
        <div className="relative mb-2 h-4 text-[10px] text-muted-foreground">
          {ticks.map((m, i) => (
            <span
              key={m}
              className={cn(
                "absolute tabular whitespace-nowrap",
                i === 0 ? "translate-x-0" : "-translate-x-1/2"
              )}
              style={{ left: `${pos(`${m}-01`)}%` }}
            >
              {f.month(m)}
              {m.endsWith("-01") ? ` ’${m.slice(2, 4)}` : ""}
            </span>
          ))}
        </div>
      )}
      <div className="relative flex flex-col gap-2">
        <div className="pointer-events-none absolute inset-0">
          {ticks.map((m) => (
            <span
              key={m}
              className="absolute inset-y-0 w-px bg-border/60"
              style={{ left: `${pos(`${m}-01`)}%` }}
            />
          ))}
          <span
            className="absolute -inset-y-1 w-px bg-ink"
            style={{ left: `${todayPos}%` }}
          >
            <span className="absolute -top-1 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-ink" />
          </span>
        </div>
        {laid.map(({ row, placed, lanes }) => (
          <div
            key={row.id}
            className="relative"
            style={{ height: heightOf(lanes) }}
          >
            <div className="absolute inset-0 rounded-full bg-wash" />
            {placed.map(({ segment: s, lane }, i) => {
              const plan = s.planId ? plans.get(s.planId) : undefined
              const strength = plan ? (strengthMap.get(plan.id) ?? 0.85) : 0.3
              const left = pos(maxDate(s.start, start))
              const width = Math.max(pos(s.end) - left, 0.6)
              return (
                <div
                  key={`${s.start}-${i}`}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== "touch")
                      openTip(e.currentTarget, row.label, s)
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType !== "touch") setHovered(null)
                  }}
                  onFocus={(e) => openTip(e.currentTarget, row.label, s)}
                  onBlur={() => setHovered(null)}
                  className={cn(
                    "absolute flex items-center overflow-hidden rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap shadow-[inset_0_1px_0_rgb(255_255_255/0.2)]",
                    strength >= 0.6 ? "text-white" : "text-foreground/80",
                    !plan &&
                      "bg-[repeating-linear-gradient(135deg,transparent_0,transparent_4px,rgb(255_255_255/0.25)_4px,rgb(255_255_255/0.25)_6px)]"
                  )}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    top: lane * (laneHeight + laneGap),
                    height: laneHeight,
                    backgroundColor: cardTint(row.color, strength),
                  }}
                >
                  {!compact && width > 7 && (
                    <span className="truncate drop-shadow-[0_1px_1px_rgb(0_0_0/0.25)]">
                      {plan?.name ?? t("subs.noPlan")}
                      {s.seats > 1 ? ` ×${s.seats}` : ""}
                    </span>
                  )}
                </div>
              )
            })}
            {!compact &&
              lanes === 1 &&
              row.summary.changes
                .filter((c) => c.on >= start && c.direction !== "switch")
                .map((c) => (
                  <span
                    key={c.on}
                    className="absolute top-3.5 z-10 flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-card bg-foreground text-background"
                    style={{ left: `${pos(c.on)}%` }}
                    title={t(
                      c.direction === "upgrade"
                        ? "subs.upgrade"
                        : "subs.downgrade"
                    )}
                  >
                    {c.direction === "upgrade" ? (
                      <ArrowUpIcon className="size-2.5" strokeWidth={3} />
                    ) : (
                      <ArrowDownIcon className="size-2.5" strokeWidth={3} />
                    )}
                  </span>
                ))}
          </div>
        ))}
      </div>
      {hovered &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-50 max-w-xs rounded-lg bg-foreground px-2.5 py-1 text-xs leading-snug text-background shadow-sm"
            style={tooltipStyle}
          >
            <div className="font-medium">
              {hovered.rowLabel} · {hoveredPlan?.name ?? t("subs.noPlan")}
              {hovered.segment.seats > 1 ? ` ×${hovered.segment.seats}` : ""}
            </div>
            <div className="tabular opacity-80">
              {f.date(hovered.segment.start)} – {f.date(hovered.segment.end)} ·{" "}
              {hovered.segment.payments}×
            </div>
          </div>,
          document.body
        )}
    </div>
  )

  if (!labels) return chart
  return (
    <div className="grid grid-cols-[minmax(0,7rem)_1fr] gap-x-3 md:grid-cols-[minmax(0,10rem)_1fr]">
      <div className={cn("flex flex-col gap-2", !compact && "pt-6")}>
        {laid.map(({ row, lanes }) => (
          <div
            key={row.id}
            className="flex items-start truncate pt-1.5 text-xs text-muted-foreground"
            style={{ height: heightOf(lanes) }}
          >
            <span className="truncate">{row.label}</span>
          </div>
        ))}
      </div>
      <div className="min-w-0 overflow-x-auto">
        <div className="min-w-[36rem]">{chart}</div>
      </div>
    </div>
  )
})

/** Precomputes visual weight of every plan in one O(P) pass. */
export function buildPlanStrengthMap(
  plans: Map<string, Plan>
): Map<string, number> {
  const byService = new Map<string, Plan[]>()
  for (const p of plans.values()) {
    let list = byService.get(p.serviceId)
    if (!list) byService.set(p.serviceId, (list = []))
    list.push(p)
  }
  const result = new Map<string, number>()
  for (const list of byService.values()) {
    const rankSet = new Set<number>()
    for (const p of list) rankSet.add(p.rank)
    if (rankSet.size <= 1) {
      for (const p of list) result.set(p.id, 0.85)
      continue
    }
    const ranks = [...rankSet].sort((a, b) => a - b)
    const indexByRank = new Map<number, number>()
    ranks.forEach((r, idx) => indexByRank.set(r, idx))
    const denom = ranks.length - 1
    for (const p of list) {
      result.set(p.id, 0.4 + 0.6 * (indexByRank.get(p.rank)! / denom))
    }
  }
  return result
}

/**
 * Visual weight of a tier: the service's lowest plan is light, its top plan
 * is fully saturated, so upgrades read as the bar getting denser.
 */
export function tierStrength(plan: Plan, plans: Map<string, Plan>): number {
  const ranks = [
    ...new Set(
      [...plans.values()]
        .filter((p) => p.serviceId === plan.serviceId)
        .map((p) => p.rank)
    ),
  ].sort((a, b) => a - b)
  if (ranks.length <= 1) return 0.85
  const index = ranks.indexOf(plan.rank)
  return 0.4 + 0.6 * (index / (ranks.length - 1))
}
