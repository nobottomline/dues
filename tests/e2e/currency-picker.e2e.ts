import { expect, test, type Locator, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import { pickerListGone, slowPickerFade } from "./picker-fade"

// The currency the spending totals are shown in, picked the way people do
// it. The throwaway server downloads no rates, so the list of currencies
// that can be added is answered here; adding one is a real settings write,
// put back after each test.

const CONVERTIBLE = ["CHF", "ISK", "NOK", "USD"]

/** Settings writes the page sent, so the reset can come after them. */
const writes: Promise<unknown>[] = []
const isWrite = (r: { method(): string; url(): string }) =>
  r.method() === "PATCH" && r.url().endsWith("/api/v1/settings")

test.beforeEach(async ({ page }) => {
  writes.length = 0
  page.on("request", (request) => {
    if (isWrite(request)) writes.push(request.response().catch(() => null))
  })
  await page.route("**/api/v1/fx/currencies", (route) =>
    route.fulfill({
      json: { currencies: CONVERTIBLE, complete: true, reading: false },
    })
  )
})

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === "skipped") return
  await Promise.allSettled(writes)
  const response = await page.request.patch("/api/v1/settings", {
    data: { displayCurrencies: [] },
  })
  expect(response.ok()).toBe(true)
})

// The run starts with the owner's tour done (global-setup.ts), so its
// invitation does not cover the page.
async function openSpending(page: Page) {
  await signIn(page, "/spending")
}

/** Signed in, with these currencies added to look at. */
async function withExtras(page: Page, codes: string[]) {
  await openSpending(page)
  const added = await page.request.patch("/api/v1/settings", {
    data: { displayCurrencies: codes },
  })
  expect(added.ok()).toBe(true)
  await page.reload()
}

/** Height once any transition running on it has ended. */
async function settledHeight(element: Locator) {
  return element.evaluate(async (el) => {
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    )
    await Promise.all(
      el.getAnimations({ subtree: true }).map((a) => a.finished)
    )
    return (el as HTMLElement).offsetHeight
  })
}

test("searches, adds and takes off a currency in its own field", async ({
  page,
}) => {
  await openSpending(page)
  const field = page.getByRole("combobox", { name: "Currency of the totals" })
  await expect(field).toHaveValue("USD")

  // The field lines up with the buttons beside it.
  const add = page.getByRole("button", { name: "Add", exact: true })
  const [fieldBox, addBox] = await Promise.all([
    field.locator("..").boundingBox(),
    add.boundingBox(),
  ])
  expect(fieldBox!.height).toBeCloseTo(addBox!.height, 0)
  expect(fieldBox!.y).toBeCloseTo(addBox!.y, 0)

  // One click opens the list with the ledger's currencies first.
  await field.click()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue("")
  await expect(field).toHaveAttribute("placeholder", "USD")
  const list = page.getByRole("listbox")
  const groups = list.getByRole("group")
  await expect(groups.nth(0)).toHaveAccessibleName("Your currencies")
  await expect(groups.nth(1)).toHaveAccessibleName("Add a currency")
  const chosen = list.locator('[role="option"][aria-selected="true"]')
  await expect(chosen).toContainText("USD")

  // The list keeps its height while a search narrows it, to nothing too.
  const popup = list.locator("xpath=../..")
  const full = await settledHeight(popup)
  await page.keyboard.type("zzz")
  await expect(page.getByText("No such currency")).toBeVisible()
  expect(await settledHeight(popup)).toBe(full)
  await field.fill("")

  // A currency is found by its name too, and Enter adds it. The list stays
  // open while the add is saved, and no second add starts meanwhile.
  await page.keyboard.type("swiss")
  const best = list.locator('[role="option"][data-highlighted]')
  await expect(best).toContainText("CHF")
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route("**/api/v1/settings", async (route) => {
    if (route.request().method() === "PATCH") await held
    await route.fallback()
  })
  try {
    const saved = page.waitForRequest(isWrite)
    await page.keyboard.press("Enter")
    expect((await saved).postData()).toContain('"CHF"')
    await expect(field).toHaveAttribute("aria-expanded", "true")
    const chf = list.getByRole("option", { name: /CHF/ })
    await expect(chf.locator("[data-slot=spinner]")).toBeVisible()
    await field.fill("nor")
    const nok = list.getByRole("option", { name: /NOK/ })
    await expect(nok).toHaveAttribute("aria-disabled", "true")
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Enter")
    expect(writes).toHaveLength(1)
  } finally {
    release()
  }
  // Once it can be shown, the totals are in it.
  await expect(field).toHaveAttribute("aria-expanded", "false")
  await expect(field).toHaveValue("CHF")
  await expect(field).toBeFocused()
  expect(writes).toHaveLength(1)

  // Typing into the closed field starts a new search.
  await page.keyboard.type("us")
  await expect(field).toHaveValue("us")
  await expect(best).toContainText("USD")
  await page.keyboard.press("Enter")
  await expect(field).toHaveValue("USD")

  // An added currency can be taken off with its button; pressing it does
  // not choose the row, and the list stays open.
  await field.click()
  const chf = list.getByRole("option", { name: /CHF/ })
  await expect(chf).toHaveAttribute(
    "aria-keyshortcuts",
    "Shift+Delete Shift+Backspace"
  )
  const removed = page.waitForRequest(isWrite)
  await chf.getByRole("button", { name: "Stop showing totals in CHF" }).click()
  expect((await removed).postData()).toContain('"displayCurrencies":[]')
  await expect(field).toHaveAttribute("aria-expanded", "true")
  await expect(field).toHaveAttribute("placeholder", "USD")
  await expect(
    list.getByRole("button", { name: "Stop showing totals in CHF" })
  ).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(field).toHaveValue("USD")
})

test("takes the highlighted currency off with Shift+Delete", async ({
  page,
}) => {
  await withExtras(page, ["NOK"])
  const field = page.getByRole("combobox", { name: "Currency of the totals" })
  await field.click()
  await page.keyboard.type("nok")
  const best = page.locator('[role="option"][data-highlighted]')
  await expect(best).toContainText("NOK")
  // Without Shift, Delete edits the search and leaves the list alone.
  await page.keyboard.press("Home")
  await page.keyboard.press("Delete")
  await expect(field).toHaveValue("ok")
  await page.keyboard.type("n")
  await expect(best).toContainText("NOK")
  // Selected text is the search's to cut.
  await page.keyboard.press("Shift+Home")
  await page.keyboard.press("Shift+Delete")
  await expect(field).toHaveValue("ok")
  expect(writes).toHaveLength(0)

  await field.fill("nok")
  await expect(best).toContainText("NOK")
  const removed = page.waitForRequest(isWrite)
  await page.keyboard.press("Shift+Delete")
  expect((await removed).postData()).toContain('"displayCurrencies":[]')
  // The search is left as typed, and the currency is offered to add again.
  await expect(field).toHaveValue("nok")
  const nok = page
    .getByRole("group", { name: "Add a currency" })
    .getByRole("option", { name: /NOK/ })
  await expect(nok).toBeVisible()

  // Keyboards without a forward Delete use Shift+Backspace, on an empty
  // search: with text in it, Backspace edits the search.
  await page.keyboard.press("Escape")
  await withExtras(page, ["NOK"])
  await field.click()
  await page.keyboard.type("nok")
  await expect(best).toContainText("NOK")
  await page.keyboard.press("Shift+Backspace")
  await expect(field).toHaveValue("no")
  await field.fill("")
  await expect(page.getByRole("listbox")).toBeVisible()
  // Down from the chosen USD to NOK, the row after it.
  await expect(best).toContainText("USD")
  await page.keyboard.press("ArrowDown")
  await expect(best).toContainText("NOK")
  const again = page.waitForRequest(isWrite)
  await page.keyboard.press("Shift+Backspace")
  expect((await again).postData()).toContain('"displayCurrencies":[]')
  await page.keyboard.press("Escape")
})

test("highlights the chosen currency again after a search", async ({
  page,
}) => {
  // The chosen currency is not first in the whole list, but is the only
  // row of the search that came before.
  await withExtras(page, ["CHF", "NOK"])
  const field = page.getByRole("combobox", { name: "Currency of the totals" })
  await field.click()
  await page.keyboard.type("nok")
  await page.keyboard.press("Enter")
  await expect(field).toHaveValue("NOK")

  await field.click()
  await page.keyboard.type("nok")
  await page.keyboard.press("Escape")
  await expect(field).toHaveAttribute("aria-expanded", "false")
  await expect(field).toHaveValue("NOK")
  // Reopened by keyboard once the list has gone, then by a click.
  await pickerListGone(page)
  await page.keyboard.press("ArrowDown")
  const best = page.locator('[role="option"][data-highlighted]')
  await expect(best).toContainText("NOK")
  await page.keyboard.press("Enter")
  await expect(field).toHaveValue("NOK")
  await field.click()
  await expect(best).toContainText("NOK")
  await page.keyboard.press("Escape")

  // The same, reopened while the list is still fading out.
  const fading = await slowPickerFade(page)
  for (const reopen of [
    () => page.keyboard.press("ArrowDown"),
    () => field.click(),
  ]) {
    await field.click()
    await page.keyboard.type("nok")
    await page.keyboard.press("Escape")
    await expect(fading).toHaveCount(1)
    await reopen()
    await expect(field).toHaveValue("")
    await expect(page.getByRole("option", { name: /CHF/ })).toBeVisible()
    await expect(best).toContainText("NOK")
    await page.keyboard.press("Escape")
    await pickerListGone(page)
  }

  // A search typed while the list fades out keeps its first letter.
  await field.click()
  await page.keyboard.type("zzz")
  await expect(page.getByText("No such currency")).toBeVisible()
  await page.keyboard.press("Escape")
  // The list fades out as it was.
  await expect(fading).toHaveCount(1)
  await expect(fading.getByText("No such currency")).toBeVisible()
  await page.keyboard.type("i")
  await expect(field).toHaveValue("i")
  await page.keyboard.type("sk")
  await expect(best).toContainText("ISK")
  await page.keyboard.press("Escape")
})

test("starts a new search with text pasted into the closed field", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Reads the clipboard")
  await openSpending(page)
  const field = page.getByRole("combobox", { name: "Currency of the totals" })
  await page.evaluate(() => navigator.clipboard.writeText("swiss"))
  await field.focus()
  await field.press("Home")
  await field.press("ControlOrMeta+V")
  await expect(field).toHaveValue("swiss")
  await expect(page.locator('[role="option"][data-highlighted]')).toContainText(
    "CHF"
  )
  await page.keyboard.press("Escape")
  await expect(field).toHaveValue("USD")
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 760 }, hasTouch: true })

  test("picks a currency in a bottom sheet with its own search", async ({
    page,
  }) => {
    await openSpending(page)
    const button = page.getByRole("button", {
      name: "Currency of the totals: USD",
    })
    await button.tap()
    const sheet = page.getByRole("dialog", { name: "Currency of the totals" })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole("option", { name: /ISK/ })).toBeVisible()
    const search = sheet.getByRole("combobox", {
      name: "Currency of the totals",
    })
    // The sheet keeps its height while the search narrows the list, to
    // nothing too.
    const before = await settledHeight(sheet)
    await search.fill("zzz")
    await expect(sheet.getByText("No such currency")).toBeVisible()
    expect(await settledHeight(sheet)).toBe(before)
    await search.fill("icel")
    await expect(sheet.getByRole("option")).toHaveCount(1)
    expect(await settledHeight(sheet)).toBe(before)
    const saved = page.waitForRequest(isWrite)
    await sheet.getByRole("option", { name: /ISK/ }).tap()
    expect((await saved).postData()).toContain('"ISK"')
    await expect(sheet).toBeHidden()
    const chosen = page.getByRole("button", {
      name: "Currency of the totals: ISK",
    })
    await expect(chosen).toBeVisible()

    // Opened again, the sheet starts from the whole list, after a pick and
    // after a search left without one.
    for (const leave of [
      () => sheet.getByRole("option", { name: /ISK/ }).tap(),
      () => page.keyboard.press("Escape"),
    ]) {
      await chosen.tap()
      await expect(search).toHaveValue("")
      await expect(sheet.getByRole("option", { name: /CHF/ })).toBeVisible()
      await search.fill("icel")
      await expect(sheet.getByRole("option")).toHaveCount(1)
      await leave()
      await expect(sheet).toBeHidden()
    }
    await chosen.tap()
    await expect(search).toHaveValue("")
    await expect(sheet.getByRole("option", { name: /CHF/ })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    await expect(chosen).toBeVisible()
  })
})
