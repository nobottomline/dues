import { ChevronDownIcon, ChevronUpIcon } from "lucide-react"
import { useRef, useState, type ElementType } from "react"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/i18n"
import { cn } from "@/lib/utils"

/**
 * Lists that grow with use (imports, tokens, sessions, closed requests) open
 * short and reveal the rest in batches, the way GitHub and Stripe settings
 * do: the page stays scannable however long the history gets.
 */

/** Never hide this few rows behind a button: "Show 1 more" is noise. */
const SLACK = 2

export type Reveal<T> = {
  visible: T[]
  /** Units (rows, payments) shown and in total. */
  shown: number
  total: number
  /** Units still hidden. */
  hidden: number
  /** Items the next "Show more" reveals (the whole rest when it is short). */
  batch: number
  /** Whether more than one batch is left, so "Show all" is worth offering. */
  long: boolean
  /** Whether the list has a footer at all. */
  collapsible: boolean
  /** Rows past this index were just revealed and may fade in. */
  freshFrom: number | null
  more: () => void
  all: () => void
  less: () => void
}

export function useReveal<T>(
  items: readonly T[],
  {
    initial = 5,
    step = 10,
    reset,
    size = () => 1,
    slack = SLACK,
  }: {
    /** Items shown before any reveal. May change; reveals add on top. */
    initial?: number
    /** Items each "Show more" adds. */
    step?: number
    /** Collapses the list again when it changes (a filter, a search). */
    reset?: unknown
    /** How many units an item stands for (a month group of payments). */
    size?: (item: T) => number
    /** Leftover items shown rather than folded; 0 when items are big. */
    slack?: number
  } = {}
): Reveal<T> {
  const [extra, setExtra] = useState(0)
  const [freshFrom, setFreshFrom] = useState<number | null>(null)
  const [key, setKey] = useState(reset)
  if (!Object.is(key, reset)) {
    setKey(reset)
    setExtra(0)
    setFreshFrom(null)
  }

  const limit = initial + extra
  const fits = items.length <= limit + slack
  const count = fits ? items.length : limit
  const visible = count === items.length ? [...items] : items.slice(0, count)
  const units = (list: readonly T[]) =>
    list.reduce((sum, item) => sum + size(item), 0)
  const total = units(items)
  const shown = units(visible)
  const left = items.length - count

  return {
    visible,
    shown,
    total,
    hidden: total - shown,
    batch: left <= step + slack ? left : step,
    long: left > step + slack,
    collapsible: items.length > initial + slack,
    freshFrom,
    more: () => {
      setFreshFrom(count)
      setExtra((e) => e + step)
    },
    all: () => {
      setFreshFrom(count)
      setExtra(items.length)
    },
    less: () => {
      setFreshFrom(null)
      setExtra(0)
    },
  }
}

/** Skip row enter animations when revealing more than this many rows at once. */
const FRESH_ANIMATION_CAP = 25

/** Fade for rows a reveal just added; nothing on first paint or huge reveals. */
export function freshRow(reveal: Reveal<unknown>, index: number) {
  return reveal.freshFrom !== null &&
    index >= reveal.freshFrom &&
    reveal.visible.length - reveal.freshFrom <= FRESH_ANIMATION_CAP
    ? "animate-in fade-in-0 duration-300"
    : undefined
}

/**
 * The footer of a revealable list: "Show 10 more", "Show all" when the rest
 * is longer than one batch, "Show less" once everything is out, and where
 * the reader is ("5 of 47"). Renders nothing for short lists.
 */
export function ShowMore({
  reveal,
  as: Tag = "li",
  flush,
  noun,
  moreLabel,
  onLess,
  className,
}: {
  reveal: Reveal<unknown>
  /** `li` inside a list (default), `div` below one. */
  as?: ElementType
  /** For ruled lists without side padding: align to the rows' edges. */
  flush?: boolean
  /** Counter override, e.g. "{shown} of {total} payments". */
  noun?: (shown: number, total: number) => string
  /** When a batch is not counted in rows ("Show earlier months"). */
  moreLabel?: string
  /** Runs as the list folds back, e.g. to drop a selection now hidden. */
  onLess?: () => void
  className?: string
}) {
  const { t } = useI18n()
  const footer = useRef<HTMLElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  if (!reveal.collapsible) return null
  const { shown, total, hidden, batch, long } = reveal
  const counter = noun
    ? noun(shown, total)
    : hidden > 0
      ? t("list.count", { shown, total })
      : t("list.countAll", { total })

  return (
    <Tag
      ref={footer}
      className={cn(
        "flex min-h-11 flex-wrap items-center gap-1 py-1.5 text-[13px]",
        flush ? "[&>button:first-child]:-ml-2.5" : "px-2",
        className
      )}
    >
      {/* One button that turns from "more" into "less", so keyboard focus
          stays on it whichever way the list goes. */}
      <Button
        ref={primary}
        variant="ghost"
        size="sm"
        className="text-muted-foreground hover:text-foreground"
        onClick={() => {
          if (hidden > 0) return reveal.more()
          onLess?.()
          reveal.less()
          // The list shrinks above the footer: keep it, and the reader's
          // place, in view instead of leaving them below the page.
          requestAnimationFrame(() =>
            footer.current?.scrollIntoView({ block: "nearest" })
          )
        }}
      >
        {hidden > 0 ? <ChevronDownIcon /> : <ChevronUpIcon />}
        {hidden > 0
          ? (moreLabel ?? t("list.more", { count: batch }))
          : t("list.less")}
      </Button>
      {long && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground"
          onClick={() => {
            reveal.all()
            // This button goes away with the rest of the list out.
            primary.current?.focus()
          }}
        >
          {t("list.all")}
        </Button>
      )}
      <span
        aria-live="polite"
        className={cn(
          "ml-auto text-[12px] whitespace-nowrap text-muted-foreground tabular-nums",
          !flush && "pr-2"
        )}
      >
        {counter}
      </span>
    </Tag>
  )
}
