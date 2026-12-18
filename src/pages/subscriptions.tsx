import { Editable } from "@/components/app/editable"
import { Link } from "@tanstack/react-router"
import { LayersIcon, PlusIcon } from "lucide-react"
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
import type { Account, Plan, Service } from "@shared/domain"
import { ChunkBoundary } from "@/components/app/chunk-boundary"
import { LazyServiceDialog } from "@/components/app/entity-forms-lazy"
import { Money } from "@/components/app/money"
import { ContentSkeleton, PageHeader, QueryError } from "@/components/app/page"
import { PlanTimeline } from "@/components/app/plan-timeline"
import { ServiceMark } from "@/components/app/service-mark"
import { AccountStatusBadge, KycBadge } from "@/components/app/status"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { useIsMobile } from "@/hooks/use-mobile"
import { useI18n } from "@/i18n"
import { useFormat } from "@/lib/format"
import { toast } from "@/lib/toast"
import { useCatalog, useLedgerSummary, useLookups } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { useWindowList } from "@/hooks/use-window-list"
import { useTourFocus } from "@/lib/tour-focus"

const LIVE = new Set<string>(["active", "due_soon", "grace"])
const MAX_BALANCE_BADGES = 2

export function SubscriptionsPage() {
  const { t } = useI18n()
  const ledger = useLedgerSummary()
  const catalogQuery = useCatalog()
  const { catalog, plans, accountsByService, planStrengthById } = useLookups()
  const [addOpen, setAddOpen] = useState(false)
  const [addUsed, setAddUsed] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const warmServiceDialog = useCallback(() => {
    void LazyServiceDialog.preload().catch(() => undefined)
  }, [])
  const openAddService = useCallback(() => {
    void LazyServiceDialog.preload().then(
      () => {
        if (!alive.current) return
        setAddUsed(true)
        setAddOpen(true)
      },
      () => {
        if (alive.current)
          toast.error(t("common.error"), {
            action: {
              label: t("action.reloadPage"),
              onClick: () => window.location.reload(),
            },
          })
      }
    )
  }, [t])
  // A running tour points at one subscription; this page marks its row so
  // the step can lift it out and the step after it opens that service.
  const tour = useTourFocus()
  const groups = useMemo(() => {
    if (!catalog || !ledger.data) return []
    const byAccount = new Map(
      ledger.data.summaries.map((s) => [s.accountId, s])
    )
    return catalog.services
      .map((service) => {
        const own = accountsByService.get(service.id)
        const accounts: { account: Account; summary: AccountSummary }[] = []
        let spent = 0
        let monthly = 0
        let live = 0
        if (own) {
          for (const a of own) {
            if (!showArchived && a.archivedAt) continue
            const summary = byAccount.get(a.id)
            if (!summary) continue
            accounts.push({ account: a, summary })
            spent += summary.totalReportingMinor
            monthly += summary.monthlyReportingMinor ?? 0
            if (LIVE.has(summary.status)) live++
          }
          if (accounts.length > 1) {
            accounts.sort((a, b) => {
              const liveDiff =
                Number(LIVE.has(b.summary.status)) -
                Number(LIVE.has(a.summary.status))
              if (liveDiff !== 0) return liveDiff
              const aDate = a.summary.lastPaidOn ?? ""
              const bDate = b.summary.lastPaidOn ?? ""
              return bDate < aDate ? -1 : bDate > aDate ? 1 : 0
            })
          }
        }
        return { service, accounts, spent, monthly, live }
      })
      .sort(
        (a, b) => Number(b.live > 0) - Number(a.live > 0) || b.spent - a.spent
      )
  }, [catalog, ledger.data, accountsByService, showArchived])

  // Services and their accounts as one flat list. Services with live
  // accounts show those first and fold the rest away.
  const tourAccountId = tour.accountId
  const items = useMemo(() => {
    const out: ListItem[] = []
    // The row a running tour points at is never folded away: its step lifts
    // that row out of the page and cannot point at nothing.
    const shownNow = (x: { account: Account; summary: AccountSummary }) =>
      LIVE.has(x.summary.status) ||
      x.summary.status === "scheduled" ||
      x.account.id === tourAccountId
    for (const group of groups) {
      const shown =
        expanded.has(group.service.id) || !group.accounts.some(shownNow)
          ? group.accounts
          : group.accounts.filter(shownNow)
      out.push({ kind: "service", group })
      if (group.accounts.length === 0) out.push({ kind: "empty", group })
      shown.forEach((entry, i) =>
        out.push({ kind: "account", group, entry, first: i === 0 })
      )
      const hidden = group.accounts.length - shown.length
      if (hidden > 0) out.push({ kind: "more", group, hidden })
    }
    return out
  }, [groups, expanded, tourAccountId])

  // Where that row sits in the flat list. A long list keeps only what is on
  // screen in the DOM, and the page itself decides the order, so the row the
  // tour points at can be far down it: it is named here by its place, and
  // kept in the DOM and brought into view below.
  const tourRow = useMemo(() => {
    if (!tourAccountId) return null
    const at = items.findIndex(
      (item) =>
        item.kind === "account" && item.entry.account.id === tourAccountId
    )
    return at < 0 ? null : at
  }, [items, tourAccountId])

  const onExpand = useCallback(
    (id: string) => setExpanded((prev) => new Set(prev).add(id)),
    []
  )

  const header = (actions?: React.ReactNode) => (
    <PageHeader
      title={t("subs.title")}
      subtitle={t("subs.subtitle")}
      actions={actions}
    />
  )
  // A failed refresh keeps what was shown: only missing data is an error.
  if (
    (ledger.isError && !ledger.data) ||
    (catalogQuery.isError && !catalogQuery.data)
  )
    return (
      <div className="flex flex-col gap-6">
        {header()}
        <QueryError
          onRetry={() => {
            if (ledger.isError) void ledger.refetch()
            if (catalogQuery.isError) void catalogQuery.refetch()
          }}
        />
      </div>
    )
  if (ledger.isPending || !catalog)
    return (
      <div className="flex flex-col gap-6">
        {header()}
        <ContentSkeleton />
      </div>
    )
  const cur = ledger.data.reportingCurrency

  return (
    <div className="flex flex-col gap-6">
      {header(
        <>
          <div className="flex items-center gap-2">
            <Switch
              id="archived"
              checked={showArchived}
              onCheckedChange={setShowArchived}
              size="sm"
            />
            <Label
              htmlFor="archived"
              className="text-sm font-normal text-muted-foreground"
            >
              {t("subs.showArchived")}
            </Label>
          </div>
          <Editable>
            <Button
              variant="outline"
              onPointerEnter={warmServiceDialog}
              onFocus={warmServiceDialog}
              onClick={openAddService}
            >
              <PlusIcon />
              {t("action.addService")}
            </Button>
          </Editable>
        </>
      )}
      {groups.length === 0 && (
        <div className="border-y py-12 text-center">
          <LayersIcon className="mx-auto mb-3 size-6 text-muted-foreground" />
          <p className="mx-auto max-w-md text-[15px] font-medium">
            {t("subs.emptyTitle")}
          </p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
            {t("subs.emptyBody")}
          </p>
          <Editable>
            <Button
              className="mt-4"
              onPointerEnter={warmServiceDialog}
              onFocus={warmServiceDialog}
              onClick={openAddService}
            >
              <PlusIcon /> {t("action.addService")}
            </Button>
          </Editable>
        </div>
      )}
      <ServiceList
        items={items}
        currency={cur}
        plans={plans}
        planStrength={planStrengthById}
        asOf={ledger.data.asOf}
        tourAccountId={tourAccountId}
        tourRow={tourRow}
        onExpand={onExpand}
      />
      {addUsed && (
        <ChunkBoundary
          onError={() => {
            setAddOpen(false)
            setAddUsed(false)
            toast.error(t("common.error"), {
              action: {
                label: t("action.reloadPage"),
                onClick: () => window.location.reload(),
              },
            })
          }}
        >
          <LazyServiceDialog open={addOpen} onOpenChange={setAddOpen} />
        </ChunkBoundary>
      )}
    </div>
  )
}

const AccountLine = memo(function AccountLine({
  account,
  label,
  summary,
  currency,
  plans,
  planStrength,
  color,
  asOf,
  tour,
}: {
  account: Account
  label: string
  summary: AccountSummary
  currency: string
  plans: ReturnType<typeof useLookups>["plans"]
  planStrength: Map<string, number>
  color: string
  asOf: string
  /** The row the product tour is about, whose timeline it may point at. */
  tour?: boolean
}) {
  const { t } = useI18n()
  const f = useFormat()
  const plan = summary.currentPlanId
    ? plans.get(summary.currentPlanId)
    : undefined
  const live = LIVE.has(summary.status)
  const timelineRows = useMemo(
    () => [{ id: summary.accountId, label, summary, color }],
    [summary, label, color]
  )
  const visibleBalances = summary.balance.slice(0, MAX_BALANCE_BADGES)
  const extraBalances = summary.balance.length - visibleBalances.length
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 py-2.5 md:grid-cols-[minmax(0,16rem)_1fr_8rem] md:px-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 truncate text-sm font-medium">
          <span className="truncate">{label}</span>
          {plan && (
            <span className="shrink-0 rounded-full border px-1.5 text-[11px] font-normal text-muted-foreground">
              {plan.name}
            </span>
          )}
          {account.kycVerified && <KycBadge />}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
          <AccountStatusBadge
            status={summary.status}
            className="whitespace-nowrap"
          />
          {account.banned && account.bannedOn ? (
            <span className="text-xs whitespace-nowrap text-muted-foreground">
              · {t("subs.bannedOn", { date: f.dateSmart(account.bannedOn) })}
            </span>
          ) : (
            summary.coveredUntil && (
              <span className="text-xs whitespace-nowrap text-muted-foreground">
                ·{" "}
                {live
                  ? t("subs.coveredUntil", {
                      date: f.dateSmart(summary.coveredUntil),
                    })
                  : t("subs.lapsedOn", {
                      date: f.dateSmart(summary.coveredUntil),
                    })}
              </span>
            )
          )}
          {visibleBalances.length > 0 && (
            <span className="text-xs whitespace-nowrap text-muted-foreground">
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
      <div
        data-tour={tour ? "subs-timeline" : undefined}
        className="col-span-2 row-start-2 md:col-span-1 md:col-start-2 md:row-start-1"
      >
        <PlanTimeline
          rows={timelineRows}
          plans={plans}
          planStrength={planStrength}
          asOf={asOf}
          months={12}
          compact
        />
      </div>
      <div className="row-start-1 text-right md:col-start-3">
        <Money
          whole
          minor={summary.totalReportingMinor}
          currency={currency}
          className="text-sm font-medium"
        />
        {summary.monthlyReportingMinor ? (
          <div className="text-xs text-muted-foreground">
            <Money
              whole
              minor={summary.monthlyReportingMinor}
              currency={currency}
            />
            {t("subs.perMonth")}
          </div>
        ) : null}
      </div>
    </div>
  )
})

type Group = {
  service: Service
  accounts: { account: Account; summary: AccountSummary }[]
  spent: number
  monthly: number
  live: number
}

type ListItem =
  | { kind: "service"; group: Group }
  | { kind: "empty"; group: Group }
  | {
      kind: "account"
      group: Group
      entry: Group["accounts"][number]
      first: boolean
    }
  | { kind: "more"; group: Group; hidden: number }

/** Lists longer than this render only what is on screen. */
const VIRTUAL_FROM = 30

const keyOf = (item: ListItem) =>
  item.kind === "account"
    ? `a:${item.entry.account.id}`
    : `${item.kind}:${item.group.service.id}`

type ListProps = {
  items: ListItem[]
  currency: string
  plans: Map<string, Plan>
  planStrength: Map<string, number>
  asOf: string
  /** The account a running tour points at, so its row carries the anchor. */
  tourAccountId: string | null
  /** Where that row sits in `items`, when a tour is running. */
  tourRow: number | null
  onExpand: (serviceId: string) => void
}

/**
 * Every service with its accounts. A long list keeps only what is on screen
 * in the DOM; a short one renders whole, so the browser's find and screen
 * readers reach every account.
 */
function ServiceList(props: ListProps) {
  if (props.items.length > VIRTUAL_FROM)
    return <VirtualServiceList {...props} />
  const {
    items,
    currency,
    plans,
    planStrength,
    asOf,
    tourAccountId,
    onExpand,
  } = props
  return (
    <div>
      {items.map((item, i) => (
        <div
          key={keyOf(item)}
          className={cn(item.group.live === 0 && "opacity-75")}
        >
          <ServiceListItem
            item={item}
            index={i}
            currency={currency}
            plans={plans}
            planStrength={planStrength}
            asOf={asOf}
            tourAccountId={tourAccountId}
            onExpand={onExpand}
          />
        </div>
      ))}
    </div>
  )
}

function VirtualServiceList({
  items,
  currency,
  plans,
  planStrength,
  asOf,
  tourAccountId,
  tourRow,
  onExpand,
}: ListProps) {
  const isMobile = useIsMobile()
  const estimateSize = useCallback(
    (i: number) =>
      items[i].kind === "service"
        ? 84
        : items[i].kind === "account"
          ? isMobile
            ? 92
            : 64
          : 44,
    [items, isMobile]
  )
  const getItemKey = useCallback((i: number) => keyOf(items[i]), [items])
  const { virtual, margin, ref } = useWindowList({
    count: items.length,
    estimateSize,
    getItemKey,
    pin: tourRow,
  })
  // A tour step is about this one row, so the page opens on it: brought
  // there once, when the step arrives, and never again while it stands, so
  // nothing moves under the person as they read it. Until the list knows
  // where it starts on the page there is nowhere to scroll to; the row is in
  // the DOM either way, and the step's own glass finds it there.
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (!tourAccountId) {
      opened.current = null
      return
    }
    if (tourRow == null || !margin) return
    // Once per record, not per place in the list: a refresh that moves the
    // row under the step must not scroll the page out from under it.
    if (opened.current === tourAccountId) return
    opened.current = tourAccountId
    virtual.scrollToIndex(tourRow, { align: "center" })
  }, [margin, tourAccountId, tourRow, virtual])
  return (
    <div
      ref={ref}
      className="relative"
      style={{ height: virtual.getTotalSize() }}
    >
      {virtual.getVirtualItems().map((row) => {
        const item = items[row.index]
        return (
          <div
            key={row.key}
            data-index={row.index}
            ref={virtual.measureElement}
            className={cn(
              "absolute inset-x-0 top-0",
              item.group.live === 0 && "opacity-75"
            )}
            style={{ transform: `translateY(${row.start - margin}px)` }}
          >
            <ServiceListItem
              item={item}
              index={row.index}
              currency={currency}
              plans={plans}
              planStrength={planStrength}
              asOf={asOf}
              tourAccountId={tourAccountId}
              onExpand={onExpand}
            />
          </div>
        )
      })}
    </div>
  )
}

type ServiceListItemProps = {
  item: ListItem
  index: number
  currency: string
  plans: Map<string, Plan>
  planStrength: Map<string, number>
  asOf: string
  tourAccountId: string | null
  onExpand: (serviceId: string) => void
}

const ServiceListItem = memo(function ServiceListItem({
  item,
  index,
  currency: cur,
  plans,
  planStrength,
  asOf,
  tourAccountId,
  onExpand,
}: ServiceListItemProps) {
  const { t } = useI18n()
  const { service, accounts, spent, monthly } = item.group
  if (item.kind === "service")
    return (
      <Link
        to="/services/$serviceId"
        params={{ serviceId: service.id }}
        className={cn(
          "-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-wash",
          index > 0 && "mt-7"
        )}
      >
        <ServiceMark service={service} size="md" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold tracking-[-0.01em]">
            {service.name}
          </div>
          <div className="truncate text-[12.5px] text-muted-foreground">
            {[service.category, t("subs.accounts", { count: accounts.length })]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <div className="text-right">
          <Money
            whole
            minor={spent}
            currency={cur}
            className="font-figure text-[14px] font-medium"
          />
          {monthly > 0 && (
            <div className="font-figure text-[12px] text-muted-foreground">
              <Money whole minor={monthly} currency={cur} />
              {t("subs.perMonth")}
            </div>
          )}
        </div>
      </Link>
    )
  if (item.kind === "empty")
    return (
      <p className="mt-1 border-y py-4 text-[13px] text-muted-foreground">
        {t("subs.emptyService")}
      </p>
    )
  if (item.kind === "account")
    return (
      <div
        data-tour={
          item.entry.account.id === tourAccountId ? "subs-live" : undefined
        }
        className={item.first ? "mt-1 border-y" : "border-b"}
      >
        <AccountLine
          account={item.entry.account}
          label={item.entry.account.label}
          summary={item.entry.summary}
          currency={cur}
          plans={plans}
          planStrength={planStrength}
          color={service.color ?? "#888"}
          asOf={asOf}
          tour={item.entry.account.id === tourAccountId}
        />
      </div>
    )
  return (
    <button
      type="button"
      onClick={() => onExpand(service.id)}
      className="w-full border-b py-2.5 text-left text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
    >
      {t("subs.showInactive", { count: item.hidden })}
    </button>
  )
})
