import { useMemo } from "react"
import {
  budgetLookup,
  resolveCharge,
  type Budget,
  type BudgetLookup,
  type ChargeKind,
} from "@shared/budgets"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useI18n } from "@/i18n"
import { useCatalog } from "@/lib/queries"
import { autoLabel, budgetName } from "./labels"

/** The owner's decision about a charge: rules, a budget, or none. */
export type BudgetChoice = { budgetId: string | null; offBudget: boolean }

const AUTO = "auto"
const OFF = "off"
const EMPTY_BUDGETS: Budget[] = []
const AUTO_DECISION = {
  budgetId: null,
  offBudget: false,
  reimburseById: null,
} as const

const lookupCache = new WeakMap<Budget[], BudgetLookup>()

function cachedBudgetLookup(budgets: Budget[]): BudgetLookup {
  let lookup = lookupCache.get(budgets)
  if (!lookup) {
    lookup = budgetLookup(budgets)
    lookupCache.set(budgets, lookup)
  }
  return lookup
}

export const toValue = (c: BudgetChoice) =>
  c.offBudget ? OFF : (c.budgetId ?? AUTO)
export const fromValue = (v: string): BudgetChoice =>
  v === OFF
    ? { budgetId: null, offBudget: true }
    : v === AUTO
      ? { budgetId: null, offBudget: false }
      : { budgetId: v, offBudget: false }

/**
 * Picks the budget a charge counts toward. "Auto" says where the rules
 * would put it on the charge's day; budgets not active that day are
 * listed last and marked, since a charge there would count nowhere.
 */
export function BudgetSelect({
  id,
  value,
  onChange,
  charge,
  waits = false,
  disabled,
  className,
  size,
}: {
  id?: string
  value: BudgetChoice
  onChange: (value: BudgetChoice) => void
  /** Day, currency and kind, for the "Auto" hint and active budgets. */
  charge: { day: string; currency: string; kind: ChargeKind } | null
  /** No rule takes the charge until the owner decides (a probable renewal). */
  waits?: boolean
  disabled?: boolean
  className?: string
  size?: "sm" | "default"
}) {
  const { t } = useI18n()
  const { data: catalog } = useCatalog()
  const budgets = catalog?.budgets ?? EMPTY_BUDGETS
  const lookup = cachedBudgetLookup(budgets)
  const chargeDay = charge?.day ?? null
  const chargeCurrency = charge?.currency ?? null
  const chargeKind = charge?.kind ?? null
  const auto = useMemo(
    () =>
      waits
        ? ({ status: "outside" } as const)
        : chargeDay && chargeCurrency && chargeKind
          ? resolveCharge(
              budgets,
              {
                day: chargeDay,
                currency: chargeCurrency,
                kind: chargeKind,
                decision: AUTO_DECISION,
              },
              lookup
            )
          : null,
    [budgets, chargeDay, chargeCurrency, chargeKind, lookup, waits]
  )
  const { ordered, activeIds } = useMemo(() => {
    if (!chargeDay) return { ordered: budgets, activeIds: null }
    const activeBudgets: Budget[] = []
    const inactiveBudgets: Budget[] = []
    const ids = new Set<string>()
    for (const b of budgets) {
      if (lookup.periodAt(b, chargeDay) !== null) {
        activeBudgets.push(b)
        ids.add(b.id)
      } else {
        inactiveBudgets.push(b)
      }
    }
    return { ordered: [...activeBudgets, ...inactiveBudgets], activeIds: ids }
  }, [budgets, chargeDay, lookup])
  const labelOf = (v: string) => {
    if (v === AUTO) return autoLabel(t, auto)
    if (v === OFF) return t("budget.leftOut")
    const b = lookup.budget(v)
    if (!b) return t("budget.auto")
    return activeIds === null || activeIds.has(v)
      ? budgetName(t, b)
      : t("budget.inactive", { budget: budgetName(t, b) })
  }
  return (
    <Select
      value={toValue(value)}
      onValueChange={(v) => v && onChange(fromValue(v))}
      disabled={disabled}
    >
      <SelectTrigger id={id} size={size} className={className}>
        <SelectValue>{(v: string) => labelOf(v)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={AUTO}>{autoLabel(t, auto)}</SelectItem>
        {ordered.length > 0 && <SelectSeparator />}
        {ordered.map((b) => (
          <SelectItem key={b.id} value={b.id}>
            {activeIds === null || activeIds.has(b.id)
              ? budgetName(t, b)
              : t("budget.inactive", { budget: budgetName(t, b) })}
          </SelectItem>
        ))}
        <SelectSeparator />
        <SelectItem value={OFF}>{t("budget.leftOut")}</SelectItem>
      </SelectContent>
    </Select>
  )
}
