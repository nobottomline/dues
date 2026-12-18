import { useEffect, useRef } from "react"
import type { CustomTheme } from "@shared/theme"
import { useTheme } from "@/components/theme-provider"
import { useCatalog } from "@/lib/queries"

/** Pushes the custom themes stored on the server into the theme provider. */
export function ThemeSync() {
  const { data } = useCatalog()
  const { setCustomThemes } = useTheme()
  const themes = data?.settings.themes
  const lastJson = useRef<string | null>(null)
  useEffect(() => {
    if (!themes) return
    const serialized = JSON.stringify(themes)
    if (serialized === lastJson.current) return
    lastJson.current = serialized
    setCustomThemes(themes as CustomTheme[])
  }, [themes, setCustomThemes])
  return null
}
