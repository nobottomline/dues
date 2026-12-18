import { autoUpdate, type Placement } from "@floating-ui/dom"
import { XIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Spinner } from "@/components/ui/spinner"
import { DESKTOP_QUERY } from "@/hooks/use-mobile"
import { useI18n } from "@/i18n"
import type { Step } from "./product-tour"

/*
 * A step of the product tour on screen, loaded when the tour starts: the
 * placement it needs is of no use to anyone else.
 *
 * Every measurement here is in the frame's own CSS pixels. The frame is
 * fixed over the whole viewport, so those are exactly the pixels `left`,
 * `top` and `width` are read in, whatever a browser's zoom, a page's CSS
 * `zoom` or Safari's pinch has done to the size of one of them. Rects come
 * in device-facing pixels instead, so everything taken from one is divided
 * by the frame's own scale on the way in.
 *
 * A pinch is the one thing the frame cannot see: it leaves the layout alone
 * and shows a window of it, which it then moves about, so a fixed frame
 * still covers the whole page while only part of it is on screen. Every
 * step is laid out inside that window (`visible`), not inside the frame.
 */

/** The first of a list of anchors that is on screen. */
function firstVisible(ids: string[]): HTMLElement | null {
  for (const id of ids)
    for (const el of document.querySelectorAll<HTMLElement>(
      `[data-tour="${id}"]`
    )) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0 && el.getClientRects().length > 0)
        return el
    }
  return null
}

/**
 * What a step may point at: the whole section first, then smaller parts of
 * it, down to the least that still carries what the step says. A screen
 * with no room for both the section and a card worth reading works its way
 * along this list. On a phone the page-wide band at the head of it is left
 * out, since it runs to both edges of the screen.
 */
function targetsOf(step: Step, wide: boolean): HTMLElement[] {
  const tiers = wide
    ? [step.targets, step.narrow, step.compact]
    : [step.narrow ?? step.targets, step.compact]
  const found: HTMLElement[] = []
  for (const tier of tiers) {
    const el = tier && firstVisible(tier)
    if (el && !found.includes(el)) found.push(el)
  }
  return found
}

/**
 * How many device pixels the frame's own CSS pixel covers. Safari's pinch
 * zoom reports rects against the visual viewport while fixed elements are
 * placed against the layout one, and CSS zoom scales rects but not the
 * pixels styles are written in; measuring the frame both ways tells them
 * apart.
 */
function scaleOf(frame: HTMLElement) {
  const f = frame.getBoundingClientRect()
  // The computed width keeps fractions; offsetWidth would round them.
  return f.width / (parseFloat(getComputedStyle(frame).width) || f.width) || 1
}

/** Where `el` sits inside `frame`, in the frame's own CSS pixels. */
function within(frame: HTMLElement, el: HTMLElement) {
  const f = frame.getBoundingClientRect()
  const r = el.getBoundingClientRect()
  const scale = scaleOf(frame)
  return {
    x: (r.left - f.left) / scale,
    y: (r.top - f.top) / scale,
    width: r.width / scale,
    height: r.height / scale,
  }
}

/**
 * How many of the pixels the page is laid out in — the ones a scroll and the
 * visual viewport are counted in — go into one of the frame's own CSS
 * pixels. Only a CSS `zoom` parts the two: a pinch leaves the layout
 * untouched, and the browser's own zoom moves both together. Read from the
 * layout itself rather than from a rect, which a pinch may scale.
 */
function layoutScale(frame: HTMLElement) {
  const own = parseFloat(getComputedStyle(frame).height)
  const page = document.documentElement.clientHeight
  return own > 0 && page > 0 ? page / own : 1
}

/** Room between the target and the edge drawn around it. */
const PAD = 6
/** That edge: one hairline, just outside the room. */
const LINE = 1
/** Room between the edge and the card beside it. */
const GAP = 10
/** The card's distance from the screen's edges. */
const EDGE = 12
/** The card beside a section, at the width it reads best. */
const CARD_WIDTH = 340
/** A docked card on a phone held sideways stops at a readable width. */
const DOCK_WIDTH = 560

let insetFor = ""
let insetCache = 0
/**
 * The wider of the screen's side safe areas: a phone on its side keeps a
 * docked card clear of its notch. Read off a probe, since script cannot
 * read env() directly.
 */
function sideInset(): number {
  // Laid out on every frame of a step; the insets change only with the
  // window's shape.
  const key = `${window.innerWidth}x${window.innerHeight}`
  if (key === insetFor) return insetCache
  const probe = document.createElement("div")
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)"
  document.body.append(probe)
  const style = getComputedStyle(probe)
  const inset = Math.max(
    parseFloat(style.paddingLeft) || 0,
    parseFloat(style.paddingRight) || 0
  )
  probe.remove()
  insetFor = key
  insetCache = inset
  return inset
}

/**
 * The least room a card can be read in at all, whatever it says: a floor
 * under the height it measures for itself.
 */
const CARD_FLOOR = 96
/** A screen shorter than this gets the card's compact spacing. */
const TIGHT_HEIGHT = 560
/** The gap between the two buttons, and the lead button's own sides. */
const FOOT_GAP = 8
const LEAD_PAD = 32
/**
 * The card's corner radius (`rounded-2xl`). The arrow keeps clear of it: an
 * arrow standing on the curve leaves a notch between its base and the card.
 */
const CARD_RADIUS = 16
/** Half the arrow's base, which is centred on the point it marks. */
const TIP_HALF = 8
/** How far the arrow stands out of the card. */
const TIP_DEPTH = 8
/**
 * How far the arrow's centre stays from the card's corners: its base, and a
 * few pixels of straight edge, clear of the curve.
 */
const TIP = CARD_RADIUS + TIP_HALF + 4
/** The card's hairline, which the arrow's base covers and carries on. */
const HAIRLINE = 1
/** Frames a scroll stands still before it is taken to have stopped. */
const SCROLL_REST_FRAMES = 6
/** How long a step waits for its section to appear before giving up. */
const WAIT_STEP_MS = 60
const WAIT_MAX = 40
/** After this many tries the wait is long enough to be worth showing. */
const WAIT_SLOW = 6

/** The target's corners, so the cutout runs concentric to them. */
function cornerOf(el: HTMLElement) {
  // Square ones have no shape of their own: give them a soft corner.
  return parseFloat(getComputedStyle(el).borderTopLeftRadius) || 8
}

/** A rounded rectangle as path commands. */
function roundRect(x: number, y: number, w: number, h: number, k: number) {
  return `M${x + k} ${y}H${x + w - k}A${k} ${k} 0 0 1 ${x + w} ${y + k}V${y + h - k}A${k} ${k} 0 0 1 ${x + w - k} ${y + h}H${x + k}A${k} ${k} 0 0 1 ${x} ${y + h - k}V${y + k}A${k} ${k} 0 0 1 ${x + k} ${y}Z`
}

/**
 * The arrow on one side of the card, as an outline to stroke and a fill
 * that also runs a little way into the card. The fill covers the card's own
 * hairline where the arrow leaves it, and the stroke carries that hairline
 * on along the arrow's two sides, so card and arrow read as one shape with
 * no seam across the arrow's base. Drawn pointing up and turned for the
 * other sides; `w` × `h` is the box it is drawn in.
 */
function arrowShape(side: Side) {
  const b = TIP_HALF * 2
  // Tip at the top, the base along the card's hairline, and the fill on
  // over that hairline to just inside the card's edge.
  const tip = 0.5
  const base = TIP_DEPTH + 0.5
  const deep = base + HAIRLINE
  const up = {
    line: `M0 ${base}L${b / 2} ${tip}L${b} ${base}`,
    fill: `M0 ${base}L${b / 2} ${tip}L${b} ${base}L${b} ${deep}L0 ${deep}Z`,
  }
  const turn = (d: string, f: (x: number, y: number) => [number, number]) =>
    d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => f(+x, +y).join(" "))
  const map: Record<Side, (x: number, y: number) => [number, number]> = {
    // The card under the section: the arrow on its top edge, pointing up.
    bottom: (x, y) => [x, y],
    top: (x, y) => [b - x, deep - y],
    // The card to the section's right: the arrow on its left edge.
    right: (x, y) => [y, b - x],
    left: (x, y) => [deep - y, x],
  }
  const across = side === "top" || side === "bottom"
  return {
    line: turn(up.line, map[side]),
    fill: turn(up.fill, map[side]),
    w: across ? b : deep,
    h: across ? deep : b,
    /**
     * How far the box stands outside the card's edge: the stroke along the
     * base lines up with the card's hairline, which lies just outside it.
     */
    out: base + 0.5,
  }
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches

/** Keeps `v` between the two bounds, the upper one winning if they cross. */
const clamp = (v: number, lo: number, hi: number) =>
  hi < lo ? hi : Math.min(Math.max(v, lo), hi)

type Side = "top" | "right" | "bottom" | "left"
type Box = { x: number; y: number; width: number; height: number }

/**
 * The part of the frame the person can really see, in the frame's own CSS
 * pixels. Pinched in, that is a window of the page the browser moves about
 * on its own; on a phone the same window is what the on-screen keyboard
 * leaves. Without it a step is laid out across a page the screen only shows
 * a corner of, and its card — and the button that leads on — sits off
 * screen with no way to reach it.
 */
function visible(frame: HTMLElement): Box {
  const whole = within(frame, frame)
  const vv = window.visualViewport
  if (!vv) return whole
  const px = layoutScale(frame)
  const width = Math.min(vv.width / px, whole.width)
  const height = Math.min(vv.height / px, whole.height)
  // A browser with nothing useful to say about it is taken at the frame's
  // own word, rather than a step squeezed into a window of no size.
  if (!(width > 1) || !(height > 1)) return whole
  return {
    x: clamp(vv.offsetLeft / px, 0, Math.max(0, whole.width - width)),
    y: clamp(vv.offsetTop / px, 0, Math.max(0, whole.height - height)),
    width,
    height,
  }
}

/** The sides tried after the step's own, in order. */
const SIDES: Side[] = ["bottom", "top", "right", "left"]

/**
 * What it takes to bring a section into the room between two lines, and
 * nothing when it is there already, so a step already in view scrolls
 * nothing. A section taller than the room is taken by its head, which is
 * what the step is about.
 */
function into(hole: Box, top: number, foot: number) {
  if (foot - top < 48) return 0
  if (hole.height > foot - top)
    return hole.y < top || hole.y > foot ? hole.y - top : 0
  return hole.y < top
    ? hole.y - top
    : hole.y + hole.height > foot
      ? hole.y + hole.height - foot
      : 0
}

/**
 * Where the card goes beside the window around a section, in the frame's
 * own CSS pixels: the first side with room for the whole card, the step's
 * own side first. Null when no side has the room, and the card docks at the
 * foot of the screen instead.
 *
 * `view` is the window on screen rather than the whole frame, so a pinched
 * page measures every side against what the person can see. A side is only
 * taken when the card fits beyond the section in full, so the two never
 * overlap; across that side the card is held inside the screen.
 */
function beside(
  view: Box,
  stage: number,
  hole: Box,
  card: { width: number; height: number },
  placement: Placement | undefined
): { side: Side; x: number; y: number; arrow: number } | null {
  const away = GAP + LINE
  // Under the app bar is no room for the card, and a section the person
  // has scrolled all but away under it leaves nothing to point at: the
  // window around it is closed, and an arrow would point at the bar.
  const head = stage + EDGE
  const foot = view.y + view.height - EDGE
  if (hole.y + hole.height < stage + PAD * 2 || hole.y > foot) return null
  const left = view.x + EDGE
  const right = view.x + view.width - EDGE
  const want = (placement?.split("-")[0] ?? "bottom") as Side
  const align = placement?.split("-")[1]
  for (const side of [want, ...SIDES.filter((s) => s !== want)]) {
    const room =
      side === "top"
        ? hole.y - stage - EDGE
        : side === "bottom"
          ? foot - hole.y - hole.height
          : side === "left"
            ? hole.x - left
            : right - hole.x - hole.width
    const upright = side === "top" || side === "bottom"
    if (room - away < (upright ? card.height : card.width)) continue
    if (upright) {
      const y =
        side === "top"
          ? hole.y - away - card.height
          : hole.y + hole.height + away
      // The room was measured from the window, which a scroll can have
      // carried off the screen: what it leads to has to be on the screen
      // too.
      if (y < head || y + card.height > foot) continue
      const start =
        align === "end"
          ? hole.x + hole.width - card.width
          : align === "start"
            ? hole.x
            : hole.x + (hole.width - card.width) / 2
      const x = clamp(start, left, right - card.width)
      return {
        side,
        x,
        y,
        arrow: clamp(hole.x + hole.width / 2 - x, TIP, card.width - TIP),
      }
    }
    const x =
      side === "left" ? hole.x - away - card.width : hole.x + hole.width + away
    if (x < left || x + card.width > right) continue
    const hi = foot - card.height
    const start =
      align === "end"
        ? hole.y + hole.height - card.height
        : align === "start"
          ? hole.y
          : hole.y + (hole.height - card.height) / 2
    const y = clamp(start, Math.min(stage + EDGE, hi), hi)
    return {
      side,
      x,
      y,
      arrow: clamp(hole.y + hole.height / 2 - y, TIP, card.height - TIP),
    }
  }
  return null
}

/**
 * The step on screen: the page blurred and dimmed except a clear window
 * around the section it is about, a hairline of the theme's accent around
 * that window, and the card next to it — beside the section where there is
 * room for it, docked at the foot of the screen where there is not, with
 * the section held in the room above. Between steps nothing travels across
 * the screen: the window and the card show up in their new places and fade
 * in.
 */
export function Spotlight({
  step,
  pending,
  index,
  total,
  lead,
  leadShort,
  onPrev,
  onNext,
  onClose,
  onMissing,
}: {
  step: Step
  /**
   * The step's page is still on its way. Nothing of it is on screen yet, so
   * the glass stays whole: a window cut now would belong to the page before.
   */
  pending: boolean
  index: number
  total: number
  /** What the button leading on says, naming where it goes. */
  lead: string
  /** The same button on a card with no room for that name. */
  leadShort: string
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  /** The step's section never appeared, however long it was waited for. */
  onMissing: () => void
}) {
  const { t } = useI18n()
  const frame = useRef<HTMLDivElement>(null)
  const veil = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const tip = useRef<SVGSVGElement>(null)
  const tipFill = useRef<SVGPathElement>(null)
  const tipLine = useRef<SVGPathElement>(null)
  const wait = useRef<HTMLDivElement>(null)
  // Everything the card holds. On a screen too short for the card's own
  // frame this is what scrolls, heading and buttons together.
  const column = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLParagraphElement>(null)
  const foot = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  // Whether the step's own section is on screen with a window cut around
  // it. Until it is, there is nothing to read and nothing to step away
  // from, and the keys that move through the walk say nothing.
  const anchored = useRef(false)
  // Held in a ref, not read as a dependency: the step is laid out again
  // when it changes or the screen does, never because the walk around it
  // drew itself afresh.
  const missing = useRef(onMissing)
  useEffect(() => {
    missing.current = onMissing
  }, [onMissing])
  const mirror = useRef<HTMLSpanElement>(null)
  // The lead button falls back to a short name when the row it shares with
  // Back has no room for the long one. Kept in a ref as well: the layout
  // reads it back within the pass that changes it.
  const [short, setShort] = useState(false)
  const shortened = useRef(false)
  // The layout (a card beside the section, or docked) decides which anchor
  // counts; a screen too small for either way docks whatever it is.
  const [wide, setWide] = useState(
    () => window.matchMedia(DESKTOP_QUERY).matches
  )
  // The step's section may still be arriving with its page: it is looked
  // for again until it is here, and the step is said without a window if it
  // never comes.
  const [attempt, setAttempt] = useState(0)
  // The section the step was laid out around can go away under it — a
  // background refresh redrawing the page, an error taking its place. Each
  // bump looks for it again from the start.
  const [rescan, setRescan] = useState(0)
  const [shown, setShown] = useState({ step, pending })
  if (shown.step !== step || shown.pending !== pending) {
    // A new step, or one whose page has just arrived, looks for its own
    // section from the start: the wait is counted from the page being here,
    // not from the step being chosen.
    setShown({ step, pending })
    setAttempt(0)
  }

  useLayoutEffect(() => {
    const box = frame.current
    const glass = veil.current
    const line = ring.current
    const el = card.current
    if (!box || !glass || !line || !el) return
    // The card is hidden until placed, and a hidden button takes no focus:
    // it shows, eases in from just beside its place and focuses the button
    // that leads on, unless focus is already in it (the same step laid out
    // again after a resize).
    let entered = false

    /** The card's compact spacing, on a screen with no height to spare. */
    const setTight = (on: boolean) => {
      if (on) el.setAttribute("data-tight", "")
      else el.removeAttribute("data-tight")
    }

    /**
     * The name the button leading on has room for. Measured against the row
     * it shares with Back rather than against the button itself, so the
     * short name it falls back to cannot widen the row and bring the long
     * one straight back.
     */
    const name = () => {
      const row = foot.current
      const whole = mirror.current
      if (!row || !whole) return
      const room =
        row.clientWidth -
        (back.current ? back.current.offsetWidth + FOOT_GAP : 0) -
        LEAD_PAD
      const want = whole.scrollWidth > room
      if (want === shortened.current) return
      shortened.current = want
      // The card says something else now, so what it measured no longer
      // stands.
      own = null
      setShort(want)
    }

    const show = (side?: Side) => {
      name()
      // What the step says is reachable from the keyboard when there is
      // more of it than the card can hold at once — and on a screen with no
      // room for the card's own frame, where the whole card scrolls
      // instead, that one scroll carries the heading and the buttons too.
      const cramped = el.hasAttribute("data-cramped")
      const text = body.current
      if (text) {
        if (!cramped && text.scrollHeight > text.clientHeight + 1)
          text.tabIndex = 0
        else text.removeAttribute("tabindex")
      }
      const col = column.current
      const scroller =
        col && cramped && col.scrollHeight > col.clientHeight + 1 ? col : null
      if (col) {
        if (scroller) col.tabIndex = 0
        else col.removeAttribute("tabindex")
      }
      el.style.visibility = "visible"
      // A card that has to be scrolled opens at its heading, so the step is
      // read before the button that leads on: focus goes to what scrolls,
      // from where Tab reaches both buttons and an arrow key still steps
      // through the walk.
      if (!el.contains(document.activeElement))
        (scroller ?? next.current)?.focus({ preventScroll: true })
      if (entered || calm()) return
      entered = true
      const d = 4
      const [dx, dy] =
        side === "bottom"
          ? [0, d]
          : side === "top"
            ? [0, -d]
            : side === "right"
              ? [d, 0]
              : side === "left"
                ? [-d, 0]
                : [0, 0]
      el.animate(
        side
          ? [
              { opacity: 0, transform: `translate(${dx}px, ${dy}px)` },
              { opacity: 1, transform: "none" },
            ]
          : [{ opacity: 0 }, { opacity: 1 }],
        { duration: 220, easing: "cubic-bezier(0.2, 0, 0, 1)" }
      )
    }

    /**
     * The whole frame, the window of it on screen — the two differ only
     * under a pinch — and the room under whatever is pinned to the top of
     * that window.
     */
    const frameBox = () => within(box, box)
    const screen = () => visible(box)
    const stageTop = (view: Box) => {
      const bar = document.querySelector<HTMLElement>("header")
      if (!bar) return view.y
      const r = within(box, bar)
      return Math.max(view.y, r.y + r.height)
    }
    /**
     * The other end of it: the room above whatever is pinned to the foot of
     * that window. On a phone the app's own navigation stands there, and a
     * section brought down to the screen's own edge would sit half behind
     * it. On a wide screen that navigation is not drawn at all.
     */
    const stageFoot = (view: Box) => {
      const edge = view.y + view.height
      let floor = edge
      for (const bar of document.querySelectorAll<HTMLElement>("nav")) {
        if (getComputedStyle(bar).position !== "fixed") continue
        const r = within(box, bar)
        if (r.height > 0 && r.y + r.height > edge - 1)
          floor = Math.min(floor, r.y)
      }
      return floor
    }

    // Nothing is looked for while the page is on its way: the section the
    // step is about belongs to a screen that is not here yet.
    const targets = pending ? [] : targetsOf(step, wide)
    const target = targets[0] ?? null
    anchored.current = !!target
    if (!target) {
      // Whatever is still missing, the glass is whole meanwhile: no window
      // from the step before is left standing over a page it does not
      // belong to.
      glass.style.clipPath = ""
      line.style.display = "none"
      if (tip.current) tip.current.style.display = "none"
      // The page itself: the card waits for the screen it talks about, and
      // says so once the wait is long enough to notice.
      el.style.visibility = "hidden"
      if (pending) {
        const timer = setTimeout(() => {
          if (wait.current) wait.current.style.display = "block"
        }, WAIT_STEP_MS * WAIT_SLOW)
        return () => clearTimeout(timer)
      }
      // Keep the card hidden until its section is ready.
      if (attempt < WAIT_MAX) {
        // Long enough to be worth saying something: a section still drawing,
        // or one that will never appear.
        if (attempt >= WAIT_SLOW && wait.current)
          wait.current.style.display = "block"
        const timer = setTimeout(() => setAttempt((n) => n + 1), WAIT_STEP_MS)
        return () => clearTimeout(timer)
      }
      // The section never came: the page failed to load what the step is
      // about, or the row is simply not there. A card with nothing to point
      // at, over an app held out of reach, would stand between the person
      // and the page's own way back, so the walk hands the app over
      // instead and leaves its offer for the next visit.
      if (wait.current) wait.current.style.display = "none"
      const give = setTimeout(() => missing.current(), 0)
      return () => clearTimeout(give)
    }
    if (wait.current) wait.current.style.display = "none"
    line.style.display = "block"
    if (!calm())
      line.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 180,
        easing: "ease-out",
      })

    /** The window around a section, in the frame's own CSS pixels. */
    const windowOf = (at: HTMLElement) => {
      const r = within(box, at)
      const w = r.width + PAD * 2
      const h = r.height + PAD * 2
      return {
        x: r.x - PAD,
        y: r.y - PAD,
        width: w,
        height: h,
        radius: Math.min(cornerOf(at) + PAD, w / 2, h / 2),
      }
    }

    /** Cuts that window out of the glass and draws the hairline round it. */
    const draw = (whole: ReturnType<typeof windowOf>) => {
      const f = frameBox()
      // Only the part of it the app's own bars leave in view. A section
      // scrolled under the app bar, or under a phone's navigation, would
      // otherwise open a clear window onto the bar itself, standing sharp
      // over the glass around it. Measured against the bars rather than
      // against the screen: under a pinch the window stands wherever the
      // section does, on screen or not, so it is there as the person pans
      // back to it.
      const bar = document.querySelector<HTMLElement>("header")
      let ceiling = 0
      if (bar) {
        const r = within(box, bar)
        ceiling = r.y + r.height
      }
      let floor = f.height
      for (const nav of document.querySelectorAll<HTMLElement>("nav")) {
        if (getComputedStyle(nav).position !== "fixed") continue
        const r = within(box, nav)
        if (r.height > 0 && r.y + r.height > f.height - 1)
          floor = Math.min(floor, r.y)
      }
      const top = Math.max(whole.y, ceiling)
      const height = Math.min(whole.y + whole.height, floor) - top
      if (height < PAD * 2) {
        // Nothing of it left out from under the bars: the glass stays
        // whole until the section comes back.
        glass.style.clipPath = ""
        line.style.display = "none"
        return
      }
      const hole = {
        x: whole.x,
        y: top,
        width: whole.width,
        height,
        radius: Math.min(whole.radius, whole.width / 2, height / 2),
      }
      line.style.display = "block"
      glass.style.clipPath = `path(evenodd, "M0 0H${f.width}V${f.height}H0Z ${roundRect(hole.x, hole.y, hole.width, hole.height, hole.radius)}")`
      Object.assign(line.style, {
        left: `${hole.x - LINE}px`,
        top: `${hole.y - LINE}px`,
        width: `${hole.width + LINE * 2}px`,
        height: `${hole.height + LINE * 2}px`,
        borderRadius: `${hole.radius + LINE}px`,
      })
    }

    // Docking is one way within a step. A side is ruled out only when the
    // screen itself has no room for one, which no scroll can change. Taken
    // from where the section happens to stand instead, the answer would
    // flip: the room the dock makes frees a side, and the card would dock
    // and undock for as long as the step was up.
    let docked = !wide
    // Which end of the screen a docked card takes, settled once for the
    // same reason: the head is only ever taken because no scroll can free
    // the foot, and that is not something the step keeps asking about.
    let high = false

    /**
     * The scroll the step asks for, as a place to stop at rather than a
     * distance: a page still drawing under the step — a figure, a chart, a
     * row that arrives late — moves the section without the scroll chasing
     * it, and one already under way is never added to.
     *
     * `free` is the person taking the page over. Only a wheel, a drag, a
     * pinch or a scrolling key is that: a page that settles into place on
     * its own has not been read yet, and the step still owes them its
     * section.
     */
    let asked: number | null = null
    let free = false
    // How many frames the page has stood still: a scroll of the step's own
    // that stops short of where it was going is told apart by this (see
    // `watch` below).
    let still = 0
    const release = (e: Event) => {
      if (
        e.type !== "keydown" ||
        ["PageDown", "PageUp", "Home", "End", " "].includes(
          (e as KeyboardEvent).key
        )
      ) {
        free = true
        // A wheel or a drag on the page itself halts the step's scroll
        // where it is, so the step forgets it at once and its card goes
        // with the section from here on. One over the card scrolls only
        // what the card says.
        if (!(e.target instanceof Node && el.contains(e.target))) asked = null
      }
    }
    // `gesturestart` is Safari's pinch on a trackpad, which sends no wheel.
    const TAKE_OVER = ["wheel", "touchmove", "keydown", "gesturestart"]
    for (const kind of TAKE_OVER)
      window.addEventListener(kind, release, { passive: true })
    /**
     * As much of a scroll as the page can really make. A page with nothing
     * below the fold cannot bring its section anywhere, and a card placed
     * for a scroll that never happens lands on top of it.
     */
    const reach = (dy: number) => {
      const page = document.scrollingElement ?? document.documentElement
      const cost = layoutScale(box)
      const from = asked ?? window.scrollY
      return (
        (clamp(
          from + dy * cost,
          0,
          Math.max(0, page.scrollHeight - page.clientHeight)
        ) -
          from) /
        cost
      )
    }
    const goTo = (dy: number) => {
      const got = reach(dy)
      if (Math.abs(got) < 1) return
      asked = (asked ?? window.scrollY) + got * layoutScale(box)
      still = 0
      window.scrollTo({ top: asked, behavior: calm() ? "auto" : "smooth" })
    }

    /**
     * How tall the card stands at a width, and the least it can be read in
     * there: everything but what it says, and one line of that. Both are
     * measured rather than guessed, since a title wraps to a different
     * number of lines in every language and at every width — and measured
     * once, because what the step says does not change within it and
     * measuring afresh on every pass would have the card grow and shrink
     * against the observer that watches it.
     */
    let own: {
      at: string
      height: number
      least: number
      /** What the card stands in with one line of text, unfloored. */
      bare: number
    } | null = null
    const measure = (width: number, full: number) => {
      // To the pixel: a frame measured under a zoom answers in fractions
      // that wander, and a key that wandered with them would measure the
      // card afresh on every pass.
      const at = `${Math.round(width)}:${Math.round(full)}:${el.hasAttribute("data-tight")}:${el.hasAttribute("data-cramped")}`
      if (own?.at !== at) {
        Object.assign(el.style, {
          width: `${width}px`,
          maxHeight: `${full}px`,
        })
        const height = within(box, el).height
        let bare = height
        const text = body.current
        if (text) {
          const kept = text.style.maxHeight
          const line = parseFloat(getComputedStyle(text).lineHeight) || 20
          text.style.maxHeight = `${line}px`
          el.style.maxHeight = "none"
          bare = within(box, el).height
          text.style.maxHeight = kept
          el.style.maxHeight = `${full}px`
        }
        own = {
          at,
          height,
          least: Math.max(Math.min(bare, height), CARD_FLOOR),
          bare,
        }
      }
      return own
    }

    /**
     * The card as one scroll, heading and buttons with it. A screen too
     * short even for what the card otherwise keeps in view — which step
     * this is, its title, a line of what it says and the button that leads
     * on — would push that button off the bottom of the screen with no way
     * to reach it; scrolling the whole card keeps it a flick or a Tab away.
     * Says whether it changed, since the card measures differently once it
     * does.
     */
    const setCramped = (on: boolean) => {
      if (on === el.hasAttribute("data-cramped")) return false
      if (on) el.setAttribute("data-cramped", "")
      else el.removeAttribute("data-cramped")
      // What the step says keeps a line of its own to be read in, and goes
      // on scrolling inside the card as it does on any other screen. The
      // card then scrolls by the little its frame overruns the screen
      // rather than by everything the step has to say, so the button that
      // leads on is a short flick — or one Tab — away.
      const text = body.current
      if (text)
        text.style.minHeight = on
          ? `${parseFloat(getComputedStyle(text).lineHeight) || 20}px`
          : ""
      own = null
      return true
    }

    const sized = (width: number, full: number) => {
      const got = measure(width, full)
      return setCramped(got.bare > full) ? measure(width, full) : got
    }

    /** The card and its arrow, once a side is settled on. */
    const aside = (spot: NonNullable<ReturnType<typeof beside>>) => {
      Object.assign(el.style, {
        left: `${spot.x}px`,
        right: "auto",
        top: `${spot.y}px`,
        bottom: "auto",
      })
      const arrow = tip.current
      if (arrow) {
        const across = spot.side === "top" || spot.side === "bottom"
        const shape = arrowShape(spot.side)
        arrow.setAttribute("width", `${shape.w}`)
        arrow.setAttribute("height", `${shape.h}`)
        arrow.setAttribute("viewBox", `0 0 ${shape.w} ${shape.h}`)
        tipFill.current?.setAttribute("d", shape.fill)
        tipLine.current?.setAttribute("d", shape.line)
        Object.assign(arrow.style, {
          display: "block",
          left: across ? `${spot.arrow - TIP_HALF}px` : "",
          top: across ? "" : `${spot.arrow - TIP_HALF}px`,
          right: "",
          bottom: "",
          [{ top: "bottom", right: "left", bottom: "top", left: "right" }[
            spot.side
          ]]: `-${shape.out}px`,
        })
        arrow.dataset.side = spot.side
      }
      show(spot.side)
    }

    // The section this step was laid out around, once it has gone: said
    // once, however many times the layout is asked for afterwards.
    let lost = false

    const place = () => {
      // Gone out from under the step — a background refresh redrawing the
      // page, an error taking its content's place. The window closes rather
      // than standing over a page it no longer marks anything on, the walk
      // stops counting the step as read, and the section is looked for
      // again from the start. Nothing of it comes back within the wait and
      // the walk hands the app over, with its offer left for the next
      // visit.
      if (!target.isConnected) {
        if (lost) return
        lost = true
        anchored.current = false
        el.style.visibility = "hidden"
        glass.style.clipPath = ""
        line.style.display = "none"
        if (tip.current) tip.current.style.display = "none"
        setAttempt(0)
        setRescan((n) => n + 1)
        return
      }
      const view = screen()
      const stage = stageTop(view)
      const lowerEdge = view.y + view.height - EDGE
      setTight(view.height < TIGHT_HEIGHT)
      const width = Math.min(CARD_WIDTH, view.width - EDGE * 2)
      const full = view.height - EDGE * 2
      el.style.transform = ""
      if (asked !== null && Math.abs(asked - window.scrollY) < 1) asked = null
      // How far the page still has to travel: the card is placed for the
      // layout arriving rather than the one going past, so it does not
      // drift across the screen while the section comes into place.
      const drift =
        asked === null ? 0 : (asked - window.scrollY) / layoutScale(box)
      const moving = !free
      // A window that would run off the side of the screen is no window:
      // the step would be marking something nobody can see whole. The
      // smaller parts of the section are tried instead, and if none of them
      // is within the screen either, the smallest is taken as it is.
      const fits = (at: HTMLElement) => {
        const r = within(box, at)
        return (
          r.x >= view.x + PAD + LINE - 0.5 &&
          r.x + r.width <= view.x + view.width - PAD - LINE + 0.5
        )
      }
      const inside = targets.filter(fits)
      const chain = inside.length ? inside : targets.slice(-1)
      if (!docked) {
        const { height: tall, least } = sized(width, full)
        // The whole section first, and smaller parts of it after: a screen
        // that cannot hold all of it beside the card still has room for
        // what the step is really pointing at.
        for (const target of chain) {
          const size = { width, height: Math.min(tall, full) }
          // What the card may show: all of the screen, unless it has to
          // give way to the section and let the rest of its text scroll
          // inside.
          let cap = full
          const hole = windowOf(target)
          const rest = { ...hole, y: hole.y - drift }
          // The whole section is what the step lifts, so it comes into the
          // screen first and the card is placed around where it lands.
          let dy = moving ? reach(into(rest, stage + EDGE, lowerEdge)) : 0
          let at = { ...rest, y: rest.y - dy }
          let spot = beside(view, stage, at, size, step.placement)
          if (!spot && moving) {
            // The room is there, only not where the section stands: it
            // comes to the head of the screen — or to its foot, where the
            // step wants its card above — and the card goes where that
            // leaves it.
            dy = reach(
              (step.placement ?? "bottom").startsWith("top")
                ? rest.y + rest.height - lowerEdge
                : rest.y - (stage + EDGE)
            )
            at = { ...rest, y: rest.y - dy }
            spot = beside(view, stage, at, size, step.placement)
          }
          if (!spot) {
            // Nothing the card says fits whole on either side of the
            // section: it takes the roomier of the two and the rest
            // scrolls inside it.
            const over = at.y - stage - EDGE - GAP - LINE
            const under = lowerEdge - at.y - at.height - GAP - LINE
            const room = Math.max(over, under)
            if (room >= least) {
              cap = room
              size.height = Math.min(tall, room)
              spot = beside(
                view,
                stage,
                at,
                size,
                over >= under ? "top" : "bottom"
              )
            }
          }
          if (spot) {
            Object.assign(el.style, {
              width: `${width}px`,
              maxHeight: `${cap}px`,
            })
            draw(hole)
            aside(spot)
            goTo(dy)
            return
          }
        }
        if (!moving) {
          const lit = windowOf(chain[0])
          if (lit.y + lit.height < stage + PAD * 2 || lit.y > lowerEdge) {
            // The person has scrolled the section away, out from under the
            // card. Nothing to point at, but nothing the screen lacks
            // either: the card keeps its place without its arrow until the
            // section comes back, rather than docking for good.
            draw(lit)
            if (tip.current) tip.current.style.display = "none"
            return
          }
        }
        docked = true
      }
      // Docked across the screen, where the card never covers the section
      // it is about.
      //
      // How much room that leaves depends on how tall the section is and
      // how far the page can lift it, so the step works its way down to a
      // part of its section compact enough to leave a card worth reading —
      // the whole of it where the screen can hold the whole of it.
      const roomUnder = (w: ReturnType<typeof windowOf>) => {
        const y = w.y - drift
        // As high as the page will carry it, which on a page with nothing
        // below the fold is nowhere.
        const lift = moving ? reach(y - (stage + EDGE)) : 0
        return lowerEdge - (y - lift + w.height + EDGE)
      }
      // How far down the section may come: not onto the app's own
      // navigation, which stands over the foot of a phone's screen. A card
      // docked at the foot covers it anyway; one at the head does not.
      const sole = Math.min(lowerEdge, stageFoot(view) - EDGE)
      /** The same room at the head, with the section carried the other way. */
      const roomOver = (w: ReturnType<typeof windowOf>) => {
        const y = w.y - drift
        const drop = moving ? reach(y + w.height - sole) : 0
        // Once the person takes over scrolling, the navigation can cover
        // the breakdown even when the amount still fits above it.
        if (y - drop + w.height > sole + 0.5) return 0
        return y - drop - EDGE - (stage + EDGE)
      }
      // The card is as wide here as it will stand, so what it measures is
      // the height it really takes.
      // Centred, so clear of the wider notch on both sides; a pinch shows
      // a window of the page, whose edges are not the screen's.
      const inset = (window.visualViewport?.scale ?? 1) > 1 ? 0 : sideInset()
      const dock = wide
        ? width
        : Math.min(DOCK_WIDTH, view.width - Math.max(EDGE, inset) * 2)
      const { height: tall, least } = sized(dock, full)
      // A pinch moves a window across the full layout. Keep the target
      // marked so it comes back into view as the person pans.
      const pinched = (window.visualViewport?.scale ?? 1) > 1
      /**
       * Whether a part of the section leaves a card worth reading beside
       * it. The foot of the screen is where a docked card belongs, but a
       * section the page cannot lift far enough keeps its window with the
       * card at the head instead, so both ends count — except under a
       * pinch, where the head is not on offer. Without the head the step
       * would work its way down to a smaller part of its section than the
       * screen really calls for.
       */
      const roomFor = (w: ReturnType<typeof windowOf>) =>
        roomUnder(w) >= least || (!pinched && roomOver(w) >= least)
      let hole = windowOf(chain[0])
      let room = roomUnder(hole)
      for (const at of chain.slice(1)) {
        if (roomFor(hole)) break
        hole = windowOf(at)
        room = roomUnder(hole)
      }
      const rest = { ...hole, y: hole.y - drift }
      const f = frameBox()
      // How tall the card stands here: what it has to say, within what the
      // section leaves it, and never under the least it reads in.
      const height = clamp(Math.min(tall, room), least, full)
      // Only as far as the section has to go to clear a card that tall, and
      // never past the head of the screen: a section already standing in
      // the room above it moves the page not at all.
      const foot = lowerEdge - height - EDGE
      const need =
        rest.y + rest.height > foot
          ? Math.min(rest.y + rest.height - foot, rest.y - (stage + EDGE))
          : rest.y < stage + EDGE
            ? rest.y - (stage + EDGE)
            : 0
      const up = moving ? reach(need) : 0
      const head = rest.y - up
      const spare = lowerEdge - (head + rest.height + EDGE)
      // The foot is where a docked card belongs, and it keeps it unless no
      // scroll can free the room there — the last rows of a list have
      // nothing below them to scroll into, so the page is already at its
      // end — and the head has the room the foot lacks. The card goes there
      // instead and holds the section below it, rather than the step giving
      // up the one thing it has to point at.
      if (spare < least && !pinched) high ||= roomOver(hole) >= least
      if (high) {
        const over = clamp(Math.min(tall, roomOver(hole)), least, full)
        // The mirror of the lift: only as far down as the section has to go
        // to clear a card that tall, and never past the foot of the screen.
        const brim = stage + EDGE + over + EDGE
        const sink =
          rest.y < brim
            ? Math.max(rest.y - brim, rest.y + rest.height - sole)
            : rest.y + rest.height > sole
              ? rest.y + rest.height - sole
              : 0
        const down = moving ? reach(sink) : 0
        const seat = rest.y - down
        Object.assign(el.style, {
          maxHeight: `${clamp(seat - EDGE - (stage + EDGE), least, full)}px`,
          left: `${view.x + (view.width - dock) / 2}px`,
          right: "auto",
          width: `${dock}px`,
          top: `${stage + EDGE}px`,
          bottom: "auto",
        })
        if (tip.current) tip.current.style.display = "none"
        draw(hole)
        show("top")
        // The section is held in the room the card leaves below it.
        goTo(down)
        return
      }
      if (spare < least && !pinched) {
        // This screen cannot hold the section and a card worth reading
        // both. Rather than lay one over the other, the step is said on its
        // own, with the app whole behind it.
        glass.style.clipPath = ""
        line.style.display = "none"
        if (tip.current) tip.current.style.display = "none"
        Object.assign(el.style, {
          width: `${width}px`,
          maxHeight: `${full}px`,
          left: `${view.x + (view.width - width) / 2}px`,
          right: "auto",
          bottom: "auto",
          top: `${EDGE}px`,
        })
        el.style.top = `${view.y + Math.max(EDGE, (view.height - within(box, el).height) / 2)}px`
        show()
        return
      }
      Object.assign(el.style, {
        maxHeight: `${clamp(spare, least, full)}px`,
        left: `${view.x + (view.width - dock) / 2}px`,
        right: "auto",
        width: `${dock}px`,
        top: "auto",
        bottom: `calc(${f.height - (view.y + view.height) + EDGE}px + env(safe-area-inset-bottom))`,
      })
      if (tip.current) tip.current.style.display = "none"
      draw(hole)
      show("bottom")
      // The section is held in the room the card leaves above it.
      goTo(up)
    }

    place()
    const stop = autoUpdate(target, el, place)
    // Two things no event reliably reports, read once a frame instead: a
    // handful of numbers compared, nothing measured, while the step stands
    // still.
    //
    // A pinch moves nothing in the layout, only the visual viewport, and a
    // step laid out for a window from mid-gesture — a trackpad pinch need
    // not report where it comes to rest — stands off its section until
    // something else moves. The step is laid out again whenever it moves.
    //
    // And the step's own scroll can stop short of where it was going: a key,
    // a pinch or a drag on the scroll bar can halt it midway. A
    // card still placed for where that scroll was going would stand off its
    // section for as long as the step was up, so a scroll that has come to
    // rest anywhere else is forgotten and the step laid out where the
    // section really is.
    const vv = window.visualViewport
    const seen = () =>
      vv
        ? `${vv.scale} ${vv.offsetLeft} ${vv.offsetTop} ${vv.width} ${vv.height}`
        : ""
    let last = seen()
    let lastY = window.scrollY
    let tick = 0
    const watch = () => {
      const now = seen()
      if (now !== last) {
        last = now
        place()
      }
      const y = window.scrollY
      still = y === lastY ? still + 1 : 0
      lastY = y
      // A few frames to be sure: a smooth scroll can take a frame or two
      // to set off.
      if (asked !== null && still >= SCROLL_REST_FRAMES) {
        asked = null
        place()
      }
      tick = requestAnimationFrame(watch)
    }
    tick = requestAnimationFrame(watch)
    return () => {
      stop()
      cancelAnimationFrame(tick)
      for (const kind of TAKE_OVER) window.removeEventListener(kind, release)
    }
  }, [attempt, pending, rescan, step, wide])

  useEffect(() => {
    // The desktop layout's own query: a phone on its side keeps the docked
    // card, beside the tab bar it keeps.
    const query = window.matchMedia(DESKTOP_QUERY)
    const change = () => setWide(query.matches)
    query.addEventListener("change", change)
    return () => query.removeEventListener("change", change)
  }, [])

  useEffect(() => {
    // Caught first, so the app's own shortcuts (N, ⌘K) stay quiet.
    const onKey = (e: KeyboardEvent) => {
      // A step still waiting — for its page, or for the section on it — can
      // be left but not stepped through: there is nothing on screen to step
      // away from yet, and an arrow would skip a step nobody has read.
      const ready = !pending && anchored.current
      if (e.key === "Escape") onClose()
      else if (e.key === "ArrowRight" && ready) onNext()
      else if (e.key === "ArrowLeft" && ready && index > 0) onPrev()
      else if (["Tab", "Enter", " "].includes(e.key)) return
      e.stopPropagation()
    }
    window.addEventListener("keydown", onKey, { capture: true })
    return () => window.removeEventListener("keydown", onKey, { capture: true })
  }, [index, onClose, onNext, onPrev, pending])

  // Tab stays inside the card while the tour is open.
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !card.current) return
    const items = [
      ...card.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [tabindex="0"]'
      ),
    ]
    if (!items.length) return
    const first = items[0]
    const end = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      end.focus()
    } else if (!e.shiftKey && document.activeElement === end) {
      e.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <>
      <div
        ref={frame}
        aria-hidden
        className="fixed inset-0 z-[70] overflow-hidden"
      >
        {/* No entrance of its own: the walk is already dimmed by the time
            its first step shows, and this glass simply carries that on. */}
        <div
          ref={veil}
          data-tour-glass=""
          className="absolute inset-0 bg-scrim backdrop-blur-[3px]"
        />
        <div
          ref={ring}
          data-tour-ring=""
          className="absolute top-0 left-0 hidden rounded-lg border border-brand/70 ring-3 ring-brand/15"
        />
        <div
          ref={wait}
          style={{ display: "none" }}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
        >
          <Spinner className="size-5 text-brand" />
        </div>
      </div>
      <div
        key={index}
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-step-title"
        aria-describedby="tour-step-body"
        onKeyDown={trap}
        style={{ visibility: "hidden" }}
        className="group/tour fixed top-0 left-0 z-[72] rounded-2xl glass-tour text-popover-foreground"
      >
        {/* The card's own fill and hairline, drawn on past its edge: no
            second pane of glass that would meet the card along a seam. */}
        <svg
          ref={tip}
          aria-hidden
          data-tour-tip=""
          style={{ display: "none" }}
          className="pointer-events-none absolute overflow-visible"
        >
          <path ref={tipFill} fill="var(--popover)" />
          <path
            ref={tipLine}
            fill="none"
            stroke="var(--glass-edge)"
            strokeWidth={HAIRLINE}
            strokeLinejoin="round"
          />
        </svg>
        {/*
         * Only what the step says scrolls. Which step this is and what it
         * is called stay in view however little room the screen leaves, the
         * arrow outside the card is never cut off, and the button that
         * leads on keeps its place. On a screen short enough for that to
         * matter the card closes its spacing up rather than give any of
         * these away.
         *
         * Past that — a landscape phone pinched right in leaves barely a
         * finger's width of height — there is no room for even that much,
         * and holding the heading and the buttons still would stand them
         * off the bottom of the screen. The card then scrolls as one
         * instead, everything it holds within reach of a flick or a Tab.
         */}
        <div
          ref={column}
          data-tour-card=""
          className="flex max-h-[inherit] flex-col rounded-[inherit] p-5 group-data-[cramped]/tour:overflow-y-auto group-data-[cramped]/tour:overscroll-contain group-data-[tight]/tour:p-4 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-hidden focus-visible:ring-inset"
        >
          <div className="shrink-0">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span
                  className="text-[12px] font-medium text-muted-foreground tabular-nums"
                  aria-live="polite"
                >
                  {index + 1}/{total}
                </span>
                <span
                  aria-hidden
                  className="h-[3px] w-14 overflow-hidden rounded-full bg-wash"
                >
                  <span
                    className="block h-full rounded-full bg-brand/70 transition-[width] duration-300 ease-out motion-reduce:transition-none"
                    style={{ width: `${((index + 1) / total) * 100}%` }}
                  />
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t("tour.close")}
                title={t("tour.close")}
                className="-m-1.5 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-wash hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-hidden"
              >
                <XIcon className="size-4" />
              </button>
            </div>
            <h2
              id="tour-step-title"
              className="mt-2 text-[17px] leading-tight font-semibold tracking-[-0.015em] group-data-[tight]/tour:mt-1.5"
            >
              {t(step.title)}
            </h2>
          </div>
          <p
            ref={body}
            id="tour-step-body"
            className="mt-1.5 min-h-0 overflow-y-auto overscroll-contain rounded-sm text-[13.5px] leading-relaxed text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-hidden"
          >
            {t(step.body)}
          </p>
          {/* The row carries the type for both buttons, so the long name
              laid out beside them is measured in their own letters. */}
          <div
            ref={foot}
            className="relative mt-5 flex shrink-0 flex-wrap items-center justify-end gap-2 text-[13.5px] font-medium group-data-[tight]/tour:mt-3"
          >
            {/* That name, laid out but never drawn and outside the button
                it belongs to, so it is no part of what the button is
                called: what the row has room for is read off it, and the
                short name standing in cannot make the row look roomier
                than it is. */}
            <span
              ref={mirror}
              aria-hidden
              className="pointer-events-none invisible absolute top-0 left-0 whitespace-nowrap"
            >
              {lead}
            </span>
            {index > 0 && (
              <button
                ref={back}
                type="button"
                onClick={() => {
                  if (!pending && anchored.current) onPrev()
                }}
                className="h-9 shrink-0 rounded-full px-3.5 transition-colors group-data-[tight]/tour:h-8 hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-hidden"
              >
                {t("tour.prev")}
              </button>
            )}
            <button
              ref={next}
              type="button"
              onClick={() => {
                if (!pending && anchored.current) onNext()
              }}
              className="h-9 max-w-full truncate rounded-full bg-brand px-4 text-brand-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.12)] transition-[scale,background-color] duration-150 ease-out group-data-[tight]/tour:h-8 hover:bg-brand/90 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-hidden active:scale-[0.97]"
            >
              {short ? leadShort : lead}
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body
  )
}
