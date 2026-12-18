import { describe, expect, it } from "vitest"
import {
  addInterval,
  addMonths,
  diffDays,
  isIsoDate,
  monthRange,
} from "../shared/dates"

describe("dates", () => {
  it("validates ISO dates", () => {
    expect(isIsoDate("2026-02-29")).toBe(false)
    expect(isIsoDate("2028-02-29")).toBe(true)
    expect(isIsoDate("2026-13-01")).toBe(false)
  })
  it("clamps month ends like card billing", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28")
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15")
    expect(addInterval("2025-10-12", "month", 1)).toBe("2025-11-12")
    expect(addInterval("2026-03-01", "year", 1)).toBe("2027-03-01")
  })
  it("diffs and ranges", () => {
    expect(diffDays("2026-10-01", "2026-11-01")).toBe(31)
    expect(monthRange("2025-11-07", "2026-02-01")).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ])
  })
})
