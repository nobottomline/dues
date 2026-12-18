import { useVirtualizer } from "@tanstack/react-virtual"
import {
  Trash2Icon,
  XIcon,
  ArrowRightLeftIcon,
  TagIcon,
  CircleDotIcon,
  CreditCardIcon,
  SearchIcon,
  UserRoundIcon,
} from "lucide-react"
import { useMemo, useRef, useState, type ReactNode } from "react"
import type { LedgerRow } from "@shared/analytics"
import { PAYMENT_STATUSES } from "@shared/domain"
import { EntityPicker, type PickerOption } from "@/components/app/entity-picker"
import { methodLabel } from "@/components/app/money-chips"
import { ResponsiveDialog } from "@/components/app/responsive-dialog"
import { SelectionDock } from "@/components/app/selection-dock"
import { ServiceMark } from "@/components/app/service-mark"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useLookups, useWrite } from "@/lib/queries"
import { type Lookups } from "@/features/payments/shared"

const SEARCH_MENU_FROM = 30
const BULK_ROW_HEIGHT = 32

type BulkOption = { id: string; label: string; search: string }

function BulkSearchMenu({
  title,
  icon,
  options,
  onSelect,
  footer,
}: {
  title: string
  icon: ReactNode
  options: BulkOption[]
  onSelect: (id: string) => void
  footer: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" size="sm" title={title} />}
      >
        {icon}
        <span className="sr-only @4xl/bar:not-sr-only">{title}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 gap-1.5 p-1.5">
        {open && (
          <BulkSearchMenuBody
            options={options}
            onSelect={(id) => {
              onSelect(id)
              setOpen(false)
            }}
            footer={footer(() => setOpen(false))}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

function BulkSearchMenuBody({
  options,
  onSelect,
  footer,
}: {
  options: BulkOption[]
  onSelect: (id: string) => void
  footer: ReactNode
}) {
  const { t } = useI18n()
  const [query, setQuery] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((o) => o.search.includes(q))
  }, [options, query])
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => BULK_ROW_HEIGHT,
    overscan: 6,
  })
  return (
    <>
      <div className="flex h-8 items-center gap-1.5 rounded-lg border border-foreground/12 bg-card px-2 dark:bg-wash">
        <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            scrollRef.current?.scrollTo({ top: 0 })
          }}
          placeholder={t("picker.search")}
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          autoFocus
        />
      </div>
      {filtered.length === 0 ? (
        <div className="px-2.5 py-4 text-center text-xs text-muted-foreground">
          {t("command.empty")}
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="no-scrollbar max-h-56 overflow-y-auto overscroll-contain"
        >
          <div
            className="relative w-full"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualizer.getVirtualItems().map((vRow) => {
              const item = filtered[vRow.index]
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  className="absolute inset-x-0 top-0 flex h-8 w-full items-center rounded-lg px-2.5 text-left text-sm transition-colors outline-none hover:bg-wash focus-visible:bg-wash"
                  style={{ transform: `translateY(${vRow.start}px)` }}
                >
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
      <div className="mx-1.5 my-0.5 h-px bg-foreground/8" />
      <div className="flex flex-col">{footer}</div>
    </>
  )
}

export function BulkBar({
  rows,
  onClear,
  onMove,
  onPlan,
  onDelete,
}: {
  rows: LedgerRow[]
  onClear: () => void
  onMove: () => void
  onPlan: () => void
  onDelete: () => void
}) {
  const { t } = useI18n()
  const lookups = useLookups()
  const update = useWrite(
    (args: { ids: string[]; patch: object }) =>
      api.bulkUpdatePayments(args.ids, args.patch),
    {
      success: (r) => t("payments.updated", { count: r.updated }),
    }
  )
  const serviceIds = useMemo(
    () =>
      new Set(rows.map((r) => lookups.accounts.get(r.accountId)?.serviceId)),
    [rows, lookups]
  )
  const activeMethods = useMemo<BulkOption[]>(() => {
    const out: BulkOption[] = []
    for (const m of lookups.catalog?.methods ?? []) {
      if (m.archivedAt) continue
      const label = methodLabel(m)
      out.push({ id: m.id, label, search: label.toLowerCase() })
    }
    return out
  }, [lookups.catalog?.methods])
  const activeParties = useMemo<BulkOption[]>(() => {
    const out: BulkOption[] = []
    for (const p of lookups.catalog?.parties ?? []) {
      if (p.archivedAt) continue
      out.push({ id: p.id, label: p.name, search: p.name.toLowerCase() })
    }
    return out
  }, [lookups.catalog?.parties])
  const hasTopUp = useMemo(() => rows.some((r) => r.kind === "top_up"), [rows])
  const rowIds = () => rows.map((r) => r.id)

  // The spacer keeps the last rows clear of the bar on a phone, where it can
  // wrap to two lines above the tab bar. Labels show as the bar itself grows
  // (it is narrower beside an open sidebar), not as the window does.
  return (
    <>
      <div
        aria-hidden
        className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden"
      />
      <SelectionDock>
        {/* The outer box is the query container: its width is the bar's,
            border and padding included. */}
        <div
          data-slot="bulk-bar"
          className="@container/bar w-full max-w-2xl animate-rise lg:max-w-3xl 2xl:max-w-4xl"
        >
          <div className="flex flex-wrap items-center gap-1 rounded-3xl glass p-1.5 pl-4 max-sm:gap-0.5 max-sm:[&_[data-slot=button]]:px-2">
            <span className="mr-auto tabular text-sm font-medium">
              {t("payments.selected", { count: rows.length })}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={onMove}
              title={t("action.moveTo")}
            >
              <ArrowRightLeftIcon />
              <span className="sr-only @3xl/bar:not-sr-only">
                {t("action.moveTo")}
              </span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onPlan}
              title={t("action.setPlan")}
              disabled={serviceIds.size !== 1}
            >
              <TagIcon />
              <span className="sr-only @3xl/bar:not-sr-only">
                {t("action.setPlan")}
              </span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    title={t("action.setStatus")}
                  />
                }
              >
                <CircleDotIcon />
                <span className="sr-only @3xl/bar:not-sr-only">
                  {t("action.setStatus")}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {PAYMENT_STATUSES.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onClick={() =>
                      update.mutate({
                        ids: rowIds(),
                        patch: { status: s },
                      })
                    }
                  >
                    {t(`status.${s}`)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {activeMethods.length > SEARCH_MENU_FROM ? (
              <BulkSearchMenu
                title={t("money.setMethod")}
                icon={<CreditCardIcon />}
                options={activeMethods}
                onSelect={(id) =>
                  update.mutate({
                    ids: rowIds(),
                    patch: { methodId: id, fromBalance: false },
                  })
                }
                footer={(close) => (
                  <>
                    {!hasTopUp && (
                      <button
                        type="button"
                        onClick={() => {
                          update.mutate({
                            ids: rowIds(),
                            patch: {
                              fromBalance: true,
                              methodId: null,
                              reimburseById: null,
                              budgetId: null,
                              offBudget: false,
                            },
                          })
                          close()
                        }}
                        className="flex h-8 w-full items-center rounded-lg px-2.5 text-left text-sm transition-colors outline-none hover:bg-wash focus-visible:bg-wash"
                      >
                        {t("form.fromBalance")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        update.mutate({
                          ids: rowIds(),
                          patch: { methodId: null, fromBalance: false },
                        })
                        close()
                      }}
                      className="flex h-8 w-full items-center rounded-lg px-2.5 text-left text-sm transition-colors outline-none hover:bg-wash focus-visible:bg-wash"
                    >
                      {t("money.noMethod")}
                    </button>
                  </>
                )}
              />
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="sm"
                      title={t("money.setMethod")}
                    />
                  }
                >
                  <CreditCardIcon />
                  <span className="sr-only @4xl/bar:not-sr-only">
                    {t("money.setMethod")}
                  </span>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-56">
                  {activeMethods.map((m) => (
                    <DropdownMenuItem
                      key={m.id}
                      onClick={() =>
                        update.mutate({
                          ids: rowIds(),
                          patch: { methodId: m.id, fromBalance: false },
                        })
                      }
                    >
                      {m.label}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  {!hasTopUp && (
                    <DropdownMenuItem
                      onClick={() =>
                        update.mutate({
                          ids: rowIds(),
                          patch: {
                            fromBalance: true,
                            methodId: null,
                            reimburseById: null,
                            budgetId: null,
                            offBudget: false,
                          },
                        })
                      }
                    >
                      {t("form.fromBalance")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={() =>
                      update.mutate({
                        ids: rowIds(),
                        patch: { methodId: null, fromBalance: false },
                      })
                    }
                  >
                    {t("money.noMethod")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {activeParties.length > SEARCH_MENU_FROM ? (
              <BulkSearchMenu
                title={t("money.reimbursedBy")}
                icon={<UserRoundIcon />}
                options={activeParties}
                onSelect={(id) =>
                  update.mutate({
                    ids: rowIds(),
                    patch: { reimburseById: id },
                  })
                }
                footer={(close) => (
                  <button
                    type="button"
                    onClick={() => {
                      update.mutate({
                        ids: rowIds(),
                        patch: { reimburseById: null },
                      })
                      close()
                    }}
                    className="flex h-8 w-full items-center rounded-lg px-2.5 text-left text-sm transition-colors outline-none hover:bg-wash focus-visible:bg-wash"
                  >
                    {t("money.noParty")}
                  </button>
                )}
              />
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="sm"
                      title={t("money.reimbursedBy")}
                    />
                  }
                >
                  <UserRoundIcon />
                  <span className="sr-only @4xl/bar:not-sr-only">
                    {t("money.reimbursedBy")}
                  </span>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-56">
                  {activeParties.map((p) => (
                    <DropdownMenuItem
                      key={p.id}
                      onClick={() =>
                        update.mutate({
                          ids: rowIds(),
                          patch: { reimburseById: p.id },
                        })
                      }
                    >
                      {p.label}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() =>
                      update.mutate({
                        ids: rowIds(),
                        patch: { reimburseById: null },
                      })
                    }
                  >
                    {t("money.noParty")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={onDelete}
              aria-label={t("action.delete")}
              title={t("action.delete")}
              className="text-destructive hover:text-destructive"
            >
              <Trash2Icon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onClear}
              aria-label={t("action.clear")}
              title={t("action.clear")}
            >
              <XIcon />
            </Button>
          </div>
        </div>
      </SelectionDock>
    </>
  )
}

export function MoveDialog({
  open,
  rows,
  lookups,
  onClose,
}: {
  open: boolean
  rows: LedgerRow[]
  lookups: Lookups
  onClose: (done: boolean) => void
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(o) => !o && onClose(false)}
      title={t("action.moveTo")}
      description={t("payments.selected", { count: rows.length })}
    >
      {open && (
        <MoveDialogBody rows={rows} lookups={lookups} onClose={onClose} />
      )}
    </ResponsiveDialog>
  )
}

function MoveDialogBody({
  rows,
  lookups,
  onClose,
}: {
  rows: LedgerRow[]
  lookups: Lookups
  onClose: (done: boolean) => void
}) {
  const { t } = useI18n()
  const [target, setTarget] = useState<string>("")
  const move = useWrite(
    (args: { ids: string[]; accountId: string }) =>
      api.movePayments(args.ids, args.accountId),
    {
      success: (r) => t("payments.updated", { count: r.updated }),
    }
  )
  const options = useMemo<PickerOption[]>(() => {
    const out: PickerOption[] = []
    for (const s of lookups.catalog?.services ?? []) {
      const own = lookups.accountsByService.get(s.id)
      if (!own || own.length === 0) continue
      for (const a of own) {
        if (a.archivedAt) continue
        out.push({
          id: a.id,
          label: `${s.name} · ${a.label}`,
          hint: a.login && a.login !== a.label ? a.login : undefined,
          leading: <ServiceMark service={s} size="xs" />,
        })
      }
    }
    return out
  }, [lookups])

  const submit = async () => {
    const account = lookups.accounts.get(target)
    if (!account) return
    // The server keeps plans within a service and clears them across
    // services, atomically for the whole selection.
    try {
      await move.mutateAsync({ ids: rows.map((r) => r.id), accountId: target })
    } catch {
      return // Said by useWrite; the selection stays.
    }
    setTarget("")
    onClose(true)
  }

  return (
    <div className="flex flex-col gap-4">
      <EntityPicker
        options={options}
        value={target ? { id: target } : null}
        onChange={(v) => setTarget(v && "id" in v ? v.id : "")}
        placeholder={t("form.account")}
        label={t("form.account")}
        emptyLabel={t("command.empty")}
      />
      <DialogFooter>
        <Button variant="secondary" onClick={() => onClose(false)}>
          {t("action.cancel")}
        </Button>
        <Button
          disabled={!target || rows.length === 0 || move.isPending}
          onClick={submit}
        >
          {t("action.moveTo")}
        </Button>
      </DialogFooter>
    </div>
  )
}

export function PlanDialog({
  open,
  rows,
  lookups,
  onClose,
}: {
  open: boolean
  rows: LedgerRow[]
  lookups: Lookups
  onClose: (done: boolean) => void
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(o) => !o && onClose(false)}
      title={t("action.setPlan")}
      description={t("payments.selected", { count: rows.length })}
    >
      {open && (
        <PlanDialogBody rows={rows} lookups={lookups} onClose={onClose} />
      )}
    </ResponsiveDialog>
  )
}

function PlanDialogBody({
  rows,
  lookups,
  onClose,
}: {
  rows: LedgerRow[]
  lookups: Lookups
  onClose: (done: boolean) => void
}) {
  const { t } = useI18n()
  const [target, setTarget] = useState<string>("")
  const serviceId = lookups.accounts.get(rows[0]?.accountId ?? "")?.serviceId
  const plans = useMemo(
    () => (serviceId ? (lookups.plansByService.get(serviceId) ?? []) : []),
    [lookups.plansByService, serviceId]
  )
  const planOptions = useMemo<PickerOption[]>(
    () => plans.map((p) => ({ id: p.id, label: p.name })),
    [plans]
  )
  const save = useWrite(
    (args: { ids: string[]; patch: object }) =>
      api.bulkUpdatePayments(args.ids, args.patch),
    {
      success: (r) => t("payments.updated", { count: r.updated }),
    }
  )

  const submit = async () => {
    try {
      await save.mutateAsync({
        ids: rows.map((r) => r.id),
        patch: { planId: target === "none" ? null : target },
      })
    } catch {
      return // Said by useWrite; the selection stays.
    }
    setTarget("")
    onClose(true)
  }

  return (
    <div className="flex flex-col gap-4">
      {plans.length > SEARCH_MENU_FROM ? (
        <EntityPicker
          options={planOptions}
          value={target === "none" ? null : target ? { id: target } : null}
          onChange={(v) => setTarget(v && "id" in v ? v.id : "none")}
          placeholder={t("form.plan")}
          label={t("form.plan")}
          noneLabel={t("form.noPlan")}
          emptyLabel={t("command.empty")}
        />
      ) : (
        <Select value={target} onValueChange={(v) => setTarget(v as string)}>
          <SelectTrigger className="h-10! w-full">
            <SelectValue>
              {(v: string) =>
                v === "none"
                  ? t("form.noPlan")
                  : (lookups.plans.get(v)?.name ?? t("form.plan"))
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t("form.noPlan")}</SelectItem>
            {plans.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <DialogFooter>
        <Button variant="secondary" onClick={() => onClose(false)}>
          {t("action.cancel")}
        </Button>
        <Button disabled={!target || save.isPending} onClick={submit}>
          {t("action.save")}
        </Button>
      </DialogFooter>
    </div>
  )
}
