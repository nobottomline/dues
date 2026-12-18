import { useQuery, useQueryClient } from "@tanstack/react-query"
import { GitCompareArrowsIcon } from "lucide-react"
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { Money } from "@/components/app/money"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { useI18n } from "@/i18n"
import { api, type MatchReview } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { keys, useCanEdit, useWrite } from "@/lib/queries"
import { cn } from "@/lib/utils"

const REVIEW_LIMIT = 50
const reviewQueryOptions = {
  queryKey: [...keys.spending, "review", REVIEW_LIMIT] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    api.spendingReview(REVIEW_LIMIT, signal),
}

/**
 * When a statement line could be one of several payments (two identical
 * charges for two accounts), matching guesses and asks. The banner opens a
 * review: one line at a time, its candidates, and "not a subscription".
 * Decisions stick through re-imports and re-matching.
 */
export const MatchReviewBanner = memo(function MatchReviewBanner({
  toReview,
}: {
  toReview: number
}) {
  const { t } = useI18n()
  const canEdit = useCanEdit()
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const queue = useQuery({
    ...reviewQueryOptions,
    enabled: canEdit && open,
  })
  const preload = () => {
    void client.prefetchQuery(reviewQueryOptions)
  }
  // Kept while the review is open: the last line resolved empties the
  // queue before the dialog has closed.
  if (!canEdit || (toReview === 0 && !open)) return null
  return (
    <>
      <button
        type="button"
        onPointerEnter={preload}
        onFocus={preload}
        onClick={() => setOpen(true)}
        className="-mt-4 flex items-center gap-2 rounded-lg border border-brand/25 bg-brand/8 px-3 py-2.5 text-left text-[13px] transition-colors outline-none hover:bg-brand/12 focus-visible:ring-3 focus-visible:ring-ring/40"
      >
        <GitCompareArrowsIcon className="size-4 text-brand" />
        {t("matchReview.banner", { count: toReview })}
      </button>
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title={t("matchReview.title")}
        description={t("matchReview.hint")}
      >
        {open &&
          (queue.isPending ? (
            <div className="flex min-h-36 items-center justify-center">
              <Spinner className="size-5 text-muted-foreground" />
            </div>
          ) : queue.isError && !queue.data ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <p className="text-[13px] text-muted-foreground">
                {t("common.error")}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void queue.refetch()}
              >
                {t("common.retry")}
              </Button>
            </div>
          ) : queue.data ? (
            <ReviewSteps items={queue.data} onDone={() => setOpen(false)} />
          ) : null)}
      </ResponsiveDialog>
    </>
  )
})

function ReviewSteps({
  items,
  onDone,
}: {
  items: MatchReview[]
  onDone: () => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  // Lines resolved or skipped here. The queue is read again after every
  // write (useWrite), and a resolved line leaves it, so the place in the
  // list is kept by line, never by position.
  const [passed, setPassed] = useState<ReadonlySet<string>>(() => new Set())
  const left = useMemo(
    () => items.filter((i) => !passed.has(i.splitId)),
    [items, passed]
  )
  const item = left[0]
  const current = item?.candidates.find((c) => c.linkedHere)?.paymentId ?? null
  // A pick holds for its own line only; the next starts from its guess.
  const [picked, setPicked] = useState<{
    splitId: string
    choice: string | "none"
  } | null>(null)
  const choice =
    picked && picked.splitId === item?.splitId ? picked.choice : current
  const resolve = useWrite(
    (args: Parameters<typeof api.resolveMatch>) => api.resolveMatch(...args),
    { success: t("form.saved") }
  )
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([])
  // Resolving one line can clear another's doubt on the server too, leaving
  // nothing left to show before pass() sees the updated list.
  useEffect(() => {
    if (!item) onDone()
  }, [item, onDone])
  if (!item) return null

  const pass = () => {
    setPassed((done) => new Set(done).add(item.splitId))
    if (left.length <= 1) onDone()
  }
  const next = async () => {
    if (!choice || resolve.isPending) return
    const action =
      choice === "none"
        ? ({ action: "unlink" } as const)
        : choice === current
          ? ({ action: "confirm" } as const)
          : ({ action: "link", paymentId: choice } as const)
    try {
      await resolve.mutateAsync([item.splitId, action])
    } catch {
      // Said by useWrite; the line stays to try again.
      return
    }
    pass()
  }
  const choose = (value: string | "none") =>
    setPicked({ splitId: item.splitId, choice: value })
  const optionValues: (string | "none")[] = [
    ...item.candidates.map((c) => c.paymentId),
    "none",
  ]
  const activeOptionIndex = Math.max(
    0,
    choice ? optionValues.indexOf(choice) : 0
  )
  const onRadioKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number | null = null
    if (event.key === "ArrowDown" || event.key === "ArrowRight")
      nextIndex = (index + 1) % optionValues.length
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft")
      nextIndex = (index - 1 + optionValues.length) % optionValues.length
    else if (event.key === "Home") nextIndex = 0
    else if (event.key === "End") nextIndex = optionValues.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    choose(optionValues[nextIndex])
    radioRefs.current[nextIndex]?.focus()
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="text-[12px] text-muted-foreground">
        {t("matchReview.step", {
          n: passed.size + 1,
          total: passed.size + left.length,
        })}
      </div>
      <div className="rounded-lg bg-wash p-3 text-[13px]">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-medium">{item.description}</span>
          <Money
            minor={item.amountMinor}
            currency={item.currency}
            className="font-figure"
          />
        </div>
        <div className="mt-1 text-[12px] text-muted-foreground">
          {[f.date(item.occurredOn), item.account].filter(Boolean).join(" · ")}
        </div>
      </div>
      <div
        role="radiogroup"
        aria-label={t("matchReview.which")}
        className="flex flex-col gap-1.5"
      >
        <div className="mb-0.5 text-sm font-medium">
          {t("matchReview.which")}
        </div>
        {item.candidates.map((c, idx) => (
          <Choice
            key={c.paymentId}
            buttonRef={(el) => {
              radioRefs.current[idx] = el
            }}
            tabIndex={activeOptionIndex === idx ? 0 : -1}
            checked={choice === c.paymentId}
            onSelect={() => choose(c.paymentId)}
            onKeyDown={(e) => onRadioKeyDown(e, idx)}
            title={[c.service, c.account, c.plan].filter(Boolean).join(" · ")}
            detail={[
              f.date(c.paidOn),
              c.linkedHere
                ? t("matchReview.guessed")
                : c.linkedElsewhere
                  ? t("matchReview.elsewhere")
                  : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            amount={<Money minor={c.amountMinor} currency={c.currency} />}
          />
        ))}
        <Choice
          buttonRef={(el) => {
            radioRefs.current[item.candidates.length] = el
          }}
          tabIndex={activeOptionIndex === item.candidates.length ? 0 : -1}
          checked={choice === "none"}
          onSelect={() => choose("none")}
          onKeyDown={(e) => onRadioKeyDown(e, item.candidates.length)}
          title={t("matchReview.none")}
          detail={t("matchReview.noneHint")}
        />
      </div>
      {(() => {
        // A payment that held an estimate or the merchant's price takes the
        // bank's figure when the owner settles on it.
        const picked = item.candidates.find((c) => c.paymentId === choice)
        if (!picked?.settles) return null
        return (
          <p className="-mt-1 text-[12.5px] text-muted-foreground">
            {t("matchReview.settles", {
              charged: f.money(Math.abs(item.amountMinor), item.currency),
              recorded: f.money(picked.amountMinor, picked.currency),
            })}
          </p>
        )
      })()}
      <DialogFooter className="flex-row justify-between sm:justify-between">
        <Button variant="ghost" onClick={pass}>
          {t("matchReview.skip")}
        </Button>
        <Button
          disabled={!choice || resolve.isPending}
          onClick={() => void next()}
        >
          {choice === current ? t("matchReview.confirm") : t("action.save")}
        </Button>
      </DialogFooter>
    </div>
  )
}

function Choice({
  buttonRef,
  tabIndex,
  checked,
  onSelect,
  onKeyDown,
  title,
  detail,
  amount,
}: {
  buttonRef?: (el: HTMLButtonElement | null) => void
  tabIndex: number
  checked: boolean
  onSelect: () => void
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void
  title: string
  detail?: string
  amount?: React.ReactNode
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      role="radio"
      tabIndex={tabIndex}
      aria-checked={checked}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        "flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
        checked
          ? "border-foreground/30 bg-wash"
          : "border-foreground/10 hover:bg-wash"
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-foreground/25",
          checked && "border-foreground"
        )}
      >
        {checked && <span className="size-2 rounded-full bg-foreground" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        {detail && (
          <span className="block text-[12.5px] text-muted-foreground">
            {detail}
          </span>
        )}
      </span>
      {amount && <span className="text-[13px] tabular-nums">{amount}</span>}
    </button>
  )
}
