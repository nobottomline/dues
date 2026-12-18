import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import {
  BUILTIN_THEMES,
  DEFAULT_THEME_IDS,
  normalizeCustomThemes,
  parseCustomTheme,
  resolveTheme,
  themeCssVars,
  THEME_CACHE_VERSION,
  type CustomTheme,
  type ResolvedTheme,
  type ThemeKind,
} from "@shared/theme"

export type ThemeMode = "light" | "dark" | "system"
/** @deprecated kept for older call sites */
export type Theme = ThemeMode

const KEYS = {
  mode: "dues.theme",
  light: "dues.theme.light",
  dark: "dues.theme.dark",
  cache: "dues.theme.cache",
  effects: "dues.effects",
}
const QUERY = "(prefers-color-scheme: dark)"

type ThemeState = {
  /** light / dark / system */
  theme: ThemeMode
  setTheme: (mode: ThemeMode) => void
  resolved: ThemeKind
  /** Theme ids chosen for each kind. */
  selection: Record<ThemeKind, string>
  selectTheme: (kind: ThemeKind, id: string) => void
  themes: ResolvedTheme[]
  active: ResolvedTheme
  setCustomThemes: (themes: CustomTheme[]) => void
  effects: boolean
  setEffects: (on: boolean) => void
}

const ThemeContext = createContext<ThemeState | null>(null)

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable */
  }
}

function subscribeSystem(onChange: () => void) {
  const media = window.matchMedia(QUERY)
  media.addEventListener("change", onChange)
  return () => media.removeEventListener("change", onChange)
}

function matchesApplied(theme: ResolvedTheme): boolean {
  const root = document.documentElement
  const isDark = theme.kind === "dark"
  if (root.classList.contains("dark") !== isDark) return false
  if (root.classList.contains("light") === isDark) return false
  for (const [name, value] of Object.entries(themeCssVars(theme.tokens))) {
    if (root.style.getPropertyValue(name).trim() !== value) return false
  }
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const expected =
      meta.getAttribute("data-tone") === "chrome"
        ? theme.tokens.background
        : theme.tokens.surface
    if (meta.getAttribute("content") !== expected) return false
  }
  return true
}

/** "#FFF", "#fff" and "#ffffff" alike. */
function sameColor(a: string, b: string): boolean {
  const norm = (v: string) => {
    const t = v.trim().toLowerCase()
    return /^#[0-9a-f]{3}$/.test(t) ? t.replace(/[0-9a-f]/g, "$&$&") : t
  }
  return norm(a) === norm(b)
}

/**
 * Whether writing the theme changes anything on screen. Most often it
 * does not on a page theme-init.js had nothing cached for (a new or
 * cleared browser, every end-to-end test): the default theme's values
 * are the stylesheet's own, and a channel companion the stylesheet does
 * not declare is read by nothing (see scripts/legacy-css.ts).
 */
function changesScreen(theme: ResolvedTheme): boolean {
  const root = document.documentElement
  const isDark = theme.kind === "dark"
  if (root.classList.contains("dark") !== isDark) return true
  if (root.classList.contains("light") === isDark) return true
  const shown = getComputedStyle(root)
  return Object.entries(themeCssVars(theme.tokens)).some(([name, value]) => {
    const now = shown.getPropertyValue(name)
    return now.trim() !== "" && !sameColor(now, value)
  })
}

function apply(theme: ResolvedTheme) {
  if (matchesApplied(theme)) return
  const root = document.documentElement
  // Transitions are held off for two frames so colors switch at once, but
  // only when they do switch: held off for nothing as the app starts, they
  // would take its first motion with them, a sheet the address opens
  // appearing without its entrance on a slow device.
  const visible = changesScreen(theme)
  if (visible) root.classList.add("theme-switching")
  root.classList.toggle("dark", theme.kind === "dark")
  root.classList.toggle("light", theme.kind === "light")
  for (const [name, value] of Object.entries(themeCssVars(theme.tokens)))
    root.style.setProperty(name, value)
  // The browser's bar: the page's tone on a phone, the background around
  // the inset page on desktop (index.html).
  for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
    meta.setAttribute(
      "content",
      meta.getAttribute("data-tone") === "chrome"
        ? theme.tokens.background
        : theme.tokens.surface
    )
  if (visible)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => root.classList.remove("theme-switching"))
    )
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(() => {
    const v = read(KEYS.mode)
    return v === "light" || v === "dark" || v === "system" ? v : "system"
  })
  const [selection, setSelection] = useState<Record<ThemeKind, string>>(() => ({
    light: read(KEYS.light) ?? DEFAULT_THEME_IDS.light,
    dark: read(KEYS.dark) ?? DEFAULT_THEME_IDS.dark,
  }))
  const [custom, setCustom] = useState<CustomTheme[]>(() => {
    try {
      const cached = JSON.parse(read(KEYS.cache) ?? "{}").custom
      // The cache is untrusted local data: keep only themes that validate.
      return Array.isArray(cached)
        ? normalizeCustomThemes(
            cached.flatMap((t) => {
              const parsed = parseCustomTheme(t)
              return parsed && typeof t.id === "string"
                ? [{ ...parsed, id: t.id }]
                : []
            })
          )
        : []
    } catch {
      return []
    }
  })
  const [effects, setEffectsState] = useState(
    () => read(KEYS.effects) !== "off"
  )
  const systemDark = useSyncExternalStore(
    subscribeSystem,
    () => window.matchMedia(QUERY).matches,
    () => true
  )
  const resolvedKind: ThemeKind =
    mode === "system" ? (systemDark ? "dark" : "light") : mode

  const themes = useMemo(
    () => [...BUILTIN_THEMES.map(resolveTheme), ...custom.map(resolveTheme)],
    [custom]
  )
  const pick = useCallback(
    (kind: ThemeKind) =>
      themes.find((t) => t.id === selection[kind] && t.kind === kind) ??
      themes.find((t) => t.id === DEFAULT_THEME_IDS[kind])!,
    [themes, selection]
  )
  const active = pick(resolvedKind)

  const setCustomThemes = useCallback((next: CustomTheme[]) => {
    setCustom((prev) =>
      prev === next || JSON.stringify(prev) === JSON.stringify(next)
        ? prev
        : next
    )
  }, [])

  useEffect(() => {
    apply(active)
    // Cache both resolved palettes so theme-init.js can paint the right one
    // before React loads.
    const serialized = JSON.stringify({
      v: THEME_CACHE_VERSION,
      custom,
      light: { kind: "light", vars: themeCssVars(pick("light").tokens) },
      dark: { kind: "dark", vars: themeCssVars(pick("dark").tokens) },
    })
    if (read(KEYS.cache) !== serialized) write(KEYS.cache, serialized)
  }, [active, custom, pick])

  const value = useMemo<ThemeState>(
    () => ({
      theme: mode,
      setTheme: (next) => {
        write(KEYS.mode, next)
        setMode(next)
      },
      resolved: resolvedKind,
      selection,
      selectTheme: (kind, id) => {
        write(kind === "light" ? KEYS.light : KEYS.dark, id)
        setSelection((s) => ({ ...s, [kind]: id }))
      },
      themes,
      active,
      setCustomThemes,
      effects,
      setEffects: (on) => {
        write(KEYS.effects, on ? "on" : "off")
        setEffectsState(on)
      },
    }),
    [mode, resolvedKind, selection, themes, active, setCustomThemes, effects]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeState {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider")
  return ctx
}
