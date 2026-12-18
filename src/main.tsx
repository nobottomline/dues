// First: keeps an OAuth request's signed query before the router reads it.
import "@/lib/oauth-request"
import { QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/sonner"
import { applyDocumentLanguage, I18nProvider } from "@/i18n"
import { loadInitialCatalog } from "@/i18n/boot"
import { detectLocale, type ActiveCatalog } from "@/i18n/catalogs"
import type { Messages } from "@/i18n/en"
import { captureInstallPrompt } from "@/lib/install"
import { adoptWorkspaceFromUrl, onNotificationOpen } from "@/lib/push"
import {
  checkServer,
  setupUpdates,
  updateNow,
  updateOnNavigation,
} from "@/lib/pwa"
import { api } from "@/lib/api"
import { keys, meQuery } from "@/lib/queries"
import { queryClient, router } from "@/router"
import "./index.css"

// A page opened from a notification names its workspace: before any request.
adoptWorkspaceFromUrl((path) => router.history.replace(path))
captureInstallPrompt()
// Registered before the initial catalog chunk is requested so a stale chunk
// triggers a server release check instead of failing silently.
setupUpdates()
updateOnNavigation(router)
onNotificationOpen(
  (to) => void router.navigate({ href: to }),
  async () =>
    !!(await queryClient.fetchQuery({
      queryKey: keys.session,
      queryFn: api.session,
      staleTime: 0,
    }))
)

const root = createRoot(document.getElementById("root")!)

function renderBootFallback() {
  root.render(
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
      <p className="max-w-md text-[15px] font-medium">Dues could not load.</p>
      <p className="max-w-md text-[13px] text-muted-foreground">
        Check your connection and reload the page.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex h-9 items-center justify-center rounded-md border bg-background px-4 text-sm font-medium transition-colors hover:bg-raised"
      >
        Reload
      </button>
    </div>
  )
}

function renderApp(initial: ActiveCatalog) {
  applyDocumentLanguage(initial.locale)
  root.render(
    <StrictMode>
      <ThemeProvider>
        <I18nProvider initial={initial}>
          <QueryClientProvider client={queryClient}>
            <div className="app-backdrop" aria-hidden />
            <RouterProvider router={router} />
            <Toaster position="top-center" />
          </QueryClientProvider>
        </I18nProvider>
      </ThemeProvider>
    </StrictMode>
  )
}

const pathname = window.location.pathname
// The public payer page reads its own copy from shared/claim-document.ts, so
// it does not wait for the app's 85–133 KB locale catalog chunk.
if (pathname === "/s" || pathname.startsWith("/s/")) {
  renderApp({ locale: detectLocale(), messages: {} as Messages })
} else {
  // Overlap auth bootstrap with the initial locale catalog chunk on app routes.
  if (!/^\/(login|setup|invite|reset-password|print)(\/|$)/.test(pathname))
    void queryClient.prefetchQuery(meQuery)
  void loadInitialCatalog().then(renderApp, async () => {
    const newer = await checkServer()
    if (newer && updateNow({ force: true })) return
    renderBootFallback()
  })
}
