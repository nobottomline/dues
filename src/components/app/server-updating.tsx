import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { Spinner } from "@/components/ui/spinner"
import { useI18n } from "@/i18n"
import { noteServerBuild } from "@/lib/pwa"
import { noteServerAnswer, useServerUpdating } from "@/lib/server-status"
import { useUpdateWatch } from "@/lib/update-watch"
import { cn } from "@/lib/utils"

/** How often a server away for an update is asked whether it is back. */
const ASK_EVERY_MS = 2_000

/**
 * The server went quiet during an update: one small notice at the top
 * instead of an error for everything that fails meanwhile (error toasts
 * wait, src/lib/toast.ts). It asks every two seconds whether the server is
 * back, then reads what is on screen again; a newer release reloads at the
 * next quiet moment as usual (src/lib/pwa.ts). Not over the admin's own
 * progress dialog, which says it there.
 */
export function ServerUpdating() {
  const { t } = useI18n()
  const client = useQueryClient()
  const away = useServerUpdating()
  const { open } = useUpdateWatch()
  // Mounted from the first time on, so it can leave as smoothly as it came.
  const [used, setUsed] = useState(false)
  if (away && !used) setUsed(true)

  useEffect(() => {
    if (!away) return
    let alive = true
    const ask = async () => {
      try {
        const response = await fetch("/api/build", {
          cache: "no-store",
          credentials: "same-origin",
        })
        const build = response.headers.get("x-dues-build")
        if (!alive || !response.ok || !build) return
        noteServerAnswer(response.headers.get("x-dues-update") === "running")
        noteServerBuild(build)
        void client.invalidateQueries()
      } catch {
        // Still away.
      }
    }
    const timer = setInterval(() => void ask(), ASK_EVERY_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [away, client])

  if (!used) return null
  const shown = away && !open
  return (
    <div
      role="status"
      aria-live="polite"
      aria-hidden={!shown}
      data-shown={shown || undefined}
      className={cn(
        "pointer-events-none fixed top-[calc(env(safe-area-inset-top)+var(--app-bar-height,3.5rem)+0.75rem)] left-1/2 z-[60] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-foreground/8 bg-popover/95 py-1.5 pr-3.5 pl-2.5 text-[13px] font-medium text-foreground shadow-lift backdrop-blur transition-[opacity,translate,visibility] duration-200 ease-out",
        shown
          ? "visible translate-y-0 opacity-100"
          : "invisible -translate-y-2 opacity-0"
      )}
    >
      <Spinner className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">{t("update.serverUpdating")}</span>
    </div>
  )
}
