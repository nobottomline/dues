import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDownIcon, TriangleAlertIcon } from "lucide-react"
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react"
import {
  PAYMENT_KINDS,
  PAYMENT_STATUSES,
  type Payment,
  type PaymentKind,
  type PaymentStatus,
  TEXT_MAX,
} from "@shared/domain"
import { addDays, addInterval, addMonths, diffDays, today } from "@shared/dates"
import { wholeMonthsBetween } from "@shared/renewal"
import { inheritedPayer, ledgerKind } from "@shared/budgets"
import {
  BudgetSelect,
  type BudgetChoice,
} from "@/features/budgets/budget-select"
import { COMMON_CURRENCIES, parseAmount, toDecimalString } from "@shared/money"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useFormat } from "@/lib/format"
import {
  accountHintsQuery,
  paymentsQuery,
  useAccountHints,
  useCanEdit,
  useLedgerSummary,
  useLookups,
  useTemplates,
  useWrite,
} from "@/lib/queries"
import { cn } from "@/lib/utils"
import { hintOf, type AccountHints } from "@shared/ledger-reads"
import { webUrlProblem } from "@shared/web-url"
import { ChargedField, useCardCharge } from "./charged-field"
import { CatalogMark } from "./entity-forms"
import { DatePicker } from "./date-picker"
import {
  EntityPicker,
  type PickerOption,
  type PickerValue,
} from "./entity-picker"
import { methodLabel, MethodPicker, PartyPicker } from "./money-pickers"
import { ResponsiveDialog } from "./responsive-dialog"
import { ServiceMark } from "./service-mark"
import type { OpenOptions } from "./payment-dialog"

/*
 * The payment form, loaded when the dialog is first opened (see
 * PaymentDialogProvider): its pickers, date picker and catalog forms are
 * of no use until then.
 */

const LAST_CURRENCY_KEY = "dues.lastCurrency"
const PERIOD_PRESETS = [1, 3, 6, 12] as const

/** Two picks name the same entry: one id, or one name to create. */
function samePick(a: PickerValue, b: PickerValue) {
  if (!a || !b) return a === b
  if ("id" in a) return "id" in b && a.id === b.id
  return "create" in b && a.create === b.create
}

/** The payment dialog: opened, given options and closed by its provider. */
export function PaymentDialog({
  open,
  options,
  formKey,
  onOpenChange,
}: {
  open: boolean
  options: OpenOptions
  /** A new form for every opening. */
  formKey: number
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useI18n()
  const canEdit = useCanEdit()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        !canEdit
          ? t("form.payment.view")
          : options.replace
            ? t("form.payment.changePlan")
            : options.edit
              ? t("form.payment.edit")
              : t("form.payment.new")
      }
    >
      {open && (
        <PaymentForm
          key={formKey}
          options={options}
          readOnly={!canEdit}
          onDone={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialog>
  )
}

function PaymentForm({
  options,
  onDone,
  readOnly,
}: {
  options: OpenOptions
  onDone: () => void
  /** Viewers see the payment, every field disabled, nothing to save. */
  readOnly: boolean
}) {
  const { t } = useI18n()
  const f = useFormat()
  const lookups = useLookups()
  const catalog = lookups.catalog
  const { data: ledger } = useLedgerSummary()
  const client = useQueryClient()
  const base = options.edit ?? options.prefill ?? {}
  const editing = Boolean(options.edit)
  const replacing = options.replace ?? null

  const prefillService = options.prefill?.serviceId
  const soleAccount = useMemo(() => {
    if (!prefillService) return undefined
    const own = (lookups.accountsByService.get(prefillService) ?? []).filter(
      (a) => !a.archivedAt
    )
    return own.length === 1 ? own[0] : undefined
  }, [prefillService, lookups.accountsByService])
  // Opening from a service with a single account preselects it.
  const initialAccount = base.accountId
    ? lookups.accounts.get(base.accountId)
    : soleAccount
  const initialAccountId = initialAccount?.id
  const initialServiceId = initialAccount?.serviceId ?? prefillService

  const [kind, setKind] = useState<PaymentKind>(base.kind ?? "subscription")
  const [service, setService] = useState<PickerValue>(
    initialServiceId ? { id: initialServiceId } : null
  )
  const [account, setAccount] = useState<PickerValue>(
    initialAccount ? { id: initialAccount.id } : null
  )
  const [plan, setPlan] = useState<PickerValue>(
    base.planId ? { id: base.planId } : null
  )
  // A record charged to a card in its currency with a price in another
  // one opens as that price, and the card's charge beside it.
  const initialCard = base.methodId
    ? (lookups.methods.get(base.methodId)?.currency ?? null)
    : null
  const split = priceSplit(base, initialCard)
  const [currency, setCurrency] = useState<string>(
    split?.priceCurrency ??
      base.currency ??
      readLastCurrency() ??
      catalog?.settings.reportingCurrency ??
      "USD"
  )
  const [amount, setAmount] = useState(
    split
      ? toDecimalString(split.priceMinor, split.priceCurrency)
      : base.amountMinor != null
        ? toDecimalString(base.amountMinor, base.currency ?? currency)
        : ""
  )
  // What the card was charged. A renewal works it out again from the rate;
  // a saved record keeps the bank's figure.
  // The figure belongs to the card's currency it was typed for: another
  // card starts from the rate again.
  const [charged, setCharged] = useState<{
    text: string
    currency: string
  } | null>(
    split && editing
      ? {
          text: toDecimalString(base.amountMinor!, base.currency!),
          currency: base.currency!,
        }
      : null
  )
  // An older record written in the merchant's currency on a card charged in
  // another: saving it as it is keeps it as it is, until the owner asks to
  // enter the bank's figure or changes the money.
  const legacy =
    editing && !split && !!initialCard && base.currency !== initialCard
  const [fixing, setFixing] = useState(false)
  const [paidOn, setPaidOn] = useState(
    options.edit?.paidOn ?? options.prefill?.paidOn ?? today()
  )
  const [status, setStatus] = useState<PaymentStatus>(base.status ?? "paid")
  const [customPeriod, setCustomPeriod] = useState(
    Boolean(base.periodStart || base.periodEnd)
  )
  const [periodStart, setPeriodStart] = useState(base.periodStart ?? "")
  const [periodEnd, setPeriodEnd] = useState(base.periodEnd ?? "")
  const [seats, setSeats] = useState(String(base.seats ?? 1))
  const [channel, setChannel] = useState(base.channel ?? "")
  const [note, setNote] = useState(base.note ?? "")
  const [faceAmount, setFaceAmount] = useState(
    !split && base.faceAmountMinor != null && base.faceCurrency
      ? toDecimalString(base.faceAmountMinor, base.faceCurrency)
      : ""
  )
  const [faceCurrency, setFaceCurrency] = useState(base.faceCurrency ?? "USD")
  // A top-up's credit when the service kept part of the charge; empty means
  // all of it. Its currency follows the price until chosen.
  const [credit, setCredit] = useState(
    base.creditAmountMinor != null && base.creditCurrency
      ? toDecimalString(base.creditAmountMinor, base.creditCurrency)
      : ""
  )
  const [creditCurrencyChoice, setCreditCurrencyChoice] = useState<
    string | null
  >(base.creditCurrency ?? null)
  // Filled in from the account's last top-up, not typed: the next account
  // picked may replace it.
  const creditPrefilled = useRef(false)
  // The credit's currency was held by typing, not picked.
  const creditCurrencyHeld = useRef(false)
  // An older top-up's face value field stays while it is edited, and so
  // does one filled in when the card changes.
  const [faceTouched, setFaceTouched] = useState(false)
  const [externalId, setExternalId] = useState(
    editing ? (base.externalId ?? "") : ""
  )
  const [sourceUrl, setSourceUrl] = useState(base.sourceUrl ?? "")
  // Only an edit keeps the stored link untouched; a copy is a new payment.
  const sourceUrlChanged =
    !editing || sourceUrl.trim() !== (base.sourceUrl ?? "").trim()
  const [refundOfId, setRefundOfId] = useState<string | null>(
    base.refundOfId ?? null
  )
  // Explicit choices (including an explicit "nobody"); until then the
  // fields show the current account's defaults.
  const [methodChoice, setMethodChoice] = useState<{
    value: string | null
  } | null>(
    editing || base.methodId !== undefined
      ? { value: base.methodId ?? null }
      : null
  )
  const [partyChoice, setPartyChoice] = useState<{
    value: string | null
  } | null>(
    editing || base.reimburseById !== undefined
      ? { value: base.reimburseById ?? null }
      : null
  )
  const [fromBalanceChoice, setFromBalanceChoice] = useState<boolean | null>(
    editing || base.fromBalance !== undefined ? Boolean(base.fromBalance) : null
  )
  // Mid-cycle plan change: optional prorated refund of the replaced period.
  const [withRefund, setWithRefund] = useState(false)
  const [refundAmount, setRefundAmount] = useState("")
  const [refundCurrency, setRefundCurrency] = useState<string>(
    replacing?.faceCurrency ??
      replacing?.currency ??
      base.currency ??
      catalog?.settings.reportingCurrency ??
      "USD"
  )
  const [refundStatus, setRefundStatus] = useState<PaymentStatus>("pending")
  const [refundFromBalance, setRefundFromBalance] = useState(
    Boolean(replacing?.fromBalance)
  )
  const [refundCharged, setRefundCharged] = useState<{
    text: string
    currency: string
  } | null>(null)
  // Standalone refund: optionally end the refunded subscription's period.
  const [endRefundedPeriod, setEndRefundedPeriod] = useState(false)
  const [creating, setCreating] = useState(0)
  const onBusy = (busy: boolean) =>
    setCreating((n) => Math.max(0, n + (busy ? 1 : -1)))
  const [touched, setTouched] = useState(false)
  const [more, setMore] = useState(
    Boolean(base.note || base.faceAmountMinor || base.channel || editing)
  )

  const { data: templates } = useTemplates()
  const servicesList = catalog?.services
  const templateOptions = useMemo(() => {
    const existing = new Set(
      (servicesList ?? []).map((s) => s.name.toLowerCase())
    )
    return (templates ?? [])
      .filter((e) => !existing.has(e.name.toLowerCase()))
      .map((e) => ({
        id: `tpl:${e.id}`,
        label: e.name,
        hint: (e.aliases ?? []).join(" "),
        leading: <CatalogMark entry={e} size="xs" />,
      }))
  }, [templates, servicesList])
  // Template choices create a new service, so they have no accounts yet.
  const serviceId =
    service && "id" in service && !service.id.startsWith("tpl:")
      ? service.id
      : null
  const serviceAccounts = useMemo(() => {
    if (!serviceId) return []
    return (lookups.accountsByService.get(serviceId) ?? []).filter(
      (a) => !a.archivedAt || a.id === initialAccountId
    )
  }, [lookups.accountsByService, serviceId, initialAccountId])
  const servicePlans = useMemo(
    () => (serviceId ? (lookups.plansByService.get(serviceId) ?? []) : []),
    [lookups.plansByService, serviceId]
  )
  const serviceOptions = useMemo<PickerOption[]>(
    () =>
      (servicesList ?? []).map((s) => ({
        id: s.id,
        label: s.name,
        leading: <ServiceMark service={s} size="xs" />,
      })),
    [servicesList]
  )
  const accountOptions = useMemo<PickerOption[]>(
    () =>
      serviceAccounts.map((a) => ({
        id: a.id,
        label: a.label,
        hint: a.login ?? undefined,
      })),
    [serviceAccounts]
  )
  const planOptions = useMemo<PickerOption[]>(
    () => servicePlans.map((p) => ({ id: p.id, label: p.name })),
    [servicePlans]
  )
  const accountId = account && "id" in account ? account.id : null
  const channels = useMemo(
    () => (ledger?.channels ?? []).slice(0, 50),
    [ledger?.channels]
  )
  // What a refund can point at: the account's latest paid charges.
  const refundable = useInfiniteQuery({
    ...paymentsQuery({ account: accountId ?? "", refundable: true }),
    enabled: kind === "refund" && !!accountId,
  })
  const refundTargets = useMemo(
    () =>
      (refundable.data?.pages[0]?.items ?? [])
        .filter((r) => r.id !== options.edit?.id)
        .slice(0, 30),
    [refundable.data, options.edit]
  )

  // Latest form state read by async account-hint prefills when hints arrive
  // after an account is picked inside an already-open form.
  const defaultsState = useRef({
    kind,
    plan,
    amount,
    credit,
    channel,
    methodChoice,
    accounts: lookups.accounts,
    methods: lookups.methods,
  })
  useLayoutEffect(() => {
    defaultsState.current = {
      kind,
      plan,
      amount,
      credit,
      channel,
      methodChoice,
      accounts: lookups.accounts,
      methods: lookups.methods,
    }
  })
  const defaultsToken = useRef(0)
  useEffect(
    () => () => {
      defaultsToken.current++
    },
    []
  )

  const applyHintDefaults = (
    id: string,
    hint: AccountHints | null | undefined,
    clearedPlan = false
  ) => {
    const current = defaultsState.current
    const last = hint?.byKind[current.kind]
    // A credit another account filled in goes with the amount it came with.
    if (
      !last &&
      current.kind === "top_up" &&
      creditPrefilled.current &&
      !current.amount
    ) {
      setCredit("")
      setCreditCurrencyChoice(null)
      creditPrefilled.current = false
    }
    if (!last) return
    if ((clearedPlan || !current.plan) && last.planId)
      setPlan({ id: last.planId })
    if (!current.amount) {
      // The price it was bought at when it is paid with a card that has a
      // currency (the charge then follows from the rate, or is the price
      // itself on a card in the price's currency); otherwise what was paid.
      const cardId = current.methodChoice
        ? current.methodChoice.value
        : (current.accounts.get(id)?.defaultMethodId ?? hint?.methodId ?? null)
      const cardCurrency = cardId ? current.methods.get(cardId)?.currency : null
      const price =
        !last.fromBalance &&
        last.faceAmountMinor != null &&
        last.faceCurrency &&
        !!cardCurrency
          ? { minor: last.faceAmountMinor, currency: last.faceCurrency }
          : { minor: last.amountMinor, currency: last.currency }
      setAmount(toDecimalString(price.minor, price.currency))
      setCurrency(price.currency)
      // A service that keeps the same fee on every top-up credits the same.
      // A credit typed here stays; one another account filled in goes.
      if (
        current.kind === "top_up" &&
        (!current.credit.trim() || creditPrefilled.current)
      ) {
        const kept = last.creditAmountMinor != null && last.creditCurrency
        setCredit(
          kept
            ? toDecimalString(last.creditAmountMinor!, last.creditCurrency!)
            : ""
        )
        setCreditCurrencyChoice(kept ? last.creditCurrency! : null)
        creditPrefilled.current = Boolean(kept)
      }
    }
    if (!current.channel && last.channel) setChannel(last.channel)
  }

  /** Picking an account pre-fills plan, amount and currency from its latest payment. */
  const applyAccountDefaults = (id: string, clearedPlan = false) => {
    if (editing) return
    const token = ++defaultsToken.current
    const fromSummary = ledger ? hintOf(ledger, id) : undefined
    if (fromSummary !== undefined) {
      applyHintDefaults(id, fromSummary, clearedPlan)
      return
    }
    const state = client.getQueryState(accountHintsQuery(id).queryKey)
    if (state?.data !== undefined && !state.isInvalidated) {
      applyHintDefaults(id, state.data, clearedPlan)
      return
    }
    const fetch = state?.isInvalidated
      ? client.fetchQuery(accountHintsQuery(id))
      : client.ensureQueryData(accountHintsQuery(id))
    void fetch
      .then((hint) => {
        if (token === defaultsToken.current) applyHintDefaults(id, hint)
      })
      .catch(() => undefined)
  }

  const onServiceChange = (value: PickerValue) => {
    // The same service again, chosen or typed, keeps its plan and account.
    if (samePick(value, service)) return
    defaultsToken.current++
    setService(value)
    setPlan(null)
    if (value && "id" in value) {
      const own = (lookups.accountsByService.get(value.id) ?? []).filter(
        (a) => !a.archivedAt
      )
      if (own.length === 1) {
        setAccount({ id: own[0].id })
        applyAccountDefaults(own[0].id, true)
      } else setAccount(null)
    } else setAccount(null)
  }

  const planVisible = kind === "subscription" || kind === "one_time"
  /** Moving the payment date drags a period that started on it along. */
  const changePaidOn = (next: string) => {
    if (customPeriod && periodStart === paidOn && periodEnd) {
      const months = wholeMonthsBetween(periodStart, periodEnd)
      setPeriodStart(next)
      setPeriodEnd(
        months
          ? addMonths(next, months)
          : addDays(next, diffDays(periodStart, periodEnd))
      )
    }
    setPaidOn(next)
  }

  // Defaults of the account selected right now (or its latest payment's).
  const selectedAccount = accountId
    ? lookups.accounts.get(accountId)
    : undefined
  const summaryHint =
    accountId && ledger ? hintOf(ledger, accountId) : undefined
  const fetchedHints = useAccountHints(
    summaryHint ? undefined : (accountId ?? undefined)
  )
  const lastOfAccount = summaryHint ?? fetchedHints.data ?? undefined
  const fromBalance =
    kind !== "top_up" &&
    (fromBalanceChoice ?? Boolean(lastOfAccount?.byKind[kind]?.fromBalance))
  const methodId = fromBalance
    ? null
    : methodChoice
      ? methodChoice.value
      : (selectedAccount?.defaultMethodId ?? lastOfAccount?.methodId ?? null)
  // A card charged in another currency than the price: what left the card
  // is recorded in its currency, the price as the face value.
  const card = methodId ? lookups.methods.get(methodId) : undefined
  const priceMinor = parseAmount(amount, currency)
  const untouched =
    legacy &&
    !fixing &&
    priceMinor === base.amountMinor &&
    currency === base.currency &&
    methodId === (base.methodId ?? null)
  const cardCurrency =
    card?.currency && card.currency !== currency && !untouched
      ? card.currency
      : null
  const charge = useCardCharge({
    price: { minor: priceMinor, currency },
    cardCurrency,
    day: paidOn,
    value: charged && charged.currency === cardCurrency ? charged.text : null,
    enabled: !readOnly,
  })
  const chargedMinor = charge.minor
  const chargeCurrency = cardCurrency ?? currency
  // The budget: the owner's pick, else the renewed or last payment's.
  const [budgetPick, setBudgetPick] = useState<BudgetChoice | null>(
    editing || base.budgetId !== undefined || base.offBudget !== undefined
      ? { budgetId: base.budgetId ?? null, offBudget: base.offBudget ?? false }
      : null
  )
  const budgetChoice: BudgetChoice =
    budgetPick ??
    // A refund follows the charge it returns unless chosen here.
    (lastOfAccount && kind !== "refund"
      ? {
          budgetId: lastOfAccount.budgetId,
          offBudget: lastOfAccount.offBudget,
        }
      : { budgetId: null, offBudget: false })
  const reimburseById = fromBalance
    ? null
    : partyChoice
      ? partyChoice.value
      : inheritedPayer(
          catalog?.budgets ?? [],
          options.prefill?.inheritedPayerId !== undefined
            ? options.prefill.inheritedPayerId
            : (selectedAccount?.reimburseById ??
                lastOfAccount?.reimburseById ??
                null),
          {
            day: paidOn,
            currency: chargeCurrency,
            kind,
            budgetId: budgetChoice.budgetId,
            offBudget: budgetChoice.offBudget,
          }
        )
  // Someone paying it back means no budget pays for it.
  const paidBack = kind !== "refund" && reimburseById !== null

  const amountMinor = priceMinor
  const faceMinor =
    !cardCurrency && faceAmount ? parseAmount(faceAmount, faceCurrency) : null
  // What the top-up credits when the field is left empty, as the balance
  // counts it: its face value in another currency, else its price.
  const creditByDefault =
    !cardCurrency && faceMinor !== null
      ? { minor: faceMinor, currency: faceCurrency }
      : { minor: amountMinor, currency }
  const creditCurrency = creditCurrencyChoice ?? creditByDefault.currency
  const creditMinor =
    kind === "top_up" && credit.trim()
      ? parseAmount(credit, creditCurrency)
      : null
  // What the service kept, told in the credit's currency.
  const notCreditedMinor =
    creditMinor !== null &&
    creditMinor >= 0 &&
    creditByDefault.minor !== null &&
    creditCurrency === creditByDefault.currency &&
    creditByDefault.minor > creditMinor
      ? creditByDefault.minor - creditMinor
      : null
  // Stored only when it differs from what the top-up credits anyway.
  const storedCredit =
    creditMinor !== null &&
    !(
      creditMinor === creditByDefault.minor &&
      creditCurrency === creditByDefault.currency
    )
      ? { creditAmountMinor: creditMinor, creditCurrency }
      : { creditAmountMinor: null, creditCurrency: null }
  // Companion prorated refund when changing plan mid-cycle.
  const refundCard =
    replacing && !refundFromBalance && replacing.methodId
      ? lookups.methods.get(replacing.methodId)
      : undefined
  const refundPriceMinor =
    replacing && withRefund ? parseAmount(refundAmount, refundCurrency) : null
  const refundCardCurrency =
    replacing &&
    withRefund &&
    refundCard?.currency &&
    refundCard.currency !== refundCurrency
      ? refundCard.currency
      : null
  const refundCharge = useCardCharge({
    price: { minor: refundPriceMinor, currency: refundCurrency },
    cardCurrency: refundCardCurrency,
    day: paidOn,
    value:
      refundCharged && refundCharged.currency === refundCardCurrency
        ? refundCharged.text
        : null,
    enabled: !readOnly && Boolean(replacing && withRefund),
  })
  const changeDay = customPeriod && periodStart ? periodStart : paidOn
  const replacedStart = replacing
    ? (replacing.coverStart ?? replacing.paidOn)
    : null
  const replacedEnd = replacing ? (replacing.coverEnd ?? null) : null
  const refundTarget =
    !replacing && !editing && kind === "refund" && refundOfId
      ? (refundTargets.find((r) => r.id === refundOfId) ?? null)
      : null
  const canEndRefunded = Boolean(
    refundTarget &&
    refundTarget.kind === "subscription" &&
    refundTarget.coverEnd &&
    refundTarget.coverEnd > paidOn
  )
  const needsAccount = serviceAccounts.length > 1 && !account
  const errors = {
    service: !service ? t("form.required") : null,
    account: needsAccount ? t("form.required") : null,
    amount:
      amountMinor === null || amountMinor < 0 ? t("form.invalidAmount") : null,
    face:
      !cardCurrency && faceAmount && (faceMinor === null || faceMinor < 0)
        ? t("form.invalidAmount")
        : null,
    credit:
      kind === "top_up" &&
      credit.trim() &&
      (creditMinor === null || creditMinor < 0)
        ? t("form.invalidAmount")
        : null,
    charged:
      cardCurrency && (chargedMinor === null || chargedMinor <= 0)
        ? t("form.chargedRequired")
        : null,
    replaceOrder:
      replacedStart && changeDay < replacedStart
        ? t("error.replaceOrder")
        : replacedEnd && changeDay >= replacedEnd
          ? t("error.replaceEnded")
          : null,
    refundAmount:
      replacing &&
      withRefund &&
      (refundPriceMinor === null || refundPriceMinor <= 0)
        ? t("form.invalidAmount")
        : null,
    refundCharged:
      replacing &&
      withRefund &&
      refundCardCurrency &&
      (refundCharge.minor === null || refundCharge.minor <= 0)
        ? t("form.chargedRequired")
        : null,
    // A link saved before addresses were checked is kept while it is left
    // alone, so it never blocks another edit; a changed one is checked.
    sourceUrl: {
      invalid: t("form.webAddressInvalid"),
      tooLong: t("form.webAddressTooLong"),
      none: null,
    }[
      (sourceUrlChanged && webUrlProblem(sourceUrl, TEXT_MAX.sourceUrl)) ||
        "none"
    ],
  }
  const valid =
    !errors.service &&
    !errors.account &&
    !errors.amount &&
    !errors.face &&
    !errors.credit &&
    !errors.charged &&
    !errors.replaceOrder &&
    !errors.refundAmount &&
    !errors.refundCharged &&
    !errors.sourceUrl

  const autoEnd =
    serviceId && accountId && kind === "subscription"
      ? (() => {
          const a = lookups.accounts.get(accountId)
          return a ? addInterval(paidOn, a.intervalUnit, a.intervalCount) : null
        })()
      : null

  const save = useWrite(api.composePayment, {
    success: editing ? t("form.saved") : t("form.created"),
  })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setTouched(true)
    if (errors.sourceUrl) setMore(true)
    // Enter pressed again while the first save is on its way (or while a
    // new card or plan is still being made) would write a second payment.
    if (!valid || !service || save.isPending || creating > 0) return
    try {
      localStorage.setItem(LAST_CURRENCY_KEY, currency)
    } catch {
      /* ignore */
    }
    try {
      await save.mutateAsync({
        id: options.edit?.id,
        service:
          "id" in service
            ? service.id.startsWith("tpl:")
              ? {
                  name:
                    templates?.find((e) => `tpl:${e.id}` === service.id)
                      ?.name ?? service.id.slice(4),
                  template: service.id.slice(4),
                }
              : { id: service.id }
            : { name: service.create },
        account: account
          ? "id" in account
            ? { id: account.id }
            : { label: account.create }
          : serviceAccounts.length === 0
            ? { label: t("form.accountPlaceholder") }
            : undefined,
        // The plan picker is hidden for top-ups and refunds, but an existing
        // plan on the record is kept rather than silently cleared.
        plan: plan
          ? "id" in plan
            ? { id: plan.id }
            : planVisible
              ? { name: plan.create }
              : null
          : null,
        ...(replacing
          ? {
              replacesPaymentId: replacing.id,
              refund: withRefund
                ? {
                    status: refundStatus,
                    paidOn,
                    amountMinor: refundCardCurrency
                      ? refundCharge.minor!
                      : refundPriceMinor!,
                    currency: refundCardCurrency ?? refundCurrency,
                    faceAmountMinor: refundCardCurrency
                      ? refundPriceMinor
                      : null,
                    faceCurrency: refundCardCurrency ? refundCurrency : null,
                    fromBalance: refundFromBalance,
                    methodId: refundFromBalance
                      ? null
                      : (replacing.methodId ?? null),
                  }
                : null,
            }
          : {}),
        ...(canEndRefunded && endRefundedPeriod
          ? { endRefundedPeriod: true }
          : {}),
        payment: {
          kind,
          status,
          paidOn,
          amountMinor: cardCurrency ? chargedMinor! : amountMinor!,
          currency: chargeCurrency,
          periodStart:
            kind === "subscription" && customPeriod && periodStart
              ? periodStart
              : null,
          periodEnd:
            kind === "subscription" && customPeriod && periodEnd
              ? periodEnd
              : null,
          seats: Math.max(1, Number.parseInt(seats, 10) || 1),
          channel: channel.trim(),
          note: note.trim(),
          externalId: externalId.trim(),
          ...(sourceUrlChanged ? { sourceUrl: sourceUrl.trim() } : {}),
          faceAmountMinor: cardCurrency ? amountMinor : faceMinor,
          faceCurrency: cardCurrency
            ? currency
            : faceMinor !== null
              ? faceCurrency
              : null,
          ...storedCredit,
          refundOfId: kind === "refund" ? refundOfId : null,
          duplicateOfId: options.edit?.duplicateOfId ?? null,
          fromBalance,
          // Without a chosen account the server picks it and applies its
          // defaults, unless a value was chosen explicitly here.
          ...(fromBalance
            ? { methodId: null }
            : accountId || methodChoice
              ? { methodId }
              : {}),
          // Refunds inherit the payer of the charge they return (server side).
          ...(fromBalance
            ? { reimburseById: null }
            : kind === "refund" || (!accountId && !partyChoice)
              ? {}
              : { reimburseById }),
          budgetId: fromBalance || paidBack ? null : budgetChoice.budgetId,
          offBudget: fromBalance ? false : budgetChoice.offBudget,
          sourceTitle: options.edit?.sourceTitle ?? null,
        },
      })
    } catch {
      // Said by useWrite; the form stays open with what was entered.
      return
    }
    onDone()
  }

  const reportingCurrency = catalog?.settings.reportingCurrency ?? "USD"
  const currencies = useMemo(() => {
    const set = new Set<string>([
      currency,
      reportingCurrency,
      ...COMMON_CURRENCIES,
    ])
    return [...set]
  }, [currency, reportingCurrency])

  return (
    <form
      onSubmit={readOnly ? (e) => e.preventDefault() : submit}
      className="flex flex-col gap-5"
      noValidate
    >
      <fieldset
        disabled={readOnly}
        className="flex min-w-0 flex-col gap-5 disabled:opacity-100"
      >
        {replacing ? (
          <div className="rounded-lg bg-wash px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
            {t("form.replacingHint", {
              plan:
                (replacing.planId
                  ? lookups.plans.get(replacing.planId)?.name
                  : null) ?? t("kind.subscription"),
              date: f.dateSmart(changeDay),
            })}
            {touched && errors.replaceOrder && (
              <FieldError className="mt-1">{errors.replaceOrder}</FieldError>
            )}
          </div>
        ) : (
          <>
            <ToggleGroup
              value={[kind]}
              onValueChange={(v) => v[0] && setKind(v[0] as PaymentKind)}
              variant="outline"
              className="grid w-full grid-cols-4"
            >
              {PAYMENT_KINDS.map((k) => (
                <ToggleGroupItem
                  key={k}
                  value={k}
                  className="text-xs sm:text-sm"
                  title={t(`kind.${k}.hint`)}
                >
                  {t(`kind.${k}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <p className="-mt-3 text-xs text-muted-foreground">
              {t(`kind.${kind}.hint`)}
            </p>
          </>
        )}

        <FieldGroup className="gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={touched && !!errors.service}>
              <FieldLabel htmlFor="pf-service">{t("form.service")}</FieldLabel>
              <EntityPicker
                id="pf-service"
                disabled={Boolean(replacing)}
                invalid={touched && !!errors.service}
                options={serviceOptions}
                suggestions={templateOptions}
                suggestionsLabel={t("catalog.group")}
                value={service}
                onChange={onServiceChange}
                placeholder={t("form.servicePlaceholder")}
                createLabel={(name) => t("form.createService", { name })}
                maxLength={TEXT_MAX.serviceName}
                emptyLabel={t("command.empty")}
              />
              {touched && errors.service && (
                <FieldError>{errors.service}</FieldError>
              )}
            </Field>
            <Field data-invalid={touched && !!errors.account}>
              <FieldLabel htmlFor="pf-account">{t("form.account")}</FieldLabel>
              <EntityPicker
                id="pf-account"
                disabled={!service || Boolean(replacing)}
                invalid={touched && !!errors.account}
                options={accountOptions}
                value={account}
                onChange={(v) => {
                  // The same account again would refill what was cleared.
                  if (samePick(v, account)) return
                  defaultsToken.current++
                  setAccount(v)
                  if (v && "id" in v) applyAccountDefaults(v.id)
                }}
                placeholder={
                  serviceAccounts.length
                    ? t("form.account")
                    : t("form.accountPlaceholder")
                }
                createLabel={(name) => t("form.createAccount", { name })}
                maxLength={TEXT_MAX.accountLabel}
                emptyLabel={t("command.empty")}
              />
              {touched && errors.account && (
                <FieldError>{errors.account}</FieldError>
              )}
            </Field>
          </div>

          {planVisible && (
            <Field>
              <FieldLabel htmlFor="pf-plan">
                {t("form.plan")}{" "}
                <span className="font-normal text-muted-foreground">
                  · {t("common.optional")}
                </span>
              </FieldLabel>
              <EntityPicker
                id="pf-plan"
                disabled={!service}
                options={planOptions}
                value={plan}
                onChange={setPlan}
                placeholder={t("form.planPlaceholder")}
                createLabel={(name) => t("form.createPlan", { name })}
                maxLength={TEXT_MAX.planName}
                emptyLabel={t("command.empty")}
                noneLabel={t("form.noPlan")}
              />
            </Field>
          )}

          {kind === "refund" &&
            accountId &&
            (refundTargets.length > 0 ||
              refundable.isPending ||
              refundable.isError) && (
              <Field>
                <FieldLabel>{t("payments.refundOf")}</FieldLabel>
                {/* A list that did not load is not an empty one. */}
                {refundable.isError ? (
                  <div className="flex h-10 items-center justify-between gap-3 text-[13px] text-muted-foreground">
                    {t("common.error")}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void refundable.refetch()}
                    >
                      {t("common.retry")}
                    </Button>
                  </div>
                ) : (
                  <Select
                    disabled={refundable.isPending}
                    value={refundOfId ?? "none"}
                    onValueChange={(v) =>
                      setRefundOfId(v === "none" ? null : (v as string))
                    }
                  >
                    <SelectTrigger className="h-10 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("common.none")}</SelectItem>
                      {refundTargets.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.paidOn} ·{" "}
                          {toDecimalString(r.amountMinor, r.currency)}{" "}
                          {r.currency}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            )}

          {canEndRefunded && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-foreground/8 px-3.5 py-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="pf-end-refunded"
                  className="block text-sm font-medium"
                >
                  {t("form.endRefundedPeriod")}
                </label>
                <div className="text-xs text-muted-foreground">
                  {t("form.endRefundedPeriodHint", {
                    date: f.dateSmart(paidOn),
                  })}
                </div>
              </div>
              <Switch
                id="pf-end-refunded"
                disabled={readOnly}
                checked={endRefundedPeriod}
                onCheckedChange={setEndRefundedPeriod}
              />
            </div>
          )}

          <div className="grid grid-cols-[1fr_auto] gap-3">
            <Field data-invalid={touched && !!errors.amount}>
              <FieldLabel htmlFor="pf-amount">
                {cardCurrency ? t("form.price") : t("form.amount")}
              </FieldLabel>
              <Input
                id="pf-amount"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-invalid={touched && !!errors.amount}
                className="h-12 font-display tabular text-2xl md:text-2xl"
              />
              {touched && errors.amount && (
                <FieldError>{errors.amount}</FieldError>
              )}
            </Field>
            <Field className="w-28">
              <FieldLabel>{t("form.currency")}</FieldLabel>
              <Select
                value={currency}
                onValueChange={(v) => setCurrency(v as string)}
              >
                <SelectTrigger className="h-12! w-full font-medium">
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
              <FieldLabel htmlFor="pf-date">{t("form.date")}</FieldLabel>
              <DatePicker
                id="pf-date"
                value={paidOn}
                onChange={(next) => next && changePaidOn(next)}
                className="h-10"
              />
            </Field>
            <Field>
              <FieldLabel>{t("form.status")}</FieldLabel>
              <Select
                disabled={Boolean(replacing)}
                value={replacing ? "paid" : status}
                onValueChange={(v) => setStatus(v as PaymentStatus)}
              >
                <SelectTrigger className="h-10! w-full">
                  <SelectValue>
                    {(v: string) => t(`status.${v as PaymentStatus}`)}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {t(`status.${s}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          {kind !== "top_up" && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-foreground/8 px-3.5 py-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="pf-balance"
                  className="block text-sm font-medium"
                >
                  {t(kind === "refund" ? "form.toBalance" : "form.fromBalance")}
                </label>
                <div className="text-xs text-muted-foreground">
                  {t(
                    kind === "refund"
                      ? "form.toBalanceHint"
                      : "form.fromBalanceHint"
                  )}
                </div>
              </div>
              <Switch
                id="pf-balance"
                disabled={readOnly}
                checked={fromBalance}
                onCheckedChange={setFromBalanceChoice}
              />
            </div>
          )}

          {kind === "top_up" && (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                <Field data-invalid={touched && !!errors.credit}>
                  <FieldLabel htmlFor="pf-credit">
                    {t("form.credited")}
                  </FieldLabel>
                  <Input
                    id="pf-credit"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={
                      creditByDefault.minor !== null &&
                      creditByDefault.minor >= 0 &&
                      creditCurrency === creditByDefault.currency
                        ? toDecimalString(creditByDefault.minor, creditCurrency)
                        : "0"
                    }
                    value={credit}
                    onChange={(e) => {
                      setCredit(e.target.value)
                      creditPrefilled.current = false
                      // A typed credit keeps its currency when the price's
                      // changes underneath it (another card, say); emptied,
                      // it follows the price again unless one was picked.
                      if (!e.target.value.trim()) {
                        if (creditCurrencyHeld.current)
                          setCreditCurrencyChoice(null)
                        creditCurrencyHeld.current = false
                      } else if (creditCurrencyChoice === null) {
                        setCreditCurrencyChoice(creditCurrency)
                        creditCurrencyHeld.current = true
                      }
                    }}
                    aria-invalid={touched && !!errors.credit}
                    aria-describedby={
                      notCreditedMinor !== null ? "pf-credit-kept" : undefined
                    }
                    className="h-10 tabular"
                  />
                </Field>
                <Field className="w-28">
                  <FieldLabel>{t("form.currency")}</FieldLabel>
                  <Select
                    value={creditCurrency}
                    onValueChange={(v) => {
                      setCreditCurrencyChoice(v as string)
                      creditCurrencyHeld.current = false
                      creditPrefilled.current = false
                    }}
                  >
                    <SelectTrigger className="h-10! w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(currencies.includes(creditCurrency)
                        ? currencies
                        : [...currencies, creditCurrency]
                      ).map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              {touched && errors.credit ? (
                <FieldError>{errors.credit}</FieldError>
              ) : (
                notCreditedMinor !== null && (
                  <FieldDescription id="pf-credit-kept">
                    {t("form.notCredited", {
                      amount: f.money(notCreditedMinor, creditCurrency),
                    })}
                  </FieldDescription>
                )
              )}
            </div>
          )}

          {!fromBalance && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel htmlFor="pf-method">
                    {t("money.paidWith")}
                  </FieldLabel>
                  <MethodPicker
                    id="pf-method"
                    value={methodId}
                    onChange={(v) => {
                      const next = v ? lookups.methods.get(v) : undefined
                      if (
                        cardCurrency &&
                        !next?.currency &&
                        charge.minor &&
                        !charge.estimated
                      ) {
                        // Leaving a card charged in another currency for one
                        // with none: the bank's figure becomes the amount and
                        // the price its face value, as the record will be saved
                        // (a rate's estimate goes with the card).
                        setFaceAmount(amount)
                        setFaceCurrency(currency)
                        setAmount(toDecimalString(charge.minor, cardCurrency))
                        setCurrency(cardCurrency)
                        setMore(true)
                      } else if (
                        !cardCurrency &&
                        next?.currency &&
                        next.currency !== currency &&
                        faceAmount &&
                        faceCurrency === next.currency
                      ) {
                        // A card charged in the face value's currency is charged
                        // the price itself.
                        setAmount(faceAmount)
                        setCurrency(faceCurrency)
                        setFaceAmount("")
                      }
                      setMethodChoice({ value: v })
                    }}
                    onBusyChange={onBusy}
                  />
                </Field>
                {kind !== "refund" && (
                  <Field>
                    <FieldLabel htmlFor="pf-party">
                      {t("money.reimbursedBy")}
                    </FieldLabel>
                    <PartyPicker
                      id="pf-party"
                      value={reimburseById}
                      onChange={(v) => setPartyChoice({ value: v })}
                      onBusyChange={onBusy}
                    />
                  </Field>
                )}
              </div>

              {cardCurrency && card && (
                <ChargedField
                  id="pf-charged"
                  label={t("form.chargedToCard", { card: methodLabel(card) })}
                  currency={cardCurrency}
                  charge={charge}
                  onChange={(text) =>
                    setCharged({ text, currency: cardCurrency })
                  }
                  price={{ minor: priceMinor, currency }}
                  error={touched ? errors.charged : null}
                />
              )}
              {untouched && card?.currency && (
                <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-warning">
                  <span className="flex min-w-0 items-start gap-1.5">
                    <TriangleAlertIcon
                      className="mt-0.5 size-3.5 shrink-0"
                      strokeWidth={2}
                    />
                    {t("payments.offCardNote", {
                      currency,
                      card: card.currency,
                    })}
                  </span>
                  {!readOnly && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        // A price the record already holds stays the price;
                        // otherwise what it was written at is.
                        if (
                          base.faceAmountMinor != null &&
                          base.faceCurrency &&
                          base.faceCurrency !== card.currency
                        ) {
                          setAmount(
                            toDecimalString(
                              base.faceAmountMinor,
                              base.faceCurrency
                            )
                          )
                          setCurrency(base.faceCurrency)
                          setFaceAmount("")
                        }
                        setFixing(true)
                      }}
                    >
                      {t("payments.enterCharge")}
                    </Button>
                  )}
                </div>
              )}

              {(catalog?.budgets.length ?? 0) > 0 && (
                <Field>
                  {/* A paid-back charge shows a note, not a field to label. */}
                  <FieldLabel htmlFor={paidBack ? undefined : "pf-budget"}>
                    {t("budget.field")}
                  </FieldLabel>
                  {paidBack ? (
                    <p
                      id="pf-budget"
                      className="flex h-9 items-center text-[13px] text-muted-foreground"
                    >
                      {t("budget.paidBackHint")}
                    </p>
                  ) : (
                    <BudgetSelect
                      id="pf-budget"
                      className="w-full"
                      value={budgetChoice}
                      onChange={setBudgetPick}
                      disabled={readOnly}
                      charge={{
                        day: paidOn,
                        currency: chargeCurrency,
                        kind:
                          kind === "refund" ? "subscription" : ledgerKind(kind),
                      }}
                    />
                  )}
                </Field>
              )}
            </>
          )}

          {kind === "subscription" && (
            <div className="rounded-2xl border border-foreground/8 px-3.5 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{t("form.period")}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {customPeriod
                      ? `${periodStart || paidOn} → ${periodEnd || "…"}`
                      : autoEnd
                        ? `${paidOn} → ${autoEnd}`
                        : t("form.periodAuto")}
                  </div>
                </div>
                <Switch
                  disabled={readOnly}
                  checked={customPeriod}
                  onCheckedChange={(checked) => {
                    setCustomPeriod(checked)
                    if (checked && !periodStart) setPeriodStart(paidOn)
                    if (checked && !periodEnd && autoEnd) setPeriodEnd(autoEnd)
                  }}
                  aria-label={t("form.period")}
                />
              </div>
              {customPeriod && (
                <>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <DatePicker
                      value={periodStart}
                      onChange={setPeriodStart}
                      placeholder={t("form.periodStart")}
                      aria-label={t("form.periodStart")}
                      clearable
                    />
                    <DatePicker
                      value={periodEnd}
                      onChange={setPeriodEnd}
                      min={periodStart || undefined}
                      placeholder={t("form.periodEnd")}
                      aria-label={t("form.periodEnd")}
                      clearable
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {PERIOD_PRESETS.map((months) => {
                      const from = periodStart || paidOn
                      const target = addMonths(from, months)
                      return (
                        <Button
                          key={months}
                          type="button"
                          size="xs"
                          variant={
                            periodEnd === target ? "secondary" : "outline"
                          }
                          onClick={() => {
                            if (!periodStart) setPeriodStart(from)
                            setPeriodEnd(target)
                          }}
                        >
                          {months % 12 === 0
                            ? t("form.periodYears", { count: months / 12 })
                            : t("form.periodMonths", { count: months })}
                        </Button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {replacing && (
            <div className="rounded-2xl border border-foreground/8 px-3.5 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <label
                    htmlFor="pf-with-refund"
                    className="block text-sm font-medium"
                  >
                    {t("form.proratedRefund")}
                  </label>
                  <div className="text-xs text-muted-foreground">
                    {t("form.proratedRefundHint")}
                  </div>
                </div>
                <Switch
                  id="pf-with-refund"
                  disabled={readOnly}
                  checked={withRefund}
                  onCheckedChange={setWithRefund}
                />
              </div>
              {withRefund && (
                <div className="mt-3 flex flex-col gap-3">
                  <div className="grid grid-cols-[1fr_auto] gap-3">
                    <Field data-invalid={touched && !!errors.refundAmount}>
                      <FieldLabel htmlFor="pf-refund-amount">
                        {t("form.amount")}
                      </FieldLabel>
                      <Input
                        id="pf-refund-amount"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0"
                        value={refundAmount}
                        onChange={(e) => setRefundAmount(e.target.value)}
                        aria-invalid={touched && !!errors.refundAmount}
                        className="h-10 tabular"
                      />
                      {touched && errors.refundAmount && (
                        <FieldError>{errors.refundAmount}</FieldError>
                      )}
                    </Field>
                    <Field className="w-28">
                      <FieldLabel>{t("form.currency")}</FieldLabel>
                      <Select
                        value={refundCurrency}
                        onValueChange={(v) => setRefundCurrency(v as string)}
                      >
                        <SelectTrigger className="h-10! w-full font-medium">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(currencies.includes(refundCurrency)
                            ? currencies
                            : [...currencies, refundCurrency]
                          ).map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 items-end gap-3">
                    <Field>
                      <FieldLabel>{t("form.status")}</FieldLabel>
                      <Select
                        value={refundStatus}
                        onValueChange={(v) =>
                          setRefundStatus(v as PaymentStatus)
                        }
                      >
                        <SelectTrigger className="h-10! w-full">
                          <SelectValue>
                            {(v: string) => t(`status.${v as PaymentStatus}`)}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {(["pending", "paid"] as const).map((s) => (
                            <SelectItem key={s} value={s}>
                              {t(`status.${s}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <div className="flex h-10 items-center justify-between gap-2 rounded-lg border border-foreground/8 px-3">
                      <label
                        htmlFor="pf-refund-balance"
                        className="truncate text-xs font-medium"
                      >
                        {t("payments.toBalance")}
                      </label>
                      <Switch
                        id="pf-refund-balance"
                        disabled={readOnly}
                        checked={refundFromBalance}
                        onCheckedChange={setRefundFromBalance}
                      />
                    </div>
                  </div>
                  {refundCardCurrency && refundCard && (
                    <ChargedField
                      id="pf-refund-charged"
                      label={t("form.chargedToCard", {
                        card: methodLabel(refundCard),
                      })}
                      currency={refundCardCurrency}
                      charge={refundCharge}
                      onChange={(text) =>
                        setRefundCharged({
                          text,
                          currency: refundCardCurrency,
                        })
                      }
                      price={{
                        minor: refundPriceMinor,
                        currency: refundCurrency,
                      }}
                      error={touched ? errors.refundCharged : null}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          <Collapsible open={more} onOpenChange={setMore}>
            <CollapsibleTrigger className="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
              <ChevronDownIcon
                className={cn(
                  "size-4 transition-transform",
                  more && "rotate-180"
                )}
              />
              {t("form.more")}
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-4 flex flex-col gap-4">
              <div className="grid grid-cols-[1fr_5rem] gap-3">
                <Field>
                  <FieldLabel htmlFor="pf-channel">
                    {t("form.channel")}
                  </FieldLabel>
                  <Input
                    id="pf-channel"
                    maxLength={TEXT_MAX.channel}
                    list="pf-channels"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                    placeholder={t("form.channelPlaceholder")}
                  />
                  <datalist id="pf-channels">
                    {channels.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </Field>
                <Field>
                  <FieldLabel htmlFor="pf-seats">{t("form.seats")}</FieldLabel>
                  <Input
                    id="pf-seats"
                    inputMode="numeric"
                    placeholder="1"
                    value={seats}
                    onChange={(e) =>
                      setSeats(e.target.value.replace(/\D/g, ""))
                    }
                  />
                </Field>
              </div>
              {/* A top-up says what it credited above; an older one
                  that kept it as a face value still shows it. */}
              {!cardCurrency &&
                (kind !== "top_up" ||
                  base.faceAmountMinor != null ||
                  faceTouched ||
                  faceAmount !== "") && (
                  <Field data-invalid={!!errors.face}>
                    <FieldLabel htmlFor="pf-face">
                      {t("form.faceValue")}
                    </FieldLabel>
                    <div className="grid grid-cols-[1fr_6rem] gap-3">
                      <Input
                        id="pf-face"
                        inputMode="decimal"
                        value={faceAmount}
                        onChange={(e) => {
                          setFaceAmount(e.target.value)
                          setFaceTouched(true)
                        }}
                        placeholder="100"
                      />
                      <Select
                        value={faceCurrency}
                        onValueChange={(v) => setFaceCurrency(v as string)}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {/* A record's own price currency is listed even
                            when it is not one of the common ones. */}
                          {(currencies.includes(faceCurrency)
                            ? currencies
                            : [...currencies, faceCurrency]
                          ).map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <FieldDescription>
                      {t("form.faceValueHint")}
                    </FieldDescription>
                  </Field>
                )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="pf-ext">
                    {t("form.externalId")}
                  </FieldLabel>
                  <Input
                    id="pf-ext"
                    maxLength={TEXT_MAX.externalId}
                    placeholder="INV-1042"
                    value={externalId}
                    onChange={(e) => setExternalId(e.target.value)}
                  />
                </Field>
                <Field data-invalid={touched && !!errors.sourceUrl}>
                  <FieldLabel htmlFor="pf-url">
                    {t("form.sourceUrl")}
                  </FieldLabel>
                  <Input
                    id="pf-url"
                    maxLength={TEXT_MAX.sourceUrl}
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-invalid={touched && !!errors.sourceUrl}
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://"
                  />
                  {touched && errors.sourceUrl && (
                    <FieldError>{errors.sourceUrl}</FieldError>
                  )}
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="pf-note">{t("form.note")}</FieldLabel>
                <Textarea
                  id="pf-note"
                  maxLength={TEXT_MAX.notes}
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("form.notePlaceholder")}
                />
              </Field>
              {options.edit?.sourceTitle && (
                <p className="rounded-lg bg-wash px-3 py-2.5 text-xs break-words text-muted-foreground">
                  {options.edit.sourceTitle}
                </p>
              )}
            </CollapsibleContent>
          </Collapsible>
        </FieldGroup>
      </fieldset>

      {readOnly ? (
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onDone}>
            {t("action.close")}
          </Button>
        </DialogFooter>
      ) : (
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onDone}>
            {t("action.cancel")}
          </Button>
          <Button
            type="submit"
            disabled={save.isPending || creating > 0}
            className="sm:min-w-32"
          >
            {replacing
              ? t("action.changePlan")
              : editing
                ? t("action.saveChanges")
                : t("action.addPayment")}
          </Button>
        </DialogFooter>
      )}
    </form>
  )
}

/**
 * A record that holds a card's charge in the card's currency and the price
 * in another one: the form shows the price on top and the charge apart.
 */
function priceSplit(
  base: Partial<Payment>,
  cardCurrency: string | null
): { priceMinor: number; priceCurrency: string } | null {
  if (
    !cardCurrency ||
    base.faceAmountMinor == null ||
    !base.faceCurrency ||
    base.faceCurrency === cardCurrency ||
    (base.currency ?? cardCurrency) !== cardCurrency
  )
    return null
  return { priceMinor: base.faceAmountMinor, priceCurrency: base.faceCurrency }
}

function readLastCurrency(): string | null {
  try {
    return localStorage.getItem(LAST_CURRENCY_KEY)
  } catch {
    return null
  }
}
