import { expect, test, type Locator, type Page } from "@playwright/test"
import { signIn } from "./owner-session"

// A press that changes what is around it leaves the page where it was:
// the chart under the pointer, a filter or a tab.
// Synthetic data only; what a test adds it removes.

const top = (page: Page) =>
  page.evaluate(() => Math.round(document.scrollingElement!.scrollTop))

/** A few frames, for anything a press set off to land. */
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        let n = 0
        const tick = () => (++n > 10 ? done() : requestAnimationFrame(tick))
        requestAnimationFrame(tick)
      })
  )

function recentSpending() {
  const lines = []
  const now = new Date()
  for (let back = 0; back < 3; back++)
    for (let i = 0; i < 3; i++) {
      const day = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1 + i)
      )
      lines.push({
        occurredOn: day.toISOString().slice(0, 10),
        amountMinor: -(1500 + back * 700 + i * 130),
        description: `Corner shop ${back}${i}`,
      })
    }
  return lines
}

/** On their own account, so each test can remove what it added. */
async function seedSpending(page: Page, entries = recentSpending()) {
  const catalog = (await (
    await page.request.get("/api/v1/catalog")
  ).json()) as {
    settings: { spendingCurrency: string | null; reportingCurrency: string }
  }
  const currency =
    catalog.settings.spendingCurrency ?? catalog.settings.reportingCurrency
  const made = await page.request.post("/api/v1/spending/accounts", {
    data: { name: "Still page account", currency },
  })
  expect(made.ok()).toBeTruthy()
  const account = ((await made.json()) as { id: string }).id
  const lines: string[] = []
  for (const entry of entries) {
    const line = await page.request.post("/api/v1/spending/entries", {
      data: { accountId: account, currency, ...entry },
    })
    expect(line.ok()).toBeTruthy()
    lines.push(((await line.json()) as { id: string }).id)
  }
  return async () => {
    for (const id of lines)
      await page.request.delete(`/api/v1/spending/entries/${id}`)
    await page.request.delete(`/api/v1/spending/accounts/${account}`)
  }
}

test("keeps the month chart under the pointer when a month is picked", async ({
  page,
}) => {
  // A phone: the page scrolls, and a month brings its review above the
  // chart.
  await page.setViewportSize({ width: 390, height: 700 })
  await signIn(page)
  const clean = await seedSpending(page)
  try {
    await page.goto("/spending")
    const year = page.getByRole("radio", { name: "Year", exact: true })
    await year.dispatchEvent("click")
    await expect(year).toBeChecked()
    await expect(page.getByText(/ in review$/)).toHaveCount(0)

    // The chart a third of the way down the screen; where it is drawn,
    // frame by frame, once each frame's script and layout are done.
    const chart = page.locator("[data-slot=chart]")
    const before = await chart.evaluate(
      (el) =>
        new Promise<number>((done) => {
          const root = document.scrollingElement!
          root.scrollTop += el.getBoundingClientRect().top - innerHeight / 3
          requestAnimationFrame(() =>
            requestAnimationFrame(() => done(el.getBoundingClientRect().top))
          )
        })
    )
    expect(await top(page)).toBeGreaterThan(0)
    await chart.evaluate((el) => {
      const drawn: number[] = []
      const state = { drawn, done: false }
      ;(window as unknown as { still: typeof state }).still = state
      const frame = () => {
        // A new box is observed once, after the frame's layout and before
        // it is painted: what is read there is what is on screen.
        const box = document.createElement("div")
        document.body.append(box)
        const observer = new ResizeObserver(() => {
          drawn.push(el.getBoundingClientRect().top)
          observer.disconnect()
          box.remove()
        })
        observer.observe(box)
        if (!state.done) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })

    // A press on a month, as the pointer does it (no scrolling to it).
    const box = (await chart.boundingBox())!
    const at = { x: box.x + box.width * 0.6, y: box.y + box.height / 2 }
    await page.mouse.move(at.x, at.y)
    await page.mouse.click(at.x, at.y)
    await expect(
      page.getByRole("radio", { name: "Month", exact: true })
    ).toBeChecked()
    // Drawn until the month is here, however long it takes, then for a
    // moment and at least three frames more: counted from the month, not
    // overall, as a slow runner paints only a few frames a second.
    await expect(page.getByText(/ in review$/)).toBeVisible()
    const frames = () =>
      page.evaluate(
        () =>
          (window as unknown as { still: { drawn: number[] } }).still.drawn
            .length
      )
    const here = await frames()
    await page.waitForTimeout(500)
    await expect.poll(frames).toBeGreaterThanOrEqual(here + 3)
    const drawn = await page.evaluate(() => {
      const state = (
        window as unknown as { still: { drawn: number[]; done: boolean } }
      ).still
      state.done = true
      return state.drawn
    })
    for (const y of drawn) expect(Math.abs(y - before)).toBeLessThan(1)
  } finally {
    await clean()
  }
})

test("keeps a month's budgets and review on screen until a year replaces it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 })
  await signIn(page)
  const clean = await seedSpending(page)
  // The year is held back, so the month stays on screen meanwhile.
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route(
    (url) =>
      url.pathname === "/api/v1/spending" &&
      url.searchParams.get("range") === "year",
    async (route) => {
      await held
      await route.continue()
    }
  )
  try {
    await page.goto("/spending")
    const review = page.getByText(/ in review$/)
    await expect(review).toBeVisible()
    // At the very end of the page: a page that got shorter for a moment
    // would pull it up.
    await page.evaluate(() => {
      const root = document.scrollingElement!
      root.scrollTop = root.scrollHeight
    })
    const end = await top(page)
    expect(end).toBeGreaterThan(0)
    const year = page.getByRole("radio", { name: "Year", exact: true })
    await year.dispatchEvent("click")
    await expect(year).toBeChecked()
    await frames(page)
    await expect(review).toBeVisible()
    expect(await top(page)).toBe(end)
    release()
    await expect(review).toHaveCount(0)
  } finally {
    release()
    await page.unrouteAll({ behavior: "wait" })
    await clean()
  }
})

test("keeps the operations filters in place when results get short or empty", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 })
  await signIn(page)
  // The shared e2e workspace can contain other operations. Search for this
  // batch first so choosing Income always leaves exactly one line.
  const batch = "Still page batch"
  const occurredOn = new Date().toISOString().slice(0, 10)
  const entries = Array.from({ length: 17 }, (_, i) => ({
    occurredOn,
    amountMinor: i === 0 ? 3000 : -(700 + i),
    description: `${batch} ${i}`,
  }))
  const clean = await seedSpending(page, entries)
  try {
    await page.goto("/spending")
    const operations = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Operations", exact: true }),
    })
    const search = operations.getByPlaceholder("Search operations")
    const all = operations.getByRole("radio", { name: "All", exact: true })
    const income = operations.getByRole("radio", {
      name: "Income",
      exact: true,
    })
    const many = operations.getByText(`${entries.length} lines`, {
      exact: true,
    })
    const searched = page.waitForResponse((response) => {
      const url = new URL(response.url())
      return (
        response.ok() &&
        url.pathname === "/api/v1/spending/operations" &&
        url.searchParams.get("q") === batch
      )
    })
    await search.fill(batch)
    await searched
    await expect(many).toBeVisible()

    const y = (control: Locator) =>
      control.evaluate((el) => el.getBoundingClientRect().top)
    const scrollToControl = async (control: Locator) => {
      // Just below the app bar. Assert we got there so the test cannot
      // pass if its setup leaves too little content to reproduce clamping.
      await control.evaluate((el) => {
        document.scrollingElement!.scrollTop +=
          el.getBoundingClientRect().top - 80
      })
      await frames(page)
      const before = await y(control)
      expect(Math.abs(before - 80)).toBeLessThan(1)
      return before
    }

    const incomeBefore = await scrollToControl(income)
    // Unlike a locator click, this does not scroll the chip into view.
    await income.evaluate((el) => (el as HTMLElement).click())
    await expect(operations.getByText("1 line", { exact: true })).toBeVisible()
    await frames(page)
    expect.soft(Math.abs((await y(income)) - incomeBefore)).toBeLessThan(1)

    await all.evaluate((el) => (el as HTMLElement).click())
    await expect(many).toBeVisible()
    await search.evaluate((el) => {
      const input = el as HTMLInputElement
      input.focus({ preventScroll: true })
      input.setSelectionRange(input.value.length, input.value.length)
    })
    const searchBefore = await scrollToControl(search)
    await page.keyboard.insertText(" no such operation")
    await expect(operations.getByText("Nothing here.")).toBeVisible()
    await frames(page)
    expect(Math.abs((await y(search)) - searchBefore)).toBeLessThan(1)
  } finally {
    await clean()
  }
})

for (const [where, path, tab, address] of [
  ["Payments", "/payments", "Excluded from totals", /view=excluded/],
  ["Money", "/money", "Cards & accounts", /tab=methods/],
] as const)
  test(`keeps the page where it is when a ${where} tab changes the address`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 700 })
    await signIn(page, path)
    const control = page.getByRole("tab", { name: tab })
    await expect(control).toBeVisible()
    // Room to scroll whatever the list holds: the address changes, and the
    // page must not go back to its top.
    await page.evaluate(() => {
      document.body.style.paddingBottom = "3000px"
    })
    await control.evaluate((el) => {
      document.scrollingElement!.scrollTop +=
        el.getBoundingClientRect().top - 80
    })
    await frames(page)
    const before = await top(page)
    expect(before).toBeGreaterThan(0)
    await control.dispatchEvent("click")
    await expect(page).toHaveURL(address)
    await expect(control).toHaveAttribute("aria-selected", "true")
    await frames(page)
    expect(await top(page)).toBe(before)
  })

// Folding the sidebar on a tablet crosses the width where the settings rows
// (and the payments table) change layout. The page moves on every frame;
// what its container queries read must not, or the layout switches half-way
// through the move. Each container reads one width while the sidebar moves:
// the open sidebar's, the narrower end, and the folded one only at rest.
//
// The move is read at set points of its transitions, paused and sought,
// not on whatever frames the browser happens to draw: a busy machine gives
// WebKit two or three frames for the whole 300 ms, which proves nothing
// either way.
test("folds the sidebar without switching a page's layout mid-move", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 760 })
  await signIn(page, "/settings?section=general")
  // The page and at least one settings row: containers that switch.
  await expect(page.locator("main .fold-hold").nth(1)).toBeVisible()
  // The theme applied as the app starts turns transitions off for two
  // frames; a slow runner can still be inside them here, and a fold then
  // has nothing to seek.
  await expect(page.locator("html")).not.toHaveClass(/\btheme-switching\b/)
  const fold = async () => {
    const { rest, end, pages, moves, samples } = await page.evaluate(
      async () => {
        const sidebar = document.querySelector<HTMLElement>(
          "[data-slot=sidebar][data-state]"
        )!
        const edge = sidebar.querySelector("[data-slot=sidebar-container]")!
        const gap = sidebar.querySelector("[data-slot=sidebar-gap]")!
        const inset = document.querySelector("[data-slot=sidebar-inset]")!
        const containers = [...document.querySelectorAll("main *")].filter(
          (el) => getComputedStyle(el).containerType !== "normal"
        )
        const widths = () =>
          containers.map((el) => {
            const style = getComputedStyle(el)
            return Math.round(
              el.clientWidth -
                parseFloat(style.paddingLeft) -
                parseFloat(style.paddingRight)
            )
          })
        const rest = widths()
        const restPage = inset.getBoundingClientRect().width
        const state = sidebar.dataset.state
        document.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "b",
            ctrlKey: true,
            bubbles: true,
          })
        )
        // A key press is a discrete event: React commits it in a microtask.
        await Promise.resolve()
        if (sidebar.dataset.state === state) throw new Error("did not toggle")
        const transitions = document
          .getAnimations()
          .filter((a): a is CSSTransition => a instanceof CSSTransition)
        // What moves the sidebar, what moves the page, and what the hold is
        // sized from. Started by one style change before any frame, they
        // share a start time, so seeking them together is what a frame shows.
        const moves = (
          [
            [edge, "left"],
            [gap, "width"],
            [inset, "--fold-progress"],
          ] as const
        ).map(([target, property]) => {
          const move = transitions.find(
            (a) =>
              (a.effect as KeyframeEffect).target === target &&
              a.transitionProperty === property
          )
          const timing = move?.effect?.getTiming()
          return {
            property,
            timing:
              timing && `${timing.duration} ${timing.delay} ${timing.easing}`,
          }
        })
        const duration = Number(
          transitions
            .find(
              (a) =>
                (a.effect as KeyframeEffect).target === edge &&
                a.transitionProperty === "left"
            )
            ?.effect?.getTiming().duration ?? 0
        )
        for (const a of transitions) a.pause()
        const samples: {
          at: number
          page: number
          widths: number[]
        }[] = []
        for (let at = 0.05; at < 0.951; at += 0.05) {
          for (const a of transitions) a.currentTime = duration * at
          samples.push({
            at: Math.round(at * 100) / 100,
            page: inset.getBoundingClientRect().width,
            widths: widths(),
          })
        }
        for (const a of transitions) a.finish()
        return {
          rest,
          end: widths(),
          pages: [restPage, inset.getBoundingClientRect().width],
          moves,
          samples,
        }
      }
    )
    // The three move together, so the page is sampled mid-move.
    expect(
      new Set(moves.map((m) => m.timing)).size,
      JSON.stringify(moves)
    ).toBe(1)
    expect(moves[0].timing).toMatch(/^[1-9]/)
    expect(rest.length).toBeGreaterThan(1)
    const narrow = rest.map((w, i) => Math.min(w, end[i]))
    const [low, high] = [Math.min(...pages), Math.max(...pages)]
    expect(high - low).toBeGreaterThan(100)
    for (const sample of samples) {
      // On its way: neither where it was nor where it ends up.
      expect(sample.page, `page width at ${sample.at}`).toBeGreaterThan(low)
      expect(sample.page, `page width at ${sample.at}`).toBeLessThan(high)
      sample.widths.forEach((w, i) =>
        expect(
          Math.abs(w - narrow[i]),
          `container ${i} at ${sample.at} of the move: ${w}, beside the open sidebar ${narrow[i]}`
        ).toBeLessThanOrEqual(1)
      )
    }
    return end[0]
  }
  // Folded, the page settles wider; unfolded, back where it was.
  const page0 = await page
    .locator("main .fold-hold")
    .first()
    .evaluate((el) => el.clientWidth)
  expect(await fold()).toBeGreaterThan(page0)
  expect(await fold()).toBe(page0)
})
