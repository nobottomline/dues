import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import { skipTour } from "./people"

// Upgrading a subscription mid-cycle trims the old period, adds the new
// plan's renewal alone and optionally records a pending prorated refund.

test("changes plan mid-cycle with a pending prorated refund", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const name = `Upgrade ${Date.now().toString(36)}`
  let serviceId: string | null = null
  try {
    const svc = (await (
      await page.request.post("/api/v1/services", { data: { name } })
    ).json()) as { id: string }
    serviceId = svc.id
    const pro = (await (
      await page.request.post("/api/v1/plans", {
        data: { serviceId, name: "Pro", rank: 10 },
      })
    ).json()) as { id: string }
    const acc = (await (
      await page.request.post("/api/v1/accounts", {
        data: { serviceId, label: "Main", renewal: "auto" },
      })
    ).json()) as { id: string }
    const today = new Date().toISOString().slice(0, 10)
    const start = new Date(Date.parse(today) - 14 * 86_400_000)
      .toISOString()
      .slice(0, 10)
    const end = new Date(Date.parse(start) + 30 * 86_400_000)
      .toISOString()
      .slice(0, 10)
    await page.request.post("/api/v1/payments", {
      data: {
        accountId: acc.id,
        planId: pro.id,
        kind: "subscription",
        paidOn: start,
        periodStart: start,
        periodEnd: end,
        amountMinor: 2000,
        currency: "USD",
      },
    })

    await page.goto(`/services/${serviceId}`)
    await expect(page.locator("main").getByText("$20").first()).toBeVisible()

    // Open Change plan from the account's action menu.
    await page
      .locator("li")
      .filter({ hasText: "Main" })
      .getByRole("button", { name: "More actions" })
      .click()
    await page.getByRole("menuitem", { name: "Change plan" }).click()

    const dialog = page.getByRole("dialog", { name: "Change plan" })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(/Replacing Pro/)).toBeVisible()

    // Create Ultra plan and enter its $200 price.
    await dialog.locator("#pf-plan").click()
    await page.keyboard.type("Ultra")
    await page.keyboard.press("Enter")
    await dialog.locator("#pf-amount").fill("200")

    // Record a $10 pending prorated refund in the same step.
    await dialog
      .getByRole("switch", { name: "Prorated refund for the old plan" })
      .click()
    await dialog.locator("#pf-refund-amount").fill("10")

    await dialog.getByRole("button", { name: "Change plan" }).click()
    await expect(dialog).toHaveCount(0)

    // Monthly run-rate is $200 (not $220!), and Spent is $220 while refund is pending.
    await expect(
      page.locator("main").getByText("Monthly run-rate")
    ).toBeVisible()
    await expect(page.locator("main").getByText("$200").first()).toBeVisible()
    await expect(page.locator("main").getByText("$220").first()).toBeVisible()

    // Payments page shows the pending refund alongside Ultra.
    await page.goto(`/payments?service=${serviceId}`)
    await expect(page.locator("main").getByText("Refund")).toBeVisible()
    await expect(page.locator("main").getByText("Pending")).toBeVisible()
  } finally {
    if (serviceId) {
      const list = (await (
        await page.request.get(`/api/v1/payments?service=${serviceId}`)
      ).json()) as { items: { id: string }[] }
      for (const p of list.items)
        await page.request.delete(`/api/v1/payments/${p.id}`)
      const catalog = (await (
        await page.request.get("/api/v1/catalog")
      ).json()) as {
        accounts: { id: string; serviceId: string }[]
        plans: { id: string; serviceId: string }[]
      }
      for (const a of catalog.accounts.filter((x) => x.serviceId === serviceId))
        await page.request.delete(`/api/v1/accounts/${a.id}`)
      for (const p of catalog.plans.filter((x) => x.serviceId === serviceId))
        await page.request.delete(`/api/v1/plans/${p.id}`)
      await page.request.delete(`/api/v1/services/${serviceId}`)
    }
  }
})
