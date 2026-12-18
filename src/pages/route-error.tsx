import { useRouter, type ErrorComponentProps } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { Logo } from "@/components/app/logo"
import { useEffect, useState } from "react"
import { useI18n } from "@/i18n"
import {
  attempted,
  checkServer,
  outdated,
  PageCodeError,
  updateNow,
} from "@/lib/pwa"

/**
 * A page failed to render. If the server, asked now, runs a newer release,
 * the failure is almost always old code reading new data or a chunk the
 * release replaced: the app updates itself instead of showing the error.
 * Otherwise it says so plainly, with the technical message small, and
 * offers to try again.
 */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter()
  const { t } = useI18n()
  const [updating, setUpdating] = useState(
    () => outdated() && !attempted() && navigator.onLine
  )
  useEffect(() => {
    let live = true
    let stalled: ReturnType<typeof setTimeout> | undefined
    void checkServer().then((newer) => {
      // Says "updating" only while a reload is really on its way, and not
      // for ever if the reload itself hangs.
      if (!live) return
      const reloading = newer && updateNow({ force: true })
      setUpdating(reloading)
      if (reloading) stalled = setTimeout(() => setUpdating(false), 10_000)
    })
    return () => {
      live = false
      clearTimeout(stalled)
    }
  }, [])
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center">
      <Logo className="size-10 opacity-80" />
      {updating ? (
        <p className="max-w-md text-sm text-muted-foreground">
          {t("error.updating")}
        </p>
      ) : (
        <>
          <p className="max-w-md text-[15px] font-semibold tracking-[-0.01em]">
            {t("error.title")}
          </p>
          <p className="max-w-md text-[12px] leading-relaxed break-words text-muted-foreground">
            {error instanceof Error ? error.message : String(error)}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              if (error instanceof PageCodeError) return location.reload()
              reset()
              void router.invalidate()
            }}
          >
            {t("error.retry")}
          </Button>
        </>
      )}
    </div>
  )
}
