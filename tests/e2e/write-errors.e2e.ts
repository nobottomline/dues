import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import { readBeforeAdded } from "./catalog"
import { skipTour } from "./people"

// What a person reads when a write fails, and the lengths that keep a
// write from failing. Runs on the shared throwaway instance and removes
// what it adds.

const named = (name: string) => `${name} ${Date.now().toString(36)}`

async function openPayerForm(page: Page, label: string) {
  await page.goto("/money")
  await page.getByRole("button", { name: label }).first().click()
  await expect(page.locator("#pt-name")).toBeVisible()
}

async function payersNamed(page: Page, name: string) {
  const catalog = (await (
    await page.request.get("/api/v1/catalog")
  ).json()) as {
    parties: { id: string; name: string }[]
  }
  return catalog.parties.filter(
    (p) => p.name.toLowerCase() === name.toLowerCase()
  )
}

test("says why a write failed in the reader's language", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dues.locale", "ru"))
  await skipTour(page)
  await signIn(page)
  const name = named("Соседи")
  try {
    await openPayerForm(page, "Добавить плательщика")
    // Added elsewhere after this page read its payers: the server refuses.
    const elsewhere = await page.request.post("/api/v1/parties", {
      data: { name },
    })
    expect(elsewhere.ok()).toBe(true)
    const refused = await readBeforeAdded(page, name)
    // The heavy views the page shows, read again after a write.
    const views: string[] = []
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname
      if (
        request.method() === "GET" &&
        (path === "/api/v1/money" || path.startsWith("/api/v1/ledger"))
      )
        views.push(path)
    })
    await page.locator("#pt-name").fill(name)
    await page.locator("#pt-name").press("Enter")
    await refused()
    await expect(
      page.getByText("Плательщик с таким именем уже есть. Выберите другое имя.")
    ).toBeVisible()
    // Now, not eventually: a toast would be gone within the wait.
    expect(await page.getByText(/already exists/).count()).toBe(0)
    // The refusal wrote nothing: the views stay as they were read.
    await page.waitForTimeout(500)
    expect(views).toEqual([])

    // A request that never reaches the server.
    await page.route("**/api/v1/parties", (route) =>
      route.request().method() === "POST"
        ? route.abort("internetdisconnected")
        : route.continue()
    )
    await page.locator("#pt-name").fill(named("Коллеги"))
    // No answer: whether it was saved is unknown, and the views are read
    // again.
    const reread = page.waitForRequest(
      (request) => new URL(request.url()).pathname === "/api/v1/money"
    )
    await page.locator("#pt-name").press("Enter")
    await reread
    await expect(
      page.getByText(
        "Связь с сервером прервалась. Проверьте подключение, затем обновите страницу и посмотрите, сохранилось ли это."
      )
    ).toBeVisible()
    expect(await page.getByText(/Failed to fetch|TypeError/).count()).toBe(0)
  } finally {
    await page.unrouteAll({ behavior: "wait" })
    for (const p of await payersNamed(page, name))
      await page.request.delete(`/api/v1/parties/${p.id}`)
  }
})

test("stops a payer's name at the length the server takes", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const long = `${named("Payer")} ${"x".repeat(80)}`
  const kept = long.slice(0, 60)
  try {
    await openPayerForm(page, "Add payer")
    const field = page.locator("#pt-name")
    await field.fill("")
    await field.pressSequentially(long.slice(0, 70))
    await expect(field).toHaveValue(kept)
    await field.press("Enter")
    await expect(page.getByRole("dialog", { name: "Add payer" })).toHaveCount(0)
    expect(await page.getByText("Invalid input").count()).toBe(0)
    expect(await payersNamed(page, kept)).toHaveLength(1)

    // The payer picker's "Add" row stops at the same length.
    await page.goto("/?add=payment")
    const picker = page.locator("#pf-party")
    await picker.click()
    await page.keyboard.type(`${"y".repeat(70)}`)
    await expect(picker).toHaveValue("y".repeat(60))
    await page.keyboard.press("Escape")
  } finally {
    for (const p of await payersNamed(page, kept))
      await page.request.delete(`/api/v1/parties/${p.id}`)
  }
})
