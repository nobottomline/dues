import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"

// Settings → API & agents: the menu of a token someone else made.
// Synthetic data only.

test("closes the confirmation after switching off someone else's token", async ({
  page,
}) => {
  await signIn(page, "/settings?section=api")
  const made = await page.request.post("/api/v1/tokens", {
    data: { name: "Colleague's agent", scopes: ["read"] },
    headers: { origin: new URL(page.url()).origin },
  })
  expect(made.ok()).toBe(true)
  const { id } = (await made.json()) as { id: string }
  // Shown as made by someone else: its menu offers only what anyone may do.
  await page.route("**/api/v1/tokens", async (route) => {
    if (route.request().method() !== "GET") return route.continue()
    const response = await route.fetch()
    const rows = (await response.json()) as { id: string; createdBy: string }[]
    await route.fulfill({
      response,
      json: rows.map((row) =>
        row.id === id ? { ...row, createdBy: "someone-else" } : row
      ),
    })
  })
  await page.reload()
  const row = page.getByRole("row").filter({ hasText: "Colleague's agent" })
  await row.getByRole("button", { name: /^Options for / }).click()
  const menu = page.getByRole("menu")
  await expect(menu.getByRole("menuitem")).toHaveText(["Disable", "Delete"])
  await menu.getByRole("menuitem", { name: "Disable" }).click()
  const confirm = page.getByRole("alertdialog", {
    name: "Disable “Colleague's agent”?",
  })
  await confirm.getByRole("button", { name: "Disable" }).click()
  await expect(confirm).toHaveCount(0)
  await expect(page.getByText("“Colleague's agent” disabled")).toBeVisible()
  await expect(row).toContainText("Disabled")
  // Only its maker may switch it back on.
  await row.getByRole("button", { name: /^Options for / }).click()
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
    "Delete",
  ])
  await page.keyboard.press("Escape")
  await page.request.delete(`/api/v1/tokens/${id}`, {
    headers: { origin: new URL(page.url()).origin },
  })
})
