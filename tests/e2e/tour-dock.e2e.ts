import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import {
  framed,
  holds,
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
 * The step that drills into one subscription on a phone, where the card
 * docks at the foot of the screen and the row it is about has to stay in
 * the room above it.
 *
 * The row is the last running one on the page, so the page has almost
 * nothing below it to scroll into: lifting the row clear of a docked card
 * needs more room at the foot than the page itself holds. The walk is the
 * only thing that can make that room, and a step that does not ends with
 * its card over the very row it points at.
 */

test.describe.configure({ mode: "serial" })

/** Running subscriptions that cost more, so they sort above the walk's own. */
const ABOVE = 3

async function above(page: Page) {
  const { post } = writer(page)
  const serviceIds: string[] = []
  const paymentIds: string[] = []
  await inBatches(ABOVE, async (i) => {
    const service = await post<{ id: string }>("/services", {
      name: `Dock ${String(i).padStart(2, "0")}`,
      category: "cloud",
    })
    serviceIds.push(service.id)
    const account = await post<{ id: string }>("/accounts", {
      serviceId: service.id,
      label: `dock-${i}@example.test`,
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
  return { serviceIds, paymentIds }
}

/**
 * The window the step cuts is clear of the app's own navigation, which
 * stands over the foot of a phone's screen. A row half behind it is a row
 * the step is not really pointing at, and a card docked at the head of the
 * screen — unlike one at the foot — does not cover that navigation itself.
 */
async function clearOfTheBar(page: Page, where: string) {
  await expect(async () => {
    const over = await page.evaluate(() => {
      const ring = document
        .querySelector("[data-tour-ring]")!
        .getBoundingClientRect()
      const bar = [...document.querySelectorAll("nav")]
        .filter((el) => getComputedStyle(el).position === "fixed")
        .map((el) => el.getBoundingClientRect())
        .find((r) => r.height > 0 && r.bottom > window.innerHeight - 1)
      return bar ? ring.bottom - bar.top : -1
    })
    // A fraction of a pixel is rounding, not a row behind the bar.
    expect(over, where).toBeLessThan(0.6)
  }).toPass({ timeout: 3000 })
}

/**
 * Waits until the card and ring animations have finished and the page scroll
 * plus the card, ring and row geometry stay unchanged past the spotlight's
 * own scroll-rest window (6 frames).
 */
async function settled(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as {
      __tourDockSettle?: { last: string; still: number }
    }
    w.__tourDockSettle = { last: "", still: 0 }
  })
  await page.waitForFunction(
    () => {
      const w = window as unknown as {
        __tourDockSettle: { last: string; still: number }
      }
      const card = document.querySelector('[role="dialog"]')
      const ring = document.querySelector("[data-tour-ring]")
      const row = document.querySelector('[data-tour="subs-live"]')
      if (!card || !ring || !row) {
        w.__tourDockSettle = { last: "", still: 0 }
        return false
      }
      const done = [card, ring].every((el) =>
        el
          .getAnimations({ subtree: true })
          .every((a) => a.playState !== "running")
      )
      if (!done) {
        w.__tourDockSettle = { last: "", still: 0 }
        return false
      }
      const rect = (el: Element) => {
        const r = el.getBoundingClientRect()
        return `${r.x},${r.y},${r.width},${r.height}`
      }
      const now = `${window.scrollY}|${rect(card)}|${rect(ring)}|${rect(row)}`
      const state = w.__tourDockSettle
      state.still = now === state.last ? state.still + 1 : 0
      state.last = now
      return state.still >= 10
    },
    undefined,
    { polling: "raf", timeout: 10_000 }
  )
}

let made: Walk
let others: Awaited<ReturnType<typeof above>>

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signInSeen(page)
  made = await seedWalk(page)
  others = await above(page)
  await page.close()
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signIn(page)
  const { drop, dropPayments } = writer(page)
  await dropPayments(others.paymentIds)
  for (const id of others.serviceIds) await drop(`/services/${id}`)
  await unseedWalk(page, made)
  await page.close()
})

test("docks clear of a row at the very foot of the list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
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

  // The step is about the walk's own row, the last running one on the page.
  const row = page.locator('[data-tour="subs-live"]')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(made.label)
  await holds(page, "the Subscriptions step on a phone")
  await ringHugs(page, row)
  await clearOfTheBar(page, "the Subscriptions step on a phone")

  // The scroll that lifts the row is smooth, so it lands after the card is
  // placed: what the card leaves clear has to still be clear once the page
  // has stopped moving.
  await settled(page)
  expect(await framed(page), "once the page has stopped moving").toEqual({
    cardOffScreen: false,
    leadOffScreen: false,
    lit: true,
    overTheSection: false,
  })
  await ringHugs(page, row)
  await clearOfTheBar(page, "once the page has stopped moving")

  // A shorter phone leaves the card less room still, and the step is laid
  // out again where the screen ends up rather than where it started.
  await page.setViewportSize({ width: 360, height: 640 })
  await holds(page, "the same step on a shorter phone")
  await ringHugs(page, row)
  await clearOfTheBar(page, "the same step on a shorter phone")

  // And the step after it still opens that record's service.
  await subs.getByRole("button", { name: /^Open / }).click()
  await expect(
    page.getByRole("dialog", { name: "When the next charge falls" })
  ).toBeVisible()
  await expect(page.locator("#main-content h1")).toHaveText(made.serviceName)
})

test("keeps the timeline marked where the whole row leaves no card", async ({
  page,
}) => {
  // A phone under a page zoom: the row stacks the account's name, its
  // status, its timeline and its cost one above the other, and 223×366 of
  // layout cannot hold all of that and a card worth reading at either end
  // of the screen. The step used to give up its window here and be said
  // over the app whole.
  await page.setViewportSize({ width: 390, height: 640 })
  await signInSeen(page)
  await replay(page)
  await page.evaluate(() => {
    document.documentElement.style.zoom = "1.75"
  })
  // The card is too narrow here for a button that names where it goes, so
  // the walk is stepped through by the button itself.
  const card = page.getByRole("dialog")
  await expect(card).toBeVisible()
  await card.getByRole("button").last().click()
  await expect(page).toHaveURL("/spending")
  await card.getByRole("button").last().click()
  await expect(page).toHaveURL("/subscriptions")
  await expect(
    page.getByRole("dialog", { name: "One subscription, month by month" })
  ).toBeVisible()

  // The step's own text is about the timeline — which plan ran, and for how
  // long — and the timeline it keeps belongs to the row the step is about.
  const row = page.locator('[data-tour="subs-live"]')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(made.label)
  const timeline = page.locator('[data-tour="subs-timeline"]')
  await expect(timeline).toHaveCount(1)
  await expect(row.locator('[data-tour="subs-timeline"]')).toHaveCount(1)

  // The window is cut, the card stands clear of it, and it hugs the
  // timeline rather than the row that does not fit.
  await holds(page, "the Subscriptions step on a zoomed phone")
  await ringHugs(page, timeline, 1.75)
  await clearOfTheBar(page, "the Subscriptions step on a zoomed phone")

  await page.getByRole("button", { name: "Close the tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})
