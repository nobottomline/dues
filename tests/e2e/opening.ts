import { expect, type Page } from "@playwright/test"

/** How many evenly spaced points of an entrance are read, its end included. */
export const OPENING_STEPS = 12

/** Where a part of the popup stood at one point of the entrance. */
export type PartAt = {
  /** Its layout offset from the popup's top. */
  offset: number
  position: string
  scrollTop: number
}

/** The popup at one point of its entrance, or once it has ended. */
export type OpeningSample = {
  /** How far into the entrance, 0 to 1, or `"end"` once it has finished. */
  at: number | "end"
  height: number
  /** One entry for each part asked for, `null` while it is not there. */
  parts: (PartAt | null)[]
}

/**
 * Walks a popup's entrance on the entrance's own timeline and reads its
 * layout at evenly spaced points of it: the popup's layout height, and for
 * each part (a selector inside the popup) its place, its position and how
 * far it is scrolled. Then one more reading once the entrance has finished.
 *
 * The entrance is held from the moment the popup gets it, before it has
 * run a millisecond, and moved to each point in turn with a frame between
 * points, so effects, observers and timers the opening starts still run as
 * the walk goes on. A point is never read before as much real time has
 * passed since the entrance began: a change a timer makes during the
 * entrance is on screen by the point it belongs to, however fast frames
 * come. Reading on the frames a browser happens to paint instead leaves
 * the result to its frame rate: headless WebKit on a Linux runner paints a
 * few frames a second while a glass dialog opens, so a short entrance could
 * pass between two frames with nothing read.
 *
 * Only running animations with a length are held. The walk begins once
 * the popup has every part; a popup that is past its starting style with
 * nothing to hold showed up at once (or in 0 ms), which is a defect of its
 * own and fails at once, as does anything else that goes wrong in the walk.
 *
 * Places are read from layout offsets, not from bounding rects. While an
 * entrance runs on the compositor, WebKit works out a rect from the live
 * clock, to the millisecond, not from the frame's time: two rects read a
 * moment apart can differ by however far the sheet travels in between,
 * though nothing inside it moved.
 */
export const recordOpening = (page: Page, popup: string, parts: string[]) =>
  page.addInitScript(
    ({ popup, parts, steps }) => {
      type Sample = {
        at: number | "end"
        height: number
        parts: (null | {
          offset: number
          position: string
          scrollTop: number
        })[]
      }
      const samples: Sample[] = []
      const w = window as unknown as {
        openingSamples: Sample[]
        openingEnded?: boolean
        openingError?: string
      }
      w.openingSamples = samples

      const find = () => document.querySelector<HTMLElement>(popup)
      const read = (el: HTMLElement, at: Sample["at"]) =>
        samples.push({
          at,
          height: el.offsetHeight,
          parts: parts.map((sel) => {
            const part = el.querySelector<HTMLElement>(sel)
            if (!part) return null
            let offset = 0
            for (
              let node: HTMLElement | null = part;
              node && node !== el;
              node = node.offsetParent as HTMLElement | null
            )
              offset += node.offsetTop
            return {
              offset,
              position: getComputedStyle(part).position,
              scrollTop: part.scrollTop,
            }
          }),
        })
      const end = (a: Animation) =>
        Number(a.effect?.getComputedTiming().endTime ?? 0)
      /** Running, and over in a finite, non-zero time. */
      const entering = (a: Animation) =>
        a.playState === "running" && Number.isFinite(end(a)) && end(a) > 0

      // Every animation of the popup's own, held at the walk's point. One
      // that starts later in the walk (a transition the opening sets off a
      // frame in) joins it there.
      const held = new Set<Animation>()
      let time = 0
      let began = 0
      const hold = () => {
        const el = find()
        if (!el) return
        for (const a of el.getAnimations()) {
          if (held.has(a) || !entering(a)) continue
          a.pause()
          a.currentTime = time
          if (held.size === 0) began = performance.now()
          held.add(a)
        }
      }
      // Mutations are seen before the next frame, so an entrance is held
      // before it has moved, however late that frame comes.
      const watch = new MutationObserver(hold)
      watch.observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
      })

      const frame = () =>
        new Promise<void>((done) => requestAnimationFrame(() => done()))
      const walk = async () => {
        for (;;) {
          hold()
          const el = find()
          if (el && parts.every((sel) => el.querySelector(sel))) {
            if (held.size) break
            if (!el.hasAttribute("data-starting-style"))
              throw new Error("the popup showed up without an entrance")
          }
          await frame()
        }
        for (let step = 0; step <= steps; step++) {
          hold()
          for (const a of held) if (a.playState === "idle") held.delete(a)
          if (!held.size) throw new Error("the entrance was cancelled")
          const length = Math.max(...[...held].map(end))
          if (!(length > 0)) throw new Error("the entrance takes no time")
          time = (length * step) / steps
          // Not ahead of the real clock: timers the opening set run first.
          while (performance.now() - began < time) await frame()
          for (const a of held) a.currentTime = time
          read(find()!, step / steps)
          await frame()
        }
        watch.disconnect()
        for (const a of held) if (a.playState !== "idle") a.finish()
        while (find()?.getAnimations().some(entering)) await frame()
        await frame()
        read(find()!, "end")
        w.openingEnded = true
      }
      walk().catch((error: unknown) => {
        watch.disconnect()
        w.openingError = error instanceof Error ? error.message : String(error)
      })
    },
    { popup, parts, steps: OPENING_STEPS }
  )

/**
 * The readings of the entrance, once it has ended, checked to cover every
 * point of it. The walk takes a frame a point, which a slow runner paints
 * a few of a second, hence the wait longer than the usual one; a walk that
 * fails says why at once.
 */
export const openingSamples = async (page: Page) => {
  const state = () =>
    page.evaluate(() => {
      const w = window as unknown as {
        openingEnded?: boolean
        openingError?: string
      }
      return w.openingError ?? (w.openingEnded ? "ended" : "walking")
    })
  await expect
    .poll(state, {
      message: "the popup animates in, then stops",
      timeout: 15_000,
    })
    .not.toBe("walking")
  expect(await state(), "the walk through the entrance").toBe("ended")
  const samples = await page.evaluate(
    () =>
      (window as unknown as { openingSamples: OpeningSample[] }).openingSamples
  )
  expect(
    samples.map((s) => s.at),
    "every point of the entrance, then its end"
  ).toEqual([
    ...Array.from({ length: OPENING_STEPS + 1 }, (_, i) => i / OPENING_STEPS),
    "end",
  ])
  return samples
}

/**
 * The readings where the popup's height, or a part's place, position or
 * scroll, was not what it is once the entrance has ended, rounded for the
 * message.
 */
export const movedWhileOpening = (samples: OpeningSample[]) => {
  const last = samples.at(-1)!
  const same = (a: PartAt | null, b: PartAt | null) =>
    a === b ||
    (!!a &&
      !!b &&
      Math.abs(a.offset - b.offset) <= 1 &&
      a.position === b.position &&
      a.scrollTop === b.scrollTop)
  return samples
    .filter(
      (s) =>
        Math.abs(s.height - last.height) > 1 ||
        s.parts.some((p, i) => !same(p, last.parts[i] ?? null))
    )
    .map((s) => ({
      ...s,
      height: Math.round(s.height),
      parts: s.parts.map((p) => p && { ...p, offset: Math.round(p.offset) }),
    }))
}
