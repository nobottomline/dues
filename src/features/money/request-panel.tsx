import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  HistoryIcon,
  LinkIcon,
  MoreHorizontalIcon,
  ReceiptTextIcon,
  SendIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { toast } from "@/lib/toast"
import { documentFormat } from "@shared/claim-document"
import type { Claim, Party, Payback } from "@shared/domain"
import { useCopyText } from "@/components/app/copy-button"
import { Money } from "@/components/app/money"
import { ServiceMark } from "@/components/app/service-mark"
import { ShowMore, useReveal } from "@/components/app/show-more"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { CATEGORY_ICON } from "@/features/spending/shared"
import { useI18n } from "@/i18n"
import { api, type StatementLine } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { useCanEdit, useSpendingCatalogScoped } from "@/lib/queries"
import { cn } from "@/lib/utils"
import type { LineInfo } from "@/features/money/items"
import {
  ActivityDialog,
  activityQuery,
  useActivitySummary,
} from "@/features/money/request-activity"
import { useLinkToken, useRequestLinks } from "@/features/money/request-links"
import {
  claimDocumentQuery,
  SendRequestDialog,
  usePartyLocale,
} from "@/features/money/send-request"

/**
 * An open request, unfolded: what it asks for, what came back, whether the
 * payer has looked, and the two things to do next (record money, send it).
 */
export function RequestPanel({
  claim,
  party,
  lineInfo,
  statementLines,
  paybacks,
  onReceived,
  onUndo,
  onDelete,
}: {
  claim: Claim
  party: Party
  lineInfo: (
    paymentId: string | null,
    splitId: string | null,
    amountMinor: number | null,
    currency: string
  ) => LineInfo
  statementLines: Record<string, StatementLine>
  paybacks: Map<string, Payback>
  onReceived: () => void
  onUndo: (payback: Payback) => void
  onDelete: () => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const canEdit = useCanEdit()
  const lang = usePartyLocale(party)
  const [sending, setSending] = useState(false)
  const [history, setHistory] = useState(false)
  const links = useRequestLinks(claim.id)
  // Editors see the live link's address: read while the panel is open.
  const link = useLinkToken(claim.id, links.live, canEdit)
  const copy = useCopyText()
  const summary = useActivitySummary()
  const settled = claim.status === "settled"
  const spendingCatalog = useSpendingCatalogScoped()
  const categoryKeyById = useMemo(() => {
    const map = new Map<string, string | null>()
    for (const c of spendingCatalog.data?.categories ?? []) map.set(c.id, c.key)
    return map
  }, [spendingCatalog.data?.categories])
  // A long request opens on its first lines; the rest are one tap away.
  const lines = useReveal(claim.lines, { initial: 8, reset: claim.id })
  const settlements = useReveal(claim.settlements, {
    initial: 10,
    step: 20,
    reset: claim.id,
  })
  // Who opened a link is for the people who send requests.
  const everShared = canEdit && links.all.length > 0
  const docFmt = documentFormat(lang)
  const name = `${docFmt.copy.title} ${docFmt.number(claim.number)}`
  // Opens, when, PDFs: in full where there is room, the count on a phone.
  const activity =
    links.live || links.legacy.length > 0
      ? summary(links)
      : t(
          links.all.every((l) => l.revokedAt)
            ? "request.linkOff"
            : "request.linkEnded",
          { summary: summary(links) }
        )
  // Keep what Send and Link activity show loaded while the panel is open:
  // both dialogs open at their final size, and a payback recorded here
  // refreshes the document before Send can copy it.
  useQuery(claimDocumentQuery(claim.id))
  useQuery({ ...activityQuery(claim.id), enabled: everShared })

  return (
    <div className="mb-4 overflow-hidden rounded-2xl card-surface @lg:ml-7">
      <ul className="divide-y px-4">
        {lines.visible.map((l) => {
          const categoryId = l.splitId
            ? (statementLines[l.splitId]?.categoryId ?? null)
            : null
          return (
            <RequestLine
              key={l.splitId ?? l.paymentId}
              line={lineInfo(
                l.paymentId,
                l.splitId,
                l.amountMinor,
                claim.currency
              )}
              categoryKey={
                categoryId ? (categoryKeyById.get(categoryId) ?? null) : null
              }
              amountMinor={l.amountMinor}
              currency={claim.currency}
            />
          )
        })}
        <ShowMore reveal={lines} flush />
      </ul>

      {/* What it adds up to, what came back, what is left: an invoice's
          summary on the panel's own surface, its amounts in the same column
          as the lines above. */}
      <div className="border-t px-4 py-3 text-[13px]">
        <div className="ml-auto flex w-full flex-col @lg:max-w-md">
          <div className="flex items-center justify-between gap-3 py-0.5">
            <span className="text-muted-foreground">
              {t("money.shareTotal")}
            </span>
            <Money
              minor={claim.totalMinor}
              currency={claim.currency}
              className="font-figure"
            />
          </div>
          {settlements.visible.map((s) => {
            const payback = paybacks.get(s.paybackId)
            return (
              <div
                key={s.id}
                className="group flex items-center justify-between gap-3 py-0.5"
              >
                <span className="flex min-w-0 items-center gap-1.5 text-positive">
                  <CheckIcon className="size-3.5 shrink-0" />
                  <span className="truncate">
                    {t("money.receivedOn", { date: f.date(s.receivedOn) })}
                    {s.note ? ` · ${s.note}` : ""}
                    {payback &&
                      (payback.allocations.length > 1 ||
                        payback.leftoverMinor > 0 ||
                        payback.currency !== claim.currency) && (
                        <span className="text-muted-foreground">
                          {" "}
                          ·{" "}
                          {t("money.partOf", {
                            amount: f.money(
                              payback.amountMinor,
                              payback.currency
                            ),
                          })}
                        </span>
                      )}
                  </span>
                </span>
                {/* Undo sits before the amount, so every amount ends on the
                  same edge as the lines'. */}
                <span className="flex shrink-0 items-center gap-1.5">
                  {canEdit && payback && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t("money.undoPayback")}
                      title={t("money.undoPayback")}
                      className="text-muted-foreground"
                      onClick={() => onUndo(payback)}
                    >
                      <Undo2Icon />
                    </Button>
                  )}
                  <span className="font-figure text-positive">
                    −
                    <Money minor={s.amountMinor} currency={claim.currency} />
                  </span>
                </span>
              </div>
            )
          })}
          <ShowMore reveal={settlements} as="div" flush />
          <div className="mt-1.5 flex items-center justify-between gap-3 border-t pt-2 font-medium">
            {settled ? (
              <span className="flex items-center gap-1.5 text-positive">
                <CheckIcon className="size-3.5" /> {t("money.settled")}
              </span>
            ) : (
              <span>{t("request.stillToPay")}</span>
            )}
            <Money
              minor={settled ? claim.receivedMinor : claim.outstandingMinor}
              currency={claim.currency}
              className={cn("font-figure", settled && "text-positive")}
            />
          </div>
        </div>
      </div>

      {/* What to do next, and whether the payer has looked. */}
      {/* One row where there is room; on a phone the main action takes the
          first row whole, so no label is ever squeezed. */}
      <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
        {canEdit && !settled && (
          <Button
            size="sm"
            className="h-9 w-full @lg:h-7 @lg:w-auto"
            onClick={onReceived}
          >
            <CheckIcon /> {t("money.markReceived")}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="h-9 flex-1 @lg:h-7 @lg:flex-none"
          onClick={() => setSending(true)}
        >
          <SendIcon /> {t("request.send")}
        </Button>
        {everShared && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${t("request.activityTitle")}: ${activity}`}
            className="h-9 min-w-0 px-2 font-normal text-muted-foreground @lg:ml-auto @lg:h-7"
            onClick={() => setHistory(true)}
          >
            <EyeIcon className={cn(links.opens > 0 && "text-brand")} />
            <span className="hidden truncate @lg:inline">{activity}</span>
            {links.opens > 0 && (
              <span className="font-figure @lg:hidden">{links.opens}</span>
            )}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("request.more")}
                className={cn(
                  "size-9 @lg:size-7",
                  !everShared && "@lg:ml-auto"
                )}
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuItem
              render={
                <a
                  href={api.claimPdfUrl(claim.id, lang)}
                  download={`${name}.pdf`}
                />
              }
            >
              <DownloadIcon /> {t("request.downloadPdf")}
            </DropdownMenuItem>
            {canEdit && (
              <DropdownMenuItem
                onClick={async () => {
                  if (await copy(link.ensure(), { now: link.url }))
                    toast.success(t("request.linkCopied"))
                }}
              >
                {links.live ? <CopyIcon /> : <LinkIcon />}
                {links.live ? t("request.copyLink") : t("request.createLink")}
              </DropdownMenuItem>
            )}
            {everShared && (
              <DropdownMenuItem onClick={() => setHistory(true)}>
                <HistoryIcon /> {t("request.activityTitle")}
              </DropdownMenuItem>
            )}
            {canEdit && links.live && (
              <DropdownMenuItem
                onClick={() =>
                  link.revoke.mutate(links.live!.id, {
                    onSuccess: () => toast.success(t("request.linkRevoked")),
                  })
                }
              >
                <LinkIcon /> {t("request.revokeLink")}
              </DropdownMenuItem>
            )}
            {canEdit && claim.settlements.length === 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={onDelete}>
                  <Trash2Icon /> {t("request.delete")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <SendRequestDialog
        claim={claim}
        party={party}
        open={sending}
        onOpenChange={setSending}
      />
      <ActivityDialog
        claimId={claim.id}
        title={`${party.name} · ${name}`}
        links={links.all}
        open={history}
        onOpenChange={setHistory}
      />
    </div>
  )
}

function RequestLine({
  line,
  categoryKey,
  amountMinor,
  currency,
}: {
  line: LineInfo
  categoryKey: string | null
  amountMinor: number
  currency: string
}) {
  const f = useFormat()
  const Glyph = (categoryKey && CATEGORY_ICON[categoryKey]) || ReceiptTextIcon
  return (
    <li className="flex items-center gap-3 py-2.5">
      {line.service ? (
        <ServiceMark
          service={line.service}
          name={line.service.name}
          size="sm"
        />
      ) : (
        <span className="flex size-6 shrink-0 items-center justify-center rounded-[28%] bg-wash">
          <Glyph className="size-3.5 text-muted-foreground" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">
          {line.title}
          {line.plan && (
            <span className="font-normal text-muted-foreground">
              {" "}
              {line.plan}
            </span>
          )}
        </span>
        {line.date && (
          <span className="block truncate text-[12px] text-muted-foreground">
            {f.dateSmart(line.date)}
          </span>
        )}
      </span>
      <span className="shrink-0 text-right">
        <Money
          minor={amountMinor}
          currency={currency}
          className="font-figure text-[13px]"
        />
        {line.original && (
          <span className="block font-figure text-[11.5px] text-muted-foreground">
            <Money
              // A refund is requested as a negative line: its charge too.
              minor={
                amountMinor < 0
                  ? -Math.abs(line.original.amountMinor)
                  : line.original.amountMinor
              }
              currency={line.original.currency}
            />
          </span>
        )}
      </span>
    </li>
  )
}
