import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"

// Keys typed right after ⌘K, before the search field has the focus: on a
// first opening its code is still on its way, and on any opening the focus
// lands a frame later. They used to reach the page, where N opened the
// payment form, or were lost, so Enter ran whatever matched the rest.
// Opens dialogs and cancels them; leaves no data behind.

const PALETTE = "Type a command or search…"

const COMMANDS = [
  ["Record spending", "Record spending"],
  ["Add payment", "New payment"],
  ["Add service", "Add service"],
] as const

async function shell(page: Page) {
  await signIn(page, "/")
  // The shortcut listens once the app shell is up.
  await expect(
    page.getByRole("button", { name: "Search…", exact: true })
  ).toBeVisible()
}

test("what is typed while search loads reaches it, and nothing reaches the page", async ({
  page,
}) => {
  await shell(page)
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let asked = 0
  await page.route(/\/assets\/command-menu-[^/]+\.js$/, async (route) => {
    asked++
    await held
    await route.continue()
  })
  await page.keyboard.press("ControlOrMeta+k")
  await expect.poll(() => asked).toBe(1)
  // "spending" has an N, the payment form's shortcut on the page; a typo
  // is taken back as it would be in the field.
  await page.keyboard.type("Record spendinx")
  await page.keyboard.press("Backspace")
  await page.keyboard.type("g")
  await page.keyboard.press("Enter")
  release()

  const palette = page.getByRole("dialog", { name: PALETTE })
  await expect(palette.getByRole("combobox")).toHaveValue("Record spending")
  await expect(palette.getByRole("combobox")).toBeFocused()
  // Nothing reached the page, and the Enter typed before anything was
  // listed ran nothing.
  await expect(page.getByRole("dialog", { name: "New payment" })).toHaveCount(0)
  await expect(
    page.getByRole("dialog", { name: "Record spending" })
  ).toHaveCount(0)
  await expect(
    palette.getByRole("option", { name: /^Record spending/ })
  ).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Enter")
  const form = page.getByRole("dialog", { name: "Record spending" })
  await expect(form).toBeVisible()
  await expect(palette).toBeHidden()
  await page.keyboard.press("Escape")
  await expect(form).toBeHidden()
})

test("Escape typed while search loads closes it", async ({ page }) => {
  await shell(page)
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let asked = 0
  await page.route(/\/assets\/command-menu-[^/]+\.js$/, async (route) => {
    asked++
    await held
    await route.continue()
  })
  await page.keyboard.press("ControlOrMeta+k")
  await expect.poll(() => asked).toBe(1)
  await page.keyboard.type("Add")
  await page.keyboard.press("Escape")
  const arrived = page.waitForResponse(/\/assets\/command-menu-[^/]+\.js$/)
  release()
  // The code arrives and mounts the closed palette, ready for next time.
  // Left open, the shortcut would close it and no field would show below.
  await arrived
  await page.keyboard.press("ControlOrMeta+k")
  await expect(
    page.getByRole("dialog", { name: PALETTE }).getByRole("combobox")
  ).toHaveValue("")
})

test("a press elsewhere while search loads closes it", async ({ page }) => {
  await shell(page)
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let asked = 0
  await page.route(/\/assets\/command-menu-[^/]+\.js$/, async (route) => {
    asked++
    await held
    await route.continue()
  })
  await page.keyboard.press("ControlOrMeta+k")
  await expect.poll(() => asked).toBe(1)
  await page.keyboard.type("Add")
  // The person moves on to the page: what they type there is theirs.
  await page.locator("#main-content").click({ position: { x: 4, y: 4 } })
  const arrived = page.waitForResponse(/\/assets\/command-menu-[^/]+\.js$/)
  release()
  await arrived
  await page.keyboard.press("n")
  await expect(page.getByRole("dialog", { name: "New payment" })).toBeVisible()
  await expect(page.getByRole("dialog", { name: PALETTE })).toHaveCount(0)
  await page.keyboard.press("Escape")
})

for (const [command, heading] of COMMANDS)
  test(`"${command}" typed at once after ⌘K runs with Enter`, async ({
    page,
  }) => {
    await shell(page)
    const palette = page.getByRole("dialog", { name: PALETTE })
    // Its code is here: only the frame before the focus lands is left.
    await page.keyboard.press("ControlOrMeta+k")
    await expect(palette).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(palette).toBeHidden()

    await page.keyboard.press("ControlOrMeta+k")
    await page.keyboard.type(command)
    await expect(palette.getByRole("combobox")).toHaveValue(command)
    await expect(
      palette.getByRole("option", { name: new RegExp(`^${command}`) })
    ).toHaveAttribute("aria-selected", "true")
    await page.keyboard.press("Enter")
    const form = page.getByRole("dialog", { name: heading })
    await expect(form).toBeVisible()
    await expect(palette).toBeHidden()
    await page.keyboard.press("Escape")
    await expect(form).toBeHidden()
  })

test.describe("on a tablet", () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true })

  test("search opened by touch types into its field", async ({ page }) => {
    await shell(page)
    await page.getByRole("button", { name: "Search…", exact: true }).tap()
    const field = page
      .getByRole("dialog", { name: PALETTE })
      .getByRole("combobox")
    await expect(field).toBeFocused()
    await page.keyboard.type("Add service")
    await expect(field).toHaveValue("Add service")
    await page.keyboard.press("Escape")
  })
})
