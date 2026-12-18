import {
  ContextActionItems,
  DropdownActionItems,
  type MenuAction,
} from "@/components/app/action-menu"
import { ChunkBoundary } from "@/components/app/chunk-boundary"
import { Editable } from "@/components/app/editable"
import { Link, useNavigate, useParams } from "@tanstack/react-router"
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowUpDownIcon,
  ChevronDownIcon,
  BanIcon,
  CircleSlashIcon,
  RotateCcwIcon,
  ExternalLinkIcon,
  ImageIcon,
  ListIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react"
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { AccountSummary } from "@shared/analytics"
import type { Account, Plan } from "@shared/domain"
import {
  LazyAccountDialog,
  LazyPlanDialog,
  LazyServiceDialog,
} from "@/components/app/entity-forms-lazy"
import { Money } from "@/components/app/money"
import {
  PageHeader,
  PageSkeleton,
  Panel,
  QueryError,
  ROW_ACTION,
  ROW_HIGHLIGHT,
  Stat,
  StatRow,
} from "@/components/app/page"
import {
  useChangePlan,
  usePaymentDialog,
  useRenew,
} from "@/components/app/payment-dialog"
import { PlanTimeline } from "@/components/app/plan-timeline"
import { ServiceMark } from "@/components/app/service-mark"
import { ShowMore, useReveal } from "@/components/app/show-more"
import { AccountStatusBadge, KycBadge } from "@/components/app/status"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useIsMobile } from "@/hooks/use-mobile"
import { useWindowList } from "@/hooks/use-window-list"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { toast } from "@/lib/toast"
import { useTourFocus } from "@/lib/tour-focus"
import {
  useCatalog,
  useCanEdit,
  useLedgerSummary,
  useLookups,
  useServerInfo,
  useServiceSummary,
  useWrite,
} from "@/lib/queries"
import { cardTint, cn } from "@/lib/utils"
import { webLink } from "@shared/web-url"

const EMPTY_PLANS: Plan[] = []
const EMPTY_ACCOUNTS: Account[] = []
const VIRTUAL_ACCOUNTS_FROM = 30
const MAX_LEGEND_PLANS = 8
const MAX_BALANCE_BADGES = 2

type AccountEntry = { account: Account; summary: AccountSummary }

export function ServicePage() {
  const { serviceId } = useParams({ from: "/app/services/$serviceId" })
  const { t } = useI18n()
  const navigate = useNavigate()
  const serviceSummary = useServiceSummary(serviceId)
  const ledger = useLedgerSummary()
  const catalogQuery = useCatalog()
  const {
    catalog,
    services: serviceMap,
    plans: planMap,
    plansByService,
    accountsByService,
    planStrengthById,
  } = useLookups()
  const payment = usePaymentDialog()
  const renew = useRenew()
  const changePlan = useChangePlan()
  const canEdit = useCanEdit()
  const tour = useTourFocus()
  // In the shared demo a website is anyone's text, not a link to follow.
  const demo = useServerInfo().data?.demo !== false
  const [editService, setEditService] = useState(false)
  const [serviceDialogUsed, setServiceDialogUsed] = useState(false)
  const [accountDialog, setAccountDialog] = useState<{
    open: boolean
    account?: Account
  }>({ open: false })
  const [accountDialogUsed, setAccountDialogUsed] = useState(false)
  const [planDialog, setPlanDialog] = useState<{ open: boolean; plan?: Plan }>({
    open: false,
  })
  const [planDialogUsed, setPlanDialogUsed] = useState(false)
  const [confirm, setConfirm] = useState<
    | null
    | { kind: "service" }
    | { kind: "account"; account: Account }
    | { kind: "plan"; plan: Plan }
  >(null)
  const [showArchive, setShowArchive] = useState(false)

  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const showChunkError = useCallback(() => {
    if (!alive.current) return
    toast.error(t("common.error"), {
      action: {
        label: t("action.reloadPage"),
        onClick: () => window.location.reload(),
      },
    })
  }, [t])

  const warmServiceDialog = useCallback(() => {
    void LazyServiceDialog.preload().catch(() => undefined)
  }, [])
  const warmAccountDialog = useCallback(() => {
    void LazyAccountDialog.preload().catch(() => undefined)
  }, [])
  const warmPlanDialog = useCallback(() => {
    void LazyPlanDialog.preload().catch(() => undefined)
  }, [])
  const warmAllDialogs = useCallback(() => {
    void LazyServiceDialog.preload().catch(() => undefined)
    void LazyAccountDialog.preload().catch(() => undefined)
    void LazyPlanDialog.preload().catch(() => undefined)
  }, [])

  const openEditService = useCallback(() => {
    void LazyServiceDialog.preload().then(() => {
      if (!alive.current) return
      setServiceDialogUsed(true)
      setEditService(true)
    }, showChunkError)
  }, [showChunkError])

  const openAccountDialog = useCallback(
    (account?: Account) => {
      void LazyAccountDialog.preload().then(() => {
        if (!alive.current) return
        setAccountDialogUsed(true)
        setAccountDialog({ open: true, account })
      }, showChunkError)
    },
    [showChunkError]
  )

  const openPlanDialog = useCallback(
    (plan?: Plan) => {
      void LazyPlanDialog.preload().then(() => {
        if (!alive.current) return
        setPlanDialogUsed(true)
        setPlanDialog({ open: true, plan })
      }, showChunkError)
    },
    [showChunkError]
  )

  const service = serviceMap.get(serviceId)
  const plans = plansByService.get(serviceId) ?? EMPTY_PLANS
  const serviceAccounts = accountsByService.get(serviceId) ?? EMPTY_ACCOUNTS
  // Use full per-service summaries when ready, falling back to slim ledger
  // summaries so the screen opens immediately without waiting or flashing.
  const summaryData = serviceSummary.data ?? ledger.data

  const accounts = useMemo<AccountEntry[]>(() => {
    if (!summaryData || serviceAccounts.length === 0) return []
    const summaries = new Map(
      summaryData.summaries.map((s) => [s.accountId, s])
    )
    const out: AccountEntry[] = []
    for (const a of serviceAccounts) {
      const summary = summaries.get(a.id)
      if (summary) out.push({ account: a, summary })
    }
    if (out.length > 1) {
      out.sort((a, b) => {
        const archDiff =
          Number(Boolean(a.account.archivedAt)) -
          Number(Boolean(b.account.archivedAt))
        if (archDiff !== 0) return archDiff
        const aDate = a.summary.lastPaidOn ?? ""
        const bDate = b.summary.lastPaidOn ?? ""
        return bDate < aDate ? -1 : bDate > aDate ? 1 : 0
      })
    }
    return out
  }, [serviceAccounts, summaryData])

  const {
    liveAccounts,
    archivedAccounts,
    bannedLive,
    total,
    monthly,
    archivedTotal,
  } = useMemo(() => {
    const live: AccountEntry[] = []
    const archived: AccountEntry[] = []
    const banned: Account[] = []
    let totalSum = 0
    let monthlySum = 0
    let archivedSum = 0
    for (const entry of accounts) {
      totalSum += entry.summary.totalReportingMinor
      monthlySum += entry.summary.monthlyReportingMinor ?? 0
      if (entry.account.archivedAt) {
        archived.push(entry)
        archivedSum += entry.summary.totalReportingMinor
      } else {
        live.push(entry)
        if (entry.account.banned) banned.push(entry.account)
      }
    }
    return {
      liveAccounts: live,
      archivedAccounts: archived,
      bannedLive: banned,
      total: totalSum,
      monthly: monthlySum,
      archivedTotal: archivedSum,
    }
  }, [accounts])

  const nextRank = useMemo(() => {
    let max = 0
    for (const p of plans) if (p.rank > max) max = p.rank
    return max + 10
  }, [plans])

  const serviceColor = service?.color ?? "#888"
  // A value saved before addresses were checked may be no link at all:
  // shown as the text it is.
  const websiteValue = service?.website
  const website = useMemo(() => webLink(websiteValue), [websiteValue])
  const timelineRows = useMemo(
    () =>
      liveAccounts.map(({ account, summary }) => ({
        id: account.id,
        label: account.label,
        summary,
        color: serviceColor,
      })),
    [liveAccounts, serviceColor]
  )
  const hasTimelineSegments = useMemo(
    () => liveAccounts.some((x) => x.summary.segments.length > 0),
    [liveAccounts]
  )

  const tourAccountId = tour.accountId
  const tourRow = useMemo(() => {
    if (!tourAccountId) return null
    const at = liveAccounts.findIndex((x) => x.account.id === tourAccountId)
    return at < 0 ? null : at
  }, [liveAccounts, tourAccountId])

  const timelineReveal = useReveal(timelineRows, {
    initial: 12,
    step: 20,
    reset: serviceId,
  })
  const archivedReveal = useReveal(archivedAccounts, {
    initial: 10,
    step: 20,
    reset: serviceId,
  })
  const plansReveal = useReveal(plans, {
    initial: 10,
    step: 20,
    reset: serviceId,
  })

  const remove = useWrite(
    async (target: NonNullable<typeof confirm>) => {
      if (target.kind === "service") await api.deleteService(serviceId)
      else if (target.kind === "account")
        await api.deleteAccount(target.account.id)
      else await api.deletePlan(target.plan.id)
    },
    { success: t("form.saved") }
  )
  const archive = useWrite(
    (a: Account) => api.updateAccount(a.id, { archived: !a.archivedAt }),
    { success: t("form.saved") }
  )
  const archiveBanned = useWrite(
    async (list: Account[]) => {
      for (const a of list) await api.updateAccount(a.id, { archived: true })
      return list.length
    },
    {
      success: (n) => t("service.archivedBanned", { count: n }),
      steps: "several",
    }
  )
  const setRenewal = useWrite(
    ({ account, renewal }: { account: Account; renewal: Account["renewal"] }) =>
      api.updateAccount(account.id, { renewal }),
    {
      success: (a) =>
        a.renewal === "off" ? t("account.cancelled") : t("account.resumed"),
    }
  )
  const setBan = useWrite(
    ({
      account,
      banned,
      bannedOn,
    }: {
      account: Account
      banned: boolean
      bannedOn: string | null
    }) =>
      api.updateAccount(account.id, {
        banned,
        bannedOn: banned ? bannedOn : null,
      }),
    { success: (a) => (a.banned ? t("account.bannedToast") : t("form.saved")) }
  )

  const archiveMutate = archive.mutate
  const setRenewalMutate = setRenewal.mutate
  const setBanMutate = setBan.mutate
  const summaryAsOf = summaryData?.asOf ?? null

  const getAccountActions = useCallback(
    (account: Account, summary: AccountSummary): MenuAction[] => {
      const viewPayments: MenuAction = {
        label: t("action.viewPayments"),
        icon: <ListIcon />,
        onSelect: () =>
          navigate({ to: "/payments", search: { account: account.id } }),
      }
      if (!canEdit) return [viewPayments]
      return [
        {
          label: t("action.addPayment"),
          icon: <PlusIcon />,
          onSelect: () => payment.open({ prefill: { accountId: account.id } }),
        },
        ...(summary.lastCharge
          ? [
              {
                label: t("action.renew"),
                icon: <RefreshCwIcon />,
                onSelect: () => renew(account.id),
              },
              ...(summary.status === "active" || summary.status === "due_soon"
                ? [
                    {
                      label: t("action.changePlan"),
                      icon: <ArrowUpDownIcon />,
                      onSelect: () => changePlan(account.id),
                    },
                  ]
                : []),
            ]
          : []),
        viewPayments,
        {
          label: t("action.edit"),
          icon: <PencilIcon />,
          onSelect: () => openAccountDialog(account),
        },
        "separator" as const,
        account.renewal === "off"
          ? {
              label: t("action.resumeRenewal"),
              icon: <RotateCcwIcon />,
              onSelect: () => setRenewalMutate({ account, renewal: "manual" }),
            }
          : {
              label: t("action.cancelRenewal"),
              icon: <CircleSlashIcon />,
              onSelect: () => setRenewalMutate({ account, renewal: "off" }),
            },
        account.banned
          ? {
              label: t("action.unban"),
              icon: <BanIcon />,
              onSelect: () =>
                setBanMutate({ account, banned: false, bannedOn: null }),
            }
          : {
              label: t("action.markBanned"),
              icon: <BanIcon />,
              onSelect: () =>
                setBanMutate({
                  account,
                  banned: true,
                  bannedOn: summaryAsOf,
                }),
            },
        {
          label: account.archivedAt
            ? t("action.unarchive")
            : t("action.archive"),
          icon: account.archivedAt ? <ArchiveRestoreIcon /> : <ArchiveIcon />,
          onSelect: () => archiveMutate(account),
        },
        {
          label: t("action.delete"),
          icon: <Trash2Icon />,
          destructive: true,
          onSelect: () => setConfirm({ kind: "account", account }),
        },
      ]
    },
    [
      t,
      navigate,
      canEdit,
      payment,
      renew,
      changePlan,
      openAccountDialog,
      setRenewalMutate,
      setBanMutate,
      summaryAsOf,
      archiveMutate,
    ]
  )

  const onActivateAccount = useCallback(
    (account: Account) => {
      if (canEdit) openAccountDialog(account)
      else void navigate({ to: "/payments", search: { account: account.id } })
    },
    [canEdit, openAccountDialog, navigate]
  )

  const onDeletePlan = useCallback(
    (plan: Plan) => setConfirm({ kind: "plan", plan }),
    []
  )

  // A failed refresh keeps what was shown: only missing data is an error.
  if (
    (!summaryData && serviceSummary.isError && ledger.isError) ||
    (catalogQuery.isError && !catalogQuery.data)
  )
    return (
      <QueryError
        onRetry={() => {
          if (serviceSummary.isError) void serviceSummary.refetch()
          if (ledger.isError) void ledger.refetch()
          if (catalogQuery.isError) void catalogQuery.refetch()
        }}
      />
    )
  if (!summaryData || !catalog) return <PageSkeleton />
  if (!service)
    return (
      <p className="mt-20 text-center text-muted-foreground">
        {t("service.notFound")}
      </p>
    )

  const cur = summaryData.reportingCurrency

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        leading={
          !canEdit ? (
            <ServiceMark service={service} size="lg" />
          ) : (
            <button
              type="button"
              onPointerEnter={warmServiceDialog}
              onFocus={warmServiceDialog}
              onClick={openEditService}
              title={t("icon.change")}
              aria-label={t("icon.change")}
              className="group relative rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <ServiceMark service={service} size="lg" />
              <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full card-surface text-muted-foreground transition-colors group-hover:text-foreground">
                <ImageIcon className="size-3" />
              </span>
            </button>
          )
        }
        title={service.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2">
            {service.category && <span>{service.category}</span>}
            {website && demo && <span>{website.host}</span>}
            {!website && websiteValue && (
              <span className="max-w-full truncate">{websiteValue}</span>
            )}
            {website && !demo && (
              <a
                href={website.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-foreground"
              >
                {website.host}
                <ExternalLinkIcon className="size-3" />
              </a>
            )}
          </span>
        }
        actions={
          <>
            {!canEdit ? (
              <Button
                variant="outline"
                onClick={() =>
                  navigate({ to: "/payments", search: { service: serviceId } })
                }
              >
                <ListIcon />
                {t("action.viewPayments")}
              </Button>
            ) : (
              <>
                <Button
                  onClick={() => payment.open({ prefill: { serviceId } })}
                >
                  <PlusIcon />
                  <span className="sr-only sm:not-sr-only">
                    {t("action.addPayment")}
                  </span>
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label={t("action.edit")}
                        onPointerEnter={warmAllDialogs}
                        onFocus={warmAllDialogs}
                      />
                    }
                  >
                    <MoreHorizontalIcon />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuItem onClick={openEditService}>
                      <PencilIcon />
                      {t("action.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={openEditService}>
                      <ImageIcon />
                      {t("icon.change")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => openAccountDialog()}>
                      <PlusIcon />
                      {t("action.addAccount")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => openPlanDialog()}>
                      <PlusIcon />
                      {t("action.addPlan")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() =>
                        navigate({
                          to: "/payments",
                          search: { service: serviceId },
                        })
                      }
                    >
                      <ListIcon />
                      {t("action.viewPayments")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => setConfirm({ kind: "service" })}
                    >
                      <Trash2Icon />
                      {t("action.delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </>
        }
      />

      <StatRow className="mb-8 grid-cols-2 border-y py-4 sm:grid-cols-2 md:grid-cols-4">
        <Fact label={t("subs.spent")}>
          <Money whole minor={total} currency={cur} />
        </Fact>
        <Fact label={t("overview.runRate")}>
          <Money whole minor={monthly} currency={cur} />
        </Fact>
        <Fact label={t("service.accounts")}>{liveAccounts.length}</Fact>
        <Fact label={t("service.plans")}>{plans.length}</Fact>
      </StatRow>

      <Panel data-tour="service-timeline" className="mb-8 p-4 md:p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="shrink-0 font-medium">{t("subs.timeline")}</h2>
          <div className="hidden flex-wrap items-center justify-end gap-3 text-xs text-muted-foreground sm:flex">
            {plans.slice(0, MAX_LEGEND_PLANS).map((p) => (
              <span key={p.id} className="flex items-center gap-1.5">
                <span
                  className="size-2.5 shrink-0 rounded-sm"
                  style={{
                    background: cardTint(
                      serviceColor,
                      planStrengthById.get(p.id) ?? 0.85
                    ),
                  }}
                />
                <span className="max-w-32 truncate">{p.name}</span>
              </span>
            ))}
            {plans.length > MAX_LEGEND_PLANS && (
              <span className="text-muted-foreground tabular-nums">
                +{plans.length - MAX_LEGEND_PLANS}
              </span>
            )}
          </div>
        </div>
        {hasTimelineSegments ? (
          <>
            <PlanTimeline
              labels
              rows={timelineReveal.visible}
              plans={planMap}
              planStrength={planStrengthById}
              asOf={summaryData.asOf}
            />
            <ShowMore
              reveal={timelineReveal}
              as="div"
              flush
              className="mt-2 border-t pt-2"
            />
          </>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t(canEdit ? "subs.emptyService" : "service.noAccounts")}
          </p>
        )}
      </Panel>

      <section className="grid gap-8 lg:grid-cols-[1.6fr_1fr] lg:gap-10">
        <section className="min-w-0">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em]">
              {t("service.accounts")}
            </h2>
            <div
              className={cn("flex items-center gap-1", !canEdit && "hidden")}
            >
              {bannedLive.length > 1 && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={archiveBanned.isPending}
                  onClick={() => archiveBanned.mutate(bannedLive)}
                >
                  <ArchiveIcon />
                  {t("service.archiveBanned", { count: bannedLive.length })}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onPointerEnter={warmAccountDialog}
                onFocus={warmAccountDialog}
                onClick={() => openAccountDialog()}
              >
                <PlusIcon />
                {t("action.addAccount")}
              </Button>
            </div>
          </div>
          {liveAccounts.length > VIRTUAL_ACCOUNTS_FROM ? (
            <VirtualAccountList
              entries={liveAccounts}
              currency={cur}
              planMap={planMap}
              tourAccountId={tourAccountId}
              tourRow={tourRow}
              onActivate={onActivateAccount}
              getActions={getAccountActions}
            />
          ) : (
            <ul className="divide-y border-y">
              {liveAccounts.map((entry) => (
                <AccountRow
                  key={entry.account.id}
                  account={entry.account}
                  summary={entry.summary}
                  currency={cur}
                  plan={
                    entry.summary.currentPlanId
                      ? planMap.get(entry.summary.currentPlanId)
                      : undefined
                  }
                  tour={tourAccountId === entry.account.id}
                  onActivate={onActivateAccount}
                  getActions={getAccountActions}
                />
              ))}
              {accounts.length === 0 && (
                <li className="px-5 py-6 text-sm text-muted-foreground">
                  {t(canEdit ? "subs.emptyService" : "service.noAccounts")}
                </li>
              )}
            </ul>
          )}
          {archivedAccounts.length > 0 && (
            <div className="border-b">
              <button
                type="button"
                aria-expanded={showArchive}
                onClick={() => setShowArchive((v) => !v)}
                className="flex w-full items-center gap-2 py-3 text-left text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArchiveIcon className="size-4" />
                {t("service.archive", { count: archivedAccounts.length })}
                <span className="ml-auto flex items-center gap-2">
                  <Money
                    whole
                    minor={archivedTotal}
                    currency={cur}
                    className="text-xs"
                  />
                  <ChevronDownIcon
                    className={cn(
                      "size-4 transition-transform",
                      showArchive && "rotate-180"
                    )}
                  />
                </span>
              </button>
              {showArchive && (
                <ul className="divide-y border-t">
                  {archivedReveal.visible.map((entry) => (
                    <AccountRow
                      key={entry.account.id}
                      account={entry.account}
                      summary={entry.summary}
                      currency={cur}
                      plan={
                        entry.summary.currentPlanId
                          ? planMap.get(entry.summary.currentPlanId)
                          : undefined
                      }
                      tour={tourAccountId === entry.account.id}
                      onActivate={onActivateAccount}
                      getActions={getAccountActions}
                    />
                  ))}
                  <ShowMore reveal={archivedReveal} flush />
                </ul>
              )}
            </div>
          )}
        </section>

        <section className="min-w-0">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em]">
              {t("service.plans")}
            </h2>
            <Editable>
              <Button
                variant="ghost"
                size="sm"
                onPointerEnter={warmPlanDialog}
                onFocus={warmPlanDialog}
                onClick={() => openPlanDialog()}
              >
                <PlusIcon />
                {t("action.addPlan")}
              </Button>
            </Editable>
          </div>
          <ul className="divide-y border-y">
            {plansReveal.visible.map((p) => (
              <PlanRow
                key={p.id}
                plan={p}
                canEdit={canEdit}
                onEdit={openPlanDialog}
                onDelete={onDeletePlan}
              />
            ))}
            {plans.length === 0 && (
              <li className="px-5 py-6 text-sm text-muted-foreground">
                {t("service.noPlans")}
              </li>
            )}
            <ShowMore reveal={plansReveal} flush />
          </ul>
          {canEdit && (
            <p className="pt-3 text-[12px] text-muted-foreground">
              {t("service.plansHint")}
            </p>
          )}
        </section>
      </section>

      <div className="flex justify-center">
        <Button
          variant="ghost"
          nativeButton={false}
          render={<Link to="/payments" search={{ service: serviceId }} />}
        >
          {t("action.viewPayments")} →
        </Button>
      </div>

      {serviceDialogUsed && (
        <ChunkBoundary
          onError={() => {
            setEditService(false)
            setServiceDialogUsed(false)
            showChunkError()
          }}
        >
          <LazyServiceDialog
            open={editService}
            onOpenChange={setEditService}
            service={service}
          />
        </ChunkBoundary>
      )}
      {accountDialogUsed && (
        <ChunkBoundary
          onError={() => {
            setAccountDialog({ open: false })
            setAccountDialogUsed(false)
            showChunkError()
          }}
        >
          <LazyAccountDialog
            open={accountDialog.open}
            onOpenChange={(open) => setAccountDialog((s) => ({ ...s, open }))}
            serviceId={serviceId}
            account={accountDialog.account}
          />
        </ChunkBoundary>
      )}
      {planDialogUsed && (
        <ChunkBoundary
          onError={() => {
            setPlanDialog({ open: false })
            setPlanDialogUsed(false)
            showChunkError()
          }}
        >
          <LazyPlanDialog
            open={planDialog.open}
            onOpenChange={(open) => setPlanDialog((s) => ({ ...s, open }))}
            serviceId={serviceId}
            plan={planDialog.plan}
            nextRank={nextRank}
          />
        </ChunkBoundary>
      )}

      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("action.delete")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("service.deleteConfirm", {
                name:
                  confirm?.kind === "account"
                    ? confirm.account.label
                    : confirm?.kind === "plan"
                      ? confirm.plan.name
                      : service.name,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                if (!confirm || remove.isPending) return
                try {
                  await remove.mutateAsync(confirm)
                } catch {
                  return // Said by useWrite; the dialog stays open.
                }
                if (confirm.kind === "service")
                  await navigate({ to: "/subscriptions" })
                setConfirm(null)
              }}
            >
              {t("action.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function LazyDropdownActions({ get }: { get: () => MenuAction[] }) {
  return <DropdownActionItems actions={get()} />
}

function LazyContextActions({ get }: { get: () => MenuAction[] }) {
  return <ContextActionItems actions={get()} />
}

function VirtualAccountList({
  entries,
  currency,
  planMap,
  tourAccountId,
  tourRow,
  onActivate,
  getActions,
}: {
  entries: AccountEntry[]
  currency: string
  planMap: Map<string, Plan>
  tourAccountId: string | null
  tourRow: number | null
  onActivate: (account: Account) => void
  getActions: (account: Account, summary: AccountSummary) => MenuAction[]
}) {
  const isMobile = useIsMobile()
  const estimateSize = useCallback(() => (isMobile ? 84 : 64), [isMobile])
  const getItemKey = useCallback(
    (i: number) => entries[i].account.id,
    [entries]
  )
  const { virtual, margin, ref } = useWindowList({
    count: entries.length,
    estimateSize,
    getItemKey,
    pin: tourRow,
  })
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (!tourAccountId) {
      opened.current = null
      return
    }
    if (tourRow == null || !margin) return
    if (opened.current === tourAccountId) return
    opened.current = tourAccountId
    virtual.scrollToIndex(tourRow, { align: "center" })
  }, [margin, tourAccountId, tourRow, virtual])

  return (
    <div
      ref={ref}
      role="list"
      className="relative border-y"
      style={{ height: virtual.getTotalSize() }}
    >
      {virtual.getVirtualItems().map((row) => {
        const { account, summary } = entries[row.index]
        return (
          <div
            key={row.key}
            role="listitem"
            data-index={row.index}
            ref={virtual.measureElement}
            className={cn(
              "absolute inset-x-0 top-0",
              row.index > 0 && "border-t"
            )}
            style={{ transform: `translateY(${row.start - margin}px)` }}
          >
            <AccountRow
              as="div"
              account={account}
              summary={summary}
              currency={currency}
              plan={
                summary.currentPlanId
                  ? planMap.get(summary.currentPlanId)
                  : undefined
              }
              tour={tourAccountId === account.id}
              onActivate={onActivate}
              getActions={getActions}
            />
          </div>
        )
      })}
    </div>
  )
}

const AccountRow = memo(function AccountRow({
  as = "li",
  account,
  summary,
  currency,
  plan,
  tour,
  onActivate,
  getActions,
}: {
  as?: "li" | "div"
  account: Account
  summary: AccountSummary
  currency: string
  plan?: Plan
  tour: boolean
  onActivate: (account: Account) => void
  getActions: (account: Account, summary: AccountSummary) => MenuAction[]
}) {
  const { t } = useI18n()
  const f = useFormat()
  const Tag = as
  const visibleBalances = summary.balance.slice(0, MAX_BALANCE_BADGES)
  const extraBalances = summary.balance.length - visibleBalances.length
  const buildActions = () => getActions(account, summary)

  return (
    <Tag
      // The running tour points at one account; this page marks that row
      // wherever its own order puts it, so the step lands on the record
      // the step before it was about.
      data-tour={tour ? "service-account" : undefined}
      className={cn(account.archivedAt && "opacity-50")}
    >
      <ContextMenu>
        <ContextMenuTrigger render={<div className={ROW_HIGHLIGHT} />}>
          <button
            type="button"
            onClick={() => onActivate(account)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-3 pl-2 text-left"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm font-medium">
                <span className="truncate">{account.label}</span>
                {plan && (
                  <span className="shrink-0 rounded-full border px-1.5 text-[11px] font-normal text-muted-foreground">
                    {plan.name}
                  </span>
                )}
                {account.kycVerified && <KycBadge />}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <AccountStatusBadge status={summary.status} />
                {account.banned && account.bannedOn && (
                  <span>
                    ·{" "}
                    {t("subs.bannedOn", {
                      date: f.dateSmart(account.bannedOn),
                    })}
                  </span>
                )}
                {account.login && account.login !== account.label && (
                  <span className="truncate">· {account.login}</span>
                )}
                {summary.status !== "ended" && summary.status !== "banned" && (
                  <span>· {t(`renewal.${account.renewal}`)}</span>
                )}
                {summary.nextDueOn && (
                  <span>
                    ·{" "}
                    {t("subs.nextDue", {
                      date: f.dateSmart(summary.nextDueOn),
                    })}
                  </span>
                )}
                {visibleBalances.length > 0 && (
                  <span>
                    · {t("subs.balance")}{" "}
                    <span className="font-medium text-foreground">
                      {visibleBalances.map((b, i) => (
                        <Fragment key={b.currency}>
                          {i > 0 && " · "}
                          <Money minor={b.amountMinor} currency={b.currency} />
                        </Fragment>
                      ))}
                      {extraBalances > 0 && (
                        <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                          +{extraBalances}
                        </span>
                      )}
                    </span>
                  </span>
                )}
              </div>
            </div>
            <div className="text-right">
              <Money
                whole
                minor={summary.totalReportingMinor}
                currency={currency}
                className="text-sm font-medium"
              />
              <div className="tabular text-xs text-muted-foreground">
                {t("subs.payments", { count: summary.paymentCount })}
              </div>
            </div>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("action.more")}
                  className={ROW_ACTION}
                />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <LazyDropdownActions get={buildActions} />
            </DropdownMenuContent>
          </DropdownMenu>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-52">
          <LazyContextActions get={buildActions} />
        </ContextMenuContent>
      </ContextMenu>
    </Tag>
  )
})

const PlanRow = memo(function PlanRow({
  plan: p,
  canEdit,
  onEdit,
  onDelete,
}: {
  plan: Plan
  canEdit: boolean
  onEdit: (plan: Plan) => void
  onDelete: (plan: Plan) => void
}) {
  const { t } = useI18n()
  const info = (
    <>
      <span className="w-8 tabular text-xs text-muted-foreground">
        #{p.rank}
      </span>
      <span className="flex-1 truncate text-sm font-medium">{p.name}</span>
      {p.priceMinor != null && p.currency && (
        <Money
          minor={p.priceMinor}
          currency={p.currency}
          className="text-sm text-muted-foreground"
        />
      )}
    </>
  )
  if (!canEdit)
    return <li className="flex items-center gap-3 py-2.5">{info}</li>
  const buildPlanActions = (): MenuAction[] => [
    {
      label: t("action.edit"),
      icon: <PencilIcon />,
      onSelect: () => onEdit(p),
    },
    {
      label: t("action.delete"),
      icon: <Trash2Icon />,
      destructive: true,
      onSelect: () => onDelete(p),
    },
  ]
  return (
    <li>
      <ContextMenu>
        <ContextMenuTrigger render={<div className={ROW_HIGHLIGHT} />}>
          <button
            type="button"
            onClick={() => onEdit(p)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-3.5 pl-2 text-left"
          >
            {info}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("action.more")}
                  className={ROW_ACTION}
                />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <LazyDropdownActions get={buildPlanActions} />
            </DropdownMenuContent>
          </DropdownMenu>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-44">
          <LazyContextActions get={buildPlanActions} />
        </ContextMenuContent>
      </ContextMenu>
    </li>
  )
})

function Fact({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return <Stat label={label}>{children}</Stat>
}
