#!/usr/bin/env node
// Takes the README images (docs/images/) and the PWA install screenshots
// (public/screenshots/) from the built app with the synthetic demo ledger:
//
//   npm run build && node scripts/capture-screenshots.mjs
//
// The app runs on a throwaway data directory (CAPTURE_PORT, default 8897)
// and fetches exchange rates, so it needs the network. Needs cwebp
// (brew install webp, apt install webp) and the Playwright Chromium
// (npx playwright install chromium). Nothing here touches real data.
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { chromium } from "@playwright/test"

const root = resolve(import.meta.dirname, "..")
const PORT = process.env.CAPTURE_PORT ?? "8897"
const BASE = `http://127.0.0.1:${PORT}`
const PASSWORD = "capture-password-0123"

/** What each image shows, at the size and density of the one it replaces. */
const SHOTS = [
  {
    file: "docs/images/overview-dark.webp",
    path: "/",
    theme: "dark",
    viewport: { width: 1440, height: 900 },
    scale: 1,
  },
  {
    file: "docs/images/spending-light.webp",
    path: "/spending",
    theme: "light",
    viewport: { width: 1440, height: 900 },
    scale: 1,
  },
  {
    file: "public/screenshots/desktop.webp",
    path: "/",
    theme: "dark",
    viewport: { width: 1440, height: 900 },
    scale: 2,
  },
  {
    file: "public/screenshots/phone.webp",
    path: "/",
    theme: "dark",
    viewport: { width: 390, height: 844 },
    scale: 3,
  },
]

const work = mkdtempSync(join(tmpdir(), "dues-capture-"))
let server = null
process.on("exit", () => {
  server?.kill()
  rmSync(work, { recursive: true, force: true })
})

const must = (result, what) => {
  if (result.error || result.status !== 0)
    throw new Error(
      `${what} failed: ${result.error?.message ?? (result.stderr || result.stdout)}`
    )
  return result.stdout
}
const health = async () => {
  try {
    const res = await fetch(`${BASE}/api/health?detail=1`, {
      signal: AbortSignal.timeout(2000),
    })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

const env = {
  ...process.env,
  NODE_ENV: "production",
  DUES_DATA_DIR: join(work, "data"),
  DUES_HOST: "127.0.0.1",
  DUES_PORT: PORT,
  DUES_BASE_URL: BASE,
  DUES_FETCH_ICONS: "0",
  DUES_PUSH: "0",
}
const cli = (args, input) =>
  must(
    spawnSync(process.execPath, ["dist/server/cli.mjs", ...args], {
      cwd: root,
      env,
      input,
      encoding: "utf8",
    }),
    `cli ${args[0]}`
  )

const demo = must(
  spawnSync(process.execPath, ["scripts/demo-data.mjs"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 << 20,
  }),
  "demo-data.mjs"
)
writeFileSync(join(work, "demo.json"), demo)
cli(["create-owner", "Alex", "--username", "alex"], `${PASSWORD}\n`)
cli(["import", join(work, "demo.json"), "--apply"])

if (await health()) throw new Error(`port ${PORT} is busy`)
server = spawn(process.execPath, ["dist/server/index.mjs"], {
  cwd: root,
  env,
  stdio: "ignore",
})
// Totals need exchange rates, which the server fetches after it starts.
for (let i = 0; !(await health())?.fxLastSync; i++) {
  if (i > 120) throw new Error("no exchange rates: is the network reachable?")
  await new Promise((r) => setTimeout(r, 500))
}

const browser = await chromium.launch()
try {
  for (const shot of SHOTS) {
    const context = await browser.newContext({
      viewport: shot.viewport,
      deviceScaleFactor: shot.scale,
      colorScheme: shot.theme,
      reducedMotion: "reduce",
      locale: "en-US",
      timezoneId: "UTC",
    })
    const page = await context.newPage()
    const signIn = await page.request.post(`${BASE}/api/session/password`, {
      headers: { origin: BASE },
      data: { login: "alex", password: PASSWORD },
    })
    if (!signIn.ok()) throw new Error(`sign-in failed: ${signIn.status()}`)
    const { user } = await (
      await page.request.get(`${BASE}/api/auth/get-session`)
    ).json()
    // The owner's workspace is named after them; a ledger name reads better.
    const { workspaces } = await (
      await page.request.get(`${BASE}/api/v1/me`)
    ).json()
    await page.request.patch(`${BASE}/api/v1/workspaces/${workspaces[0].id}`, {
      headers: { origin: BASE },
      data: { name: "Personal" },
    })
    await page.addInitScript(
      ([theme, userId]) => {
        localStorage.setItem("dues.locale", "en")
        localStorage.setItem("dues.theme", theme)
        localStorage.setItem("dues.passkeyNudge", "1")
        localStorage.setItem(`dues.tour.done.${userId}`, "1")
      },
      [shot.theme, user.id]
    )
    await page.goto(`${BASE}${shot.path}`, { waitUntil: "networkidle" })
    await page.locator("main").first().waitFor()
    await page.evaluate("document.fonts.ready")
    await page.waitForTimeout(800)
    const png = join(work, "shot.png")
    await page.screenshot({ path: png })
    must(
      spawnSync(
        "cwebp",
        ["-quiet", "-q", "82", "-m", "6", "-sharp_yuv", png, "-o", shot.file],
        { cwd: root, encoding: "utf8" }
      ),
      "cwebp"
    )
    console.log(`wrote ${shot.file}`)
    await context.close()
  }
} finally {
  await browser.close()
}
