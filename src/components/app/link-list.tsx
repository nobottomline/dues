import { LinkIcon, XIcon } from "lucide-react"
import type { ReactNode } from "react"
import { CopyButton } from "@/components/app/copy-button"
import { LinkText } from "@/components/app/link-text"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import { Button } from "@/components/ui/button"
import { useI18n } from "@/i18n"
import { cn } from "@/lib/utils"

export type LinkRow = {
  id: string
  title: ReactNode
  meta?: ReactNode
  /** Known only right after the link was made: tokens are never stored. */
  url?: string
}

/**
 * Live one-time links as quiet rows: what the link is for, until when, a
 * copy button while the link is fresh, and revoke. Revoking removes the
 * row, and with it the link.
 */
export function LinkList({
  rows,
  onRevoke,
  revoking,
  className,
}: {
  rows: LinkRow[]
  onRevoke: (id: string) => void
  revoking?: boolean
  className?: string
}) {
  const { t } = useI18n()
  const reveal = useReveal(rows, { initial: 10, step: 20 })
  if (rows.length === 0) return null
  return (
    <ul className={cn("divide-y rounded-2xl card-surface", className)}>
      {reveal.visible.map((row, i) => (
        <li
          key={row.id}
          className={cn(
            "flex min-h-11 items-center gap-3 py-1.5 pr-1.5 pl-3",
            freshRow(reveal, i)
          )}
        >
          <LinkIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 text-[13px]">
            <span className="block truncate">
              {row.title}
              {row.meta && (
                <span className="text-muted-foreground"> · {row.meta}</span>
              )}
            </span>
            {row.url && (
              <LinkText
                url={row.url}
                className="block text-[11.5px] text-muted-foreground"
              />
            )}
          </span>
          {row.url ? (
            <CopyButton value={row.url} label={t("people.copyLink")} />
          ) : (
            <span
              className="hidden text-[11.5px] text-muted-foreground sm:inline"
              title={t("people.shownOnceHint")}
            >
              {t("people.shownOnce")}
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-negative"
            aria-label={t("share.revoke")}
            title={t("share.revoke")}
            disabled={revoking}
            onClick={() => onRevoke(row.id)}
          >
            <XIcon />
          </Button>
        </li>
      ))}
      <ShowMore reveal={reveal} />
    </ul>
  )
}
