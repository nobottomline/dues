import { isLocale, preferredLocale, type Locale } from "@shared/locales"
import type { Messages } from "./en"

const STORAGE_KEY = "dues.locale"

/*
 * Every catalog, English included, is its own chunk: the page loads only
 * the one it shows, before its first render (src/main.tsx). English stays
 * in the service worker's precache as the offline fallback; the others are
 * cached when first used (vite.config.ts).
 */
const loaders: Record<Locale, () => Promise<Messages>> = {
  en: () => import("./en").then(({ en }) => en),
  ru: () => import("./ru").then(({ ru }) => ru),
  de: () => import("./de").then((catalog) => catalog.default),
  es: () => import("./es").then((catalog) => catalog.default),
  fr: () => import("./fr").then((catalog) => catalog.default),
  ja: () => import("./ja").then((catalog) => catalog.default),
  "pt-BR": () => import("./pt-BR").then((catalog) => catalog.default),
  tr: () => import("./tr").then((catalog) => catalog.default),
  uk: () => import("./uk").then((catalog) => catalog.default),
  "zh-Hans": () => import("./zh-Hans").then((catalog) => catalog.default),
}

export type ActiveCatalog = { locale: Locale; messages: Messages }

export async function loadCatalog(locale: Locale): Promise<ActiveCatalog> {
  return { locale, messages: await loaders[locale]() }
}

export function detectLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (isLocale(stored)) return stored
  } catch {
    /* storage unavailable */
  }
  return preferredLocale(
    navigator.languages.length ? navigator.languages : [navigator.language]
  )
}

export function rememberLocale(locale: Locale) {
  try {
    localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    /* the choice still applies for this session */
  }
}
