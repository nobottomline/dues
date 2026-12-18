import { Link } from "@tanstack/react-router"
import { Editable } from "@/components/app/editable"
import {
  ArchiveRestoreIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react"
import type { CardTotal } from "@shared/card-totals"
import { COMMON_CURRENCIES } from "@shared/money"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  METHOD_KINDS,
  type MethodKind,
  type PaymentMethod,
  TEXT_MAX,
} from "@shared/domain"
import { Money } from "@/components/app/money"
import { METHOD_ICON, methodLabel } from "@/components/app/money-pickers"
import { ContentSkeleton, QueryError } from "@/components/app/page"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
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
import { useWindowList } from "@/hooks/use-window-list"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api } from "@/lib/api"
import {
  useCanEdit,
  useCardTotals,
  useCatalog,
  useLookups,
  useSpendingCatalogScoped,
  useWrite,
} from "@/lib/queries"
import { useFormat } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Kinds that hold money in one currency; a wallet may hold several. */
const CURRENCY_REQUIRED = new Set<MethodKind>(["card", "bank", "cash"])
/** The select's value for a wallet in several currencies. */
const MULTI = "multi"
const VIRTUALIZE_METHODS_AFTER = 25

export function Methods() {
  const canEdit = useCanEdit()
  const { t } = useI18n()
  const cards = useCardTotals()
  const lookups = useLookups()
  const catalog = useCatalog()
  const [dialog, setDialog] = useState<{
    open: boolean
    method?: PaymentMethod
  }>({ open: false })
  const totals = useMemo(
    () => new Map((cards.data?.cards ?? []).map((c) => [c.methodId, c])),
    [cards.data?.cards]
  )
  const openEdit = useCallback(
    (method: PaymentMethod) => setDialog({ open: true, method }),
    []
  )
  // A failed refresh keeps what was shown: only missing data is an error.
  if ((catalog.isError && !catalog.data) || (cards.isError && !cards.data))
    return (
      <QueryError
        onRetry={() => {
          if (catalog.isError) void catalog.refetch()
          if (cards.isError) void cards.refetch()
        }}
      />
    )
  if (cards.isPending || !lookups.catalog) return <ContentSkeleton />
  const reporting = cards.data.reportingCurrency
  const methods = lookups.catalog.methods
  // Payments recorded without a card, in the reporting currency.
  const unassigned = cards.data.unassigned
  const unknown = unassigned.count > 0 ? unassigned : null

  return (
    <div className="flex flex-col gap-4">
      {methods.length > VIRTUALIZE_METHODS_AFTER ? (
        <div className="border-y">
          <VirtualMethodsList
            methods={methods}
            totals={totals}
            reporting={reporting}
            canEdit={canEdit}
            hasUnknown={!!unknown}
            onEdit={openEdit}
          />
          {unknown && (
            <ul className="border-t">
              <UnknownMethodRow unknown={unknown} reporting={reporting} />
            </ul>
          )}
        </div>
      ) : (
        <ul className="divide-y border-y">
          {methods.map((m) => (
            <CardRow
              key={m.id}
              method={m}
              total={totals.get(m.id)}
              reporting={reporting}
              canEdit={canEdit}
              onEdit={openEdit}
            />
          ))}
          {methods.length === 0 && !unknown && (
            <li className="py-8 text-center text-[13px] text-muted-foreground">
              {t("money.methodsEmpty")}
            </li>
          )}
          {unknown && (
            <UnknownMethodRow unknown={unknown} reporting={reporting} />
          )}
        </ul>
      )}
      <Editable>
        <div>
          <Button variant="outline" onClick={() => setDialog({ open: true })}>
            <PlusIcon /> {t("money.addMethod")}
          </Button>
        </div>
      </Editable>
      <MethodDialog
        open={dialog.open}
        method={dialog.method}
        used={
          dialog.method
            ? totals.get(dialog.method.id)?.spent.map((s) => s.currency)
            : undefined
        }
        onOpenChange={(open) => setDialog((s) => ({ ...s, open }))}
      />
    </div>
  )
}

function UnknownMethodRow({
  unknown,
  reporting,
}: {
  unknown: {
    monthMinor: number
    allMinor: number
    count: number
    incomplete: boolean
  }
  reporting: string
}) {
  const { t } = useI18n()
  return (
    <li className="flex items-center gap-3 py-3 text-muted-foreground">
      <span className="flex size-9 items-center justify-center rounded-lg border border-dashed border-foreground/20" />
      <div className="min-w-0 flex-1">
        <div className="text-[14px]">{t("money.unknownMethod")}</div>
        <div className="text-[12.5px]">
          {t("money.unknownMethodHint", { count: unknown.count })}
        </div>
      </div>
      <div className="text-right">
        <div className="font-figure text-[13.5px]">
          {unknown.incomplete && <NoRate />}
          <Money whole minor={unknown.monthMinor} currency={reporting} />
        </div>
        <div className="font-figure text-[11.5px]">
          {t("money.allTimeShort")}{" "}
          {/* Some have no rate for their day: the sum leaves them out. */}
          {unknown.incomplete && <NoRate />}
          <Money whole minor={unknown.allMinor} currency={reporting} />
        </div>
      </div>
      <span className="w-8" />
    </li>
  )
}

function VirtualMethodsList({
  methods,
  totals,
  reporting,
  canEdit,
  hasUnknown,
  onEdit,
}: {
  methods: PaymentMethod[]
  totals: Map<string, CardTotal>
  reporting: string
  canEdit: boolean
  hasUnknown: boolean
  onEdit: (method: PaymentMethod) => void
}) {
  const estimateSize = useCallback(() => 64, [])
  const getItemKey = useCallback((i: number) => methods[i].id, [methods])
  const { virtual, margin, ref } = useWindowList({
    count: methods.length,
    estimateSize,
    getItemKey,
    overscan: 8,
  })
  return (
    <div
      ref={ref}
      role="list"
      className="relative"
      style={{ height: virtual.getTotalSize() }}
    >
      {virtual.getVirtualItems().map((row) => {
        const m = methods[row.index]
        return (
          <div
            key={row.key}
            data-index={row.index}
            ref={virtual.measureElement}
            role="listitem"
            className={cn(
              "absolute inset-x-0 top-0",
              (row.index < methods.length - 1 || hasUnknown) && "border-b"
            )}
            style={{ transform: `translateY(${row.start - margin}px)` }}
          >
            <CardRow
              as="div"
              method={m}
              total={totals.get(m.id)}
              reporting={reporting}
              canEdit={canEdit}
              onEdit={onEdit}
            />
          </div>
        )
      })}
    </div>
  )
}

/**
 * A card with what it spent in its own currency: this month large, all
 * time below, and the reporting-currency equivalent when it differs. A
 * card without a currency shows each currency it was used in.
 */
const CardRow = memo(function CardRow({
  as: Tag = "li",
  method: m,
  total,
  reporting,
  canEdit,
  onEdit,
}: {
  as?: "li" | "div"
  method: PaymentMethod
  total: CardTotal | undefined
  reporting: string
  canEdit: boolean
  onEdit: (method: PaymentMethod) => void
}) {
  const { t } = useI18n()
  const f = useFormat()
  const Icon = METHOD_ICON[m.kind]
  const spent = total?.spent ?? []
  const own = m.currency
    ? (spent.find((s) => s.currency === m.currency) ?? {
        currency: m.currency,
        monthMinor: 0,
        allMinor: 0,
        count: 0,
      })
    : null
  const count = spent.reduce((n, s) => n + s.count, 0)
  const offCurrency = total?.offCurrency ?? 0
  // Money on the card in another currency than its own: older records at
  // the merchant's price, or lines from before the card had a currency.
  const others = own ? spent.filter((s) => s.currency !== own.currency) : []
  return (
    <Tag
      className={cn("flex flex-col gap-2 py-3", m.archivedAt && "opacity-50")}
    >
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-wash">
          <Icon className="size-[18px] text-text-2" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[14px] font-medium">
              {methodLabel(m)}
            </span>
            {m.archivedAt && (
              <span className="shrink-0 rounded-full border border-transparent bg-wash px-2 py-px text-[11.5px] font-normal text-muted-foreground">
                {t("money.methodArchivedBadge")}
              </span>
            )}
            {m.currency && (
              <span className="shrink-0 rounded-[5px] border border-foreground/12 px-1 py-px font-figure text-[10.5px] leading-none font-medium text-muted-foreground">
                {m.currency}
              </span>
            )}
          </div>
          <div className="truncate text-[12.5px] text-muted-foreground">
            {[
              m.institution,
              t(`money.kind.${m.kind}` as MessageKey),
              t("money.charges", { count }),
            ]
              .filter(Boolean)
              .join(" · ")}
            {!m.currency && CURRENCY_REQUIRED.has(m.kind) && (
              <span className="text-warning">
                {" "}
                · {t("money.currencyUnset")}
              </span>
            )}
          </div>
        </div>
        <div className="text-right">
          {own ? (
            <>
              <Money
                minor={own.monthMinor}
                currency={own.currency}
                className="font-figure text-[13.5px]"
              />
              <div className="font-figure text-[11.5px] text-muted-foreground">
                {t("money.allTimeShort")}{" "}
                <Money minor={own.allMinor} currency={own.currency} />
                {own.currency !== reporting &&
                  others.length === 0 &&
                  total &&
                  !total.reporting.incomplete &&
                  total.reporting.allMinor !== 0 && (
                    <>
                      {" "}
                      · ≈{" "}
                      <Money
                        whole
                        minor={total.reporting.allMinor}
                        currency={reporting}
                      />
                    </>
                  )}
              </div>
            </>
          ) : spent.length > 0 ? (
            // No currency of its own: each one it was used in, unconverted.
            spent.map((s) => (
              <div key={s.currency} className="font-figure text-[13px]">
                <Money minor={s.allMinor} currency={s.currency} />
              </div>
            ))
          ) : (
            <span className="font-figure text-[13.5px] text-muted-foreground">
              —
            </span>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("action.edit")}
          className={cn(!canEdit && "invisible")}
          onClick={() => onEdit(m)}
        >
          <PencilIcon />
        </Button>
      </div>
      {own && others.length > 0 && (
        <OtherCurrencies
          text={
            offCurrency > 0
              ? t("money.offCurrency", {
                  count: offCurrency,
                  currency: own.currency,
                })
              : t("money.otherCurrencies", { currency: own.currency })
          }
          amounts={others
            .map((s) => f.money(s.allMinor, s.currency))
            .join(", ")}
          review={offCurrency > 0}
        />
      )}
    </Tag>
  )
})

/** Marks a sum that leaves out records without a rate for their day. */
function NoRate() {
  const { t } = useI18n()
  return (
    <span title={t("payments.noRate")}>
      ≈ <span className="sr-only">{t("payments.noRate")}</span>
    </span>
  )
}

/** A card's money in other currencies, linked to the records to fix. */
function OtherCurrencies({
  text,
  amounts,
  review,
}: {
  text: string
  amounts: string
  review: boolean
}) {
  const body = (
    <>
      <TriangleAlertIcon className="mt-px size-3.5 shrink-0" strokeWidth={2} />
      <span>
        {text} · <span className="font-figure">{amounts}</span>
      </span>
    </>
  )
  const style =
    "ml-12 flex items-start gap-1.5 self-start rounded-lg text-[12px] text-warning"
  return review ? (
    <Link
      to="/payments"
      search={{ view: "review" }}
      className={cn(
        style,
        "hover:underline focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
      )}
    >
      {body}
    </Link>
  ) : (
    <p className={style}>{body}</p>
  )
}

export function MethodDialog({
  open,
  method,
  used,
  onOpenChange,
}: {
  open: boolean
  method?: PaymentMethod
  /** Currencies already recorded on the card, offered in its picker. */
  used?: string[]
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={method ? methodLabel(method) : t("money.addMethod")}
    >
      {open && (
        <MethodForm
          key={method?.id ?? "new"}
          method={method}
          used={used}
          onDone={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialog>
  )
}

export function MethodForm({
  method,
  used = [],
  onDone,
}: {
  method?: PaymentMethod
  used?: string[]
  onDone: () => void
}) {
  const { t } = useI18n()
  const canEdit = useCanEdit()
  const { data: catalog } = useCatalog()
  const { data: spending } = useSpendingCatalogScoped()
  const reporting = catalog?.settings.reportingCurrency ?? "USD"
  const [label, setLabel] = useState(method?.label ?? "")
  const [kind, setKind] = useState<MethodKind>(method?.kind ?? "card")
  const [institution, setInstitution] = useState(method?.institution ?? "")
  const [last4, setLast4] = useState(method?.last4 ?? "")
  // A new card starts in the reporting currency, in plain sight; a card
  // saved without one keeps asking.
  const [currency, setCurrency] = useState<string | null>(
    method ? method.currency : reporting
  )
  // A card that draws on an account is charged in that account's currency.
  const account = method?.accountId
    ? spending?.accounts.find((a) => a.id === method.accountId)
    : undefined
  const currencies = [
    ...new Set([
      ...(currency ? [currency] : []),
      ...used,
      reporting,
      ...COMMON_CURRENCIES,
    ]),
  ]
  const needsCurrency = CURRENCY_REQUIRED.has(kind) && !currency
  const save = useWrite(
    (body: object) =>
      method ? api.updateMethod(method.id, body) : api.createMethod(body),
    { success: t("form.saved") }
  )
  const remove = useWrite(() => api.deleteMethod(method!.id), {
    success: t("form.saved"),
  })
  const restore = useWrite(
    () => api.updateMethod(method!.id, { archived: false }),
    { success: t("form.saved") }
  )
  // A form closed meanwhile closes nothing: another may be open by then.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!label.trim()) return
        if (needsCurrency) return
        try {
          await save.mutateAsync({
            label,
            kind,
            institution,
            last4: last4 || null,
            ...(account ? {} : { currency }),
          })
          if (alive.current) onDone()
        } catch {
          // The write said why in a toast; the form stays as it was.
        }
      }}
    >
      <FieldGroup className="gap-4">
        {method?.archivedAt && canEdit && (
          <div className="flex items-center gap-3 rounded-lg bg-wash px-3 py-2 text-[13px] text-muted-foreground">
            <span className="min-w-0 flex-1">{t("money.methodArchived")}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={restore.isPending || save.isPending || remove.isPending}
              onClick={async () => {
                try {
                  await restore.mutateAsync(undefined)
                  if (alive.current) onDone()
                } catch {
                  // The write said why in a toast.
                }
              }}
            >
              <ArchiveRestoreIcon /> {t("action.unarchive")}
            </Button>
          </div>
        )}
        <div className="grid grid-cols-[1fr_9rem] gap-3">
          <Field>
            <FieldLabel htmlFor="mt-label">{t("form.label")}</FieldLabel>
            <Input
              id="mt-label"
              maxLength={TEXT_MAX.methodLabel}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t("money.methodPlaceholder")}
              autoFocus
              required
            />
          </Field>
          <Field>
            <FieldLabel>{t("money.kindLabel")}</FieldLabel>
            <Select
              value={kind}
              onValueChange={(v) => setKind(v as MethodKind)}
            >
              <SelectTrigger className="w-full">
                <SelectValue>
                  {(v: string) => t(`money.kind.${v}` as MessageKey)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {METHOD_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {t(`money.kind.${k}` as MessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <Field>
            <FieldLabel htmlFor="mt-inst">{t("money.institution")}</FieldLabel>
            <Input
              id="mt-inst"
              maxLength={TEXT_MAX.institution}
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="T-Bank, Revolut…"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="mt-last4">{t("money.last4")}</FieldLabel>
            <Input
              id="mt-last4"
              inputMode="numeric"
              placeholder="1234"
              maxLength={4}
              value={last4}
              onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))}
              className="font-figure"
            />
          </Field>
        </div>
        <Field data-invalid={needsCurrency || undefined}>
          <FieldLabel>{t("money.cardCurrency")}</FieldLabel>
          <Select
            value={account ? account.currency : (currency ?? MULTI)}
            disabled={!!account}
            onValueChange={(v) =>
              setCurrency(v === MULTI ? null : (v as string))
            }
          >
            <SelectTrigger className="w-full" aria-invalid={needsCurrency}>
              <SelectValue>
                {(v: string) =>
                  v === MULTI
                    ? CURRENCY_REQUIRED.has(kind)
                      ? t("money.currencyPick")
                      : t("money.multiCurrency")
                    : v
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {currencies.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
              {!CURRENCY_REQUIRED.has(kind) && (
                <SelectItem value={MULTI}>
                  {t("money.multiCurrency")}
                </SelectItem>
              )}
            </SelectContent>
          </Select>
          <FieldDescription>
            {account
              ? t("money.cardCurrencyLinked", { name: account.name })
              : t("money.cardCurrencyHint")}
          </FieldDescription>
        </Field>
        {/* Editing, on a phone: saving takes the whole first row, and
            deleting and cancelling share the second in equal halves, so no
            language's words push a button past the edge. From sm up, one
            row with deleting apart on the left. */}
        <DialogFooter
          className={cn(
            method && "flex-row flex-wrap sm:flex-nowrap sm:items-center"
          )}
        >
          {method && (
            <Button
              type="button"
              variant="ghost"
              className="flex-1 text-negative sm:mr-auto sm:flex-none"
              disabled={restore.isPending || save.isPending || remove.isPending}
              onClick={async () => {
                try {
                  await remove.mutateAsync(undefined)
                  if (alive.current) onDone()
                } catch {
                  // The write said why in a toast.
                }
              }}
            >
              <Trash2Icon /> {t("action.delete")}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            className={cn(method && "flex-1 sm:flex-none")}
            onClick={onDone}
          >
            {t("action.cancel")}
          </Button>
          <Button
            type="submit"
            className={cn(
              method && "order-first basis-full sm:order-none sm:basis-auto"
            )}
            disabled={
              save.isPending ||
              restore.isPending ||
              remove.isPending ||
              needsCurrency ||
              (last4.length > 0 && last4.length !== 4)
            }
          >
            {method ? t("action.saveChanges") : t("action.create")}
          </Button>
        </DialogFooter>
      </FieldGroup>
    </form>
  )
}
