import { Editable } from "@/components/app/editable"
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CalendarClockIcon,
  HandCoinsIcon,
  CheckIcon,
  ChevronDownIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  ReceiptTextIcon,
  SendIcon,
  Trash2Icon,
  UserRoundIcon,
} from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { Overview } from "@shared/analytics"
import { type Claim, type Party, type Payback } from "@shared/domain"
import { today } from "@shared/dates"
import { ChunkBoundary } from "@/components/app/chunk-boundary"
import { Money } from "@/components/app/money"
import { ContentSkeleton, QueryError, Stat } from "@/components/app/page"
import { ServiceMark } from "@/components/app/service-mark"
import {
  ListRow,
  ListRows,
  Meta,
  RowIcon,
} from "@/components/app/settings-list"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useWindowList } from "@/hooks/use-window-list"
import { useI18n } from "@/i18n"
import { api, type StatementLine } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { lazyComponent } from "@/lib/lazy-component"
import {
  useCanEdit,
  useLedgerSummary,
  useMoney,
  useRenewalPayers,
  useWrite,
} from "@/lib/queries"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import type { PaybackStart } from "@/features/money/payback-dialog"
import {
  type LineInfo,
  type Pending,
  type PendingRow,
  useLineInfo,
  usePendingRows,
} from "@/features/money/items"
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
import { linksKey } from "@/features/money/request-links"
import { documentFormat } from "@shared/claim-document"
import { useTourFocus } from "@/lib/tour-focus"

const PaybackDialog = lazyComponent(() =>
  import("@/features/money/payback-dialog").then((m) => m.PaybackDialog)
)
const PartyDialog = lazyComponent(() =>
  import("@/features/money/parties").then((m) => m.PartyDialog)
)
const RequestPanel = lazyComponent(() =>
  import("@/features/money/request-panel").then((m) => m.RequestPanel)
)

type UpcomingRenewal = Overview["upcoming"][number]

const EMPTY_CLAIMS: Claim[] = []
const EMPTY_PAYBACKS: Payback[] = []
const EMPTY_PENDING: Pending = []
const EMPTY_UPCOMING: UpcomingRenewal[] = []
const EMPTY_STATEMENT_LINES: Record<string, StatementLine> = {}
const VIRTUALIZE_PARTIES_AFTER = 15

export function Reimbursements() {
  const canEdit = useCanEdit()
  const { t } = useI18n()
  const money = useMoney()
  const ledger = useLedgerSummary()
  const payers = useRenewalPayers()
  const tour = useTourFocus()
  const [partyDialog, setPartyDialog] = useState<{
    open: boolean
    party?: Party
  }>({ open: false })
  const [partyDialogUsed, setPartyDialogUsed] = useState(false)
  const [paybackState, setPaybackState] = useState<{
    party: Party
    start: PaybackStart | null
  } | null>(null)
  const paybackOnSaved = useRef<(() => void) | undefined>(undefined)
  const [paybackDialogUsed, setPaybackDialogUsed] = useState(false)
  const [undo, setUndo] = useState<Payback | null>(null)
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
  const openPartyDialog = useCallback(
    (party?: Party) => {
      void PartyDialog.preload().then(
        () => {
          if (!alive.current) return
          setPartyDialogUsed(true)
          setPartyDialog({ open: true, party })
        },
        () => {
          if (alive.current) showChunkError()
        }
      )
    },
    [showChunkError]
  )
  const openPayback = useCallback(
    (party: Party, start: PaybackStart, onSaved?: () => void) => {
      void PaybackDialog.preload().then(
        () => {
          if (!alive.current) return
          paybackOnSaved.current = onSaved
          setPaybackDialogUsed(true)
          setPaybackState({ party, start })
        },
        () => {
          if (alive.current) showChunkError()
        }
      )
    },
    [showChunkError]
  )
  const statementLines = money.data?.statementLines ?? EMPTY_STATEMENT_LINES
  const lineInfo = useLineInfo(statementLines)
  const upcomingList = ledger.data?.overview.upcoming
  const grouped = useMemo(() => {
    const claimsByParty = new Map<string, Claim[]>()
    const paybacksByParty = new Map<string, Payback[]>()
    const pendingByParty = new Map<string, Pending>()
    const upcomingByParty = new Map<string, UpcomingRenewal[]>()
    const partyById = new Map<string, Party>()
    const owingIds = new Set<string>()
    const data = money.data
    if (data) {
      for (const c of data.claims) {
        let bucket = claimsByParty.get(c.partyId)
        if (!bucket) claimsByParty.set(c.partyId, (bucket = []))
        bucket.push(c)
        if (c.outstandingMinor > 0) owingIds.add(c.partyId)
      }
      for (const p of data.paybacks ?? EMPTY_PAYBACKS) {
        let bucket = paybacksByParty.get(p.partyId)
        if (!bucket) paybacksByParty.set(p.partyId, (bucket = []))
        bucket.push(p)
      }
      for (const r of data.toRequest) {
        let bucket = pendingByParty.get(r.partyId)
        if (!bucket) pendingByParty.set(r.partyId, (bucket = []))
        bucket.push(r)
        owingIds.add(r.partyId)
      }
    }
    for (const u of upcomingList ?? EMPTY_UPCOMING) {
      const partyId = payers(u)
      if (!partyId) continue
      let bucket = upcomingByParty.get(partyId)
      if (!bucket) upcomingByParty.set(partyId, (bucket = []))
      bucket.push(u)
    }
    const parties: Party[] = []
    const archived: Party[] = []
    for (const p of data?.parties ?? []) {
      partyById.set(p.id, p)
      // Archived payers stay visible while they still owe something; the rest
      // wait under Archived, where they can be restored.
      if (!p.archivedAt || owingIds.has(p.id)) parties.push(p)
      else archived.push(p)
    }
    return {
      claimsByParty,
      paybacksByParty,
      pendingByParty,
      upcomingByParty,
      partyById,
      parties,
      archived,
    }
  }, [money.data, upcomingList, payers])

  const tourPartyIndex = useMemo(() => {
    if (!tour.partyId) return null
    const idx = grouped.parties.findIndex((p) => p.id === tour.partyId)
    return idx >= 0 ? idx : null
  }, [grouped.parties, tour.partyId])

  const reportingCurrency = ledger.data?.reportingCurrency ?? "USD"
  const asOf = ledger.data?.asOf
  const paybackParty = paybackState
    ? (grouped.partyById.get(paybackState.party.id) ?? paybackState.party)
    : null
  const paybackClaims = paybackParty
    ? (grouped.claimsByParty.get(paybackParty.id) ?? EMPTY_CLAIMS)
    : EMPTY_CLAIMS
  const paybackPending = paybackParty
    ? (grouped.pendingByParty.get(paybackParty.id) ?? EMPTY_PENDING)
    : EMPTY_PENDING
  const paybackRows = usePendingRows(paybackPending)
  const paybackCurrency = paybackParty?.currency ?? reportingCurrency
  const ledgerCurrencies = ledger.data?.currencies
  const paybackCurrencies = useMemo(
    () => [
      ...new Set([
        paybackCurrency,
        reportingCurrency,
        ...paybackClaims.map((c) => c.currency),
        ...(ledgerCurrencies ?? []),
      ]),
    ],
    [paybackCurrency, reportingCurrency, paybackClaims, ledgerCurrencies]
  )
  const describeRow = useCallback(
    (r: PendingRow) =>
      lineInfo(r.paymentId, r.splitId, r.amountMinor, r.currency),
    [lineInfo]
  )
  const closePayback = useCallback(() => {
    paybackOnSaved.current = undefined
    setPaybackState((s) => (s ? { ...s, start: null } : null))
  }, [])
  const savedPayback = useCallback(() => {
    const fn = paybackOnSaved.current
    paybackOnSaved.current = undefined
    fn?.()
    setPaybackState((s) => (s ? { ...s, start: null } : null))
  }, [])
  const undoClaims = undo
    ? (grouped.claimsByParty.get(undo.partyId) ?? EMPTY_CLAIMS)
    : EMPTY_CLAIMS

  if (money.isPending) return <ContentSkeleton />
  if (money.isError) return <QueryError onRetry={() => money.refetch()} />
  const { parties, archived } = grouped

  return (
    <div className="flex flex-col gap-10">
      {parties.length === 0 ? (
        <div className="border-y py-10 text-center">
          <UserRoundIcon className="mx-auto mb-3 size-6 text-muted-foreground" />
          <p className="mx-auto max-w-md text-[14px] font-medium">
            {t("money.emptyTitle")}
          </p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
            {t("money.emptyBody")}
          </p>
          <Editable>
            <Button
              className="mt-4"
              onClick={() => openPartyDialog()}
              onPointerEnter={() =>
                void PartyDialog.preload().catch(() => undefined)
              }
              onFocus={() => void PartyDialog.preload().catch(() => undefined)}
            >
              <PlusIcon /> {t("money.addParty")}
            </Button>
          </Editable>
        </div>
      ) : parties.length > VIRTUALIZE_PARTIES_AFTER ? (
        <VirtualPartyList
          parties={parties}
          claimsByParty={grouped.claimsByParty}
          paybacksByParty={grouped.paybacksByParty}
          pendingByParty={grouped.pendingByParty}
          upcomingByParty={grouped.upcomingByParty}
          statementLines={statementLines}
          lineInfo={lineInfo}
          reportingCurrency={reportingCurrency}
          asOf={asOf}
          tourPartyId={tour.partyId}
          tourPartyIndex={tourPartyIndex}
          onEdit={openPartyDialog}
          onPayback={openPayback}
          onUndo={setUndo}
        />
      ) : (
        parties.map((party) => (
          <PartyBlock
            key={party.id}
            party={party}
            claims={grouped.claimsByParty.get(party.id) ?? EMPTY_CLAIMS}
            paybacks={grouped.paybacksByParty.get(party.id) ?? EMPTY_PAYBACKS}
            pending={grouped.pendingByParty.get(party.id) ?? EMPTY_PENDING}
            coming={grouped.upcomingByParty.get(party.id) ?? EMPTY_UPCOMING}
            statementLines={statementLines}
            lineInfo={lineInfo}
            reportingCurrency={reportingCurrency}
            asOf={asOf}
            tourTarget={tour.partyId === party.id}
            onEdit={openPartyDialog}
            onPayback={openPayback}
            onUndo={setUndo}
          />
        ))
      )}
      {parties.length > 0 && canEdit && (
        <div>
          <Button
            variant="outline"
            onClick={() => openPartyDialog()}
            onPointerEnter={() =>
              void PartyDialog.preload().catch(() => undefined)
            }
            onFocus={() => void PartyDialog.preload().catch(() => undefined)}
          >
            <PlusIcon /> {t("money.addParty")}
          </Button>
        </div>
      )}
      {archived.length > 0 && <ArchivedPayers parties={archived} />}
      {partyDialogUsed && (
        <ChunkBoundary
          onError={() => {
            setPartyDialog({ open: false })
            setPartyDialogUsed(false)
            showChunkError()
          }}
        >
          <PartyDialog
            open={partyDialog.open}
            party={partyDialog.party}
            onOpenChange={(open) => setPartyDialog((s) => ({ ...s, open }))}
          />
        </ChunkBoundary>
      )}
      {paybackDialogUsed && paybackParty && (
        <ChunkBoundary
          onError={() => {
            setPaybackState(null)
            setPaybackDialogUsed(false)
            showChunkError()
          }}
        >
          <PaybackDialog
            party={paybackParty}
            currency={paybackCurrency}
            currencies={paybackCurrencies}
            claims={paybackClaims}
            rows={paybackRows}
            describe={describeRow}
            start={paybackState?.start ?? null}
            onClose={closePayback}
            onSaved={savedPayback}
          />
        </ChunkBoundary>
      )}
      <UndoPaybackDialog
        payback={undo}
        claims={undoClaims}
        onClose={() => setUndo(null)}
      />
    </div>
  )
}

function VirtualPartyList({
  parties,
  claimsByParty,
  paybacksByParty,
  pendingByParty,
  upcomingByParty,
  statementLines,
  lineInfo,
  reportingCurrency,
  asOf,
  tourPartyId,
  tourPartyIndex,
  onEdit,
  onPayback,
  onUndo,
}: {
  parties: Party[]
  claimsByParty: Map<string, Claim[]>
  paybacksByParty: Map<string, Payback[]>
  pendingByParty: Map<string, Pending>
  upcomingByParty: Map<string, UpcomingRenewal[]>
  statementLines: Record<string, StatementLine>
  lineInfo: (
    paymentId: string | null,
    splitId: string | null,
    amountMinor: number | null,
    lineCurrency: string
  ) => LineInfo
  reportingCurrency: string
  asOf: string | undefined
  tourPartyId: string | null
  tourPartyIndex: number | null
  onEdit: (party: Party) => void
  onPayback: (party: Party, start: PaybackStart, onSaved?: () => void) => void
  onUndo: (payback: Payback) => void
}) {
  const estimateSize = useCallback(
    (i: number) => {
      const p = parties[i]
      const pendingCount = Math.min(pendingByParty.get(p.id)?.length ?? 0, 10)
      const claimCount = Math.min(claimsByParty.get(p.id)?.length ?? 0, 5)
      const hasUpcoming = (upcomingByParty.get(p.id)?.length ?? 0) > 0
      return (
        180 +
        (hasUpcoming ? 44 : 0) +
        (pendingCount > 0 ? pendingCount * 58 : 54) +
        (claimCount > 0 ? 44 + claimCount * 68 : 0) +
        (i < parties.length - 1 ? 40 : 0)
      )
    },
    [parties, pendingByParty, claimsByParty, upcomingByParty]
  )
  const getItemKey = useCallback((i: number) => parties[i].id, [parties])
  const { virtual, margin, ref } = useWindowList({
    count: parties.length,
    estimateSize,
    getItemKey,
    pin: tourPartyIndex,
    overscan: 3,
  })
  // Bring the tour's target payer into view once when the step arrives.
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (!tourPartyId) {
      opened.current = null
      return
    }
    if (tourPartyIndex == null || !margin) return
    if (opened.current === tourPartyId) return
    opened.current = tourPartyId
    virtual.scrollToIndex(tourPartyIndex, { align: "center" })
  }, [margin, tourPartyId, tourPartyIndex, virtual])

  return (
    <div
      ref={ref}
      className="relative"
      style={{ height: virtual.getTotalSize() }}
    >
      {virtual.getVirtualItems().map((row) => {
        const party = parties[row.index]
        return (
          <div
            key={row.key}
            data-index={row.index}
            ref={virtual.measureElement}
            className={cn(
              "absolute inset-x-0 top-0",
              row.index < parties.length - 1 && "pb-10"
            )}
            style={{ transform: `translateY(${row.start - margin}px)` }}
          >
            <PartyBlock
              party={party}
              claims={claimsByParty.get(party.id) ?? EMPTY_CLAIMS}
              paybacks={paybacksByParty.get(party.id) ?? EMPTY_PAYBACKS}
              pending={pendingByParty.get(party.id) ?? EMPTY_PENDING}
              coming={upcomingByParty.get(party.id) ?? EMPTY_UPCOMING}
              statementLines={statementLines}
              lineInfo={lineInfo}
              reportingCurrency={reportingCurrency}
              asOf={asOf}
              tourTarget={tourPartyId === party.id}
              onEdit={onEdit}
              onPayback={onPayback}
              onUndo={onUndo}
            />
          </div>
        )
      })}
    </div>
  )
}

/** Payers archived with nothing owed: out of the way, one click back. */
function ArchivedPayers({ parties }: { parties: Party[] }) {
  const { t } = useI18n()
  const canEdit = useCanEdit()
  const [open, setOpen] = useState(false)
  const reveal = useReveal(parties, { initial: 10, step: 20 })
  const restore = useWrite(
    (party: Party) => api.updateParty(party.id, { archived: false }),
    { success: (party) => t("money.partyRestored", { name: party.name }) }
  )
  return (
    <section>
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 gap-1.5 text-muted-foreground"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronDownIcon
          className={cn("transition-transform", open && "rotate-180")}
        />
        {t("money.archivedPayers", { count: parties.length })}
      </Button>
      {open && (
        <ListRows className="mt-2 animate-in duration-200 fade-in-0">
          {reveal.visible.map((party, i) => (
            <ListRow
              key={party.id}
              className={freshRow(reveal, i)}
              icon={
                <RowIcon className="opacity-60">
                  <UserRoundIcon strokeWidth={1.8} />
                </RowIcon>
              }
              title={
                <span className="truncate text-text-2" title={party.name}>
                  {party.name}
                </span>
              }
              trailing={
                canEdit && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={restore.isPending}
                    onClick={() => restore.mutate(party)}
                    aria-label={t("money.restorePayer", { name: party.name })}
                  >
                    <ArchiveRestoreIcon /> {t("action.unarchive")}
                  </Button>
                )
              }
            >
              {party.currency && <Meta>{party.currency}</Meta>}
            </ListRow>
          ))}
          <ShowMore reveal={reveal} />
        </ListRows>
      )}
    </section>
  )
}

export const PartyBlock = memo(function PartyBlock({
  party,
  claims,
  paybacks,
  pending,
  coming,
  statementLines,
  lineInfo,
  reportingCurrency,
  asOf,
  tourTarget,
  onEdit,
  onPayback,
  onUndo,
}: {
  party: Party
  claims: Claim[]
  paybacks: Payback[]
  pending: Pending
  coming: UpcomingRenewal[]
  statementLines: Record<string, StatementLine>
  lineInfo: (
    paymentId: string | null,
    splitId: string | null,
    amountMinor: number | null,
    lineCurrency: string
  ) => LineInfo
  reportingCurrency: string
  asOf: string | undefined
  tourTarget: boolean
  onEdit: (party: Party) => void
  onPayback: (party: Party, start: PaybackStart, onSaved?: () => void) => void
  onUndo: (payback: Payback) => void
}) {
  const canEdit = useCanEdit()
  const { t, locale } = useI18n()
  const f = useFormat()
  const currency = party.currency ?? reportingCurrency
  const rows = usePendingRows(pending)
  const pendingReveal = useReveal(rows, {
    initial: 10,
    step: 20,
    reset: party.id,
  })
  // Nothing is chosen until the owner picks: old charges often wait on purpose.
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const clearSelected = useCallback(() => setSelected(new Set()), [])
  // Rows that left the list (requested, paid) drop out of the choice.
  const selectable = useMemo(
    () => rows.filter((r) => r.amountMinor !== null),
    [rows]
  )
  const chosen = useMemo(
    () => selectable.filter((r) => selected.has(r.key)),
    [selectable, selected]
  )
  const allChosen = selectable.length > 0 && chosen.length === selectable.length
  const [openClaim, setOpenClaim] = useState<string | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const toggleClaim = (id: string) => {
    if (openClaim === id) {
      setOpenClaim(null)
      return
    }
    void RequestPanel.preload().then(
      () => {
        if (alive.current) setOpenClaim(id)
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
  const comingByCurrency = useMemo(() => {
    const map = new Map<string, number>()
    for (const u of coming)
      map.set(u.currency, (map.get(u.currency) ?? 0) + u.amountMinor)
    return map
  }, [coming])

  const chosenTotal = useMemo(
    () => chosen.reduce((sum, r) => sum + (r.amountMinor ?? 0), 0),
    [chosen]
  )
  // Requests keep their own currency even if the payer's default changes.
  const { owedByCurrency, hasOutstanding, orderedClaims } = useMemo(() => {
    const owed = new Map<string, number>()
    const openList: Claim[] = []
    const closedList: Claim[] = []
    let outstanding = false
    for (const c of claims) {
      if (c.outstandingMinor > 0) {
        outstanding = true
        owed.set(c.currency, (owed.get(c.currency) ?? 0) + c.outstandingMinor)
      }
      if (c.status !== "settled") openList.push(c)
      else closedList.push(c)
    }
    if (owed.size === 0) owed.set(currency, 0)
    return {
      owedByCurrency: owed,
      hasOutstanding: outstanding,
      orderedClaims: [...openList, ...closedList],
    }
  }, [claims, currency])
  const unclaimed = useMemo(
    () => pending.reduce((sum, p) => sum + (p.amountMinor ?? 0), 0),
    [pending]
  )
  // Open requests come first; long lists fold behind "Show more".
  const requests = useReveal(orderedClaims, {
    initial: 5,
    step: 10,
    reset: party.id,
  })
  const paybackOf = useMemo(
    () => new Map(paybacks.map((p) => [p.id, p])),
    [paybacks]
  )
  const docFmt = documentFormat(locale)

  const request = useWrite(
    async () => {
      const keys = chosen.flatMap((r) => r.keys)
      const [claim] = await Promise.all([
        api.createClaim({
          partyId: party.id,
          paymentIds: keys
            .filter((k) => k.startsWith("p:"))
            .map((k) => k.slice(2)),
          splitIds: keys
            .filter((k) => k.startsWith("s:"))
            .map((k) => k.slice(2)),
          currency,
          requestedOn: asOf ?? today(),
        }),
        RequestPanel.preload().catch(() => undefined),
      ])
      setSelected(new Set())
      setOpenClaim(claim.id)
      return claim
    },
    { success: t("money.requested") }
  )
  const removeClaim = useWrite((id: string) => api.deleteClaim(id), {
    success: t("form.saved"),
  })
  const removeParty = useWrite(() => api.deleteParty(party.id), {
    success: t("form.saved"),
  })
  const archiveParty = useWrite(
    () => api.updateParty(party.id, { archived: !party.archivedAt }),
    {
      success: (saved) =>
        saved.archivedAt
          ? t("money.partyArchivedDone", { name: saved.name })
          : t("money.partyRestored", { name: saved.name }),
    }
  )

  return (
    <section className="@container fold-hold *:fold-hold-content">
      {/* By the block's own width. Narrow: name and menu on top, then the
          figures side by side when both fit whole (else one under the
          other) and the action full width. Medium: figures
          in one row under the name. Wide: everything in one row. */}
      <div
        data-tour={tourTarget ? "money-owed" : undefined}
        className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-4 @3xl:flex-nowrap"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3 @3xl:min-w-44">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-wash">
            <UserRoundIcon className="size-[18px] text-brand" />
          </span>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h2
                className="truncate text-[17px] font-semibold tracking-[-0.02em]"
                title={party.name}
              >
                {party.name}
              </h2>
              {party.archivedAt && (
                <span className="shrink-0 rounded-full border border-transparent bg-wash px-2 py-px text-[11.5px] font-normal text-muted-foreground">
                  {t("money.partyArchivedBadge")}
                </span>
              )}
            </div>
            <p className="truncate text-[12.5px] text-muted-foreground">
              {t("money.partyHint", { currency })}
            </p>
          </div>
        </div>
        <div className="order-last flex w-full min-w-0 flex-wrap items-start gap-x-4 gap-y-3 @lg:items-end @lg:gap-x-6 @3xl:order-none @3xl:w-auto @3xl:items-center">
          {/* Marked on its own where the tour has room for one figure and
              this payer's money is already requested. */}
          <div
            data-tour={tourTarget ? "money-owed-amount" : undefined}
            className="min-w-0 grow @lg:grow-0"
          >
            <Stat label={t("money.owed")} wrap>
              {/* Each currency wraps whole; a lone huge sum is cut, not spilled. */}
              {[...owedByCurrency].map(([cur, amount], i) => (
                <Fragment key={cur}>
                  {i > 0 && " "}
                  <span className="inline-block max-w-full truncate align-bottom">
                    {i > 0 && "+ "}
                    <Money whole minor={amount} currency={cur} />
                  </span>
                </Fragment>
              ))}
            </Stat>
          </div>
          {/* And this one where there is something still to request. */}
          <div
            data-tour={tourTarget ? "money-to-request" : undefined}
            className="min-w-0 grow @lg:grow-0"
          >
            <Stat label={t("money.toRequest")}>
              <Money
                whole
                minor={unclaimed}
                currency={currency}
                className={unclaimed > 0 ? "text-warning" : undefined}
              />
            </Stat>
          </div>
          {canEdit && (unclaimed > 0 || hasOutstanding) && (
            <Button
              size="sm"
              className="h-9 w-full @lg:ml-auto @lg:w-auto @3xl:h-7"
              onPointerEnter={() =>
                void PaybackDialog.preload().catch(() => undefined)
              }
              onFocus={() =>
                void PaybackDialog.preload().catch(() => undefined)
              }
              onClick={() =>
                onPayback(party, { from: "header" }, clearSelected)
              }
            >
              <HandCoinsIcon /> {t("money.gotPayback")}
            </Button>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("action.edit")}
                className={cn(
                  "size-9 shrink-0 @3xl:size-7",
                  !canEdit && "hidden"
                )}
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onPointerEnter={() =>
                void PartyDialog.preload().catch(() => undefined)
              }
              onFocus={() => void PartyDialog.preload().catch(() => undefined)}
              onClick={() => onEdit(party)}
            >
              <PencilIcon /> {t("action.edit")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={archiveParty.isPending || removeParty.isPending}
              onClick={() => archiveParty.mutate(undefined)}
            >
              {party.archivedAt ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              {party.archivedAt ? t("action.unarchive") : t("action.archive")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={archiveParty.isPending || removeParty.isPending}
              onClick={() => removeParty.mutate(undefined)}
            >
              <Trash2Icon /> {t("action.delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {coming.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 border-y py-2.5 text-[12.5px] text-muted-foreground">
          <CalendarClockIcon className="size-3.5" />
          {t("money.comingRenewals", {
            count: coming.length,
            date: f.dateSmart(coming[0].dueOn),
          })}
          <span className="font-figure text-foreground">
            +
            {[...comingByCurrency].map(([cur, amount], i) => (
              <span key={cur}>
                {i > 0 && " + "}
                <Money whole minor={amount} currency={cur} />
              </span>
            ))}
          </span>
        </p>
      )}

      {/* Charges not requested yet. */}
      <div className="mt-4">
        <div className="mb-1 flex min-h-8 flex-wrap items-center justify-between gap-2">
          <label
            className={cn(
              "flex items-center gap-3 text-[13px] font-semibold",
              canEdit && selectable.length > 0 && "cursor-pointer"
            )}
          >
            {canEdit && selectable.length > 0 && (
              <Checkbox
                aria-label={t("money.chooseAll")}
                checked={allChosen}
                indeterminate={chosen.length > 0 && !allChosen}
                onCheckedChange={() =>
                  setSelected(
                    allChosen
                      ? new Set()
                      : new Set(selectable.map((r) => r.key))
                  )
                }
              />
            )}
            {t("money.toRequest")}
          </label>
          {canEdit && chosen.length > 0 && (
            <div className="grid w-full gap-2 @lg:flex @lg:w-auto @lg:flex-wrap @lg:items-center">
              <Button
                size="sm"
                variant="outline"
                className="h-9 @3xl:h-7"
                onPointerEnter={() =>
                  void PaybackDialog.preload().catch(() => undefined)
                }
                onFocus={() =>
                  void PaybackDialog.preload().catch(() => undefined)
                }
                onClick={() =>
                  onPayback(
                    party,
                    {
                      from: "rows",
                      keys: chosen.map((r) => r.key),
                    },
                    clearSelected
                  )
                }
              >
                <HandCoinsIcon /> {t("money.alreadyPaid")}
              </Button>
              <Button
                size="sm"
                className="h-9 @3xl:h-7"
                onClick={() => request.mutate(undefined)}
                disabled={request.isPending}
              >
                <SendIcon />
                {t("money.requestCount", { count: chosen.length })} ·{" "}
                <Money whole minor={chosenTotal} currency={currency} />
              </Button>
            </div>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="border-y py-4 text-[13px] text-muted-foreground">
            {t("money.nothingToRequest")}
          </p>
        ) : (
          <ul className="divide-y border-y">
            {pendingReveal.visible.map((r, i) => {
              const line = lineInfo(
                r.paymentId,
                r.splitId,
                r.amountMinor,
                r.currency
              )
              const blocked = r.amountMinor === null
              return (
                <li key={r.key} className={freshRow(pendingReveal, i)}>
                  <label
                    className={cn(
                      "flex items-center gap-3 py-2.5",
                      canEdit && !blocked && "cursor-pointer"
                    )}
                  >
                    <Checkbox
                      className={cn(!canEdit && "hidden")}
                      checked={selected.has(r.key) && !blocked}
                      disabled={blocked}
                      onCheckedChange={(v) => {
                        const next = new Set(selected)
                        if (v) next.add(r.key)
                        else next.delete(r.key)
                        setSelected(next)
                      }}
                    />
                    {line.service ? (
                      <ServiceMark
                        service={line.service}
                        name={line.service.name}
                        size="sm"
                      />
                    ) : (
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-[28%] bg-wash">
                        <ReceiptTextIcon className="size-3.5 text-muted-foreground" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">
                        {line.title}{" "}
                        {line.plan && (
                          <span className="font-normal text-muted-foreground">
                            {line.plan}
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-[12px] text-muted-foreground">
                        {[
                          line.date ? f.dateSmart(line.date) : null,
                          r.refunds > 0
                            ? t("money.withRefunds", { count: r.refunds })
                            : line.account,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="text-right">
                      {blocked ? (
                        <span className="text-[12px] text-muted-foreground">
                          {t("money.noRate")}
                        </span>
                      ) : (
                        <Money
                          minor={r.amountMinor}
                          currency={r.currency}
                          className="font-figure text-[13px]"
                        />
                      )}
                      {line.original && r.refunds === 0 && (
                        <span className="block font-figure text-[11.5px] text-muted-foreground">
                          <Money
                            minor={line.original.amountMinor}
                            currency={line.original.currency}
                          />
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              )
            })}
            <ShowMore reveal={pendingReveal} flush />
          </ul>
        )}
      </div>

      {/* Requests. */}
      {orderedClaims.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-1 text-[13px] font-semibold">
            {t("money.requests")}
          </h3>
          <ul className="divide-y border-y">
            {requests.visible.map((claim, i) => {
              const expanded = openClaim === claim.id
              const share =
                claim.totalMinor > 0
                  ? claim.receivedMinor / claim.totalMinor
                  : 0
              return (
                <li key={claim.id} className={freshRow(requests, i)}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    className={cn(
                      "flex w-full items-center gap-3 py-3 text-left",
                      claim.status === "settled" && !expanded && "opacity-70"
                    )}
                    onPointerEnter={() =>
                      void RequestPanel.preload().catch(() => undefined)
                    }
                    onFocus={() =>
                      void RequestPanel.preload().catch(() => undefined)
                    }
                    onClick={() => toggleClaim(claim.id)}
                  >
                    <ChevronDownIcon
                      className={cn(
                        "size-4 shrink-0 text-muted-foreground transition-transform",
                        expanded && "rotate-180"
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-medium">
                        {t("money.requestOf", {
                          date: f.date(claim.requestedOn),
                        })}
                        <span className="block text-[12px] font-normal text-muted-foreground @lg:ml-2 @lg:inline @lg:text-[13.5px]">
                          {docFmt.number(claim.number)} ·{" "}
                          {t("money.items", { count: claim.lines.length })}
                        </span>
                      </span>
                      <span className="mt-1.5 block h-1 max-w-56 overflow-hidden rounded-full bg-wash-strong">
                        <span
                          className={cn(
                            "block h-full rounded-full",
                            claim.status === "settled"
                              ? "bg-positive"
                              : "bg-brand"
                          )}
                          style={{ width: `${Math.round(share * 100)}%` }}
                        />
                      </span>
                    </span>
                    <span className="text-right">
                      <Money
                        minor={claim.totalMinor}
                        currency={claim.currency}
                        className="font-figure text-[13px]"
                      />
                      <span
                        className={cn(
                          "block text-[11.5px]",
                          claim.status === "settled"
                            ? "text-positive"
                            : "text-muted-foreground"
                        )}
                      >
                        {claim.status === "settled" ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckIcon className="size-3" />{" "}
                            {t("money.settled")}
                          </span>
                        ) : (
                          <>
                            {t("money.outstanding")}{" "}
                            <Money
                              minor={claim.outstandingMinor}
                              currency={claim.currency}
                            />
                          </>
                        )}
                      </span>
                    </span>
                  </button>
                  {expanded && (
                    <ChunkBoundary
                      onError={() => {
                        setOpenClaim(null)
                        toast.error(t("common.error"), {
                          action: {
                            label: t("action.reloadPage"),
                            onClick: () => window.location.reload(),
                          },
                        })
                      }}
                    >
                      <RequestPanel
                        claim={claim}
                        party={party}
                        lineInfo={lineInfo}
                        statementLines={statementLines}
                        paybacks={paybackOf}
                        onReceived={() =>
                          onPayback(
                            party,
                            { from: "claim", claimId: claim.id },
                            clearSelected
                          )
                        }
                        onUndo={onUndo}
                        onDelete={() => removeClaim.mutate(claim.id)}
                      />
                    </ChunkBoundary>
                  )}
                </li>
              )
            })}
            <ShowMore reveal={requests} flush />
          </ul>
        </div>
      )}
    </section>
  )
})

/** Confirms undoing a payback: every request it paid, and the one it made. */
function UndoPaybackDialog({
  payback,
  claims,
  onClose,
}: {
  payback: Payback | null
  claims: Claim[]
  onClose: () => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const remove = useWrite(
    async (undo: { id: string; made: string | null }) => ({
      ...(await api.deletePayback(undo.id)),
      made: undo.made,
    }),
    {
      // The server keeps a request someone shared or paid meanwhile.
      success: (r) =>
        r.made && !r.removedClaimId
          ? t("money.paybackUndoneKept")
          : t("money.paybackUndone"),
    }
  )
  const claimsById = useMemo(
    () => new Map(claims.map((c) => [c.id, c])),
    [claims]
  )
  // The request it made goes too when nothing else was received for it
  // and no live link shows it to the payer.
  const made = useMemo(() => {
    if (!payback?.createdClaimId) return undefined
    const claim = claimsById.get(payback.createdClaimId)
    return claim && claim.settlements.every((s) => s.paybackId === payback.id)
      ? claim
      : undefined
  }, [payback, claimsById])
  const links = useQuery({
    queryKey: linksKey(made?.id ?? ""),
    queryFn: () => api.claimShares(made!.id),
    enabled: made !== undefined,
    staleTime: 0,
    refetchOnMount: "always",
  })
  const shown = (links.data ?? []).some((l) => l.live)
  return (
    <AlertDialog open={payback !== null} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("money.undoPayback")}</AlertDialogTitle>
          <AlertDialogDescription>
            {payback &&
              t("money.undoPaybackBody", {
                amount: f.money(payback.amountMinor, payback.currency),
                date: f.date(payback.receivedOn),
              })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {payback && (
          <ul className="divide-y border-y text-[13px]">
            {payback.allocations.map((a) => {
              const claim = claimsById.get(a.claimId)
              return (
                <li
                  key={a.settlementId}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <span>
                    {claim
                      ? t("money.requestOf", {
                          date: f.date(claim.requestedOn),
                        })
                      : "?"}
                  </span>
                  <Money
                    minor={a.amountMinor}
                    currency={claim?.currency ?? payback.currency}
                    className="font-figure"
                  />
                </li>
              )
            })}
          </ul>
        )}
        {payback && payback.leftoverMinor > 0 && (
          <p className="text-[12.5px] text-muted-foreground">
            {t("money.undoKept", {
              amount: f.money(payback.leftoverMinor, payback.currency),
            })}
          </p>
        )}
        {made && links.isSuccess && links.fetchStatus === "idle" && (
          <p className="text-[12.5px] text-muted-foreground">
            {t(shown ? "money.undoKeepsShared" : "money.undoRemovesRequest", {
              date: f.date(made.requestedOn),
            })}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={async () => {
              if (!payback || remove.isPending) return
              // The write refreshes the request's links with the rest of
              // "money"; a failure is already said by useWrite.
              try {
                await remove.mutateAsync({
                  id: payback.id,
                  made: payback.createdClaimId,
                })
              } catch {
                return
              }
              onClose()
            }}
          >
            {t("money.undo")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
