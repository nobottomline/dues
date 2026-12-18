import type { AccountStatus } from "@shared/analytics"
import type { PaymentStatus } from "@shared/domain"
import { cn } from "@/lib/utils"
import { useI18n } from "@/i18n"

const ACCOUNT_TONE: Record<AccountStatus, string> = {
  active: "bg-positive",
  banned: "bg-destructive",
  scheduled: "bg-chart-5",
  due_soon: "bg-warning",
  grace: "bg-negative",
  expired: "bg-muted-foreground/50",
  ended: "bg-muted-foreground/30",
  one_time: "bg-chart-5",
  empty: "bg-muted-foreground/20",
}

export function AccountStatusBadge({
  status,
  className,
}: {
  status: AccountStatus
  className?: string
}) {
  const { t } = useI18n()
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs text-muted-foreground",
        className
      )}
    >
      <span className="relative flex size-1.5">
        {(status === "due_soon" || status === "grace") && (
          <span
            className={cn(
              "absolute inline-flex size-full animate-ping rounded-full opacity-60",
              ACCOUNT_TONE[status]
            )}
          />
        )}
        <span
          className={cn(
            "relative inline-flex size-1.5 rounded-full",
            ACCOUNT_TONE[status]
          )}
        />
      </span>
      {t(`account.status.${status}`)}
    </span>
  )
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const { t } = useI18n()
  if (status === "paid") return null
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border border-transparent px-2 py-px text-[10px] font-medium tracking-wide uppercase",
        status === "pending" && "bg-warning/12 text-warning",
        status === "void" &&
          "bg-wash text-muted-foreground line-through decoration-muted-foreground/50",
        status === "failed" && "bg-destructive/12 text-destructive"
      )}
    >
      {t(`status.${status}`)}
    </span>
  )
}

/** Small marker for accounts verified with documents. */
export function KycBadge({ className }: { className?: string }) {
  const { t } = useI18n()
  return (
    <span
      title={t("account.kycHint")}
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-full border border-transparent bg-positive/12 px-1.5 text-[10px] font-semibold tracking-wide text-positive",
        className
      )}
    >
      KYC
    </span>
  )
}
