import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import { skipTour } from "./people"

// A prepaid service: topping up the balance counts as spending, buying a
// subscription from that balance buys its period and shows the remaining
// balance on the service and subscriptions pages.

test("records a balance-paid subscription, shows the balance and renews from it", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const name = `Prepaid ${Date.now().toString(36)}`
  let serviceId: string | null = null
  try {
    // 1. Create a service, account and top-up via API so the test starts clean.
    const svc = (await (
      await page.request.post("/api/v1/services", { data: { name } })
    ).json()) as { id: string }
    serviceId = svc.id
    const acc = (await (
      await page.request.post("/api/v1/accounts", {
        data: { serviceId, label: "Main", renewal: "manual" },
      })
    ).json()) as { id: string }
    const today = new Date().toISOString().slice(0, 10)
    await page.request.post("/api/v1/payments", {
      data: {
        accountId: acc.id,
        kind: "top_up",
        paidOn: today,
        amountMinor: 200,
        currency: "USD",
      },
    })

    // 2. Open the service page and add a subscription paid from the balance.
    await page.goto(`/services/${serviceId}`)
    await expect(page.getByText(/Balance\s+\$2\b/)).toBeVisible()

    await page
      .locator("main")
      .getByRole("button", { name: "Add payment" })
      .click()
    const balanceSwitch = page.getByRole("switch", {
      name: "Paid from service balance",
    })
    await expect(balanceSwitch).toBeVisible()
    // Card picker is visible before toggling, hidden once paid from balance.
    await expect(page.locator("#pf-method")).toBeVisible()
    await balanceSwitch.click()
    await expect(page.locator("#pf-method")).toHaveCount(0)

    await page.locator("#pf-amount").fill("1.50")
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Add payment" })
      .click()
    await expect(page.getByRole("dialog")).toHaveCount(0)

    // Balance drops to $0.50 on the service page.
    await expect(page.getByText("$0.50")).toBeVisible()

    // 3. Subscriptions page shows the remaining balance too.
    await page.goto("/subscriptions")
    await expect(page.locator("main").getByText(name)).toBeVisible()
    await expect(page.locator("main").getByText("$0.50")).toBeVisible()

    // 4. Payments page shows the "From balance" badge and renewing prefills it.
    await page.goto(`/payments?service=${serviceId}`)
    await expect(page.getByText("From balance")).toBeVisible()

    // Open the renewal dialog from the service page and verify fromBalance stays on.
    await page.goto(`/services/${serviceId}`)
    await page
      .locator("li")
      .filter({ hasText: "Main" })
      .getByRole("button", { name: "More actions" })
      .click()
    await page.getByRole("menuitem", { name: "Renew" }).click()
    await expect(balanceSwitch).toHaveAttribute("aria-checked", "true")
    await expect(page.locator("#pf-method")).toHaveCount(0)
    await page.keyboard.press("Escape")
  } finally {
    if (serviceId) {
      const list = (await (
        await page.request.get(`/api/v1/payments?service=${serviceId}`)
      ).json()) as { items: { id: string }[] }
      for (const p of list.items)
        await page.request.delete(`/api/v1/payments/${p.id}`)
      const catalog = (await (
        await page.request.get("/api/v1/catalog")
      ).json()) as { accounts: { id: string; serviceId: string }[] }
      for (const a of catalog.accounts.filter((x) => x.serviceId === serviceId))
        await page.request.delete(`/api/v1/accounts/${a.id}`)
      await page.request.delete(`/api/v1/services/${serviceId}`)
    }
  }
})
