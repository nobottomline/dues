import {
  hashKey,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router"
import { SearchIcon, XIcon } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { LedgerRow } from "@shared/analytics"
import { type Payment } from "@shared/domain"
import { monthKey } from "@shared/dates"
import { EntityPicker, type PickerOption } from "@/components/app/entity-picker"
import { PageHeader, QueryError } from "@/components/app/page"
import { ServiceMark } from "@/components/app/service-mark"
import { Badge } from "@/components/ui/badge"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useI18n } from "@/i18n"
import { Button } from "@/components/ui/button"
import type { PaymentsFilter, PaymentsMonth } from "@/lib/api"
import {
  paymentsQuery,
  useCanEdit,
  useCatalog,
  useLookups,
  useOverviewSummary,
} from "@/lib/queries"
import { cn } from "@/lib/utils"
import { useWindowList } from "@/hooks/use-window-list"
import {
  isPage,
  PAYMENTS_QUERY_MAX,
  paymentsFilter,
  paymentsSearch,
  type PaymentsSearch,
} from "@/router"
import type { Lookups } from "@/features/payments/shared"
import { mixedPages, rereadList } from "@/features/payments/mixed"
import {
  MonthHeader,
  PaymentRow,
  usePaymentActionTools,
} from "@/features/payments/rows"
import { BulkBar, MoveDialog, PlanDialog } from "@/features/payments/bulk"
import { DeletePaymentsDialog } from "@/features/payments/delete-dialog"
import { DuplicateDialog } from "@/features/payments/duplicate"

const EMPTY_SELECTED_ROWS: LedgerRow[] = []
const EMPTY_SELECTED_IDS = new Set<string>()

/** Scrolls a sideways-scrolling tab track so the chosen tab is in full view. */
function showChosenTab(list: HTMLElement) {
  const tab = list.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!tab) return
  // The track's own padding stays visible past the last tab.
  const right =
    tab.offsetLeft +
    tab.offsetWidth +
    parseFloat(getComputedStyle(list).paddingRight)
  if (right > list.scrollLeft + list.clientWidth)
    list.scrollLeft = right - list.clientWidth
  else if (tab.offsetLeft < list.scrollLeft) list.scrollLeft = tab.offsetLeft
}

export function PaymentsPage() {
  const { t, locale } = useI18n()
  const search = useSearch({ from: "/app/payments" })
  const navigate = useNavigate({ from: "/payments" })
  const ledger = useOverviewSummary()
  const catalog = useCatalog()
  const lookups = useLookups()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [duplicateFor, setDuplicateFor] = useState<LedgerRow | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string[] | null>(null)
  const [bulk, setBulk] = useState<"move" | "plan" | null>(null)
  const anchor = useRef<string | null>(null)
  // When the tabs scroll (a narrow phone), keep the chosen one in view as
  // the view or the width changes. Only sideways: the page never moves.
  // A state ref: the tabs can mount after a failed first load is retried.
  const [tabList, setTabList] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!tabList) return
    const show = () => showChosenTab(tabList)
    show()
    // The tabs too: a late web font widens them inside a track that keeps
    // its size.
    const observer = new ResizeObserver(show)
    observer.observe(tabList)
    for (const tab of tabList.querySelectorAll("[role=tab]"))
      observer.observe(tab)
    return () => observer.disconnect()
  }, [tabList, search.view, locale])

  const setSearch = (patch: Partial<PaymentsSearch>) => {
    // Selections are only meaningful for rows the user can see.
    setSelected(new Set())
    anchor.current = null
    return navigate({
      search: (prev) => ({ ...prev, ...patch }),
      replace: true,
      // A filter, not another page: the list changes under it, and the
      // page stays where it is.
      resetScroll: false,
    })
  }

  // The server filters and searches the whole ledger and sends a page at a
  // time; typing waits for a pause before it asks.
  // The box keeps what is typed; the address (and with it the list)
  // follows after a pause. Typing never waits for the router, whose
  // search is the shown match's until a navigation (and its session
  // check) completes. The page writes its search by replacing the
  // address; any other move through history (back, forward, a link)
  // brings its own search into the box.
  const router = useRouter()
  const [draft, setDraft] = useState(search.q ?? "")
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined)
  const here = () => isPage(router.latestLocation.pathname, "/payments")
  useEffect(() => {
    const stop = router.history.subscribe(({ action }) => {
      if (action.type === "REPLACE") return
      clearTimeout(typing.current)
      const next = router.parseLocation(router.history.location)
      if (isPage(next.pathname, "/payments"))
        setDraft(paymentsSearch(next.search).q ?? "")
    })
    return () => {
      stop()
      clearTimeout(typing.current)
    }
  }, [router])
  const type = (value: string) => {
    setDraft(value)
    clearTimeout(typing.current)
    // Already on the way to another page: nothing to search here.
    if (!here()) return
    typing.current = setTimeout(() => {
      if (here()) void setSearch({ q: value || undefined })
    }, 250)
  }
  const filter: PaymentsFilter = useMemo(() => paymentsFilter(search), [search])
  const pages = useInfiniteQuery({
    ...paymentsQuery(filter),
    placeholderData: (previous) => previous,
  })
  const rows = useMemo(
    () => pages.data?.pages.flatMap((p) => p.items) ?? [],
    [pages.data]
  )
  const first = pages.data?.pages[0]
  const monthTotals = useMemo(
    () => new Map((first?.months ?? []).map((m) => [m.month, m])),
    [first]
  )
  // Pages converted to different currencies (it changed between two of
  // them) are read again together; meanwhile the list waits.
  const mixed =
    !!first &&
    rows.length > 0 &&
    pages.data!.pages.some((p) => p.currency !== first.currency)
  // One way to read every page of this list again, automatic or by Retry.
  // It notes a finished attempt per list, so mixed pages it leaves behind
  // offer Retry; a cancelled one (the list left the screen) notes nothing.
  const client = useQueryClient()
  const { dataUpdatedAt } = pages
  const listQueryKey = useMemo(() => paymentsQuery(filter).queryKey, [filter])
  const listKey = hashKey(listQueryKey)
  const [rereadAt, setRereadAt] = useState<Record<string, number>>({})
  const rereading = useRef(new Set<string>())
  const reread = useCallback(() => {
    if (rereading.current.has(listKey)) return
    rereading.current.add(listKey)
    void rereadList(client, listQueryKey)
      .then((at) => {
        if (at !== null) setRereadAt((marks) => ({ ...marks, [listKey]: at }))
      })
      .catch(() => undefined)
      .finally(() => rereading.current.delete(listKey))
  }, [client, listKey, listQueryKey])
  const mixedAction = mixedPages({
    mixed,
    // Waiting for the network (a Retry offline) is loading too.
    fetching: pages.fetchStatus !== "idle",
    key: listKey,
    dataUpdatedAt,
    last: listKey in rereadAt ? { key: listKey, at: rereadAt[listKey] } : null,
  })
  useEffect(() => {
    if (mixedAction === "reread") reread()
  }, [mixedAction, reread])
  // While another filter loads, the old rows stay on screen but cannot be
  // selected or acted on: they are not what the new filter shows.
  const stale = pages.isPlaceholderData || mixed

  // Selections act only on rows that are loaded.
  const toggle = useCallback(
    (id: string, shift: boolean) => {
      if (stale) return
      setSelected((prev) => {
        const next = new Set(prev)
        if (shift && anchor.current) {
          const ids = rows.map((r) => r.id)
          const a = ids.indexOf(anchor.current)
          const b = ids.indexOf(id)
          if (a !== -1 && b !== -1) {
            for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1))
              next.add(x)
            return next
          }
        }
        if (next.has(id)) next.delete(id)
        else next.add(id)
        anchor.current = id
        return next
      })
    },
    [stale, rows]
  )

  const canEdit = useCanEdit()
  // Converted amounts are labelled with the currency the server converted
  // them to, sent with them (an old page may predate a change of it).
  const reporting = first?.currency ?? ledger.data?.reportingCurrency ?? ""
  const selectedRows = useMemo(
    () =>
      selected.size === 0
        ? EMPTY_SELECTED_ROWS
        : rows.filter((r) => selected.has(r.id)),
    [rows, selected]
  )
  const selectedIds = useMemo(
    () =>
      selectedRows.length === 0
        ? EMPTY_SELECTED_IDS
        : new Set(selectedRows.map((r) => r.id)),
    [selectedRows]
  )
  const serviceOptions = useMemo<PickerOption[]>(
    () =>
      (lookups.catalog?.services ?? []).map((s) => ({
        id: s.id,
        label: s.name,
        leading: <ServiceMark service={s} size="xs" />,
      })),
    [lookups.catalog?.services]
  )
  const serviceValue = useMemo(
    () => (search.service ? { id: search.service } : null),
    [search.service]
  )

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("payments.title")}
        subtitle={
          first
            ? t("payments.count", { count: first.total })
            : t("payments.subtitle")
        }
      />

      <div className="flex flex-col gap-3">
        {/* By the content's width: beside the sidebar on a tablet it is as
            narrow as a phone. Wide rows wrap instead of running off. */}
        <div className="flex flex-col gap-2 @xl/main:flex-row @xl/main:flex-wrap @xl/main:items-center">
          <InputGroup className="h-10 @xl/main:max-w-xs @xl/main:flex-1 @xl/main:basis-48">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              placeholder={t("action.search")}
              role="searchbox"
              value={draft}
              maxLength={PAYMENTS_QUERY_MAX}
              onChange={(e) => type(e.target.value)}
            />
          </InputGroup>
          <div className="flex gap-2">
            <EntityPicker
              options={serviceOptions}
              value={serviceValue}
              onChange={(v) =>
                setSearch({
                  service: v && "id" in v ? v.id : undefined,
                  account: undefined,
                })
              }
              placeholder={t("payments.filter.service")}
              label={t("payments.filter.service")}
              noneLabel={search.service ? t("payments.filter.all") : undefined}
              emptyLabel={t("command.empty")}
              className="h-10 min-w-36 flex-1 @xl/main:w-48 @xl/main:max-w-56 @xl/main:flex-none"
            />
            <Select
              value={search.kind ?? "all"}
              onValueChange={(v) =>
                setSearch({
                  kind: v === "all" ? undefined : (v as PaymentsSearch["kind"]),
                })
              }
            >
              <SelectTrigger className="h-10! min-w-32 flex-1 @xl/main:flex-none">
                <SelectValue>
                  {(v: string) =>
                    v === "all"
                      ? t("payments.filter.kind")
                      : t(`kind.${v as Payment["kind"]}`)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("payments.filter.all")}</SelectItem>
                {(
                  ["subscription", "one_time", "top_up", "refund"] as const
                ).map((k) => (
                  <SelectItem key={k} value={k}>
                    {t(`kind.${k}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Tabs
            value={search.view ?? "all"}
            onValueChange={(v) =>
              setSearch({
                view: v === "all" ? undefined : (v as PaymentsSearch["view"]),
              })
            }
            className="@xl/main:ml-auto"
          >
            <TabsList
              ref={setTabList}
              // The tabs scroll when a narrow phone cannot fit all three.
              className="w-full [scrollbar-width:none] justify-start overflow-x-auto overflow-y-hidden @xl/main:w-auto [&::-webkit-scrollbar]:hidden"
            >
              <TabsTrigger value="all">{t("payments.filter.all")}</TabsTrigger>
              <TabsTrigger
                value="review"
                title={t("payments.filter.reviewHint")}
              >
                {t("payments.filter.review")}
              </TabsTrigger>
              <TabsTrigger value="excluded">
                {t("payments.filter.excluded")}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        {search.account && (
          <div>
            <Badge variant="secondary" className="max-w-full gap-1.5">
              <span className="truncate">
                {lookups.accounts.get(search.account)?.label}
              </span>
              <button
                type="button"
                className="shrink-0"
                onClick={() => setSearch({ account: undefined })}
                aria-label={t("action.clear")}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          </div>
        )}
      </div>

      {/* A failed refresh keeps what was shown; only missing data is an error. */}
      {(pages.isError && !pages.data) ||
      (ledger.isError && !ledger.data) ||
      (catalog.isError && !catalog.data) ? (
        <QueryError
          onRetry={() => {
            if (pages.isError) void pages.refetch()
            if (ledger.isError) void ledger.refetch()
            if (catalog.isError) void catalog.refetch()
          }}
        />
      ) : mixedAction === "retry" ? (
        // Pages in two currencies even after a re-read: never shown mixed.
        <QueryError onRetry={reread} />
      ) : pages.isPending || !ledger.data || !catalog.data || mixed ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-14 rounded-lg" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="border-y py-16 text-center text-[13px] text-muted-foreground">
          {t("payments.noResults")}
        </p>
      ) : (
        <PaymentList
          rows={rows}
          months={monthTotals}
          stale={stale}
          reporting={reporting}
          lookups={lookups}
          selected={selectedIds}
          onToggle={toggle}
          onDuplicate={setDuplicateFor}
          onDelete={setConfirmDelete}
          pages={pages}
        />
      )}

      {canEdit && selectedRows.length > 0 && (
        <BulkBar
          rows={selectedRows}
          onClear={() => setSelected(new Set())}
          onMove={() => setBulk("move")}
          onPlan={() => setBulk("plan")}
          onDelete={() => setConfirmDelete(selectedRows.map((r) => r.id))}
        />
      )}

      <MoveDialog
        open={bulk === "move"}
        rows={selectedRows}
        lookups={lookups}
        onClose={(done) => {
          setBulk(null)
          if (done) setSelected(new Set())
        }}
      />
      <PlanDialog
        open={bulk === "plan"}
        rows={selectedRows}
        lookups={lookups}
        onClose={(done) => {
          setBulk(null)
          if (done) setSelected(new Set())
        }}
      />
      <DuplicateDialog
        row={duplicateFor}
        lookups={lookups}
        onClose={() => setDuplicateFor(null)}
      />

      <DeletePaymentsDialog
        ids={confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onDeleted={(ids) => {
          const removed = new Set(ids)
          setSelected((prev) => {
            const next = new Set<string>()
            for (const id of prev) if (!removed.has(id)) next.add(id)
            return next
          })
        }}
      />
    </div>
  )
}

/**
 * Months and their payments as one flat list rendered virtually: only the
 * rows on screen are in the DOM, however long the ledger. The month of the
 * topmost row stays pinned above the list with its total.
 */
function PaymentList({
  rows,
  months,
  stale,
  reporting,
  lookups,
  selected,
  onToggle,
  onDuplicate,
  onDelete,
  pages,
}: {
  rows: LedgerRow[]
  months: Map<string, PaymentsMonth>
  stale: boolean
  reporting: string
  lookups: Lookups
  selected: Set<string>
  onToggle: (id: string, shift: boolean) => void
  onDuplicate: (row: LedgerRow) => void
  onDelete: (ids: string[]) => void
  pages: {
    hasNextPage: boolean
    isFetching: boolean
    isFetchingNextPage: boolean
    isFetchNextPageError: boolean
    fetchNextPage: (options?: { cancelRefetch?: boolean }) => Promise<unknown>
  }
}) {
  const { t } = useI18n()
  const tools = usePaymentActionTools()
  const items = useMemo(() => {
    const out: ({ month: string } | { row: LedgerRow })[] = []
    let month = ""
    for (const row of rows) {
      const key = monthKey(row.paidOn)
      if (key !== month) out.push({ month: (month = key) })
      out.push({ row })
    }
    return out
  }, [rows])
  // Stable while the rows are: the virtualizer re-measures when these change.
  // Item 0 is the first month header, rendered by the sticky header above.
  const estimateSize = useCallback(
    (i: number) => ("month" in items[i] ? (i === 0 ? 0 : 44) : 62),
    [items]
  )
  const getItemKey = useCallback(
    (i: number) => {
      const item = items[i]
      return "month" in item ? `m:${item.month}` : `p:${item.row.id}`
    },
    [items]
  )
  const { virtual, margin, ref } = useWindowList({
    count: items.length,
    estimateSize,
    getItemKey,
  })
  const shown = virtual.getVirtualItems()
  const lastIndex = shown.at(-1)?.index ?? 0
  const {
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = pages
  // Never while the list refreshes (after a write): the next page would
  // cancel that and follow a cursor into the old rows.
  const more = () =>
    fetchNextPage({ cancelRefetch: false }).catch(() => undefined)
  useEffect(() => {
    // A page that keeps failing is not asked for again by itself.
    if (
      lastIndex >= items.length - 20 &&
      hasNextPage &&
      !isFetching &&
      !stale &&
      !isFetchNextPageError
    )
      void fetchNextPage({ cancelRefetch: false }).catch(() => undefined)
  }, [
    lastIndex,
    items.length,
    hasNextPage,
    isFetching,
    stale,
    isFetchNextPageError,
    fetchNextPage,
  ])
  // The month of the row just under the pinned header (below the app bar
  // and a phone's safe area), followed on every scrolled frame. The stuck
  // header's bottom offset is cached via ResizeObserver so scroll rAF frames
  // never force a reflow.
  const [pinned, setPinned] = useState<HTMLDivElement | null>(null)
  const [scrolledMonth, setScrolledMonth] = useState<string | null>(null)
  const pinnedBottomRef = useRef(100)
  useEffect(() => {
    if (!pinned) {
      pinnedBottomRef.current = 100
      return
    }
    const measure = () => {
      const stickyTop = Number.parseFloat(getComputedStyle(pinned).top) || 56
      const height =
        pinned.offsetHeight || pinned.getBoundingClientRect().height
      pinnedBottomRef.current = stickyTop + height
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(pinned)
    window.addEventListener("resize", measure)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [pinned])
  const monthUnderHeader = useCallback(() => {
    const docY = Math.max(margin, window.scrollY + pinnedBottomRef.current)
    const under = virtual.getVirtualItemForOffset(docY)
    for (let i = under?.index ?? 0; i >= 0; i--) {
      const item = items[i]
      if (item && "month" in item) return item.month
      if (item && "row" in item) return monthKey(item.row.paidOn)
    }
    return null
  }, [virtual, items, margin])
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = 0
      setScrolledMonth(monthUnderHeader())
    })
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        setScrolledMonth(monthUnderHeader())
      })
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(frame)
    }
  }, [monthUnderHeader])
  const itemMonths = useMemo(() => {
    const set = new Set<string>()
    for (const item of items) if ("month" in item) set.add(item.month)
    return set
  }, [items])
  const firstMonth = items[0] && "month" in items[0] ? items[0].month : null
  const topMonth =
    scrolledMonth && itemMonths.has(scrolledMonth) && months.has(scrolledMonth)
      ? scrolledMonth
      : firstMonth

  return (
    <div>
      {topMonth && (
        <MonthHeader
          month={topMonth}
          total={months.get(topMonth)?.totalMinor ?? 0}
          outdated={months.get(topMonth)?.outdated}
          reporting={reporting}
          ref={setPinned}
          className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 border-b border-foreground/8 glass-bar"
        />
      )}
      <div
        ref={ref}
        // Rows of the previous filter: shown, but out of reach until the
        // new ones arrive (pointer, keyboard and assistive tech alike).
        // aria-hidden + pointer-events-none provide the Safari 15.4 fallback.
        inert={stale}
        aria-hidden={stale || undefined}
        className={cn(
          "relative transition-opacity",
          stale && "pointer-events-none opacity-60"
        )}
        style={{ height: virtual.getTotalSize() }}
      >
        {shown.map((item) => {
          const entry = items[item.index]
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtual.measureElement}
              className="absolute inset-x-0 top-0"
              style={{ transform: `translateY(${item.start - margin}px)` }}
            >
              {"month" in entry ? (
                // The pinned header shows the first month already.
                item.index === 0 ? null : (
                  <MonthHeader
                    month={entry.month}
                    total={months.get(entry.month)?.totalMinor ?? 0}
                    outdated={months.get(entry.month)?.outdated}
                    reporting={reporting}
                    className="mt-4 border-b"
                  />
                )
              ) : (
                <div className="border-b">
                  <PaymentRow
                    row={entry.row}
                    reporting={reporting}
                    lookups={lookups}
                    tools={tools}
                    checked={selected.has(entry.row.id)}
                    selecting={selected.size > 0}
                    onToggle={onToggle}
                    onDuplicate={onDuplicate}
                    onDelete={onDelete}
                  />
                </div>
              )}
            </div>
          )
        })}
      </div>
      {isFetchingNextPage && (
        <div className="py-3 text-center text-[12px] text-muted-foreground">
          …
        </div>
      )}
      {isFetchNextPageError && (
        <div className="py-3 text-center">
          <Button variant="ghost" size="sm" onClick={() => void more()}>
            {t("spending.loadMoreRetry")}
          </Button>
        </div>
      )}
    </div>
  )
}
