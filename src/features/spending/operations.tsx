import { CheckIcon, CircleDashedIcon, SearchIcon } from "lucide-react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Category, Entry, MoneyAccount, Split } from "@shared/spending"
import { ChunkBoundary } from "@/components/app/chunk-boundary"
import { Money } from "@/components/app/money"
import { QueryError, Section } from "@/components/app/page"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { ServiceMark } from "@/components/app/service-mark"
import { Segmented } from "@/components/app/segmented"
import { SelectionDock } from "@/components/app/selection-dock"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import type { Operation, PaymentRefs, SpendingRange } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { lazyComponent } from "@/lib/lazy-component"
import { currentWorkspace } from "@/lib/workspace"
import {
  operationsQuery,
  useCanEdit,
  useLookups,
  useSpendingCatalogScoped,
} from "@/lib/queries"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { useWindowList } from "@/hooks/use-window-list"
import {
  CATEGORY_ICON,
  PURPOSE_ICON,
  type Filter,
  useCategoryLabel,
  mainSplit,
  useDebounced,
  OPERATIONS_COUNT_CAP,
  isUnsorted,
  CategoryGlyph,
} from "@/features/spending/shared"

const ClassifyForm = lazyComponent(() =>
  import("@/features/spending/classify").then((m) => m.ClassifyForm)
)
const BulkClassifyForm = lazyComponent(() =>
  import("@/features/spending/classify").then((m) => m.BulkClassifyForm)
)

const FILTERS: Filter[] = [
  "all",
  "spend",
  "subscription",
  "transfer",
  "income",
  "unsorted",
]

type OperationListRow = { day: string } | { entry: Operation }

export function Operations({
  period,
  onSearch,
  filter,
  onFilter,
  category,
  onClearCategory,
}: {
  /** The period asked for, which may still be loading above. */
  period: { month?: string; range: SpendingRange }
  /** What the search has settled to: the page asks for the lines ahead,
   * so it must know what they are searched by. Typing itself stays here,
   * where it redraws the list alone. */
  onSearch: (search: string) => void
  filter: Filter
  onFilter: (f: Filter) => void
  category: string | null
  onClearCategory: () => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const [query, setQuery] = useState("")
  const search = useDebounced(query.trim(), 250)
  useEffect(() => {
    onSearch(search)
  }, [search, onSearch])
  const sp = useSpendingCatalogScoped()
  const lookups = useLookups()
  const workspace = currentWorkspace()
  const [editing, setEditing] = useState<Entry | null>(null)
  // Selection mode for classifying many lines at once.
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const canEdit = useCanEdit()
  const [bulkOpen, setBulkOpen] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const showChunkError = useCallback(
    () =>
      toast.error(t("common.error"), {
        action: {
          label: t("action.reloadPage"),
          onClick: () => window.location.reload(),
        },
      }),
    [t]
  )
  const openClassify = useCallback(
    (entry: Entry) => {
      void ClassifyForm.preload().then(
        () => {
          if (alive.current) setEditing(entry)
        },
        () => {
          if (alive.current) showChunkError()
        }
      )
    },
    [showChunkError]
  )
  const openBulk = useCallback(() => {
    void BulkClassifyForm.preload().then(
      () => {
        if (alive.current) setBulkOpen(true)
      },
      () => {
        if (alive.current) showChunkError()
      }
    )
  }, [showChunkError])
  const scopeKey = `${workspace ?? ""}|${period.month ?? ""}|${period.range}|${filter}|${category ?? ""}|${search}`
  const [prevScope, setPrevScope] = useState(scopeKey)
  if (prevScope !== scopeKey) {
    setPrevScope(scopeKey)
    if (selected !== null) setSelected(null)
    if (bulkOpen) setBulkOpen(false)
  }
  const toggle = useCallback(
    (id: string) =>
      setSelected((current) => {
        const next = new Set(current ?? [])
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      }),
    []
  )
  const selectingRef = useRef(selected !== null)
  useEffect(() => {
    selectingRef.current = selected !== null
  }, [selected])
  const handleRowEdit = useCallback(
    (entry: Entry) => {
      if (selectingRef.current) toggle(entry.id)
      else openClassify(entry)
    },
    [toggle, openClassify]
  )
  const byId = useMemo(
    () => new Map((sp.data?.categories ?? []).map((c) => [c.id, c])),
    [sp.data?.categories]
  )
  const accountsById = useMemo(
    () => new Map((sp.data?.accounts ?? []).map((a) => [a.id, a])),
    [sp.data?.accounts]
  )

  // Lines come from the server a page at a time, already filtered, so the
  // list scrolls the same over a hundred lines or a million.
  const pages = useInfiniteQuery({
    ...operationsQuery({
      month: period.month,
      range: period.range,
      filter,
      category,
      q: search,
    }),
    placeholderData: (previous) => previous,
  })
  const list = useMemo(
    () => pages.data?.pages.flatMap((p) => p.items) ?? [],
    [pages.data]
  )
  // Intersect selection with the rows currently in view so hidden or
  // filtered-out rows can never be mutated or invert the bulk form's kind.
  const selectedRows = useMemo(
    () => (selected ? list.filter((e) => selected.has(e.id)) : []),
    [selected, list]
  )
  const selectedIds = useMemo(
    () => selectedRows.map((e) => e.id),
    [selectedRows]
  )
  // The payments linked lines belong to, sent with each page.
  const payments = useMemo(
    () =>
      new Map(
        pages.data?.pages.flatMap((p) => Object.entries(p.payments ?? {})) ?? []
      ),
    [pages.data]
  )
  const total = pages.data?.pages[0]?.total ?? 0
  // While another filter or month loads, the old lines stay on screen but
  // cannot be selected: they are not what the new filter shows.
  const stale = pages.isPlaceholderData

  // One flat list of day headers and lines, rendered virtually: only the
  // rows on screen are in the DOM.
  const rows = useMemo(() => {
    const out: OperationListRow[] = []
    let day = ""
    for (const entry of list) {
      if (entry.occurredOn !== day) out.push({ day: (day = entry.occurredOn) })
      out.push({ entry })
    }
    return out
  }, [list])
  // Stable while the rows are: the virtualizer re-measures when these
  // change, and a row keeps its DOM when lines load above or below it.
  // Row 0 is the first day header, rendered by the sticky header above.
  const estimateSize = useCallback(
    (i: number) => ("day" in rows[i] ? (i === 0 ? 0 : 30) : 58),
    [rows]
  )
  const getItemKey = useCallback(
    (i: number) => {
      const row = rows[i]
      return "day" in row ? `d:${row.day}` : `e:${row.entry.id}`
    },
    [rows]
  )
  const {
    virtual,
    margin,
    ref: setListEl,
  } = useWindowList({
    count: rows.length,
    estimateSize,
    getItemKey,
    overscan: 12,
  })
  const items = virtual.getVirtualItems()
  const lastIndex = items.at(-1)?.index ?? 0
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = pages
  useEffect(() => {
    // A page that keeps failing is not asked for again by itself. Never
    // while the list refreshes (after a write) or shows another filter's
    // lines: the next page would follow a cursor into the old ones.
    if (
      lastIndex >= rows.length - 20 &&
      hasNextPage &&
      !isFetching &&
      !stale &&
      !isFetchNextPageError
    )
      void fetchNextPage({ cancelRefetch: false }).catch(() => undefined)
  }, [
    lastIndex,
    rows.length,
    hasNextPage,
    isFetching,
    stale,
    isFetchNextPageError,
    fetchNextPage,
  ])
  const rowDays = useMemo(() => {
    const set = new Set<string>()
    for (const row of rows) if ("day" in row) set.add(row.day)
    return set
  }, [rows])
  const firstDay = rows[0] && "day" in rows[0] ? rows[0].day : null
  const filterOptions = useMemo(
    () =>
      FILTERS.map((key) => ({
        value: key,
        label: t(`spending.filter.${key}`),
      })),
    [t]
  )
  return (
    <Section title={t("spending.operations")}>
      <div className="mb-3 flex flex-col gap-2">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={120}
            placeholder={t("spending.search")}
            role="searchbox"
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Segmented
            variant="chips"
            label={t("spending.filterLabel")}
            value={filter}
            onChange={onFilter}
            options={filterOptions}
          />
          {category && (
            <button
              type="button"
              onClick={onClearCategory}
              className="rounded-full border border-transparent bg-brand/10 px-2.5 py-1 text-[12px] text-brand transition-colors outline-none hover:bg-brand/15 focus-visible:ring-3 focus-visible:ring-ring/40"
            >
              {category === "uncategorized"
                ? t("spending.uncategorized")
                : (byId.get(category)?.name ??
                  t(
                    `category.${byId.get(category)?.key ?? "other"}` as MessageKey
                  ))}{" "}
              ×
            </button>
          )}
          <button
            type="button"
            hidden={!canEdit}
            onClick={() =>
              setSelected((current) => (current ? null : new Set()))
            }
            className={cn(
              "ml-auto rounded-full border px-2.5 py-1 text-[12px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
              selected
                ? "border-transparent bg-brand/10 text-brand hover:bg-brand/15"
                : "border-transparent bg-wash text-muted-foreground hover:bg-wash-strong hover:text-foreground"
            )}
          >
            {selected ? t("spending.selectDone") : t("spending.select")}
          </button>
        </div>
        {selected && (
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
            <button
              type="button"
              disabled={stale}
              className="underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
              onClick={() => setSelected(new Set(list.map((e) => e.id)))}
            >
              {t("spending.selectAllShown", { count: list.length })}
            </button>
            <span>·</span>
            <button
              type="button"
              disabled={stale}
              className="underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
              onClick={() =>
                setSelected(new Set(list.filter(isUnsorted).map((e) => e.id)))
              }
            >
              {t("spending.selectUnsorted")}
            </button>
          </div>
        )}
        {total > 0 && (
          <p className="text-[12px] text-muted-foreground">
            {total > OPERATIONS_COUNT_CAP
              ? t("spending.operationsMany", { count: OPERATIONS_COUNT_CAP })
              : t("spending.operationsCount", { count: total })}
          </p>
        )}
      </div>
      {/* A short or empty result must not bring the end of the page up
          past the controls. Count the shell's bottom padding, which already
          clears the phone nav. Use the largest viewport so the room stays
          put as the browser bars open and close. */}
      <div className="min-h-[calc(100lvh-var(--app-bar-height)-env(safe-area-inset-top)-var(--page-end-space))]">
        {pages.isError && !pages.data ? (
          <QueryError onRetry={() => pages.refetch()} />
        ) : pages.isPending ? (
          <div className="flex flex-col gap-2 border-t pt-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-12 rounded-lg" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <p className="border-y py-8 text-center text-[13px] text-muted-foreground">
            {t("spending.noOperations")}
          </p>
        ) : (
          <div
            className="border-t"
            onPointerEnter={() =>
              void ClassifyForm.preload().catch(() => undefined)
            }
          >
            {firstDay && (
              <StickyDayHeader
                firstDay={firstDay}
                rows={rows}
                rowDays={rowDays}
                virtual={virtual}
              />
            )}
            <div
              ref={setListEl}
              role="list"
              // Lines of the previous filter or month: shown, but out of reach
              // until the new ones arrive (pointer, keyboard and assistive tech
              // alike). aria-hidden + pointer-events-none provide the Safari
              // 15.4 fallback.
              inert={stale}
              aria-hidden={stale || undefined}
              className={cn(
                "relative transition-opacity",
                stale && "pointer-events-none opacity-60"
              )}
              style={{ height: virtual.getTotalSize() }}
            >
              {items.map((item) => {
                const row = rows[item.index]
                const s = "entry" in row ? mainSplit(row.entry) : undefined
                return (
                  <div
                    key={item.key}
                    data-index={item.index}
                    ref={virtual.measureElement}
                    role={"day" in row ? "presentation" : "listitem"}
                    className="absolute inset-x-0 top-0"
                    style={{
                      transform: `translateY(${item.start - margin}px)`,
                    }}
                  >
                    {"day" in row ? (
                      // The pinned header shows the first day already.
                      item.index === 0 ? null : (
                        <div className="border-b py-1.5 text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase">
                          {f.dateSmart(row.day)}
                        </div>
                      )
                    ) : (
                      <div className="border-b">
                        <OperationRow
                          entry={row.entry}
                          split={s}
                          lookups={lookups}
                          account={accountsById.get(row.entry.accountId)}
                          category={
                            s?.categoryId ? byId.get(s.categoryId) : undefined
                          }
                          selected={
                            selected ? selected.has(row.entry.id) : null
                          }
                          returned={row.entry.returnedMinor}
                          shareBill={row.entry.shareBill}
                          payment={
                            s?.paymentId ? payments.get(s.paymentId) : undefined
                          }
                          onEdit={handleRowEdit}
                          disabled={stale}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            {pages.isFetchingNextPage && (
              <div className="py-3 text-center text-[12px] text-muted-foreground">
                …
              </div>
            )}
            {pages.isFetchNextPageError && (
              <div className="py-3 text-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    void pages.fetchNextPage({ cancelRefetch: false })
                  }
                >
                  {t("spending.loadMoreRetry")}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      <ResponsiveDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={t("spending.whatIsIt")}
      >
        {editing && (
          <ChunkBoundary
            onError={() => {
              setEditing(null)
              showChunkError()
            }}
          >
            <ClassifyForm
              key={editing.id}
              entry={editing}
              onDone={() => setEditing(null)}
            />
          </ChunkBoundary>
        )}
      </ResponsiveDialog>
      {/* The spacer keeps the last lines clear of the bar on a phone. */}
      {canEdit && selectedIds.length > 0 && (
        <div
          aria-hidden
          className="h-[calc(1rem+env(safe-area-inset-bottom))] md:hidden"
        />
      )}
      {canEdit && selectedIds.length > 0 && (
        <SelectionDock>
          <div
            data-slot="spending-bulk-bar"
            className="flex items-center gap-3 rounded-full glass py-1.5 pr-1.5 pl-4 text-[13px]"
          >
            <span>
              {t("spending.selectedCount", { count: selectedIds.length })}
            </span>
            <Button
              size="sm"
              className="rounded-full"
              onPointerEnter={() =>
                void BulkClassifyForm.preload().catch(() => undefined)
              }
              onFocus={() =>
                void BulkClassifyForm.preload().catch(() => undefined)
              }
              onClick={openBulk}
            >
              {t("spending.classifySelected")}
            </Button>
          </div>
        </SelectionDock>
      )}
      <ResponsiveDialog
        open={bulkOpen && canEdit && selectedIds.length > 0}
        onOpenChange={setBulkOpen}
        title={t("spending.classifySelected")}
        description={t("spending.selectedCount", {
          count: selectedIds.length,
        })}
      >
        {bulkOpen && selectedIds.length > 0 && (
          <ChunkBoundary
            onError={() => {
              setBulkOpen(false)
              showChunkError()
            }}
          >
            <BulkClassifyForm
              ids={selectedIds}
              income={
                selectedRows.length > 0 &&
                selectedRows.every((e) => e.amountMinor > 0)
              }
              onDone={(done) => {
                setBulkOpen(false)
                if (done) setSelected(null)
              }}
            />
          </ChunkBoundary>
        )}
      </ResponsiveDialog>
    </Section>
  )
}

/**
 * Isolated sticky day header: tracks the row under the pinned bar without
 * re-rendering Operations or any OperationRow on scroll.
 */
function StickyDayHeader({
  firstDay,
  rows,
  rowDays,
  virtual,
}: {
  firstDay: string
  rows: readonly OperationListRow[]
  rowDays: ReadonlySet<string>
  virtual: ReturnType<typeof useWindowList>["virtual"]
}) {
  const f = useFormat()
  const elRef = useRef<HTMLDivElement | null>(null)
  const pinnedBottom = useRef(100)
  const [scrolledDay, setScrolledDay] = useState<string | null>(null)

  useEffect(() => {
    const el = elRef.current
    if (!el) return
    const measure = () => {
      const top = Number.parseFloat(getComputedStyle(el).top) || 0
      pinnedBottom.current = top + el.offsetHeight
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    window.addEventListener("resize", measure, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [])

  const dayUnderHeader = useCallback(() => {
    const under = virtual.getVirtualItemForOffset(
      window.scrollY + pinnedBottom.current
    )
    for (let i = under?.index ?? 0; i >= 0; i--) {
      const row = rows[i]
      if (row && "day" in row) return row.day
      if (row && "entry" in row) return row.entry.occurredOn
    }
    return null
  }, [virtual, rows])

  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = 0
      const next = dayUnderHeader()
      setScrolledDay((prev) => (prev === next ? prev : next))
    })
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const next = dayUnderHeader()
        setScrolledDay((prev) => (prev === next ? prev : next))
      })
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(frame)
    }
  }, [dayUnderHeader])

  const topDay =
    scrolledDay && rowDays.has(scrolledDay) ? scrolledDay : firstDay

  return (
    <div
      ref={elRef}
      className="sticky top-[calc(var(--app-bar-height)+env(safe-area-inset-top))] z-20 border-b glass-bar py-1.5 text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase"
    >
      {f.dateSmart(topDay)}
    </div>
  )
}

type Lookups = ReturnType<typeof useLookups>

export const OperationRow = memo(function OperationRow({
  entry,
  split,
  lookups,
  account,
  category,
  onEdit,
  selected,
  returned,
  shareBill,
  payment,
  disabled,
}: {
  entry: Entry
  split?: Split
  lookups: Lookups
  account: MoneyAccount | undefined
  category: Category | undefined
  onEdit: (entry: Entry) => void
  selected: boolean | null
  /** Friends' shares that came back for this bill. */
  returned: number
  /** For a friend's share: the bill it pays part of. */
  shareBill: Operation["shareBill"]
  /** The subscription payment the line is linked to, if any. */
  payment: PaymentRefs[string] | undefined
  /** Safari 15.4 fallback for stale list rows where `inert` is unsupported. */
  disabled?: boolean
}) {
  const f = useFormat()
  const { t } = useI18n()
  const label = useCategoryLabel()
  const s = split ?? mainSplit(entry)
  const service = payment
    ? lookups.services.get(
        lookups.accounts.get(payment.accountId)?.serviceId ?? ""
      )
    : undefined
  const party = s?.partyId ? lookups.parties.get(s.partyId) : undefined
  const icon =
    (category?.key && CATEGORY_ICON[category.key]) ||
    (s && PURPOSE_ICON[s.purpose]) ||
    CircleDashedIcon
  const muted = s?.purpose === "transfer" || entry.state !== "posted"
  const unsorted = isUnsorted(entry)
  const tag =
    s?.purpose === "subscription"
      ? (service?.name ?? t("purpose.subscription"))
      : s?.purpose === "spend" ||
          s?.purpose === "fee" ||
          (s?.purpose === "income" && category)
        ? label(category)
        : t(`purpose.${s?.purpose ?? "spend"}` as MessageKey)
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onEdit(entry)}
      aria-pressed={selected ?? undefined}
      className={cn(
        "-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors outline-none hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40",
        muted && selected === null && "opacity-60",
        selected && "bg-brand/8"
      )}
    >
      {selected !== null && (
        <span
          className={cn(
            "flex size-4 shrink-0 items-center justify-center rounded border",
            selected
              ? "border-brand bg-brand text-brand-foreground"
              : "border-input"
          )}
        >
          {selected && <CheckIcon className="size-3" strokeWidth={3} />}
        </span>
      )}
      {service ? (
        <ServiceMark service={service} size="sm" />
      ) : (
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-[28%] bg-wash",
            unsorted && "border border-dashed border-warning/60 bg-transparent"
          )}
        >
          <CategoryGlyph icon={icon} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">
          {entry.title}
        </span>
        <span className="block truncate text-[12px] text-muted-foreground">
          <span className={cn(unsorted && "text-warning")}>
            {unsorted ? t("spending.uncategorized") : tag}
          </span>
          {s?.ruleId === "builtin-shared-bill" && (
            <>
              {" "}
              ·{" "}
              {shareBill
                ? t("spending.shareFor", {
                    name: shareBill.description,
                    date: f.dateSmart(shareBill.occurredOn),
                  })
                : t("spending.sharedBill")}
            </>
          )}
          {party && <> · {party.name}</>}
          {s?.reimburseById && (
            <span className="text-brand">
              {" "}
              ·{" "}
              {t("spending.paysBack", {
                name: lookups.parties.get(s.reimburseById)?.name ?? "?",
              })}
            </span>
          )}
          {account && <> · {account.name}</>}
          {entry.state === "pending" && <> · {t("spending.pending")}</>}
          {entry.state === "void" && <> · {t("spending.void")}</>}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <Money
          minor={entry.amountMinor}
          currency={entry.currency}
          className={cn(
            "block font-figure text-[13.5px]",
            entry.amountMinor > 0 &&
              s?.purpose !== "transfer" &&
              "text-positive"
          )}
        />
        {entry.merchantCurrency &&
          entry.merchantMinor !== null &&
          entry.merchantCurrency !== entry.currency && (
            <span className="block font-figure text-[11.5px] text-muted-foreground">
              {f.money(entry.merchantMinor, entry.merchantCurrency)}
            </span>
          )}
        {returned > 0 && (
          <span className="block text-[11.5px] text-muted-foreground">
            {t("spending.yourPart", {
              back: f.money(returned, entry.currency),
              part: f.money(
                Math.max(-entry.amountMinor - returned, 0),
                entry.currency
              ),
            })}
          </span>
        )}
      </span>
    </button>
  )
})
