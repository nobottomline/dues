import { describe, expect, it } from "vitest"
import { urlPath } from "../src/lib/url-path"

describe("urlPath", () => {
  it("escapes every value and keeps a ready query string", () => {
    const id = "a/b?c#d%e f"
    expect(urlPath`/api/v1/payments/${id}`).toBe(
      "/api/v1/payments/a%2Fb%3Fc%23d%25e%20f"
    )
    expect(
      urlPath`/api/v1/spending?${new URLSearchParams({ month: "2026-12", q: "a&b" })}`
    ).toBe("/api/v1/spending?month=2026-12&q=a%26b")
    expect(urlPath`/api/v1/imports/${id}?keep=${true}&v=${"x&y=z"}`).toBe(
      "/api/v1/imports/a%2Fb%3Fc%23d%25e%20f?keep=true&v=x%26y%3Dz"
    )
  })
})
