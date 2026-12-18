import { describe, expect, it } from "vitest"
import {
  maxConcurrentSeats,
  planClusters,
  renewalSuccessors,
  type LedgerRow,
} from "../shared/analytics"
import { addDays, diffDays } from "../shared/dates"

const WINDOW = 7

/** The pairwise versions these replaced: the reference for every case. */
function successorsByPairs(covered: LedgerRow[], gap: number) {
  const successor = new Map<LedgerRow, LedgerRow>()
  for (const o of covered) {
    let best: LedgerRow | null = null
    for (const r of covered) {
      if (r === o || successor.has(r)) continue
      if (!(
        o.coverStart! > r.coverStart! &&
        o.coverStart! >= addDays(r.coverEnd!, -WINDOW)
      ))
        continue
      if (o.coverStart! > addDays(r.coverEnd!, gap)) continue
      if (
        !best ||
        (r.planId === o.planId && best.planId !== o.planId) ||
        ((r.planId === o.planId) === (best.planId === o.planId) &&
          r.coverEnd! < best.coverEnd!)
      )
        best = r
    }
    if (best) successor.set(best, o)
  }
  return successor
}

function clustersByScan(covered: LedgerRow[], gap: number) {
  const clusters: { planId: string | null; end: string; ids: string[] }[] = []
  for (const r of covered) {
    let target: (typeof clusters)[number] | undefined
    for (let i = clusters.length - 1; i >= 0; i--) {
      const c = clusters[i]
      if (c.planId === r.planId && diffDays(c.end, r.coverStart!) <= gap) {
        target = c
        break
      }
    }
    if (target) {
      if (r.coverEnd! > target.end) target.end = r.coverEnd!
      target.ids.push(r.id)
    } else clusters.push({ planId: r.planId, end: r.coverEnd!, ids: [r.id] })
  }
  return clusters.map((c) => c.ids.join(","))
}

function seatsByPairs(rows: LedgerRow[]) {
  const events: [string, number][] = []
  for (const r of rows) {
    let end = r.coverEnd!
    for (const o of rows)
      if (
        o !== r &&
        o.coverStart! > r.coverStart! &&
        o.coverStart! >= addDays(r.coverEnd!, -WINDOW) &&
        o.coverStart! < end
      )
        end = o.coverStart!
    events.push([r.coverStart!, r.seats], [end, -r.seats])
  }
  events.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]))
  let current = 0
  let peak = 0
  for (const [, d] of events) peak = Math.max(peak, (current += d))
  return Math.max(peak, 1)
}

function random(seed: number) {
  return () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    return seed / 2_147_483_648
  }
}

/**
 * Periods as accounts have them: renewals on time, early and late, seats
 * that overlap, plans that change, several on the same day.
 */
function periods(
  count: number,
  rand: () => number,
  days = count * 3
): LedgerRow[] {
  const rows: LedgerRow[] = []
  for (let i = 0; i < count; i++) {
    const start = addDays("2024-01-01", Math.floor(rand() * days))
    const length = [3, 7, 30, 31, 90, 365][Math.floor(rand() * 6)]
    rows.push({
      id: `p${String(i).padStart(5, "0")}`,
      planId: rand() < 0.5 ? "a" : rand() < 0.5 ? "b" : null,
      coverStart: start,
      coverEnd: addDays(start, length),
      paidOn: addDays(start, -Math.floor(rand() * 3)),
      seats: rand() < 0.2 ? 2 : 1,
    } as LedgerRow)
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return rows.sort(
    (a, b) =>
      cmp(a.coverStart!, b.coverStart!) ||
      cmp(a.paidOn, b.paidOn) ||
      cmp(a.id, b.id)
  )
}

describe("renewal chains and seats at scale", () => {
  it("pairs renewals exactly as the pairwise search did", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rand = random(seed)
      // Spread out, or many seats on a few days.
      const count = 5 + Math.floor(rand() * 120)
      const rows = periods(count, rand, seed % 2 ? count * 3 : 40)
      for (const gap of [0, 3, 10]) {
        const expected = [...successorsByPairs(rows, gap)].map(
          ([a, b]) => `${a.id}>${b.id}`
        )
        const actual = [...renewalSuccessors(rows, gap)].map(
          ([a, b]) => `${a.id}>${b.id}`
        )
        expect(actual.sort()).toEqual(expected.sort())
      }
      expect(maxConcurrentSeats(rows)).toBe(seatsByPairs(rows))
      for (const gap of [0, 3, 10])
        expect(
          planClusters(rows, gap).map((c) =>
            c.members.map((r) => r.id).join(",")
          )
        ).toEqual(clustersByScan(rows, gap))
    }
  })

  it("handles one account with twenty thousand periods quickly", () => {
    const rows: LedgerRow[] = []
    let start = "1990-01-01"
    for (let i = 0; i < 20_000; i++) {
      const end = addDays(start, 30)
      rows.push({
        id: `p${i}`,
        planId: "a",
        coverStart: start,
        coverEnd: end,
        paidOn: start,
        seats: 1,
      } as LedgerRow)
      start = end
    }
    const t0 = performance.now()
    expect(renewalSuccessors(rows, 3).size).toBe(19_999)
    expect(maxConcurrentSeats(rows)).toBe(1)
    // Plans taking turns: every period starts a cluster of its own.
    for (const [i, r] of rows.entries()) r.planId = i % 2 ? "a" : "b"
    expect(planClusters(rows, 3)).toHaveLength(20_000)
    expect(performance.now() - t0).toBeLessThan(1_000)
  })

  it("chains a dense day of weekly seats quickly", () => {
    // Twenty thousand week-long seats bought on one day: none renews another.
    const rows: LedgerRow[] = []
    for (let i = 0; i < 20_000; i++)
      rows.push({
        id: `w${String(i).padStart(5, "0")}`,
        planId: "a",
        coverStart: "2025-01-01",
        coverEnd: "2025-01-08",
        paidOn: "2025-01-01",
        seats: 1,
      } as LedgerRow)
    const t0 = performance.now()
    expect(renewalSuccessors(rows, 3).size).toBe(0)
    expect(maxConcurrentSeats(rows)).toBe(20_000)
    expect(performance.now() - t0).toBeLessThan(1_000)
  })

  it("looks past a long unavailable stretch quickly", () => {
    // A hundred thousand weekly seats on one day: every row's window holds
    // all of them, none available (none started before).
    const rows: LedgerRow[] = []
    for (let i = 0; i < 100_000; i++)
      rows.push({
        id: `u${String(i).padStart(6, "0")}`,
        planId: "a",
        coverStart: "2025-01-01",
        coverEnd: "2025-01-08",
        paidOn: "2025-01-01",
        seats: 1,
      } as LedgerRow)
    const t0 = performance.now()
    expect(renewalSuccessors(rows, 3).size).toBe(0)
    expect(performance.now() - t0).toBeLessThan(1_000)
  })

  it("renews a dense month of seats from the month before quickly", () => {
    // Twenty thousand seats bought on one day, all renewed a month later.
    const rows: LedgerRow[] = []
    for (const [g, start] of ["2025-01-01", "2025-01-31"].entries())
      for (let i = 0; i < 20_000; i++)
        rows.push({
          id: `g${g}-${String(i).padStart(5, "0")}`,
          planId: "a",
          coverStart: start,
          coverEnd: addDays(start, 30),
          paidOn: start,
          seats: 1,
        } as LedgerRow)
    const t0 = performance.now()
    expect(renewalSuccessors(rows, 3).size).toBe(20_000)
    expect(performance.now() - t0).toBeLessThan(1_000)
  })
})
