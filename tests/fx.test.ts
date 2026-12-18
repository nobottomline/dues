import { describe, expect, it } from "vitest"
import { RateTable } from "../shared/fx"

const table = new RateTable([
  { source: "cbr", day: "2026-09-03", currency: "USD", perUnit: 80 },
  { source: "cbr", day: "2026-09-05", currency: "USD", perUnit: 82 },
  { source: "cbr", day: "2026-09-03", currency: "EUR", perUnit: 90 },
  { source: "ecb", day: "2026-09-03", currency: "USD", perUnit: 1 / 1.1 },
])

describe("RateTable", () => {
  it("converts through RUB with CBR", () => {
    expect(table.convert(10000, "USD", "RUB", "2026-09-03")).toMatchObject({
      amountMinor: 800000,
      source: "cbr",
    })
    expect(table.convert(800000, "RUB", "USD", "2026-09-03")?.amountMinor).toBe(
      10000
    )
  })
  it("uses the latest rate on or before the day (weekends)", () => {
    expect(table.convert(100, "USD", "RUB", "2026-09-04")?.amountMinor).toBe(
      8000
    )
    expect(table.convert(100, "USD", "RUB", "2026-09-07")?.rateDay).toBe(
      "2026-09-05"
    )
  })
  it("prefers ECB for non-RUB pairs", () => {
    const c = table.convert(1100, "USD", "EUR", "2026-09-03")
    expect(c?.source).toBe("ecb")
    expect(c?.amountMinor).toBe(1000)
  })
  it("never uses a rate published after the payment day", () => {
    expect(table.convert(100, "USD", "RUB", "2026-08-30")).toBeNull()
  })
  it("refuses stale rates unless allowed", () => {
    expect(table.convert(100, "USD", "RUB", "2026-12-01")).toBeNull()
    expect(
      table.convert(100, "USD", "RUB", "2026-12-01", true)?.amountMinor
    ).toBe(8200)
  })
  it("preserves exact 16-digit integers above 1e14 without precision truncation", () => {
    const exact = new RateTable([
      { source: "cbr", day: "2026-09-03", currency: "USD", perUnit: 3 },
    ])
    expect(
      exact.convert(333333333333335, "USD", "RUB", "2026-09-03")?.amountMinor
    ).toBe(1000000000000005)
  })
})
