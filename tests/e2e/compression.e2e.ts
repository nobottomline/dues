import { expect, test } from "@playwright/test"
import { attachOwnerSession } from "./owner-session"

// The built server sends text compressed: the build's Brotli and gzip
// copies for assets, gzip for large reads, nothing for secrets.

test("assets go out as the build's compressed copies", async ({
  page,
  request,
}) => {
  await page.goto("/login")
  const script = await page
    .locator('script[type="module"][src^="/assets/"]')
    .first()
    .getAttribute("src")
  expect(script).toBeTruthy()
  const sizes: Record<string, number> = {}
  for (const encoding of ["br", "gzip", "identity"]) {
    const res = await request.get(script!, {
      headers: { "accept-encoding": encoding },
    })
    expect(res.status()).toBe(200)
    const headers = res.headers()
    expect(headers["content-encoding"]).toBe(
      encoding === "identity" ? undefined : encoding
    )
    // Caches keep the copies apart, the plain one included.
    expect(headers.vary).toMatch(/accept-encoding/i)
    expect(headers["cache-control"]).toContain("immutable")
    sizes[encoding] = Number(headers["content-length"])
  }
  expect(sizes.br).toBeLessThan(sizes.gzip)
  expect(sizes.gzip).toBeLessThan(sizes.identity / 2)
  // The service worker is revalidated whatever form it travels in.
  const worker = await request.get("/sw.js", {
    headers: { "accept-encoding": "br" },
  })
  expect(worker.headers()["cache-control"]).toBe("no-cache")
})

test("ledger reads are gzipped, secrets never are", async ({ page }) => {
  await attachOwnerSession(page)
  const get = (path: string) =>
    page.request.get(path, { headers: { "accept-encoding": "gzip" } })
  const summary = await get("/api/v1/ledger/summary")
  expect(summary.status()).toBe(200)
  expect(summary.headers()["content-encoding"]).toBe("gzip")
  expect(await summary.json()).toHaveProperty("summaries")
  for (const path of ["/api/v1/tokens", "/api/auth/get-session"]) {
    const res = await get(path)
    expect(res.status(), path).toBe(200)
    expect(res.headers()["content-encoding"], path).toBeUndefined()
  }
})
