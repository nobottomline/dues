import { Editable } from "@/components/app/editable"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleDashedIcon,
  FileUpIcon,
  PlusIcon,
  WalletIcon,
} from "lucide-react"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { toast } from "@/lib/toast"
import {
  hashKey,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query"
import { modalOpen } from "@/lib/dialogs"
import { addMonths, monthKey } from "@shared/dates"
import { Money } from "@/components/app/money"
import {
  ContentSkeleton,
  PageHeader,
  QueryError,
  Stat,
  StatRow,
} from "@/components/app/page"
import { ChunkBoundary } from "@/components/app/chunk-boundary"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { MatchReviewBanner } from "@/features/spending/match-review"
import { Segmented } from "@/components/app/segmented"
import { CurrencyPicker } from "@/components/app/currency-picker"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useI18n } from "@/i18n"
import { api, type SpendingRange, type SpendingView } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { currentWorkspace } from "@/lib/workspace"
import {
  catalogQuery,
  operationsQuery,
  spendingQuery,
  useBadges,
  useCanEdit,
  useCatalog,
  useSpending,
  useSpendingCatalogScoped,
  useWrite,
} from "@/lib/queries"
import {
  rememberSpendingCurrency,
  rememberedSpendingCurrency,
} from "@/lib/spending-currency"
import { type Filter, SpendSplit } from "@/features/spending/shared"
import { Budgets } from "@/features/budgets/budgets-block"
import {
  MonthChart,
  Categories,
  Recurring,
  IncomeSources,
} from "@/features/spending/charts"
import { lazyComponent } from "@/lib/lazy-component"
import { Operations } from "@/features/spending/operations"
import { oneStatement } from "@/features/spending/statement-files"
import { useWindowFileDrop } from "@/hooks/use-file-drop"
import { MonthReview } from "@/features/spending/month-review"

const AddEntryForm = lazyComponent(() =>
  import("@/features/spending/add-entry").then((m) => m.AddEntryForm)
)
const ImportFlow = lazyComponent(() =>
  import("@/features/spending/import-flow").then((m) => m.ImportFlow)
)

const EMPTY_STRINGS: string[] = []

export function SpendingPage() {
  const { t } = useI18n()
  const f = useFormat()
  const catalog = useCatalog()
  const settings = catalog.data?.settings
  const [month, setMonth] = useState<string | undefined>(undefined)
  // The currency looked at, remembered per workspace: another workspace
  // opened in this page starts from its own.
  const workspace = currentWorkspace()
  const [picked, setPicked] = useState(() => ({
    workspace,
    code: rememberedSpendingCurrency(),
  }))
  const remembered =
    picked.workspace === workspace ? picked.code : rememberedSpendingCurrency()
  const setCurrency = (code: string | undefined) => {
    rememberSpendingCurrency(code)
    setPicked({ workspace, code })
  }
  const [range, setRange] = useState<SpendingRange>("month")
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [prevWorkspace, setPrevWorkspace] = useState(workspace)
  if (prevWorkspace !== workspace) {
    setPrevWorkspace(workspace)
    setMonth(undefined)
    setRange("month")
    setSearch("")
    setFilter("all")
    setCategoryFilter(null)
  }
  const sp = useSpendingCatalogScoped()
  const badges = useBadges()
  const extras = useMemo(
    () => settings?.displayCurrencies ?? EMPTY_STRINGS,
    [settings?.displayCurrencies]
  )
  const accountCurrencies = useMemo(
    () => new Set((sp.data?.accounts ?? []).map((a) => a.currency)),
    [sp.data?.accounts]
  )
  // A currency remembered here that the workspace no longer offers (taken
  // off on another device) gives way to the default, and is forgotten.
  const withdrawn =
    !!remembered &&
    !!settings &&
    !!sp.data &&
    remembered !== settings.spendingCurrency &&
    remembered !== settings.reportingCurrency &&
    !extras.includes(remembered) &&
    !accountCurrencies.has(remembered)
  useEffect(() => {
    if (withdrawn) rememberSpendingCurrency(undefined)
  }, [withdrawn])
  const currency = withdrawn ? undefined : remembered
  const view = useSpending(month, currency, range)
  const [importing, setImporting] = useState(false)
  // A statement dropped on the page opens the import with it already read.
  const [dropped, setDropped] = useState<File | undefined>(undefined)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const showChunkError = () =>
    toast.error(t("common.error"), {
      action: {
        label: t("action.reloadPage"),
        onClick: () => window.location.reload(),
      },
    })
  const openAdd = () => {
    void AddEntryForm.preload().then(
      () => {
        if (alive.current) setAdding(true)
      },
      () => {
        if (alive.current) showChunkError()
      }
    )
  }
  const openImport = (file?: File) => {
    void ImportFlow.preload().then(
      () => {
        if (!alive.current) return
        setDropped(file)
        setImporting(true)
      },
      () => {
        if (alive.current) showChunkError()
      }
    )
  }
  const canEdit = useCanEdit()
  const loaded = !!view.data && !!sp.data
  // Once open, the dialog takes its own drops. It is only rendered with the
  // page's data, and never opened over another dialog or popover: until then
  // a drop is refused, though still kept from the browser.
  const draggingFile = useWindowFileDrop({
    enabled: canEdit && !importing,
    accepts: () => loaded && !modalOpen(),
    onDrop: (files) => {
      const file = oneStatement(files, t)
      if (file) openImport(file)
    },
  })
  // The period on screen, kept while the next one loads and if it fails,
  // with the workspace it was read from and the address it was read at:
  // addresses hold no workspace, and another workspace reads the same
  // ones, so its page must never stand on this one's figures.
  const [lastShown, setLastShown] = useState<{
    workspace: string | null
    key: QueryKey
    view: SpendingView
  } | null>(null)
  const client = useQueryClient()
  // Each change writes the whole list of added currencies, so the next one
  // must start from this one's answer even if reloading the catalog fails.
  const updateSettings = useWrite(api.updateSettings, {
    applied: (saved) =>
      client.setQueryData(catalogQuery.queryKey, (old) =>
        old ? { ...old, settings: saved } : old
      ),
  })
  // Loads a period's figures and first lines, so a step shows them at once:
  // before it is chosen (a press begun on its control), and as it is
  // chosen, beside the figures. Fresh data is not asked for again, and a
  // guess that fails is not retried, unlike the period being opened.
  const prefetchLines = useCallback(
    (
      to: {
        month?: string
        range: SpendingRange
        category?: string | null
      },
      guess = true
    ) => {
      void client.prefetchInfiniteQuery({
        ...operationsQuery({
          month: to.month,
          range: to.range,
          filter,
          category: to.category !== undefined ? to.category : categoryFilter,
          q: search,
        }),
        ...(guess ? { retry: false } : {}),
      })
    },
    [client, filter, categoryFilter, search]
  )
  const prefetch = useCallback(
    (
      to: { month?: string; range: SpendingRange },
      /** A guess at the next step, not the period being opened. */
      guess = true
    ) => {
      void client.prefetchQuery({
        ...spendingQuery(to.month, currency, to.range),
        ...(guess ? { retry: false } : {}),
      })
      prefetchLines(to, guess)
    },
    [client, currency, prefetchLines]
  )
  const settledView = view.data && !view.isPlaceholderData ? view.data : null
  // The page moves to a period when both its figures and its lines are
  // here, so one half is never shown under the heading of the other.
  // Whatever the lines are filtered or searched by, it is those lines the
  // figures wait for.
  const linesQuery = operationsQuery({
    month,
    range,
    filter,
    category: categoryFilter,
    q: search,
  })
  // What the page waits for is the list's own first page being here. Only
  // that is watched: the pages the list loads as it scrolls change nothing
  // here, so they do not draw the page (and its charts) again.
  const lines = useFirstPage(client, linesQuery.queryKey)
  // Ready means both halves: until then the period before stays whole.
  const ready = settledView && lines === "here" ? settledView : null
  // The lines of the period asked for failed to load (its figures came):
  // said like a failed period, with a retry, instead of waiting for ever.
  const linesFailed = !!settledView && lines === "failed"
  // Remembered as it arrives, the way React adjusts state while rendering:
  // the next render has it, and setting the same one again does nothing.
  if (ready && ready !== lastShown?.view)
    setLastShown({
      workspace: currentWorkspace(),
      key: spendingQuery(month, currency, range).queryKey,
      view: ready,
    })
  // The lines of the period being loaded, asked for beside its figures
  // (read by useSpending) so both are there when the page moves to it.
  useEffect(() => {
    prefetchLines({ month, range }, false)
    // prefetchLines closes over the same inputs; the period is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, range, filter, categoryFilter, search])
  // The month before is the likeliest next step: load it once this one
  // has settled.
  const before =
    settledView && range === "month" && settledView.range === "month"
      ? monthKey(addMonths(`${settledView.month}-01`, -1))
      : null
  const warmBefore =
    before && before >= settledView!.bounds.first ? before : null
  useEffect(() => {
    if (!warmBefore) return
    const timer = setTimeout(
      () =>
        prefetch({
          month:
            warmBefore === settledView?.bounds.current ? undefined : warmBefore,
          range,
        }),
      300
    )
    return () => clearTimeout(timer)
    // prefetch reads the same inputs; the month is what matters, not a
    // filter or search of the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warmBefore, range, currency])

  // The title stays put while the numbers load or fail to. A period that
  // fails to load, or whose lines are still coming, keeps the one on
  // screen; only having nothing to show is an error. Opening another
  // workspace shows its own loading, never this one's figures.
  const kept =
    lastShown?.workspace === currentWorkspace() &&
    client.getQueryData(lastShown.key)
      ? lastShown.view
      : undefined
  const shown =
    ready ?? (view.data || view.isError || linesFailed ? kept : undefined)
  const failed =
    ((view.isError || linesFailed) && !shown) || (sp.isError && !sp.data)
  // The ledger's own currencies, then those added to look at.
  const currencies = useMemo(
    () => [
      ...new Set(
        [
          settings?.spendingCurrency,
          settings?.reportingCurrency,
          ...accountCurrencies,
          ...extras,
        ].filter(Boolean) as string[]
      ),
    ],
    [
      settings?.spendingCurrency,
      settings?.reportingCurrency,
      accountCurrencies,
      extras,
    ]
  )
  const removableExtras = useMemo(
    () =>
      extras.filter(
        (c) =>
          c !== settings?.spendingCurrency &&
          c !== settings?.reportingCurrency &&
          !accountCurrencies.has(c)
      ),
    [
      extras,
      settings?.spendingCurrency,
      settings?.reportingCurrency,
      accountCurrencies,
    ]
  )
  const boundsCurrent = shown?.bounds.current
  const shownMonth = shown?.month
  const shownRange = shown?.range
  const shownPeriod = useMemo(
    () =>
      shownMonth && shownRange
        ? {
            month: shownMonth === boundsCurrent ? undefined : shownMonth,
            range: shownRange,
          }
        : null,
    [shownMonth, shownRange, boundsCurrent]
  )
  const handlePickMonth = useCallback(
    (m: string) => {
      const next = m === boundsCurrent ? undefined : m
      prefetchLines({ month: next, range: "month" }, false)
      setMonth(next)
      setRange("month")
    },
    [boundsCurrent, prefetchLines]
  )
  const handleSelectCategory = useCallback(
    (id: string) => setCategoryFilter((c) => (c === id ? null : id)),
    []
  )
  const handleClearCategory = useCallback(() => setCategoryFilter(null), [])
  const retry = () => {
    if (view.isError) void view.refetch()
    if (linesFailed) prefetchLines({ month, range }, false)
  }
  if (!shown || !shownPeriod || sp.isPending || failed)
    return (
      <div>
        <PageHeader
          title={t("nav.spending")}
          subtitle={t("spending.subtitle")}
        />
        {failed ? (
          <QueryError
            onRetry={() => {
              retry()
              if (sp.isError) void sp.refetch()
            }}
          />
        ) : (
          <ContentSkeleton />
        )}
      </div>
    )
  const data = shown
  const current = data.totals
  // Stepping stays within the months that have records (and the current
  // one): past them there are only zeros. A year step keeps the month of the
  // year, pulled in when that month falls outside.
  const { bounds } = data
  // The current month is always asked for without one, so it has a single
  // place in the cache however it was reached.
  const asked = (m: string) => (m === bounds.current ? undefined : m)
  // Steps go from the period asked for, so quick clicks keep moving while
  // the one before still loads.
  const requested = month ?? bounds.current
  const neighbour = (n: number) => {
    const to = monthKey(
      addMonths(`${requested}-01`, range === "year" ? n * 12 : n)
    )
    return asked(
      to < bounds.first ? bounds.first : to > bounds.last ? bounds.last : to
    )
  }
  const shift = (n: number) => {
    const next = neighbour(n)
    prefetchLines({ month: next, range, category: null }, false)
    setMonth(next)
    setCategoryFilter(null)
  }
  // While a new range loads the previous view stays up, and its period must
  // describe its numbers. Its arrows are disabled meanwhile, since a step
  // would use the new range.
  const unit = range === "year" ? 4 : 7
  const at = requested.slice(0, unit)
  const canStep = data.range === range
  const canPrev = canStep && at > bounds.first.slice(0, unit)
  const canNext = canStep && at < bounds.last.slice(0, unit)
  const isCurrent = at === bounds.current.slice(0, unit)
  const periodLabel =
    data.range === "month"
      ? f.monthYear(data.month)
      : data.range === "year"
        ? data.month.slice(0, 4)
        : f.monthSpan(data.from, monthKey(addMonths(data.to, -1)))
  // Figures nothing could be converted for are unknown, not zero.
  const known = (minor: number) => (data.noRates ? null : minor)
  const empty = (sp.data?.accounts.length ?? 0) === 0
  const toReview =
    (data as SpendingView & { toReview?: number }).toReview ??
    badges.data?.toReview ??
    0

  return (
    <div>
      <PageHeader
        title={t("nav.spending")}
        subtitle={t("spending.subtitle")}
        actions={
          <>
            <Segmented
              label={t("spending.rangeLabel")}
              value={range}
              onChange={(v: SpendingRange) => {
                prefetchLines({ month, range: v }, false)
                setRange(v)
              }}
              onIntent={(v: SpendingRange) => prefetch({ month, range: v })}
              options={[
                { value: "month", label: t("spending.range.month") },
                { value: "year", label: t("spending.range.year") },
                { value: "all", label: t("spending.range.all") },
              ]}
            />
            {(currencies.length > 1 || canEdit) && (
              <CurrencyPicker
                value={data.currency}
                available={currencies}
                extras={removableExtras}
                canEdit={canEdit}
                // Until the settings are here there is no list to add to.
                saving={updateSettings.isPending || !settings}
                onPick={setCurrency}
                onAdd={(code) =>
                  updateSettings.mutateAsync({
                    displayCurrencies: [...extras, code],
                  })
                }
                onRemove={(code) =>
                  updateSettings.mutate(
                    { displayCurrencies: extras.filter((c) => c !== code) },
                    {
                      // Still offered if the removal failed: kept until then.
                      onSuccess: () => {
                        if (code === data.currency) setCurrency(undefined)
                      },
                    }
                  )
                }
              />
            )}
            <Editable>
              <Button
                variant="outline"
                onClick={openAdd}
                onPointerEnter={() =>
                  void AddEntryForm.preload().catch(() => undefined)
                }
                onFocus={() =>
                  void AddEntryForm.preload().catch(() => undefined)
                }
              >
                <PlusIcon /> {t("spending.add")}
              </Button>
              <Button
                onClick={() => openImport()}
                onPointerEnter={() =>
                  void ImportFlow.preload().catch(() => undefined)
                }
                onFocus={() => void ImportFlow.preload().catch(() => undefined)}
              >
                <FileUpIcon /> {t("spending.import")}
              </Button>
            </Editable>
          </>
        }
      />

      {empty ? (
        <div className="border-y py-12 text-center">
          <WalletIcon className="mx-auto mb-3 size-6 text-muted-foreground" />
          <p className="mx-auto max-w-md text-[15px] font-medium">
            {t("spending.emptyTitle")}
          </p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
            {t("spending.emptyBody")}
          </p>
          <Editable>
            <Button className="mt-4" onClick={() => openImport()}>
              <FileUpIcon /> {t("spending.import")}
            </Button>
          </Editable>
        </div>
      ) : (
        <>
          {/* The period sits outside the header actions so switching range
              never changes their width: a narrower row would unwrap and move
              the range control from under the pointer. All time has nothing
              to step through, so it shows the months it covers. */}
          <div className="mb-3 flex h-8 items-center">
            {data.range === "all" ? (
              <span className="text-[13px] font-medium text-muted-foreground">
                {periodLabel}
              </span>
            ) : (
              <>
                <div className="flex items-center rounded-full border border-foreground/10 bg-card shadow-lift dark:bg-wash">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t(
                      data.range === "year"
                        ? "spending.prevYear"
                        : "spending.prevMonth"
                    )}
                    disabled={!canPrev}
                    onPointerEnter={() =>
                      prefetch({ month: neighbour(-1), range })
                    }
                    onFocus={() => prefetch({ month: neighbour(-1), range })}
                    onClick={() => shift(-1)}
                  >
                    <ChevronLeftIcon />
                  </Button>
                  <span className="min-w-36 px-2 text-center text-[13px] font-medium">
                    {periodLabel}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t(
                      data.range === "year"
                        ? "spending.nextYear"
                        : "spending.nextMonth"
                    )}
                    disabled={!canNext}
                    onPointerEnter={() =>
                      prefetch({ month: neighbour(1), range })
                    }
                    onFocus={() => prefetch({ month: neighbour(1), range })}
                    onClick={() => shift(1)}
                  >
                    <ChevronRightIcon />
                  </Button>
                </div>
                {/* To the right of the stepper, so showing it moves nothing. */}
                {!isCurrent && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-1 text-muted-foreground"
                    disabled={!canStep}
                    onClick={() => {
                      prefetchLines(
                        { month: undefined, range, category: null },
                        false
                      )
                      setMonth(undefined)
                      setCategoryFilter(null)
                    }}
                  >
                    {t("common.today")}
                  </Button>
                )}
              </>
            )}
          </div>
          <div className="flex flex-col gap-10">
            <div data-tour="spending-total" className="border-y py-5">
              <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
                {/* On a phone the total and its split are the tour's target:
                    the band itself runs to both edges of the screen. On a
                    screen too short or too narrow for the split, the total
                    on its own. */}
                <div data-tour="spending-total-figure">
                  <div data-tour="spending-total-amount" className="w-fit">
                    <div className="text-[13px] text-muted-foreground">
                      {t("spending.totalSpent")}
                    </div>
                    <Money
                      whole
                      minor={known(
                        current.everydayMinor + current.subscriptionsMinor
                      )}
                      currency={data.currency}
                      className="font-display text-[34px] leading-tight font-semibold tracking-[-0.03em] md:text-[40px]"
                    />
                  </div>
                  {/* Where the total goes: everyday versus subscriptions. */}
                  <SpendSplit
                    everyday={current.everydayMinor}
                    subscriptions={current.subscriptionsMinor}
                  />
                </div>
                <StatRow>
                  <Stat label={t("spending.everyday")}>
                    <Money
                      whole
                      minor={known(current.everydayMinor)}
                      currency={data.currency}
                    />
                  </Stat>
                  <Stat label={t("spending.subscriptions")}>
                    <Money
                      whole
                      minor={known(current.subscriptionsMinor)}
                      currency={data.currency}
                    />
                  </Stat>
                  <Stat label={t("spending.income")}>
                    <Money
                      whole
                      minor={known(current.incomeMinor)}
                      currency={data.currency}
                      className={data.noRates ? undefined : "text-positive"}
                    />
                  </Stat>
                  <Stat label={t("spending.net")} hint={t("spending.netHint")}>
                    <Money
                      whole
                      minor={known(
                        current.incomeMinor -
                          current.everydayMinor -
                          current.subscriptionsMinor
                      )}
                      currency={data.currency}
                      className={
                        data.noRates
                          ? undefined
                          : current.incomeMinor -
                                current.everydayMinor -
                                current.subscriptionsMinor >=
                              0
                            ? "text-positive"
                            : "text-negative"
                      }
                    />
                  </Stat>
                </StatRow>
              </div>
              {current.transfersMinor > 0 && (
                <p className="mt-4 text-[12px] text-muted-foreground">
                  {t("spending.transfersNote")}{" "}
                  <Money
                    whole
                    minor={current.transfersMinor}
                    currency={data.currency}
                  />
                </p>
              )}
            </div>

            {/* By the period on screen, not the one asked for: while the
                next range loads, the month shown keeps its budgets and
                review, and a year never shows them. */}
            {data.range === "month" && <Budgets view={data} />}
            {data.range === "month" && <MonthReview view={data} />}

            {(view.isError || linesFailed) && (
              <div className="-mt-4 flex items-center justify-between gap-3 rounded-lg border border-negative/25 bg-negative/6 px-3 py-2.5 text-[13px]">
                <span className="text-negative">{t("common.error")}</span>
                <Button variant="outline" size="sm" onClick={retry}>
                  {t("common.retry")}
                </Button>
              </div>
            )}
            {data.missingRates > 0 &&
              (data.ratesLoading ? (
                <p className="-mt-4 flex items-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] text-muted-foreground">
                  <Spinner className="size-3.5" />
                  {t("spending.ratesLoading", { currency: data.currency })}
                </p>
              ) : (
                <p className="-mt-4 rounded-lg border border-negative/25 bg-negative/6 px-3 py-2.5 text-[13px] text-negative">
                  {data.noRates
                    ? t("spending.noRates", { currency: data.currency })
                    : t("spending.missingRates", { count: data.missingRates })}
                </p>
              ))}
            <MatchReviewBanner toReview={toReview} />
            {data.unclassified > 0 && (
              <button
                type="button"
                onClick={() => setFilter("unsorted")}
                className="-mt-4 flex items-center gap-2 rounded-lg border border-warning/25 bg-warning/8 px-3 py-2.5 text-left text-[13px] transition-colors outline-none hover:bg-warning/12 focus-visible:ring-3 focus-visible:ring-ring/40"
              >
                <CircleDashedIcon className="size-4 text-warning" />
                {t("spending.needsReview", { count: data.unclassified })}
              </button>
            )}

            <MonthChart view={data} onPick={handlePickMonth} />

            <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="flex min-w-0 flex-col gap-10">
                <Categories
                  view={data}
                  selected={categoryFilter}
                  onSelect={handleSelectCategory}
                />
                <IncomeSources view={data} />
                <Recurring view={data} />
              </div>
              <div className="min-w-0">
                <Operations
                  key={workspace ?? ""}
                  period={shownPeriod}
                  onSearch={setSearch}
                  filter={filter}
                  onFilter={setFilter}
                  category={categoryFilter}
                  onClearCategory={handleClearCategory}
                />
              </div>
            </div>
          </div>
        </>
      )}
      <ResponsiveDialog
        open={adding}
        onOpenChange={setAdding}
        title={t("spending.add")}
      >
        {adding && (
          <ChunkBoundary
            onError={() => {
              setAdding(false)
              showChunkError()
            }}
          >
            <AddEntryForm onDone={() => setAdding(false)} />
          </ChunkBoundary>
        )}
      </ResponsiveDialog>
      <ResponsiveDialog
        open={importing}
        onOpenChange={setImporting}
        title={t("spending.import")}
        description={t("spending.importHint")}
      >
        {importing && (
          <ChunkBoundary
            onError={() => {
              setImporting(false)
              showChunkError()
            }}
          >
            <ImportFlow
              initialFile={dropped}
              onDone={() => setImporting(false)}
            />
          </ChunkBoundary>
        )}
      </ResponsiveDialog>
      {draggingFile && <DropOverlay />}
    </div>
  )
}

/**
 * Whether a list's first page is here, has failed with nothing to show,
 * or is still to come. Drawn again only when that answer changes.
 */
function useFirstPage(
  client: QueryClient,
  key: QueryKey
): "here" | "failed" | "waiting" {
  const hash = hashKey(key)
  const cache = client.getQueryCache()
  const subscribe = useCallback(
    (changed: () => void) =>
      cache.subscribe((event) => {
        if (event.query.queryHash === hash) changed()
      }),
    [cache, hash]
  )
  const read = useCallback(() => {
    const state = cache.get(hash)?.state
    if (state?.data !== undefined) return "here"
    return state?.status === "error" && state.fetchStatus === "idle"
      ? "failed"
      : "waiting"
  }, [cache, hash])
  return useSyncExternalStore(subscribe, read, read)
}

/** Shown over the page while a file is held over it. */
function DropOverlay() {
  const { t } = useI18n()
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-50 flex animate-in items-center justify-center bg-scrim p-6 duration-150 fade-in-0 motion-reduce:animate-none"
    >
      <div className="max-w-sm rounded-3xl glass-panel p-2">
        <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-brand/60 px-10 py-12 text-center">
          <FileUpIcon className="size-6 text-brand" />
          <p className="text-[15px] font-semibold tracking-[-0.01em]">
            {t("spending.dropToImport")}
          </p>
          <p className="text-[12px] text-muted-foreground">
            {t("spending.formats")}
          </p>
        </div>
      </div>
    </div>
  )
}
