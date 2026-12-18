import { expect, test, type Page } from "@playwright/test"
import { LANGUAGE_IDS } from "../../shared/locales"
import { signIn } from "./owner-session"

// Form dialogs: centred, with one scroll area that holds the title, the
// fields and the actions after them, an open at the final size with nothing
// moving, and a height that glides when the form changes shape. Opens
// dialogs and cancels them; leaves no data behind.

const body = "[data-slot=dialog-body]"
const footer = `${body} [data-slot=dialog-footer]`

/** Nested scroll areas that actually scroll, inside the open dialog. */
const scrollers = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector(
      "[data-slot=dialog-content],[data-slot=drawer-popup]"
    )
    return [...(root?.querySelectorAll("*") ?? [])].filter(
      (el) =>
        /(auto|scroll)/.test(getComputedStyle(el).overflowY) &&
        el.scrollHeight > el.clientHeight + 1
    ).length
  })

/**
 * Waits out the open animation, so boxes are where they will stay. Endless
 * ones never settle: the overview's art floats as soon as there is data.
 */
const settled = (page: Page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          a.playState !== "running" ||
          a.effect?.getComputedTiming().iterations === Infinity
      )
  )

test("a form dialog stays centred and glides to its new height", async ({
  page,
}) => {
  await signIn(page, "/spending")
  await page.getByRole("button", { name: "Add", exact: true }).first().click()
  const dialog = page.getByRole("dialog")
  await expect(
    dialog.getByRole("heading", { name: "Add", exact: true })
  ).toBeVisible()
  await settled(page)
  const centred = async (what: string) => {
    const box = (await dialog.boundingBox())!
    const height = page.viewportSize()!.height
    expect(
      Math.abs(box.y - (height - box.y - box.height)),
      `${what}: equal room above and below`
    ).toBeLessThanOrEqual(1)
    return box.height
  }
  const expense = await centred("expense")
  expect(await scrollers(page)).toBeLessThanOrEqual(1)

  // Sample the height every frame while the form changes shape.
  await page.evaluate(() => {
    const dialog = document.querySelector("[data-slot=dialog-content]")!
    const seen: number[] = []
    ;(window as unknown as { heights: number[] }).heights = seen
    const tick = () => {
      seen.push(Math.round(dialog.getBoundingClientRect().height))
      if (seen.length < 40) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await dialog.getByRole("button", { name: "Income", exact: true }).click()
  await page.waitForTimeout(800)
  const heights = await page.evaluate(
    () => (window as unknown as { heights: number[] }).heights
  )
  const income = await centred("income")
  expect(income, "income is the shorter form").toBeLessThan(expense)
  const between = new Set(
    heights.filter((h) => h < expense - 1 && h > income + 1)
  )
  expect(
    between.size,
    `heights passed through: ${[...new Set(heights)].join(", ")}`
  ).toBeGreaterThan(2)
  // The glide lets go when it ends: no pinned height, no hidden overflow.
  expect(
    await page.evaluate(() => {
      const popup = document.querySelector<HTMLElement>(
        "[data-slot=dialog-content]"
      )!
      const scroller = popup.querySelector<HTMLElement>(
        "[data-slot=dialog-body]"
      )!
      return {
        animations: popup.getAnimations().length,
        height: popup.style.height,
        overflow: scroller.style.overflowY,
        hidden: scroller.scrollHeight - scroller.clientHeight,
      }
    })
  ).toEqual({ animations: 0, height: "", overflow: "", hidden: 0 })
})

test("closing in the middle of a glide fades out once", async ({ page }) => {
  await signIn(page, "/spending")
  await page.getByRole("button", { name: "Add", exact: true }).first().click()
  const dialog = page.getByRole("dialog")
  await expect(
    dialog.getByRole("heading", { name: "Add", exact: true })
  ).toBeVisible()
  await settled(page)
  await dialog.getByRole("button", { name: "Income", exact: true }).click()
  // Mid-glide: record the popup's opacity on every frame until it is gone.
  await page.evaluate(() => {
    const seen: number[] = []
    ;(window as unknown as { fade: number[] }).fade = seen
    const tick = () => {
      const popup = document.querySelector("[data-slot=dialog-content]")
      if (!popup) return
      seen.push(Number(getComputedStyle(popup).opacity))
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-slot=dialog-content]")).toHaveCount(0)
  const fade = await page.evaluate(
    () => (window as unknown as { fade: number[] }).fade
  )
  const rises = fade.filter((v, i) => i > 0 && v > fade[i - 1] + 0.01)
  expect(rises, `opacity while closing: ${fade.join(", ")}`).toEqual([])
})

test("a short dialog is tall enough for all of its content", async ({
  page,
}) => {
  await signIn(page, "/money")
  // Record the dialog's layout height on every frame from the moment it
  // mounts: it opens at its size and never grows into it.
  await page.evaluate(() => {
    const seen: number[] = []
    ;(window as unknown as { opening: number[] }).opening = seen
    const tick = () => {
      const el = document.querySelector<HTMLElement>(
        "[data-slot=dialog-content]"
      )
      if (el) {
        seen.push(el.offsetHeight)
        // A form dialog rises in and never zooms.
        const scale = new DOMMatrix(getComputedStyle(el).transform).a
        if (Math.abs(scale - 1) > 0.001)
          (window as unknown as { scaled: boolean }).scaled = true
      }
      if (seen.length < 30) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.getByRole("button", { name: "Add payer" }).first().click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await settled(page)
  await page.waitForFunction(
    () => (window as unknown as { opening: number[] }).opening.length >= 30
  )
  const opening = await page.evaluate(
    () => (window as unknown as { opening: number[] }).opening
  )
  expect(
    Math.max(...opening) - Math.min(...opening),
    `heights while opening: ${[...new Set(opening)].join(", ")}`
  ).toBeLessThanOrEqual(1)
  expect(
    await page.evaluate(
      () => (window as unknown as { scaled?: boolean }).scaled
    )
  ).toBeUndefined()
  // The actions are content: in the flow, on the panel's own glass.
  expect(await footerLook(page)).toEqual(inFlow)
  // The height is measured from the content, and a web font landing late
  // must not leave the last line cut off below the fold.
  await page.evaluate(() => document.fonts.ready)
  await expect
    .poll(async () =>
      page.evaluate((sel) => {
        const el = document.querySelector(sel)!
        return el.scrollHeight - el.clientHeight
      }, body)
    )
    .toBe(0)
})

/** How the footer is drawn: never pinned, filled or ruled off. */
const footerLook = (page: Page) =>
  page.evaluate((sel) => {
    const style = getComputedStyle(document.querySelector(sel)!)
    return {
      position: style.position,
      background: style.backgroundColor,
      image: style.backgroundImage,
      border: style.borderTopWidth,
    }
  }, footer)

const inFlow = {
  position: "static",
  background: "rgba(0, 0, 0, 0)",
  image: "none",
  border: "0px",
}

/**
 * Where the open dialog's parts sit in its one scroll area: the title, the
 * last field and the footer, as offsets in the scrolled content, and what
 * of it shows.
 */
const layout = (page: Page) =>
  page.evaluate((sel) => {
    const footerEl = document.querySelector<HTMLElement>(sel)!
    const scroller = footerEl.closest<HTMLElement>("[data-slot=dialog-body]")!
    const top = scroller.getBoundingClientRect().top - scroller.scrollTop
    const at = (el: Element) => {
      const box = el.getBoundingClientRect()
      return { top: box.top - top, bottom: box.bottom - top }
    }
    const fields = [
      ...scroller.querySelectorAll("input, textarea, button, [role=combobox]"),
    ].filter(
      (el) =>
        !footerEl.contains(el) &&
        el.getBoundingClientRect().height > 0 &&
        el.closest("[data-slot=dialog-close]") === null
    )
    const title = scroller.querySelector(
      "[data-slot=dialog-title],[data-slot=drawer-title]"
    )
    return {
      title: title ? at(title) : null,
      lastField: Math.max(...fields.map((el) => at(el).bottom)),
      footer: at(footerEl),
      padding: Number.parseFloat(getComputedStyle(scroller).paddingBottom),
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
    }
  }, footer)

/** Scrolls the dialog's body to its end and reports what shows. */
const scrollToEnd = (page: Page) =>
  page.evaluate(
    ([bodySel, footerSel]) => {
      const scroller = document.querySelector<HTMLElement>(bodySel)!
      scroller.scrollTop = scroller.scrollHeight
      const view = scroller.getBoundingClientRect()
      const box = document.querySelector(footerSel)!.getBoundingClientRect()
      const title = scroller
        .querySelector("[data-slot=dialog-title],[data-slot=drawer-title]")!
        .getBoundingClientRect()
      return {
        footerShown: box.top >= view.top && box.bottom <= view.bottom + 0.5,
        titleGone: title.bottom <= view.top,
      }
    },
    [body, footer]
  )

test("a long dialog scrolls as one piece, its actions last", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 560 })
  await signIn(page, "/?add=payment")
  await expect(page.locator(footer)).toBeAttached()
  await settled(page)
  expect(await scrollers(page)).toBe(1)
  expect(await footerLook(page)).toEqual(inFlow)
  const at = await layout(page)
  expect(at.scrollHeight, "the form is taller than the dialog").toBeGreaterThan(
    at.clientHeight
  )
  expect(at.title!.bottom, "the title opens the scroll").toBeLessThan(
    at.lastField
  )
  // The actions come after the last field, and only the body's own
  // padding follows them.
  expect(at.footer.top).toBeGreaterThanOrEqual(at.lastField)
  expect(at.footer.top - at.lastField).toBeGreaterThanOrEqual(12)
  expect(
    Math.abs(at.scrollHeight - at.footer.bottom - at.padding)
  ).toBeLessThanOrEqual(1)
  expect(at.footer.top, "below the fold until scrolled to").toBeGreaterThan(
    at.clientHeight
  )
  expect(await scrollToEnd(page)).toEqual({
    footerShown: true,
    titleGone: true,
  })
})

test("Tab brings every field into view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 })
  await signIn(page, "/?add=payment")
  await expect(page.locator(footer)).toBeAttached()
  await settled(page)
  const visited = new Set<string>()
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab")
    visited.add(
      await page.evaluate(() => {
        const a = document.activeElement
        return a
          ? `${a.tagName}#${a.id}:${a.getAttribute("aria-label") ?? a.textContent?.slice(0, 20)}`
          : ""
      })
    )
    const hidden = await page.evaluate((bodySel) => {
      const active = document.activeElement
      const scroller = active?.closest(bodySel)
      if (!active || !scroller) return false
      const view = scroller.getBoundingClientRect()
      const box = active.getBoundingClientRect()
      return box.top < view.top - 0.5 || box.bottom > view.bottom + 0.5
    }, body)
    expect(hidden, `Tab ${i + 1}`).toBe(false)
  }
  expect(visited.size, "Tab moves through the form").toBeGreaterThan(10)
})

/**
 * Records, on every frame of the popup's own entrance, its layout height,
 * the footer's place inside it, the footer's position and how far the
 * body is scrolled. A popup that never animates in records nothing: it
 * showed up at once, which is a defect of its own.
 *
 * The footer's place is read from layout offsets, not from two bounding
 * rects. While the entrance runs on the compositor, WebKit works out a
 * rect from the live clock, to the millisecond, not from the frame's
 * time: a footer rect and a popup rect read a moment apart can straddle
 * a millisecond and differ by however far the sheet travels in it,
 * several pixels early on, though nothing inside it moved.
 */
const recordOpening = (page: Page, popupSel: string) =>
  page.addInitScript((sel) => {
    const frames: [number, number, string, number][] = []
    const w = window as unknown as {
      openingFrames: typeof frames
      openingEnded?: boolean
    }
    w.openingFrames = frames
    const tick = () => {
      const popup = document.querySelector<HTMLElement>(sel)
      const footerEl = popup?.querySelector<HTMLElement>(
        "[data-slot=dialog-body] [data-slot=dialog-footer]"
      )
      const scroller = popup?.querySelector<HTMLElement>(
        "[data-slot=dialog-body]"
      )
      const entering = popup
        ?.getAnimations()
        .some((a) => a.playState === "running")
      if (frames.length && !entering) {
        w.openingEnded = true
        return
      }
      if (popup && footerEl && scroller && entering) {
        let offset = 0
        for (
          let el: HTMLElement | null = footerEl;
          el && el !== popup;
          el = el.offsetParent as HTMLElement | null
        )
          offset += el.offsetTop
        frames.push([
          popup.offsetHeight,
          offset,
          getComputedStyle(footerEl).position,
          scroller.scrollTop,
        ])
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, popupSel)

/** The frames recorded, once the entrance has ended. */
const openingFrames = async (page: Page) => {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (window as unknown as { openingEnded?: boolean }).openingEnded
        ),
      { message: "the popup animates in, then stops" }
    )
    .toBe(true)
  return page.evaluate(
    () =>
      (
        window as unknown as {
          openingFrames: [number, number, string, number][]
        }
      ).openingFrames
  )
}

/** Nothing inside the popup moved while it came in. */
const stillWhileOpening = (frames: [number, number, string, number][]) => {
  expect(frames.length, "frames of the entrance").toBeGreaterThan(5)
  const [height, offset] = frames.at(-1)!
  const moved = frames.filter(
    ([h, o, position, scroll]) =>
      Math.abs(h - height) > 1 ||
      Math.abs(o - offset) > 1 ||
      position !== "static" ||
      scroll !== 0
  )
  expect(
    moved.map((f) => f.map((v) => (typeof v === "number" ? Math.round(v) : v))),
    "frames where the height, the footer or the scroll moved"
  ).toEqual([])
}

// Runs in the WebKit pass too (E2E_WEBKIT=1): Safari used to show a pinned
// footer dropping into place as a dialog opened.
test("nothing in a long dialog moves as it opens", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 })
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      // A slow entrance, so many frames of it can be checked.
      const style = document.createElement("style")
      style.textContent =
        "[data-slot=dialog-content]{animation-duration:900ms!important}"
      document.head.append(style)
    })
  })
  await recordOpening(page, "[data-slot=dialog-content]")
  await signIn(page, "/?add=payment")
  await expect(page.locator(footer)).toBeAttached()
  stillWhileOpening(await openingFrames(page))
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 760 } })

  test("the sheet scrolls as one piece, title and actions too", async ({
    page,
  }) => {
    await signIn(page, "/?add=payment")
    await expect(page.locator(footer)).toBeAttached()
    await settled(page)
    expect(await scrollers(page)).toBe(1)
    expect(await footerLook(page)).toEqual(inFlow)
    const at = await layout(page)
    expect(at.title, "the title is in the scroll area").not.toBeNull()
    expect(at.footer.top).toBeGreaterThanOrEqual(at.lastField)
    expect(
      Math.abs(at.scrollHeight - at.footer.bottom - at.padding)
    ).toBeLessThanOrEqual(1)
    expect(at.footer.top, "below the fold until scrolled to").toBeGreaterThan(
      at.clientHeight
    )
    expect(await scrollToEnd(page)).toEqual({
      footerShown: true,
      titleGone: true,
    })
  })

  // Also in the WebKit pass.
  test("nothing in a phone sheet moves as it opens", async ({ page }) => {
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        // A slow entrance, so many frames of it can be checked.
        const style = document.createElement("style")
        style.textContent =
          "[data-slot=drawer-popup]{transition-duration:900ms!important}"
        document.head.append(style)
      })
    })
    await recordOpening(page, "[data-slot=drawer-popup]")
    await signIn(page, "/?add=payment")
    await expect(page.locator(footer)).toBeAttached()
    stillWhileOpening(await openingFrames(page))
  })
})

const footerShape = (page: Page) =>
  page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel)!
    const style = getComputedStyle(el)
    return {
      position: style.position,
      direction: style.flexDirection,
      height: el.offsetHeight,
      top: el.offsetTop,
    }
  }, footer)

test.describe("on a touch phone", () => {
  test.use({
    viewport: { width: 390, height: 760 },
    hasTouch: true,
    isMobile: true,
  })

  // The footer used to compact into one row and rise with the keyboard;
  // now a focused field only scrolls, and the actions keep their shape.
  test("a focused field leaves the sheet's actions as they are", async ({
    page,
  }) => {
    await signIn(page, "/?add=payment")
    await expect(page.locator(footer)).toBeAttached()
    await settled(page)
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur())
    const before = await footerShape(page)
    expect(before).toMatchObject({
      position: "static",
      direction: "column-reverse",
    })
    // Scrolled to the actions, a field above the view takes focus.
    await page.locator(body).evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    const field = page.locator("#pf-amount")
    await field.focus()
    await expect(field).toBeFocused()
    expect(await footerShape(page)).toEqual(before)
    // It is scrolled back into the sheet's view.
    await expect
      .poll(() =>
        field.evaluate((el, bodySel) => {
          const view = el.closest(bodySel)!.getBoundingClientRect()
          const box = el.getBoundingClientRect()
          return box.top >= view.top - 0.5 && box.bottom <= view.bottom + 0.5
        }, body)
      )
      .toBe(true)
  })
})

// Footers with an action set apart (delete, stop) beside cancel and save:
// on a phone, in every language, each button stays inside the dialog's
// gutter with its whole label, and buttons sharing a row are one size.
test("a dialog's actions fit a phone in every language", async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)
  const stamp = Date.now().toString(36)
  const today = new Date().toISOString().slice(0, 10)
  const card = (await (
    await page.request.post("/api/v1/methods", {
      data: { label: `Footer card ${stamp}`, kind: "card", currency: "EUR" },
    })
  ).json()) as { id: string }
  // A budget shows on the spending page once the month has spending.
  const wallet = (await (
    await page.request.post("/api/v1/spending/accounts", {
      data: { name: `Footer wallet ${stamp}`, currency: "USD" },
    })
  ).json()) as { id: string }
  const entry = (await (
    await page.request.post("/api/v1/spending/entries", {
      data: {
        accountId: wallet.id,
        occurredOn: today,
        amountMinor: -1200,
        description: "Synthetic lunch",
      },
    })
  ).json()) as { id: string }
  const budgetName = `Footer budget ${stamp}`
  const budget = (await (
    await page.request.post("/api/v1/budgets", {
      data: {
        name: budgetName,
        scope: "all",
        currency: "USD",
        amountMinor: 50_000,
        fromMonth: today.slice(0, 7),
      },
    })
  ).json()) as { id: string }
  // Out of the way while the dialogs open, then offered again as before.
  const me = (await (await page.request.get("/api/v1/me")).json()) as {
    tourDoneAt: string | null
  }
  await page.request.put("/api/v1/me/tour", { data: { done: true } })
  const dialogs = [
    {
      name: "card",
      path: "/money?tab=methods",
      open: () =>
        page
          .locator("div")
          .filter({ hasText: `Footer card ${stamp}` })
          .locator("button:has(svg.lucide-pencil)")
          .first()
          .click(),
    },
    {
      name: "budget",
      path: "/spending",
      open: () =>
        page
          .getByText(new RegExp(`^${budgetName}`))
          .first()
          .click(),
    },
  ]
  try {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 320, height: 720 })
    for (const locale of LANGUAGE_IDS) {
      await page.evaluate(
        (tag) => localStorage.setItem("dues.locale", tag),
        locale
      )
      for (const dialog of dialogs) {
        await page.goto(dialog.path)
        await expect(page.locator("html")).toHaveAttribute("lang", locale)
        await dialog.open()
        await expect(page.locator(footer)).toBeVisible()
        await settled(page)
        const problems = await page.locator(footer).evaluate((el) => {
          const popup = el.closest("[role=dialog]")!.getBoundingClientRect()
          const left = Math.max(popup.left, 0) + 16
          const right = Math.min(popup.right, innerWidth) - 16
          const buttons = [...el.querySelectorAll("button")]
          const found: string[] = []
          const rows = new Map<number, number[]>()
          for (const b of buttons) {
            const box = b.getBoundingClientRect()
            const label = b.textContent!.trim()
            if (box.left < left - 0.5 || box.right > right + 0.5)
              found.push(`"${label}" past the gutter`)
            if (b.scrollWidth > b.clientWidth + 1)
              found.push(`"${label}" cut short`)
            const row = Math.round(box.top)
            rows.set(row, [...(rows.get(row) ?? []), box.width])
          }
          for (const widths of rows.values())
            if (Math.max(...widths) - Math.min(...widths) > 1)
              found.push(`unequal ${widths.map(Math.round).join(" and ")}`)
          return found
        })
        expect(problems, `${dialog.name} in ${locale}`).toEqual([])
        await page.keyboard.press("Escape")
      }
    }
  } finally {
    await page.evaluate(() => localStorage.removeItem("dues.locale"))
    if (!me.tourDoneAt)
      await page.request.put("/api/v1/me/tour", { data: { done: false } })
    await page.request.delete(`/api/v1/budgets/${budget.id}`)
    await page.request.delete(`/api/v1/spending/entries/${entry.id}`)
    await page.request.delete(`/api/v1/spending/accounts/${wallet.id}`)
    await page.request.delete(`/api/v1/methods/${card.id}`)
  }
})
