import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"

// Settings → API & agents → Connect: switching guides.
// Synthetic data only.

const top = (page: Page) =>
  page.evaluate(() => Math.round(document.scrollingElement!.scrollTop))

/** Picks a guide the way a press does, without scrolling to the chip. */
const pick = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true }).dispatchEvent("click")

test("keeps the page still when switching Connect guides", async ({
  page,
  browserName,
}) => {
  // A phone: the guides are long and the page scrolls.
  await page.setViewportSize({ width: 390, height: 700 })
  await signIn(page, "/settings?section=api")
  const chips = page.getByRole("radiogroup", { name: "Where to connect" })
  await expect(chips).toBeVisible()

  // Mid-page, and at the very end of the page, where a shorter guide would
  // pull the page up.
  for (const where of ["middle", "end"] as const) {
    await pick(page, "iPhone")
    await page.evaluate((end) => {
      const root = document.scrollingElement!
      root.scrollTop = end ? root.scrollHeight : 300
    }, where === "end")
    const before = await top(page)
    expect(before, where).toBeGreaterThan(0)
    for (const name of ["Claude Code", "Scripts", "Cursor", "iPhone"]) {
      await pick(page, name)
      await expect(page.getByRole("radio", { name, exact: true })).toBeChecked()
      expect(await top(page), `${where}: ${name}`).toBe(before)
    }
  }

  // Only the chosen guide can be reached: Tab from the chips never lands
  // in a hidden one. (Which controls Tab stops at depends on the system's
  // keyboard settings, so this follows focus rather than naming a button.)
  await pick(page, "Codex")
  await page.getByRole("radio", { name: "Codex", exact: true }).focus()
  const where = () =>
    page.evaluate(() => {
      const guide = document.activeElement?.closest("ol")
      if (!guide) return null
      return guide.hasAttribute("aria-hidden") ? "hidden" : guide.textContent
    })
  let reached = 0
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab")
    const inside = await where()
    if (inside === null) break
    expect(inside).not.toBe("hidden")
    expect(inside).toContain("codex mcp add")
    reached++
  }
  // Safari's Tab skips buttons and scrollable blocks unless Option is held.
  if (browserName === "chromium") expect(reached).toBeGreaterThan(0)
})

test("hides the previous guide at once when switching", async ({ page }) => {
  await signIn(page, "/settings?section=api")
  await pick(page, "Claude Code")
  await expect(
    page.getByRole("button", { name: "Token for Claude Code" })
  ).toBeVisible()

  // Buttons animate their colours. The guide just left must not take its
  // buttons' transition with it and linger over the new one meanwhile, so
  // look while such a transition would still be running.
  const shown = await page.evaluate(async () => {
    const radio = [
      ...document.querySelectorAll<HTMLElement>('[role="radio"]'),
    ].find((el) => el.textContent?.trim() === "iPhone")!
    radio.click()
    await new Promise((r) => setTimeout(r, 30))
    return [...document.querySelectorAll("button")]
      .filter((b) => b.textContent?.startsWith("Token for"))
      .filter((b) => getComputedStyle(b).visibility === "visible")
      .map((b) => b.textContent)
  })
  expect(shown).toEqual(["Token for iPhone"])
})
