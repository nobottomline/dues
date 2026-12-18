import { Link } from "@tanstack/react-router"
import { CircleArrowUpIcon, ShieldAlertIcon } from "lucide-react"
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { underway } from "@/features/update/update-state"
import { useI18n } from "@/i18n"
import { useUpdateOverview, useUpdateSignal } from "@/lib/update-signal"
import { cn } from "@/lib/utils"

/**
 * A newer release is out (server admins only), beside a way to Settings: a
 * small arrow-up mark, a shield for a security fix. Says so to screen
 * readers too.
 */
export function UpdateMark({ className }: { className?: string }) {
  const { signal, hint } = useUpdateSignal()
  if (!signal) return null
  const Icon = signal === "security" ? ShieldAlertIcon : CircleArrowUpIcon
  return (
    <>
      <Icon
        aria-hidden
        data-update-mark={signal}
        strokeWidth={2}
        className={cn(
          "size-4 shrink-0",
          signal === "security" ? "text-warning" : "text-brand",
          className
        )}
      >
        <title>{hint}</title>
      </Icon>
      <span className="sr-only">{hint}</span>
    </>
  )
}

/**
 * On a phone's tab bar, where a mark would crowd the icon: a small dot on
 * More, which opens onto Settings and the update row.
 */
export function UpdateDot({ className }: { className?: string }) {
  const { signal, hint } = useUpdateSignal()
  if (!signal) return null
  return (
    <>
      <span
        aria-hidden
        title={hint}
        data-update-dot={signal}
        className={cn(
          "inline-block size-1.5 shrink-0 rounded-full",
          signal === "security" ? "bg-warning" : "bg-brand",
          className
        )}
      />
      <span className="sr-only">{hint}</span>
    </>
  )
}

/**
 * The sidebar's own row for a release on offer, above Settings, the way
 * desktop apps offer theirs: what it is in a word and where it leads (the
 * Updates block, where the notes and the button are). While an update
 * runs it says so instead.
 */
export function SidebarUpdate() {
  const { t } = useI18n()
  const { data } = useUpdateOverview()
  const { signal, hint } = useUpdateSignal()
  const going = underway(data)
  if (!signal && !going) return null
  const security = signal === "security" && !going
  const version = `v${going?.to ?? data?.available?.version ?? ""}`
  const Icon = security ? ShieldAlertIcon : CircleArrowUpIcon
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={
          <Link
            to="/settings"
            search={{ section: "server" }}
            aria-label={going ? t("update.underway", { version }) : hint}
          />
        }
        data-update-row={going ? "running" : signal}
        className={cn(
          "h-9 gap-3 px-[11px] text-[13.5px] font-medium transition-colors",
          security
            ? "bg-warning/10 text-warning hover:bg-warning/15 hover:text-warning"
            : "bg-brand/8 text-brand hover:bg-brand/12 hover:text-brand"
        )}
      >
        {going ? (
          <Spinner className="size-[18px]! shrink-0" />
        ) : (
          <Icon className="size-[18px]! shrink-0" strokeWidth={1.9} />
        )}
        <span className="truncate whitespace-nowrap">
          {going
            ? t("update.underway", { version })
            : t("update.action", { version })}
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
