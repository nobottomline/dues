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
 * A step whose page takes its time. A step is chosen before its page is
 * open, so until the page is here the step shows nothing of itself: the app
 * stays dimmed and whole, with no window cut and no card to read against the
 * screen before. And someone who steps out with the browser's own back while
 * a page is still on its way is let go, not pulled onto it.
 */

test.describe.configure({ mode: "serial" })

/** Long enough that the wait is the thing under test, not a frame. */
const SLOW_MS = 3000

/**
 * The Spending page's own lines, held back. Installed before the walk
 * starts, so the step's preloading waits on it too: otherwise the page is
 * already here by the time the person asks for it.
 */
async function holdBackSpending(page: Page) {
  await page.route("**/api/v1/spending/operations**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, SLOW_MS))
    await route.continue()
  })
}

let made: Walk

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

test("waits dimmed and whole while a step's page is on its way", async ({
  page,
}) => {
  await signInSeen(page)
  await holdBackSpending(page)
  await replay(page)
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Open Spending" }).click()

  // Nothing of the step is on screen while its page is on its way: no
  // window cut out of the glass, no hairline left over from the step
  // before, and no card to read against a screen it is not about. The app
  // behind it stays out of reach throughout.
  // Checked at once, with only a frame or two of slack: a window that is
  // cleared later, when the step finally gives up on its section, is the
  // very thing this guards against.
  const soon = { timeout: 800 }
  const glass = page.locator("[data-tour-glass]")
  await expect(glass).toBeVisible(soon)
  await expect(glass).toHaveCSS("clip-path", "none", soon)
  await expect(page.locator("[data-tour-ring]")).toBeHidden(soon)
  await expect(page.locator('[role="dialog"]')).toBeHidden(soon)
  await expect(page.locator("#root")).toHaveAttribute(
    "aria-hidden",
    "true",
    soon
  )

  // And once the page is here, the step is about that page.
  await expect(
    page.getByRole("dialog", { name: "What the spending total counts" })
  ).toBeVisible({ timeout: SLOW_MS + 10_000 })
  await expect(page).toHaveURL("/spending")
  await ringHugs(page, page.locator('[data-tour="spending-total"]'))
  // The window is cut again for the step that did arrive.
  await expect(glass).not.toHaveCSS("clip-path", "none")
})

test("lets go when the browser's back is used before a page arrives", async ({
  page,
}) => {
  await signInSeen(page)
  // The page to land back on: the walk leaves no entry of its own, so back
  // goes past Settings to whatever was open before it.
  await page.goto("/money")
  await holdBackSpending(page)
  await replay(page)
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  await page.getByRole("button", { name: "Open Spending" }).click()
  await expect(page.locator("[data-tour-ring]")).toBeHidden({ timeout: 800 })

  // Their own step out, before the step's page is even here: the walk ends
  // where they land and hands the app back to them.
  await page.goBack()
  await expect(page).toHaveURL("/money")
  await expect(page.locator("[data-tour-glass]")).toHaveCount(0)
  await expect(page.locator("#root")).not.toHaveAttribute("aria-hidden", "true")
  await expect(page.locator("#main-content")).toBeVisible()
  // The page that was on its way does not land on top of them afterwards.
  await page.waitForTimeout(SLOW_MS)
  await expect(page).toHaveURL("/money")
  await expect(page.getByRole("dialog")).toHaveCount(0)
})
