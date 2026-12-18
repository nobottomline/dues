import { memo, useMemo } from "react"
import {
  ArrowUpDownIcon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
  Link2Icon,
  Link2OffIcon,
  MoreHorizontalIcon,
  PencilIcon,
  RefreshCwIcon,
  Trash2Icon,
  CircleDotIcon,
  TriangleAlertIcon,
} from "lucide-react"
import type { LedgerRow } from "@shared/analytics"
import { PAYMENT_STATUSES } from "@shared/domain"
import { today } from "@shared/dates"
import { webLink } from "@shared/web-url"
import {
  ContextActionItems,
  DropdownActionItems,
  type MenuAction,
} from "@/components/app/action-menu"
import { Money } from "@/components/app/money"
import { MethodChip, PartyChip } from "@/components/app/money-chips"
import {
  planChangePrefill,
  renewalPrefill,
  usePaymentDialog,
} from "@/components/app/payment-dialog"
import { ServiceMark } from "@/components/app/service-mark"
import { PaymentStatusBadge } from "@/components/app/status"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useFormat } from "@/lib/format"
import {
  useCanEdit,
  useOverviewSummary,
  useServerInfo,
  useWrite,
} from "@/lib/queries"
import { cn } from "@/lib/utils"
import { budgetName } from "@/features/budgets/labels"
import { type Lookups } from "@/features/payments/shared"

/** A month of payments: its name and what its counted records add up to. */
export const MonthHeader = memo(function MonthHeader({
  month,
  total,
  reporting,
  className,
  ref,
  outdated,
}: {
  month: string
  total: number
  reporting: string
  className?: string
  ref?: React.Ref<HTMLDivElement>
  /** The total awaits a refresh after a write. */
  outdated?: boolean
}) {
  const f = useFormat()
  return (
    <div
      ref={ref}
      // The total awaits a refresh: say so, not only by fading it.
      aria-busy={outdated || undefined}
      className={cn("flex items-baseline justify-between py-2", className)}
    >
      <h2 className="text-[14px] font-semibold tracking-[-0.01em]">
        {f.monthYear(month)}
      </h2>
      <Money
        whole
        minor={total}
        currency={reporting}
        className={cn(
          "font-figure text-[12.5px] text-muted-foreground transition-opacity",
          outdated && "opacity-40"
        )}
      />
    </div>
  )
})

function LazyPaymentDropdownActions({
  row,
  lookups,
  tools,
  onDuplicate,
  onDelete,
}: {
  row: LedgerRow
  lookups: Lookups
  tools: PaymentActionTools
  onDuplicate: (row: LedgerRow) => void
  onDelete: (ids: string[]) => void
}) {
  return (
    <DropdownActionItems
      actions={paymentActions(row, lookups, tools, { onDuplicate, onDelete })}
    />
  )
}

function LazyPaymentContextActions({
  row,
  lookups,
  tools,
  onDuplicate,
  onDelete,
}: {
  row: LedgerRow
  lookups: Lookups
  tools: PaymentActionTools
  onDuplicate: (row: LedgerRow) => void
  onDelete: (ids: string[]) => void
}) {
  return (
    <ContextActionItems
      actions={paymentActions(row, lookups, tools, { onDuplicate, onDelete })}
    />
  )
}

export const PaymentRow = memo(function PaymentRow({
  row: r,
  reporting,
  lookups,
  tools,
  checked,
  selecting,
  onToggle,
  onDuplicate,
  onDelete,
}: {
  row: LedgerRow
  reporting: string
  lookups: Lookups
  /** Shared by every row of the list (usePaymentActionTools). */
  tools: PaymentActionTools
  checked: boolean
  selecting: boolean
  onToggle: (id: string, shift: boolean) => void
  onDuplicate: (row: LedgerRow) => void
  onDelete: (ids: string[]) => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const { dialog, canEdit } = tools
  const account = lookups.accounts.get(r.accountId)
  const service = account ? lookups.services.get(account.serviceId) : undefined
  const plan = r.planId ? lookups.plans.get(r.planId) : undefined
  const method = r.methodId ? lookups.methods.get(r.methodId) : undefined
  const party = r.reimburseById
    ? lookups.parties.get(r.reimburseById)
    : undefined
  const budget = r.budgetId ? lookups.budgets.get(r.budgetId) : undefined
  const paidOnLabel = f.dateSmart(r.paidOn)
  const signedMinor = r.kind === "refund" ? -r.amountMinor : r.amountMinor
  const selectLabel = t("payments.selectRow", {
    name: service?.name ?? "—",
    date: paidOnLabel,
  })
  const mark = (
    <ServiceMark
      service={service}
      size="md"
      className={cn(
        checked && "ring-2 ring-ink ring-offset-2 ring-offset-background"
      )}
    />
  )

  return (
    // The divider stays on this wrapper; the highlight overhangs it, rounded.
    <div>
      <ContextMenu>
        <ContextMenuTrigger
          render={
            // No row role: a row exists only inside a table or grid. The
            // menu ("⋯") and the selection toggle are its keyboard way in.
            <div
              className={cn(
                "group relative -mx-2 grid cursor-default grid-cols-[auto_1fr_auto] items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-wash data-popup-open:bg-wash @3xl/main:grid-cols-[auto_5.5rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,0.8fr)_8rem_7rem_auto] @3xl/main:gap-4 @3xl/main:px-4",
                checked &&
                  "bg-wash hover:bg-wash-strong data-popup-open:bg-wash-strong",
                !r.counts && "text-muted-foreground"
              )}
              onClick={(e) => {
                if (
                  (e.target as HTMLElement).closest(
                    "button, a, [role=checkbox], [role=menuitem]"
                  )
                )
                  return
                if (
                  canEdit &&
                  (selecting || e.metaKey || e.ctrlKey || e.shiftKey)
                )
                  onToggle(r.id, e.shiftKey)
                else dialog.open({ edit: r })
              }}
            />
          }
        >
          <div className="flex items-center">
            <Checkbox
              checked={checked}
              onClick={(e) => {
                e.stopPropagation()
                onToggle(r.id, e.shiftKey)
              }}
              aria-label={selectLabel}
              className={cn(
                "hidden @3xl/main:flex",
                !checked &&
                  !selecting &&
                  // Faded until hover only where hovering exists (not a touch iPad).
                  "group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:hover)]:opacity-0",
                !canEdit && "@3xl/main:hidden"
              )}
            />
            {/* Compact rows: the service mark is the selection toggle, the
                way a tap on an avatar selects a mail; the rest of the row
                opens the payment. */}
            {canEdit ? (
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                aria-label={selectLabel}
                // A finger-sized target around the 32px mark.
                className="relative rounded-[10px] outline-none after:absolute after:-inset-1.5 focus-visible:ring-3 focus-visible:ring-ring/50 @3xl/main:hidden"
                onClick={(e) => {
                  e.stopPropagation()
                  onToggle(r.id, e.shiftKey)
                }}
              >
                {mark}
              </button>
            ) : (
              <span className="@3xl/main:hidden">{mark}</span>
            )}
          </div>
          <div className="hidden tabular text-sm text-muted-foreground @3xl/main:block">
            {paidOnLabel}
          </div>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="hidden @3xl/main:inline-flex">
              <ServiceMark service={service} size="sm" />
            </span>
            <div className="min-w-0">
              <div
                className={cn(
                  "flex items-center gap-1.5 truncate text-sm font-medium",
                  r.status === "void" &&
                    "line-through decoration-muted-foreground/40"
                )}
              >
                <span className="truncate">{service?.name ?? "—"}</span>
                {r.kind !== "subscription" && (
                  <span className="shrink-0 rounded-full bg-wash-strong px-1.5 py-px text-[10px] font-medium text-text-2">
                    {t(`kind.${r.kind}`)}
                  </span>
                )}
                <PaymentStatusBadge status={r.status} />
                {r.fromBalance && (
                  <span
                    className="shrink-0 rounded-full border px-1.5 py-px text-[10px] font-medium text-muted-foreground"
                    title={t(
                      r.kind === "refund"
                        ? "payments.toBalanceHint"
                        : "payments.fromBalanceHint"
                    )}
                  >
                    {t(
                      r.kind === "refund"
                        ? "payments.toBalance"
                        : "payments.fromBalance"
                    )}
                  </span>
                )}
                {party && (
                  <PartyChip
                    party={party}
                    // Compact rows keep room for the service name.
                    className="max-w-24 shrink-0 @3xl/main:max-w-none"
                  />
                )}
                {(r.offBudget || r.budgetId) && (
                  <span className="max-w-28 shrink-0 truncate rounded-full border px-1.5 py-px text-[10px] font-medium text-muted-foreground">
                    {r.offBudget
                      ? t("budget.leftOut")
                      : budgetName(
                          t,
                          budget ?? { name: null, scope: "manual" }
                        )}
                  </span>
                )}
                {r.duplicateOfId && (
                  <span title={t("payments.duplicateOf")}>
                    <Link2Icon className="size-3.5 text-muted-foreground" />
                  </span>
                )}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                <span className="@3xl/main:hidden">{paidOnLabel} · </span>
                {account?.label}
                <span className="@3xl/main:hidden">
                  {plan ? ` · ${plan.name}` : ""}
                </span>
              </div>
            </div>
          </div>
          <div className="hidden min-w-0 truncate text-sm @3xl/main:block">
            {plan ? (
              plan.name
            ) : r.kind === "subscription" ? (
              <span className="text-muted-foreground/70 italic">
                {t("subs.noPlan")}
              </span>
            ) : null}
            {r.seats > 1 && (
              <span className="ml-1 text-xs text-muted-foreground">
                ×{r.seats}
              </span>
            )}
          </div>
          <div
            className="hidden min-w-0 truncate text-xs text-muted-foreground @3xl/main:block"
            title={r.note ?? undefined}
          >
            {method ? <MethodChip method={method} /> : r.channel}
          </div>
          <div className="text-right">
            {r.offCard && method && (
              <span
                className="mr-1 inline-flex align-[-2px] text-warning"
                title={t("payments.offCard", {
                  currency: r.currency,
                  card: method.currency ?? "",
                })}
              >
                <TriangleAlertIcon className="size-3.5" strokeWidth={2} />
                <span className="sr-only">
                  {t("payments.offCard", {
                    currency: r.currency,
                    card: method.currency ?? "",
                  })}
                </span>
              </span>
            )}
            <Money
              minor={signedMinor}
              currency={r.currency}
              signed={r.kind === "refund"}
              className={cn(
                "font-figure text-[13.5px]",
                r.kind === "refund" && "text-positive"
              )}
            />
            <div className="font-figure text-[12px] text-muted-foreground @3xl/main:hidden">
              {r.currency !== reporting && r.reportingMinor !== null && (
                <>
                  ≈{" "}
                  <Money
                    minor={
                      r.kind === "refund" ? -r.reportingMinor : r.reportingMinor
                    }
                    currency={reporting}
                  />
                </>
              )}
              {r.currency !== reporting && r.reportingMinor === null && (
                <span title={t("payments.noRate")}>
                  ≈ ?<span className="sr-only">{t("payments.noRate")}</span>
                </span>
              )}
            </div>
          </div>
          <div className="hidden text-right font-figure text-[12.5px] text-muted-foreground @3xl/main:block">
            {r.currency === reporting ? (
              <span className="opacity-40">·</span>
            ) : r.reportingMinor === null ? (
              <span title={t("payments.noRate")}>?</span>
            ) : (
              <Money
                minor={
                  r.kind === "refund" ? -r.reportingMinor : r.reportingMinor
                }
                currency={reporting}
              />
            )}
          </div>
          {/* Compact rows open on tap or click and have the context menu;
              this "⋯" shows over the amount only for the keyboard. */}
          <div className="pointer-events-none absolute inset-y-0 right-1 flex items-center opacity-0 has-focus-visible:pointer-events-auto has-focus-visible:opacity-100 has-data-popup-open:pointer-events-auto has-data-popup-open:opacity-100 @3xl/main:pointer-events-auto @3xl/main:static @3xl/main:block @3xl/main:opacity-100">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="bg-background @3xl/main:bg-transparent @3xl/main:group-hover:opacity-100 @3xl/main:focus-visible:opacity-100 @3xl/main:data-popup-open:opacity-100 @3xl/main:[@media(hover:hover)]:opacity-0"
                    aria-label={t("action.more")}
                  />
                }
              >
                <MoreHorizontalIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <LazyPaymentDropdownActions
                  row={r}
                  lookups={lookups}
                  tools={tools}
                  onDuplicate={onDuplicate}
                  onDelete={onDelete}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-56">
          <LazyPaymentContextActions
            row={r}
            lookups={lookups}
            tools={tools}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        </ContextMenuContent>
      </ContextMenu>
    </div>
  )
})

/**
 * What the actions of a list's rows share, made once by the list: a write
 * (with its error copy and formatters) and catalog lookups per row would
 * be made again for every row scrolled into view.
 */
export function usePaymentActionTools() {
  const { t } = useI18n()
  const dialog = usePaymentDialog()
  const update = useWrite(
    ({ id, patch }: { id: string; patch: object }) =>
      api.updatePayment(id, patch),
    {
      success: t("form.saved"),
    }
  )
  const asOf = useOverviewSummary().data?.asOf
  const canEdit = useCanEdit()
  const demo = useServerInfo().data?.demo !== false
  const { mutate } = update
  return useMemo(
    () => ({ t, dialog, update: mutate, asOf, canEdit, demo }),
    [t, dialog, mutate, asOf, canEdit, demo]
  )
}

export type PaymentActionTools = ReturnType<typeof usePaymentActionTools>

/** One action list rendered both as the row's context menu and its "…" menu. */
export function paymentActions(
  r: LedgerRow,
  lookups: Lookups,
  { t, dialog, update, asOf, canEdit, demo }: PaymentActionTools,
  handlers: {
    onDuplicate: (row: LedgerRow) => void
    onDelete: (ids: string[]) => void
  }
): MenuAction[] {
  const account = lookups.accounts.get(r.accountId)
  // In the shared demo a link is anyone's text, not one to follow (as on
  // the service page); a value saved before addresses were checked may be
  // no web address at all.
  const source = demo ? null : webLink(r.sourceUrl)
  const openSource: MenuAction[] = source
    ? [
        {
          label: t("action.openLink"),
          icon: <ExternalLinkIcon />,
          onSelect: () =>
            window.open(source.href, "_blank", "noopener,noreferrer"),
        },
      ]
    : []
  // Viewers: look, follow the receipt link; nothing that changes the ledger.
  if (!canEdit)
    return [
      {
        label: t("action.view"),
        icon: <EyeIcon />,
        onSelect: () => dialog.open({ edit: r }),
      },
      ...openSource,
    ]

  const renew = () => {
    if (!account) return
    dialog.open({
      prefill: renewalPrefill(r, account, asOf ?? today()),
    })
  }

  const list: MenuAction[] = [
    {
      label: t("action.edit"),
      icon: <PencilIcon />,
      onSelect: () => dialog.open({ edit: r }),
    },
    {
      label: t("action.duplicate"),
      icon: <CopyIcon />,
      onSelect: () => {
        const { id: _id, externalId: _e, duplicateOfId: _d, ...rest } = r
        dialog.open({ prefill: rest })
      },
    },
  ]
  if (r.kind === "subscription") {
    list.push({
      label: t("action.renew"),
      icon: <RefreshCwIcon />,
      onSelect: renew,
    })
    if (
      r.inEffect &&
      r.coverStart &&
      r.coverEnd &&
      r.coverEnd > r.coverStart &&
      r.coverEnd > (asOf ?? today())
    )
      list.push({
        label: t("action.changePlan"),
        icon: <ArrowUpDownIcon />,
        onSelect: () => {
          if (!account) return
          dialog.open({
            replace: r,
            prefill: planChangePrefill(r, account, asOf ?? today()),
          })
        },
      })
  }
  list.push("separator")
  list.push({
    label: t("action.setStatus"),
    icon: <CircleDotIcon />,
    choice: {
      value: r.status,
      options: PAYMENT_STATUSES.map((s) => ({
        value: s,
        label: t(`status.${s}`),
      })),
      onChange: (status) => update({ id: r.id, patch: { status } }),
    },
  })
  if (r.duplicateOfId) {
    list.push({
      label: t("action.unlinkDuplicate"),
      icon: <Link2OffIcon />,
      onSelect: () => update({ id: r.id, patch: { duplicateOfId: null } }),
    })
  } else {
    list.push({
      label: t("action.markDuplicate"),
      icon: <Link2Icon />,
      onSelect: () => handlers.onDuplicate(r),
    })
  }
  list.push(...openSource)
  list.push("separator")
  list.push({
    label: t("action.delete"),
    icon: <Trash2Icon />,
    destructive: true,
    onSelect: () => handlers.onDelete([r.id]),
  })
  return list
}
