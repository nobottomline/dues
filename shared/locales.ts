/** Enabled UI and delivery languages, in picker order. */
export const LANGUAGE_IDS = [
  "en",
  "ru",
  "de",
  "es",
  "fr",
  "ja",
  "pt-BR",
  "tr",
  "uk",
  "zh-Hans",
] as const
export type Locale = (typeof LANGUAGE_IDS)[number]

export const LANGUAGES = {
  en: { label: "English", intl: "en-US", dir: "ltr" },
  ru: { label: "Русский", intl: "ru-RU", dir: "ltr" },
  de: { label: "Deutsch", intl: "de-DE", dir: "ltr" },
  es: { label: "Español", intl: "es-ES", dir: "ltr" },
  fr: { label: "Français", intl: "fr-FR", dir: "ltr" },
  ja: { label: "日本語", intl: "ja-JP", dir: "ltr" },
  "pt-BR": { label: "Português (Brasil)", intl: "pt-BR", dir: "ltr" },
  tr: { label: "Türkçe", intl: "tr-TR", dir: "ltr" },
  uk: { label: "Українська", intl: "uk-UA", dir: "ltr" },
  "zh-Hans": { label: "简体中文", intl: "zh-Hans-CN", dir: "ltr" },
} satisfies Record<Locale, { label: string; intl: string; dir: "ltr" | "rtl" }>

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && Object.hasOwn(LANGUAGES, value)
}

/** Browser preferences are ordered. Never substitute a different Chinese script. */
export function preferredLocale(preferences: readonly string[]): Locale {
  for (const preference of preferences) {
    try {
      const { baseName, language, script, region } = new Intl.Locale(preference)
      if (isLocale(baseName)) return baseName
      if (language === "zh") {
        const simplified = script
          ? script === "Hans"
          : !["TW", "HK", "MO"].includes(region ?? "")
        const candidate: string = "zh-Hans"
        if (simplified && isLocale(candidate)) return candidate
        continue
      }
      if (language === "pt") {
        const brazilian: string = "pt-BR"
        if ((!region || region === "BR") && isLocale(brazilian))
          return brazilian
        continue
      }
      if (isLocale(language)) return language
    } catch {
      // A malformed preference must not mask subsequent supported ones.
    }
  }
  return "en"
}
