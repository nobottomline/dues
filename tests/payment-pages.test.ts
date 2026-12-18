import { QueryClient, type InfiniteData } from "@tanstack/react-query"
import { describe, expect, it } from "vitest"
import type { LedgerRow } from "../shared/analytics"
import type { PaymentsPage } from "../shared/ledger-reads"
import { dropFromPaymentPages, paymentsQuery } from "../src/lib/queries"

const row = (id: string, paidOn: string, minor: number) =>
  ({
    id,
    paidOn,
    kind: "subscription",
    counts: true,
    reportingMinor: minor,
  }) as LedgerRow

describe("deleted payments in loaded pages", () => {
  it("leave every page and the count at once, marking every month's total", () => {
    const client = new QueryClient()
    const key = paymentsQuery({}).queryKey
    const pages: InfiniteData<PaymentsPage> = {
      pageParams: [null, "c1"],
      pages: [
        {
          currency: "USD",
          items: [row("a", "2026-02-03", 100), row("b", "2026-01-20", 200)],
          next: "c1",
          total: 4,
          months: [
            { month: "2026-02", count: 1, totalMinor: 100 },
            { month: "2026-01", count: 3, totalMinor: 900 },
          ],
        },
        {
          currency: "USD",
          items: [row("c", "2026-01-10", 300), row("d", "2026-01-02", 400)],
          next: null,
          total: 4,
        },
      ],
    }
    client.setQueryData(key, pages)
    // Another list in the cache holds none of the deleted rows, but one may
    // be the duplicate of "b": its totals are no longer known either.
    const other = paymentsQuery({ kind: "refund" }).queryKey
    client.setQueryData(other, {
      pageParams: [null],
      pages: [
        {
          currency: "USD",
          items: [row("e", "2026-02-01", 50)],
          next: null,
          total: 1,
          months: [{ month: "2026-02", count: 1, totalMinor: 50 }],
        },
      ],
    })
    dropFromPaymentPages(client, ["b", "c"])
    expect(client.getQueryData(other)!.pages[0]).toMatchObject({
      total: 1,
      months: [{ month: "2026-02", count: 1, totalMinor: 50, outdated: true }],
    })
    const after = client.getQueryData(key)!
    expect(after.pages.flatMap((p) => p.items.map((r) => r.id))).toEqual([
      "a",
      "d",
    ])
    expect(after.pages.map((p) => p.total)).toEqual([2, 2])
    // A duplicate of a deleted record may count again in any month.
    expect(after.pages[0].months).toEqual([
      { month: "2026-02", count: 1, totalMinor: 100, outdated: true },
      { month: "2026-01", count: 3, totalMinor: 900, outdated: true },
    ])
    // Read again, the list is exact and unmarked.
    client.setQueryData(key, pages)
    expect(
      client.getQueryData(key)!.pages[0].months![0].outdated
    ).toBeUndefined()
  })
})
