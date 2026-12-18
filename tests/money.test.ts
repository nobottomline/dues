import { describe, expect, it } from "vitest"
import {
  amountQueryForms,
  amountSearchText,
  formatMoney,
  parseAmount,
  toDecimalString,
} from "../shared/money"

describe("parseAmount", () => {
  it.each([
    ["8888", "RUB", 888800],
    ["1873,4", "RUB", 187340],
    ["1 873,40", "RUB", 187340],
    ["4.17", "USD", 417],
    ["1,234.56", "USD", 123456],
    ["1.234,56", "EUR", 123456],
    ["8.888", "RUB", 888800],
    ["0", "USD", 0],
    ["$20.00", "USD", 2000],
    ["1500", "JPY", 1500],
    ["0.005", "USD", 1],
  ])("%s %s -> %i", (input, currency, expected) => {
    expect(parseAmount(input, currency)).toBe(expected)
  })

  it("rejects garbage", () => {
    expect(parseAmount("", "USD")).toBeNull()
    expect(parseAmount("abc", "USD")).toBeNull()
    expect(parseAmount("1e3", "USD")).toBeNull()
    expect(parseAmount("12-3", "USD")).toBeNull()
    expect(parseAmount("1 873,40 ₽", "RUB")).toBe(187340)
    expect(parseAmount("-$12.50", "USD")).toBe(-1250)
    expect(parseAmount("USD-12.50", "USD")).toBe(-1250)
    expect(parseAmount("--5", "USD")).toBeNull()
    expect(parseAmount("1,23.45", "USD")).toBeNull()
    expect(parseAmount("1,2345.67", "USD")).toBeNull()
  })
})

describe("formatting", () => {
  it("round-trips decimal strings", () => {
    expect(toDecimalString(187340, "RUB")).toBe("1873.4")
    expect(toDecimalString(888800, "RUB")).toBe("8888")
    expect(toDecimalString(5, "USD")).toBe("0.05")
  })
  it("trims zero fractions", () => {
    expect(formatMoney(2000, "USD", { locale: "en-US" })).toBe("$20")
    expect(formatMoney(417, "USD", { locale: "en-US" })).toBe("$4.17")
  })
})

describe("amount search", () => {
  it("keeps every minor digit and no grouping", () => {
    expect(amountSearchText(1840, "EUR")).toBe("18.40")
    expect(amountSearchText(2000, "EUR")).toBe("20.00")
    expect(amountSearchText(5, "USD")).toBe("0.05")
    expect(amountSearchText(123456789, "USD")).toBe("1234567.89")
    expect(amountSearchText(1840, "JPY")).toBe("1840")
    expect(amountSearchText(1840, "KWD")).toBe("1.840")
    expect(amountSearchText(-1840, "EUR")).toBe("-18.40")
  })

  it.each([
    ["18.40", ["18.40"]],
    ["18,40", ["18.40"]],
    ["18,4", ["18.4"]],
    ["18", ["18"]],
    ["18,", ["18."]],
    [",40", [".40"]],
    ["€18,40", ["18.40"]],
    ["18,40 €", ["18.40"]],
    ["−€18.40", ["18.40"]],
    ["1 234,56", ["1234.56"]],
    ["1\u202f234,56", ["1234.56"]],
    ["1'234.56", ["1234.56"]],
    ["1,234.56", ["1234.56"]],
    ["1.234,56", ["1234.56"]],
    ["1,23,456.78", ["123456.78"]],
    ["1.234.567", ["1234567"]],
    ["¥1,840", ["1.840", "1840"]],
    ["1,840", ["1.840", "1840"]],
  ])("reads %s as an amount", (query, forms) => {
    expect(amountQueryForms(query)).toEqual(forms)
  })

  it.each(["netflix", "2025-03", "18..40", "1e3", "", "€"])(
    "leaves %s to the text search",
    (query) => {
      expect(amountQueryForms(query)).toEqual([])
    }
  )
})
