import { expect, type Page } from "@playwright/test"

/**
 * The page's next read of the catalog misses the payer named `name`, as if
 * read just before they were added elsewhere: the payer form's check lets
 * the name through, and the save reaches the server, which refuses it.
 * Resolves with the status of that save.
 */
export async function readBeforeAdded(page: Page, name: string) {
  let stale = true
  await page.route("**/api/v1/catalog", async (route) => {
    if (!stale || route.request().method() !== "GET") return route.continue()
    stale = false
    const response = await route.fetch()
    const catalog = (await response.json()) as {
      parties: { name: string }[]
    }
    catalog.parties = catalog.parties.filter((p) => p.name !== name)
    return route.fulfill({ response, json: catalog })
  })
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/v1/parties"
  )
  return async () => {
    const status = (await saved).status()
    await page.unroute("**/api/v1/catalog")
    expect(status).toBe(409)
  }
}
