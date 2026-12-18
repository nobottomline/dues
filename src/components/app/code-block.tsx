import { CopyButton } from "@/components/app/copy-button"
import { useI18n } from "@/i18n"
import { cn } from "@/lib/utils"

/** A command or snippet to paste somewhere else, with its copy button. */
export function CodeBlock({
  value,
  label,
  className,
}: {
  value: string
  /** What the copy button copies, for screen readers ("Copy command"). */
  label?: string
  className?: string
}) {
  const { t } = useI18n()
  return (
    <div className={cn("group relative mt-2 rounded-lg bg-wash", className)}>
      {/* Stops short of the copy button, so text never scrolls under it. */}
      <pre className="mr-10 overflow-x-auto py-2.5 pr-1 pl-3 font-mono text-[12px] leading-relaxed">
        {value}
      </pre>
      <CopyButton
        value={value}
        label={label ?? t("api.copySnippet")}
        className="absolute top-1.5 right-1.5 text-muted-foreground"
      />
    </div>
  )
}
