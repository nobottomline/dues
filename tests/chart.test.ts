import { describe, expect, it } from "vitest"
import { LANGUAGE_IDS } from "../shared/locales"
import {
  computeBarGeometry,
  computeXAxisTicks,
  computeYAxisWidth,
  estimateLabelWidth,
} from "../src/components/ui/chart"

describe("StackedBarChart layout helpers", () => {
  it("accounts for wide CJK glyphs relative to Latin characters", () => {
    expect(estimateLabelWidth("150万")).toBeGreaterThan(
      estimateLabelWidth("150k")
    )
    expect(estimateLabelWidth("12.5万円")).toBeGreaterThan(
      estimateLabelWidth("12.5k")
    )
  })

  it("sizes Y-axis marginLeft to fit compact currency labels across all 10 locales", () => {
    const currencies = [
      "USD",
      "EUR",
      "RUB",
      "CHF",
      "KZT",
      "UAH",
      "TRY",
      "AED",
      "JPY",
      "CNY",
    ]
    const values = [12_500, 150_000, 2_500_000]
    for (const locale of LANGUAGE_IDS) {
      for (const currency of currencies) {
        const fmt = new Intl.NumberFormat(locale, {
          style: "currency",
          currency,
          notation: "compact",
          maximumFractionDigits: 1,
        })
        const labels = values.map((v) => fmt.format(v))
        const marginLeft = computeYAxisWidth(labels, 64)
        expect(marginLeft).toBeGreaterThanOrEqual(64)
        for (const label of labels) {
          // 8px gap between label end and plot area; label must never clip at x < 0.
          expect(marginLeft - 8).toBeGreaterThanOrEqual(
            estimateLabelWidth(label)
          )
        }
      }
    }
    // Concrete long Russian/Swiss compact labels expand well beyond the 64px floor.
    expect(computeYAxisWidth(["0 ₽", "150 тыс. ₽"])).toBeGreaterThan(64)
    expect(computeYAxisWidth(["0 Fr.", "12,5 тыс. Fr."])).toBeGreaterThan(95)
  })

  it("never lets barW exceed slotW on very dense charts", () => {
    const dense = computeBarGeometry(200, 260, 0.28)
    expect(dense.slotW).toBeCloseTo(1.3)
    expect(dense.barW).toBeLessThanOrEqual(dense.slotW)
    expect(dense.barW).toBeGreaterThan(0)
    // First bar must stay inside [marginLeft, ...] without protruding left.
    const marginLeft = 64
    const barX0 = marginLeft + (dense.slotW - dense.barW) / 2
    expect(barX0).toBeGreaterThanOrEqual(marginLeft)

    // Normal bar chart still respects gap and 72px cap.
    const normal = computeBarGeometry(6, 600, 0.28)
    expect(normal.barW).toBe(72)
  })

  it("clamps right-edge X-axis ticks inside the SVG without overlap", () => {
    // Reproduces the 36-month narrow phone chart (width 340px).
    const labels = Array.from({ length: 36 }, (_, i) => `M${(i % 12) + 1}`)
    const width = 340
    const marginLeft = 64
    const plotWidth = width - marginLeft - 4
    const ticks = computeXAxisTicks(labels, marginLeft, plotWidth, width)
    expect(ticks.length).toBeGreaterThan(1)

    let prevRight = -Infinity
    for (const tick of ticks) {
      const w = estimateLabelWidth(tick.label, 6.8)
      const left =
        tick.textAnchor === "end"
          ? tick.x - w
          : tick.textAnchor === "start"
            ? tick.x
            : tick.x - w / 2
      const right =
        tick.textAnchor === "end"
          ? tick.x
          : tick.textAnchor === "start"
            ? tick.x + w
            : tick.x + w / 2
      expect(left).toBeGreaterThanOrEqual(2)
      expect(right).toBeLessThanOrEqual(width - 2)
      expect(left).toBeGreaterThanOrEqual(prevRight + 6)
      prevRight = right
    }
  })
})
