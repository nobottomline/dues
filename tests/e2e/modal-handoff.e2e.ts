import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"

// A command in ⌘K that opens a dialog: the palette's scrim hands over to the
// dialog's without a dip (two crossfading scrims brightened the page by up
// to half, a visible flash), and a leaving panel keeps its content until it
// has gone (it used to fade out empty). Read from computed styles on every
// frame, so it does not depend on capture speed. Opens dialogs and cancels
// them; leaves no data behind.

type Sample = { dim: number; leaving: number[] }

/** Starts recording, every frame, the dim all scrims add up to. */
const record = (page: Page) =>
  page.evaluate(() => {
    const alpha = (color: string) => {
      const parts = color.match(/[\d.]+/g) ?? []
      return parts.length > 3 ? Number(parts[3]) : 1
    }
    const seen: Sample[] = []
    const w = window as unknown as { dims: Sample[]; stop: boolean }
    w.dims = seen
    w.stop = false
    const tick = () => {
      let clear = 1
      for (const el of document.querySelectorAll<HTMLElement>(
        '[data-slot$="-overlay"]'
      )) {
        const cs = getComputedStyle(el)
        if (el.hidden || cs.visibility === "hidden") continue
        clear *= 1 - Number(cs.opacity) * alpha(cs.backgroundColor)
      }
      const leaving = [
        ...document.querySelectorAll<HTMLElement>(
          ":is([role=dialog],[role=alertdialog])[data-closed]"
        ),
      ]
        .filter((el) => Number(getComputedStyle(el).opacity) > 0.05)
        .map((el) => el.innerText.trim().length)
      seen.push({ dim: 1 - clear, leaving })
      if (!w.stop) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

const stop = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { dims: Sample[]; stop: boolean }
    w.stop = true
    return w.dims
  })

/** Waits out every running animation (endless ones aside). */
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

const COMMANDS = [
  ["Record spending", "Record spending"],
  ["Add payment", "New payment"],
  ["Add service", "Add service"],
] as const

async function handOver(
  page: Page,
  command: string,
  heading: string,
  motion: "no-preference" | "reduce",
  phone: boolean
) {
  await page.emulateMedia({ reducedMotion: motion })
  await signIn(page, "/")
  const palette = page.getByRole("dialog", {
    name: "Type a command or search…",
  })
  if (phone) await page.getByRole("button", { name: "Search…" }).click()
  else {
    // The shortcut listens once the app shell is up.
    await expect(
      page.getByRole("button", { name: "Search…", exact: true })
    ).toBeVisible()
    await page.keyboard.press("ControlOrMeta+k")
  }
  await expect(palette).toBeVisible()
  await page.keyboard.type(command)
  const row = palette.getByRole("option", { name: new RegExp(`^${command}`) })
  await expect(row).toBeVisible()
  await settled(page)

  const full = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('[data-slot$="-overlay"]')!
    const parts = getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? []
    return parts.length > 3 ? Number(parts[3]) : 1
  })
  await expect(row).toHaveAttribute("aria-selected", "true")
  await record(page)
  await page.keyboard.press("Enter")
  const form = page.getByRole("dialog", { name: heading })
  await expect(form).toBeVisible()
  await expect(palette).toBeHidden()
  await settled(page)
  const opening = await stop(page)

  const dims = opening.map((s) => s.dim)
  expect(
    Math.min(...dims),
    `the dim stays at full strength (${full}) as the dialog takes over`
  ).toBeGreaterThan(full * 0.97)
  expect(Math.max(...dims), "two scrims never stack").toBeLessThan(full * 1.03)
  // The palette leaves with its rows on it, not as an empty panel.
  const left = opening.flatMap((s) => s.leaving)
  if (motion === "no-preference")
    expect(left.length, "the palette fades out").toBeGreaterThan(0)
  for (const length of left)
    expect(length, "the leaving palette keeps its rows").toBeGreaterThan(20)

  // Closing: the form leaves whole, then the dim fades away.
  const shown = await form.evaluate(
    (el) => (el as HTMLElement).innerText.trim().length
  )
  await record(page)
  await page.keyboard.press("Escape")
  await expect(form).toBeHidden()
  const closing = await stop(page)
  for (const length of closing.flatMap((s) => s.leaving))
    expect(length, "the leaving form keeps its content").toBeGreaterThan(
      shown * 0.8
    )
}

for (const motion of ["no-preference", "reduce"] as const)
  for (const [command, heading] of COMMANDS)
    test(`⌘K hands its dim to "${command}" without a flash (motion: ${motion})`, ({
      page,
    }) => handOver(page, command, heading, motion, false))

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  for (const [command, heading] of COMMANDS)
    test(`the search sheet hands its dim to "${command}" without a flash`, ({
      page,
    }) => handOver(page, command, heading, "no-preference", true))
})
