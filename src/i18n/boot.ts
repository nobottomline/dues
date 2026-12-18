import { checkServer, updateNow } from "@/lib/pwa"
import { detectLocale, loadCatalog, type ActiveCatalog } from "./catalogs"

/**
 * Loads the catalog the page opens in, falling back to English (precached).
 * Started by src/main.tsx after setupUpdates() has registered its preload
 * error listener. When a non-English catalog chunk fails online (e.g. a
 * mid-deploy 404), check whether a newer server release is out and reload
 * cleanly before falling back so the app does not flash English first.
 */
export async function loadInitialCatalog(): Promise<ActiveCatalog> {
  const locale = detectLocale()
  try {
    return await loadCatalog(locale)
  } catch (error) {
    if (
      locale !== "en" &&
      typeof navigator !== "undefined" &&
      navigator.onLine
    ) {
      const newer = await checkServer()
      if (newer && updateNow({ force: true }))
        return new Promise<ActiveCatalog>(() => {})
    }
    if (locale === "en") throw error
    return loadCatalog("en")
  }
}
