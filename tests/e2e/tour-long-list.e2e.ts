import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import {
  inBatches,
  iso,
  replay,
  ringHugs,
  seedWalk,
  signInSeen,
  unseedWalk,
  writer,
  type Walk,
} from "./tour-ledger"

/*
 * The step that drills into one subscription, on a ledger whose
 * Subscriptions page is too long to render whole. The row it points at is
 * far down a list that keeps only its window in the DOM, so the page both
 * keeps that row and opens on it: a step can never point at a row the
 * browser threw away.
 */

test.describe.configure({ mode: "serial" })

/** Running subscriptions that cost more, so they sort above the walk's own. */
const ABOVE = 20
/** Accounts nobody has paid for, enough to push the list past 200 rows. */
const SHELVED = 180

type Crowd = { serviceIds: string[]; paymentIds: string[] }

async function crowd(page: Page): Promise<Crowd> {
  const { post } = writer(page)
  const serviceIds: string[] = []
  const paymentIds: string[] = []
  await inBatches(ABOVE, async (i) => {
    const service = await post<{ id: string }>("/services", {
      name: `Crowd ${String(i).padStart(2, "0")}`,
      category: "cloud",
    })
    serviceIds.push(service.id)
    const account = await post<{ id: string }>("/accounts", {
      serviceId: service.id,
      label: `crowd-${i}@example.test`,
      intervalUnit: "month",
      intervalCount: 1,
    })
    const payment = await post<{ id: string }>("/payments", {
      accountId: account.id,
      kind: "subscription",
      paidOn: iso(4),
      amountMinor: 90_000,
      currency: "USD",
    })
    paymentIds.push(payment.id)
  })
  // One service holding rows and nothing else: its accounts have no
  // payments, so the page shows them all and the list runs long.
  const shelf = await post<{ id: string }>("/services", {
    name: "Crowd Shelf",
    category: "cloud",
  })
  serviceIds.push(shelf.id)
  await inBatches(SHELVED, (i) =>
    post("/accounts", {
      serviceId: shelf.id,
      label: `shelf-${String(i).padStart(3, "0")}@example.test`,
      intervalUnit: "month",
      intervalCount: 1,
    })
  )
  return { serviceIds, paymentIds }
}

let made: Walk
let filled: Crowd

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signInSeen(page)
  made = await seedWalk(page)
  filled = await crowd(page)
  await page.close()
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signIn(page)
  const { drop, dropPayments } = writer(page)
  await dropPayments(filled.paymentIds)
  for (const id of filled.serviceIds) await drop(`/services/${id}`)
  await unseedWalk(page, made)
  await page.close()
})

test("opens on the row it points at in a list too long to render whole", async ({
  page,
}) => {
  await signInSeen(page)
  await replay(page)
  await page.getByRole("button", { name: "Open Spending" }).click()
  await expect(
    page.getByRole("dialog", { name: "What the spending total counts" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Open Subscriptions" }).click()
  const subs = page.getByRole("dialog", {
    name: "One subscription, month by month",
  })
  await expect(subs).toBeVisible()
  await expect(page).toHaveURL("/subscriptions")

  // The list keeps only its window: far fewer rows are in the DOM than the
  // ledger holds, so the row the step is about is one it could have thrown
  // away.
  const rendered = page.locator("#main-content [data-index]")
  await expect(rendered.first()).toBeVisible()
  expect(await rendered.count()).toBeLessThan(ABOVE + SHELVED)

  // Exactly one row carries the step's anchor, it is the walk's own
  // subscription, and the page has opened on it rather than leaving it
  // somewhere below the fold.
  const row = page.locator('[data-tour="subs-live"]')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(made.label)
  await expect(row).toBeInViewport()
  await ringHugs(page, row)

  // And the step after it opens that same record's service.
  await subs.getByRole("button", { name: /^Open / }).click()
  await expect(
    page.getByRole("dialog", { name: "When the next charge falls" })
  ).toBeVisible()
  await expect(page.locator("#main-content h1")).toHaveText(made.serviceName)
})
