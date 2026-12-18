import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import {
  accountInput,
  partyInput,
  paymentInput,
  serviceInput,
} from "../shared/domain"
import { createDb, runMigrations } from "../server/db/client"
import { ConflictError, Store } from "../server/store"
import {
  exportLedger,
  importLedger,
  LEDGER_VERSION,
  ledgerDocument,
} from "../server/transfer"

const migrations = join(process.cwd(), "drizzle")

/** 100 RUB per USD on every day; no rate for EUR. */
const convert = (amount: number, from: string, to: string) => {
  if (from === to) return amount
  if (from === "USD" && to === "RUB") return amount * 100
  if (from === "RUB" && to === "USD") return Math.round(amount / 100)
  return null
}

let store: Store
let party: string
let account: string

function charge(paidOn: string, amountMinor: number, extra: object = {}) {
  return store.createPayment(
    paymentInput.parse({
      accountId: account,
      paidOn,
      amountMinor,
      currency: "RUB",
      reimburseById: party,
      ...extra,
    })
  )
}

function request(paymentIds: string[], requestedOn = "2026-11-30") {
  return store.createClaim(
    { partyId: party, paymentIds, splitIds: [], currency: "RUB", requestedOn },
    convert
  )
}

const pay = (body: object) =>
  store.recordPayback(
    party,
    { receivedOn: "2026-11-30", currency: "RUB", ...body } as never,
    convert,
    "RUB"
  )
const plan = (body: object) =>
  store.planPayback(
    party,
    { receivedOn: "2026-11-30", currency: "RUB", ...body } as never,
    convert,
    "RUB"
  )
const claimOf = (id: string) => store.listClaims().find((c) => c.id === id)!
const conflict = (fn: () => unknown) => {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(ConflictError)
    return error as ConflictError
  }
  throw new Error("expected a conflict")
}

beforeEach(() => {
  const { db } = createDb(":memory:")
  runMigrations(db, migrations)
  store = new Store(db)
  party = store.createParty(
    partyInput.parse({ name: "Parents", currency: "RUB" })
  ).id
  const service = store.createService(serviceInput.parse({ name: "Tool" }))
  account = store.createAccount(
    accountInput.parse({ serviceId: service.id, label: "Seat" })
  ).id
})

describe("paybacks", () => {
  it("keeps a rounded-up payback only when told to, and leaves other charges alone", () => {
    // Many older charges wait to be requested; one request of 6 198 is open.
    for (let i = 0; i < 5; i++) charge(`2026-10-0${i + 1}`, 1287500)
    const asked = request([
      charge("2026-11-27", 64300).id,
      charge("2026-11-27", 555500).id,
    ])
    expect(asked.totalMinor).toBe(619800)
    const before = store.listClaims().length

    const cover = { claimIds: [asked.id], paymentIds: [], splitIds: [] }
    expect(plan({ amountMinor: 620000, cover })).toMatchObject({
      allocations: [{ claimId: asked.id, amountMinor: 619800 }],
      newClaim: null,
      leftoverMinor: 200,
      dust: false,
    })
    const refused = conflict(() => pay({ amountMinor: 620000, cover }))
    expect(refused.details).toMatchObject({ leftoverMinor: 200 })
    // A different amount to keep than the real leftover is refused too.
    conflict(() => pay({ amountMinor: 620000, cover, keepMinor: 100 }))
    expect(claimOf(asked.id).receivedMinor).toBe(0)

    const saved = pay({ amountMinor: 620000, cover, keepMinor: 200 })
    expect(saved).toMatchObject({ leftoverMinor: 200, createdClaimId: null })
    expect(claimOf(asked.id).status).toBe("settled")
    expect(store.listClaims()).toHaveLength(before)
    expect(store.listPaybacks()[0]).toMatchObject({
      amountMinor: 620000,
      leftoverMinor: 200,
      allocations: [{ claimId: asked.id, amountMinor: 619800 }],
    })
  })

  it("never puts extra money on anything that was not chosen", () => {
    // Two open requests, a tiny charge and a refunded one waiting.
    const first = request([charge("2026-11-01", 619800).id], "2026-11-01")
    const second = request([charge("2026-11-02", 500000).id], "2026-11-02")
    const tiny = charge("2026-11-03", 100)
    const bought = charge("2026-11-03", 50000)
    charge("2026-11-04", 49900, { kind: "refund", refundOfId: bought.id })
    const cover = { claimIds: [first.id], paymentIds: [], splitIds: [] }
    conflict(() => pay({ amountMinor: 620000, cover }))
    pay({ amountMinor: 620000, cover, keepMinor: 200 })
    expect(claimOf(first.id).status).toBe("settled")
    expect(claimOf(second.id).receivedMinor).toBe(0)
    expect(store.claimedPaymentIds().has(tiny.id)).toBe(false)
    expect(store.claimedPaymentIds().has(bought.id)).toBe(false)
    expect(store.listClaims()).toHaveLength(2)
  })

  it("never settles a request in another currency for less than it costs", () => {
    const usd = store.createClaim(
      {
        partyId: party,
        paymentIds: [charge("2026-11-01", 620000).id],
        splitIds: [],
        currency: "USD",
        requestedOn: "2026-11-01",
      },
      convert
    )
    const cover = { claimIds: [usd.id], paymentIds: [], splitIds: [] }
    // 6 199.60 ₽ rounds to $62.00 but is not $62 in rubles.
    expect(plan({ amountMinor: 619960, cover }).allocations).toEqual([
      expect.objectContaining({ amountMinor: 6199, partial: true }),
    ])
    expect(plan({ amountMinor: 620000, cover }).allocations).toEqual([
      expect.objectContaining({ amountMinor: 6200, partial: false }),
    ])
    // 37 kopecks over a dollar request cannot be a cent: rounding, kept.
    expect(plan({ amountMinor: 620037, cover })).toMatchObject({
      leftoverMinor: 37,
      dust: true,
    })
  })

  it("asks about money left over in the request's own currency, even without rates", () => {
    // A payer in EUR with no EUR rates; the request and the money are rubles.
    const eur = store.createParty(
      partyInput.parse({ name: "Abroad", currency: "EUR" })
    ).id
    const asked = store.createClaim(
      {
        partyId: eur,
        paymentIds: [
          store.createPayment(
            paymentInput.parse({
              accountId: account,
              paidOn: "2026-11-01",
              amountMinor: 619800,
              currency: "RUB",
              reimburseById: eur,
            })
          ).id,
        ],
        splitIds: [],
        currency: "RUB",
        requestedOn: "2026-11-01",
      },
      convert
    )
    const body = {
      receivedOn: "2026-11-30",
      currency: "RUB",
      amountMinor: 620000,
      cover: { claimIds: [asked.id], paymentIds: [], splitIds: [] },
    }
    expect(store.planPayback(eur, body as never, convert, "RUB")).toMatchObject(
      { leftoverMinor: 200, dust: false }
    )
    expect(
      store.recordPayback(
        eur,
        { ...body, keepMinor: 200 } as never,
        convert,
        "RUB"
      ).leftoverMinor
    ).toBe(200)
  })

  it("pays chosen charges as one new request, partly, with their refunds", () => {
    const old = charge("2026-10-01", 1287500)
    const bought = charge("2026-11-28", 100000)
    charge("2026-11-29", 30000, { kind: "refund", refundOfId: bought.id })
    // 700 is owed for it; 500 arrives.
    const saved = pay({
      amountMinor: 50000,
      cover: { claimIds: [], paymentIds: [bought.id], splitIds: [] },
    })
    const made = claimOf(saved.createdClaimId!)
    expect(made).toMatchObject({
      totalMinor: 70000,
      receivedMinor: 50000,
      outstandingMinor: 20000,
      status: "partial",
    })
    expect(made.lines).toHaveLength(2)
    expect(store.claimedPaymentIds().has(old.id)).toBe(false)
  })

  it("makes no new request when the money runs out before it", () => {
    const asked = request([charge("2026-11-01", 100000).id])
    const later = charge("2026-11-02", 50000)
    const p = plan({
      amountMinor: 100000,
      cover: { claimIds: [asked.id], paymentIds: [later.id], splitIds: [] },
    })
    expect(p.newClaim).toBeNull()
    expect(p.allocations).toHaveLength(1)
    pay({
      amountMinor: 100000,
      cover: { claimIds: [asked.id], paymentIds: [later.id], splitIds: [] },
    })
    expect(store.claimedPaymentIds().has(later.id)).toBe(false)
  })

  it("refuses a stale or empty choice and writes nothing", () => {
    const asked = request([charge("2026-11-01", 100000).id])
    pay({
      amountMinor: 100000,
      cover: { claimIds: [asked.id], paymentIds: [], splitIds: [] },
    })
    conflict(() =>
      pay({
        amountMinor: 100000,
        cover: { claimIds: [asked.id], paymentIds: [], splitIds: [] },
      })
    )
    conflict(() =>
      pay({
        amountMinor: 100000,
        cover: { claimIds: [], paymentIds: [], splitIds: [] },
      })
    )
    expect(store.listPaybacks()).toHaveLength(1)
  })

  it("skips a request the money is too little for in its currency", () => {
    // A USD request of $5 and a RUB request; 40 kopecks arrive in RUB.
    const usd = store.createClaim(
      {
        partyId: party,
        paymentIds: [charge("2026-11-01", 50000).id],
        splitIds: [],
        currency: "USD",
        requestedOn: "2026-11-01",
      },
      convert
    )
    const rub = request([charge("2026-11-02", 10000).id], "2026-11-02")
    const saved = pay({
      amountMinor: 40,
      cover: { claimIds: [usd.id, rub.id], paymentIds: [], splitIds: [] },
    })
    expect(saved.allocations).toEqual([
      expect.objectContaining({ claimId: rub.id, amountMinor: 40 }),
    ])
  })

  it("settles a request in another currency exactly and records both sides", () => {
    const usd = store.createClaim(
      {
        partyId: party,
        paymentIds: [charge("2026-11-01", 50000).id],
        splitIds: [],
        currency: "USD",
        requestedOn: "2026-11-01",
      },
      convert
    )
    const saved = pay({
      amountMinor: 50000,
      cover: { claimIds: [usd.id], paymentIds: [], splitIds: [] },
    })
    expect(saved.allocations[0]).toMatchObject({
      amountMinor: 500,
      currency: "USD",
      sourceMinor: 50000,
    })
    expect(claimOf(usd.id).settlements[0]).toMatchObject({
      amountMinor: 500,
      sourceMinor: 50000,
    })
  })

  it("undoes a payback with the request it made, unless shown or paid otherwise", () => {
    const bought = charge("2026-11-28", 100000)
    const cover = { claimIds: [], paymentIds: [bought.id], splitIds: [] }
    const first = pay({ amountMinor: 100000, cover })
    expect(store.deletePayback(first.id)).toEqual({
      removedClaimId: first.createdClaimId,
    })
    expect(store.listClaims()).toHaveLength(0)
    expect(store.claimedPaymentIds().has(bought.id)).toBe(false)

    // Paid in two parts: undoing the first keeps the request for the second.
    const half = pay({ amountMinor: 40000, cover })
    pay({
      amountMinor: 60000,
      cover: {
        claimIds: [half.createdClaimId!],
        paymentIds: [],
        splitIds: [],
      },
    })
    expect(store.deletePayback(half.id)).toEqual({ removedClaimId: null })
    expect(claimOf(half.createdClaimId!).receivedMinor).toBe(60000)
  })

  it("lets the old settlement calls work on single parts only", () => {
    const asked = request([charge("2026-11-01", 100000).id])
    const claim = store.addSettlement({
      claimId: asked.id,
      receivedOn: "2026-11-02",
      amountMinor: 40000,
      note: "cash",
    })
    expect(claim.settlements[0]).toMatchObject({
      amountMinor: 40000,
      sourceMinor: 40000,
      note: "cash",
    })
    conflict(() =>
      store.addSettlement({
        claimId: asked.id,
        receivedOn: "2026-11-02",
        amountMinor: 60001,
        note: null,
      })
    )
    store.deleteSettlement(claim.settlements[0].id)
    expect(store.listPaybacks()).toHaveLength(0)

    const kept = pay({
      amountMinor: 100500,
      cover: { claimIds: [asked.id], paymentIds: [], splitIds: [] },
      keepMinor: 500,
    })
    conflict(() => store.deleteSettlement(claimOf(asked.id).settlements[0].id))
    store.deletePayback(kept.id)
    expect(claimOf(asked.id).receivedMinor).toBe(0)
    // A request with money received for it cannot be deleted.
    pay({
      amountMinor: 100000,
      cover: { claimIds: [asked.id], paymentIds: [], splitIds: [] },
    })
    conflict(() => store.deleteClaim(asked.id))
  })
})

describe("migration 0018", () => {
  it("turns every settlement into a payback of its own", () => {
    const dir = mkdtempSync(join(tmpdir(), "dues-0018-"))
    const journal = JSON.parse(
      readFileSync(join(migrations, "meta", "_journal.json"), "utf8")
    ) as { entries: { tag: string }[] }
    const last = journal.entries.findIndex((e) => e.tag.startsWith("0017_"))
    const entries = journal.entries.slice(0, last + 1)
    mkdirSync(join(dir, "meta"))
    writeFileSync(
      join(dir, "meta", "_journal.json"),
      JSON.stringify({ ...journal, entries })
    )
    for (const { tag } of entries)
      copyFileSync(join(migrations, `${tag}.sql`), join(dir, `${tag}.sql`))

    const { db, sqlite } = createDb(":memory:")
    runMigrations(db, dir)
    sqlite.exec(`
      INSERT INTO parties (id, name, currency) VALUES ('p', 'Parents', 'RUB');
      INSERT INTO claims (id, party_id, currency, requested_on) VALUES ('c', 'p', 'USD', '2026-11-01');
      INSERT INTO settlements (id, claim_id, received_on, amount_minor, note)
        VALUES ('s1', 'c', '2026-11-02', 300, 'first'), ('s2', 'c', '2026-11-03', 200, NULL);
    `)
    runMigrations(db, migrations)

    expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([])
    expect(
      sqlite
        .prepare(
          "SELECT id, party_id, received_on, amount_minor, currency, note FROM paybacks ORDER BY id"
        )
        .all()
    ).toEqual([
      {
        id: "s1",
        party_id: "p",
        received_on: "2026-11-02",
        amount_minor: 300,
        currency: "USD",
        note: "first",
      },
      {
        id: "s2",
        party_id: "p",
        received_on: "2026-11-03",
        amount_minor: 200,
        currency: "USD",
        note: null,
      },
    ])
    const migrated = new Store(db)
    expect(migrated.listClaims()[0].settlements).toEqual([
      expect.objectContaining({
        id: "s1",
        paybackId: "s1",
        sourceMinor: 300,
        note: "first",
      }),
      expect.objectContaining({ id: "s2", paybackId: "s2", sourceMinor: 200 }),
    ])
    expect(migrated.listPaybacks().every((p) => p.leftoverMinor === 0)).toBe(
      true
    )
    // Cascades: undoing a payback removes its part; requests stay protected.
    migrated.deletePayback("s1")
    expect(migrated.listClaims()[0].receivedMinor).toBe(200)
    expect(() =>
      sqlite.prepare("DELETE FROM claims WHERE id = 'c'").run()
    ).toThrow(/FOREIGN KEY/)
  })
})

describe("backups with paybacks", () => {
  const fresh = () => {
    const { db } = createDb(":memory:")
    runMigrations(db, migrations)
    return new Store(db)
  }
  const restore = (into: Store, doc: unknown, dryRun = false) =>
    importLedger(into, ledgerDocument.parse(doc), { dryRun })

  it("round-trips a payback spread over requests with its leftover", () => {
    const one = request([charge("2026-11-01", 100000).id])
    const two = request([charge("2026-11-02", 50000).id])
    const saved = pay({
      amountMinor: 150300,
      cover: { claimIds: [one.id, two.id], paymentIds: [], splitIds: [] },
      keepMinor: 300,
      note: "transfer",
    })
    const doc = exportLedger(store)
    expect(doc.version).toBe(LEDGER_VERSION)

    const copy = fresh()
    expect(restore(copy, doc).errors).toEqual([])
    // Requests made the same day may list in another order.
    const sorted = (list: ReturnType<Store["listPaybacks"]>) =>
      list.map((p) => ({
        ...p,
        allocations: [...p.allocations].sort((a, b) =>
          a.settlementId.localeCompare(b.settlementId)
        ),
      }))
    expect(sorted(copy.listPaybacks())).toEqual(sorted(store.listPaybacks()))
    expect(copy.listPaybacks()[0]).toMatchObject({
      id: saved.id,
      leftoverMinor: 300,
      note: "transfer",
    })
    // Again: nothing new, nothing wrong.
    expect(restore(copy, doc).errors).toEqual([])
    expect(copy.listPaybacks()).toHaveLength(1)
  })

  it("reads a version 1 backup and imports it twice without duplicates", () => {
    const asked = request([charge("2026-11-01", 100000).id])
    store.addSettlement({
      claimId: asked.id,
      receivedOn: "2026-11-03",
      amountMinor: 40000,
      note: "cash",
    })
    const doc = exportLedger(store)
    const v1 = {
      ...doc,
      version: 1,
      paybacks: undefined,
      claims: doc.claims.map((c) => ({
        ...c,
        settlements: c.settlements.map(
          ({ paybackId: _p, sourceMinor: _s, ...x }) => x
        ),
      })),
    }
    const copy = fresh()
    expect(restore(copy, v1).errors).toEqual([])
    expect(restore(copy, v1).errors).toEqual([])
    const [payback] = copy.listPaybacks()
    expect(copy.listPaybacks()).toHaveLength(1)
    expect(payback).toMatchObject({
      id: doc.claims[0].settlements[0].id,
      amountMinor: 40000,
      currency: "RUB",
      note: "cash",
      leftoverMinor: 0,
    })
  })

  it("refuses a received payment that differs from the one already here", () => {
    const asked = request([charge("2026-11-01", 100000).id])
    store.addSettlement({
      claimId: asked.id,
      receivedOn: "2026-11-03",
      amountMinor: 40000,
      note: null,
    })
    const doc = exportLedger(store)
    const copy = fresh()
    expect(restore(copy, doc).errors).toEqual([])
    const moved = {
      ...doc,
      claims: doc.claims.map((c) => ({
        ...c,
        settlements: c.settlements.map((x) => ({ ...x, amountMinor: 30000 })),
      })),
    }
    expect(restore(copy, moved, true).errors).toEqual([
      expect.stringMatching(/differs from the one already here/),
    ])
    const redated = {
      ...doc,
      claims: doc.claims.map((c) => ({
        ...c,
        settlements: c.settlements.map((x) => ({
          ...x,
          receivedOn: "2026-11-04",
        })),
      })),
    }
    expect(restore(copy, redated, true).errors).toContainEqual(
      expect.stringMatching(/differs from the one already here/)
    )
    // Version 2 must say which payback a part came from and what it took.
    const bare = {
      ...doc,
      claims: doc.claims.map((c) => ({
        ...c,
        settlements: c.settlements.map(({ sourceMinor: _s, ...x }) => x),
      })),
    }
    for (const into of [fresh(), copy])
      expect(restore(into, bare, true).errors).toContainEqual(
        expect.stringMatching(/names its payback and source amount/)
      )
  })

  it("never lets a backup spend money a payback kept", () => {
    const one = request([charge("2026-11-01", 619800).id])
    const two = request([charge("2026-11-02", 100).id])
    const kept = pay({
      amountMinor: 620000,
      cover: { claimIds: [one.id], paymentIds: [], splitIds: [] },
      keepMinor: 200,
    })
    const doc = exportLedger(store)
    const copy = fresh()
    expect(restore(copy, doc).errors).toEqual([])
    // The same file, edited so the kept 2 ₽ pay the other request.
    const spent = {
      ...doc,
      claims: doc.claims.map((c) =>
        c.id === two.id
          ? {
              ...c,
              settlements: [
                {
                  id: "extra",
                  paybackId: kept.id,
                  receivedOn: "2026-11-30",
                  amountMinor: 100,
                  sourceMinor: 100,
                  note: null,
                },
              ],
            }
          : c
      ),
    }
    expect(restore(copy, spent, true).errors).toContainEqual(
      expect.stringMatching(/already here without it/)
    )
    // A payback cannot claim to have made a request it paid nothing of.
    const stolen = {
      ...doc,
      paybacks: doc.paybacks.map((p) => ({ ...p, createdClaimId: two.id })),
    }
    expect(restore(fresh(), stolen, true).errors).toContainEqual(
      expect.stringMatching(/pays nothing of the request it says it made/)
    )
  })

  it("refuses paybacks that pay for nothing or apply more than they brought", () => {
    const asked = request([charge("2026-11-01", 100000).id])
    pay({
      amountMinor: 100000,
      cover: { claimIds: [asked.id], paymentIds: [], splitIds: [] },
    })
    const doc = exportLedger(store)
    const copy = fresh()
    const idle = {
      ...doc,
      paybacks: [
        ...doc.paybacks,
        { ...doc.paybacks[0], id: "orphan", createdClaimId: null },
      ],
    }
    expect(restore(copy, idle, true).errors).toContain(
      "Payback orphan pays for no request"
    )
    const greedy = {
      ...doc,
      paybacks: [{ ...doc.paybacks[0], amountMinor: 50000 }],
    }
    expect(restore(copy, greedy, true).errors).toContain(
      `Payback ${doc.paybacks[0].id}: more applied than received`
    )
    expect(copy.listPaybacks()).toHaveLength(0)
  })
})
