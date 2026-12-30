import { useInfiniteQuery } from "@tanstack/react-query"
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { ChevronDownIcon } from "lucide-react"
import { toast } from "@/lib/toast"
import {
  nextMonth,
  type Budget,
  type BudgetUsage,
  type OutsideCharge,
} from "@shared/budgets"
import { addDays } from "@shared/dates"
import { ChunkBoundary } from "@/components/app/chunk-boundary"
import { Money } from "@/components/app/money"
import { useRenew } from "@/components/app/payment-dialog"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import { useI18n } from "@/i18n"
import { api, type SpendingView } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { lazyComponent } from "@/lib/lazy-component"
import { keys, useCanEdit, useLookups, useWrite } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { BudgetSelect, type BudgetChoice } from "./budget-select"
import { budgetName, budgetRule, scopeLabel } from "./labels"

const BudgetDialog = lazyComponent(() =>
  import("./budget-dialog").then((m) => m.BudgetDialog)
)

const EMPTY_BUDGETS: Budget[] = []
const EMPTY_USAGE: BudgetUsage[] = []
const IDLE_INITIAL = 5

/**
 * The month's budgets: what each took of its amount, what came in from
 * the people who fund them, and the charges that counted toward none, to
 * assign right here.
 */
export const Budgets = memo(function Budgets({ view }: { view: SpendingView }) {
  const { t } = useI18n()
  const { catalog, parties, budgets: budgetsById } = useLookups()
  const canEdit = useCanEdit()
  // The budget to edit and the month of the period clicked, so the dialog
  // opens on the period the page shows.
  const [editing, setEditing] = useState<{
    budget: Budget | null
    month: string
  } | null>(null)
  const [dialogUsed, setDialogUsed] = useState(false)
  const [idleExpanded, setIdleExpanded] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const openEditor = (next: { budget: Budget | null; month: string }) => {
    void BudgetDialog.preload().then(
      () => {
        if (!alive.current) return
        setDialogUsed(true)
        setEditing(next)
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
  }
  const month = view.budgets
  const defined = catalog?.budgets ?? EMPTY_BUDGETS
  const usageList = month?.usage ?? EMPTY_USAGE
  const usageReveal = useReveal(usageList, {
    initial: 5,
    step: 10,
    reset: month?.month ?? "",
  })
  const idle = useMemo(() => {
    const activeIds = new Set(usageList.map((u) => u.budget.id))
    return defined.filter((b) => !activeIds.has(b.id))
  }, [defined, usageList])
  const dialog = dialogUsed ? (
    <ChunkBoundary
      onError={() => {
        setEditing(null)
        setDialogUsed(false)
        toast.error(t("common.error"), {
          action: {
            label: t("action.reloadPage"),
            onClick: () => window.location.reload(),
          },
        })
      }}
    >
      <BudgetDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        budget={editing?.budget ?? null}
        month={editing?.month ?? view.month}
      />
    </ChunkBoundary>
  ) : null
  if (!month) return null
  const visibleIdle =
    idle.length > IDLE_INITIAL && !idleExpanded
      ? idle.slice(0, IDLE_INITIAL)
      : idle
  const idleLinks = canEdit && idle.length > 0 && (
    <p className="mt-2 text-[12px] text-muted-foreground">
      {t("budget.idle")}{" "}
      {visibleIdle.map((b, i) => (
        <span key={b.id}>
          {i > 0 && ", "}
          <button
            type="button"
            className="underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => openEditor({ budget: b, month: view.month })}
            onPointerEnter={() =>
              void BudgetDialog.preload().catch(() => undefined)
            }
          >
            {budgetName(t, b)}
          </button>
        </span>
      ))}
      {idle.length > IDLE_INITIAL && (
        <>
          {" · "}
          <button
            type="button"
            className="underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => setIdleExpanded((e) => !e)}
          >
            {idleExpanded
              ? t("list.less")
              : t("list.more", { count: idle.length - IDLE_INITIAL })}
          </button>
        </>
      )}
    </p>
  )
  // Money from a payer, or charges kept out of every budget, are worth
  // showing even in a month no budget runs.
  const empty =
    month.usage.length === 0 &&
    month.outside.length === 0 &&
    month.received.length === 0 &&
    month.leftOut === 0 &&
    month.paidBack === 0
  if (empty) {
    if (!canEdit) return null
    return (
      <div className="-mt-4">
        <button
          type="button"
          onClick={() => openEditor({ budget: null, month: view.month })}
          onPointerEnter={() =>
            void BudgetDialog.preload().catch(() => undefined)
          }
          className="-mt-4 self-start text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {t(defined.length ? "budget.noneThisMonth" : "budget.setUp")}
        </button>
        {idleLinks}
        {dialog}
      </div>
    )
  }
  return (
    <section className="-mt-4" aria-labelledby="budgets-title">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <h2 id="budgets-title" className="text-[13px] font-medium">
          {t("budget.title")}
        </h2>
        <button
          type="button"
          hidden={!canEdit}
          className="text-[12px] text-muted-foreground hover:text-foreground"
          onClick={() => openEditor({ budget: null, month: view.month })}
          onPointerEnter={() =>
            void BudgetDialog.preload().catch(() => undefined)
          }
        >
          {t("budget.add")}
        </button>
      </div>
      <ul className="divide-y border-y">
        {usageReveal.visible.map((u, i) => (
          <UsageRow
            key={JSON.stringify([month.month, u.budget.id, u.period.month])}
            month={month.month}
            className={freshRow(usageReveal, i)}
            usage={u}
            party={
              u.budget.partyId ? parties.get(u.budget.partyId)?.name : undefined
            }
            onEdit={
              canEdit
                ? () =>
                    openEditor({
                      budget: budgetsById.get(u.budget.id) ?? u.budget,
                      month: u.period.month,
                    })
                : undefined
            }
          />
        ))}
        <ShowMore reveal={usageReveal} flush />
      </ul>
      <div className="mt-2 flex flex-wrap justify-between gap-x-6 gap-y-1 text-[12.5px] text-muted-foreground">
        {month.received.length > 0 && (
          <span>
            {month.received.map((r, i) => (
              <span key={`${r.partyId}-${r.currency}`}>
                {i > 0 && " · "}
                {t("budget.received", {
                  party: parties.get(r.partyId)?.name ?? "?",
                })}{" "}
                <Money
                  whole
                  minor={r.minor}
                  currency={r.currency}
                  className="text-foreground"
                />
              </span>
            ))}
          </span>
        )}
        {(month.leftOut > 0 || month.paidBack > 0) && (
          <span>
            {[
              month.leftOut > 0 &&
                t("budget.leftOutCount", { count: month.leftOut }),
              month.paidBack > 0 &&
                t("budget.paidBackCount", { count: month.paidBack }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </div>
      {month.outside.length > 0 && (
        <Outside
          items={month.outside}
          total={month.outsideTotal}
          canEdit={canEdit}
        />
      )}
      {idleLinks}
      {dialog}
    </section>
  )
})

function UsageRow({
  month,
  usage,
  party,
  onEdit,
  className,
}: {
  month: string
  usage: BudgetUsage
  party?: string
  onEdit?: () => void
  className?: string
}) {
  const { t } = useI18n()
  const f = useFormat()
  const { budget, period, amountMinor, spentMinor, missingRates } = usage
  const [open, setOpen] = useState(false)
  // Dates only for a period that is not its calendar month.
  const calendar =
    period.from === `${period.month}-01` &&
    period.to === addDays(`${nextMonth(period.month)}-01`, -1)
  const left = amountMinor - spentMinor
  const share = amountMinor > 0 ? Math.max(spentMinor, 0) / amountMinor : 0
  const incomplete = missingRates > 0
  // The rule, unless the name already says it.
  const detail =
    budget.name && budget.name !== scopeLabel(t, budget.scope)
      ? budgetRule(t, budget)
      : budget.currencies.length
        ? t("budget.onlyIn", { currency: budget.currencies.join(", ") })
        : null
  const body = (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <span className="min-w-0 text-[13.5px] font-medium">
          <ChevronDownIcon
            aria-hidden
            className={cn(
              "mr-1 inline size-3.5 text-muted-foreground",
              open && "rotate-180"
            )}
          />
          {budgetName(t, budget)}
          <span className="font-normal text-muted-foreground">
            {party && ` · ${party}`}
            {detail && ` · ${detail}`}
          </span>
        </span>
        <span className="font-figure text-[13px]">
          {incomplete && "≈ "}
          <Money whole minor={spentMinor} currency={budget.currency} />
          <span className="text-muted-foreground">
            {" / "}
            <Money whole minor={amountMinor} currency={budget.currency} />
          </span>
        </span>
      </div>
      {/* On a highlighted row the track takes a step up, off the wash. */}
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-wash">
        <div
          className={cn(
            "h-full rounded-full",
            share > 1 ? "bg-negative" : "bg-brand"
          )}
          style={{ width: `${Math.min(share, 1) * 100}%` }}
        />
      </div>
      <div className="mt-1 flex flex-wrap justify-between gap-x-4 text-[12px] text-muted-foreground">
        <span>
          {left >= 0 ? t("budget.left") : t("budget.over")}{" "}
          <Money
            whole
            minor={Math.abs(left)}
            currency={budget.currency}
            className={left >= 0 ? "text-foreground" : "text-negative"}
          />
        </span>
        {(incomplete || !calendar) && (
          <span className="flex flex-wrap gap-x-3">
            {incomplete && (
              <span className="text-warning">
                {t("budget.missingRates", { count: missingRates })}
              </span>
            )}
            {!calendar && <span>{f.daySpan(period.from, period.to)}</span>}
          </span>
        )}
      </div>
    </>
  )
  return (
    <li className={className}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="-mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-2.5 text-left [overflow-wrap:anywhere] hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40"
      >
        {body}
      </button>
      {open && <BudgetItems month={month} usage={usage} onEdit={onEdit} />}
    </li>
  )
}

function BudgetItems({
  month,
  usage,
  onEdit,
}: {
  month: string
  usage: BudgetUsage
  onEdit?: () => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const { budget, period } = usage
  const pages = useInfiniteQuery({
    queryKey: [
      ...keys.spending,
      "budget-items",
      month,
      budget.id,
      period.from,
      period.to,
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      api.budgetItems(month, budget.id, pageParam, signal),
    getNextPageParam: (p) => p.next ?? undefined,
  })
  const items = pages.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <div className="mb-3 rounded-lg bg-wash px-3 py-2 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
        <span>{f.daySpan(period.from, period.to)}</span>
        {onEdit && (
          <Button size="sm" variant="ghost" onClick={onEdit}>
            {t("action.edit")}
          </Button>
        )}
      </div>
      {pages.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        !items.length && !pages.isError && <p>{t("spending.noOperations")}</p>
      )}
      <ul className="divide-y">
        {items.map((item, i) => (
          <li
            key={i}
            className="flex flex-wrap items-center justify-between gap-x-3 py-2"
          >
            <div className="min-w-0 flex-1 basis-36 [overflow-wrap:anywhere]">
              {item.title || t("budget.untitled")}
              <div className="text-xs text-muted-foreground">
                {f.date(item.day)}
                {item.kind === "subscription" &&
                  " · " + t("purpose.subscription")}
              </div>
            </div>
            <div className="text-right font-figure">
              {item.valueMinor === null ? (
                "—"
              ) : (
                <Money minor={item.valueMinor} currency={budget.currency} />
              )}
              {item.currency !== budget.currency && (
                <div className="text-xs text-muted-foreground">
                  <Money minor={item.amountMinor} currency={item.currency} />
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {pages.isError ? (
        <Button
          variant="ghost"
          onClick={() =>
            void (pages.isFetchNextPageError
              ? pages.fetchNextPage()
              : pages.refetch())
          }
        >
          {t("common.retry")}
        </Button>
      ) : (
        pages.hasNextPage && (
          <Button
            variant="ghost"
            disabled={pages.isFetching}
            onClick={() => void pages.fetchNextPage()}
          >
            {t("list.more", {
              count: Math.min(50, Math.max(0, usage.count - items.length)),
            })}
          </Button>
        )
      )}
    </div>
  )
}

function Outside({
  items,
  total,
  canEdit,
}: {
  items: OutsideCharge[]
  total?: number
  canEdit: boolean
}) {
  const { t } = useI18n()
  const f = useFormat()
  const [open, setOpen] = useState(false)
  const reveal = useReveal(items, { initial: 10, step: 20 })
  const count = total ?? items.length
  const { accounts, services } = useLookups()
  const renew = useRenew()
  /** The service a line probably renews, when nobody recorded it. */
  const renewed = (item: OutsideCharge) => {
    const account = item.renews && accounts.get(item.renews.accountId)
    return account ? services.get(account.serviceId)?.name : undefined
  }
  const assign = useWrite(
    async ({ item, choice }: { item: OutsideCharge; choice: BudgetChoice }) => {
      if (item.target === "entry")
        return void (await api.setEntryBudget(item.id, choice))
      await api.updatePayment(item.id, choice)
      // Auto on the payment would let its line's own pick decide again.
      if (item.lineId && !choice.offBudget && choice.budgetId === null)
        await api.setEntryBudget(item.lineId, choice)
    },
    { success: t("form.saved"), steps: "several" }
  )
  return (
    <div className="mt-3 rounded-2xl card-surface">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex w-full items-center justify-between gap-3 rounded-[15px] px-3 py-2 text-left text-[13px] transition-colors hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-hidden",
          open && "rounded-b-none"
        )}
      >
        <span>{t("budget.outside", { count })}</span>
        <ChevronDownIcon
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180"
          )}
        />
      </button>
      {open && (
        <ul className="divide-y border-t">
          {reveal.visible.map((item, i) => {
            const service = renewed(item)
            const renews = item.renews
            return (
              <li
                // One line can have several parts outside budgets.
                key={`${item.target}-${item.id}-${i}`}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2",
                  freshRow(reveal, i)
                )}
              >
                <span className="min-w-0 flex-1 basis-40 text-[13px]">
                  <span className="block truncate">
                    {item.title || t("budget.untitled")}
                  </span>
                  <span className="text-[12px] text-muted-foreground">
                    {f.date(item.day)} ·{" "}
                    <Money minor={item.amountMinor} currency={item.currency} />
                  </span>
                  {service && (
                    <span className="block text-[12px] break-words text-foreground">
                      {t("budget.maybeRenewal", { service })}
                    </span>
                  )}
                </span>
                {canEdit && (
                  <span className="flex max-w-full flex-wrap items-center gap-2">
                    {service && renews && (
                      <Button
                        size="sm"
                        onClick={() =>
                          void renew(renews.accountId, renews.paymentId, {
                            day: item.day,
                            amountMinor: item.amountMinor,
                            currency: item.currency,
                            methodId: renews.methodId,
                            samePlan: renews.samePlan,
                          })
                        }
                      >
                        {t("action.renew")}
                      </Button>
                    )}
                    <BudgetSelect
                      size="sm"
                      className="w-48 max-w-full"
                      value={{ budgetId: item.budgetId, offBudget: false }}
                      charge={{
                        day: item.day,
                        currency: item.currency,
                        kind: item.kind,
                      }}
                      waits={renews !== null}
                      disabled={assign.isPending}
                      onChange={(choice) => assign.mutate({ item, choice })}
                    />
                  </span>
                )}
              </li>
            )
          })}
          <ShowMore
            reveal={reveal}
            noun={
              count > items.length
                ? (shown) => t("list.count", { shown, total: count })
                : undefined
            }
          />
        </ul>
      )}
    </div>
  )
}
