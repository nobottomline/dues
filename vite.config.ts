/// <reference types="vitest/config" />
import { execSync } from "node:child_process"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"
import {
  legacyAnimations,
  legacyColorMix,
  legacyMainContainer,
} from "./scripts/legacy-css.ts"
import { packagesOf, renderNotice } from "./scripts/third-party-licenses.mjs"

const API = process.env.DUES_API ?? "http://127.0.0.1:8790"
/** Precache address of the offline shell (not a URL anyone navigates to). */
const OFFLINE_SHELL = "index.html?shell=1"

/**
 * Chunks only one language needs: an app catalog other than English
 * (src/i18n/catalogs.ts) and a date picker locale. Named `locale-*` so the
 * service worker caches them on first use instead of precaching all ten.
 */
const CATALOG_CHUNK = /\/src\/i18n\/(ru|de|es|fr|ja|pt-BR|tr|uk|zh-Hans)\.ts$/
const DATES_CHUNK = /\/react-day-picker\/dist\/esm\/locale\/[\w-]+\.js$/
/**
 * Heavy or lazily-loaded modules kept out of shared chunks so initial boot
 * and unrelated routes never download them eagerly.
 */
const LAZY_ONLY_CHUNK =
  /[\\/](src[\\/](i18n|pages)[\\/]|react-day-picker|date-fns|cmdk|better-auth|@better-auth|tour-spotlight|time-zone-picker|time-zone-data|spend-bars|chart\.tsx|silk\.tsx|auth-card|command-menu|date-picker|calendar\.tsx|choice-select|combobox-field|entity-picker|money-pickers|auth-client|payment-form|icon-picker|entity-forms|language-select|drawer\.tsx|select\.tsx|responsive-dialog\.tsx|claim-document\.ts|-section\.tsx$)/

/**
 * Identifies this build as `<build time, base 36>-<label>`. The bundle
 * carries it as __DUES_BUILD__ and the server reads it from build.json, so
 * a page can tell it is running an older release than the server (see
 * src/lib/pwa.ts). The time prefix orders builds.
 */
const BUILD_ID = (() => {
  let label = process.env.DUES_BUILD_ID ?? ""
  if (!label) {
    try {
      label = execSync("git rev-parse --short HEAD", {
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .trim()
    } catch {
      label = "local"
    }
  }
  return `${Date.now().toString(36)}-${label.replace(/[^\w.]/g, "").slice(0, 40) || "local"}`
})()

/**
 * The release tag (v1.2.3) when the release workflow builds one, so
 * Settings → About links the source of exactly this release; server/
 * version.ts keeps it only when it names the running version.
 */
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/.test(process.env.DUES_RELEASE_TAG ?? "")
  ? process.env.DUES_RELEASE_TAG
  : undefined

let buildOutDir = "dist"
/** Files that went into the web build, for third-party-licenses.txt. */
const bundledFiles: string[] = []

export default defineConfig({
  define: { __DUES_BUILD__: JSON.stringify(BUILD_ID) },
  plugins: [
    {
      name: "dues-build-id",
      apply: "build",
      configResolved(config) {
        buildOutDir = config.build.outDir
      },
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "build.json",
          source: JSON.stringify({ build: BUILD_ID, release: RELEASE_TAG }),
        })
      },
    },
    {
      // third-party-licenses.txt: the packages in what the browser loads
      // (JS chunks, fonts and other assets, the service worker's Workbox),
      // linked from Settings → About. The same list as data,
      // third-party-licenses.json, is what scripts/build-server.mjs adds to
      // dist/THIRD_PARTY_LICENSES.
      name: "dues-third-party-licenses",
      apply: "build",
      // A build in the same process (watch mode, a second build) starts
      // from nothing, so the list is only ever this build's.
      buildStart() {
        bundledFiles.length = 0
      },
      generateBundle(_, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type === "chunk") bundledFiles.push(...file.moduleIds)
          else bundledFiles.push(...(file.originalFileNames ?? []))
        }
        // Stylesheets that src/index.css pulls from packages (fonts,
        // animations) are inlined by Tailwind before Vite sees them.
        const css = readFileSync(resolve(import.meta.dirname, "src/index.css"))
        for (const [, spec] of css
          .toString()
          .matchAll(/(?:@import\s+|url\()["']([@\w][^"']*)["']/g))
          bundledFiles.push(`node_modules/${spec}/`)
      },
      // After vite-plugin-pwa has written the service worker.
      closeBundle: {
        order: "post",
        sequential: true,
        handler() {
          const out = resolve(import.meta.dirname, buildOutDir)
          for (const name of readdirSync(out)) {
            if (!/^workbox-[\w-]+\.js$/.test(name)) continue
            const code = readFileSync(resolve(out, name), "utf8")
            for (const [, part] of code.matchAll(/"workbox:([a-z-]+):/g))
              bundledFiles.push(`node_modules/workbox-${part}/`)
          }
          const packages = packagesOf(bundledFiles, import.meta.dirname)
          writeFileSync(
            resolve(out, "third-party-licenses.txt"),
            renderNotice(
              [{ title: "Web app", packages }],
              readFileSync(resolve(import.meta.dirname, "NOTICE"), "utf8")
            )
          )
          writeFileSync(
            resolve(out, "third-party-licenses.json"),
            JSON.stringify(packages)
          )
        },
      },
    },
    react(),
    tailwindcss(),
    VitePWA({
      // New workers activate immediately; src/lib/pwa.ts registers the worker
      // and decides when the page reloads.
      registerType: "autoUpdate",
      injectRegister: false,
      manifest: {
        // Fixed, so a later change of start_url keeps installs the same app.
        id: "/",
        name: "Dues",
        short_name: "Dues",
        description: "A ledger for every subscription you pay for.",
        theme_color: "#0F0F11",
        background_color: "#0F0F11",
        display: "standalone",
        start_url: "/",
        scope: "/",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        // Long-press on the home screen icon (Android, desktop).
        shortcuts: [
          { name: "Add payment", url: "/?add=payment" },
          { name: "Subscriptions", url: "/subscriptions" },
          { name: "Spending", url: "/spending" },
        ],
        // The richer install sheet on Android and desktop Chrome.
        screenshots: [
          {
            src: "/screenshots/phone.webp",
            sizes: "1170x2532",
            type: "image/webp",
            form_factor: "narrow",
            label: "Overview on a phone",
          },
          {
            src: "/screenshots/desktop.webp",
            sizes: "2880x1800",
            type: "image/webp",
            form_factor: "wide",
            label: "Overview on a desktop",
          },
        ],
      },
      workbox: {
        // A new worker waits until the tabs of the old one are closed, so
        // an open tab keeps loading its own release's chunks from the old
        // precache. Pages come from the network anyway (below), so the
        // waiting worker never holds anyone on an old release.
        skipWaiting: false,
        clientsClaim: false,
        cleanupOutdatedCaches: true,
        // Cache the offline shell, entry assets, and icons only. Financial
        // data is never stored offline. Lazy route/dialog/widget/locale chunks
        // and fonts are cached at runtime on first use.
        globPatterns: [
          "index.html",
          "theme-init.js",
          "favicon.svg",
          "apple-touch-icon.png",
          "badge-96.png",
          "assets/*.{css,js}",
        ],
        // Imported by the worker itself; precaching it would only duplicate
        // it. Language chunks are cached on first use (below).
        globIgnores: ["push-sw.js", "assets/locale-*.js"],
        // Renewal reminders: push and notification clicks.
        importScripts: ["/push-sw.js"],
        // The precached shell is kept under its own address, so it is used
        // only as the offline fallback below and never answers "/" or
        // "/index.html" while the network works. Keep only the entry JS/CSS
        // referenced by index.html (plus the English fallback catalog) in the
        // precache; every lazy chunk is cached on first use via CacheFirst.
        manifestTransforms: [
          async (entries) => {
            const entryAssets = new Set<string>()
            try {
              const html = readFileSync(
                resolve(import.meta.dirname, buildOutDir, "index.html"),
                "utf8"
              )
              for (const match of html.matchAll(/["']\/(assets\/[^"']+)["']/g))
                entryAssets.add(match[1])
            } catch {
              /* index.html unavailable; keep entries as-is */
            }
            const seen = new Set<string>()
            const manifest = []
            for (const entry of entries) {
              const url = entry.url === "index.html" ? OFFLINE_SHELL : entry.url
              if (seen.has(url)) continue
              if (
                entry.url.startsWith("assets/") &&
                entryAssets.size > 0 &&
                !entryAssets.has(entry.url) &&
                !/^assets\/en-[\w-]+\.js$/.test(entry.url)
              )
                continue
              seen.add(url)
              manifest.push(url === entry.url ? entry : { ...entry, url })
            }
            return { manifest, warnings: [] }
          },
        ],
        // Pages always come from the network, so no tab boots an old
        // release. Offline, the precached shell of this same worker opens
        // (its entry scripts, stylesheet and English catalog are precached).
        navigateFallback: null,
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) =>
              request.mode === "navigate" && !url.pathname.startsWith("/api/"),
            handler: "NetworkOnly",
            options: { precacheFallback: { fallbackURL: `/${OFFLINE_SHELL}` } },
          },
          {
            // The time zone picker's city data: hashed, fetched when a
            // picker first shows up rather than precached for everyone,
            // then kept offline.
            urlPattern: ({ url }) =>
              /^\/assets\/(cities|names\.[\w-]+)-[\w-]+\.json$/.test(
                url.pathname
              ),
            handler: "CacheFirst",
            options: {
              cacheName: "time-zone-data",
              expiration: { maxEntries: 12 },
            },
          },
          {
            // One language's catalog and date picker locale (LOCALE_CHUNK):
            // hashed, so a cached copy never goes stale.
            urlPattern: ({ url }) =>
              /^\/assets\/locale-[\w-]+\.js$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "locales",
              expiration: { maxEntries: 40 },
            },
          },
          {
            // Hashed lazy route, dialog and widget JS chunks: cached on first
            // use instead of precaching every lazy chunk up front.
            urlPattern: ({ url }) =>
              url.pathname.startsWith("/assets/") &&
              url.pathname.endsWith(".js") &&
              !url.pathname.startsWith("/assets/locale-"),
            handler: "CacheFirst",
            options: {
              cacheName: "app-chunks",
              expiration: { maxEntries: 250 },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.startsWith("/assets/") &&
              url.pathname.endsWith(".woff2"),
            handler: "CacheFirst",
            options: { cacheName: "fonts", expiration: { maxEntries: 40 } },
          },
        ],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
      "@shared": resolve(import.meta.dirname, "./shared"),
    },
  },
  css: {
    // Fallbacks for Safari 15 (iPadOS 15): scripts/legacy-css.ts.
    postcss: {
      plugins: [legacyColorMix(), legacyMainContainer(), legacyAnimations()],
    },
  },
  server: {
    proxy: { "/api": { target: API, changeOrigin: false } },
  },
  build: {
    // The oldest Safari kept working (iPadOS 15.4); see docs/architecture.md.
    // For CSS this keeps media queries in the `min-width` form it reads.
    target: ["es2022", "safari15.4"],
    cssTarget: ["chrome107", "edge107", "firefox104", "safari15.4"],
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        chunkFileNames: ({ facadeModuleId: id }) =>
          id && CATALOG_CHUNK.test(id)
            ? "assets/locale-[name]-[hash].js"
            : id && DATES_CHUNK.test(id)
              ? "assets/locale-dates-[name]-[hash].js"
              : "assets/[name]-[hash].js",
        codeSplitting: {
          minSize: 16_000,
          groups: [
            {
              name: "vendor-react",
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler|use-sync-external-store|@babel[\\/]runtime|clsx|tailwind-merge|cn|class-variance-authority|sonner)[\\/]/,
              priority: 50,
            },
            {
              name: "vendor-tanstack",
              test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
              priority: 45,
            },
            {
              name: "vendor-icons",
              test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
              priority: 40,
            },
            {
              // Initial boot helpers (api, queries, i18n runtime, theme, Button):
              // isolated from lazy shared chunks so index.html stays minimal and
              // never pulls dialogs, drawers, pickers, or auth-client, while
              // main.tsx + router.tsx remain in index-*.js so the entry chunk is
              // always large enough to precompress with Brotli/Gzip.
              name: "app-core",
              tags: ["$initial"],
              test: (id) =>
                /[\\/](src|shared)[\\/]/.test(id) &&
                !CATALOG_CHUNK.test(id) &&
                !/[\\/]src[\\/]i18n[\\/]en\.ts$/.test(id) &&
                !/[\\/]src[\\/](main|router)\.tsx$/.test(id) &&
                !/[\\/]src[\\/]index\.css$/.test(id),
              includeDependenciesRecursively: false,
              priority: 38,
            },
            {
              name: "vendor-base-ui",
              test: /[\\/]node_modules[\\/](@base-ui|@floating-ui|tabbable)[\\/]/,
              priority: 30,
              minSize: 0,
            },
            {
              // Shared UI primitives + lightweight shared app widgets/helpers
              // used across authenticated screens (excluding heavy lazy pickers,
              // drawers, selects, charts, and auth-client).
              name: "app-shared",
              test: (id) =>
                /[\\/](src[\\/](components[\\/](ui|app)|hooks|lib)|shared)[\\/]/.test(
                  id
                ) && !LAZY_ONLY_CHUNK.test(id),
              minShareCount: 2,
              minSize: 0,
              includeDependenciesRecursively: false,
              priority: 20,
            },
          ],
        },
      },
    },
  },
  test: {
    // Server tests run close to the 5 s default on a loaded machine: the
    // slowest is an import test in tests/api.test.ts, with password
    // hashing close behind. Playwright (tests/e2e) has its own config.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    // Tests name their clients the way a proxy that sets X-Real-IP would
    // (server/http.ts treats a request without a socket as proxied).
    env: { DUES_CLIENT_IP_HEADER: "x-real-ip" },
    // Downloads shared by many files happen once, before the workers start.
    globalSetup: ["tests/global-setup.ts"],
  },
})
