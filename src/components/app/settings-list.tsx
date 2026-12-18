import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * The pieces settings sections are built from: a section head with an
 * optional action, a bordered list of rows (icon tile, title, muted meta
 * lines, trailing control), and the separators between meta facts.
 */

export function SectionHead({
  title,
  hint,
  action,
}: {
  title: ReactNode
  hint?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <h3 className="text-[14px] font-semibold">{title}</h3>
        {hint && (
          <p className="mt-0.5 max-w-xl text-[12.5px] text-muted-foreground">
            {hint}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

export function ListRows({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    // An inset group: rows keep their own side padding, so the separators
    // are drawn inside them, stopping short of the card's edges. The card's
    // recipe is spelled out rather than `card-surface`, whose border a
    // caller's colour (a danger zone's) could not override.
    <ul
      className={cn(
        "rounded-2xl border bg-card shadow-[inset_0_0.5px_0_var(--glass-sheen),var(--lift-shadow)] [&>li+li]:relative [&>li+li]:before:pointer-events-none [&>li+li]:before:absolute [&>li+li]:before:inset-x-4 [&>li+li]:before:top-0 [&>li+li]:before:h-px [&>li+li]:before:bg-foreground/8",
        className
      )}
    >
      {children}
    </ul>
  )
}

export function ListRow({
  icon,
  title,
  children,
  trailing,
  className,
}: {
  icon?: ReactNode
  title: ReactNode
  /** Meta lines under the title. */
  children?: ReactNode
  trailing?: ReactNode
  className?: string
}) {
  return (
    <li className={cn("flex items-center gap-3 px-4 py-3.5", className)}>
      {icon}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2 text-[14px] font-medium">
          {title}
        </div>
        {children}
      </div>
      {trailing}
    </li>
  )
}

/** A square tile for a row's glyph. */
export function RowIcon({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-lg bg-wash [&>svg]:size-[18px]",
        className
      )}
    >
      {children}
    </span>
  )
}

export function Meta({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-muted-foreground",
        className
      )}
    >
      {children}
    </div>
  )
}

export const Dot = () => (
  <span aria-hidden className="text-muted-foreground/60">
    ·
  </span>
)
