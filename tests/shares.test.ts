import { describe, expect, it, vi } from "vitest"
import { createDb, runMigrations } from "../server/db/client"
import { shareLinks } from "../server/db/schema"
import { renderPdf } from "../server/claim-pdf"
import { claimDocument } from "../server/claim-document"
import type { ClaimDocument } from "../shared/claim-document"
import { SpendingStore } from "../server/spending"
import { networkOf, Shares } from "../server/shares"
import { extractText, getDocumentProxy } from "unpdf"
import { Store } from "../server/store"
import {
  claimInput,
  partyInput,
  paybackInput,
  serviceInput,
} from "../shared/domain"

const WS = "00000000-0000-4000-8000-000000000001"

function setup() {
  const { db } = createDb(":memory:")
  runMigrations(db, "drizzle")
  const store = new Store(db)
  const party = store.createParty(partyInput.parse({ name: "Parents" }))
  const service = store.createService(serviceInput.parse({ name: "Tool" }))
  db.$client.exec(`
    insert into accounts (id, service_id, label) values ('a', '${service.id}', 'A');
    insert into payments (id, account_id, paid_on, amount_minor, currency, reimburse_by_id)
      values ('p', 'a', '2026-11-01', 1000, 'EUR', '${party.id}');
  `)
  const claim = store.createClaim(
    claimInput.parse({
      partyId: party.id,
      paymentIds: ["p"],
      currency: "EUR",
      requestedOn: "2026-11-02",
    }),
    (amount) => amount
  )
  return { db, store, claim, party }
}

const visit = {
  kind: "view" as const,
  locale: "en",
  device: {
    platform: null,
    browser: null,
    kind: "desktop" as const,
    app: false,
    osVersion: null,
    inApp: null,
  },
  userAgent: "UA",
  ip: "203.0.113.7" as string | null,
  place: null,
}

describe("share links", () => {
  it("numbers requests in the order they are made", () => {
    const { claim } = setup()
    expect(claim.number).toBe(1)
  })

  it("keeps a link sent under a lost key working and makes a new one", () => {
    const { db, store, claim } = setup()
    const first = new Shares(db, store, WS, () => Buffer.alloc(32, 1))
    const sent = first.ensure(claim.id)
    expect(first.token(sent.id)).toBe(sent.token)
    // The key file is gone and a new one was made.
    const later = new Shares(db, store, WS, () => Buffer.alloc(32, 2))
    expect(() => later.token(sent.id)).toThrow(/can't be shown again/)
    const fresh = later.ensure(claim.id)
    expect(fresh.token).not.toBe(sent.token)
    expect(later.resolve(fresh.token)).not.toBeNull()
    // What the payer already has still opens, for a while.
    expect(later.resolve(sent.token)).not.toBeNull()
    expect(
      db
        .select()
        .from(shareLinks)
        .all()
        .map((l) => [l.derived, !!l.expiresAt])
    ).toEqual(
      expect.arrayContaining([
        [true, false],
        [false, true],
      ])
    )
  })

  it("forgets addresses after 30 days without anyone reading the history", () => {
    const { db, store, claim } = setup()
    const shares = new Shares(db, store, WS, () => Buffer.alloc(32, 1))
    const link = shares.ensure(claim.id)
    const visit = {
      kind: "view" as const,
      locale: "en",
      device: {
        platform: null,
        browser: null,
        kind: "desktop" as const,
        app: false,
        osVersion: null,
        inApp: null,
      },
      userAgent: "UA",
      ip: "203.0.113.7",
      place: null,
    }
    const old = new Date(Date.now() - 31 * 86_400_000)
    shares.record(link.id, visit, old)
    shares.record(link.id, visit, new Date(old.getTime() + 2 * 3_600_000 * 24))
    // A visit today clears what is older than 30 days.
    shares.record(link.id, { ...visit, ip: "198.51.100.1" })
    const rows = shares.activity(claim.id)
    // Newest first: today, 29 days ago (kept), 31 days ago (cleared).
    expect(rows.map((r) => r.ip)).toEqual(["198.51.100.1", "203.0.113.7", null])
    expect(rows.map((r) => r.userAgent)).toEqual(["UA", "UA", null])
  })
  it("keeps payment details on links made with them, also under a new key", () => {
    const { db, store, claim } = setup()
    const shares = new Shares(db, store, WS, () => Buffer.alloc(32, 1))
    const sent = shares.ensure(claim.id)
    expect(sent.full).toBe(true)
    const later = new Shares(db, store, WS, () => Buffer.alloc(32, 2))
    expect(later.resolve(sent.token)?.link).toMatchObject({
      full: true,
      copyable: false,
    })
    // A link from before keeps showing what it showed then.
    db.insert(shareLinks)
      .values({
        id: "old",
        claimId: claim.id,
        hash: "x".repeat(64),
        expiresAt: "2999-01-01T00:00:00.000Z",
      })
      .run()
    expect(later.list(claim.id).find((l) => l.id === "old")).toMatchObject({
      full: false,
      copyable: false,
      live: true,
    })
  })

  it("ends a link 90 days after payback without calling it revoked", () => {
    const { db, store, claim, party } = setup()
    const shares = new Shares(db, store, WS, () => Buffer.alloc(32, 1))
    const first = shares.ensure(claim.id)
    store.recordPayback(
      party.id,
      paybackInput.parse({
        receivedOn: "2026-11-10",
        amountMinor: 1000,
        currency: "EUR",
        cover: { claimIds: [claim.id] },
      }),
      (amount) => amount,
      "EUR"
    )
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2027-06-01T00:00:00Z"))
    try {
      expect(shares.resolve(first.token)).toBeNull()
      const next = shares.ensure(claim.id)
      expect(next.id).not.toBe(first.id)
      const ended = shares.list(claim.id).find((l) => l.id === first.id)!
      expect(ended).toMatchObject({ revokedAt: null, live: false })
      expect(ended.endsAt! < new Date().toISOString()).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("clears a raw user agent after 30 days even without an address", () => {
    const { db, store, claim } = setup()
    const shares = new Shares(db, store, WS, () => Buffer.alloc(32, 1))
    const link = shares.ensure(claim.id)
    shares.record(
      link.id,
      { ...visit, ip: null },
      new Date(Date.now() - 31 * 86_400_000)
    )
    shares.forgetAddresses()
    expect(shares.activity(claim.id).map((r) => r.userAgent)).toEqual([null])
  })

  it("groups IPv4 written as IPv6 with its IPv4 network", () => {
    expect(networkOf("::ffff:192.0.2.1")).toBe(networkOf("192.0.2.7"))
    expect(networkOf("::ffff:c000:201")).toBe(networkOf("192.0.2.1"))
    expect(networkOf("2001:0db8::1")).toBe(networkOf("2001:db8:0:5::9"))
  })
})

describe("request PDF", () => {
  it("runs a long list of payments onto the next page", async () => {
    const { db, store, claim } = setup()
    const doc = {
      ...claimDocument(
        { db, store, spending: new SpendingStore(db, store) },
        claim,
        "Owner"
      ),
      payments: Array.from({ length: 100 }, (_, i) => ({
        date: "2026-11-03" as const,
        amountMinor: 10_000 + i,
      })),
    }
    const pdf = await renderPdf(doc, "en", "2026-12-04")
    const { text } = await extractText(
      await getDocumentProxy(new Uint8Array(pdf)),
      { mergePages: true }
    )
    for (const i of [0, 50, 99])
      expect(text).toContain(`€${(100 + i / 100).toFixed(2)}`)
  }, 60_000)
  it("keeps long payment details whole, links without added hyphens", async () => {
    const { db, store, claim } = setup()
    const url = `https://pay.example.com/${"abcdefghij".repeat(20)}END`
    const doc = {
      ...claimDocument(
        { db, store, spending: new SpendingStore(db, store) },
        claim,
        "Owner"
      ),
      paymentDetails: [
        ...Array.from({ length: 12 }, (_, i) => `Step ${i}`),
        "LAST",
        url,
      ].join("\n"),
    }
    const pdf = await renderPdf(doc, "en", "2026-12-04")
    const { text } = await extractText(
      await getDocumentProxy(new Uint8Array(pdf)),
      { mergePages: true }
    )
    expect(text).toContain("LAST")
    expect(text.replace(/\s+/g, "")).toContain(url)
  }, 60_000)
  it("keeps a whole address on one line and the last of many lines", async () => {
    const { db, store, claim } = setup()
    const base = claimDocument(
      { db, store, spending: new SpendingStore(db, store) },
      claim,
      "Owner"
    )
    const email = "alexander.konstantinopolsky@example-mail.com"
    const wide = `https://pay.example.com/${"Ａ".repeat(75)}`
    const lines = async (paymentDetails: string, locale: "en" | "ja") => {
      const proxy = await getDocumentProxy(
        new Uint8Array(
          await renderPdf({ ...base, paymentDetails }, locale, "2026-12-04")
        )
      )
      const out: string[] = []
      for (let n = 1; n <= proxy.numPages; n++) {
        const page = await proxy.getPage(n)
        const rows = new Map<number, string>()
        for (const item of (await page.getTextContent()).items as {
          str: string
          transform: number[]
        }[]) {
          const y = Math.round(item.transform[5])
          rows.set(y, (rows.get(y) ?? "") + item.str)
        }
        out.push(...rows.values())
      }
      return out
    }
    const first = await lines(
      `Please send the money to the following address without delay: ${email}`,
      "en"
    )
    expect(first.some((row) => row.includes(email))).toBe(true)
    const many = await lines(
      [...Array.from({ length: 96 }, () => "IBAN"), "LASTLINE"].join("\n"),
      "en"
    )
    expect(many.some((row) => row.includes("LASTLINE"))).toBe(true)
    const ja = await lines(`リンク: ${wide}`, "ja")
    expect(ja.join("").replace(/\s+/g, "")).toContain(wide)
    for (const row of ja) if (row.includes("Ａ")) expect(row).not.toContain("-")
  }, 60_000)
  it("keeps a long name inside its column", async () => {
    const { db, store, claim } = setup()
    const doc = {
      ...claimDocument(
        { db, store, spending: new SpendingStore(db, store) },
        claim,
        "accounting.department@company.com"
      ),
    }
    const proxy = await getDocumentProxy(
      new Uint8Array(await renderPdf(doc, "en", "2026-12-04"))
    )
    const items = (await (await proxy.getPage(1)).getTextContent()).items as {
      str: string
      width: number
      transform: number[]
    }[]
    const right = (match: RegExp) =>
      Math.max(
        ...items
          .filter((i) => match.test(i.str))
          .map((i) => i.transform[4] + i.width)
      )
    const left = (match: RegExp) =>
      Math.min(
        ...items.filter((i) => match.test(i.str)).map((i) => i.transform[4])
      )
    expect(right(/accounting|company\.com/)).toBeLessThan(left(/^TO$/))
  }, 60_000)

  it("keeps every column inside its own width", async () => {
    const { db, store, claim } = setup()
    const base = claimDocument(
      { db, store, spending: new SpendingStore(db, store) },
      claim,
      "МАРИЯКОНСТАНТИНОПОЛЬСКАЯ"
    )
    const url = `https://pay.example.com/${"W".repeat(60)}END`
    const doc = {
      ...base,
      to: "MARIACONSTANTINOPOLSKAYA",
      paymentDetails: url,
      lines: [
        {
          ...base.lines[0],
          title: `Aleksandrova${"Konstantinopolskaya".repeat(2)}`,
        },
      ],
    }
    const proxy = await getDocumentProxy(
      new Uint8Array(await renderPdf(doc, "en", "2026-12-04"))
    )
    const items = (await (await proxy.getPage(1)).getTextContent()).items as {
      str: string
      width: number
      transform: number[]
    }[]
    const right = (match: RegExp) =>
      Math.max(
        ...items
          .filter((i) => match.test(i.str))
          .map((i) => i.transform[4] + i.width)
      )
    const left = (match: RegExp) =>
      Math.min(
        ...items.filter((i) => match.test(i.str)).map((i) => i.transform[4])
      )
    // Each column's text stops before the next column starts, and nothing
    // reaches the edge of the card it is drawn in.
    expect(right(/МАРИЯ|КОНСТАНТИН/)).toBeLessThan(left(/^TO$/))
    expect(right(/MARIA|CONSTANTIN/)).toBeLessThan(left(/^REQUESTED$/))
    expect(right(/Aleksandrova|Konstantinopolskaya/)).toBeLessThan(
      left(/^AMOUNT$/)
    )
    expect(
      Math.max(...items.map((i) => i.transform[4] + i.width))
    ).toBeLessThan(548)
    // The link is whole, in pieces that each fit the page.
    expect(items.map((i) => i.str).join("")).toContain(url)
  }, 60_000)

  it("measures words in the face that draws them", async () => {
    const { db, store, claim } = setup()
    const base = claimDocument(
      { db, store, spending: new SpendingStore(db, store) },
      claim,
      "Κωνσταντίνα Χατζηγεωργίου"
    )
    const rows = async (doc: ClaimDocument) => {
      const proxy = await getDocumentProxy(
        new Uint8Array(await renderPdf(doc, "en", "2026-12-04"))
      )
      const items = (await (await proxy.getPage(1)).getTextContent()).items as {
        str: string
        width: number
        transform: number[]
      }[]
      const lines = new Map<number, { text: string; right: number }>()
      for (const item of items) {
        if (!item.str.trim()) continue
        const y = Math.round(item.transform[5])
        const row = lines.get(y)
        lines.set(y, {
          text: (row?.text ?? "") + item.str,
          right: Math.max(row?.right ?? 0, item.transform[4] + item.width),
        })
      }
      return [...lines.values()]
    }
    // Greek is drawn in Noto Sans, whose letters are narrower than an em,
    // so the surname fits its column whole.
    const greek = await rows(base)
    expect(greek.some((r) => r.text.includes("Χατζηγεωργίου"))).toBe(true)
    // A character wider than an em still stays inside the card.
    const wide = await rows({ ...base, paymentDetails: "Ǆ".repeat(49) })
    const wideRows = wide.filter((r) => r.text.includes("Ǆ"))
    expect(wideRows.length).toBeGreaterThan(1)
    for (const row of wideRows) expect(row.right).toBeLessThan(532)
    expect(wideRows.reduce((n, r) => n + [...r.text].length, 0)).toBe(49)
    // Kerning counts: a run of Ts is measured as it is drawn.
    const kerned = await rows({ ...base, paymentDetails: "T".repeat(77) })
    const kernedRows = kerned.filter((r) => r.text.startsWith("TTT"))
    expect(kernedRows.length).toBeGreaterThan(1)
    for (const row of kernedRows) expect(row.right).toBeLessThan(532)
    // A name whose letters come from two faces moves whole to the next
    // line instead of breaking where the face changes.
    const names = await rows({ ...base, from: "Christopherson Nguyễn Văn" })
    expect(names.some((r) => r.text.includes("Nguyễn"))).toBe(true)
    // A link is never broken that way: no hyphen inside one, whichever
    // face each letter comes from.
    // Characters that merely look like letters are not swapped either.
    const kelvin = "https://pay.example.com/\u212A/\u212B/end"
    const same = await rows({ ...base, paymentDetails: kelvin })
    expect(same.map((r) => r.text).join("")).toContain(kelvin)
    // Letters written with a separate mark are joined (NFC) before they
    // are measured, so they neither spill nor go missing.
    const link = `https://e.example/${"e\u0301".repeat(120)}`
    const marks = await rows({ ...base, paymentDetails: link })
    expect(marks.map((r) => r.text).join("")).toContain(link.normalize("NFC"))
    for (const row of marks.filter((r) => r.text.includes("é")))
      expect(row.right).toBeLessThan(532)
    // A link that changes writing system mid-word keeps every character
    // and takes no hyphen.
    const mixed = `https://bank.example.com/оплата-в-декабре24checkout/${"x".repeat(40)}/конец`
    const both = await rows({ ...base, paymentDetails: mixed })
    expect(both.map((r) => r.text).join("")).toContain(mixed)
  }, 60_000)
})
