import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import {
  inBatches,
  iso,
  replay,
  ringHugs,
  signInSeen,
  writer,
} from "./tour-ledger"

/*
 * The step about a payer on a screen with room for one figure rather than
 * the whole row beside their name. Their money sits in one of two: what is
 * waiting to be requested, and what has been requested and is still owed.
 * The step marks the figure it is actually in — a window cut around a zero
 * says nothing about a payer who is owed a month of charges.
 */

test.describe.configure({ mode: "serial" })

/** Requests, each one its own, so this payer is the walk's own choice. */
const CLAIMS = 6

type Seed = {
  partyName: string
  partyId: string
  serviceId: string
  paymentIds: string[]
  claimIds: string[]
}

/**
 * A payer who covers a subscription and has been asked for every charge of
 * it: nothing of theirs is waiting to be requested, and all of it is owed.
 */
async function seed(page: Page): Promise<Seed> {
  const { post } = writer(page)
  const service = await post<{ id: string }>("/services", {
    name: "Compact Archive",
    category: "cloud",
  })
  const plan = await post<{ id: string }>("/plans", {
    serviceId: service.id,
    name: "Compact Plus",
    rank: 1,
  })
  const account = await post<{ id: string }>("/accounts", {
    serviceId: service.id,
    label: "compact@example.test",
    intervalUnit: "month",
    intervalCount: 1,
  })
  const partyName = "Compact Payer"
  const party = await post<{ id: string }>("/parties", { name: partyName })
  const paymentIds: string[] = []
  await inBatches(CLAIMS, async (i) => {
    const payment = await post<{ id: string }>("/payments", {
      accountId: account.id,
      planId: plan.id,
      kind: "subscription",
      paidOn: iso(3 + i * 30),
      amountMinor: 2500,
      currency: "USD",
      reimburseById: party.id,
    })
    paymentIds.push(payment.id)
  })
  // Asked for one by one, so each request stands open on its own.
  const claimIds: string[] = []
  for (const id of paymentIds) {
    const claim = await post<{ id: string }>("/claims", {
      partyId: party.id,
      paymentIds: [id],
      currency: "USD",
      requestedOn: iso(1),
    })
    claimIds.push(claim.id)
  }
  return {
    partyName,
    partyId: party.id,
    serviceId: service.id,
    paymentIds,
    claimIds,
  }
}

async function unseed(page: Page, made: Seed) {
  const { drop, dropPayments } = writer(page)
  // In the order the ledger allows: the requests, then what they ask for.
  for (const id of made.claimIds) await drop(`/claims/${id}`)
  await dropPayments(made.paymentIds)
  await drop(`/services/${made.serviceId}`)
  await drop(`/parties/${made.partyId}`)
}

/** Walks to the step about the payer, however many steps come before it. */
async function walkToMoney(page: Page) {
  const owed = page.getByRole("dialog", { name: "What is still to come back" })
  for (let step = 0; step < 8; step++) {
    if (await owed.isVisible()) return
    await page.getByRole("button", { name: /^Open / }).click()
    await expect(page.getByRole("dialog")).toBeVisible()
  }
  await expect(owed).toBeVisible()
}

let made: Seed

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signInSeen(page)
  made = await seed(page)
  await page.close()
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signIn(page)
  await unseed(page, made)
  await page.close()
})

test("marks the figure a payer's money is in, not the empty one", async ({
  page,
}) => {
  // A small phone held sideways: room for a card to be read in and little
  // else, so the step works its way down from the whole row beside the
  // payer's name to the one figure it is really about.
  await page.setViewportSize({ width: 568, height: 320 })
  await signInSeen(page)
  await replay(page)
  await walkToMoney(page)
  await expect(page).toHaveURL("/money")

  // This payer is the walk's own: everything of theirs has been requested.
  const block = page.locator('[data-tour="money-owed"]')
  await expect(block).toHaveCount(1)
  await expect(block).toContainText(made.partyName)
  const unclaimed = page.locator('[data-tour="money-to-request"]')
  await expect(unclaimed).toContainText("$0")

  // So the step marks what is owed, which is where their money is, and
  // never the zero beside it.
  const amount = page.locator('[data-tour="money-owed-amount"]')
  await expect(amount).toContainText("$150")
  await ringHugs(page, amount)
  await expect(amount).toBeInViewport()
  await page.getByRole("button", { name: "Finish tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})
