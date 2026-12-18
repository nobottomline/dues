import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import { skipTour } from "./people"

// A top-up the service credited less than the card paid: a rouble card, a
// $12.92 price and $10 on the balance. Editing it keeps the credit and the
// balance follows what was typed. Invented service and amounts.

test("keeps what a top-up credited through an edit", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const name = `Credits ${Date.now().toString(36)}`
  const cardLabel = `Rouble ${Date.now().toString(36)}`
  let serviceId: string | null = null
  let cardId: string | null = null
  try {
    cardId = (
      (await (
        await page.request.post("/api/v1/methods", {
          data: { label: cardLabel, kind: "card", currency: "RUB" },
        })
      ).json()) as { id: string }
    ).id
    const today = new Date().toISOString().slice(0, 10)
    const topUp = (await (
      await page.request.post("/api/v1/payments/compose", {
        data: {
          service: { name },
          payment: {
            kind: "top_up",
            paidOn: today,
            amountMinor: 100_000,
            currency: "RUB",
            faceAmountMinor: 1292,
            faceCurrency: "USD",
            creditAmountMinor: 1000,
            creditCurrency: "USD",
            methodId: cardId,
          },
        },
      })
    ).json()) as { id: string; accountId: string }
    const catalog = (await (
      await page.request.get("/api/v1/catalog")
    ).json()) as { accounts: { id: string; serviceId: string }[] }
    serviceId = catalog.accounts.find(
      (a) => a.id === topUp.accountId
    )!.serviceId

    // The edit opens with the credit and what the service kept.
    await page.goto(`/payments?service=${serviceId}`)
    await page.locator("main").getByText(cardLabel).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.locator("#pf-credit")).toHaveValue("10")
    await expect(dialog.getByText("$2.92 not credited")).toBeVisible()

    // Clearing it shows what would be credited, typing less tells the rest.
    await dialog.locator("#pf-credit").fill("")
    await expect(dialog.getByText(/not credited/)).toHaveCount(0)
    await expect(dialog.locator("#pf-credit")).toHaveAttribute(
      "placeholder",
      "12.92"
    )
    await dialog.locator("#pf-credit").fill("9.5")
    await expect(dialog.getByText("$3.42 not credited")).toBeVisible()

    // A note changed, the credit saved as typed.
    await dialog.locator("#pf-note").fill("receipt checked")
    await dialog.getByRole("button", { name: "Save" }).click()
    await expect(dialog).toHaveCount(0)
    const saved = (
      (await (
        await page.request.get(`/api/v1/payments?service=${serviceId}`)
      ).json()) as { items: Record<string, unknown>[] }
    ).items.find((p) => p.id === topUp.id)
    expect(saved).toMatchObject({
      amountMinor: 100_000,
      faceAmountMinor: 1292,
      creditAmountMinor: 950,
      creditCurrency: "USD",
    })

    // The service's balance holds what was credited.
    await page.goto(`/services/${serviceId}`)
    await expect(page.getByText(/Balance\s+\$9\.50/)).toBeVisible()
  } finally {
    if (serviceId) {
      const list = (await (
        await page.request.get(`/api/v1/payments?service=${serviceId}`)
      ).json()) as { items: { id: string }[] }
      await page.request.post("/api/v1/payments/bulk-delete", {
        data: { ids: list.items.map((p) => p.id) },
      })
      const catalog = (await (
        await page.request.get("/api/v1/catalog")
      ).json()) as { accounts: { id: string; serviceId: string }[] }
      for (const a of catalog.accounts.filter((x) => x.serviceId === serviceId))
        await page.request.delete(`/api/v1/accounts/${a.id}`)
      await page.request.delete(`/api/v1/services/${serviceId}`)
    }
    if (cardId) await page.request.delete(`/api/v1/methods/${cardId}`)
  }
})
