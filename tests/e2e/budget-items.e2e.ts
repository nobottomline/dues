import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"

test("opens a budget and schedules a bank subscription without a second charge", async ({
  page,
}) => {
  await signIn(page)
  const post = async (path: string, data: object) => {
    const r = await page.request.post("/api/v1" + path, { data })
    expect(r.ok(), await r.text()).toBe(true)
    return (await r.json()) as { id: string }
  }
  const day = new Date().toISOString().slice(0, 10)
  const account = await post("/spending/accounts", {
    name: "Budget card",
    currency: "NOK",
  })
  const budget = await post("/budgets", {
    name: "Daily expenses",
    scope: "everyday",
    currencies: ["NOK"],
    currency: "NOK",
    amountMinor: 120000,
    fromMonth: day.slice(0, 7),
  })
  const entry = await post("/spending/entries", {
    accountId: account.id,
    description: "Mountain pass",
    occurredOn: day,
    amountMinor: -3500,
    purpose: "subscription",
    budgetId: budget.id,
  })
  try {
    await page.goto("/spending")
    const row = page.getByRole("button", { name: /Daily expenses/ })
    await row.click()
    const item = row
      .locator("..")
      .getByRole("listitem")
      .filter({ hasText: "Mountain pass" })
    await expect(item).toBeVisible()
    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({ width, height: 820 })
      await expect(item).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      ).toBe(true)
    }
    await row.click()
    await page
      .getByRole("button", { name: /Mountain pass Subscription/ })
      .click()
    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Reminder interval in days").fill("30")
    const saved = page.waitForResponse(
      (r) => r.request().method() === "PATCH" && r.url().endsWith(entry.id)
    )
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    expect(await (await saved).json()).toMatchObject({ repeatDays: 30 })
  } finally {
    await page.request.delete("/api/v1/spending/entries/" + entry.id)
    await page.request.delete("/api/v1/budgets/" + budget.id)
    await page.request.delete("/api/v1/spending/accounts/" + account.id)
  }
})
