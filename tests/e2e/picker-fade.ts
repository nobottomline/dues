import { expect, type Page } from "@playwright/test"

/**
 * Stretches a picker list's closing fade, so a test can act while it is
 * still fading out. Returns the locator of a list that is fading out.
 */
export async function slowPickerFade(page: Page) {
  await page.addStyleTag({
    content:
      "[data-closed]:has([role=listbox]) { animation-duration: 1500ms !important }",
  })
  // The popup, not its positioner: only the popup has an ending style.
  return page.locator("[data-ending-style]:has([role=listbox])")
}

/** The list has left the page, not only the accessibility tree. */
export async function pickerListGone(page: Page) {
  await expect(page.locator("[role=listbox]")).toHaveCount(0)
}
