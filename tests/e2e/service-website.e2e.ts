import { expect, test, type Request } from "@playwright/test"
import { signIn } from "./owner-session"

// A service's website saved before addresses were checked can be any text.
// The page shows it as text, and the edit form says what to do with it
// instead of failing with "Invalid input". Invented service and text only.

const LEGACY = "Ask the front desk for the billing page"

test("shows a website that is no address as text and lets it be fixed", async ({
  page,
}) => {
  await signIn(page)
  const origin = new URL(page.url()).origin
  const service = (await (
    await page.request.post("/api/v1/services", {
      data: { name: "Front Desk Notes", website: "https://desk.example" },
      headers: { origin },
    })
  ).json()) as { id: string; website: string }
  expect(service.website).toBe("https://desk.example")

  // The API no longer takes such a value: the catalog read hands it over
  // as an older ledger would.
  let legacy = true
  await page.route("**/api/v1/catalog", async (route) => {
    if (!legacy || route.request().method() !== "GET") return route.continue()
    const response = await route.fetch()
    const catalog = (await response.json()) as {
      services: { id: string; website: string | null }[]
    }
    for (const s of catalog.services)
      if (s.id === service.id) s.website = LEGACY
    return route.fulfill({ response, json: catalog })
  })

  await page.goto(`/services/${service.id}`)
  const main = page.getByRole("main")
  await expect(main.getByText(LEGACY, { exact: true })).toBeVisible()
  await expect(main.getByRole("link", { name: LEGACY })).toHaveCount(0)

  const isPatch = (response: { request(): Request; url(): string }) =>
    response.request().method() === "PATCH" &&
    response.url().includes(service.id)
  await main.getByRole("button", { name: "Change icon" }).click()
  const dialog = page.getByRole("dialog")
  const website = dialog.getByLabel("Website")
  await expect(website).toHaveValue(LEGACY)

  // Left alone, it does not block another edit and is not sent back.
  await dialog.getByLabel("Name").fill("Front Desk")
  const renamed = page.waitForResponse(isPatch)
  await dialog.getByRole("button", { name: "Save" }).click()
  const rename = await renamed
  expect(rename.status()).toBe(200)
  expect(rename.request().postDataJSON()).not.toHaveProperty("website")
  await expect(dialog).toBeHidden()

  await main.getByRole("button", { name: "Change icon" }).click()
  await expect(website).toHaveValue(LEGACY)
  let patched = 0
  page.on("request", (request) => {
    if (request.method() === "PATCH" && request.url().includes(service.id))
      patched++
  })
  // Changed, it is checked.
  await website.fill(`${LEGACY}, floor 2`)
  await dialog.getByRole("button", { name: "Save" }).click()
  await expect(
    dialog.getByText(
      "Enter a web address such as https://example.com, or clear the field"
    )
  ).toBeVisible()
  await expect(website).toHaveAttribute("aria-invalid", "true")
  expect(patched).toBe(0)

  // A bare domain is fine, and stored as https.
  await website.fill("desk.example/billing")
  legacy = false
  const saved = page.waitForResponse(isPatch)
  await dialog.getByRole("button", { name: "Save" }).click()
  expect((await saved).status()).toBe(200)
  await expect(dialog).toBeHidden()
  await expect(
    main.getByRole("link", { name: "desk.example", exact: true })
  ).toHaveAttribute("href", "https://desk.example/billing")

  // An international address stays readable in the form and on the page,
  // and opens as the browser escapes it.
  const cyrillic = "пример.рф/оплата/счёт-за-декабрь"
  await main.getByRole("button", { name: "Change icon" }).click()
  await website.fill(cyrillic)
  const stored = page.waitForResponse(isPatch)
  await dialog.getByRole("button", { name: "Save" }).click()
  expect(((await (await stored).json()) as { website: string }).website).toBe(
    `https://${cyrillic}`
  )
  await expect(dialog).toBeHidden()
  const link = main.getByRole("link", { name: "пример.рф", exact: true })
  await expect(link).toHaveAttribute("href", `https://${cyrillic}`)
  expect(await link.evaluate((a) => (a as HTMLAnchorElement).href)).toBe(
    new URL(`https://${cyrillic}`).href
  )
  await main.getByRole("button", { name: "Change icon" }).click()
  await expect(website).toHaveValue(`https://${cyrillic}`)
})
