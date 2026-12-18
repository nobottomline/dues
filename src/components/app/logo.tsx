import { useId } from "react"
import { cn } from "@/lib/utils"

/** The Dues mark: a capital D cut by one diagonal seam (two ledger leaves). */
export function Logo({
  className,
  tile = true,
}: {
  className?: string
  tile?: boolean
}) {
  const mask = useId()
  return (
    <svg viewBox="0 0 64 64" className={cn("shrink-0", className)} aria-hidden>
      <defs>
        <mask id={mask}>
          <rect width="64" height="64" fill="#fff" />
          <path d="M6 43.2 L58 22.4" stroke="#000" strokeWidth="3.6" />
        </mask>
      </defs>
      {tile && <rect width="64" height="64" rx="14" fill="#0C0B0A" />}
      <path
        mask={`url(#${mask})`}
        fill={tile ? "#EC9468" : "currentColor"}
        fillRule="evenodd"
        d="M14 12H33a20 20 0 0 1 0 40H14Z M23.5 21.5H33a10.5 10.5 0 0 1 0 21H23.5Z"
      />
    </svg>
  )
}

/** Mark + wordmark lockup for wide places (expanded sidebar, auth). */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <Logo className="size-7" />
      <span className="text-[17px] font-semibold tracking-[-0.03em] text-foreground">
        Dues
      </span>
    </span>
  )
}
