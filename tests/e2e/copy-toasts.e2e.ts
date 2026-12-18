import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import { skipTour } from "./people"

// Copying on a server reached over plain HTTP on the local network, and the
// toasts that report it. Synthetic data only; nothing is added on the
// server (the invite link is answered by the test).

/**
 * The page as Safari sees a plain-HTTP server: no async Clipboard API, and
 * the editing copy allowed only while a click is being handled, not after
 * a network round trip. What the page writes is kept for the test to read.
 */
async function plainHttpSafari(page: Page) {
  await page.addInitScript(() => {
    const w = window as typeof window & { __copied?: string }
    Object.defineProperty(navigator, "clipboard", { value: undefined })
    Object.defineProperty(window, "ClipboardItem", { value: undefined })
    let inGesture = false
    for (const type of ["click", "keydown", "pointerup"])
      window.addEventListener(
        type,
        () => {
          inGesture = true
          setTimeout(() => (inGesture = false), 0)
        },
        true
      )
    const exec = Document.prototype.execCommand
    Document.prototype.execCommand = function (command, ...rest) {
      if (command === "copy" && !inGesture) return false
      return exec.call(this, command, ...rest)
    }
    const setData = DataTransfer.prototype.setData
    DataTransfer.prototype.setData = function (format, data) {
      w.__copied = data
      return setData.call(this, format, data)
    }
  })
}

/**
 * The welcome tour is put aside for this page only, whatever the owner's
 * tour state on the shared server (`global-setup.ts` marks it done, and
 * `flows.e2e.ts` asks for it again for its own test).
 */
async function withoutTour(page: Page) {
  await page.route("**/api/v1/me/tour", (route) =>
    route.fulfill({ status: 204 })
  )
  await skipTour(page)
}

const copied = (page: Page) =>
  page.evaluate(
    () => (window as typeof window & { __copied?: string }).__copied
  )

test("a copy button shows its check without the Clipboard API", async ({
  page,
}) => {
  await plainHttpSafari(page)
  await withoutTour(page)
  await signIn(page, "/settings?section=api")
  const button = page.getByRole("button", { name: "Copy address" }).first()
  await button.click()
  // The icon turns into a check; the focus stays on the button.
  await expect(button.locator(".lucide-check")).toHaveClass(/opacity-100/)
  await expect(button).toBeFocused()
  expect(await copied(page)).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\//)
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
})

test("a link the server makes is offered once to copy, and the toast closes", async ({
  page,
}) => {
  await plainHttpSafari(page)
  await withoutTour(page)
  await signIn(page, "/settings?section=server")
  const token = "Abcdefghijklmnopqrstuvwxyz012345"
  await page.route("**/api/v1/admin/invites", async (route) => {
    if (route.request().method() !== "POST") return route.continue()
    // A round trip: by the time it is back, Safari no longer counts the click.
    await new Promise((resolve) => setTimeout(resolve, 50))
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        id: "invite-test",
        token,
        expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
      }),
    })
  })
  const invite = page.getByRole("button", { name: "Invite person" })
  await invite.click()
  const toast = page.locator("[data-sonner-toast]")
  await expect(toast).toHaveCount(1)
  await expect(toast).toContainText("Ready to copy")
  // Twice is still one toast, not a stack of the same one.
  await invite.click()
  await expect(toast).toContainText(`/invite#${token}`)
  await page.waitForTimeout(300)
  await expect(toast).toHaveCount(1)
  // Its own button is a click the browser counts.
  await toast.getByRole("button", { name: "Copy", exact: true }).click()
  await expect(toast).toHaveText("Copied")
  expect(await copied(page)).toMatch(new RegExp(`/invite#${token}$`))
  // Every toast can be closed at once.
  await toast.hover()
  await toast.getByRole("button", { name: "Close notification" }).click()
  await expect(toast).toHaveCount(0)
})
