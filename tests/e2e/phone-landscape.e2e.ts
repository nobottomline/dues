import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"

// A phone on its side is wide but short. It keeps the phone layout and its
// tab bar, so turning it never swaps the whole layout in the middle of the
// rotation: an iPhone home-screen app answered that swap by leaving the tab
// bar at a stale height, part-way up the screen. That fault lives in the
// installed iOS app and no test browser shows it; what is checked here is
// that nothing gives it a reason to happen.

const tabBar = (page: Page) => page.locator("nav.fixed")
const sidebar = (page: Page) => page.locator('[data-slot="sidebar-container"]')

/** The tab bar's bottom edge against the window's. */
async function pinned(page: Page) {
  return page.evaluate(() => {
    const nav = document.querySelector("nav.fixed")!.getBoundingClientRect()
    return Math.round(window.innerHeight - nav.bottom)
  })
}

async function noSidewaysScroll(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    )
  ).toBe(0)
}

/** Two frames: whatever a resize sets off has been drawn. */
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      )
  )

for (const [width, height] of [
  [956, 440],
  [852, 393],
  [568, 320],
] as const)
  test(`a phone on its side (${width}×${height}) keeps the tab bar`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await signIn(page, "/settings?section=api")
    await expect(tabBar(page)).toBeVisible()
    await expect(sidebar(page)).toHaveCount(0)
    expect(await pinned(page)).toBe(0)
    await noSidewaysScroll(page)
  })

test("turning a phone never swaps its layout", async ({ page }) => {
  await page.setViewportSize({ width: 852, height: 393 })
  await signIn(page, "/settings?section=api")
  await expect(tabBar(page)).toBeVisible()
  // At the end of the page, where the report came from.
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight)
  )
  // Every frame through both turns: the same tab bar stays shown and the
  // sidebar never comes.
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number; __swapped: number }
    const nav = document.querySelector("nav.fixed")
    w.__frames = 0
    w.__swapped = 0
    const tick = () => {
      w.__frames++
      const now = document.querySelector("nav.fixed")
      if (
        now !== nav ||
        !now ||
        getComputedStyle(now).display === "none" ||
        document.querySelector('[data-slot="sidebar-container"]')
      )
        w.__swapped++
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const watched = () =>
    page.evaluate(() => {
      const w = window as unknown as { __frames: number; __swapped: number }
      return { frames: w.__frames, swapped: w.__swapped }
    })

  await page.setViewportSize({ width: 393, height: 852 })
  await settle(page)
  expect(await pinned(page)).toBe(0)
  const before = await page.evaluate(() => window.scrollY)
  await page.mouse.move(196, 400)
  await page.mouse.wheel(0, -600)
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeLessThan(before)
  expect(await pinned(page)).toBe(0)
  await noSidewaysScroll(page)

  await page.setViewportSize({ width: 852, height: 393 })
  await settle(page)
  expect(await pinned(page)).toBe(0)
  const { frames, swapped } = await watched()
  expect(frames).toBeGreaterThan(3)
  expect(swapped).toBe(0)
})

test("a phone on its side reaches every row of More", async ({ page }) => {
  await page.setViewportSize({ width: 852, height: 393 })
  await signIn(page)
  await tabBar(page).getByRole("button", { name: "More" }).click()
  const signOut = page.getByRole("button", { name: "Sign out" })
  await expect(signOut).toBeAttached()
  await signOut.scrollIntoViewIfNeeded()
  const box = (await signOut.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(393)
  expect(box.y).toBeGreaterThanOrEqual(0)
})

for (const [width, height] of [
  [1024, 768],
  [768, 1024],
  [1280, 800],
] as const)
  test(`a tablet or desktop window (${width}×${height}) has the sidebar`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await signIn(page)
    await expect(sidebar(page)).toBeVisible()
    await expect(tabBar(page)).toBeHidden()
  })
