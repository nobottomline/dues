import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { today } from "../shared/dates"
import { createDb, runMigrations } from "../server/db/client"
import { cbrProvider } from "../server/fx/providers"
import { FxService } from "../server/fx/sync"

const migrations = join(process.cwd(), "drizzle")

function service() {
  const opened = createDb(":memory:")
  runMigrations(opened.db, migrations)
  return new FxService(opened.db)
}

afterEach(() => vi.restoreAllMocks())

describe("currencies totals can be shown in", () => {
  it("offers what the sources publish, without retired codes", async () => {
    vi.spyOn(cbrProvider, "currencyIds").mockResolvedValue(
      new Map([
        ["KZT", "R01335"],
        ["XDR", "R01589"],
      ])
    )
    const list = await service().convertible(true)
    expect(list.complete).toBe(true)
    expect(list.currencies).toContain("KZT")
    expect(list.currencies).toContain("RUB")
    expect(list.currencies).not.toContain("XDR")
    expect(list.currencies).not.toContain("BGN")
  })

  it("does not take a page without currencies for the whole list", async () => {
    const read = vi
      .spyOn(cbrProvider, "currencyIds")
      .mockResolvedValue(new Map())
    const fx = service()
    const list = await fx.convertible(true)
    expect(list.complete).toBe(false)
    expect(list.currencies).not.toContain("KZT")
    // A failed read is not repeated on every request.
    await fx.convertible(true)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it("offers only currencies with current rates when offline", async () => {
    const fx = service()
    fx.table.addAll([
      { source: "cbr", day: today(), currency: "USD", perUnit: 90 },
      { source: "cbr", day: "2020-01-01", currency: "GBP", perUnit: 80 },
    ])
    expect(await fx.convertible(false)).toEqual({
      currencies: ["RUB", "USD"],
      complete: true,
      reading: false,
    })
  })
})
