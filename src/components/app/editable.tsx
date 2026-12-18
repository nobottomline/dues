import type { ReactNode } from "react"
import { useI18n } from "@/i18n"
import { useCanEdit } from "@/lib/queries"
import { cn } from "@/lib/utils"

/**
 * Something that changes the workspace: shown only to people who may
 * change it (owners and editors). Viewers never see a control that would
 * only fail for them.
 */
export function Editable({
  children,
  fallback = null,
}: {
  children: ReactNode
  fallback?: ReactNode
}) {
  return useCanEdit() ? children : fallback
}

/**
 * Settings and forms a viewer may read but not change: every control
 * inside is disabled (a disabled fieldset), with a short note on top.
 */
export function ReadOnlyFieldset({
  children,
  className,
  note = true,
}: {
  children: ReactNode
  className?: string
  note?: boolean
}) {
  const canEdit = useCanEdit()
  const { t } = useI18n()
  return (
    <fieldset
      disabled={!canEdit}
      className={cn("min-w-0 disabled:opacity-100", className)}
    >
      {!canEdit && note && (
        <p className="mb-4 rounded-lg bg-wash px-3 py-2 text-[12.5px] leading-relaxed text-muted-foreground">
          {t("workspace.readOnlyNote")}
        </p>
      )}
      {children}
    </fieldset>
  )
}
