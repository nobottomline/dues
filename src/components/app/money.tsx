import type { ReactNode } from "react"
import { formatMoneyParts, minorDigits } from "@shared/money"
import { cn } from "@/lib/utils"
import { useFormat } from "@/lib/format"

/**
 * Tabular money figure. Negative values (refunds) render with a sign.
 * Headline figures (`whole`) round to whole units and keep the sign and
 * the currency symbol at the font's own spacing, so tight tracking on the
 * digits never presses them into each other.
 */
export function Money({
  minor,
  currency,
  className,
  compact,
  signed,
  whole,
}: {
  minor: number | null
  currency: string
  className?: string
  compact?: boolean
  signed?: boolean
  /** Round to whole units (headline figures). */
  whole?: boolean
}) {
  const f = useFormat()
  if (minor === null)
    return <span className={cn("text-muted-foreground", className)}>—</span>
  const value = whole ? roundWhole(minor, currency) : minor
  const options = {
    compact,
    signDisplay: signed ? ("exceptZero" as const) : ("auto" as const),
  }
  if (!whole)
    return (
      <span className={cn("tabular whitespace-nowrap", className)}>
        {f.money(value, currency, options)}
      </span>
    )
  // Parts keep the symbol where the locale puts it (before, after, with or
  // without a space); only its letter spacing changes. Consecutive non-symbol
  // parts are coalesced into a single text node to minimize DOM spans.
  const parts = formatMoneyParts(value, currency, {
    locale: f.intl,
    ...options,
  })
  const nodes: ReactNode[] = []
  let full = ""
  let run = ""
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    full += part.value
    // The sign and the symbol keep the font's spacing: tight tracking
    // would press a minus into the rouble's crossbar, which reaches the
    // edge of its glyph, so a sign right before a symbol keeps a hair
    // of room.
    if (
      part.type === "currency" ||
      part.type === "minusSign" ||
      part.type === "plusSign"
    ) {
      if (run) {
        nodes.push(run)
        run = ""
      }
      nodes.push(
        <span
          key={i}
          className={cn(
            "tracking-normal",
            part.type !== "currency" &&
              parts[i + 1]?.type === "currency" &&
              "mr-[0.08em]"
          )}
        >
          {part.value}
        </span>
      )
    } else {
      run += part.value
    }
  }
  if (run) nodes.push(run)
  return (
    <span className={cn("tabular whitespace-nowrap", className)}>
      {/* The amount is read out once: the parts it is drawn from are not
          separate stops for a screen reader, and copying the figure takes
          what is on screen, not both. */}
      <span className="sr-only select-none">{full}</span>
      <span aria-hidden>{nodes}</span>
    </span>
  )
}

function roundWhole(minor: number, currency: string): number {
  const factor = 10 ** minorDigits(currency)
  return Math.round(minor / factor) * factor
}
