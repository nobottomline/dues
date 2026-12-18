import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { ReceiptTextIcon } from "lucide-react"
import {
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import type { Claim, Party, PaybackPlan } from "@shared/domain"
import { parseAmount, toDecimalString } from "@shared/money"
import { Money } from "@/components/app/money"
import { DatePicker } from "@/components/app/date-picker"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { ServiceMark } from "@/components/app/service-mark"
import { ShowMore, useReveal } from "@/components/app/show-more"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useDebounced } from "@/features/spending/shared"
import { useI18n } from "@/i18n"
import { api, ApiError } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { useFormat } from "@/lib/format"
import { keys, useLedgerSummary, useWrite } from "@/lib/queries"
import { cn, randomKey } from "@/lib/utils"
import type { LineInfo, PendingRow } from "./items"

/** What the dialog starts with: the only open request (if one), one request, or rows picked. */
export type PaybackStart =
  | { from: "header" }
  | { from: "claim"; claimId: string }
  | { from: "rows"; keys: string[] }

type Props = {
  party: Party
  /** The payer's currency: new requests and the default for money received. */
  currency: string
  currencies: string[]
  claims: Claim[]
  rows: PendingRow[]
  describe: (row: PendingRow) => LineInfo
  start: PaybackStart | null
  onClose: () => void
  /** After saving; the dialog closes too. */
  onSaved: () => void
}

/**
 * Money received from a payer and what it pays for: open requests and
 * charges not requested yet (which become one new request). The server
 * plans it live, so what is shown is exactly what will be saved.
 */
export function PaybackDialog(props: Props) {
  const { t } = useI18n()
  const [openKey, setOpenKey] = useState(0)
  const [prevStart, setPrevStart] = useState(props.start)
  if (props.start !== prevStart) {
    setPrevStart(props.start)
    if (props.start !== null) setOpenKey((k) => k + 1)
  }
  return (
    <ResponsiveDialog
      open={props.start !== null}
      onOpenChange={(o) => !o && props.onClose()}
      title={t("money.gotPayback")}
      className="sm:max-w-xl"
    >
      {props.start && (
        <PaybackForm key={openKey} {...props} start={props.start} />
      )}
    </ResponsiveDialog>
  )
}

function PaybackForm({
  party,
  currency,
  currencies,
  claims,
  rows,
  describe,
  start,
  onClose,
  onSaved,
}: Props & { start: PaybackStart }) {
  const { t } = useI18n()
  const f = useFormat()
  const client = useQueryClient()
  const ledger = useLedgerSummary()
  const open = useMemo(
    () =>
      claims
        .filter((c) => c.outstandingMinor > 0)
        // Oldest first: the order money is applied in.
        .reverse(),
    [claims]
  )

  // Where the dialog was opened decides what is chosen and the amount.
  const initial = useMemo(() => {
    if (start.from === "claim") {
      const claim = open.find((c) => c.id === start.claimId)
      return {
        keys: claim ? [`c:${claim.id}`] : [],
        currency: claim?.currency ?? currency,
        minor: claim?.outstandingMinor ?? 0,
      }
    }
    if (start.from === "rows") {
      const startKeys = new Set(start.keys)
      const picked = rows.filter(
        (r) => startKeys.has(r.key) && r.amountMinor !== null
      )
      return {
        keys: picked.map((r) => r.key),
        currency,
        minor: picked.reduce((s, r) => s + (r.amountMinor ?? 0), 0),
      }
    }
    // One open request is clearly what the money is for; with several the
    // owner ticks them, so extra money never lands on one by default.
    const only = open.length === 1 ? open[0] : undefined
    return {
      keys: only ? [`c:${only.id}`] : [],
      currency: only?.currency ?? currency,
      minor: only?.outstandingMinor ?? 0,
    }
  }, [start, open, rows, currency])

  const [amount, setAmount] = useState(
    initial.minor > 0 ? toDecimalString(initial.minor, initial.currency) : ""
  )
  const [cur, setCur] = useState(initial.currency)
  const [date, setDate] = useState(ledger.data?.asOf ?? "")
  const [note, setNote] = useState("")
  const [chosen, setChosen] = useState(() => new Set(initial.keys))
  /** The exact plan whose leftover the owner agreed to keep. */
  const [keptFor, setKeptFor] = useState<string | null>(null)
  const minor = parseAmount(amount, cur)

  // Straight from the choice: something paid meanwhile is refused by the
  // server, never dropped from the cover without a word.
  const cover = useMemo(() => {
    const claimIds: string[] = []
    const paymentIds: string[] = []
    const splitIds: string[] = []
    for (const k of chosen) {
      if (k.startsWith("c:")) claimIds.push(k.slice(2))
      else if (k.startsWith("p:")) paymentIds.push(k.slice(2))
      else if (k.startsWith("s:")) splitIds.push(k.slice(2))
    }
    return { claimIds, paymentIds, splitIds }
  }, [chosen])
  const listed = useMemo(() => {
    const set = new Set<string>()
    for (const c of open) set.add(`c:${c.id}`)
    for (const r of rows) set.add(r.key)
    return set
  }, [open, rows])
  const gone = useMemo(
    () => [...chosen].filter((k) => !listed.has(k)),
    [chosen, listed]
  )
  const empty =
    cover.claimIds.length + cover.paymentIds.length + cover.splitIds.length ===
    0
  const receivedOn = date || (ledger.data?.asOf ?? "")
  const body = useMemo(
    () => ({
      receivedOn,
      amountMinor: minor ?? 0,
      currency: cur,
      cover,
    }),
    [receivedOn, minor, cur, cover]
  )
  const ready = minor !== null && minor > 0 && !empty && receivedOn !== ""
  const wanted = useMemo(() => JSON.stringify(body), [body])
  const settled = useDebounced(wanted, 250)
  const preview = useQuery({
    queryKey: ["payback-preview", party.id, settled],
    queryFn: ({ signal }) =>
      api.previewPayback(party.id, JSON.parse(settled), signal),
    enabled: ready && settled === wanted,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
  })
  const plan: PaybackPlan | undefined =
    ready && !preview.isPlaceholderData && !preview.isError
      ? preview.data
      : undefined
  const current =
    plan !== undefined &&
    settled === wanted &&
    preview.fetchStatus === "idle" &&
    preview.isSuccess
  const leftover = plan && !plan.dust ? plan.leftoverMinor : 0
  // Agreeing to keep 2 ₽ is not agreeing to keep whatever a new amount leaves.
  const keepKey = `${wanted}|${leftover}`
  const keep = current && leftover > 0 && keptFor === keepKey
  const write = {
    ...body,
    note,
    ...(keep ? { keepMinor: leftover } : {}),
  }
  // A new key for every different write; the same one when retrying it.
  const sent = useRef<{ body: string; key: string } | null>(null)
  const keyFor = (body: string) => {
    if (sent.current?.body !== body) sent.current = { body, key: randomKey() }
    return sent.current.key
  }

  // The body and key are fixed when Save is pressed: a write that waits
  // for the network never picks up later edits.
  const save = useWrite(
    (sending: { body: typeof write; key: string }) =>
      api.recordPayback(party.id, sending.body, sending.key),
    {
      success: (r) =>
        t("money.paybackApplied", {
          amount: f.money(r.amountMinor, r.currency),
          count: r.applied.length,
        }),
    }
  )
  const canSave =
    ready &&
    current &&
    plan.allocations.length > 0 &&
    (leftover === 0 || keep) &&
    gone.length === 0 &&
    !save.isPending
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canSave) return
    try {
      await save.mutateAsync({
        body: write,
        key: keyFor(JSON.stringify(write)),
      })
      onSaved()
    } catch (error) {
      // The ledger moved under the dialog: plan again with fresh numbers,
      // and with the requests and charges as they are now.
      if (error instanceof ApiError && error.status === 409) {
        void preview.refetch()
        void client.invalidateQueries({ queryKey: keys.money })
      }
    }
  }

  const toggle = (key: string, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(key)
    else next.delete(key)
    setChosen(next)
    setKeptFor(null)
  }
  // What the plan applies to each row, by claim id (null: the new request).
  const applied = useMemo(
    () =>
      new Map((plan?.allocations ?? []).map((a) => [a.claimId, a] as const)),
    [plan?.allocations]
  )
  const newPart = applied.get(null)
  const newClaimPaymentIds = useMemo(
    () => new Set(plan?.newClaim?.paymentIds ?? []),
    [plan?.newClaim?.paymentIds]
  )
  const newClaimSplitIds = useMemo(
    () => new Set(plan?.newClaim?.splitIds ?? []),
    [plan?.newClaim?.splitIds]
  )
  // A row the new request really holds (a line worth nothing stays out).
  const inNewClaim = (r: PendingRow) =>
    !!newPart &&
    !!plan?.newClaim &&
    (r.paymentId
      ? newClaimPaymentIds.has(r.paymentId)
      : newClaimSplitIds.has(r.splitId!))
  // What stays owed among the chosen rows, per currency.
  const owedAfter = useMemo(() => {
    const short = new Map<string, number>()
    if (current) {
      for (const c of open)
        if (chosen.has(`c:${c.id}`))
          short.set(
            c.currency,
            (short.get(c.currency) ?? 0) +
              c.outstandingMinor -
              (applied.get(c.id)?.amountMinor ?? 0)
          )
      if (plan.newClaim && newPart)
        short.set(
          plan.newClaim.currency,
          (short.get(plan.newClaim.currency) ?? 0) +
            plan.newClaim.totalMinor -
            newPart.amountMinor
        )
    }
    return [...short].filter(([, v]) => v > 0)
  }, [current, open, chosen, applied, plan, newPart])
  // Chosen charges the money does not reach stay "not requested yet".
  const unreached =
    current &&
    !plan.newClaim &&
    cover.paymentIds.length + cover.splitIds.length > 0
  const chosenTotal = useMemo(() => {
    const totals = new Map<string, number>()
    for (const c of open)
      if (chosen.has(`c:${c.id}`))
        totals.set(
          c.currency,
          (totals.get(c.currency) ?? 0) + c.outstandingMinor
        )
    for (const r of rows)
      if (chosen.has(r.key) && r.amountMinor !== null)
        totals.set(r.currency, (totals.get(r.currency) ?? 0) + r.amountMinor)
    return totals
  }, [open, rows, chosen])
  const openReveal = useReveal(open, {
    initial: 15,
    step: 30,
    reset: party.id,
  })
  const rowsReveal = useReveal(rows, {
    initial: 15,
    step: 30,
    reset: party.id,
  })

  return (
    <form onSubmit={submit}>
      <FieldGroup className="gap-4">
        <div className="grid grid-cols-[1fr_6.5rem] gap-3">
          <Field>
            <FieldLabel htmlFor="pb-amount">
              {t("money.amountReceived")}
            </FieldLabel>
            <Input
              id="pb-amount"
              inputMode="decimal"
              placeholder="0"
              autoFocus={start.from !== "claim"}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value)
                setKeptFor(null)
              }}
              className="h-11 font-figure text-lg"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="pb-currency">{t("form.currency")}</FieldLabel>
            <Select
              value={cur}
              onValueChange={(v) => {
                if (!v) return
                setCur(v)
                setKeptFor(null)
              }}
            >
              <SelectTrigger id="pb-currency" className="h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {currencies.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="pb-date">{t("money.received")}</FieldLabel>
            <DatePicker
              id="pb-date"
              value={date}
              onChange={(next) => {
                if (!next) return
                setDate(next)
                setKeptFor(null)
              }}
              className="h-11"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="pb-note">{t("form.note")}</FieldLabel>
            <Input
              id="pb-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder={t("money.notePlaceholder")}
              className="h-11"
            />
          </Field>
        </div>

        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <span className="text-[13px] font-medium">
              {t("money.coversTitle")}
            </span>
            {chosenTotal.size > 0 && (
              <span className="text-[12px] text-muted-foreground">
                {t("money.chosen")}{" "}
                {[...chosenTotal].map(([c, v], i) => (
                  <span key={c} className="font-figure text-foreground">
                    {i > 0 && " + "}
                    <Money minor={v} currency={c} />
                  </span>
                ))}
              </span>
            )}
          </div>
          <ul className="divide-y divide-foreground/8 border-y border-foreground/8">
            {open.length > 0 && (
              <GroupLabel>{t("money.openRequests")}</GroupLabel>
            )}
            {openReveal.visible.map((c) => {
              const key = `c:${c.id}`
              const part = applied.get(c.id)
              return (
                <Row
                  key={key}
                  checked={chosen.has(key)}
                  onChange={(on) => toggle(key, on)}
                  icon={
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-[28%] bg-wash">
                      <ReceiptTextIcon className="size-3.5 text-muted-foreground" />
                    </span>
                  }
                  title={t("money.requestOf", { date: f.date(c.requestedOn) })}
                  meta={
                    c.receivedMinor > 0
                      ? `${t("money.outstanding")} ${f.money(c.outstandingMinor, c.currency)}`
                      : t("money.items", { count: c.lines.length })
                  }
                  amount={
                    <Money minor={c.outstandingMinor} currency={c.currency} />
                  }
                  note={
                    current && chosen.has(key)
                      ? part
                        ? part.partial
                          ? t("money.paysPart", {
                              amount: f.money(part.amountMinor, part.currency),
                            })
                          : t("money.paysAll")
                        : t("money.notReached")
                      : undefined
                  }
                  partial={!!part?.partial}
                />
              )
            })}
            <ShowMore reveal={openReveal} flush />
            {rows.length > 0 && <GroupLabel>{t("money.toRequest")}</GroupLabel>}
            {rowsReveal.visible.map((r) => {
              const line = describe(r)
              const blocked = r.amountMinor === null
              return (
                <Row
                  key={r.key}
                  checked={chosen.has(r.key)}
                  disabled={blocked}
                  onChange={(on) => toggle(r.key, on)}
                  icon={
                    line.service ? (
                      <ServiceMark
                        service={line.service}
                        name={line.service.name}
                        size="sm"
                      />
                    ) : (
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-[28%] bg-wash">
                        <ReceiptTextIcon className="size-3.5 text-muted-foreground" />
                      </span>
                    )
                  }
                  title={[line.title, line.plan].filter(Boolean).join(" ")}
                  meta={[
                    line.date ? f.dateSmart(line.date) : null,
                    r.refunds > 0
                      ? t("money.withRefunds", { count: r.refunds })
                      : line.account,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  amount={
                    blocked ? (
                      <span className="text-muted-foreground">
                        {t("money.noRate")}
                      </span>
                    ) : (
                      <Money minor={r.amountMinor} currency={r.currency} />
                    )
                  }
                  note={
                    current && chosen.has(r.key)
                      ? inNewClaim(r)
                        ? newPart!.partial
                          ? t("money.newRequestPart")
                          : t("money.newRequest")
                        : t("money.notReached")
                      : undefined
                  }
                  partial={inNewClaim(r) && !!newPart?.partial}
                />
              )
            })}
            <ShowMore reveal={rowsReveal} flush />
          </ul>
        </div>

        <Outcome
          empty={empty}
          ready={ready}
          error={preview.isError ? preview.error : null}
          current={current}
          loading={ready && !current && !preview.isError}
          leftover={leftover}
          currency={cur}
          owedAfter={owedAfter}
          unreached={!!unreached}
          keep={keep}
          onKeep={(on) => setKeptFor(on ? keepKey : null)}
          gone={gone.length}
          onDropGone={() =>
            setChosen(new Set([...chosen].filter((k) => listed.has(k))))
          }
        />

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button type="submit" disabled={!canSave}>
            {t("action.save")}
          </Button>
        </DialogFooter>
      </FieldGroup>
    </form>
  )
}

function GroupLabel({ children }: { children: ReactNode }) {
  return (
    <li className="pt-2.5 pb-1 text-[11.5px] font-medium text-muted-foreground">
      {children}
    </li>
  )
}

function Row({
  checked,
  disabled,
  onChange,
  icon,
  title,
  meta,
  amount,
  note,
  partial,
}: {
  checked: boolean
  disabled?: boolean
  onChange: (on: boolean) => void
  icon: ReactNode
  title: string
  meta: string | undefined
  amount: ReactNode
  note: string | undefined
  partial: boolean
}) {
  return (
    <li>
      <label
        className={cn(
          "flex items-center gap-3 py-2",
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
        )}
      >
        <Checkbox
          checked={checked}
          disabled={disabled}
          onCheckedChange={(v) => onChange(v === true)}
        />
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium">
            {title}
          </span>
          {meta && (
            <span className="block truncate text-[12px] text-muted-foreground">
              {meta}
            </span>
          )}
        </span>
        <span className="text-right">
          <span className="block font-figure text-[13px]">{amount}</span>
          {note && (
            <span
              className={cn(
                "block text-[11.5px]",
                partial ? "text-warning" : "text-muted-foreground"
              )}
            >
              {note}
            </span>
          )}
        </span>
      </label>
    </li>
  )
}

/** What saving will do: the leftover to confirm, or what stays owed. */
function Outcome({
  empty,
  ready,
  error,
  current,
  loading,
  leftover,
  currency,
  owedAfter,
  unreached,
  keep,
  onKeep,
  gone,
  onDropGone,
}: {
  empty: boolean
  ready: boolean
  error: Error | null
  current: boolean
  loading: boolean
  leftover: number
  currency: string
  owedAfter: [string, number][]
  unreached: boolean
  keep: boolean
  onKeep: (on: boolean) => void
  /** Chosen rows that are no longer owed (paid or requested elsewhere). */
  gone: number
  onDropGone: () => void
}) {
  const { t } = useI18n()
  const errorText = useErrorText()
  const f = useFormat()
  if (empty)
    return (
      <p className="text-[12.5px] text-muted-foreground">
        {t("money.chooseWhat")}
      </p>
    )
  if (gone > 0)
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-negative">
        {t("money.choiceChanged", { count: gone })}
        <Button type="button" size="xs" variant="outline" onClick={onDropGone}>
          {t("money.dropGone")}
        </Button>
      </p>
    )
  if (!ready) return null
  if (error)
    return (
      <p className="text-[12.5px] text-negative">
        {errorText(error, { read: true })}
      </p>
    )
  return (
    <div
      className={cn(
        "flex min-h-5 flex-col gap-2 text-[12.5px] transition-opacity",
        loading && "opacity-50"
      )}
      aria-live="polite"
    >
      {current && leftover > 0 && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-warning/25 bg-warning/8 p-3">
          <Checkbox
            className="mt-0.5"
            checked={keep}
            onCheckedChange={(v) => onKeep(v === true)}
          />
          <span>
            <span className="block font-medium text-foreground">
              {t("money.keepLeftover", {
                amount: f.money(leftover, currency),
              })}
            </span>
            <FieldDescription className="text-[12px]">
              {t("money.keepLeftoverHint")}
            </FieldDescription>
          </span>
        </label>
      )}
      {current && owedAfter.length > 0 && (
        <p className="text-muted-foreground">
          {t("money.staysOwed")}{" "}
          {owedAfter.map(([c, v], i) => (
            <span key={c} className="font-figure text-foreground">
              {i > 0 && " + "}
              <Money minor={v} currency={c} />
            </span>
          ))}
        </p>
      )}
      {current && unreached && (
        <p className="text-muted-foreground">{t("money.notReachedHint")}</p>
      )}
    </div>
  )
}
