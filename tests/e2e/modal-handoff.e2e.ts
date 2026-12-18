import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"

// A command in ⌘K that opens a dialog: the palette's scrim hands over to the
// dialog's without a dip (two crossfading scrims brightened the page by up
// to half, a visible flash), and a leaving panel keeps its content until it
// has gone (it used to fade out empty). Read from computed styles, on a
// clock of the animations' own (see `record`), so it depends neither on
// capture speed nor on the frame rate. Opens dialogs and cancels them;
// leaves no data behind.

type Sample = { dim: number; leaving: number[] }

/**
 * Starts recording the dim all scrims add up to, and the content of every
 * panel on its way out.
 *
 * Every animation that starts from here on is held and moved on by a
 * sixtieth of a second of its own time each frame, then read: a 150 ms
 * fade is read about nine times however few frames the browser paints.
 * Read on the frames as they come, headless WebKit on a Linux runner,
 * which paints a few a second while glass panels cross, let the whole
 * fade pass between two of them. Timers and promises still run in real
 * time, and an animation's end still ends it: the panel leaves when its
 * fade is over, on this clock.
 */
const record = (page: Page) =>
  page.evaluate(() => {
    const alpha = (color: string) => {
      const parts = color.match(/[\d.]+/g) ?? []
      return parts.length > 3 ? Number(parts[3]) : 1
    }
    const seen: Sample[] = []
    const w = window as unknown as {
      dims: Sample[]
      stop: () => Sample[]
      moving: () => number
    }
    w.dims = seen

    // Each held animation and where on the clock it started. Only running
    // animations with a finite, non-zero length are held.
    const held = new Map<Animation, number>()
    let clock = 0
    const end = (a: Animation) =>
      Number(a.effect?.getComputedTiming().endTime ?? 0)
    const hold = () => {
      for (const a of document.getAnimations()) {
        if (
          held.has(a) ||
          a.playState !== "running" ||
          !Number.isFinite(end(a)) ||
          end(a) <= 0
        )
          continue
        held.set(a, clock - Number(a.currentTime ?? 0))
        a.pause()
      }
    }
    // Animations are created as styles change, between frames: held there
    // before they have moved, however late the next frame comes.
    const watch = new MutationObserver(hold)
    watch.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
    })
    hold()

    const read = () => {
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
    }

    // Each frame reads the clock's present, then moves it on: the first
    // reading is the moment the recording began.
    let stopped = false
    const tick = () => {
      if (stopped) return
      hold()
      for (const [a, start] of held) {
        if (a.playState === "idle") held.delete(a)
        else if (clock - start >= end(a)) {
          a.finish()
          held.delete(a)
        } else a.currentTime = clock - start
      }
      read()
      clock += 1000 / 60
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)

    w.moving = () => held.size
    w.stop = () => {
      stopped = true
      watch.disconnect()
      for (const a of held.keys()) if (a.playState !== "idle") a.finish()
      held.clear()
      return seen
    }
  })

const stop = (page: Page) =>
  page.evaluate(() => (window as unknown as { stop: () => Sample[] }).stop())

/**
 * Waits out every animation (endless ones aside): the running ones, and
 * those `record` holds, until its clock has taken them to their end.
 */
const settled = (page: Page) =>
  page.waitForFunction(
    () =>
      ((window as unknown as { moving?: () => number }).moving?.() ?? 0) ===
        0 &&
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
