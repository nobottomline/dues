import { describe, expect, it } from "vitest"
import { cleanDescription, entryTitle } from "../shared/spending"

// Synthetic examples shaped like real statement lines.
describe("readable descriptions", () => {
  it("folds transfers between own accounts", () => {
    expect(
      cleanDescription(
        "Внутрибанковский перевод между счетами, Тестов Т. Т.. Со счёт\nа 40817810000000001234 на счёт 40817810000000005678"
      )
    ).toBe("Перевод между счетами ··1234 → ··5678")
  })

  it("cuts long numbers and tax ids", () => {
    expect(cleanDescription("ПАО СБЕРБАНК, ИНН 7700000000   ")).toBe(
      "ПАО СБЕРБАНК"
    )
    expect(
      cleanDescription("Возврат аванса по договору № 1234567890. В т.ч. НДС")
    ).toBe("Возврат аванса по договору № ··7890. В т.ч. НДС")
    expect(cleanDescription("Card 4276 1234 5678 9012 purchase")).toBe(
      "Card ··9012 purchase"
    )
  })

  it("never shows a whole tax id", () => {
    expect(cleanDescription("ИНН 7700000000")).toBe("ИНН ··0000")
  })

  it("keeps short numbers and prefers a given name", () => {
    expect(cleanDescription("Coffee House 123")).toBe("Coffee House 123")
    expect(
      entryTitle({ payee: "NetMonet", counterparty: null, description: "x" })
    ).toBe("NetMonet")
  })
})
