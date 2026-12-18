import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { LANGUAGES, type Locale } from "@shared/locales"
import { formatMessage } from "@shared/message-format"
import { toast } from "@/lib/toast"
import type { MessageKey } from "./en"
import { loadCatalog, rememberLocale, type ActiveCatalog } from "./catalogs"

type Translate = (
  key: MessageKey,
  params?: Record<string, string | number>
) => string

type I18n = {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: Translate
}

const I18nContext = createContext<I18n | null>(null)

export function applyDocumentLanguage(locale: Locale) {
  document.documentElement.lang = locale
  document.documentElement.dir = LANGUAGES[locale].dir
}

export function I18nProvider({
  initial,
  children,
}: {
  initial: ActiveCatalog
  children: ReactNode
}) {
  const [{ locale, messages }, setCatalog] = useState(initial)
  // The last click wins, even if its chunk finishes loading first.
  const request = useRef(0)

  const setLocale = useCallback(
    (next: Locale) => {
      const id = ++request.current
      void loadCatalog(next).then(
        (catalog) => {
          if (id !== request.current) return
          applyDocumentLanguage(next)
          setCatalog(catalog)
          rememberLocale(next)
        },
        () => {
          if (id === request.current) {
            // Workbox also handles stale chunk imports. If it cannot update,
            // retain the current language and offer a visible error.
            toast.error(messages["action.languageUnavailable"], {
              action: {
                label: messages["action.reloadPage"],
                onClick: () => window.location.reload(),
              },
            })
          }
        }
      )
    },
    [messages]
  )

  const value = useMemo<I18n>(
    () => ({
      locale,
      setLocale,
      t: (key, params) => {
        // Every catalog has every key (typed as Messages, checked by
        // tests/i18n.test.ts); the key itself only guards a broken build.
        return formatMessage(messages[key] ?? key, params, locale)
      },
    }),
    [locale, messages, setLocale]
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider")
  return ctx
}
