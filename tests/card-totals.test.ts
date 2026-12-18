import { describe, expect, it } from "vitest"
import { cardTotals } from "../shared/card-totals"
import { matchPayments, paymentFitsLine } from "../shared/spending"

const convert = (amount: number, currency: string) =>
  currency === "EUR"
    ? amount
    : currency === "USD"
      ? Math.round(amount / 1.08)
      : null

describe("card totals", () => {
  it("counts a matched payment through its line and refunds as money back", () => {
    const [card] = cardTotals({
      methods: [{ id: "usd", currency: "USD" }],
      payments: [
        // Matched to the bank's line below: counted once, by the line.
        {
          id: "p1",
          methodId: "usd",
          kind: "subscription",
          counts: true,
          currency: "USD",
          amountMinor: 1000,
          paidOn: "2026-12-01",
        },
        {
          id: "p2",
          methodId: "usd",
          kind: "refund",
          counts: true,
          currency: "USD",
          amountMinor: 300,
          paidOn: "2026-11-20",
        },
        // A duplicate or a failed charge never counts.
        {
          id: "p3",
          methodId: "usd",
          kind: "one_time",
          counts: false,
          currency: "USD",
          amountMinor: 999,
          paidOn: "2026-12-02",
        },
      ],
      lines: [
        {
          methodId: "usd",
          currency: "USD",
          day: "2026-12-01",
          minor: -1004,
          count: 1,
        },
        {
          methodId: "usd",
          currency: "USD",
          day: "2026-11-03",
          minor: -250,
          count: 2,
        },
      ],
      explained: new Set(["p1"]),
      month: "2026-12",
      convert,
    })
    expect(card.spent).toEqual([
      { currency: "USD", monthMinor: 1004, allMinor: 954, count: 4 },
    ])
    expect(card.offCurrency).toBe(0)
    expect(card.lastOn).toBe("2026-12-01")
  })

  it("keeps a price recorded on a card apart from its own currency", () => {
    const [card] = cardTotals({
      methods: [{ id: "usd", currency: "USD" }],
      payments: [
        {
          id: "p1",
          methodId: "usd",
          kind: "one_time",
          counts: true,
          offCard: true,
          currency: "EUR",
          amountMinor: 399,
          paidOn: "2026-12-01",
        },
        {
          id: "p2",
          methodId: "usd",
          kind: "one_time",
          counts: true,
          currency: "USD",
          amountMinor: 216,
          paidOn: "2026-12-01",
        },
        {
          id: "p3",
          methodId: "usd",
          kind: "one_time",
          counts: true,
          offCard: true,
          currency: "JPY",
          amountMinor: 500,
          paidOn: "2026-12-01",
        },
      ],
      lines: [],
      explained: new Set(),
      month: "2026-12",
      convert,
    })
    expect(card.spent.map((s) => s.currency)).toEqual(["USD", "JPY", "EUR"])
    expect(card.offCurrency).toBe(2)
    // No rate for yen: the reporting total says it is incomplete.
    expect(card.reporting).toEqual({
      monthMinor: 399 + 200,
      allMinor: 399 + 200,
      incomplete: true,
    })
  })
})

describe("matching by the merchant's price", () => {
  const line = {
    id: "l1",
    accountId: "A",
    occurredOn: "2026-12-03",
    amountMinor: -438,
    currency: "USD",
    merchantMinor: -399,
    merchantCurrency: "EUR",
  }
  const payment = {
    id: "p1",
    paidOn: "2026-12-01",
    amountMinor: 431,
    currency: "USD",
    faceAmountMinor: 399,
    faceCurrency: "EUR",
    methodAccountId: null,
  }

  it("suggests a link when only the price agrees", () => {
    expect(paymentFitsLine(payment, line)).toBe("price")
    expect(matchPayments([line], [payment])).toEqual([["l1", "p1", true]])
  })

  it("is sure when the bank's figure was recorded", () => {
    expect(paymentFitsLine({ ...payment, amountMinor: 438 }, line)).toBe(
      "amount"
    )
    expect(matchPayments([line], [{ ...payment, amountMinor: 438 }])).toEqual([
      ["l1", "p1", false],
    ])
  })

  it("does not take a price in another currency", () => {
    expect(
      paymentFitsLine({ ...payment, faceCurrency: "GBP" }, line)
    ).toBeNull()
  })

  it("never links a line and a payment of two different cards", () => {
    expect(
      matchPayments(
        [{ ...line, methodId: "card-a" }],
        [{ ...payment, amountMinor: 438, methodId: "card-b" }]
      )
    ).toEqual([])
  })

  it("lets an exact amount take a line before a price that only resembles it", () => {
    const exact = {
      ...payment,
      id: "p2",
      amountMinor: 438,
      faceAmountMinor: null,
      faceCurrency: null,
    }
    expect(matchPayments([line], [payment, exact])).toEqual([
      ["l1", "p2", false],
    ])
    // A line held by a guess on the price gives way to the exact amount.
    expect(matchPayments([{ ...line, weak: true }], [exact])).toEqual([
      ["l1", "p2", false],
    ])
    expect(matchPayments([{ ...line, weak: true }], [payment])).toEqual([])
  })

  it("prefers the exact charge to a payment written at the merchant's amount", () => {
    const written = {
      ...payment,
      id: "p-old",
      amountMinor: 399,
      currency: "EUR",
      faceAmountMinor: null,
      faceCurrency: null,
    }
    const exact = {
      ...payment,
      id: "p-exact",
      amountMinor: 438,
      faceAmountMinor: null,
      faceCurrency: null,
    }
    expect(paymentFitsLine(written, line)).toBe("merchant")
    expect(matchPayments([line], [written, exact])).toEqual([
      ["l1", "p-exact", false],
    ])
    // A line held by a guess gives way to the exact charge only.
    expect(matchPayments([{ ...line, weak: true }], [written])).toEqual([])
  })
})
