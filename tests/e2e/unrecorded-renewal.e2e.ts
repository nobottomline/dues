import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import { skipTour } from "./people"

// A subscription ran out, the bank charged for the next month and nobody
// recorded it: the charge waits with a one-step way to record it, instead of
// counting as everyday spending. Invented service and amounts.

const DAY = 86_400_000
const iso = (at: number) => new Date(at).toISOString().slice(0, 10)

test("records a renewal straight from the bank's charge", async ({ page }) => {
  await skipTour(page)
  await signIn(page)
  const stamp = Date.now().toString(36)
  const now = Date.now()
  const post = async (path: string, data: object) => {
    const r = await page.request.post(`/api/v1${path}`, { data })
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true)
    return (await r.json()) as { id: string; accountId: string }
  }
  const card = await post("/spending/accounts", {
    name: `Bank ${stamp}`,
    kind: "card",
    currency: "RUB",
  })
  // One budget for each kind of charge: the renewal moves from the question
  // to the second, whatever budgets other tests left in the ledger.
  for (const scope of ["everyday", "subscriptions"])
    await post("/budgets", {
      name: `${scope} ${stamp}`,
      scope,
      currencies: ["RUB"],
      currency: "RUB",
      amountMinor: 2_000_000,
      fromMonth: iso(now).slice(0, 7),
    })
  // Ran out today.
  await post("/payments/compose", {
    service: { name: `Studio ${stamp}` },
    payment: {
      kind: "subscription",
      paidOn: iso(now - 30 * DAY),
      periodStart: iso(now - 30 * DAY),
      periodEnd: iso(now),
      amountMinor: 1_050_000,
      currency: "RUB",
    },
  })
  const [y, m, d] = iso(now).split("-")
  const data = Buffer.from(
    `Дата;Сумма;MCC;Описание\n${d}.${m}.${y};-18500,00;5816;RESELLER ${stamp}`
  ).toString("base64")
  const preview = (await (
    await page.request.post("/api/v1/spending/import/preview", {
      data: { fileName: "s.csv", data },
    })
  ).json()) as { groups: { key: string }[] }
  await post("/spending/import", {
    fileName: "s.csv",
    data,
    assign: { [preview.groups[0].key]: card.id },
  })

  await page.goto("/spending")
  await page.getByRole("button", { name: /counts? toward no budget/ }).click()
  const row = page
    .getByRole("listitem")
    .filter({ hasText: `Looks like a renewal of Studio ${stamp}` })
  await expect(row).toContainText(`RESELLER ${stamp}`)
  await expect(row.getByRole("combobox")).toContainText("no budget")

  await row.getByRole("button", { name: "Record renewal" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByLabel("Amount").first()).toHaveValue("18500")
  await dialog.getByRole("button", { name: "Add payment" }).click()
  await expect(dialog).toBeHidden()

  // Matched to the bank's line: nothing is left to place.
  await expect(
    page.getByText(`Looks like a renewal of Studio ${stamp}`)
  ).toHaveCount(0)
  const view = (await (await page.request.get("/api/v1/spending")).json()) as {
    budgets: { outside: { title: string }[] }
  }
  expect(view.budgets.outside.filter((o) => o.title.includes(stamp))).toEqual(
    []
  )
})
