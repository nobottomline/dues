import { useQueryClient } from "@tanstack/react-query"
import {
  Link,
  Outlet,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router"
import {
  ChevronsUpDownIcon,
  LanguagesIcon,
  ChartPieIcon,
  LayersIcon,
  LayoutGridIcon,
  LogOutIcon,
  type LucideIcon,
  MonitorIcon,
  MoonIcon,
  MoreHorizontalIcon,
  PlusIcon,
  ReceiptTextIcon,
  SearchIcon,
  Settings2Icon,
  SunIcon,
  WalletIcon,
} from "lucide-react"
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react"
import { toast } from "@/lib/toast"
import { isLive } from "@shared/analytics"
import type { Service } from "@shared/domain"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Kbd } from "@/components/ui/kbd"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useTheme, type ThemeMode } from "@/components/theme-provider"
import { isLocale, LANGUAGES, LANGUAGE_IDS } from "@shared/locales"
import { useI18n } from "@/i18n"
import type { MessageKey } from "@/i18n/en"
import { api, clearApiEtagCache } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import {
  keys,
  useBadges,
  useCanEdit,
  useServerInfo,
  useCatalog,
  useLedgerSummary,
  useMe,
} from "@/lib/queries"
import { UserAvatar } from "./avatars"
import { ProductTour } from "@/components/app/product-tour"
import { WorkspaceSwitcher } from "./workspace-switcher"
import { announceSignOut, forgetWorkspace } from "@/lib/workspace"
import { hasLocalPush, resyncPush } from "@/lib/push"
import { useChannelZone } from "@/features/notifications/channel-zone"
import { modalOpen } from "@/lib/dialogs"
import { lazyComponent } from "@/lib/lazy-component"
import { cn } from "@/lib/utils"
import { ChunkBoundary } from "./chunk-boundary"
import { Logo } from "./logo"
import { PaymentDialogProvider, usePaymentDialog } from "./payment-dialog"
import { SelectionDockProvider } from "./selection-dock"
import { ServiceMark } from "./service-mark"
import { ThemeSync } from "./theme-sync"
import { ServerUpdating } from "./server-updating"
import { SidebarUpdate, UpdateDot, UpdateMark } from "./update-dot"
import { UpdateCenter } from "@/features/update/center"
import { useIsUpdateAdmin } from "@/lib/update-signal"
import { useUpdateWatch } from "@/lib/update-watch"

type NavTo =
  "/" | "/spending" | "/payments" | "/subscriptions" | "/money" | "/settings"
type NavItem = { to: NavTo; label: MessageKey; icon: LucideIcon }

const OVERVIEW: NavItem = {
  to: "/",
  label: "nav.overview",
  icon: LayoutGridIcon,
}
const SPENDING: NavItem = {
  to: "/spending",
  label: "nav.spending",
  icon: ChartPieIcon,
}
const PAYMENTS: NavItem = {
  to: "/payments",
  label: "nav.payments",
  icon: ReceiptTextIcon,
}
const SUBSCRIPTIONS: NavItem = {
  to: "/subscriptions",
  label: "nav.subscriptions",
  icon: LayersIcon,
}
const MONEY: NavItem = { to: "/money", label: "nav.money", icon: WalletIcon }
const SETTINGS: NavItem = {
  to: "/settings",
  label: "nav.settings",
  icon: Settings2Icon,
}
export const NAV: NavItem[] = [
  OVERVIEW,
  SPENDING,
  SUBSCRIPTIONS,
  PAYMENTS,
  MONEY,
  SETTINGS,
]

/** Search (⌘K): its code loads when it is first wanted, or about to be. */
const CommandMenu = lazyComponent(() =>
  import("./command-menu").then((m) => m.CommandMenu)
)

/** Phone overflow sheet: lazy-loaded so desktop shell never pulls Drawer + Select. */
const MoreSheet = lazyComponent(async () => {
  const [drawer, lang] = await Promise.all([
    import("@/components/ui/drawer"),
    import("./language-select"),
  ])
  return function LoadedMoreSheet(props: {
    open: boolean
    onOpenChange: (open: boolean) => void
  }) {
    return (
      <MoreSheetContent
        {...props}
        Drawer={drawer.Drawer}
        DrawerContent={drawer.DrawerContent}
        DrawerHeader={drawer.DrawerHeader}
        DrawerTitle={drawer.DrawerTitle}
        LanguageSelect={lang.LanguageSelect}
      />
    )
  }
})

/** Maximum active services listed directly in the desktop sidebar. */
const SIDEBAR_SERVICES_LIMIT = 15

const isActive = (path: string, to: string) =>
  to === "/" ? path === "/" : path.startsWith(to)

function DesktopSidebar() {
  const { isMobile } = useSidebar()
  // Mobile uses bottom nav + MoreSheet and never opens the sidebar; skip
  // mounting it (and its /badges query and active-services list) on phones.
  return isMobile ? null : <AppSidebar />
}

export function AppShell() {
  return (
    <TooltipProvider>
      <PaymentDialogProvider>
        <ThemeSync />
        <SidebarProvider>
          <SelectionDockProvider>
            <SkipLink />
            <DesktopSidebar />
            <SidebarInset className="min-w-0 bg-background [--app-bar-height:--spacing(14)]">
              <Shell />
            </SidebarInset>
          </SelectionDockProvider>
        </SidebarProvider>
      </PaymentDialogProvider>
    </TooltipProvider>
  )
}

/** First in the tab order: past the sidebar, straight to the page. */
function SkipLink() {
  const { t } = useI18n()
  return (
    <a
      href="#main-content"
      // Focus only: the router never sees a hash change.
      onClick={(event) => {
        event.preventDefault()
        document.getElementById("main-content")?.focus()
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:top-[max(0.75rem,env(safe-area-inset-top))] focus:left-[max(0.75rem,env(safe-area-inset-left))] focus:z-60 focus:rounded-full focus:bg-popover focus:px-3.5 focus:py-2 focus:text-sm focus:font-medium focus:text-popover-foreground focus:shadow-glass focus:ring-3 focus:ring-ring/40 focus:outline-hidden"
    >
      {t("nav.skipToContent")}
    </a>
  )
}

/**
 * Keeps this browser's push subscription known to the server, in the
 * person's language (see src/lib/push.ts). Only where it was turned on.
 */
function usePushResync() {
  const me = useMe()
  const { locale } = useI18n()
  const client = useQueryClient()
  const demo = useServerInfo().data?.demo
  const userId = me.data?.user.id
  useEffect(() => {
    if (!userId || demo !== false || !hasLocalPush()) return
    void api
      .notifications()
      .then((s) =>
        s.available && s.publicKey
          ? resyncPush(userId, s.publicKey, locale)
          : undefined
      )
      // The resync may have moved the person's zone under an open page; a
      // read still in flight may predate it, so it is dropped first. While
      // settings are being saved, their own read afterwards covers it.
      .then(async () => {
        if (client.isMutating({ mutationKey: keys.notificationPrefs })) return
        await client.cancelQueries({ queryKey: keys.notifications })
        await client.invalidateQueries({ queryKey: keys.notifications })
      })
      .catch(() => undefined)
  }, [userId, locale, demo, client])
  useChannelZone({ userId, demo, locale })
}

const MAC =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/.test(navigator.platform)

/** Keys kept from the page while search opens, though not typed into it. */
const HELD_KEYS = new Set([
  "Enter",
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
])

function Shell() {
  const [commandOpen, setCommandOpen] = useState(false)
  // Mounted from its first opening on, so closing keeps its animation.
  const [commandUsed, setCommandUsed] = useState(false)
  const commandShown = useRef(false)
  // What is typed between opening search and its field taking the focus
  // (its code may still be on its way): held for the field, so no key is
  // lost or reaches the page, where N opens the payment form.
  const typed = useRef<string | null>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const showCommand = useCallback(
    (open: boolean | ((was: boolean) => boolean)) => {
      const was = commandShown.current
      const next = typeof open === "function" ? open(was) : open
      if (next === was) return
      commandShown.current = next
      typed.current = next ? "" : null
      if (next) setCommandUsed(true)
      setCommandOpen(next)
    },
    []
  )
  const takeTyped = useCallback(() => {
    const held = typed.current ?? ""
    typed.current = null
    return held
  }, [])
  const [moreOpen, setMoreOpen] = useState(false)
  // Mounted from its first opening on, so closing keeps its animation while
  // desktop never downloads Drawer + Select.
  const [moreUsed, setMoreUsed] = useState(false)
  const showMore = useCallback((next: boolean) => {
    if (next) setMoreUsed(true)
    setMoreOpen(next)
  }, [])
  const { open } = usePaymentDialog()
  const { t } = useI18n()
  const canEdit = useCanEdit()
  const info = useServerInfo()
  const router = useRouter()
  usePushResync()

  // The home screen shortcut "Add payment" (vite.config.ts) lands here.
  useEffect(() => {
    if (!canEdit) return
    const url = new URL(window.location.href)
    if (url.searchParams.get("add") !== "payment") return
    url.searchParams.delete("add")
    router.history.replace(url.pathname + url.search + url.hash)
    open()
  }, [canEdit, open, router])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target?.closest(
        "input, textarea, select, [contenteditable=true]"
      )
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        showCommand((v) => !v)
      } else if (
        canEdit &&
        !typing &&
        !event.repeat &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "n" &&
        // Not over a dialog already open (search, a form, a confirmation).
        !modalOpen()
      ) {
        event.preventDefault()
        open()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, canEdit, showCommand])

  useEffect(() => {
    const inSearch = (target: EventTarget | null) =>
      target instanceof Element && target.closest("[cmdk-root]") !== null
    const hold = (event: KeyboardEvent) => {
      if (typed.current === null || event.defaultPrevented) return
      if (event.isComposing || event.keyCode === 229) return
      if (inSearch(event.target)) return
      // Option (macOS) and AltGr type characters; ⌘, Ctrl and Alt elsewhere
      // are shortcuts (Alt+F opens the browser's menu).
      const shortcut =
        event.metaKey ||
        ((event.ctrlKey || (event.altKey && !MAC)) &&
          !event.getModifierState("AltGraph"))
      if (shortcut) return
      const character = [...event.key].length === 1
      if (event.altKey && !character) return
      if (event.key === "Escape") showCommand(false)
      else if (event.key === "Backspace")
        typed.current = [...typed.current].slice(0, -1).join("")
      else if (character) typed.current += event.key
      // Enter runs nothing the person has not seen listed, and the keys
      // that move through the list do not scroll the page meanwhile.
      else if (!HELD_KEYS.has(event.key)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    // A press elsewhere before search could show: the person moved on.
    // Once it shows, its own scrim takes presses outside it.
    const leave = (event: PointerEvent) => {
      if (typed.current === null || event.button !== 0) return
      if (document.querySelector("[cmdk-root]")) return
      const target = event.target instanceof Node ? event.target : null
      if (searchButton.current?.contains(target)) return
      showCommand(false)
    }
    window.addEventListener("keydown", hold, true)
    window.addEventListener("pointerdown", leave, true)
    return () => {
      window.removeEventListener("keydown", hold, true)
      window.removeEventListener("pointerdown", leave, true)
    }
  }, [showCommand])

  return (
    <>
      {info.data?.demo && (
        <div className="border-b border-foreground/8 bg-brand/10 py-1.5 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] text-center text-[12.5px] md:mt-(--sidebar-gutter) md:px-6">
          {t("demo.banner")}{" "}
          <a
            href="https://usedues.com"
            className="font-medium underline underline-offset-4"
          >
            {t("demo.get")}
          </a>
        </div>
      )}
      {/* On desktop the bar's top gutter sits under the inset frame, so the
          bar keeps --app-bar-height, the offset sticky headers pin below. */}
      <header className="sticky top-0 z-30 border-b border-foreground/8 glass-bar pt-[env(safe-area-inset-top)]">
        <div className="flex h-(--app-bar-height) items-center gap-2 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] md:px-6 md:pt-(--sidebar-gutter)">
          <SidebarTrigger
            className="-ml-1.5 hidden text-muted-foreground md:inline-flex"
            title="⌘B"
          />
          <Link
            to="/"
            className="flex items-center gap-2 md:hidden"
            aria-label="Dues"
          >
            <Logo className="size-7" />
            <span className="text-[17px] font-semibold tracking-[-0.03em]">
              Dues
            </span>
          </Link>
          <button
            ref={searchButton}
            type="button"
            data-tour="search"
            aria-label={t("action.search")}
            onClick={() => showCommand(true)}
            onPointerEnter={() =>
              void CommandMenu.preload().catch(() => undefined)
            }
            onFocus={() => void CommandMenu.preload().catch(() => undefined)}
            className="ml-auto flex h-8 items-center gap-2 rounded-full bg-wash px-2.5 text-[13px] text-muted-foreground transition-colors outline-none hover:bg-wash-strong hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 md:ml-2 md:w-72 md:px-3"
          >
            <SearchIcon className="size-4" />
            <span className="hidden md:inline">{t("action.search")}</span>
            <Kbd className="-mr-1 ml-auto hidden rounded-full px-1.5 md:inline-flex">
              ⌘K
            </Kbd>
          </button>
          {!canEdit && (
            <span
              className="ml-auto rounded-full bg-wash px-2.5 py-1 text-[12px] whitespace-nowrap text-muted-foreground md:ml-auto"
              title={t("workspace.role.viewerHint")}
            >
              {t("workspace.viewOnly")}
            </span>
          )}
          <Button
            onClick={() => open()}
            data-tour="add-payment"
            className={cn(
              "hidden gap-1.5 md:ml-auto md:inline-flex",
              !canEdit && "md:hidden"
            )}
          >
            <PlusIcon className="size-4" />
            {t("action.addPayment")}
            <Kbd className="ml-1 border-0 bg-primary-foreground/12 text-primary-foreground">
              N
            </Kbd>
          </Button>
        </div>
      </header>
      <NavigationProgress />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 pt-5 pr-[max(1rem,env(safe-area-inset-right))] pb-(--page-end-space) pl-[max(1rem,env(safe-area-inset-left))] outline-none [--page-end-space:--spacing(28)] md:px-8 md:pt-8 md:[--page-end-space:--spacing(16)]"
      >
        {/* The page's container queries hold still while the sidebar
            folds (fold-hold in src/index.css). */}
        <div className="@container/main fold-hold">
          <div className="fold-hold-content">
            <Outlet />
          </div>
        </div>
      </main>
      <MobileNav
        onAdd={canEdit ? () => open() : undefined}
        onMore={() => showMore(true)}
        onMoreIntent={() => void MoreSheet.preload().catch(() => undefined)}
      />
      {moreUsed && (
        <ChunkBoundary
          onError={() => {
            setMoreOpen(false)
            setMoreUsed(false)
            toast.error(t("common.error"), {
              action: {
                label: t("action.reloadPage"),
                onClick: () => window.location.reload(),
              },
            })
          }}
        >
          <MoreSheet open={moreOpen} onOpenChange={showMore} />
        </ChunkBoundary>
      )}
      {commandUsed && (
        <ChunkBoundary
          onError={() => {
            showCommand(false)
            setCommandUsed(false)
            toast.error(t("common.error"), {
              action: {
                label: t("action.reloadPage"),
                onClick: () => window.location.reload(),
              },
            })
          }}
        >
          <CommandMenu
            open={commandOpen}
            onOpenChange={showCommand}
            takeTyped={takeTyped}
          />
        </ChunkBoundary>
      )}
      <ProductTour />
      <ServerUpdating />
      <UpdateDialogs />
    </>
  )
}

/**
 * The update this admin watches and what it brought: loaded only while
 * there is one (src/lib/update-watch.ts).
 */
function UpdateDialogs() {
  const admin = useIsUpdateAdmin()
  const { watch, news } = useUpdateWatch()
  if (!admin || (!watch && !news)) return null
  return (
    <ChunkBoundary>
      <UpdateCenter />
    </ChunkBoundary>
  )
}

/** A counter next to a page, with what it counts in words. */
type Badge = {
  value: string
  tone: "warning" | "muted"
  hint: string
} | null

function AppSidebar() {
  const { t } = useI18n()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const { data: catalog } = useCatalog()
  const { data: ledger } = useLedgerSummary()
  const { data: counters } = useBadges()
  const { live, attention } = useMemo(() => {
    const live = new Map<string, number>()
    let attention = 0
    for (const s of ledger?.summaries ?? []) {
      if (isLive(s.status))
        live.set(s.serviceId, (live.get(s.serviceId) ?? 0) + 1)
      if (s.status === "due_soon" || s.status === "grace") attention += 1
    }
    return { live, attention }
  }, [ledger])
  const { visibleServices, totalServices } = useMemo(() => {
    const active = (catalog?.services ?? [])
      .filter((s) => live.has(s.id))
      .sort(
        (a, b) =>
          (live.get(b.id) ?? 0) - (live.get(a.id) ?? 0) ||
          a.name.localeCompare(b.name)
      )
    return {
      visibleServices:
        active.length > SIDEBAR_SERVICES_LIMIT
          ? active.slice(0, SIDEBAR_SERVICES_LIMIT)
          : active,
      totalServices: active.length,
    }
  }, [catalog, live])
  const activeServiceId = path.startsWith("/services/")
    ? path.slice("/services/".length)
    : null
  const toRequest = counters?.toRequest ?? 0
  const badges: Partial<Record<NavTo, Badge>> = {
    "/spending":
      counters && counters.unclassifiedThisMonth + counters.toReview > 0
        ? {
            value: String(counters.unclassifiedThisMonth + counters.toReview),
            tone: "warning",
            hint: t("nav.badge.spending", {
              n: counters.unclassifiedThisMonth + counters.toReview,
            }),
          }
        : null,
    "/subscriptions": attention
      ? {
          value: String(attention),
          tone: "warning",
          hint: t("nav.badge.subscriptions", { n: attention }),
        }
      : null,
    "/money": toRequest
      ? {
          value: String(toRequest),
          tone: "muted",
          hint: t("nav.badge.money", { n: toRequest }),
        }
      : null,
  }
  const main = NAV.filter((n) => n.to !== "/settings")

  return (
    // Folded, the sidebar slides out whole (off-canvas): its rows keep their
    // width and wording while it moves, and the bar's toggle brings it back.
    <Sidebar variant="inset" collapsible="offcanvas">
      <SidebarHeader className="h-14 flex-row items-center gap-0 overflow-hidden border-b border-foreground/8 px-3.5 md:border-b-0 md:pt-(--sidebar-gutter) md:pb-0">
        <WorkspaceSwitcher />
      </SidebarHeader>

      <nav
        aria-label={t("nav.primary")}
        className="flex min-h-0 flex-1 flex-col"
      >
        <SidebarContent className="gap-0 pt-2">
          <SidebarGroup className="px-2 py-1">
            <SidebarMenu className="gap-px">
              {main.map((item) => (
                <NavButton
                  key={item.to}
                  item={item}
                  active={isActive(path, item.to)}
                  label={t(item.label)}
                  badge={badges[item.to] ?? null}
                />
              ))}
            </SidebarMenu>
          </SidebarGroup>

          {totalServices > 0 && (
            <SidebarServices
              services={visibleServices}
              total={totalServices}
              live={live}
              activeServiceId={activeServiceId}
              heading={t("nav.active")}
              showAllLabel={t("list.all")}
            />
          )}
        </SidebarContent>

        <SidebarFooter className="gap-1 border-t border-foreground/8 p-2">
          <SidebarMenu className="gap-px">
            <SidebarUpdate />
            <NavButton
              item={SETTINGS}
              active={isActive(path, "/settings")}
              label={t(SETTINGS.label)}
              badge={null}
            />
          </SidebarMenu>
          <UserMenu />
        </SidebarFooter>
      </nav>
    </Sidebar>
  )
}

const SidebarServices = memo(function SidebarServices({
  services,
  total,
  live,
  activeServiceId,
  heading,
  showAllLabel,
}: {
  services: Service[]
  total: number
  live: Map<string, number>
  activeServiceId: string | null
  heading: string
  showAllLabel: string
}) {
  return (
    <SidebarGroup className="mt-3 px-2 py-1">
      <div className="mb-1 flex h-6 items-center justify-between px-2.5">
        <span className="text-[11.5px] font-medium whitespace-nowrap text-muted-foreground">
          {heading}
        </span>
        <span className="font-figure text-[11px] whitespace-nowrap text-muted-foreground">
          {total}
        </span>
      </div>
      <SidebarMenu className="gap-px">
        {services.map((s) => (
          <SidebarMenuItem key={s.id}>
            <SidebarMenuButton
              isActive={activeServiceId === s.id}
              render={
                <Link
                  to="/services/$serviceId"
                  params={{ serviceId: s.id }}
                  aria-label={s.name}
                />
              }
              className="h-9 gap-3 px-[10px] text-[13px] text-text-2 hover:bg-wash hover:text-foreground data-active:bg-wash-strong data-active:font-medium data-active:text-foreground"
            >
              <ServiceMark service={s} size="xs" className="size-5! shrink-0" />
              <span className="truncate whitespace-nowrap">{s.name}</span>
              <span className="ml-auto font-figure text-[11px] whitespace-nowrap text-muted-foreground">
                {live.get(s.id)}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
        {total > services.length && (
          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link to="/subscriptions" />}
              className="h-8 gap-3 px-[10px] text-[12.5px] text-muted-foreground hover:bg-wash hover:text-foreground"
            >
              <span className="truncate whitespace-nowrap">{showAllLabel}</span>
              <span className="ml-auto font-figure text-[11px] whitespace-nowrap text-muted-foreground">
                +{total - services.length}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        )}
      </SidebarMenu>
    </SidebarGroup>
  )
})

function NavButton({
  item,
  active,
  label,
  badge,
}: {
  item: NavItem
  active: boolean
  label: string
  badge: Badge
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active}
        render={
          <Link
            to={item.to}
            aria-label={badge ? `${label}, ${badge.hint}` : label}
          />
        }
        className="h-9 gap-3 px-[11px] text-[13.5px] font-medium text-text-2 transition-colors hover:bg-wash hover:text-foreground data-active:bg-wash-strong data-active:font-semibold data-active:text-foreground"
      >
        <item.icon
          className={cn(
            "size-[18px]! text-muted-foreground",
            active && "text-brand"
          )}
          strokeWidth={1.75}
        />
        <span className="truncate whitespace-nowrap">{label}</span>
        {badge && (
          <span
            title={badge.hint}
            className={cn(
              "ml-auto rounded-full px-1.5 py-px font-figure text-[11px] leading-4 whitespace-nowrap",
              badge.tone === "warning"
                ? "bg-warning/15 text-warning"
                : "bg-wash text-muted-foreground"
            )}
          >
            {badge.value}
          </span>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/**
 * Signs out of this device, then leaves for the sign-in page. A failed
 * request (offline, the server down) keeps everything as it was, says so,
 * and leaves the person signed in to try again.
 */
function useSignOut() {
  const navigate = useNavigate()
  const client = useQueryClient()
  const errorText = useErrorText()
  const busy = useRef(false)
  return async (left?: () => void) => {
    if (busy.current) return
    busy.current = true
    try {
      await api.signOut()
    } catch (error) {
      toast.error(errorText(error))
      return
    } finally {
      busy.current = false
    }
    forgetWorkspace()
    clearApiEtagCache()
    announceSignOut()
    client.clear()
    left?.()
    await navigate({ to: "/login" })
  }
}

const THEME_ICON: Record<ThemeMode, LucideIcon> = {
  light: SunIcon,
  dark: MoonIcon,
  system: MonitorIcon,
}

export function UserMenu() {
  const { t, locale, setLocale } = useI18n()
  const { theme, setTheme } = useTheme()
  const me = useMe()
  const name = me.data?.user.name ?? ""
  const username = me.data?.user.username
  const ThemeIcon = THEME_ICON[theme]

  const signOut = useSignOut()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="flex w-full items-center gap-2.5 overflow-hidden rounded-lg p-1.5 text-left transition-colors outline-none hover:bg-wash focus-visible:ring-3 focus-visible:ring-ring/40 data-popup-open:bg-wash"
            aria-label={name}
          />
        }
      >
        <UserAvatar
          id={me.data?.user.id ?? ""}
          name={name || "·"}
          avatar={me.data?.user.avatar}
        />
        <span className="min-w-0 flex-1 whitespace-nowrap">
          <span className="block truncate text-[13px] leading-tight font-medium">
            {name}
          </span>
          <span className="block truncate text-[11.5px] leading-tight text-muted-foreground">
            {username ? `@${username}` : ""}
          </span>
        </span>
        <ChevronsUpDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">{name}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ThemeIcon />
            {t("action.theme")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(v) => setTheme(v as ThemeMode)}
            >
              {(["light", "dark", "system"] as const).map((value) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  {t(`theme.${value}`)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <LanguagesIcon />
            {t("action.language")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={locale}
              onValueChange={(v) => isLocale(v) && setLocale(v)}
            >
              {LANGUAGE_IDS.map((value) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <span lang={value} dir={LANGUAGES[value].dir}>
                    {LANGUAGES[value].label}
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void signOut()}>
          <LogOutIcon />
          {t("action.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function MobileNav({
  onAdd,
  onMore,
  onMoreIntent,
}: {
  /** Absent for viewers: they cannot add anything. */
  onAdd?: () => void
  onMore: () => void
  onMoreIntent: () => void
}) {
  const { t } = useI18n()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const moreActive =
    isActive(path, "/settings") ||
    isActive(path, "/money") ||
    isActive(path, "/payments")
  return (
    <nav
      aria-label={t("nav.primary")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-foreground/8 glass-bar pr-[env(safe-area-inset-right)] safe-bottom pl-[env(safe-area-inset-left)] md:hidden"
    >
      <div className="mx-auto grid h-14 max-w-xl grid-cols-5 items-center">
        <NavTab
          item={OVERVIEW}
          active={isActive(path, "/")}
          label={t(OVERVIEW.label)}
        />
        <NavTab
          item={SPENDING}
          active={isActive(path, "/spending")}
          label={t(SPENDING.label)}
        />
        <div className="flex justify-center">
          {onAdd && (
            <button
              type="button"
              onClick={onAdd}
              data-tour="add-payment"
              aria-label={t("action.addPayment")}
              className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.12)] transition-transform outline-none focus-visible:ring-3 focus-visible:ring-ring/40 active:scale-95"
            >
              <PlusIcon className="size-5" strokeWidth={2.4} />
            </button>
          )}
        </div>
        <NavTab
          item={SUBSCRIPTIONS}
          active={isActive(path, "/subscriptions")}
          label={t(SUBSCRIPTIONS.label)}
        />
        <button
          type="button"
          onClick={onMore}
          onTouchStart={onMoreIntent}
          onPointerEnter={onMoreIntent}
          onFocus={onMoreIntent}
          className={cn(
            "flex min-w-0 flex-col items-center gap-1 text-[10.5px] font-medium text-muted-foreground",
            moreActive && "text-foreground"
          )}
        >
          <span className="relative">
            <MoreHorizontalIcon
              className={cn("size-5", moreActive && "text-brand")}
              strokeWidth={1.8}
            />
            <UpdateDot className="absolute -top-0.5 -right-1 ring-2 ring-background" />
          </span>
          {t("nav.more")}
        </button>
      </div>
    </nav>
  )
}

function NavTab({
  item,
  active,
  label,
}: {
  item: NavItem
  active: boolean
  label: string
}) {
  return (
    <Link
      to={item.to}
      className={cn(
        "flex min-w-0 flex-col items-center gap-1 text-[10.5px] font-medium text-muted-foreground",
        active && "text-foreground"
      )}
    >
      <item.icon
        className={cn("size-5", active && "text-brand")}
        strokeWidth={1.8}
      />
      <span className="w-full truncate px-0.5 text-center">{label}</span>
    </Link>
  )
}

type MoreSheetDeps = {
  Drawer: ComponentType<{
    open: boolean
    onOpenChange: (open: boolean) => void
    showSwipeHandle?: boolean
    children?: React.ReactNode
  }>
  DrawerContent: ComponentType<{ children?: React.ReactNode }>
  DrawerHeader: ComponentType<{
    className?: string
    children?: React.ReactNode
  }>
  DrawerTitle: ComponentType<{ children?: React.ReactNode }>
  LanguageSelect: ComponentType<{
    value: ReturnType<typeof useI18n>["locale"]
    onChange: ReturnType<typeof useI18n>["setLocale"]
    label: string
  }>
}

/** Phone overflow menu: secondary destinations and preferences. */
function MoreSheetContent({
  open,
  onOpenChange,
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  LanguageSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
} & MoreSheetDeps) {
  const { t, locale, setLocale } = useI18n()
  const { theme, setTheme } = useTheme()
  const router = useRouter()
  const signOut = useSignOut()
  useEffect(() => {
    if (!open) return
    // Preload lightweight routes on sheet open; /money preloads on intent (touchStart/hover)
    // so opening More to tap Settings never competes with a multi-MB /money download.
    for (const to of ["/payments", "/settings"] as const)
      void router.preloadRoute({ to }).catch(() => undefined)
  }, [open, router])
  const row =
    "flex h-12 w-full items-center gap-3 border-b border-foreground/8 px-1 text-[15px] last:border-b-0"
  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent>
        {/* One scroll area, title included: on a phone held sideways the
            sheet is shorter than its rows. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <DrawerHeader className="text-left">
            <DrawerTitle>{t("nav.more")}</DrawerTitle>
          </DrawerHeader>
          <div className="px-5 pb-4 safe-bottom">
            <div className="mb-1 border-b border-foreground/8 pb-2">
              <WorkspaceSwitcher compact />
            </div>
            <Link
              to="/payments"
              className={row}
              onClick={() => onOpenChange(false)}
            >
              <ReceiptTextIcon className="size-5 text-muted-foreground" />{" "}
              {t("nav.payments")}
            </Link>
            <Link
              to="/money"
              className={row}
              onClick={() => onOpenChange(false)}
            >
              <WalletIcon className="size-5 text-muted-foreground" />{" "}
              {t("nav.money")}
            </Link>
            <Link
              to="/settings"
              className={row}
              onClick={() => onOpenChange(false)}
            >
              <Settings2Icon className="size-5 text-muted-foreground" />{" "}
              {t("nav.settings")}
              <UpdateMark className="mr-1 ml-auto" />
            </Link>
            <div className={cn(row, "justify-between")}>
              <span className="flex items-center gap-3">
                <MoonIcon className="size-5 text-muted-foreground" />{" "}
                {t("action.theme")}
              </span>
              <span className="flex rounded-full bg-wash p-0.5">
                {(["light", "dark", "system"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={theme === m}
                    onClick={() => setTheme(m)}
                    className={cn(
                      "rounded-full px-2.5 py-1 text-[13px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                      theme === m
                        ? "bg-card text-foreground shadow-lift dark:bg-wash-strong dark:shadow-none"
                        : "text-muted-foreground"
                    )}
                  >
                    {t(`theme.${m}`)}
                  </button>
                ))}
              </span>
            </div>
            <div className={cn(row, "justify-between")}>
              <span className="flex items-center gap-3">
                <LanguagesIcon className="size-5 text-muted-foreground" />{" "}
                {t("action.language")}
              </span>
              <LanguageSelect
                value={locale}
                onChange={setLocale}
                label={t("action.language")}
              />
            </div>
            <button
              type="button"
              className={cn(row, "text-negative")}
              onClick={() => void signOut(() => onOpenChange(false))}
            >
              <LogOutIcon className="size-5" /> {t("action.signOut")}
            </button>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  )
}

/**
 * A page that is still loading its data: a bar travelling along the top of
 * the window, or on desktop along the foot of the app bar, inside the page.
 * It fades in after a short wait, so a fast load shows nothing.
 */
function NavigationProgress() {
  const pending = useRouterState({ select: (s) => s.status === "pending" })
  if (!pending) return null
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 animate-[appear_200ms_ease-out_150ms_both] overflow-hidden md:top-[calc(var(--app-bar-height)+env(safe-area-inset-top)-1px)] md:right-[var(--page-right,0px)] md:left-[var(--page-left,0px)]"
    >
      <div className="h-full w-1/3 bg-brand motion-safe:animate-[demo-progress_1.1s_ease-in-out_infinite]" />
    </div>
  )
}
