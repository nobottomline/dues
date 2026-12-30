import { CircleDashedIcon, SearchIcon } from "lucide-react"
import { useMemo, useState } from "react"
import {
  cleanDescription,
  SPENDING_TEXT_MAX,
  type Category,
  type Entry,
  type SplitPurpose,
} from "@shared/spending"
import { nextDebit, today } from "@shared/dates"
import { useFormat } from "@/lib/format"
import { Money } from "@/components/app/money"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api } from "@/lib/api"
import {
  useCanEdit,
  useLookups,
  usePaymentQuery,
  useSpendingCatalogScoped,
  useWrite,
} from "@/lib/queries"
import {
  BudgetSelect,
  toValue,
  type BudgetChoice,
} from "@/features/budgets/budget-select"
import { cn } from "@/lib/utils"
import {
  CATEGORY_ICON,
  PURPOSE_CHOICES,
  useCategoryLabel,
  mainSplit,
} from "@/features/spending/shared"

const CATEGORY_PILL_CAP = 24

export function ClassifyForm({
  entry,
  onDone,
}: {
  entry: Entry
  onDone: () => void
}) {
  const { t } = useI18n()
  const canEdit = useCanEdit()
  const sp = useSpendingCatalogScoped()
  const { catalog, parties } = useLookups()
  const label = useCategoryLabel()
  const s = mainSplit(entry)
  const f = useFormat()
  const [interval, setIntervalDays] = useState(String(entry.repeatDays ?? ""))
  const days = interval === "" ? null : Number(interval)
  const valid =
    days === null || (Number.isInteger(days) && days >= 1 && days <= 3650)
  const [purpose, setPurpose] = useState<SplitPurpose>(s?.purpose ?? "spend")
  const standalone =
    purpose === "subscription" && !s?.paymentId && entry.amountMinor < 0
  const [categoryId, setCategoryId] = useState<string | null>(
    s?.categoryId ?? null
  )
  const [partyId, setPartyId] = useState<string | null>(s?.partyId ?? null)
  const [reimburseById, setReimburseById] = useState<string | null>(
    s?.reimburseById ?? null
  )
  // A payer was chosen here: the field stays, even with none left to offer.
  const [payerChosen, setPayerChosen] = useState(false)
  const [remember, setRemember] = useState(false)
  const [payee, setPayee] = useState(entry.payee ?? "")
  // A line matched to a subscription payment counts as that payment: its
  // budget is set on the payment.
  const linked = usePaymentQuery(s?.paymentId)
  const payment = linked.data ?? undefined
  const viaPayment =
    Boolean(payment) && (purpose === "subscription" || purpose === "refund")
  // The payment's decision, else the line's (as budgets read them). The
  // pick is saved where the decision in force lives.
  const paymentDecides =
    viaPayment &&
    (payment!.offBudget ||
      payment!.budgetId !== null ||
      !(entry.offBudget || entry.budgetId !== null))
  const savedBudget: BudgetChoice = paymentDecides
    ? { budgetId: payment!.budgetId, offBudget: payment!.offBudget }
    : { budgetId: entry.budgetId, offBudget: entry.offBudget }
  const writeBudget = async (choice: BudgetChoice) => {
    if (!paymentDecides) return api.setEntryBudget(entry.id, choice)
    await api.updatePayment(payment!.id, choice)
    // Auto on the payment would let the line's own pick decide again.
    if (
      !choice.offBudget &&
      choice.budgetId === null &&
      (entry.offBudget || entry.budgetId !== null)
    )
      await api.setEntryBudget(entry.id, choice)
  }
  const [budgetPick, setBudgetPick] = useState<BudgetChoice | null>(null)
  const budget = budgetPick ?? savedBudget
  const spends =
    purpose === "spend" ||
    purpose === "fee" ||
    purpose === "refund" ||
    purpose === "subscription"
  // The budget field shows, and a budget picked in it is written, only
  // while the workspace has budgets and the line spends.
  const budgetField = spends && (catalog?.budgets.length ?? 0) > 0
  // A refund is paid back if the charge it returns is (as it is now).
  const refunded = usePaymentQuery(
    payment?.kind === "refund" ? payment.refundOfId : undefined
  )
  const original = refunded.data ?? undefined
  // The linked payment (and a refund's charge) decide the budget of a
  // subscription or refund line and who pays it back: until they are
  // known, that cannot be decided here. A failed refresh of a known one
  // changes nothing.
  const paymentMatters =
    budgetField && (purpose === "subscription" || purpose === "refund")
  const waiting = paymentMatters
    ? [
        [s?.paymentId, linked] as const,
        [
          payment?.kind === "refund" ? payment.refundOfId : null,
          refunded,
        ] as const,
      ].filter(
        ([id, query]) =>
          id && query.data === undefined && (query.isPending || query.isError)
      )
    : []
  const unsure = waiting.length > 0
  // An error shows once nothing is loading any more.
  const lookupFailed =
    waiting.some(([, query]) => query.isError) &&
    !waiting.some(([, query]) => query.isPending)
  const payerRow =
    original && original.status === "paid" && !original.duplicateOfId
      ? original
      : payment
  const paidBack = viaPayment
    ? Boolean(payerRow?.reimburseById)
    : purpose !== "subscription" && reimburseById !== null
  // Classifying makes the line the owner's decision (rules and matching
  // leave it alone, a friend's share loses its bill): only when it changed.
  const classified =
    (standalone && days !== (entry.repeatDays ?? null)) ||
    purpose !== (s?.purpose ?? "spend") ||
    categoryId !== (s?.categoryId ?? null) ||
    partyId !== (s?.partyId ?? null) ||
    reimburseById !== (s?.reimburseById ?? null) ||
    (payee.trim() || null) !== (entry.payee ?? null) ||
    remember
  const save = useWrite(
    async () => {
      const budgetChanged =
        budgetPick !== null &&
        budgetField &&
        !paidBack &&
        toValue(budgetPick) !== toValue(savedBudget)
      // Only the budget changed: the line keeps how rules see it.
      if (!classified && budgetChanged) {
        await writeBudget(budgetPick)
        return
      }
      await api.classifyEntry(entry.id, {
        ...(standalone ? { repeatDays: days } : {}),
        purpose,
        categoryId:
          purpose === "spend" ||
          purpose === "income" ||
          purpose === "fee" ||
          purpose === "refund" ||
          purpose === "receivable"
            ? categoryId
            : null,
        partyId,
        reimburseById:
          purpose === "spend" || purpose === "fee" || purpose === "refund"
            ? reimburseById
            : null,
        payee: payee.trim() || null,
        remember: remember
          ? entry.counterparty
            ? "counterparty"
            : "description"
          : "no",
      })
      if (budgetChanged) await writeBudget(budgetPick)
    },
    { success: t("form.saved"), steps: "several" }
  )
  // The merchant's name, without the owner's: what the payee replaces.
  const merchant = cleanDescription(entry.description, entry.mcc)
  const kind = purpose === "income" ? "income" : "expense"
  const [catSearch, setCatSearch] = useState("")
  const [showAllCats, setShowAllCats] = useState(false)
  const [prevKind, setPrevKind] = useState(kind)
  if (prevKind !== kind) {
    setPrevKind(kind)
    setCatSearch("")
    setShowAllCats(false)
  }
  const { groups, optionCount } = useMemo(() => {
    const topList: Category[] = []
    const byParent = new Map<string, Category[]>()
    for (const c of sp.data?.categories ?? []) {
      if (c.kind !== kind) continue
      if (!c.parentId) topList.push(c)
      else {
        let bucket = byParent.get(c.parentId)
        if (!bucket) byParent.set(c.parentId, (bucket = []))
        bucket.push(c)
      }
    }
    let count = 0
    const built = topList.map((g) => {
      const sub = byParent.get(g.id) ?? []
      const options = sub.length > 0 ? sub : [g]
      count += options.length
      return { group: g, hasSub: sub.length > 0, options }
    })
    return { groups: built, optionCount: count }
  }, [sp.data?.categories, kind])
  const needsSearch = optionCount > CATEGORY_PILL_CAP
  const visibleGroups = useMemo(() => {
    const q = catSearch.trim().toLowerCase()
    const filtered = q
      ? groups
          .map((item) => {
            if (label(item.group).toLowerCase().includes(q)) return item
            const options = item.options.filter((c) =>
              label(c).toLowerCase().includes(q)
            )
            return options.length > 0 ? { ...item, options } : null
          })
          .filter((item): item is NonNullable<typeof item> => item !== null)
      : groups
    if (showAllCats || !needsSearch) return { list: filtered, hidden: 0 }
    let budget = CATEGORY_PILL_CAP
    let hidden = 0
    const out: typeof filtered = []
    for (const item of filtered) {
      if (budget > 0) {
        if (item.options.length <= budget) {
          out.push(item)
          budget -= item.options.length
        } else {
          const slice = item.options.slice(0, budget)
          const selectedRest =
            categoryId && !slice.some((c) => c.id === categoryId)
              ? item.options.find((c) => c.id === categoryId)
              : undefined
          const options = selectedRest ? [...slice, selectedRest] : slice
          out.push({ ...item, options })
          hidden += item.options.length - options.length
          budget = 0
        }
      } else {
        const selectedHere = categoryId
          ? item.options.find((c) => c.id === categoryId)
          : undefined
        if (selectedHere) {
          out.push({ ...item, options: [selectedHere] })
          hidden += item.options.length - 1
        } else {
          hidden += item.options.length
        }
      }
    }
    return { list: out, hidden }
  }, [groups, catSearch, showAllCats, needsSearch, categoryId, label])
  const needsCategory =
    purpose === "spend" || purpose === "income" || purpose === "refund"
  // Archived payers are not offered, except the one chosen before the
  // dialog opened or since: choosing another keeps it on the list, so the
  // field does not vanish under the pointer.
  const offeredParties = useMemo(
    () =>
      (catalog?.parties ?? []).filter(
        (p) =>
          !p.archivedAt || p.id === partyId || p.id === (s?.partyId ?? null)
      ),
    [catalog?.parties, partyId, s?.partyId]
  )
  const offeredReimburse = useMemo(
    () =>
      (catalog?.parties ?? []).filter(
        (p) =>
          !p.archivedAt ||
          p.id === reimburseById ||
          p.id === (s?.reimburseById ?? null)
      ),
    [catalog?.parties, reimburseById, s?.reimburseById]
  )
  const needsParty =
    purpose === "income" ||
    purpose === "receivable" ||
    purpose === "reimbursement"
  return (
    <div className="flex flex-col gap-4">
      {/* Viewers see how the line is classified; nothing can be changed. */}
      <fieldset
        disabled={!canEdit}
        className="flex min-w-0 flex-col gap-4 disabled:opacity-100"
      >
        <div className="rounded-lg bg-wash p-3 text-[13px]">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-medium">{entry.title}</span>
            <Money
              minor={entry.amountMinor}
              currency={entry.currency}
              className="font-figure"
            />
          </div>
          <div className="mt-1 text-[12px] text-muted-foreground">
            {[
              // The bank's own text, when the name above differs from it.
              entry.title !== entry.description.replace(/\s+/g, " ").trim()
                ? entry.description
                : null,
              entry.counterparty,
              entry.bankCategory,
              entry.mcc ? `MCC ${entry.mcc}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="cl-payee">{t("spending.payee")}</Label>
          <Input
            id="cl-payee"
            maxLength={SPENDING_TEXT_MAX.payee}
            value={payee}
            onChange={(e) => setPayee(e.target.value)}
            placeholder={merchant}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {PURPOSE_CHOICES.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPurpose(p)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-[12.5px] transition-[color,background-color,border-color] outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                purpose === p
                  ? "border-transparent bg-foreground text-background"
                  : "border-transparent bg-wash text-muted-foreground hover:bg-wash-strong hover:text-foreground"
              )}
            >
              {t(`purpose.${p}`)}
            </button>
          ))}
        </div>
        <p className="-mt-2 text-[12px] text-muted-foreground">
          {t(`purpose.hint.${purpose}` as MessageKey)}
        </p>
        {needsCategory && (
          <div className="flex flex-col gap-3">
            {needsSearch && (
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={catSearch}
                  onChange={(e) => setCatSearch(e.target.value)}
                  placeholder={t("picker.search")}
                  className="h-9 pl-8 text-[13px]"
                />
              </div>
            )}
            {visibleGroups.list.map(({ group: g, hasSub, options }) => (
              <div key={g.id}>
                {hasSub && (
                  <div className="mb-1 text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase">
                    {label(g)}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {options.map((c) => {
                    const Icon =
                      (c.key && CATEGORY_ICON[c.key]) || CircleDashedIcon
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCategoryId(c.id)}
                        className={cn(
                          "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] transition-[color,background-color,border-color] outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                          categoryId === c.id
                            ? "border-brand/60 bg-brand/10 text-foreground"
                            : "border-transparent bg-wash text-muted-foreground hover:bg-wash-strong hover:text-foreground"
                        )}
                      >
                        <Icon className="size-3.5" /> {label(c)}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
            {needsSearch && (visibleGroups.hidden > 0 || showAllCats) && (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowAllCats((v) => !v)}
                >
                  {showAllCats ? t("list.less") : t("list.all")}
                </Button>
              </div>
            )}
          </div>
        )}
        {needsParty && (
          <div className="flex flex-col gap-1.5">
            <Label>{t("spending.who")}</Label>
            <Select
              value={partyId ?? "none"}
              onValueChange={(v) => setPartyId(v === "none" ? null : v)}
            >
              <SelectTrigger className="w-full">
                <SelectValue>
                  {(v: string) => parties.get(v)?.name ?? t("spending.nobody")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("spending.nobody")}</SelectItem>
                {offeredParties.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {(purpose === "spend" || purpose === "fee" || purpose === "refund") &&
          !s?.paymentId &&
          (payerChosen || offeredReimburse.length > 0) && (
            <div className="flex flex-col gap-1.5">
              <Label>{t("spending.reimburseBy")}</Label>
              <Select
                value={reimburseById ?? "none"}
                onValueChange={(v) => {
                  if (v !== "none") setPayerChosen(true)
                  setReimburseById(v === "none" ? null : v)
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(v: string) =>
                      parties.get(v)?.name ?? t("spending.nobodyPays")
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">
                    {t("spending.nobodyPays")}
                  </SelectItem>
                  {offeredReimburse.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[12px] text-muted-foreground">
                {t("spending.reimburseHint")}
              </p>
            </div>
          )}
        {standalone && (
          <div className="grid gap-1.5">
            <Label htmlFor="cl-days">{t("spending.repeatDays")}</Label>
            <Input
              id="cl-days"
              type="number"
              min={1}
              max={3650}
              step={1}
              value={interval}
              aria-invalid={!valid}
              onChange={(e) => setIntervalDays(e.target.value)}
            />
            <span className="text-xs text-muted-foreground">
              {valid && days
                ? t("command.nextRenewal") +
                  " · " +
                  f.date(
                    nextDebit(
                      entry.occurredOn,
                      days,
                      today(catalog?.settings.timeZone)
                    )
                  )
                : t("spending.repeatOff")}
            </span>
          </div>
        )}
        {budgetField && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cl-budget">{t("budget.field")}</Label>
            {unsure ? (
              <div
                id="cl-budget"
                className="flex h-9 items-center justify-between gap-3 text-[13px] text-muted-foreground"
              >
                {lookupFailed ? t("common.error") : t("common.loading")}
                {lookupFailed && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      for (const [, query] of waiting) void query.refetch()
                    }}
                  >
                    {t("common.retry")}
                  </Button>
                )}
              </div>
            ) : paidBack ? (
              <p id="cl-budget" className="text-[13px] text-muted-foreground">
                {t("budget.paidBackHint")}
              </p>
            ) : (
              <BudgetSelect
                id="cl-budget"
                className="w-full"
                value={budget}
                onChange={setBudgetPick}
                disabled={!canEdit}
                charge={{
                  day: entry.occurredOn,
                  currency: entry.currency,
                  kind:
                    purpose === "subscription"
                      ? payment &&
                        payment.kind !== "subscription" &&
                        payment.kind !== "refund"
                        ? "other"
                        : "subscription"
                      : "everyday",
                }}
              />
            )}
            {viaPayment && !paidBack && (
              <p className="text-[12px] text-muted-foreground">
                {t("budget.viaPayment")}
              </p>
            )}
          </div>
        )}
        <label className="flex items-center justify-between gap-3 text-[13px]">
          <span>
            {t("spending.remember")}
            <span className="block text-[12px] text-muted-foreground">
              {t("spending.rememberHint", {
                name: entry.counterparty ?? entry.description,
              })}
            </span>
          </span>
          <Switch
            checked={remember}
            onCheckedChange={setRemember}
            disabled={!canEdit}
          />
        </label>
      </fieldset>
      {canEdit ? (
        <DialogFooter>
          <Button variant="secondary" onClick={onDone}>
            {t("action.cancel")}
          </Button>
          <Button
            // A budget picked before the payment that decides it is known
            // cannot be put in the right place yet.
            disabled={
              (standalone && !valid) ||
              save.isPending ||
              (unsure && budgetPick !== null)
            }
            // A failure is said by useWrite and keeps the form.
            onClick={() =>
              save.mutateAsync(undefined).then(onDone, () => undefined)
            }
          >
            {t("action.save")}
          </Button>
        </DialogFooter>
      ) : (
        <div className="flex justify-end">
          <Button variant="outline" onClick={onDone}>
            {t("action.close")}
          </Button>
        </div>
      )}
    </div>
  )
}

export function BulkClassifyForm({
  ids,
  income,
  onDone,
}: {
  ids: string[]
  income: boolean
  onDone: (done: boolean) => void
}) {
  const { t } = useI18n()
  const sp = useSpendingCatalogScoped()
  const label = useCategoryLabel()
  const [purpose, setPurpose] = useState<SplitPurpose>(
    income ? "income" : "spend"
  )
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [catSearch, setCatSearch] = useState("")
  const [showAllCats, setShowAllCats] = useState(false)
  const save = useWrite(
    () =>
      api.classifyMany({
        ids,
        purpose,
        categoryId:
          purpose === "spend" || purpose === "income" || purpose === "refund"
            ? categoryId
            : null,
      }),
    {
      success: (r) =>
        t("spending.bulkDone", { updated: r.updated, skipped: r.skipped }),
    }
  )
  const kind = purpose === "income" ? "income" : "expense"
  const [prevKind, setPrevKind] = useState(kind)
  if (prevKind !== kind) {
    setPrevKind(kind)
    setCatSearch("")
    setShowAllCats(false)
  }
  const cats = useMemo(() => {
    const all = sp.data?.categories ?? []
    const parentIds = new Set<string>()
    for (const c of all) if (c.parentId) parentIds.add(c.parentId)
    return all.filter((c) => c.kind === kind && !parentIds.has(c.id))
  }, [sp.data?.categories, kind])
  const needsSearch = cats.length > CATEGORY_PILL_CAP
  const { visibleCats, hiddenCount } = useMemo(() => {
    const q = catSearch.trim().toLowerCase()
    const filtered = q
      ? cats.filter((c) => label(c).toLowerCase().includes(q))
      : cats
    if (showAllCats || !needsSearch || filtered.length <= CATEGORY_PILL_CAP)
      return { visibleCats: filtered, hiddenCount: 0 }
    const slice = filtered.slice(0, CATEGORY_PILL_CAP)
    const selectedRest =
      categoryId && !slice.some((c) => c.id === categoryId)
        ? filtered.find((c) => c.id === categoryId)
        : undefined
    const list = selectedRest ? [...slice, selectedRest] : slice
    return { visibleCats: list, hiddenCount: filtered.length - list.length }
  }, [cats, catSearch, showAllCats, needsSearch, categoryId, label])
  const needsCategory =
    purpose === "spend" || purpose === "income" || purpose === "refund"
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            "spend",
            "subscription",
            "transfer",
            "income",
            "refund",
          ] as SplitPurpose[]
        ).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPurpose(p)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-[12.5px] transition-[color,background-color,border-color] outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
              purpose === p
                ? "border-transparent bg-foreground text-background"
                : "border-transparent bg-wash text-muted-foreground hover:bg-wash-strong hover:text-foreground"
            )}
          >
            {t(`purpose.${p}`)}
          </button>
        ))}
      </div>
      {needsCategory && (
        <div className="flex flex-col gap-2">
          {needsSearch && (
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={catSearch}
                onChange={(e) => setCatSearch(e.target.value)}
                placeholder={t("picker.search")}
                className="h-9 pl-8 text-[13px]"
              />
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {visibleCats.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategoryId(c.id)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-[12.5px] transition-[color,background-color,border-color] outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                  categoryId === c.id
                    ? "border-brand/60 bg-brand/10 text-foreground"
                    : "border-transparent bg-wash text-muted-foreground hover:bg-wash-strong hover:text-foreground"
                )}
              >
                {label(c)}
              </button>
            ))}
          </div>
          {needsSearch && (hiddenCount > 0 || showAllCats) && (
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-2 text-muted-foreground hover:text-foreground"
                onClick={() => setShowAllCats((v) => !v)}
              >
                {showAllCats ? t("list.less") : t("list.all")}
              </Button>
            </div>
          )}
        </div>
      )}
      <DialogFooter>
        <Button variant="secondary" onClick={() => onDone(false)}>
          {t("action.cancel")}
        </Button>
        <Button
          disabled={save.isPending || (needsCategory && !categoryId)}
          onClick={() =>
            save.mutateAsync(undefined).then(
              () => onDone(true),
              () => undefined
            )
          }
        >
          {t("action.save")}
        </Button>
      </DialogFooter>
    </div>
  )
}
