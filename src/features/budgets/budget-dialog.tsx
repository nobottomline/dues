import { useMemo, useState } from "react"
import {
  amountIn,
  BUDGET_SCOPES,
  clampDay,
  firstMonth,
  nextMonth,
  periodStart,
  type Budget,
  type BudgetAmount,
  type BudgetScope,
} from "@shared/budgets"
import { addDays, monthKey, today, type IsoDate } from "@shared/dates"
import { COMMON_CURRENCIES, parseAmount, toDecimalString } from "@shared/money"
import { ChoiceSelect } from "@/components/app/choice-select"
import { Money } from "@/components/app/money"
import { DatePicker } from "@/components/app/date-picker"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { freshRow, ShowMore, useReveal } from "@/components/app/show-more"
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
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { useLookups, useWrite } from "@/lib/queries"
import { cn } from "@/lib/utils"
import { budgetName, scopeLabel } from "./labels"

const ANY = "any"
const EMPTY_AMOUNTS: BudgetAmount[] = []

const SCOPE_HINT: Record<
  BudgetScope,
  Parameters<ReturnType<typeof useI18n>["t"]>[0]
> = {
  everyday: "budget.scopeHint.everyday",
  subscriptions: "budget.scopeHint.subscriptions",
  all: "budget.scopeHint.all",
  manual: "budget.scopeHint.manual",
}

/**
 * Creates a budget, or edits one: its name any time; its rule only while
 * it has no past months (they would be counted again otherwise); its
 * amount from a chosen day on, so earlier months keep theirs. The day is
 * when that month's period starts, and the months after start on it too.
 */
export function BudgetDialog({
  open,
  onOpenChange,
  budget,
  month,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  budget: Budget | null
  /** The month the page shows: changes start here by default. */
  month: string
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={budget ? budgetName(t, budget) : t("budget.new")}
      description={t("budget.hint")}
    >
      {open && (
        <BudgetForm
          budget={budget}
          month={month}
          onDone={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialog>
  )
}

function BudgetForm({
  budget,
  month,
  onDone,
}: {
  budget: Budget | null
  month: string
  onDone: () => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const { catalog, parties } = useLookups()
  const todayDay = today(catalog?.settings.timeZone)
  const current = monthKey(todayDay)
  const first = budget ? firstMonth(budget) : null
  // The rule decided past months: it stays as it was.
  const ruleLocked = first !== null && first < current
  const [name, setName] = useState(budget?.name ?? "")
  const [partyId, setPartyId] = useState<string>(budget?.partyId ?? "none")
  const [scope, setScope] = useState<BudgetScope>(budget?.scope ?? "everyday")
  // One currency or any; a list made elsewhere stays unless changed here.
  const [only, setOnly] = useState<string>(budget?.currencies[0] ?? ANY)
  const [onlyTouched, setOnlyTouched] = useState(false)
  const [currency, setCurrency] = useState(
    budget?.currency ??
      catalog?.settings.spendingCurrency ??
      catalog?.settings.reportingCurrency ??
      "RUB"
  )
  // The start of the page's period, which the owner may move.
  const [from, setFrom] = useState<IsoDate>(
    budget ? periodStart(budget, month) : `${month}-01`
  )
  const fromMonth = monthKey(from)
  // A day is sent only when it moves the period, so changing an amount
  // keeps the start the month has.
  const moved = !budget || from !== periodStart(budget, fromMonth)
  const startDay = moved ? Number(from.slice(8)) : undefined
  // The date this month's period ends, empty while it runs to the next
  // one. It is the month's own, so another month starts out empty.
  const endedOn = (b: Budget, m: string) =>
    b.ends.find((e) => e.month === m)?.endsOn ?? ""
  const [to, setTo] = useState<IsoDate | "">(
    budget ? endedOn(budget, fromMonth) : ""
  )
  // A stopped month has no period to end until it gets an amount: the end
  // then stays as it is, whatever was picked before the amount was cleared.
  const endLocked = (typed: string) =>
    !!budget && amountIn(budget, fromMonth) === null && !typed.trim()
  const endFor = (typed: string) =>
    endLocked(typed)
      ? budget
        ? endedOn(budget, fromMonth) || null
        : null
      : to === ""
        ? null
        : to
  // No later than the day before the next period, nor the end of the
  // month after this one. A next month with no day of its own starts on
  // the day this one starts on (the day of the month, not a short month's
  // date for it); the server holds the last word.
  const following = nextMonth(fromMonth)
  const thisRow = budget?.amounts.find((a) => a.fromMonth === fromMonth)
  const day = moved ? Number(from.slice(8)) : (thisRow?.startDay ?? 1)
  const ownNext = budget?.amounts.find(
    (a) => a.fromMonth === following && a.ownStart
  )
  const nextStart =
    budget && (ownNext || !moved)
      ? periodStart(budget, following)
      : clampDay(following, day)
  const monthAfter = addDays(`${nextMonth(nextMonth(fromMonth))}-01`, -1)
  const lastDay =
    nextStart > from && addDays(nextStart, -1) < monthAfter
      ? addDays(nextStart, -1)
      : monthAfter
  const shown = budget ? amountIn(budget, fromMonth) : null
  const [amount, setAmount] = useState(
    shown !== null && budget ? toDecimalString(shown, budget.currency) : ""
  )
  const minor = parseAmount(amount, currency)
  const endDisabled = endLocked(amount)
  const endsOn = endFor(amount)
  const endMoved = !budget || endsOn !== (endedOn(budget, fromMonth) || null)
  const currencies = useMemo(
    () =>
      [
        ...new Set([
          currency,
          ...(only !== ANY ? [only] : []),
          ...(catalog?.settings.spendingCurrency
            ? [catalog.settings.spendingCurrency]
            : []),
          ...COMMON_CURRENCIES,
        ]),
      ].sort(),
    [catalog, currency, only]
  )
  const offeredParties = useMemo(
    () =>
      (catalog?.parties ?? []).filter((p) => !p.archivedAt || p.id === partyId),
    [catalog?.parties, partyId]
  )
  const amountsReveal = useReveal(budget?.amounts ?? EMPTY_AMOUNTS, {
    initial: 10,
    step: 20,
    reset: budget?.id,
  })

  const save = useWrite(
    async () => {
      const rule = {
        partyId: partyId === "none" ? null : partyId,
        scope,
        currencies:
          scope === "manual" || only === ANY
            ? []
            : budget && !onlyTouched
              ? budget.currencies
              : [only],
        currency,
      }
      if (!budget)
        return api.createBudget({
          name: name.trim() || null,
          ...rule,
          amountMinor: minor,
          fromMonth,
          startDay,
          endsOn,
        })
      await api.updateBudget(budget.id, {
        name: name.trim() || null,
        ...(ruleLocked ? {} : rule),
      })
      // An amount is needed to write a row; when only the start moved,
      // the month keeps the amount it has. The end is the month's alone,
      // so it never fixes an amount in place; both go in one write, which
      // the server checks as a whole.
      const keeps = amountIn(budget, fromMonth)
      const amountMinor = amount.trim() && minor !== null ? minor : keeps
      const writeAmount =
        amountMinor !== null && (moved || amountMinor !== keeps)
      if (writeAmount || endMoved)
        await api.setBudgetMonth(budget.id, {
          ...(writeAmount
            ? { amount: { fromMonth, startDay, amountMinor } }
            : {}),
          ...(endMoved ? { end: { month: fromMonth, endsOn } } : {}),
        })
    },
    { success: t("form.saved"), steps: "several" }
  )
  // Stopping ends a month's period where it begins, so it takes the first
  // month from here whose period has yet to begin.
  const stopMonth = useMemo(() => {
    // A month before this one cannot be stopped, so the search starts at
    // the current one and takes at most two steps from there.
    let month = fromMonth > current ? fromMonth : current
    for (let i = 0; budget && i < 3; i++) {
      if (periodStart(budget, month) > todayDay) break
      month = nextMonth(month)
    }
    return month
  }, [budget, current, fromMonth, todayDay])
  const stopFrom = budget ? periodStart(budget, stopMonth) : from
  const stop = useWrite(
    () =>
      api.setBudgetAmount(budget!.id, {
        fromMonth: stopMonth,
        amountMinor: null,
      }),
    { success: t("budget.stopped") }
  )
  const remove = useWrite(() => api.deleteBudget(budget!.id), {
    success: t("budget.deleted"),
  })

  // Renaming needs no amount; a new budget does. An end never comes
  // before the start.
  const endFits = endsOn === null || (endsOn >= from && endsOn <= lastDay)
  // A stopped month starts again, or gets an end, only with an amount.
  const resumes =
    !budget ||
    (!moved && !(endMoved && endsOn !== null)) ||
    amountIn(budget, fromMonth) !== null ||
    (amount.trim() !== "" && minor !== null)
  const valid =
    endFits &&
    resumes &&
    (budget && !amount.trim() ? true : minor !== null && minor > 0)
  const fieldset = "flex flex-col gap-1.5"
  return (
    <div className="flex flex-col gap-4">
      <div className={fieldset}>
        <Label htmlFor="bd-name">{t("budget.name")}</Label>
        <Input
          id="bd-name"
          value={name}
          maxLength={60}
          placeholder={scopeLabel(t, scope)}
          onChange={(e) => setName(e.target.value)}
          className="h-11"
        />
      </div>

      <div className={fieldset}>
        <Label htmlFor="bd-scope">{t("budget.counts")}</Label>
        <ChoiceSelect
          id="bd-scope"
          value={scope}
          onChange={setScope}
          disabled={ruleLocked}
          describedBy={ruleLocked ? "bd-scope-locked" : undefined}
          className="h-11"
          choices={BUDGET_SCOPES.map((value) => ({
            value,
            label: scopeLabel(t, value),
            hint: t(SCOPE_HINT[value]),
          }))}
        />
        {ruleLocked && (
          <p
            id="bd-scope-locked"
            className="text-[12.5px] text-muted-foreground"
          >
            {t("budget.ruleLocked")}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {scope !== "manual" && (
          <div className={fieldset}>
            <Label>{t("budget.chargeCurrency")}</Label>
            <Select
              value={only}
              onValueChange={(v) => {
                if (!v) return
                setOnly(v)
                setOnlyTouched(true)
              }}
              disabled={ruleLocked}
            >
              <SelectTrigger className="h-11 w-full">
                <SelectValue>
                  {(v: string) =>
                    v === ANY
                      ? t("budget.anyCurrency")
                      : t("budget.onlyIn", {
                          currency:
                            budget && !onlyTouched
                              ? budget.currencies.join(", ")
                              : v,
                        })
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>{t("budget.anyCurrency")}</SelectItem>
                {currencies.map((c) => (
                  <SelectItem key={c} value={c}>
                    {t("budget.onlyIn", { currency: c })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className={cn(fieldset, scope === "manual" && "col-span-2")}>
          <Label>{t("budget.funder")}</Label>
          <Select
            value={partyId}
            onValueChange={(v) => v && setPartyId(v)}
            disabled={ruleLocked}
          >
            <SelectTrigger className="h-11 w-full">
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
      </div>

      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <div className={fieldset}>
          <Label htmlFor="bd-amount">{t("budget.amountFrom")}</Label>
          <Input
            id="bd-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-11 font-figure text-lg"
          />
        </div>
        <div className={fieldset}>
          <Label>{t("form.currency")}</Label>
          <Select
            value={currency}
            onValueChange={(v) => v && setCurrency(v)}
            disabled={ruleLocked}
          >
            <SelectTrigger className="h-11 w-full">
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
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className={fieldset}>
          <Label htmlFor="bd-from">{t("budget.from")}</Label>
          <DatePicker
            id="bd-from"
            value={from}
            onChange={(v) => {
              if (!v || v === from) return
              // Another month brings its own amount; moving the day
              // within one keeps what is typed.
              const next = monthKey(v)
              setFrom(v)

              // A new budget has one amount, whatever month it starts in.
              if (next === fromMonth || !budget) return
              const a = amountIn(budget, next)
              setAmount(a !== null ? toDecimalString(a, budget.currency) : "")
              setTo(endedOn(budget, next))
            }}
            className="h-11"
          />
        </div>
        <div className={fieldset}>
          <Label htmlFor="bd-to">{t("budget.to")}</Label>
          <DatePicker
            id="bd-to"
            value={endDisabled ? (endsOn ?? "") : to}
            min={from}
            max={lastDay}
            clearable
            placeholder={t("budget.toOpen")}
            onChange={setTo}
            // A stopped month has no period to end until it gets an amount.
            disabled={endDisabled}
            className="h-11"
          />
        </div>
      </div>
      <p
        className={cn(
          "-mt-2 text-[12.5px]",
          endFits ? "text-muted-foreground" : "text-negative"
        )}
      >
        {t(endFits ? "budget.fromHint" : "budget.endOutside")}
      </p>

      {budget && budget.amounts.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-sm font-medium">{t("budget.history")}</div>
          <ul className="divide-y divide-foreground/8 border-y border-foreground/8 text-[13px]">
            {amountsReveal.visible.map((a, i) => (
              <li
                key={a.fromMonth}
                className={cn(
                  "flex justify-between gap-3 py-1.5",
                  freshRow(amountsReveal, i)
                )}
              >
                <span className="text-muted-foreground">
                  {t("budget.since", {
                    date: f.date(clampDay(a.fromMonth, a.startDay)),
                  })}
                </span>
                {a.amountMinor === null ? (
                  <span className="text-muted-foreground">
                    {t("budget.paused")}
                  </span>
                ) : (
                  <Money
                    whole
                    minor={a.amountMinor}
                    currency={budget.currency}
                  />
                )}
              </li>
            ))}
            <ShowMore reveal={amountsReveal} flush />
          </ul>
        </div>
      )}

      {/* On a phone the actions stack at full width, saving on top, as in
          every form dialog: the stop carries a date whose length differs by
          language. From sm up, one row with stopping and deleting apart. */}
      <DialogFooter className="sm:flex-wrap">
        {budget && (
          <div className="flex flex-col gap-2 sm:mr-auto sm:flex-row sm:flex-wrap sm:gap-1">
            {/* Stopping keeps the months it counted; deleting is for a
                budget with no past (the server refuses one with charges). */}
            {/* The server refuses a stop in the past. */}
            {amountIn(budget, stopMonth) !== null && (
              <Button
                variant="ghost"
                className="text-negative"
                disabled={stop.isPending}
                onClick={() =>
                  stop.mutateAsync(undefined).then(onDone, () => undefined)
                }
              >
                {t("budget.stopFrom", { date: f.date(stopFrom) })}
              </Button>
            )}
            {(first === null || first >= current) && (
              <Button
                variant="ghost"
                className="text-negative"
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutateAsync(undefined).then(onDone, () => undefined)
                }
              >
                {t("action.delete")}
              </Button>
            )}
          </div>
        )}
        <Button
          disabled={!valid || save.isPending}
          // A failure is said by useWrite and keeps the form.
          onClick={() =>
            save.mutateAsync(undefined).then(onDone, () => undefined)
          }
        >
          {t("action.save")}
        </Button>
      </DialogFooter>
    </div>
  )
}
