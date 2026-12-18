import { describe, expect, it } from "vitest"
import * as budgets from "../shared/budgets"
import * as domain from "../shared/domain"
import { methodPatch } from "../shared/domain"
import * as spending from "../shared/spending"
import { moneyAccountPatch } from "../shared/spending"

// A patch changes what it names. A field with a default on creation (a
// method's kind, an account's kind and identifiers) is not filled in on a
// patch that leaves it out: restoring a wallet from the archive used to
// turn it into a card.

type Parser = {
  safeParse: (value: unknown) => { success: boolean; data?: unknown }
}

describe("patches leave out what they do not name", () => {
  it("restores a payment method without changing its kind", () => {
    expect(methodPatch.parse({ archived: false })).toEqual({ archived: false })
    expect(methodPatch.parse({ kind: "wallet" })).toEqual({ kind: "wallet" })
  })

  it("archives an account without changing its kind or identifiers", () => {
    expect(moneyAccountPatch.parse({ archived: true })).toEqual({
      archived: true,
    })
    expect(
      moneyAccountPatch.parse({ identifiers: ["*4821"] }).identifiers
    ).toEqual(["*4821"])
  })

  it("fills in nothing in any patch of the shared schemas", () => {
    const patches = Object.entries({ ...budgets, ...domain, ...spending })
      .filter(([name]) => name.endsWith("Patch"))
      .map(([name, schema]) => [name, schema as Parser] as const)
    expect(patches.length).toBeGreaterThan(5)
    for (const [name, schema] of patches) {
      const empty = schema.safeParse({})
      // Some ask for a field in every patch; those say so by refusing.
      if (empty.success) expect([name, empty.data]).toEqual([name, {}])
    }
  })
})
