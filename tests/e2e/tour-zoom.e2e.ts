import { expect, test, type CDPSession, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import {
  replay,
  seedWalk,
  signInSeen,
  unseedWalk,
  type Walk,
} from "./tour-ledger"

/*
 * A step of the walk while the page is pinched in. A pinch leaves the
 * layout exactly as it was and shows a window of it instead, which it then
 * moves about on its own: a step laid out across the whole page stands
 * outside that window, with the button that leads on nowhere the person can
 * reach it. Every step is laid out inside the window the pinch leaves, and
 * follows it as it is panned.
 */

test.describe.configure({ mode: "serial" })

/** Pinches the page in, as the browser's own gesture does. */
const pinch = (cdp: CDPSession, scale: number) =>
  cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: scale })

/** Moves the window the pinch leaves, as a two-finger pan does. */
async function pan(cdp: CDPSession, page: Page, dx: number, dy: number) {
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x: 40,
    y: 60,
    deltaX: dx,
    deltaY: dy,
  })
  await page.waitForTimeout(250)
}

/**
 * Where the step stands against the window the pinch leaves. Rects and the
 * window are both read in the pixels the page is laid out in, which is the
 * one thing a pinch leaves alone.
 */
async function framed(page: Page) {
  return page.evaluate(() => {
    const vv = window.visualViewport!
    const card = document.querySelector('[role="dialog"]')!
    const box = card.getBoundingClientRect()
    const lead = [...card.querySelectorAll("button")].pop()!
    const button = lead.getBoundingClientRect()
    const left = vv.offsetLeft
    const top = vv.offsetTop
    const right = left + vv.width
    const foot = top + vv.height
    // A fraction of a pixel is rounding, not a card off the screen.
    const out = (r: DOMRect) =>
      r.x < left - 0.6 ||
      r.y < top - 0.6 ||
      r.right > right + 0.6 ||
      r.bottom > foot + 0.6
    const ring = document.querySelector("[data-tour-ring]")
    const lit =
      ring !== null && getComputedStyle(ring).display !== "none"
        ? ring.getBoundingClientRect()
        : null
    return {
      cardOffScreen: out(box),
      leadOffScreen: out(button),
      lit: !!lit,
      overTheSection:
        !!lit &&
        lit.x < box.right - 0.6 &&
        lit.right > box.x + 0.6 &&
        lit.y < box.bottom - 0.6 &&
        lit.bottom > box.y + 0.6,
    }
  })
}

/**
 * What a step has to keep on a screen with no room for the whole of its
 * card: the card inside the window the pinch leaves, the heading the step
 * is read from in it, a scroll the keyboard can take hold of, and the
 * button that leads on somewhere within that scroll.
 */
async function cramped(page: Page) {
  return page.evaluate(() => {
    const vv = window.visualViewport!
    const card = document.querySelector<HTMLElement>('[role="dialog"]')!
    const column = card.querySelector<HTMLElement>("[data-tour-card]")!
    const title = document.getElementById("tour-step-title")!
    const lead = [...card.querySelectorAll("button")].pop()!
    const inside = (r: DOMRect) =>
      r.x >= vv.offsetLeft - 0.6 &&
      r.y >= vv.offsetTop - 0.6 &&
      r.right <= vv.offsetLeft + vv.width + 0.6 &&
      r.bottom <= vv.offsetTop + vv.height + 0.6
    return {
      cardInside: inside(card.getBoundingClientRect()),
      titleInside: inside(title.getBoundingClientRect()),
      leadInside: inside(lead.getBoundingClientRect()),
      scrolls: column.scrollHeight > column.clientHeight + 1,
      handle: column.getAttribute("tabindex"),
    }
  })
}

/**
 * The whole of what a step holds: its card and the button that leads on
 * inside the window on screen, the section lit, and the card clear of it.
 */
async function holds(page: Page, where: string) {
  await expect(async () => {
    expect(await framed(page), where).toEqual({
      cardOffScreen: false,
      leadOffScreen: false,
      lit: true,
      overTheSection: false,
    })
  }).toPass({ timeout: 5000 })
}

/**
 * What a step holds once the person has taken the page over by panning:
 * the section can be anywhere they moved it to, but the step itself is
 * still on screen and still a press away from going on.
 */
async function reachable(page: Page, where: string) {
  await expect(async () => {
    const seen = await framed(page)
    expect({ ...seen, overTheSection: false }, `${where} (reachable)`).toEqual({
      cardOffScreen: false,
      leadOffScreen: false,
      lit: true,
      overTheSection: false,
    })
  }).toPass({ timeout: 5000 })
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

test("holds a step inside the window a pinch leaves on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await signInSeen(page)
  await replay(page)
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  await holds(page, "unpinched")

  const cdp = await page.context().newCDPSession(page)
  try {
    // Pinched to twice the size: a quarter of the page is on screen, and
    // the card the step is read from has to be in that quarter. Docked at
    // 390 across, it is the card's own buttons that would otherwise sit at
    // the foot of a page nobody can see.
    await pinch(cdp, 2)
    await expect
      .poll(() => page.evaluate(() => window.visualViewport!.scale))
      .toBe(2)
    await holds(page, "pinched 2×")

    // And it follows that window as the pinch is panned about, instead of
    // staying where the layout put it.
    await pan(cdp, page, 0, 260)
    await reachable(page, "pinched 2×, panned down")
    await pan(cdp, page, 120, 0)
    await reachable(page, "pinched 2×, panned across")

    // The walk still goes on from there, by a key rather than a press, and
    // the step that follows is laid out in that same window.
    await page.keyboard.press("ArrowRight")
    await expect(
      page.getByRole("dialog", { name: "What the spending total counts" })
    ).toBeVisible()
    await expect(page).toHaveURL("/spending")
    await reachable(page, "pinched 2×, second step")
  } finally {
    await pinch(cdp, 1)
    await cdp.detach()
  }
})

test("holds a step inside the window a pinch leaves on a wide screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await signInSeen(page)
  await replay(page, "/settings")
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  await holds(page, "unpinched")

  const cdp = await page.context().newCDPSession(page)
  try {
    // Pinched far enough that the card no longer fits beside the section:
    // it docks at the foot of the window on screen, not at the foot of a
    // page the person cannot see.
    await pinch(cdp, 2.5)
    await expect
      .poll(() => page.evaluate(() => window.visualViewport!.scale))
      .toBe(2.5)
    await reachable(page, "pinched 2.5×")
    await pan(cdp, page, 0, 400)
    await reachable(page, "pinched 2.5×, panned down")
  } finally {
    await pinch(cdp, 1)
    await cdp.detach()
  }
})

test("scrolls a step's own card when a deep pinch leaves no room for it", async ({
  page,
}) => {
  // A phone held sideways and pinched right in: barely a finger's width of
  // the page is on screen. The card's own frame — which step this is, its
  // title and the row of buttons — stands taller than that, so holding all
  // of it still would leave the button that leads on below the bottom of
  // the screen, out of reach.
  await page.setViewportSize({ width: 844, height: 390 })
  await signInSeen(page)
  await replay(page)
  const card = page.getByRole("dialog", { name: "What this month counts" })
  await expect(card).toBeVisible()
  // Unpinched, the card holds its heading and its buttons still, as it does
  // on every ordinary screen, and only what the step says scrolls.
  await expect(card).not.toHaveAttribute("data-cramped", "")
  await holds(page, "unpinched")

  const cdp = await page.context().newCDPSession(page)
  try {
    // A phone's own pinch reaches further than a desktop window's.
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 844,
      height: 390,
      deviceScaleFactor: 0,
      mobile: true,
    })
    await pinch(cdp, 4)
    await expect
      .poll(() => page.evaluate(() => window.visualViewport!.scale))
      .toBe(4)
    // Ninety-seven pixels of height. The card scrolls as one now, and opens
    // at its heading: the step is read before the button that leads on.
    await expect(card).toHaveAttribute("data-cramped", "")
    await expect(async () => {
      expect(await cramped(page), "pinched 4×").toEqual({
        cardInside: true,
        titleInside: true,
        leadInside: false,
        scrolls: true,
        handle: "0",
      })
    }).toPass({ timeout: 5000 })

    // And the button is a scroll away rather than off the screen: the key
    // that runs the card to its end brings it into the window, where it
    // goes on with the walk.
    await page.keyboard.press("End")
    await expect.poll(async () => (await cramped(page)).leadInside).toBe(true)
    await page.getByRole("button", { name: "Open Spending" }).click()
    await expect(
      page.getByRole("dialog", { name: "What the spending total counts" })
    ).toBeVisible()
    await expect(page).toHaveURL("/spending")
  } finally {
    await pinch(cdp, 1)
    await cdp.send("Emulation.clearDeviceMetricsOverride")
    await cdp.detach()
  }
})
