import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import {
  replay,
  seedWalk,
  signInSeen,
  unseedWalk,
  type Walk,
} from "./tour-ledger"

/*
 * A step once the person takes the page into their own hands: scrolling
 * while the step is still bringing its section into view, or scrolling the
 * section away under the app bar. The card and its arrow stay with the
 * section, and the clear window around it never opens onto the bar.
 */

test.describe.configure({ mode: "serial" })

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

/** Waits for the page to stop scrolling, and says where it stopped. */
async function settled(page: Page) {
  let at = -1
  await expect(async () => {
    const y = await page.evaluate(() => window.scrollY)
    const moved = y !== at
    at = y
    expect(moved).toBe(false)
  }).toPass({ intervals: [250], timeout: 3000 })
  return at
}

/**
 * The person scrolling the page: a wheel, then the page moving by as much.
 * Sent as such rather than through the mouse: a synthetic wheel over the
 * walk's glass does not reach the page in headless Chromium.
 */
async function scrollAsPerson(page: Page, dy: number) {
  await page.evaluate((by) => {
    window.dispatchEvent(new WheelEvent("wheel", { deltaY: by }))
    window.scrollBy({ top: by, behavior: "instant" })
  }, dy)
}

/** Where the card, its arrow, the window and the app bar stand. */
function layout(page: Page) {
  return page.evaluate(() => {
    const rect = (el: Element | null) => {
      if (!el || getComputedStyle(el).display === "none") return null
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom }
    }
    const card = document.querySelector('[aria-labelledby="tour-step-title"]')
    return {
      card: rect(card),
      arrow: rect(card?.querySelector("[data-tour-tip]") ?? null),
      side: (card?.querySelector("[data-tour-tip]") as SVGElement | null)
        ?.dataset.side,
      ring: rect(document.querySelector("[data-tour-ring]")),
      bar: rect(document.querySelector("header")),
    }
  })
}

/**
 * The arrow stands on a straight run of the card's edge, clear of its
 * rounded corners, overlapping the edge so no seam shows across its base,
 * and its tip meets the window it points at.
 */
async function pointsAtWindow(page: Page, where: string, want = "bottom") {
  await expect(async () => {
    const { card, arrow, side, ring } = await layout(page)
    // Beside its section, not docked away from it.
    expect(card, `${where}: the card`).not.toBeNull()
    expect(ring, `${where}: the window`).not.toBeNull()
    expect(arrow, `${where}: the arrow`).not.toBeNull()
    expect(side, where).toBe(want)
    const c = card!
    const a = arrow!
    const r = ring!
    // The card's rounded corner (`rounded-2xl`).
    const corner = 16
    const [lead, tail] =
      side === "top" || side === "bottom"
        ? [a.x - c.x, c.right - a.right]
        : [a.y - c.y, c.bottom - a.bottom]
    expect(lead, `${where}: clear of one corner`).toBeGreaterThanOrEqual(corner)
    expect(tail, `${where}: clear of the other`).toBeGreaterThanOrEqual(corner)
    // Across the card's edge rather than meeting it end to end.
    const overlap =
      side === "bottom"
        ? a.bottom - c.y
        : side === "top"
          ? c.bottom - a.y
          : side === "right"
            ? a.right - c.x
            : c.right - a.x
    expect(overlap, `${where}: arrow over the card's edge`).toBeGreaterThan(0)
    // The tip reaches the window: the gap between them is the step's own.
    const gap =
      side === "bottom"
        ? a.y - r.bottom
        : side === "top"
          ? r.y - a.bottom
          : side === "right"
            ? a.x - r.right
            : r.x - a.right
    expect(Math.abs(gap - 2), `${where}: tip meets the window`).toBeLessThan(4)
  }).toPass({ timeout: 5000 })
}

test("keeps the card with its section when the person stops the step's scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 560 })
  await signInSeen(page)
  await replay(page, "/settings")
  const card = page.getByRole("dialog", { name: "What this month counts" })
  await expect(card).toBeVisible()
  await pointsAtWindow(page, "settled")

  // The page carried down without the person: the step brings its section
  // back, smoothly. Halfway there the person scrolls themselves, which
  // stops that scroll where it is.
  await page.evaluate(() => window.scrollTo({ top: 400, behavior: "instant" }))
  await expect
    .poll(() => page.evaluate(() => window.scrollY), { intervals: [16] })
    .toBeLessThan(360)
  // A wheel is the person taking over; Safari also stops the step's own
  // scroll right there, which an instant scroll to the same spot stands in
  // for here.
  await page.mouse.move(640, 400)
  await page.mouse.wheel(0, 1)
  await page.evaluate(() =>
    window.scrollTo({ top: window.scrollY, behavior: "instant" })
  )
  // The step leaves the page where the person put it, rather than taking
  // it back to the top…
  const stopped = await settled(page)
  expect(stopped).toBeGreaterThan(20)
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => window.scrollY)).toBe(stopped)
  // …and its card goes with the section, not to where the section would
  // have stood had the step's own scroll run to its end.
  await pointsAtWindow(page, "after the person took over")

  await page.getByRole("button", { name: "Close the tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("never opens the window onto the app bar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 })
  await signInSeen(page)
  await replay(page, "/settings")
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  // The person scrolls the section partway up under the bar.
  await scrollAsPerson(page, 120)
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(60)
  await expect(async () => {
    const { ring, bar } = await layout(page)
    expect(bar).not.toBeNull()
    // Cut off where the bar begins.
    expect(ring, "part of the section is still in view").not.toBeNull()
    expect(ring!.y).toBeGreaterThanOrEqual(bar!.bottom - 1.5)
  }).toPass({ timeout: 5000 })

  // Further, until the whole section is under the bar: the window closes,
  // and the card has nothing to point its arrow at.
  await settled(page)
  await scrollAsPerson(page, 600)
  await expect(async () => {
    const { ring, arrow, card } = await layout(page)
    expect(ring).toBeNull()
    expect(arrow).toBeNull()
    expect(card).not.toBeNull()
  }).toPass({ timeout: 5000 })
  // Back again, and the step points at it as before.
  await scrollAsPerson(page, -2000)
  await pointsAtWindow(page, "scrolled back")
  await page.getByRole("button", { name: "Close the tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})
