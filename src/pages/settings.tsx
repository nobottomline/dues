import { useNavigate, useSearch } from "@tanstack/react-router"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CompassIcon,
  DownloadIcon,
  type LucideIcon,
  MonitorIcon,
  MoonIcon,
  RefreshCwIcon,
  SunIcon,
  UploadIcon,
} from "lucide-react"
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { toast } from "@/lib/toast"
import { COMMON_CURRENCIES } from "@shared/money"
import { ChunkBoundary } from "@/components/app/chunk-boundary"
import { PageHeader } from "@/components/app/page"
import { startTour } from "@/components/app/product-tour"
import { InstallRow } from "@/features/notifications/install-row"
import { Row, Rows } from "@/components/app/settings-rows"
import { TimeZonePicker } from "@/components/app/time-zone-picker"
import { UpdateMark } from "@/components/app/update-dot"
import { useTheme, type ThemeMode } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useI18n } from "@/i18n"
import { LanguageSelect } from "@/components/app/language-select"
import { api } from "@/lib/api"
import { useErrorText } from "@/lib/errors"
import { useCanEdit, useCatalog, useWrite } from "@/lib/queries"
import { workspaceUrl } from "@/lib/workspace"
import { cn } from "@/lib/utils"
import { useSettingsSections, type SettingsSectionId } from "./settings-index"
import {
  AboutSection,
  AccountSection,
  ApiSection,
  loadSection,
  NotificationsSections,
  ServerSection,
  StatementsSection,
  ThemeSection,
  WorkspaceSection,
} from "./settings-sections"

type SectionId = SettingsSectionId

// Below 44rem, `main` (viewport minus 2rem horizontal padding, with no
// sidebar in the phone layout) is always narrower than @2xl/main (42rem), so
// the detail pane is hidden whenever no section is chosen. Checking 44rem
// keeps the two-column layout mounted wherever @2xl/main can be active (a
// phone on its side included), while skipping the hidden pane on phones.
const WIDE_SETTINGS_QUERY = "(min-width: 44rem)"

function subscribeWideSettings(onChange: () => void) {
  const mql = window.matchMedia(WIDE_SETTINGS_QUERY)
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

function useWideSettings(): boolean {
  return useSyncExternalStore(
    subscribeWideSettings,
    () => window.matchMedia(WIDE_SETTINGS_QUERY).matches,
    () => true
  )
}

export function SettingsPage() {
  const { t } = useI18n()
  const search = useSearch({ from: "/app/settings" })
  const navigate = useNavigate({ from: "/settings" })
  const current = search.section
  const wideSettings = useWideSettings()
  const showDetail = wideSettings || current !== undefined
  // The section on screen stays until the next one's code is here; only
  // the last one asked for opens, and nothing navigates once left.
  const asked = useRef(0)
  useEffect(
    () => () => {
      asked.current++
    },
    []
  )
  const go = (section?: SectionId) => {
    const ask = ++asked.current
    void loadSection(section).then(
      () => {
        if (ask === asked.current)
          void navigate({ search: section ? { section } : {} })
      },
      () => {
        if (ask === asked.current)
          toast.error(t("common.error"), {
            action: {
              label: t("action.reloadPage"),
              onClick: () => window.location.reload(),
            },
          })
      }
    )
  }
  const sections = useSettingsSections()
  const active =
    sections.find((s) => s.id === (current ?? "general")) ?? sections[0]

  return (
    <div>
      {/* Narrow content (phones, tablets beside the sidebar): a drill-in
          list. Wide content: index + section side by side. */}
      <div className={cn("@2xl/main:hidden", current && "hidden")}>
        <PageHeader title={t("settings.title")} />
        <ul className="divide-y border-y">
          {sections.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => go(s.id)}
                onPointerEnter={() => void loadSection(s.id).catch(() => {})}
                className="flex w-full items-center gap-3 py-3.5 text-left"
              >
                <s.icon
                  className="size-5 text-muted-foreground"
                  strokeWidth={1.8}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[15px] font-medium">
                    {t(s.label)}
                    {s.id === "server" && <UpdateMark />}
                  </span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">
                    {t(s.hint)}
                  </span>
                </span>
                <ChevronRightIcon className="size-4 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      </div>

      {showDetail && (
        <div className={cn("hidden @2xl/main:block", current && "block")}>
          <div className="@2xl/main:hidden">
            <button
              type="button"
              onClick={() => go()}
              className="mb-3 -ml-1 flex items-center gap-1 text-[13px] text-muted-foreground"
            >
              <ChevronLeftIcon className="size-4" /> {t("settings.title")}
            </button>
          </div>
          <div className="hidden @2xl/main:block">
            <PageHeader title={t("settings.title")} />
          </div>
          <div className="grid gap-8 @2xl/main:grid-cols-[13rem_minmax(0,1fr)] @2xl/main:gap-12">
            <nav
              aria-label={t("nav.settingsSections")}
              className="hidden @2xl/main:block"
            >
              <ul className="flex flex-col gap-0.5 md:sticky md:top-20">
                {sections.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => go(s.id)}
                      onPointerEnter={() =>
                        void loadSection(s.id).catch(() => {})
                      }
                      onFocus={() => void loadSection(s.id).catch(() => {})}
                      aria-current={active.id === s.id ? "page" : undefined}
                      className={cn(
                        "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] font-medium text-text-2 transition-colors hover:bg-wash hover:text-foreground",
                        active.id === s.id &&
                          "bg-wash-strong text-foreground hover:bg-wash-strong"
                      )}
                    >
                      <s.icon
                        className={cn(
                          "size-[17px]",
                          active.id === s.id && "text-brand"
                        )}
                        strokeWidth={1.8}
                      />
                      {t(s.label)}
                      {s.id === "server" && (
                        <UpdateMark className="mr-0.5 ml-auto" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="min-w-0">
              <div className="mb-5">
                <h2 className="text-[18px] font-semibold tracking-[-0.02em]">
                  {t(active.label)}
                </h2>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  {t(active.hint)}
                </p>
              </div>
              {active.id === "general" && <GeneralSection />}
              {active.id === "appearance" && <AppearanceSection />}
              {active.id === "data" && <DataSection />}
              {active.id !== "general" &&
                active.id !== "appearance" &&
                active.id !== "data" && (
                  <SectionBoundary resetKey={active.id}>
                    {active.id === "notifications" && <NotificationsSections />}
                    {active.id === "workspace" && <WorkspaceSection />}
                    {active.id === "server" && <ServerSection />}
                    {active.id === "statements" && <StatementsSection />}
                    {active.id === "api" && <ApiSection />}
                    {active.id === "security" && <AccountSection />}
                    {active.id === "about" && <AboutSection />}
                  </SectionBoundary>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function GeneralSection() {
  const { t, locale, setLocale } = useI18n()
  const { data: catalog } = useCatalog()
  const settings = catalog?.settings
  const update = useWrite(api.updateSettings, { success: t("form.saved") })
  const canEdit = useCanEdit()

  return (
    <Rows>
      <Row label={t("action.language")}>
        <LanguageSelect
          value={locale}
          onChange={setLocale}
          label={t("action.language")}
          className="w-full sm:w-fit sm:min-w-40"
        />
      </Row>
      <Row
        label={t("settings.reportingCurrency")}
        hint={t("settings.reportingCurrencyHint")}
      >
        <Select
          disabled={!canEdit}
          value={settings?.reportingCurrency ?? ""}
          onValueChange={(v) =>
            update.mutate({ reportingCurrency: v as string })
          }
        >
          <SelectTrigger
            className="w-full sm:w-36"
            aria-label={t("settings.reportingCurrency")}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[
              ...new Set([
                settings?.reportingCurrency ?? "USD",
                ...COMMON_CURRENCIES,
              ]),
            ].map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <Row label={t("settings.timeZone")} hint={t("settings.timeZoneHint")}>
        <TimeZonePicker
          disabled={!canEdit}
          value={settings?.timeZone ?? "UTC"}
          onChange={(zone) => update.mutate({ timeZone: zone })}
          className="sm:w-64"
        />
      </Row>
      <InstallRow />
      <Row label={t("tour.settings")} hint={t("tour.settingsHint")}>
        {/* The id lets the tour give focus back here: its first step takes
            this page off screen, so the element itself does not survive. */}
        <Button id="tour-again" variant="outline" onClick={() => startTour()}>
          <CompassIcon /> {t("tour.again")}
        </Button>
      </Row>
    </Rows>
  )
}

function AppearanceSection() {
  const { t } = useI18n()
  const { theme, setTheme, effects, setEffects } = useTheme()
  const icons: Record<ThemeMode, LucideIcon> = {
    light: SunIcon,
    dark: MoonIcon,
    system: MonitorIcon,
  }
  return (
    <div className="flex flex-col gap-8">
      <Rows>
        <Row label={t("settings.mode")} hint={t("settings.modeHint")}>
          <ToggleGroup
            value={[theme]}
            onValueChange={(v) => v[0] && setTheme(v[0] as ThemeMode)}
            variant="outline"
          >
            {(["light", "dark", "system"] as const).map((m) => {
              const Icon = icons[m]
              return (
                <ToggleGroupItem key={m} value={m} aria-label={t(`theme.${m}`)}>
                  <Icon />{" "}
                  <span className="hidden sm:inline">{t(`theme.${m}`)}</span>
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
        </Row>
        <Row label={t("settings.effects")} hint={t("settings.effectsHint")}>
          <Switch
            checked={effects}
            onCheckedChange={setEffects}
            aria-label={t("settings.effects")}
          />
        </Row>
      </Rows>
      <SectionBoundary>
        <ThemeSection />
      </SectionBoundary>
    </div>
  )
}

function SectionBoundary({
  resetKey,
  children,
}: {
  resetKey?: unknown
  children: ReactNode
}) {
  const { t } = useI18n()
  return (
    <ChunkBoundary
      resetKey={resetKey}
      fallback={({ retry }) => (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border py-12 text-center">
          <p className="text-[13px] text-muted-foreground">
            {t("common.error")}
          </p>
          <Button variant="outline" size="sm" onClick={retry}>
            {t("common.retry")}
          </Button>
        </div>
      )}
    >
      {children}
    </ChunkBoundary>
  )
}

function DataSection() {
  const { t } = useI18n()
  const sync = useWrite(() => api.syncFx(), {
    success: (r) => t("settings.ratesSynced", { count: r.inserted }),
  })
  const canEdit = useCanEdit()
  return (
    <Rows>
      <Row label={t("settings.rates")} hint={t("settings.ratesHint")}>
        <Button
          variant="outline"
          disabled={!canEdit || sync.isPending}
          onClick={() => sync.mutate(undefined)}
        >
          <RefreshCwIcon
            className={sync.isPending ? "animate-spin" : undefined}
          />
          {t("settings.ratesSync")}
        </Button>
      </Row>
      <Row label={t("action.export")} hint={t("settings.exportHint")}>
        <Button
          variant="outline"
          nativeButton={false}
          render={<a href={workspaceUrl("/api/v1/export")} download />}
        >
          <DownloadIcon />
          JSON
        </Button>
      </Row>
      {canEdit && <ImportRow />}
    </Rows>
  )
}

function ImportRow() {
  const { t } = useI18n()
  const errorText = useErrorText()
  const input = useRef<HTMLInputElement>(null)
  const [doc, setDoc] = useState<unknown>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const apply = useWrite((d: unknown) => api.importLedger(d, false), {
    success: t("settings.imported"),
  })

  const onFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text())
      const report = await api.importLedger(parsed, true)
      if (report.errors.length) {
        // What is wrong, record by record, for whoever fixes the file.
        toast.error(t("settings.importInvalid"), {
          description: report.errors.slice(0, 3).join("\n"),
        })
        return
      }
      const skipped = Object.values(report.skipped).reduce((a, b) => a + b, 0)
      setDoc(parsed)
      setPreview(
        t("settings.importPreview", {
          payments: report.created.payments,
          accounts: report.created.accounts,
          services: report.created.services,
          skipped,
        })
      )
    } catch (error) {
      // A dry run: nothing was imported yet.
      toast.error(
        errorText(error, { fallback: "error.unreadable", read: true })
      )
    }
  }

  return (
    <Row label={t("action.import")} hint={preview ?? t("settings.importHint")}>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          // Cleared, so choosing the same file again (fixed and saved
          // under its old name) reads it again.
          e.target.value = ""
          if (file) void onFile(file)
        }}
      />
      {doc ? (
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setDoc(null)
              setPreview(null)
            }}
          >
            {t("action.cancel")}
          </Button>
          <Button
            onClick={async () => {
              try {
                await apply.mutateAsync(doc)
              } catch {
                return // Said by useWrite; the file stays to try again.
              }
              setDoc(null)
              setPreview(null)
            }}
            disabled={apply.isPending}
          >
            {t("action.import")}
          </Button>
        </div>
      ) : (
        <Button variant="outline" onClick={() => input.current?.click()}>
          <UploadIcon />
          JSON
        </Button>
      )}
    </Row>
  )
}
