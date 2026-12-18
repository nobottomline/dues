import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { defaultFilter } from "cmdk"
import {
  ArrowLeftRightIcon,
  CoinsIcon,
  CreditCardIcon,
  FileUpIcon,
  HandCoinsIcon,
  type LucideIcon,
  MonitorIcon,
  MoonIcon,
  PackagePlusIcon,
  PanelLeftIcon,
  PlusIcon,
  ReceiptTextIcon,
  SearchIcon,
  SunIcon,
  SunMoonIcon,
} from "lucide-react"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { toast } from "@/lib/toast"
import { isLive, type LedgerRow } from "@shared/analytics"
import { today } from "@shared/dates"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer"
import { Kbd } from "@/components/ui/kbd"
import { useSidebar } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { useTheme, type ThemeMode } from "@/components/theme-provider"
import { useIsMobile } from "@/hooks/use-mobile"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api, type Me } from "@/lib/api"
import { useFormat } from "@/lib/format"
import { lazyComponent } from "@/lib/lazy-component"
import {
  keys,
  useBadges,
  useCanEdit,
  useCatalog,
  useLedgerSummary,
  useLookups,
  useMe,
  useSwitchWorkspace,
} from "@/lib/queries"
import { cn } from "@/lib/utils"
import { currentWorkspace } from "@/lib/workspace"
import { useSettingsSections } from "@/pages/settings-index"
import { PAYMENTS_QUERY_MAX } from "@/router"
import { NAV } from "./app-shell"
import { ChunkBoundary } from "./chunk-boundary"
import { Money } from "./money"
import { methodLabel } from "./money-pickers"
import {
  renewalPrefill,
  usePaymentDialog,
  useRenewOpener,
} from "./payment-dialog"
import { ResponsiveDialog } from "./responsive-dialog"
import { ServiceMark } from "./service-mark"
import { AccountStatusBadge, PaymentStatusBadge } from "./status"
import {
  pathAfterSwitch,
  ROLE_LABEL,
  WorkspaceAvatar,
} from "./workspace-switcher"

/*
 * Search (⌘K): one field over everything a person can reach or do, with
 * the highlighted result described on the right. Results come from what
 * the app already holds (pages, settings, services, actions) and, as the
 * person types, from the server's payment search. The palette keeps one
 * size whatever it shows; on phones it is a tall sheet without the preview.
 */

const AddEntryForm = lazyComponent(() =>
  import("@/features/spending/add-entry").then((m) => m.AddEntryForm)
)
const ImportFlow = lazyComponent(() =>
  import("@/features/spending/import-flow").then((m) => m.ImportFlow)
)
const ServiceDialog = lazyComponent(() =>
  import("./entity-forms").then((m) => m.ServiceDialog)
)

type Sheet = "spending" | "import" | "service"
type Nested = "workspaces" | "theme"

type Preview =
  | { kind: "service"; serviceId: string }
  | { kind: "payment"; row: LedgerRow }
  | {
      kind: "page"
      icon: LucideIcon
      title: string
      about: string
      stat?: { label?: string; value: ReactNode }
    }
  | {
      kind: "action"
      icon: LucideIcon
      title: string
      about: string
      keys?: string[]
    }
  | { kind: "workspace"; workspace: Me["workspaces"][number]; current: boolean }

type Group =
  | "recent"
  | "upcoming"
  | "actions"
  | "pages"
  | "settings"
  | "services"
  | "theme"
  | "workspaces"
  | "payments"

type Entry = {
  /** cmdk's value: unique among the rows on screen. */
  value: string
  /** What "Recent" remembers; rows without one are not remembered. */
  id?: string
  group: Group
  label: string
  detail?: string
  keywords?: string[]
  icon: ReactNode
  trailing?: ReactNode
  /** What Enter does, for the footer. */
  verb: string
  run: Run
  /** Stays open: the row opens a list of its own. */
  opens?: Nested
  secondary?: { label: string; run: Run }
  checked?: boolean
  preview: Preview
}

/**
 * What a row does. One that opens a dialog returns a promise of its opener
 * (null when nothing should open): the palette stays up while the form's
 * code or data arrive, then closes as the dialog opens, in one frame, so the
 * dim behind them passes from one to the other instead of fading out and
 * back in (see `useScrimHandoff`).
 */
type Run = () => void | Promise<(() => void) | null>

const HEADINGS: Record<Group, MessageKey> = {
  recent: "command.recent",
  upcoming: "overview.upcoming",
  actions: "command.actions",
  pages: "command.navigation",
  settings: "nav.settings",
  services: "command.services",
  theme: "action.theme",
  workspaces: "workspace.title",
  payments: "nav.payments",
}

const PAGE_ABOUT: Record<string, MessageKey> = {
  "/": "command.about.overview",
  "/spending": "command.about.spending",
  "/subscriptions": "command.about.subscriptions",
  "/payments": "command.about.payments",
  "/money": "command.about.money",
  "/settings": "command.about.settings",
}

const THEMES: { mode: ThemeMode; label: MessageKey; icon: LucideIcon }[] = [
  { mode: "light", label: "theme.light", icon: SunIcon },
  { mode: "dark", label: "theme.dark", icon: MoonIcon },
  { mode: "system", label: "theme.system", icon: MonitorIcon },
]

/* The rows a person ran last, per workspace: a convenience of this browser. */
const RECENT_MAX = 5
const recentKey = () => `dues.command.recent.${currentWorkspace() ?? ""}`

function readRecent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(recentKey()) ?? "[]")
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : []
  } catch {
    return []
  }
}

function remember(id: string) {
  try {
    const next = [id, ...readRecent().filter((v) => v !== id)].slice(
      0,
      RECENT_MAX
    )
    localStorage.setItem(recentKey(), JSON.stringify(next))
  } catch {
    // Private mode: nothing is remembered.
  }
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

export function CommandMenu({
  open,
  onOpenChange,
  takeTyped,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** What was typed since opening, before the field had the focus. */
  takeTyped: () => string
}) {
  const { t } = useI18n()
  const mobile = useIsMobile()
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [serviceReady, setServiceReady] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const chunkError = useCallback(
    () =>
      toast.error(t("common.error"), {
        duration: 12_000,
        action: {
          label: t("action.reloadPage"),
          onClick: () => window.location.reload(),
        },
      }),
    [t]
  )

  // A form's code is fetched first; the palette stays up meanwhile. A
  // dialog mounted already open still animates in (`useEnteringOpen`).
  const prepareSheet = useCallback(
    async (which: Sheet): Promise<(() => void) | null> => {
      const load = {
        spending: AddEntryForm.preload,
        import: ImportFlow.preload,
        service: ServiceDialog.preload,
      }[which]
      try {
        await load()
      } catch {
        if (alive.current) chunkError()
        return null
      }
      if (!alive.current) return null
      if (which === "service") setServiceReady(true)
      return () => setSheet(which)
    },
    [chunkError]
  )

  const close = () => onOpenChange(false)
  // Search opens with its field focused, also when opened by touch (Base
  // UI would focus the panel), so a keyboard types into it at once.
  const input = useRef<HTMLInputElement>(null)
  // Read by a row still fetching what it opens: closed meanwhile, it opens
  // nothing. A ref, as the leaving palette keeps the props it had.
  const shown = useRef(open)
  useEffect(() => {
    shown.current = open
  }, [open])
  const palette = open && (
    <Palette
      shown={shown}
      mobile={mobile}
      onClose={close}
      prepareSheet={prepareSheet}
      inputRef={input}
      takeTyped={takeTyped}
    />
  )

  return (
    <>
      {mobile ? (
        <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
          <DrawerContent
            initialFocus={input}
            className="h-[calc(100dvh-max(2.5rem,env(safe-area-inset-top)))] max-h-none"
          >
            <DrawerTitle className="sr-only">
              {t("command.placeholder")}
            </DrawerTitle>
            <DrawerDescription className="sr-only">
              {t("command.placeholder")}
            </DrawerDescription>
            {palette}
          </DrawerContent>
        </Drawer>
      ) : (
        <CommandDialog
          open={open}
          onOpenChange={onOpenChange}
          initialFocus={input}
          title={t("command.placeholder")}
          className="top-[max(1rem,calc(50%-17.5rem))] flex h-[min(32rem,calc(100svh-2rem))] w-180 max-w-[calc(100%-2rem)] flex-col gap-0 sm:max-w-[calc(100%-2rem)]"
        >
          {palette}
        </CommandDialog>
      )}

      <ResponsiveDialog
        open={sheet === "spending"}
        onOpenChange={(o) => !o && setSheet(null)}
        title={t("command.recordSpending")}
      >
        {sheet === "spending" && (
          <ChunkBoundary
            onError={() => {
              setSheet(null)
              chunkError()
            }}
          >
            <AddEntryForm onDone={() => setSheet(null)} />
          </ChunkBoundary>
        )}
      </ResponsiveDialog>
      <ResponsiveDialog
        open={sheet === "import"}
        onOpenChange={(o) => !o && setSheet(null)}
        title={t("spending.import")}
        description={t("spending.importHint")}
      >
        {sheet === "import" && (
          <ChunkBoundary
            onError={() => {
              setSheet(null)
              chunkError()
            }}
          >
            <ImportFlow onDone={() => setSheet(null)} />
          </ChunkBoundary>
        )}
      </ResponsiveDialog>
      {serviceReady && (
        <ServiceDialog
          open={sheet === "service"}
          onOpenChange={(o) => !o && setSheet(null)}
        />
      )}
    </>
  )
}

function Palette({
  shown,
  mobile,
  onClose,
  prepareSheet,
  inputRef,
  takeTyped,
}: {
  shown: RefObject<boolean>
  mobile: boolean
  onClose: () => void
  prepareSheet: (sheet: Sheet) => Promise<(() => void) | null>
  inputRef: RefObject<HTMLInputElement | null>
  takeTyped: () => string
}) {
  const { t } = useI18n()
  const f = useFormat()
  const navigate = useNavigate()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const { theme, setTheme } = useTheme()
  const { data: catalog } = useCatalog()
  const ledger = useLedgerSummary().data
  const badges = useBadges().data
  const lookups = useLookups()
  const me = useMe()
  const canEdit = useCanEdit()
  const payment = usePaymentDialog()
  const renew = useRenewOpener()
  const switchTo = useSwitchWorkspace()
  const sidebar = useSidebar()
  const sections = useSettingsSections()

  const [query, setQuery] = useState("")
  const [nested, setNested] = useState<Nested | null>(null)
  const [value, setValue] = useState("")
  const [recent] = useState(readRecent)
  const search = query.trim()
  const reporting = ledger?.reportingCurrency ?? "USD"

  /* Payments: asked of the server a beat after typing stops. The previous
     answer stays while the next one loads, so rows do not blink. */
  const settled = useDebounced(search, 180)
  const term =
    nested === null && settled.length >= 2
      ? settled.slice(0, PAYMENTS_QUERY_MAX)
      : ""
  const found = useQuery({
    queryKey: [...keys.ledger, "command", "search", term],
    queryFn: ({ signal }) => api.payments({ q: term }, null, 6, signal),
    enabled: term !== "",
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
  const wantsPayments = nested === null && search.length >= 2
  const searching = wantsPayments && (search !== settled || found.isFetching)

  /** Opens the payment form once its code is here. */
  const openPayment = (options?: Parameters<typeof payment.open>[0]) =>
    payment.prepare().then(
      () => () => payment.open(options),
      () => {
        toast.error(t("common.error"), {
          action: {
            label: t("action.reloadPage"),
            onClick: () => window.location.reload(),
          },
        })
        return null
      }
    )
  const runPayment = (r: LedgerRow) => openPayment({ edit: r })
  const renewPayment = (r: LedgerRow) => {
    const account = lookups.accounts.get(r.accountId)
    if (!account) return
    return openPayment({
      prefill: renewalPrefill(r, account, ledger?.asOf ?? today()),
    })
  }
  const go = (to: string, search?: Record<string, string>) =>
    void navigate({ to: to as "/", search: search as never })

  /* Everything the palette can offer, built once per change of data. */
  const all = useMemo(() => {
    const open = t("command.hint.open")
    const runVerb = t("command.hint.run")
    const choose = t("command.hint.choose")
    const workspaces = me.data?.workspaces ?? []
    const actions: Entry[] = []
    const action = (
      id: string,
      icon: LucideIcon,
      label: string,
      about: MessageKey,
      run: Run,
      extra: Partial<Entry> & { keys?: string[] } = {}
    ) => {
      const Icon = icon
      actions.push({
        value: `action:${id}`,
        id: `action:${id}`,
        group: "actions",
        label,
        icon: <Tile icon={Icon} />,
        verb: extra.opens ? open : runVerb,
        run,
        trailing: extra.keys ? <Keys keys={extra.keys} /> : undefined,
        preview: {
          kind: "action",
          icon,
          title: label,
          about: t(about),
          keys: extra.keys,
        },
        ...extra,
      })
    }
    if (canEdit) {
      action(
        "add-payment",
        PlusIcon,
        t("action.addPayment"),
        "command.do.addPayment",
        () => openPayment(),
        { keys: ["N"] }
      )
      action(
        "record-spending",
        CoinsIcon,
        t("command.recordSpending"),
        "command.do.recordSpending",
        () => prepareSheet("spending")
      )
      action(
        "import-statement",
        FileUpIcon,
        t("spending.import"),
        "command.do.importStatement",
        () => prepareSheet("import")
      )
      action(
        "add-service",
        PackagePlusIcon,
        t("action.addService"),
        "command.do.addService",
        () => prepareSheet("service")
      )
      action(
        "request-payback",
        HandCoinsIcon,
        t("command.requestPayback"),
        "command.do.requestPayback",
        () => go("/money", { tab: "reimbursements" })
      )
    }
    if (workspaces.length > 1)
      action(
        "switch-workspace",
        ArrowLeftRightIcon,
        t("command.switchWorkspace"),
        "command.do.switchWorkspace",
        () => undefined,
        { opens: "workspaces" }
      )
    action(
      "change-theme",
      SunMoonIcon,
      t("command.changeTheme"),
      "command.do.changeTheme",
      () => undefined,
      { opens: "theme" }
    )
    if (!mobile)
      action(
        "toggle-sidebar",
        PanelLeftIcon,
        t("nav.toggleSidebar"),
        "command.do.toggleSidebar",
        () => sidebar.toggleSidebar(),
        { keys: ["⌘", "B"] }
      )

    const k = ledger?.overview.kpis
    const stats: Record<string, { label?: string; value: ReactNode }> = {}
    if (k) {
      stats["/"] = {
        label: t("overview.thisMonth"),
        value: <Money whole minor={k.thisMonthMinor} currency={reporting} />,
      }
      stats["/subscriptions"] = {
        label: t("overview.runRate"),
        value: (
          <Money whole minor={k.monthlyRunRateMinor} currency={reporting} />
        ),
      }
    }
    if (ledger)
      stats["/payments"] = {
        value: t("subs.payments", { count: ledger.paymentCount }),
      }
    if (badges) {
      const toSort = badges.unclassifiedThisMonth + badges.toReview
      if (toSort)
        stats["/spending"] = { value: t("nav.badge.spending", { n: toSort }) }
      if (badges.toRequest)
        stats["/money"] = {
          value: t("nav.badge.money", { n: badges.toRequest }),
        }
    }
    const pages: Entry[] = NAV.map((item) => ({
      value: `page:${item.to}`,
      id: `page:${item.to}`,
      group: "pages" as const,
      label: t(item.label),
      icon: <Tile icon={item.icon} />,
      verb: open,
      run: () => go(item.to),
      preview: {
        kind: "page" as const,
        icon: item.icon,
        title: t(item.label),
        about: t(PAGE_ABOUT[item.to]),
        stat: stats[item.to],
      },
    }))
    pages.push({
      value: "page:/money?methods",
      id: "page:/money?methods",
      group: "pages",
      label: t("money.tab.methods"),
      detail: t("nav.money"),
      icon: <Tile icon={CreditCardIcon} />,
      verb: open,
      run: () => go("/money", { tab: "methods" }),
      preview: {
        kind: "page",
        icon: CreditCardIcon,
        title: t("money.tab.methods"),
        about: t("command.about.methods"),
      },
    })

    const settings: Entry[] = sections.map((s) => ({
      value: `settings:${s.id}`,
      id: `settings:${s.id}`,
      group: "settings",
      label: t(s.label),
      detail: t("nav.settings"),
      keywords: [t("nav.settings")],
      icon: <Tile icon={s.icon} />,
      verb: open,
      run: () => go("/settings", { section: s.id }),
      preview: {
        kind: "page",
        icon: s.icon,
        title: t(s.label),
        about: t(s.hint),
      },
    }))

    // Live services first, then by name: the ones a person is paying for.
    const monthly = new Map<string, number>()
    const live = new Set<string>()
    for (const s of ledger?.summaries ?? []) {
      if (!isLive(s.status)) continue
      live.add(s.serviceId)
      if (s.monthlyReportingMinor)
        monthly.set(
          s.serviceId,
          (monthly.get(s.serviceId) ?? 0) + s.monthlyReportingMinor
        )
    }
    const services: Entry[] = [...(catalog?.services ?? [])]
      .sort(
        (a, b) =>
          Number(live.has(b.id)) - Number(live.has(a.id)) ||
          a.name.localeCompare(b.name)
      )
      .map((s) => ({
        value: `service:${s.id}`,
        id: `service:${s.id}`,
        group: "services",
        label: s.name,
        detail: s.category ?? undefined,
        keywords: s.category ? [s.category] : undefined,
        icon: <ServiceMark service={s} size="sm" />,
        trailing: monthly.has(s.id) ? (
          <>
            <Money whole minor={monthly.get(s.id)!} currency={reporting} />
            {t("subs.perMonth")}
          </>
        ) : undefined,
        verb: open,
        run: () =>
          void navigate({
            to: "/services/$serviceId",
            params: { serviceId: s.id },
          }),
        secondary: canEdit
          ? {
              label: t("action.addPayment"),
              run: () => openPayment({ prefill: { serviceId: s.id } }),
            }
          : {
              label: t("command.showPayments"),
              run: () => go("/payments", { service: s.id }),
            },
        preview: { kind: "service", serviceId: s.id },
      }))

    const themes: Entry[] = THEMES.map((m) => ({
      value: `theme:${m.mode}`,
      group: "theme",
      label: t(m.label),
      keywords: [t("action.theme")],
      icon: <Tile icon={m.icon} />,
      verb: choose,
      run: () => setTheme(m.mode),
      checked: theme === m.mode,
      preview: {
        kind: "action",
        icon: m.icon,
        title: t(m.label),
        about: t(
          m.mode === "system" ? "command.do.systemTheme" : "command.do.theme"
        ),
      },
    }))

    const current = me.workspace?.id
    const spaces: Entry[] = workspaces.map((w) => ({
      value: `workspace:${w.id}`,
      group: "workspaces",
      label: w.name,
      detail: t(ROLE_LABEL[w.role]),
      icon: (
        <WorkspaceAvatar
          id={w.id}
          name={w.name}
          avatar={w.avatar}
          className="size-6 rounded-[7px] text-[11px]"
        />
      ),
      verb: choose,
      run: () => {
        if (switchTo(w.id)) void navigate({ to: pathAfterSwitch(path) as "/" })
      },
      checked: w.id === current,
      preview: { kind: "workspace", workspace: w, current: w.id === current },
    }))

    const upcoming: Entry[] = (ledger?.overview.upcoming ?? [])
      .slice(0, 3)
      .flatMap((u) => {
        const service = lookups.services.get(u.serviceId)
        if (!service) return []
        const account = lookups.accounts.get(u.accountId)
        return [
          {
            value: `upcoming:${u.paymentId}`,
            group: "upcoming" as const,
            label: service.name,
            detail: account?.label,
            icon: <ServiceMark service={service} size="sm" />,
            trailing: (
              <>
                {f.dateSmart(u.dueOn)}
                <span className="mx-1.5 text-foreground/20">·</span>
                <Money minor={u.amountMinor} currency={u.currency} />
              </>
            ),
            verb: open,
            run: () =>
              void navigate({
                to: "/services/$serviceId",
                params: { serviceId: service.id },
              }),
            secondary: canEdit
              ? {
                  label: t("action.renew"),
                  run: () => renew(u.accountId, u.paymentId),
                }
              : undefined,
            preview: { kind: "service" as const, serviceId: service.id },
          },
        ]
      })

    return { actions, pages, settings, services, themes, spaces, upcoming }
    // `go` and the dialogs' openers are stable in effect; listed data is what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    t,
    f,
    me.data,
    me.workspace,
    canEdit,
    mobile,
    ledger,
    badges,
    catalog,
    sections,
    lookups,
    theme,
    path,
    reporting,
  ])

  /* What is on screen, in order. */
  const groups = useMemo((): { group: Group; entries: Entry[] }[] => {
    if (nested) {
      const list = nested === "theme" ? all.themes : all.spaces
      return [{ group: nested, entries: rank(list, search) }]
    }
    if (!search) {
      const byId = new Map(
        [...all.actions, ...all.pages, ...all.settings, ...all.services]
          .filter((e) => e.id)
          .map((e) => [e.id!, e])
      )
      const recents = recent.flatMap((id) => {
        const e = byId.get(id)
        return e
          ? [{ ...e, value: `recent:${e.value}`, group: "recent" as const }]
          : []
      })
      return [
        { group: "recent" as const, entries: recents },
        { group: "upcoming" as const, entries: all.upcoming },
        { group: "actions" as const, entries: all.actions },
        { group: "pages" as const, entries: all.pages },
        { group: "services" as const, entries: all.services },
      ].filter((g) => g.entries.length > 0)
    }
    // Typing: each group's best match decides the order of the groups.
    const scored = (
      [
        ["actions", all.actions],
        ["pages", all.pages],
        ["settings", all.settings],
        ["services", all.services],
        ["theme", all.themes],
        ["workspaces", all.spaces.length > 1 ? all.spaces : []],
      ] as [Group, Entry[]][]
    )
      .map(([group, list]) => {
        const hits = scoreAll(list, search)
        return {
          group,
          best: hits[0]?.score ?? 0,
          entries: hits
            .slice(0, group === "services" ? 8 : 6)
            .map((h) => h.entry),
        }
      })
      .filter((g) => g.entries.length > 0)
      .sort((a, b) => b.best - a.best)
    return scored
  }, [all, nested, search, recent])

  const rows = found.data?.items ?? []
  const paymentEntries: Entry[] = wantsPayments
    ? rows.map((r) => {
        const account = lookups.accounts.get(r.accountId)
        const service = account
          ? lookups.services.get(account.serviceId)
          : undefined
        const plan = r.planId ? lookups.plans.get(r.planId) : undefined
        return {
          value: `payment:${r.id}`,
          group: "payments",
          label: service?.name ?? "—",
          detail: plan?.name ?? account?.label,
          icon: <ServiceMark service={service} size="sm" />,
          trailing: (
            <>
              {f.dateSmart(r.paidOn)}
              <span className="mx-1.5 text-foreground/20">·</span>
              <Money
                minor={r.kind === "refund" ? -r.amountMinor : r.amountMinor}
                currency={r.currency}
                signed={r.kind === "refund"}
              />
            </>
          ),
          verb: t(canEdit ? "action.edit" : "action.view"),
          run: () => runPayment(r),
          secondary:
            canEdit && r.kind === "subscription"
              ? { label: t("action.renew"), run: () => renewPayment(r) }
              : undefined,
          preview: { kind: "payment", row: r },
        }
      })
    : []
  const total = found.data?.total ?? 0
  if (wantsPayments && total > rows.length && term)
    paymentEntries.push({
      value: "payments:all",
      group: "payments",
      label: t("command.allPayments", { count: total }),
      icon: <Tile icon={ReceiptTextIcon} />,
      verb: t("command.hint.open"),
      run: () => go("/payments", { q: term }),
      preview: {
        kind: "page",
        icon: ReceiptTextIcon,
        title: t("nav.payments"),
        about: t("command.about.search", { q: term }),
        stat: { value: t("subs.payments", { count: total }) },
      },
    })

  const visible = [
    ...groups,
    ...(paymentEntries.length
      ? [{ group: "payments" as const, entries: paymentEntries }]
      : []),
  ]
  const flat = visible.flatMap((g) => g.entries)
  const active = flat.find((e) => e.value === value) ?? flat[0]

  /* A row that opens a dialog keeps the palette up until the dialog can
     open; another choice, or the palette closing, drops it. */
  const [pending, setPending] = useState(false)
  const asked = useRef(0)
  useEffect(
    () => () => {
      asked.current++
    },
    []
  )
  const execute = (e: Entry, run: Run) => {
    const ask = ++asked.current
    const opener = run()
    if (!opener) {
      setPending(false)
      if (e.id) remember(e.id)
      onClose()
      return
    }
    setPending(true)
    void opener.then(
      (openDialog) => {
        if (ask !== asked.current || !shown.current) return
        setPending(false)
        if (!openDialog) return
        if (e.id) remember(e.id)
        onClose()
        openDialog()
      },
      () => {
        if (ask === asked.current) setPending(false)
      }
    )
  }
  const select = (e: Entry) => {
    if (e.opens) {
      asked.current++
      setPending(false)
      setNested(e.opens)
      setQuery("")
      return
    }
    execute(e, e.run)
  }
  const runSecondary = (e: Entry) => {
    if (e.secondary) execute(e, e.secondary.run)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      if (active?.secondary) runSecondary(active)
    } else if (event.key === "Backspace" && nested && query === "") {
      event.preventDefault()
      setNested(null)
    } else if (event.key === "Escape" && nested) {
      // Esc steps out of a list first, then closes.
      event.preventDefault()
      event.stopPropagation()
      setNested(null)
      setQuery("")
    }
  }

  const empty = flat.length === 0
  const nestedLabel =
    nested === "theme"
      ? t("action.theme")
      : nested === "workspaces"
        ? t("workspace.title")
        : null

  return (
    <Command
      shouldFilter={false}
      loop
      value={active?.value ?? ""}
      onValueChange={setValue}
      onKeyDown={onKeyDown}
      // What was typed as search opened, handed over with the focus: the
      // field's, or any row's or button's in it that took it first.
      onFocus={() => {
        const typed = takeTyped()
        if (typed) setQuery((q) => q + typed)
      }}
      className="min-h-0 flex-1 p-0"
    >
      <CommandInput
        ref={inputRef}
        value={query}
        onValueChange={setQuery}
        placeholder={
          nested === "workspaces"
            ? t("command.findWorkspace")
            : nested === "theme"
              ? t("command.findTheme")
              : mobile
                ? t("action.search")
                : t("command.placeholder")
        }
        wrapperClassName={cn(
          "m-0 gap-3 px-5 [&>svg]:size-[18px]",
          mobile ? "h-14" : "h-15"
        )}
        className="text-[17px] md:text-[17px]"
        before={
          nestedLabel && (
            <button
              type="button"
              onClick={() => {
                setNested(null)
                setQuery("")
              }}
              className="shrink-0 rounded-full bg-wash-strong px-2.5 py-1 text-[13px] font-medium text-foreground transition-colors outline-none hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40"
            >
              {nestedLabel}
            </button>
          )
        }
        after={
          <>
            <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
              {(searching || pending) && <Spinner className="size-4" />}
            </span>
            {mobile && (
              <Button
                variant="ghost"
                size="sm"
                className="-mr-2 shrink-0 text-[15px]"
                onClick={onClose}
              >
                {t("action.cancel")}
              </Button>
            )}
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <CommandList
          className={cn(
            "max-h-none min-w-0 flex-1 scroll-py-2 overscroll-contain px-2 py-1.5",
            mobile && "pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          )}
        >
          {visible.map(({ group, entries }) => (
            <CommandGroup
              key={group}
              heading={t(HEADINGS[group])}
              className="**:[[cmdk-group-heading]]:pt-2.5"
            >
              {entries.map((e) => (
                <Row
                  key={e.value}
                  entry={e}
                  mobile={mobile}
                  onSelect={() => select(e)}
                />
              ))}
            </CommandGroup>
          ))}
          {wantsPayments &&
            !paymentEntries.length &&
            (searching || found.isError) && (
              <div className="flex h-10 items-center gap-3 px-2.5 text-sm text-muted-foreground">
                <SearchIcon className="size-4" />
                {found.isError && !searching
                  ? t("command.searchFailed")
                  : t("command.searching")}
              </div>
            )}
          {empty && !searching && !found.isError && (
            <div className="flex h-full min-h-40 flex-col items-center justify-center gap-1 px-6 text-center">
              <p className="text-sm font-medium">{t("command.empty")}</p>
              {search && (
                <p className="text-[13px] text-muted-foreground">
                  {t("command.emptyHint")}
                </p>
              )}
            </div>
          )}
        </CommandList>
        {!mobile && (
          <aside
            aria-label={t("command.preview")}
            className="flex w-70 shrink-0 flex-col overflow-hidden border-l border-foreground/8"
          >
            {active && (
              <PreviewPane
                key={active.value}
                entry={active}
                onRun={() => select(active)}
                onSecondary={() => runSecondary(active)}
              />
            )}
          </aside>
        )}
      </div>
      {!mobile && (
        <footer className="flex h-10 shrink-0 items-center gap-4 border-t border-foreground/8 px-4 text-xs text-muted-foreground">
          <Hint keys={["↑", "↓"]} label={t("command.hint.move")} />
          {active && <Hint keys={["↵"]} label={active.verb} />}
          {active?.secondary && (
            <Hint keys={["⌘", "↵"]} label={active.secondary.label} />
          )}
          <span className="ml-auto">
            {nested ? (
              <Hint keys={["⌫"]} label={t("command.hint.back")} />
            ) : (
              <Hint keys={["Esc"]} label={t("action.close")} />
            )}
          </span>
        </footer>
      )}
    </Command>
  )
}

/** Local rows that match, best first. */
function scoreAll(list: Entry[], search: string) {
  return list
    .map((entry) => ({
      entry,
      score: defaultFilter(entry.label, search, [
        ...(entry.detail ? [entry.detail] : []),
        ...(entry.keywords ?? []),
      ]),
    }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
}

function rank(list: Entry[], search: string) {
  return search ? scoreAll(list, search).map((h) => h.entry) : list
}

function Row({
  entry: e,
  mobile,
  onSelect,
}: {
  entry: Entry
  mobile: boolean
  onSelect: () => void
}) {
  return (
    <CommandItem
      value={e.value}
      onSelect={onSelect}
      data-checked={e.checked ? "true" : undefined}
      className={cn(
        "gap-3 rounded-lg px-2.5",
        mobile ? "min-h-12 text-[15px]" : "min-h-10"
      )}
    >
      {e.icon}
      <span className="min-w-0 flex-1 truncate">
        {e.label}
        {e.detail && (
          <span className="text-muted-foreground"> · {e.detail}</span>
        )}
      </span>
      {e.trailing && (
        <CommandShortcut className="flex items-center tabular tracking-normal">
          {e.trailing}
        </CommandShortcut>
      )}
    </CommandItem>
  )
}

function Tile({ icon: Icon, large }: { icon: LucideIcon; large?: boolean }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center bg-wash text-muted-foreground group-data-selected/command-item:text-foreground",
        large ? "size-11 rounded-xl" : "size-6 rounded-md"
      )}
    >
      <Icon className={large ? "size-5" : "size-3.5"} />
    </span>
  )
}

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex gap-1">
      {keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
    </span>
  )
}

function Hint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
      <Keys keys={keys} />
      <span className="truncate">{label}</span>
    </span>
  )
}

function PreviewPane({
  entry,
  onRun,
  onSecondary,
}: {
  entry: Entry
  onRun: () => void
  onSecondary: () => void
}) {
  const p = entry.preview
  return (
    <div className="flex min-h-0 flex-1 flex-col p-5">
      <div className="min-h-0 flex-1 overflow-hidden">
        {p.kind === "service" ? (
          <ServicePreview serviceId={p.serviceId} />
        ) : p.kind === "payment" ? (
          <PaymentPreview row={p.row} />
        ) : p.kind === "workspace" ? (
          <WorkspacePreview workspace={p.workspace} current={p.current} />
        ) : (
          <AboutPreview preview={p} />
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 pt-3">
        <Button size="sm" className="w-full" onClick={onRun}>
          <span className="truncate">{entry.verb}</span>
        </Button>
        {entry.secondary && (
          <Button
            size="sm"
            variant="secondary"
            className="w-full"
            onClick={onSecondary}
          >
            <span className="truncate">{entry.secondary.label}</span>
          </Button>
        )}
      </div>
    </div>
  )
}

function AboutPreview({
  preview: p,
}: {
  preview: Extract<Preview, { kind: "page" | "action" }>
}) {
  return (
    <div className="flex flex-col">
      <Tile icon={p.icon} large />
      <h3 className="mt-4 text-base font-semibold tracking-[-0.01em]">
        {p.title}
      </h3>
      <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
        {p.about}
      </p>
      {p.kind === "page" && p.stat && (
        <div className="mt-5 border-t border-foreground/8 pt-4">
          {p.stat.label && (
            <div className="text-xs text-muted-foreground">{p.stat.label}</div>
          )}
          <div
            className={cn(
              p.stat.label
                ? "mt-0.5 text-2xl font-semibold tracking-[-0.02em]"
                : "text-sm font-medium"
            )}
          >
            {p.stat.value}
          </div>
        </div>
      )}
      {p.kind === "action" && p.keys && (
        <div className="mt-5 flex items-center gap-2 border-t border-foreground/8 pt-4 text-xs text-muted-foreground">
          <Keys keys={p.keys} />
        </div>
      )}
    </div>
  )
}

/** Label and value rows, the value right-aligned and cut short if long. */
function Facts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-t border-foreground/8 pt-4 text-[13px]">
      {facts.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="truncate text-right">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ServicePreview({ serviceId }: { serviceId: string }) {
  const { t } = useI18n()
  const f = useFormat()
  const lookups = useLookups()
  const ledger = useLedgerSummary().data
  const service = lookups.services.get(serviceId)
  const reporting = ledger?.reportingCurrency ?? "USD"
  const summaries = (ledger?.summaries ?? []).filter(
    (s) => s.serviceId === serviceId
  )
  const live = summaries.filter((s) => isLive(s.status))
  const lead = live[0] ?? summaries[0]
  const monthly = live.some((s) => s.monthlyReportingMinor !== null)
    ? live.reduce((sum, s) => sum + (s.monthlyReportingMinor ?? 0), 0)
    : null
  const next = live
    .map((s) => s.nextDueOn)
    .filter((d): d is string => !!d)
    .sort()[0]
  const spent = summaries.reduce((sum, s) => sum + s.totalReportingMinor, 0)
  const plan = lead?.currentPlanId
    ? lookups.plans.get(lead.currentPlanId)?.name
    : undefined
  const recent = useQuery({
    queryKey: [...keys.ledger, "command", "service", serviceId],
    queryFn: ({ signal }) =>
      api.payments({ service: serviceId }, null, 3, signal),
    staleTime: 30_000,
  })

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3">
        <ServiceMark service={service} size="md" />
        <div className="min-w-0">
          <h3 className="truncate text-[15px] leading-tight font-semibold tracking-[-0.01em]">
            {service?.name}
          </h3>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {lead && <AccountStatusBadge status={lead.status} />}
            {service?.category && (
              <span className="truncate">· {service.category}</span>
            )}
          </div>
        </div>
      </div>
      <Facts
        facts={[
          [
            t("command.perMonth"),
            <Money whole minor={monthly} currency={reporting} />,
          ],
          [t("command.nextRenewal"), next ? f.dateSmart(next) : "—"],
          [t("form.plan"), plan ?? "—"],
          [t("subs.spent"), <Money whole minor={spent} currency={reporting} />],
        ]}
      />
      <div className="mt-4 border-t border-foreground/8 pt-3.5">
        <div className="text-xs text-muted-foreground">
          {t("overview.recent")}
        </div>
        <ul className="mt-1">
          {recent.data
            ? recent.data.items.map((r) => (
                <li
                  key={r.id}
                  className="flex h-6.5 items-center gap-3 text-[13px]"
                >
                  <span className="w-16 shrink-0 tabular text-muted-foreground">
                    {f.dateSmart(r.paidOn)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {r.planId
                      ? lookups.plans.get(r.planId)?.name
                      : t(`kind.${r.kind}`)}
                  </span>
                  <Money
                    minor={r.kind === "refund" ? -r.amountMinor : r.amountMinor}
                    currency={r.currency}
                    signed={r.kind === "refund"}
                  />
                </li>
              ))
            : [0, 1, 2].map((i) => (
                <li key={i} className="flex h-6.5 items-center">
                  <span className="h-3 w-full rounded-full bg-wash" />
                </li>
              ))}
          {recent.data && recent.data.items.length === 0 && (
            <li className="flex h-6.5 items-center text-[13px] text-muted-foreground">
              {t("account.status.empty")}
            </li>
          )}
        </ul>
      </div>
    </div>
  )
}

function PaymentPreview({ row: r }: { row: LedgerRow }) {
  const { t } = useI18n()
  const f = useFormat()
  const lookups = useLookups()
  const account = lookups.accounts.get(r.accountId)
  const service = account ? lookups.services.get(account.serviceId) : undefined
  const plan = r.planId ? lookups.plans.get(r.planId) : undefined
  const method = r.methodId ? lookups.methods.get(r.methodId) : undefined
  const facts: [string, ReactNode][] = [[t("form.date"), f.date(r.paidOn)]]
  if (r.coverStart && r.coverEnd && r.coverEnd > r.coverStart)
    facts.push([t("form.period"), f.daySpan(r.coverStart, r.coverEnd)])
  if (plan) facts.push([t("form.plan"), plan.name])
  if (account) facts.push([t("form.account"), account.label])
  if (method) facts.push([t("money.paidWith"), methodLabel(method)])
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3">
        <ServiceMark service={service} size="md" />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">
            {service?.name ?? "—"}
          </div>
          <div className="text-xs text-muted-foreground">
            {t(`kind.${r.kind}`)}
          </div>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-2">
        <Money
          minor={r.kind === "refund" ? -r.amountMinor : r.amountMinor}
          currency={r.currency}
          signed={r.kind === "refund"}
          className={cn(
            "text-2xl font-semibold tracking-[-0.02em]",
            r.kind === "refund" && "text-positive",
            r.status === "void" && "text-muted-foreground line-through"
          )}
        />
        <PaymentStatusBadge status={r.status} />
      </div>
      <Facts facts={facts} />
      {r.note && (
        <p className="mt-3 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
          {r.note}
        </p>
      )}
    </div>
  )
}

function WorkspacePreview({
  workspace: w,
  current,
}: {
  workspace: Me["workspaces"][number]
  current: boolean
}) {
  const { t } = useI18n()
  return (
    <div className="flex flex-col">
      <WorkspaceAvatar
        id={w.id}
        name={w.name}
        avatar={w.avatar}
        className="size-11 rounded-xl text-base"
      />
      <h3 className="mt-4 truncate text-base font-semibold tracking-[-0.01em]">
        {w.name}
      </h3>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {t(ROLE_LABEL[w.role])} · {t("workspace.people", { count: w.members })}
      </p>
      {current && (
        <p className="mt-5 border-t border-foreground/8 pt-4 text-[13px] text-muted-foreground">
          {t("command.currentWorkspace")}
        </p>
      )}
    </div>
  )
}
