import { useMemo, useState, type FormEvent } from "react"
import {
  INTERVAL_UNITS,
  RENEWAL_MODES,
  type Account,
  type Plan,
  type RenewalMode,
  type Service,
  TEXT_MAX,
} from "@shared/domain"
import type { IntervalUnit } from "@shared/dates"
import { COMMON_CURRENCIES, parseAmount, toDecimalString } from "@shared/money"
import { SERVICE_PALETTE } from "@shared/palette"
import { webUrlProblem } from "@shared/web-url"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { DEFAULT_GRACE_DAYS } from "@shared/analytics"
import {
  Field,
  FieldError,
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
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useI18n } from "@/i18n"
import { api } from "@/lib/api"
import { useTemplates, useWrite } from "@/lib/queries"
import { cn } from "@/lib/utils"
import {
  CATALOG,
  searchCatalog,
  type CatalogCategory,
  type CatalogEntry,
} from "@shared/catalog"
import { IconPicker, type PendingIcon } from "./icon-picker"
import { DatePicker } from "./date-picker"
import { MethodPicker, PartyPicker } from "./money-pickers"
import { ServiceMark } from "./service-mark"
import { ResponsiveDialog } from "./responsive-dialog"

function FormActions({
  onCancel,
  pending,
  label,
}: {
  onCancel: () => void
  pending: boolean
  label: string
}) {
  const { t } = useI18n()
  return (
    <DialogFooter>
      <Button type="button" variant="secondary" onClick={onCancel}>
        {t("action.cancel")}
      </Button>
      <Button type="submit" disabled={pending}>
        {label}
      </Button>
    </DialogFooter>
  )
}

export function ServiceDialog({
  open,
  onOpenChange,
  service,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  service?: Service
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={service ? service.name : t("action.addService")}
    >
      {open && (
        <ServiceForm
          key={service?.id ?? "new"}
          service={service}
          onDone={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialog>
  )
}

function ServiceForm({
  service,
  onDone,
}: {
  service?: Service
  onDone: () => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState(service?.name ?? "")
  const [website, setWebsite] = useState(service?.website ?? "")
  // A value saved before addresses were checked is kept while it is left
  // alone, so it never blocks another edit; a changed one is checked, and
  // shown once a save was tried.
  const websiteChanged = website.trim() !== (service?.website ?? "").trim()
  const [triedSave, setTriedSave] = useState(false)
  const websiteProblem = websiteChanged
    ? webUrlProblem(website, TEXT_MAX.website)
    : null
  const [category, setCategory] = useState(service?.category ?? "")
  const [color, setColor] = useState(service?.color ?? SERVICE_PALETTE[0])
  const [notes, setNotes] = useState(service?.notes ?? "")
  const [grace, setGrace] = useState(
    service?.graceDays == null ? "" : String(service.graceDays)
  )
  const graceDays =
    grace.trim() === ""
      ? null
      : Math.min(60, Math.max(0, Math.round(Number(grace) || 0)))
  const [icon, setIcon] = useState<string | null>(service?.icon ?? null)
  const [pending, setPending] = useState<PendingIcon | null>(null)
  // Set once creation succeeded, so a failed icon upload retries only the upload.
  const [createdId, setCreatedId] = useState<string | null>(null)
  const save = useWrite(
    async (body: object) => {
      let id = service?.id ?? createdId
      if (service) await api.updateService(service.id, body)
      else if (!id) {
        id = (await api.createService(body)).id
        setCreatedId(id)
      }
      // A picture chosen before the service existed is attached now.
      if (!service && pending && id)
        await api.uploadServiceIcon(id, pending.data)
      return id
    },
    { success: t("form.saved"), steps: "several" }
  )
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setTriedSave(true)
    if (!name.trim() || websiteProblem) return
    // "custom" is owned by the upload/fetch endpoints, never sent as a value.
    const iconField = icon === "custom" ? {} : { icon }
    try {
      await save.mutateAsync({
        name,
        ...(websiteChanged ? { website } : {}),
        category,
        color,
        notes,
        graceDays,
        ...iconField,
      })
    } catch {
      return // Said by useWrite; the form keeps what was entered.
    }
    onDone()
  }
  const applyTemplate = (entry: CatalogEntry) => {
    setName(entry.name)
    setWebsite(entry.website)
    setCategory(CATEGORY_LABEL[entry.category])
    setPending(null)
    setIcon(entry.icon ? `si:${entry.icon}` : null)
  }
  return (
    <form onSubmit={submit}>
      <FieldGroup className="gap-4">
        {!service && <CatalogPicker onPick={applyTemplate} />}
        <Field>
          <FieldLabel htmlFor="sf-name">{t("form.name")}</FieldLabel>
          <Input
            id="sf-name"
            maxLength={TEXT_MAX.serviceName}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("form.servicePlaceholder")}
            required
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={triedSave && !!websiteProblem}>
            <FieldLabel htmlFor="sf-web">{t("form.website")}</FieldLabel>
            {/* Not type="url": the browser would refuse "example.com",
                which is stored as https. */}
            <Input
              id="sf-web"
              maxLength={TEXT_MAX.website}
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={triedSave && !!websiteProblem}
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://"
            />
            {triedSave && websiteProblem && (
              <FieldError>
                {websiteProblem === "tooLong"
                  ? t("form.webAddressTooLong")
                  : t("form.webAddressInvalid")}
              </FieldError>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor="sf-cat">{t("form.category")}</FieldLabel>
            <Input
              id="sf-cat"
              maxLength={TEXT_MAX.category}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={t("form.categoryPlaceholder")}
            />
          </Field>
        </div>
        <Field>
          <FieldLabel>{t("icon.title")}</FieldLabel>
          <IconPicker
            service={service}
            name={name}
            color={color}
            website={website}
            value={icon}
            onChange={setIcon}
            pending={pending}
            onPending={setPending}
          />
        </Field>
        <Field>
          <FieldLabel>{t("form.color")}</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {SERVICE_PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                aria-label={c}
                className={cn(
                  "size-7 rounded-full ring-offset-2 ring-offset-popover transition-transform outline-none hover:scale-110 focus-visible:ring-3 focus-visible:ring-ring/40",
                  color === c && "ring-2 ring-foreground"
                )}
                style={{ background: c }}
              />
            ))}
          </div>
        </Field>
        <Field>
          <FieldLabel htmlFor="sf-grace">{t("form.graceDays")}</FieldLabel>
          <Input
            id="sf-grace"
            inputMode="numeric"
            value={grace}
            onChange={(e) =>
              setGrace(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))
            }
            placeholder={String(DEFAULT_GRACE_DAYS)}
            className="w-24"
          />
          <FieldDescription>
            {t("form.graceHint", { days: DEFAULT_GRACE_DAYS })}
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="sf-notes">{t("form.notes")}</FieldLabel>
          <Textarea
            id="sf-notes"
            maxLength={TEXT_MAX.notes}
            placeholder={t("form.notePlaceholder")}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        <FormActions
          onCancel={onDone}
          pending={save.isPending}
          label={service ? t("action.saveChanges") : t("action.create")}
        />
      </FieldGroup>
    </form>
  )
}

export function AccountDialog({
  open,
  onOpenChange,
  serviceId,
  account,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  serviceId: string
  account?: Account
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={account ? account.label : t("action.addAccount")}
    >
      {open && (
        <AccountForm
          key={account?.id ?? "new"}
          serviceId={serviceId}
          account={account}
          onDone={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialog>
  )
}

function AccountForm({
  serviceId,
  account,
  onDone,
}: {
  serviceId: string
  account?: Account
  onDone: () => void
}) {
  const { t } = useI18n()
  const [label, setLabel] = useState(account?.label ?? "")
  const [login, setLogin] = useState(account?.login ?? "")
  const [renewal, setRenewal] = useState<RenewalMode>(
    account?.renewal ?? "manual"
  )
  const [unit, setUnit] = useState<IntervalUnit>(
    account?.intervalUnit ?? "month"
  )
  const [count, setCount] = useState(String(account?.intervalCount ?? 1))
  const [notes, setNotes] = useState(account?.notes ?? "")
  const [defaultMethodId, setDefaultMethodId] = useState<string | null>(
    account?.defaultMethodId ?? null
  )
  const [reimburseById, setReimburseById] = useState<string | null>(
    account?.reimburseById ?? null
  )
  const [kyc, setKyc] = useState(account?.kycVerified ?? false)
  const [creating, setCreating] = useState(0)
  const onBusy = (busy: boolean) =>
    setCreating((n) => Math.max(0, n + (busy ? 1 : -1)))
  const [banned, setBanned] = useState(account?.banned ?? false)
  const [bannedOn, setBannedOn] = useState(account?.bannedOn ?? "")
  const save = useWrite(
    (body: object) =>
      account
        ? api.updateAccount(account.id, body)
        : api.createAccount({ ...body, serviceId }),
    { success: t("form.saved") }
  )
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!label.trim()) return
    try {
      await save.mutateAsync({
        label,
        login,
        renewal,
        intervalUnit: unit,
        intervalCount: Math.max(1, Number(count) || 1),
        notes,
        kycVerified: kyc,
        defaultMethodId,
        reimburseById,
        banned,
        bannedOn: banned && bannedOn ? bannedOn : null,
      })
    } catch {
      return // Said by useWrite; the form keeps what was entered.
    }
    onDone()
  }
  return (
    <form onSubmit={submit}>
      <FieldGroup className="gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="af-label">{t("form.label")}</FieldLabel>
            <Input
              id="af-label"
              maxLength={TEXT_MAX.accountLabel}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t("form.accountPlaceholder")}
              autoFocus
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="af-login">{t("form.login")}</FieldLabel>
            <Input
              id="af-login"
              maxLength={TEXT_MAX.login}
              placeholder="name@example.com"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              autoComplete="off"
            />
            <FieldDescription>{t("form.loginHint")}</FieldDescription>
          </Field>
        </div>
        <Field>
          <FieldLabel>{t("form.renewal")}</FieldLabel>
          <Select
            value={renewal}
            onValueChange={(v) => setRenewal(v as RenewalMode)}
          >
            <SelectTrigger className="w-full">
              <SelectValue>
                {(v: string) => t(`renewal.${v as RenewalMode}`)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {RENEWAL_MODES.map((m) => (
                <SelectItem key={m} value={m}>
                  {t(`renewal.${m}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel>{t("form.interval")}</FieldLabel>
          <div className="grid grid-cols-[5rem_1fr] gap-3">
            <Input
              inputMode="numeric"
              value={count}
              onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))}
              aria-label={t("form.interval")}
            />
            <Select
              value={unit}
              onValueChange={(v) => setUnit(v as IntervalUnit)}
            >
              <SelectTrigger className="w-full">
                <SelectValue>
                  {(v: string) => t(`interval.${v as IntervalUnit}`)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {INTERVAL_UNITS.map((u) => (
                  <SelectItem key={u} value={u}>
                    {t(`interval.${u}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="af-method">
              {t("money.defaultMethod")}
            </FieldLabel>
            <MethodPicker
              id="af-method"
              value={defaultMethodId}
              onChange={setDefaultMethodId}
              onBusyChange={onBusy}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="af-party">
              {t("money.reimbursedBy")}
            </FieldLabel>
            <PartyPicker
              id="af-party"
              value={reimburseById}
              onChange={setReimburseById}
              onBusyChange={onBusy}
            />
            <FieldDescription>{t("money.accountPartyHint")}</FieldDescription>
          </Field>
        </div>
        <div className="flex flex-col gap-3 rounded-2xl border border-foreground/8 px-3.5 py-3">
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>{t("account.kyc")}</span>
            <Switch checked={kyc} onCheckedChange={setKyc} />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>{t("account.banned")}</span>
            <Switch checked={banned} onCheckedChange={setBanned} />
          </label>
          {banned && (
            <Field>
              <FieldLabel htmlFor="af-banned-on">
                {t("account.bannedOn")}
              </FieldLabel>
              <DatePicker
                id="af-banned-on"
                value={bannedOn}
                onChange={setBannedOn}
                clearable
              />
              <FieldDescription>{t("account.bannedHint")}</FieldDescription>
            </Field>
          )}
        </div>
        <Field>
          <FieldLabel htmlFor="af-notes">{t("form.notes")}</FieldLabel>
          <Textarea
            id="af-notes"
            maxLength={TEXT_MAX.notes}
            placeholder={t("form.notePlaceholder")}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        <FormActions
          onCancel={onDone}
          pending={save.isPending || creating > 0}
          label={account ? t("action.saveChanges") : t("action.create")}
        />
      </FieldGroup>
    </form>
  )
}

export function PlanDialog({
  open,
  onOpenChange,
  serviceId,
  plan,
  nextRank,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  serviceId: string
  plan?: Plan
  nextRank: number
}) {
  const { t } = useI18n()
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={plan ? plan.name : t("action.addPlan")}
      description={t("service.plansHint")}
    >
      {open && (
        <PlanForm
          key={plan?.id ?? "new"}
          serviceId={serviceId}
          plan={plan}
          nextRank={nextRank}
          onDone={() => onOpenChange(false)}
        />
      )}
    </ResponsiveDialog>
  )
}

function PlanForm({
  serviceId,
  plan,
  nextRank,
  onDone,
}: {
  serviceId: string
  plan?: Plan
  nextRank: number
  onDone: () => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState(plan?.name ?? "")
  const [rank, setRank] = useState(String(plan?.rank ?? nextRank))
  const [currency, setCurrency] = useState(plan?.currency ?? "USD")
  const [price, setPrice] = useState(
    plan?.priceMinor != null && plan.currency
      ? toDecimalString(plan.priceMinor, plan.currency)
      : ""
  )
  const save = useWrite(
    (body: object) =>
      plan
        ? api.updatePlan(plan.id, body)
        : api.createPlan({ ...body, serviceId }),
    { success: t("form.saved") }
  )
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const priceMinor = price ? parseAmount(price, currency) : null
    try {
      await save.mutateAsync({
        name,
        rank: Number(rank) || 0,
        priceMinor,
        currency: priceMinor === null ? null : currency,
      })
    } catch {
      return // Said by useWrite; the form keeps what was entered.
    }
    onDone()
  }
  return (
    <form onSubmit={submit}>
      <FieldGroup className="gap-4">
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <Field>
            <FieldLabel htmlFor="plf-name">{t("form.name")}</FieldLabel>
            <Input
              id="plf-name"
              maxLength={TEXT_MAX.planName}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("form.planPlaceholder")}
              autoFocus
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="plf-rank">{t("form.rank")}</FieldLabel>
            <Input
              id="plf-rank"
              inputMode="numeric"
              value={rank}
              onChange={(e) => setRank(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="plf-price">
            {t("form.listPrice")}{" "}
            <span className="font-normal text-muted-foreground">
              · {t("common.optional")}
            </span>
          </FieldLabel>
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <Input
              id="plf-price"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="20"
            />
            <Select
              value={currency}
              onValueChange={(v) => setCurrency(v as string)}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {COMMON_CURRENCIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Field>
        <FormActions
          onCancel={onDone}
          pending={save.isPending}
          label={plan ? t("action.saveChanges") : t("action.create")}
        />
      </FieldGroup>
    </form>
  )
}

const CATEGORY_LABEL: Record<CatalogCategory, string> = {
  ai: "AI",
  video: "Video",
  music: "Music",
  cloud: "Cloud",
  developer: "Developer tools",
  hosting: "Hosting",
  design: "Design",
  productivity: "Productivity",
  security: "Security",
  games: "Games",
  social: "Social",
  learning: "Learning",
  health: "Health",
}

const POPULAR = [
  "youtube-premium",
  "netflix",
  "spotify",
  "chatgpt",
  "claude",
  "cursor",
  "icloud",
  "telegram-premium",
  "yandex-plus",
  "github",
  "notion",
  "figma",
]

const POPULAR_ENTRIES: CatalogEntry[] = POPULAR.map((id) =>
  CATALOG.find((e) => e.id === id)
).filter((e): e is CatalogEntry => Boolean(e))

/** Quick start from a popular service: fills name, site, category and icon. */
function CatalogPicker({ onPick }: { onPick: (entry: CatalogEntry) => void }) {
  const { t } = useI18n()
  const [query, setQuery] = useState("")
  const { data: templates } = useTemplates()
  const hex = useMemo(
    () => new Map((templates ?? []).map((e) => [e.id, e.hex])),
    [templates]
  )
  const results = useMemo(
    () =>
      (query.trim() ? searchCatalog(query, 12) : POPULAR_ENTRIES).map((e) => ({
        ...e,
        hex: hex.get(e.id) ?? null,
      })),
    [query, hex]
  )
  return (
    <div className="rounded-2xl border border-foreground/8 p-2">
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("catalog.search")}
        className="mb-2 h-8"
        autoFocus
      />
      <div className="grid grid-cols-3 gap-1 sm:grid-cols-4">
        {results.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => onPick(entry)}
            className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition-colors outline-none hover:bg-wash focus-visible:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <CatalogMark entry={entry} />
            <span className="truncate">{entry.name}</span>
          </button>
        ))}
        {results.length === 0 && (
          <p className="col-span-full py-3 text-center text-[12px] text-muted-foreground">
            {t("catalog.none")}
          </p>
        )}
      </div>
    </div>
  )
}

export function CatalogMark({
  entry,
  size = "sm",
}: {
  entry: CatalogEntry & { hex?: string | null }
  size?: "xs" | "sm"
}) {
  return (
    <ServiceMark
      size={size}
      service={{
        id: entry.id,
        name: entry.name,
        color: "#6B645B",
        icon: entry.icon ? `si:${entry.icon}` : null,
        iconVersion: null,
        iconBg: entry.hex ?? null,
      }}
    />
  )
}
