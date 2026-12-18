import type { Budget, BudgetScope, Resolution } from "@shared/budgets"
import type { MessageKey } from "@/i18n/en"

type T = (key: MessageKey, params?: Record<string, string | number>) => string

const SCOPE_NAME: Record<BudgetScope, MessageKey> = {
  everyday: "budget.scope.everyday",
  subscriptions: "budget.scope.subscriptions",
  all: "budget.scope.all",
  manual: "budget.scope.manual",
}

/** The owner's name for a budget, or one made from its rule. */
export function budgetName(t: T, b: Pick<Budget, "name" | "scope">) {
  return b.name?.trim() || t(SCOPE_NAME[b.scope])
}

/** What the budget takes on its own, in a few words. */
export function budgetRule(
  t: T,
  b: Pick<Budget, "scope" | "currencies">
): string {
  const scope = t(SCOPE_NAME[b.scope])
  if (b.scope === "manual" || b.currencies.length === 0) return scope
  return t("budget.ruleInCurrencies", {
    rule: scope,
    currencies: b.currencies.join(", "),
  })
}

export function scopeLabel(t: T, scope: BudgetScope) {
  return t(SCOPE_NAME[scope])
}

/** "Auto" with where the charge would go. */
export function autoLabel(t: T, resolution: Resolution | null) {
  if (!resolution) return t("budget.auto")
  if (resolution.status === "budget")
    return t("budget.autoTo", { budget: budgetName(t, resolution.budget) })
  return t("budget.autoOutside")
}
