import { expect, test, type Page } from "@playwright/test"
import { ru } from "../../src/i18n/ru"
import { signIn } from "./owner-session"
import { pickerListGone, slowPickerFade } from "./picker-fade"

// The date and time zone pickers, driven the way people use them. Runs on
// the shared throwaway instance and leaves no data behind.

/**
 * Tests that change the workspace's zone say so; the hook puts it back on
 * UTC for the tests that follow, even after a failure or a timeout, and
 * reports its own failure apart from the test's.
 */
let changesZone = false
/** Saves of the settings the page sent, so the reset can come after them. */
const pendingSaves: Promise<unknown>[] = []
test.beforeEach(({ page }) => {
  pendingSaves.length = 0
  page.on("request", (request) => {
    if (
      request.method() === "PATCH" &&
      request.url().endsWith("/api/v1/settings")
    )
      pendingSaves.push(request.response().catch(() => null))
  })
})
test.afterEach(async ({ page }) => {
  if (!changesZone) return
  changesZone = false
  // A save the test sent may still be on its way; let it land first.
  await Promise.allSettled(pendingSaves)
  const response = await page.request.patch("/api/v1/settings", {
    data: { timeZone: "UTC" },
  })
  expect(response.ok()).toBe(true)
  expect(((await response.json()) as { timeZone: string }).timeZone).toBe("UTC")
})

/** Two frames on: what the page put off to the next frame has run. */
async function nextFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
  )
}

async function dismissTour(page: Page) {
  const skip = page
    .getByRole("dialog", { name: "Welcome to Dues" })
    .getByRole("button", { name: "Skip" })
  if (await skip.isVisible().catch(() => false)) await skip.click()
}

/**
 * The search field and the list point screen readers at the highlighted row,
 * or at nothing when no row is highlighted. cmdk 1.1.1 alone left the
 * attribute out until the first arrow key and, after typing, named a row the
 * search had removed.
 */
async function announcesHighlight(page: Page, step: string) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const row =
            document.querySelector('[cmdk-item][aria-selected="true"]')?.id ??
            null
          return ["[cmdk-input]", "[cmdk-list]"].every(
            (owner) =>
              document
                .querySelector(owner)
                ?.getAttribute("aria-activedescendant") === row
          )
        }),
      step
    )
    .toBe(true)
}

/**
 * Searches an open list and moves through it, announced at each step. The
 * search ends with a row highlighted: `best`, when what the list holds is
 * known by then.
 */
async function searchAnnounced(
  page: Page,
  list: string,
  query: string,
  best?: RegExp
) {
  const input = page.locator("[cmdk-input]")
  await expect(input).toBeFocused()
  await announcesHighlight(page, `${list}: on opening`)
  await page.keyboard.type(query)
  // The search moved the highlight; it is announced where it is now.
  const highlighted = page.locator('[cmdk-item][aria-selected="true"]')
  if (best) await expect(highlighted).toHaveText(best)
  else await expect(highlighted).toHaveCount(1)
  await announcesHighlight(page, `${list}: after typing "${query}"`)
  await page.keyboard.press("ArrowDown")
  await announcesHighlight(page, `${list}: after ArrowDown`)
  await page.keyboard.press("ArrowUp")
  await announcesHighlight(page, `${list}: after ArrowUp`)
  await page.keyboard.press("Escape")
  await expect(input).toBeHidden()
}

test("picks a payment date from the calendar, by keyboard too", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-03-18T12:00:00Z"))
  await signIn(page)
  await dismissTour(page)
  // Both the command menu and the inline service picker announce highlights.
  await page.locator("[data-tour=search]").click()
  await expect(page.locator('[cmdk-item][aria-selected="true"]')).toHaveCount(1)
  await searchAnnounced(page, "command menu", "sett", /^Settings/)
  await page
    .getByRole("button", { name: /Add payment/ })
    .first()
    .click()
  const service = page.getByRole("combobox", { name: "Service" })
  await service.focus()
  await service.press("Enter")
  await expect(service).toHaveAttribute("aria-expanded", "true")
  await expect(service).toBeFocused()
  // Service suggestions may land after the search; the row to create one is
  // there either way.
  await service.pressSequentially("net")
  for (const key of ["ArrowDown", "ArrowUp"]) {
    await service.press(key)
    await expect
      .poll(() =>
        service.evaluate((input) => {
          const list = document.getElementById(
            input.getAttribute("aria-controls") ?? ""
          )
          const active = document.getElementById(
            input.getAttribute("aria-activedescendant") ?? ""
          )
          return !!(
            active?.matches('[role="option"][data-highlighted]') &&
            list?.contains(active)
          )
        })
      )
      .toBe(true)
  }
  await service.press("Escape")
  await expect(service).toHaveAttribute("aria-expanded", "false")
  await expect(service).toBeFocused()
  const field = page.locator("#pf-date")
  await expect(field).toHaveText("Mar 18")

  // It opens on the chosen day, ready for the arrow keys.
  await field.click()
  const calendar = page.locator("[data-slot=calendar]")
  await expect(calendar).toBeVisible()
  await expect(page.locator(":focus")).toHaveAttribute("data-day", "3/18/2026")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("ArrowUp")
  await expect(page.locator(":focus")).toHaveAttribute("data-day", "3/10/2026")
  await page.keyboard.press("Enter")
  await expect(calendar).toBeHidden()
  await expect(field).toHaveText("Mar 10")
  await expect(field).toBeFocused()
  // Labelled by "Paid on", and the date itself is announced too.
  await expect(field).toHaveAccessibleDescription("Mar 10")

  // Every month is six weeks tall, so paging never makes the popup jump
  // to the other side of the field.
  await field.click()
  const popup = page.locator("[data-slot=popover-content]")
  // Layout height: the opening zoom does not count.
  const height = () => popup.evaluate((el) => (el as HTMLElement).offsetHeight)
  const first = await height()
  for (let i = 0; i < 12; i++) {
    await calendar.getByRole("button", { name: /previous month/i }).click()
    expect(await height()).toBe(first)
  }

  // Months and years from the caption, in the app's own select; another
  // year shows in full.
  const year = calendar.getByRole("combobox", { name: /year/i })
  await year.click()
  await page.getByRole("option", { name: "2024" }).click()
  // The calendar keeps its controls across months: focus stays put.
  await expect(year).toBeFocused()
  await expect(calendar).toBeVisible()
  await calendar.getByRole("combobox", { name: /month/i }).click()
  await page.getByRole("option", { name: "Feb" }).click()
  await calendar.getByRole("button", { name: /February 15th, 2024/ }).click()
  await expect(field).toHaveText("Feb 15, 2024")

  await field.click()
  await page.getByRole("button", { name: "Today", exact: true }).click()
  await expect(field).toHaveText("Mar 18")

  // The end of a covered period cannot come before its start.
  await page.getByRole("switch", { name: "Covers" }).click()
  await page.getByRole("button", { name: "Until" }).click()
  await expect(
    calendar.getByRole("button", { name: /March 17th, 2026/ })
  ).toBeDisabled()
  await expect(
    calendar.getByRole("button", { name: /March 19th, 2026/ })
  ).toBeEnabled()
})

test("leaves Enter to the input method while service search is composing", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Composition is driven with Chromium CDP"
  )
  await signIn(page, "/?add=payment")
  await dismissTour(page)
  const service = page.getByRole("combobox", { name: "Service" })
  await service.click()
  await service.fill("A new test service")
  await service.press("ArrowDown")
  await expect(service).toHaveAttribute("aria-activedescendant", /.+/)
  await service.evaluate((input) => {
    document.addEventListener("keydown", (event) => {
      if (event.target === input && event.key === "Enter" && event.isComposing)
        input.setAttribute("data-ime-enter", String(event.defaultPrevented))
    })
  })

  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send("Input.imeSetComposition", {
      text: "あ",
      selectionStart: 1,
      selectionEnd: 1,
    })
    await expect(service).toHaveValue(/あ$/)
    await page.keyboard.press("Enter")
    await expect(service).toHaveAttribute("data-ime-enter", "false")
    await expect(service).toHaveAttribute("aria-expanded", "true")
  } finally {
    await cdp.detach()
  }
})

test.describe(() => {
  // The service worker would answer from its precache, past page.route.
  test.use({ serviceWorkers: "block" })

  test("keeps focus in the calendar when its language arrives late", async ({
    page,
  }) => {
    // Hold back the Russian calendar names until a dropdown is in use.
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    // Its chunk is named by vite.config.ts (DATES_CHUNK).
    await page.route(/\/assets\/locale-dates-ru-[\w-]+\.js$/, async (route) => {
      const response = await route.fetch()
      const body = await response.text()
      if (body.includes("Выберите месяц")) await held
      await route.fulfill({ response, body })
    })
    await page.addInitScript(() => localStorage.setItem("dues.locale", "ru"))
    await signIn(page, "/?add=payment")
    await page.addLocatorHandler(
      page.getByRole("dialog", { name: ru["tour.invite.title"] }),
      (tour) => tour.getByRole("button", { name: ru["tour.skip"] }).click()
    )
    await page.locator("#pf-date").click()
    const calendar = page.locator("[data-slot=calendar]")
    const year = calendar.getByRole("combobox").nth(1)
    await year.focus()
    // Still English: the hold works, so the test does not pass vacuously.
    await expect(calendar.getByRole("grid")).toHaveAccessibleName(
      /^[A-Z][a-z]+ \d{4}$/
    )
    await expect(year).toBeFocused()
    release()
    await expect(calendar.getByRole("grid")).toHaveAccessibleName(
      /[а-я]+ \d{4}/
    )
    await expect(year).toBeFocused()
  })
})

test.describe(() => {
  test.use({ serviceWorkers: "block" })

  test("keeps a search steady when city data lands, then uses it", async ({
    page,
  }) => {
    // Hold the city data back while a search is already typed.
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(/\/assets\/cities-[\w-]+\.json$/, async (route) => {
      await held
      await route.continue()
    })
    try {
      await signIn(page, "/settings")
      await dismissTour(page)
      changesZone = true
      // The field is its own search.
      const field = page.getByRole("combobox", { name: "Time zone" })
      const best = page.locator('[role="option"][data-highlighted]')
      const pick = async (query: string, saved: string, row: RegExp) => {
        await field.click()
        await expect(field).toBeFocused()
        await page.keyboard.type(query)
        await expect(best).toHaveText(row)
        const save = page.waitForResponse(
          (r) =>
            r.request().method() === "PATCH" &&
            r.url().endsWith("/api/v1/settings")
        )
        await page.keyboard.press("Enter")
        expect((await save).request().postData()).toContain(`"${saved}"`)
      }

      // A zone named after its country: without the data the field says
      // "Aruba", with it the city, Oranjestad. That is the sign the data has
      // reached the page.
      await pick("aruba", "America/Aruba", /^Aruba/)
      await expect(field).toHaveValue("Aruba")

      await field.click()
      await expect(field).toBeFocused()
      await page.keyboard.type("india")
      // Without the data, only ids and zone names match: Indianapolis first.
      await expect(best).toContainText("Indianapolis")
      release()
      // The chosen zone's own label already uses the data...
      await expect(field).toHaveAttribute("placeholder", "Oranjestad")
      // ...but what is highlighted is what Enter takes: the list does not
      // move under the search that is being typed...
      await expect(best).toContainText("Indianapolis")
      await expect(page.getByRole("option").first()).toContainText(
        "Indianapolis"
      )
      // ...and the next keystroke searches the city data, where "india" is
      // a country.
      await page.keyboard.type(" ")
      await expect(best).toContainText("Kolkata")
      await page.keyboard.press("Escape")
    } finally {
      release()
    }
  })

  test("fills a search that found nothing once city data lands", async ({
    page,
  }) => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(/\/assets\/cities-[\w-]+\.json$/, async (route) => {
      await held
      await route.continue()
    })
    try {
      await signIn(page, "/settings")
      await dismissTour(page)
      const field = page.getByRole("combobox", { name: "Time zone" })
      await field.click()
      await expect(field).toBeFocused()
      await page.keyboard.type("san francisco")
      await expect(page.getByText("No such time zone")).toBeVisible()
      release()
      // No further keystroke needed: there was nothing to keep steady.
      await expect(page.getByRole("option").first()).toContainText(
        "San Francisco"
      )
      await page.keyboard.press("Escape")
    } finally {
      release()
    }
  })
})

/**
 * The search field points screen readers at the highlighted row, or at
 * nothing when no row is highlighted.
 */
async function announcesZone(page: Page, step: string) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const row =
            document.querySelector('[role="option"][data-highlighted]')?.id ??
            null
          const field = document.querySelector('input[role="combobox"]')
          return (field?.getAttribute("aria-activedescendant") ?? null)
            ? field?.getAttribute("aria-activedescendant") === row
            : row === null
        }),
      step
    )
    .toBe(true)
}

test("keeps the time zone list where the wheel left it", async ({ page }) => {
  // The city data loads when the picker first shows up; its arrival
  // re-centres an open list, so measure once it is in.
  const cities = page.waitForResponse(/\/assets\/cities-[\w-]+\.json$/)
  await signIn(page, "/settings")
  await dismissTour(page)
  changesZone = true
  const field = page.getByRole("combobox", { name: "Time zone" })
  await cities
  await field.click()
  const list = page.getByRole("listbox")
  await expect(
    list.locator('[role="option"][aria-selected="true"]')
  ).toBeVisible()
  await announcesZone(page, "on opening")
  const scrollTop = () => list.evaluate((el) => el.scrollTop)

  // Hovering highlights rows; it must not pull the list back to the
  // chosen zone, neither while scrolling nor after the pointer returns.
  const box = (await list.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 20)
  const before = await scrollTop()
  // Upwards: the chosen zone (UTC here) sits near the end of the list.
  await page.mouse.wheel(0, -600)
  await expect.poll(scrollTop).toBeLessThan(before - 300)
  const scrolled = await scrollTop()
  await page.mouse.move(box.x + box.width + 120, box.y - 60)
  await page.mouse.move(box.x + 40, box.y + 12, { steps: 4 })
  await page.mouse.move(box.x + 40, box.y + box.height - 12, { steps: 4 })
  expect(await scrollTop()).toBe(scrolled)

  // A search starts at its best match, and finds cities that are not zone
  // ids: San Francisco keeps Los Angeles time.
  await page.keyboard.type("san francisco")
  const best = list.getByRole("option").first()
  await expect(best).toContainText("San Francisco")
  await expect(best).toContainText("Pacific Time · Los Angeles")
  expect(await scrollTop()).toBe(0)
  await expect(best).toHaveAttribute("data-highlighted", "")
  await announcesZone(page, 'after typing "san francisco"')
  await page.keyboard.press("ArrowDown")
  await announcesZone(page, "after ArrowDown")
  await page.keyboard.press("ArrowUp")
  await expect(best).toHaveAttribute("data-highlighted", "")
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === "PATCH" && r.url().endsWith("/api/v1/settings")
  )
  await page.keyboard.press("Enter")
  await expect(field).toHaveValue("Los Angeles")
  expect((await saved).request().postData()).toContain("America/Los_Angeles")

  // UTC itself, found by typing it into the closed field reached by Tab:
  // the first letter opens the list and stays in the search.
  await page.keyboard.press("Shift+Tab")
  await page.keyboard.press("Tab")
  await expect(field).toBeFocused()
  await page.keyboard.type("utc")
  await expect(field).toHaveValue("utc")
  const reset = page.waitForResponse(
    (r) =>
      r.request().method() === "PATCH" && r.url().endsWith("/api/v1/settings")
  )
  await page.keyboard.press("Enter")
  expect((await reset).request().postData()).toContain('"UTC"')
  await expect(field).toHaveValue("UTC")

  // Still in the field after a pick, typing replaces the name.
  await expect(field).toBeFocused()
  await page.keyboard.type("tokyo")
  await expect(field).toHaveValue("tokyo")
  await expect(list.getByRole("option").first()).toContainText("Tokyo")
  await page.keyboard.press("Escape")
  await expect(field).toHaveValue("UTC")
  // And after Escape too.
  await page.keyboard.type("oslo")
  await expect(field).toHaveValue("oslo")
  await page.keyboard.press("Escape")
  await expect(field).toHaveValue("UTC")
})

test("highlights the chosen card again after a search", async ({ page }) => {
  await signIn(page)
  await dismissTour(page)
  const origin = new URL(page.url()).origin
  const ids: string[] = []
  try {
    for (const label of ["Picker card A", "Picker card B", "Picker card C"]) {
      const made = await page.request.post("/api/v1/methods", {
        data: { label, kind: "card", currency: "USD" },
        headers: { origin },
      })
      expect(made.ok()).toBe(true)
      ids.push(((await made.json()) as { id: string }).id)
    }
    await page.goto("/?add=payment")
    const card = page.locator("#pf-method")
    // The chosen card is not first in the whole list, but is the only row
    // of the search that came before.
    await card.click()
    await page.getByRole("option", { name: /Picker card C/ }).click()
    await expect(card).toHaveValue(/Picker card C/)
    await card.click()
    await page.keyboard.type("card c")
    await page.keyboard.press("Escape")
    await pickerListGone(page)
    await page.keyboard.press("ArrowDown")
    const best = page.locator('[role="option"][data-highlighted]')
    await expect(best).toHaveText(/Picker card C/)
    await page.keyboard.press("Escape")

    // The same, reopened while the list is still fading out, which it does
    // as it was: with the row to create what was typed.
    const fading = await slowPickerFade(page)
    for (const reopen of [
      () => page.keyboard.press("ArrowDown"),
      () => card.click(),
    ]) {
      await pickerListGone(page)
      await card.click()
      await page.keyboard.type("card c")
      await page.keyboard.press("Escape")
      await expect(fading.getByRole("option", { name: /Add/ })).toBeVisible()
      await reopen()
      await expect(
        page.getByRole("option", { name: /Picker card A/ })
      ).toBeVisible()
      await expect(best).toHaveText(/Picker card C/)
      await page.keyboard.press("Escape")
    }

    // A search typed into an empty field while its list fades out keeps
    // its first letter.
    const service = page.locator("#pf-service")
    await pickerListGone(page)
    await service.click()
    await page.keyboard.press("Escape")
    await expect(fading).toHaveCount(1)
    await page.keyboard.type("n")
    await expect(service).toHaveValue("n")
    await page.keyboard.press("Escape")
  } finally {
    for (const id of ids)
      await page.request.delete(`/api/v1/methods/${id}`, {
        headers: { origin },
      })
  }
})

test("keeps the time zone when its list reopens while fading out", async ({
  page,
}) => {
  await signIn(page, "/settings")
  await dismissTour(page)
  const field = page.getByRole("combobox", { name: "Time zone" })
  await expect(field).toHaveValue("UTC")
  const fading = await slowPickerFade(page)
  const saves: string[] = []
  page.on("request", (request) => {
    if (
      request.method() === "PATCH" &&
      request.url().endsWith("/api/v1/settings")
    )
      saves.push(request.url())
  })
  for (const reopen of [
    () => page.keyboard.press("ArrowDown"),
    () => field.click(),
  ]) {
    await pickerListGone(page)
    await field.click()
    await page.keyboard.type("tokyo")
    await expect(
      page.locator('[role="option"][data-highlighted]')
    ).toContainText("Tokyo")
    await page.keyboard.press("Escape")
    await expect(fading).toHaveCount(1)
    // The highlight the search left does not carry over to the whole list,
    // where Enter would take another zone: nothing is highlighted, or the
    // chosen zone is.
    await reopen()
    await expect(field).toHaveValue("")
    await expect(
      page.locator(
        '[role="option"][data-highlighted]:not([aria-selected="true"])'
      )
    ).toHaveCount(0)
    // The list is back on the chosen zone, not where the search left it.
    await expect(
      page.locator('[role="option"][aria-selected="true"]')
    ).toBeInViewport()
    await page.keyboard.press("Enter")
    // The keys go on from the chosen zone, not from the top of the list.
    const chosen = page.locator('[role="option"][aria-selected="true"]')
    const at = Number(await chosen.getAttribute("aria-posinset"))
    await page.keyboard.press("ArrowDown")
    const best = page.locator('[role="option"][data-highlighted]')
    await expect(best).toHaveCount(1)
    const next = Number(await best.getAttribute("aria-posinset"))
    expect(Math.abs(next - at)).toBeLessThanOrEqual(1)
    await page.keyboard.press("Escape")
    await expect(field).toHaveValue("UTC")
  }
  // Reopened without a search, the chosen zone may be highlighted; Enter
  // on it saves nothing.
  await pickerListGone(page)
  await field.click()
  await page.keyboard.press("Escape")
  await expect(fading).toHaveCount(1)
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(field).toHaveValue("UTC")
  expect(saves).toHaveLength(0)
})

test("shows no caret in a closed picker that keeps focus", async ({ page }) => {
  await signIn(page, "/settings")
  await dismissTour(page)
  changesZone = true
  const field = page.getByRole("combobox", { name: "Time zone" })
  const caret = () => field.evaluate((el) => getComputedStyle(el).caretColor)
  const hidden = "rgba(0, 0, 0, 0)"
  // Closed by its chevron, by Escape or by a pick, the field keeps focus
  // for the keys but reads as a select: no caret blinks before the chosen
  // name.
  const chevron = field.locator("xpath=following-sibling::button")
  for (const close of [
    () => chevron.click(),
    () => page.keyboard.press("Escape"),
    () => page.locator('[role="option"][aria-selected="true"]').click(),
  ]) {
    await pickerListGone(page)
    await field.click()
    await expect(page.getByRole("listbox")).toBeVisible()
    expect(await caret()).not.toBe(hidden)
    await close()
    await expect(page.getByRole("listbox")).toHaveCount(0)
    await expect(field).toBeFocused()
    await expect.poll(caret).toBe(hidden)
  }
  // Typing there searches, and the caret is back.
  await page.keyboard.type("tok")
  await expect(page.getByRole("listbox")).toBeVisible()
  await expect(field).toHaveValue("tok")
  expect(await caret()).not.toBe(hidden)
  await page.keyboard.press("Escape")
  await expect(field).toHaveValue("UTC")
})

test.describe(() => {
  // City names are held back below; a service worker would serve them
  // from its cache instead.
  test.use({ serviceWorkers: "block" })

  test("opens the time zone list on the chosen zone by the arrow keys", async ({
    page,
  }) => {
    await signIn(page)
    await dismissTour(page)
    // New York, whose place the city names move (UTC's they do not). The
    // zone goes back to UTC after the test.
    changesZone = true
    const moved = await page.request.patch("/api/v1/settings", {
      data: { timeZone: "America/New_York" },
      headers: { origin: new URL(page.url()).origin },
    })
    expect(moved.ok()).toBe(true)
    // City names reorder the list. Held back, they land while it is open.
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(/\/assets\/cities-[\w-]+\.json$/, async (route) => {
      await held
      await route.fallback()
    })
    const cities = page.waitForResponse(/\/assets\/cities-[\w-]+\.json$/)
    await page.goto("/settings")
    await dismissTour(page)
    const field = page.getByRole("combobox", { name: "Time zone" })
    const kept = /New York/
    await expect(field).toHaveValue(kept)
    const saves: string[] = []
    page.on("request", (request) => {
      if (
        request.method() === "PATCH" &&
        request.url().endsWith("/api/v1/settings")
      )
        saves.push(request.url())
    })
    const list = page.getByRole("listbox")
    const chosen = list.locator('[role="option"][aria-selected="true"]')
    // Reached without opening it, the field opens its list on the chosen zone
    // by an arrow key, and the list does not reorder under it as the city
    // names land.
    await field.focus()
    await expect(field).toHaveAttribute("aria-expanded", "false")
    await page.keyboard.press("ArrowDown")
    await expect(chosen).toHaveAttribute("data-highlighted", "")
    release()
    await (await cities).finished()
    await nextFrames(page)
    await expect(chosen).toHaveAttribute("data-highlighted", "")
    await page.keyboard.press("Enter")
    await expect(field).toHaveAttribute("aria-expanded", "false")
    await expect(field).toHaveValue(kept)
    // Once a list has gone (not while one fades out), the arrow keys open it
    // on the chosen zone, which Enter at once keeps, before the list has
    // scrolled to it.
    for (const key of ["ArrowUp", "ArrowDown"]) {
      await pickerListGone(page)
      await page.keyboard.press(key)
      await page.keyboard.press("Enter")
      await expect(field).toHaveAttribute("aria-expanded", "false")
      await expect(field).toHaveValue(kept)
    }
    // However the list is scrolled, Enter takes the highlighted zone.
    await pickerListGone(page)
    await page.keyboard.press("ArrowDown")
    await expect(chosen).toHaveAttribute("data-highlighted", "")
    // After the opening brings the row into view, a frame later.
    await nextFrames(page)
    await list.evaluate((element) => {
      element.scrollTop = 0
    })
    await expect(list.getByRole("option").first()).toBeInViewport()
    await expect(chosen).not.toBeInViewport()
    await page.keyboard.press("Enter")
    await expect(field).toHaveAttribute("aria-expanded", "false")
    await expect(field).toHaveValue(kept)
    expect(saves).toHaveLength(0)
  })
})

test("choosing the chosen service again keeps its plan", async ({ page }) => {
  await signIn(page)
  await dismissTour(page)
  const origin = new URL(page.url()).origin
  const made = await page.request.post("/api/v1/services", {
    data: { name: "Picker service" },
    headers: { origin },
  })
  expect(made.ok()).toBe(true)
  const { id } = (await made.json()) as { id: string }
  try {
    const plan = await page.request.post("/api/v1/plans", {
      data: { serviceId: id, name: "Picker plan" },
      headers: { origin },
    })
    expect(plan.ok()).toBe(true)
    await page.goto("/?add=payment")
    const service = page.locator("#pf-service")
    const planField = page.locator("#pf-plan")
    // Erasing a search in the empty field leaves its list open.
    await service.click()
    await page.keyboard.type("p")
    await page.keyboard.press("Backspace")
    await expect(service).toHaveValue("")
    await expect(service).toHaveAttribute("aria-expanded", "true")
    await page.getByRole("option", { name: "Picker service" }).click()
    await planField.click()
    await page.getByRole("option", { name: "Picker plan" }).click()
    await expect(planField).toHaveValue("Picker plan")
    // The chosen row, by click and by Enter.
    await service.click()
    const chosen = page.getByRole("option", {
      name: "Picker service",
      selected: true,
    })
    await chosen.click()
    await expect(planField).toHaveValue("Picker plan")
    await service.click()
    await page.keyboard.type("picker serv")
    await expect(chosen).toHaveAttribute("data-highlighted", "")
    await page.keyboard.press("Enter")
    await expect(service).toHaveValue("Picker service")
    await expect(planField).toHaveValue("Picker plan")
  } finally {
    await page.request.delete(`/api/v1/services/${id}`, {
      headers: { origin },
    })
  }
})
