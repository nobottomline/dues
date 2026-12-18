import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import {
  replay,
  ringHugs,
  seedWalk,
  signInSeen,
  unseedWalk,
  type Walk,
} from "./tour-ledger"

/*
 * A walk that cannot get to where it was going: the page of a step loads
 * but fails to load the thing the step is about, or the person steps out
 * with the browser's own back while the walk is still being planned. The
 * app is held out of reach for as long as the walk stands over it, so
 * whenever the walk cannot go on it has to hand the app back rather than
 * leave a card standing between the person and the page's own way out.
 * Nothing it gives up on is marked as taken: the offer stands next time.
 */

test.describe.configure({ mode: "serial" })

/** Long enough that the planning is the thing under test, not a frame. */
const SLOW_MS = 4000

/** The Spending page's own figures, failing. Its catalog still answers, so
 * the walk is planned with the Spending step in it, as on a good day. */
const breakSpending = (page: Page) =>
  page.route(
    (url) => url.pathname === "/api/v1/spending",
    (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: '{"error":"spending is unavailable"}',
      })
  )

/** The ledger the walk is planned from, held back while it is planned. */
const slowPlan = (page: Page) =>
  page.route("**/api/v1/money", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, SLOW_MS))
    await route.continue()
  })

/**
 * Takes the section a step was laid out around out of the page, as the page
 * itself does when a background read comes back with an error in its place
 * or redraws that part of it. React puts nothing back until that part of
 * the page renders again, so the step is left pointing at a section the
 * browser no longer holds. Gives back a way to put it there again.
 */
async function dropSection(page: Page, anchor: string) {
  await page.evaluate((name) => {
    const el = document.querySelector<HTMLElement>(`[data-tour="${name}"]`)
    if (!el) throw new Error(`no section marked ${name}`)
    const parent = el.parentElement!
    const after = el.nextElementSibling
    Object.assign(window as never, { dropped: { el, parent, after } })
    el.remove()
  }, anchor)
}

const putSectionBack = (page: Page) =>
  page.evaluate(() => {
    const kept = (
      window as unknown as {
        dropped: { el: HTMLElement; parent: Element; after: Element | null }
      }
    ).dropped
    kept.parent.insertBefore(kept.el, kept.after)
  })

/** Whether the app behind the walk is back in the person's hands. */
async function handedBack(page: Page) {
  await expect(page.locator("[data-tour-glass]")).toHaveCount(0)
  await expect(page.locator("[data-page-held]")).toHaveCount(0)
  await expect(page.locator("#root")).not.toHaveAttribute("aria-hidden", "true")
}

let made: Walk
/** Every save of "the tour is behind them", so none is counted that is not. */
let marked: string[] = []

test.beforeEach(async ({ page }) => {
  marked = []
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      new URL(request.url()).pathname === "/api/v1/me/tour"
    )
      marked.push(request.url())
  })
})

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signInSeen(page)
  made = await seedWalk(page)
  await page.close()
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signIn(page)
  await unseedWalk(page, made)
  await page.close()
})

test("hands the app back when a step's page cannot load what it is about", async ({
  page,
}) => {
  await signInSeen(page)
  await breakSpending(page)
  await replay(page)
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Open Spending" }).click()

  // The page is here and settled, with an error where the step's section
  // should be. The walk waits for it, then gives the app back.
  await expect(page).toHaveURL("/spending")
  await expect(page.locator("[data-tour-glass]")).toHaveCount(0, {
    timeout: 10_000,
  })
  await handedBack(page)
  // Said once, with a way to take the walk again.
  const toast = page.locator("[data-sonner-toast]")
  await expect(toast).toContainText("Something went wrong")
  await expect(toast.getByRole("button", { name: "Retry" })).toBeVisible()

  // And the page's own way out is a press away, which it is not while the
  // app is held: the step's section appears once the figures load.
  await page.unrouteAll({ behavior: "ignoreErrors" })
  await page
    .locator("#main-content")
    .getByRole("button", { name: "Retry" })
    .click()
  await expect(page.locator('[data-tour="spending-total"]')).toBeVisible()
  // Nothing was marked as taken: the offer stands on the next visit.
  expect(marked).toEqual([])
})

test("does not step past a section that never arrived", async ({ page }) => {
  await signInSeen(page)
  await breakSpending(page)
  await replay(page)
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Open Spending" }).click()
  await expect(page).toHaveURL("/spending")
  // The card is not on screen while the step waits for its section, and
  // the keys that move through the walk say nothing: a step pressed past
  // here would take the person to the next step's page unread.
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")

  await expect(page.locator("[data-tour-glass]")).toHaveCount(0, {
    timeout: 10_000,
  })
  await handedBack(page)
  // Still the page the step was about, not the one two steps on.
  await expect(page).toHaveURL("/spending")
  expect(marked).toEqual([])
})

test("lets Escape out while a step waits for its section", async ({ page }) => {
  await signInSeen(page)
  await breakSpending(page)
  await replay(page)
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Open Spending" }).click()
  await expect(page).toHaveURL("/spending")
  await expect(page.getByRole("dialog")).toHaveCount(0)

  await page.keyboard.press("Escape")
  await handedBack(page)
  // Their own way out puts the page they started from back.
  await expect(page).toHaveURL(/\/settings/)
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("lets go when the browser's back is used while the walk is planned", async ({
  page,
}) => {
  await signInSeen(page)
  await slowPlan(page)
  // Settings reached through the app itself, as a person reaches it, so
  // back is a step inside the same page rather than a fresh load of it.
  await page.goto("/money")
  await page.getByRole("link", { name: "Settings" }).click()
  await expect(page).toHaveURL(/\/settings/)
  await page.getByRole("button", { name: "Show the tour" }).click()
  // The app dims at once, before the walk has a single step to show.
  await expect(page.locator("[data-page-held]")).toHaveCount(1)
  await expect(page.getByRole("dialog")).toHaveCount(0)

  await page.goBack()
  await expect(page).toHaveURL("/money")
  await handedBack(page)
  await expect(page.locator("#main-content")).toBeVisible()
  // The walk does not land on top of them when its plan finally arrives.
  await page.waitForTimeout(SLOW_MS + 1000)
  await expect(page).toHaveURL("/money")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(marked).toEqual([])
})

test("keeps the app's own shortcuts quiet while the walk is planned", async ({
  page,
}) => {
  await signInSeen(page)
  await slowPlan(page)
  await replay(page)
  await expect(page.locator("[data-page-held]")).toHaveCount(1)

  // N opens the payment form and ⌘K opens search; behind the dim neither
  // reaches the app, so nothing stands over a walk still on its way.
  await page.keyboard.press("n")
  await page.keyboard.press("ControlOrMeta+k")
  await page.waitForTimeout(500)
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  await expect(page.locator("[cmdk-root]")).toHaveCount(0)

  // And the walk arrives into an app with nothing else open over it.
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible({ timeout: SLOW_MS + 10_000 })
  await expect(page.locator('[role="dialog"]')).toHaveCount(1)
  await expect(page.locator("[cmdk-root]")).toHaveCount(0)
})

test("takes a section back up when it comes again under the step", async ({
  page,
}) => {
  await signInSeen(page)
  await replay(page)
  const card = page.getByRole("dialog", { name: "What this month counts" })
  await expect(card).toBeVisible()
  const ring = page.locator("[data-tour-ring]")
  await expect(ring).toBeVisible()

  // The month's figure goes out from under the step. Nothing is marked
  // meanwhile — a window left standing would mark a part of the page that
  // is no longer there — and the walk does not step on: an arrow here
  // would take the person to the next step's page over a step they never
  // got to read.
  await dropSection(page, "overview-month")
  await expect(ring).toBeHidden()
  await expect(page.locator('[role="dialog"]')).toBeHidden({ timeout: 800 })
  await page.keyboard.press("ArrowRight")
  await expect(page).toHaveURL("/")

  // It comes back within the wait, and the step takes it up again rather
  // than giving the walk up.
  await putSectionBack(page)
  await expect(card).toBeVisible()
  await expect(ring).toBeVisible()
  await ringHugs(page, page.locator('[data-tour="overview-month"]'))
  // And the walk goes on from there, as it would have all along.
  await page.getByRole("button", { name: "Open Spending" }).click()
  await expect(
    page.getByRole("dialog", { name: "What the spending total counts" })
  ).toBeVisible()
  await expect(page).toHaveURL("/spending")
  await page.getByRole("button", { name: "Close the tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("hands the app back when a section goes for good under the step", async ({
  page,
}) => {
  await signInSeen(page)
  await replay(page)
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  await dropSection(page, "overview-month")

  // Nothing comes back, so rather than stand a card over an app nobody can
  // reach, the walk hands the app over and says so, with a way to take it
  // again. Nothing is marked as taken: the offer stands on the next visit.
  await expect(page.locator("[data-tour-glass]")).toHaveCount(0, {
    timeout: 10_000,
  })
  await handedBack(page)
  const toast = page.locator("[data-sonner-toast]")
  await expect(toast).toContainText("Something went wrong")
  await expect(toast.getByRole("button", { name: "Retry" })).toBeVisible()
  expect(marked).toEqual([])
})
