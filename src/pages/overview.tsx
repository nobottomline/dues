import { Link, useNavigate } from "@tanstack/react-router"
import {
  ArrowDownRightIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  MinusIcon,
  CircleSlashIcon,
  ListIcon,
  MoreHorizontalIcon,
  PlusIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useMemo, useState } from "react"
import type { LedgerRow, MonthlyPoint } from "@shared/analytics"
import { diffDays } from "@shared/dates"
import {
  ContextActionItems,
  DropdownActionItems,
  type MenuAction,
} from "@/components/app/action-menu"
import { Hero3D } from "@/components/app/hero-3d"
import { OwedStrip } from "@/components/app/owed-strip"
import { PasskeyNudge } from "@/components/app/passkey-nudge"
import { Logo } from "@/components/app/logo"
import { Money } from "@/components/app/money"
import {
  PageSkeleton,
  QueryError,
  ROW_ACTION,
  ROW_HIGHLIGHT,
  RuledList,
  Section,
  Stat,
  StatRow,
} from "@/components/app/page"
import { usePaymentDialog, useRenew } from "@/components/app/payment-dialog"
import { SpendBars } from "@/features/overview/spend-bars"
import { ServiceMark } from "@/components/app/service-mark"
import { Silk } from "@/components/app/silk"
import { PaymentStatusBadge } from "@/components/app/status"
import { Button } from "@/components/ui/button"
import type { ChartConfig } from "@/components/ui/chart"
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { DeletePaymentsDialog } from "@/features/payments/delete-dialog"
import { DuplicateDialog } from "@/features/payments/duplicate"
import {
  paymentActions,
  usePaymentActionTools,
  type PaymentActionTools,
} from "@/features/payments/rows"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useFormat } from "@/lib/format"
import {
  useCanEdit,
  useLookups,
  useOverviewSummary,
  useRenewalPayers,
  useWrite,
} from "@/lib/queries"
import { cn } from "@/lib/utils"

type Range = "12" | "24" | "all"

type Lookups = ReturnType<typeof useLookups>

export function OverviewPage() {
  const { t } = useI18n()
  const ledger = useOverviewSummary()
  const lookups = useLookups()
  const canEdit = useCanEdit()
  const payment = usePaymentDialog()

  if (ledger.isPending) return <PageSkeleton />
  if (ledger.isError) return <QueryError onRetry={() => ledger.refetch()} />
  const { overview, recent, paymentCount } = ledger.data
  const cur = overview.reportingCurrency

  if (paymentCount === 0) {
    if (!canEdit)
      return (
        <Empty className="mt-16" data-tour="ledger-empty">
          <EmptyHeader>
            <EmptyMedia>
              <Logo className="size-14" />
            </EmptyMedia>
            <EmptyTitle className="text-2xl font-semibold tracking-tight">
              {t("empty.title")}
            </EmptyTitle>
            <EmptyDescription>
              {t("workspace.role.viewerHint")}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    return (
      <Empty className="mt-16" data-tour="ledger-empty">
        <EmptyHeader>
          <EmptyMedia>
            <Logo className="size-14" />
          </EmptyMedia>
          <EmptyTitle className="text-2xl font-semibold tracking-tight">
            {t("empty.title")}
          </EmptyTitle>
          <EmptyDescription>{t("empty.body")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => payment.open()}>
            <PlusIcon /> {t("action.addPayment")}
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  const k = overview.kpis
  // Whole percent, as shown: a change that rounds to 0% is no change, and
  // must not read as a rise (red) or a fall (green).
  const delta =
    k.lastMonthMinor > 0
      ? Math.round(
          ((k.thisMonthMinor - k.lastMonthMinor) / k.lastMonthMinor) * 100
        )
      : null

  return (
    <div className="flex flex-col gap-8 md:gap-10">
      {/* Summary: the one place with the signature visual. */}
      <section
        data-tour="overview-month"
        className="relative -mr-[max(1rem,env(safe-area-inset-right))] -ml-[max(1rem,env(safe-area-inset-left))] overflow-hidden border-b md:mx-0 md:rounded-2xl md:border"
      >
        <Silk />
        <Hero3D className="pointer-events-none absolute top-1/2 right-[4%] hidden h-[92%] -translate-y-1/2 lg:block" />
        <div className="relative pt-6 pr-[max(1.25rem,env(safe-area-inset-right))] pb-5 pl-[max(1.25rem,env(safe-area-inset-left))] md:px-8 md:pt-8 md:pb-7">
          {/* On a phone the month's figure alone is the tour's target: the
              section itself runs to both edges of the screen. On a screen
              too short for even that, the figure without its comparison. */}
          <div data-tour="overview-month-figure">
            <div data-tour="overview-month-amount" className="w-fit">
              <div className="text-[13px] font-medium text-text-2">
                {t("overview.thisMonth")}
              </div>
              <Money
                whole
                minor={k.thisMonthMinor}
                currency={cur}
                className="mt-1.5 block font-display text-[44px] leading-none md:text-[56px]"
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              {delta !== null && (
                <span
                  className={cn(
                    "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-figure text-[12px]",
                    delta > 0
                      ? "bg-negative/12 text-negative"
                      : delta < 0
                        ? "bg-positive/12 text-positive"
                        : "bg-wash text-text-2"
                  )}
                >
                  {delta > 0 ? (
                    <ArrowUpRightIcon className="size-3.5" />
                  ) : delta < 0 ? (
                    <ArrowDownRightIcon className="size-3.5" />
                  ) : (
                    <MinusIcon className="size-3.5" />
                  )}
                  {Math.abs(delta)}%
                </span>
              )}
              <span>
                {t("overview.lastMonth")}{" "}
                <Money
                  whole
                  minor={k.lastMonthMinor}
                  currency={cur}
                  className="text-text-2"
                />
              </span>
              <span className="hidden sm:inline">·</span>
              <span>
                {t("overview.activeAccounts", {
                  count: k.activeAccounts,
                  services: k.activeServices,
                })}
              </span>
            </div>
          </div>
          <StatRow className="mt-6 max-w-2xl gap-x-6 border-t pt-5">
            <Stat
              label={t("overview.runRate")}
              hint={t("overview.runRateHint")}
            >
              <Money whole minor={k.monthlyRunRateMinor} currency={cur} />
            </Stat>
            <Stat label={t("overview.yearToDate")}>
              <Money whole minor={k.yearToDateMinor} currency={cur} />
            </Stat>
            <Stat label={t("overview.last12")}>
              <Money whole minor={k.last12MonthsMinor} currency={cur} />
            </Stat>
            <Stat label={t("overview.allTime")}>
              <Money whole minor={k.allTimeMinor} currency={cur} />
            </Stat>
          </StatRow>
        </div>
      </section>

      <PasskeyNudge />
      <OwedStrip />

      {overview.incompleteCount > 0 && (
        <div className="-mt-4 flex items-start gap-2.5 rounded-2xl border border-warning/30 bg-warning/8 px-4 py-3 text-[13px]">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          {t("overview.incomplete", { count: overview.incompleteCount })}
        </div>
      )}

      {/* minmax(0, …): long names truncate instead of widening the column. */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-10">
        <Upcoming
          overview={ledger.data.overview}
          payers={ledger.data.payers}
          lookups={lookups}
        />
        <ByService overview={ledger.data.overview} lookups={lookups} />
      </div>

      <SpendChart monthly={overview.monthly} currency={cur} lookups={lookups} />

      <Recent rows={recent} lookups={lookups} currency={cur} />
    </div>
  )
}

type UpcomingRenewal = NonNullable<
  ReturnType<typeof useOverviewSummary>["data"]
>["overview"]["upcoming"][number]

function Upcoming({
  overview,
  payers: payersMap,
  lookups,
}: {
  overview: NonNullable<
    ReturnType<typeof useOverviewSummary>["data"]
  >["overview"]
  payers: Record<string, string>
  lookups: Lookups
}) {
  const { t } = useI18n()
  const f = useFormat()
  const navigate = useNavigate()
  const canEdit = useCanEdit()
  const renew = useRenew()
  const payers = useRenewalPayers(payersMap)
  const cancel = useWrite(
    (accountId: string) => api.updateAccount(accountId, { renewal: "off" }),
    { success: t("account.cancelled") }
  )

  const actions = (u: UpcomingRenewal): MenuAction[] => {
    const browse: MenuAction[] = [
      {
        label: t("action.open"),
        icon: <ArrowRightIcon />,
        onSelect: () =>
          navigate({
            to: "/services/$serviceId",
            params: { serviceId: u.serviceId },
          }),
      },
      {
        label: t("action.viewPayments"),
        icon: <ListIcon />,
        onSelect: () =>
          navigate({ to: "/payments", search: { account: u.accountId } }),
      },
    ]
    if (!canEdit) return browse
    return [
      {
        label: t("action.renew"),
        icon: <RefreshCwIcon />,
        onSelect: () => renew(u.accountId, u.paymentId),
      },
      "separator",
      ...browse,
      "separator",
      {
        label: t("action.cancelRenewal"),
        icon: <CircleSlashIcon />,
        onSelect: () => cancel.mutate(u.accountId),
      },
    ]
  }

  return (
    <Section title={t("overview.upcoming")}>
      {overview.upcoming.length === 0 ? (
        <p className="border-y py-8 text-center text-[13px] text-muted-foreground">
          {t("overview.upcomingEmpty")}
        </p>
      ) : (
        <RuledList>
          {overview.upcoming.slice(0, 7).map((u, i) => {
            const service = lookups.services.get(u.serviceId)
            const account = lookups.accounts.get(u.accountId)
            const days = diffDays(overview.asOf, u.dueOn)
            const payer = lookups.parties.get(payers(u) ?? "")
            return (
              <li key={`${u.accountId}-${u.dueOn}-${i}`}>
                <ContextMenu>
                  <ContextMenuTrigger
                    render={<div className={ROW_HIGHLIGHT} />}
                  >
                    <Link
                      to="/services/$serviceId"
                      params={{ serviceId: u.serviceId }}
                      className="flex h-14 min-w-0 flex-1 items-center gap-3 rounded-lg pl-2"
                    >
                      <ServiceMark
                        service={service}
                        name={service?.name}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-medium">
                          {service?.name}
                        </div>
                        <div className="truncate text-[12.5px] text-muted-foreground">
                          {account?.label}
                          {payer && (
                            <span className="text-text-2">
                              {" "}
                              · {t("overview.paidBackBy", { name: payer.name })}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        <Money
                          minor={u.amountMinor}
                          currency={u.currency}
                          className="font-figure text-[13.5px]"
                        />
                        <div
                          className={cn(
                            "text-[12px]",
                            days < 0
                              ? "text-negative"
                              : days <= 3
                                ? "text-warning"
                                : "text-muted-foreground"
                          )}
                        >
                          {days === 0
                            ? t("overview.dueToday")
                            : days > 0
                              ? `${f.dateSmart(u.dueOn)} · ${t("overview.dueIn", { days })}`
                              : t("overview.overdue", { days: -days })}
                        </div>
                      </div>
                    </Link>
                    {days <= 7 && canEdit ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("action.renew")}
                        title={t("action.renew")}
                        onClick={() => renew(u.accountId, u.paymentId)}
                        className={ROW_ACTION}
                      >
                        <RefreshCwIcon />
                      </Button>
                    ) : (
                      <span aria-hidden className="size-7 shrink-0" />
                    )}
                  </ContextMenuTrigger>
                  <ContextMenuContent className="w-52">
                    <LazyContextActions get={() => actions(u)} />
                  </ContextMenuContent>
                </ContextMenu>
              </li>
            )
          })}
        </RuledList>
      )}
    </Section>
  )
}

function ByService({
  overview,
  lookups,
}: {
  overview: NonNullable<
    ReturnType<typeof useOverviewSummary>["data"]
  >["overview"]
  lookups: Lookups
}) {
  const { t } = useI18n()
  const cur = overview.reportingCurrency
  const top = overview.services.slice(0, 7)
  const max = Math.max(1, ...top.map((s) => s.totalMinor))
  return (
    <Section
      title={t("overview.byService")}
      action={
        <span className="text-[12px] text-muted-foreground">
          {t("overview.allTime")}
        </span>
      }
    >
      <RuledList>
        {top.map((s) => {
          const service = lookups.services.get(s.serviceId)
          return (
            <li key={s.serviceId}>
              <Link
                to="/services/$serviceId"
                params={{ serviceId: s.serviceId }}
                className="-mx-2 flex h-14 items-center gap-3 rounded-lg px-2 transition-colors hover:bg-wash"
              >
                <ServiceMark service={service} name={service?.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex items-baseline justify-between gap-3">
                    <span className="truncate text-[13.5px] font-medium">
                      {service?.name}
                    </span>
                    <span className="flex shrink-0 items-baseline gap-2">
                      <Money
                        whole
                        minor={s.totalMinor}
                        currency={cur}
                        className="font-figure text-[13px]"
                      />
                      <span className="w-8 text-right font-figure text-[11.5px] text-muted-foreground">
                        {Math.round(s.share * 100)}%
                      </span>
                    </span>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-wash">
                    <div
                      className="h-full rounded-full bg-brand/80"
                      style={{
                        width: `${Math.max((s.totalMinor / max) * 100, 2)}%`,
                      }}
                    />
                  </div>
                </div>
              </Link>
            </li>
          )
        })}
      </RuledList>
    </Section>
  )
}

/** Top four services get theme chart colors, the rest share one "Other" band. */
function SpendChart({
  monthly,
  currency,
  lookups,
}: {
  monthly: MonthlyPoint[]
  currency: string
  lookups: Lookups
}) {
  const { t } = useI18n()
  const [range, setRange] = useState<Range>("12")

  const { data, keys, config } = useMemo(() => {
    const sliced = range === "all" ? monthly : monthly.slice(-Number(range))
    const totals = new Map<string, number>()
    for (const point of sliced)
      for (const [id, v] of Object.entries(point.byService))
        totals.set(id, (totals.get(id) ?? 0) + v)
    const ordered = [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id)
    const top = ordered.slice(0, 4)
    // Series keyed by rank: a service id comes from imports and could be
    // "other" or "month", or hold characters a CSS variable or a chart's
    // data path cannot.
    const series = (id: string) => `s${top.indexOf(id)}`
    const config: ChartConfig = {}
    top.forEach((id, i) => {
      config[series(id)] = {
        label: lookups.services.get(id)?.name ?? id,
        color: `var(--chart-${i + 1})`,
      }
    })
    // "Other" is what the month's total holds beyond the top services:
    // the summary breaks out only services that can make a top four.
    const data = sliced.map((p) => {
      const row: Record<string, number | string> = {
        month: p.month,
        total: p.totalMinor,
      }
      let shown = 0
      for (const id of top) {
        const v = p.byService[id] ?? 0
        row[series(id)] = v
        shown += v
      }
      row.other = p.totalMinor - shown
      return row
    })
    const hasOther = data.some((row) => row.other !== 0)
    if (hasOther)
      config.other = { label: t("overview.other"), color: "var(--chart-5)" }
    else for (const row of data) delete row.other
    const keys = top.map(series)
    return { data, keys: hasOther ? [...keys, "other"] : keys, config }
  }, [monthly, range, lookups, t])

  return (
    <Section
      title={t("overview.spendByMonth")}
      action={
        <ToggleGroup
          value={[range]}
          onValueChange={(v) => v[0] && setRange(v[0] as Range)}
          variant="outline"
          size="sm"
        >
          <ToggleGroupItem value="12">{t("overview.range.12")}</ToggleGroupItem>
          <ToggleGroupItem value="24">{t("overview.range.24")}</ToggleGroupItem>
          <ToggleGroupItem value="all">
            {t("overview.range.all")}
          </ToggleGroupItem>
        </ToggleGroup>
      }
    >
      <div className="border-t pt-4">
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
          {keys.map((key) => (
            <span
              key={key}
              className="flex items-center gap-1.5 text-[12px] text-muted-foreground"
            >
              <span
                className="size-2 rounded-full"
                style={{ background: config[key]?.color as string }}
              />
              {config[key]?.label}
            </span>
          ))}
        </div>
        <SpendBars
          data={data}
          keys={keys}
          config={config}
          currency={currency}
        />
      </div>
    </Section>
  )
}

function Recent({
  rows,
  lookups,
  currency,
}: {
  rows: LedgerRow[]
  lookups: Lookups
  currency: string
}) {
  const { t } = useI18n()
  const tools = usePaymentActionTools()
  const [duplicateFor, setDuplicateFor] = useState<LedgerRow | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null)
  return (
    <Section
      title={t("overview.recent")}
      action={
        <Button
          variant="ghost"
          size="sm"
          nativeButton={false}
          render={<Link to="/payments" />}
        >
          {t("nav.payments")} <ArrowRightIcon />
        </Button>
      }
    >
      <RuledList>
        {rows.map((r) => (
          <RecentRow
            key={r.id}
            row={r}
            lookups={lookups}
            tools={tools}
            currency={currency}
            onDuplicate={setDuplicateFor}
            onDelete={setConfirmDelete}
          />
        ))}
      </RuledList>
      <DuplicateDialog
        row={duplicateFor}
        lookups={lookups}
        onClose={() => setDuplicateFor(null)}
      />
      <DeletePaymentsDialog
        ids={confirmDelete}
        onClose={() => setConfirmDelete(null)}
      />
    </Section>
  )
}

/** Opens the payment on click; the same actions as on Payments in its menus. */
function RecentRow({
  row: r,
  lookups,
  tools,
  currency,
  onDuplicate,
  onDelete,
}: {
  row: LedgerRow
  lookups: Lookups
  tools: PaymentActionTools
  currency: string
  onDuplicate: (row: LedgerRow) => void
  onDelete: (ids: string[]) => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const { dialog } = tools
  const getActions = () =>
    paymentActions(r, lookups, tools, { onDuplicate, onDelete })
  const account = lookups.accounts.get(r.accountId)
  const service = account ? lookups.services.get(account.serviceId) : undefined
  const plan = r.planId ? lookups.plans.get(r.planId) : undefined
  return (
    <li>
      <ContextMenu>
        <ContextMenuTrigger
          render={<div className={cn("group", ROW_HIGHLIGHT)} />}
        >
          <button
            type="button"
            onClick={() => dialog.open({ edit: r })}
            className={cn(
              "flex h-14 min-w-0 flex-1 items-center gap-3 rounded-lg pl-2 text-left",
              !r.counts && "opacity-55"
            )}
          >
            <ServiceMark service={service} name={service?.name} size="md" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 truncate text-[14px] font-medium">
                <span className="truncate">{service?.name}</span>
                {plan && (
                  <span className="shrink-0 font-normal text-muted-foreground">
                    {plan.name}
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
              </div>
              <div className="truncate text-[12.5px] text-muted-foreground">
                {f.dateSmart(r.paidOn)} · {account?.label}
              </div>
            </div>
            <div className="text-right">
              <Money
                minor={r.kind === "refund" ? -r.amountMinor : r.amountMinor}
                currency={r.currency}
                className="font-figure text-[13.5px]"
                signed={r.kind === "refund"}
              />
              {r.currency !== currency && r.reportingMinor !== null && (
                <div className="font-figure text-[12px] text-muted-foreground">
                  ≈ <Money minor={r.reportingMinor} currency={currency} />
                </div>
              )}
            </div>
          </button>
          {/* Phones tap the row and long-press for the menu; pointers get "…". */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("action.more")}
                  className={cn(
                    ROW_ACTION,
                    "hidden opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 md:inline-flex pointer-coarse:opacity-100"
                  )}
                />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <LazyDropdownActions get={getActions} />
            </DropdownMenuContent>
          </DropdownMenu>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-56">
          <LazyContextActions get={getActions} />
        </ContextMenuContent>
      </ContextMenu>
    </li>
  )
}

function LazyDropdownActions({ get }: { get: () => MenuAction[] }) {
  return <DropdownActionItems actions={get()} />
}

function LazyContextActions({ get }: { get: () => MenuAction[] }) {
  return <ContextActionItems actions={get()} />
}
