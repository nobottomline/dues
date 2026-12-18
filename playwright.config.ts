import { defineConfig, devices } from "@playwright/test"

const port = process.env.E2E_PORT ?? "8899"

/** End-to-end tests of the money flows against the built app (run `npm run build` first). */
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.e2e.ts",
  // One shared throwaway database: run in order, never retry dirty state.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  // The owner signs in once per run (see the file).
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: "en-US",
    timezoneId: "UTC",
    trace: "retain-on-failure",
    // Links are copied when they are made; tests read them back.
    permissions: ["clipboard-read", "clipboard-write"],
  },
  // Playwright WebKit bypasses `page.route()` once a service worker controls
  // the page; none of the WebKit smoke checks test the service worker.
  projects:
    process.env.E2E_WEBKIT === "1"
      ? [
          {
            name: "webkit",
            testMatch: "**/locales.e2e.ts",
            use: {
              ...devices["Desktop Safari"],
              permissions: [],
              serviceWorkers: "block",
            },
          },
          {
            // Safari's taps and keys in the currency picker and its sheet.
            name: "webkit-pickers",
            testMatch: "**/currency-picker.e2e.ts",
            use: {
              ...devices["Desktop Safari"],
              permissions: [],
              serviceWorkers: "block",
            },
          },
          {
            // Safari's keys and taps on the card and payer pickers' "Add".
            name: "webkit-money-pickers",
            testMatch: "**/money-pickers.e2e.ts",
            grep: /picked again while it is being added/,
            use: {
              ...devices["Desktop Safari"],
              permissions: [],
              serviceWorkers: "block",
            },
          },
          {
            // Safari's scroll anchoring while the Connect guides switch.
            name: "webkit-api",
            testMatch: "**/api-connect.e2e.ts",
            use: {
              ...devices["Desktop Safari"],
              permissions: [],
              serviceWorkers: "block",
            },
          },
          {
            // Safari's scroll anchoring and clamping on the Spending page, and the
            // layout holding still while the sidebar folds.
            name: "webkit-still",
            testMatch: "**/page-still.e2e.ts",
            grep: /chart under the pointer|operations filters in place|folds the sidebar/,
            use: {
              ...devices["Desktop Safari"],
              permissions: [],
              serviceWorkers: "block",
            },
          },
          {
            // Safari's layout of a dialog and a phone sheet while they open,
            // the scrim passing from ⌘K to the dialog a command opens, and
            // keys typed into ⌘K as it opens.
            name: "webkit-dialogs",
            testMatch: [
              "**/dialogs.e2e.ts",
              "**/modal-handoff.e2e.ts",
              "**/command-menu.e2e.ts",
            ],
            grep: /moves as it opens|a short dialog is tall enough|hands its dim|search loads|after ⌘K/,
            use: {
              ...devices["Desktop Safari"],
              permissions: [],
              serviceWorkers: "block",
            },
          },
          {
            // Safari's URL parser on a stored website that is no address:
            // shown as text, and the form says how to fix it.
            name: "webkit-links",
            testMatch: "**/service-website.e2e.ts",
            use: {
              ...devices["Desktop Safari"],
              permissions: [],
              serviceWorkers: "block",
            },
          },
          {
            // Safari: the update dialogs open at their final size and keep
            // it as the steps change, on a desktop and on a phone.
            name: "webkit-updates",
            testMatch: "**/updates.e2e.ts",
            grep: /final size|keeps its size|button to the new release/,
            use: {
              ...devices["Desktop Safari"],
              permissions: [],
              serviceWorkers: "block",
            },
          },
          {
            // Safari keeps the phone layout on a phone held sideways, and
            // turning it never swaps the layout.
            name: "webkit-phone-landscape",
            testMatch: "**/phone-landscape.e2e.ts",
            use: {
              ...devices["Desktop Safari"],
              permissions: [],
              serviceWorkers: "block",
            },
          },
        ]
      : [
          {
            name: "chromium",
            use: {
              ...devices["Desktop Chrome"],
              channel: "chromium-headless-shell",
            },
          },
        ],
  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
