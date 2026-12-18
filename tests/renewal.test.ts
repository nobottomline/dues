import { describe, expect, it } from "vitest"
import {
  intervalFromPeriod,
  nextRenewal,
  wholeMonthsBetween,
} from "../shared/renewal"

describe("renewals", () => {
  const monthly = { intervalUnit: "month" as const, intervalCount: 1 }

  it("continues a yearly period from its end, even when recorded later", () => {
    const last = {
      paidOn: "2025-08-26",
      periodStart: "2025-08-26",
      periodEnd: "2026-08-26",
    }
    expect(nextRenewal(last, monthly)).toEqual({
      paidOn: "2026-08-26",
      periodStart: "2026-08-26",
      periodEnd: "2027-08-26",
    })
  })

  it("uses the account interval when the period was implicit", () => {
    expect(
      nextRenewal(
        { paidOn: "2026-10-23", periodStart: null, periodEnd: null },
        monthly
      )
    ).toEqual({
      paidOn: "2026-11-23",
      periodStart: "2026-11-23",
      periodEnd: "2026-12-23",
    })
  })

  it("derives billing intervals from whole periods", () => {
    expect(intervalFromPeriod("2025-08-26", "2026-08-26")).toEqual({
      unit: "year",
      count: 1,
    })
    expect(intervalFromPeriod("2026-01-31", "2026-04-30")).toEqual({
      unit: "month",
      count: 3,
    })
    expect(intervalFromPeriod("2026-01-01", "2026-01-20")).toBeNull()
    expect(wholeMonthsBetween("2026-10-01", "2026-12-01")).toBe(2)
  })
})

describe("manual renewals", () => {
  const manual = {
    intervalUnit: "month" as const,
    intervalCount: 1,
    renewal: "manual" as const,
  }
  const last = { paidOn: "2026-10-23", periodStart: null, periodEnd: null }

  it("continues from the old end when paid early", () => {
    expect(nextRenewal(last, manual, "2026-11-21")).toEqual({
      paidOn: "2026-11-21",
      periodStart: "2026-11-23",
      periodEnd: "2026-12-23",
    })
  })

  it("starts on the payment day when paid after the end", () => {
    expect(nextRenewal(last, manual, "2026-11-25")).toEqual({
      paidOn: "2026-11-25",
      periodStart: "2026-11-25",
      periodEnd: "2026-12-25",
    })
  })

  it("keeps automatic renewals on the billing date", () => {
    expect(
      nextRenewal(last, { ...manual, renewal: "auto" }, "2026-11-25")
    ).toEqual({
      paidOn: "2026-11-23",
      periodStart: "2026-11-23",
      periodEnd: "2026-12-23",
    })
  })
})
