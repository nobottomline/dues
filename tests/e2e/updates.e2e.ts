import { mkdirSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import type { UpdateOverview, UpdateRun } from "../../shared/update"
import { MANUAL_DOCKER_UPDATE } from "../../src/features/update/update-state"
import { signIn } from "./owner-session"

// Settings → Server → Updates, in every state the server can report. The
// server's answers are stood in for (no updater runs in a test), so each
// test sets the overview and moves it along as an updater would. Leaves no
// data behind.

test.use({ serviceWorkers: "block" })

const SHOTS = process.env.UPDATE_SHOTS

const NOTES = [
  "## What's changed",
  "",
  "- **Faster** statement imports for large banks",
  "- Fixed rounding in `formatMoney` for JPY",
  "- Payback requests keep their PDF language",
  "- Calendar feeds show the plan name",
  "- Reminder channels retry after a timeout",
  "- Spending charts keep their scale while a month loads",
  "- Settings remember the last section on phones",
  "",
  "See [the full changelog](https://example.com/changelog).",
].join("\n")

function overview(patch: Partial<UpdateOverview> = {}): UpdateOverview {
  return {
    current: { version: "1.2.0", build: "old-build", commit: "1a2b3c4d5e" },
    install: "docker",
    check: {
      enabled: true,
      checkedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      error: null,
    },
    available: null,
    updater: { kind: "docker", version: "1.2.0", alive: true },
    requested: null,
    run: null,
    answer: null,
    ...patch,
  }
}

const offer = (
  patch: Partial<NonNullable<UpdateOverview["available"]>> = {}
): UpdateOverview["available"] => ({
  version: "1.3.0",
  publishedAt: "2026-12-17T10:00:00Z",
  security: false,
  major: false,
  notes: NOTES,
  notesUrl: "https://example.com/releases/v1.3.0",
  blocked: null,
  minUpgradeFrom: null,
  minNode: 24,
  ...patch,
})

const run = (patch: Partial<UpdateRun> = {}): UpdateRun => ({
  protocol: 1,
  id: "req-1",
  from: "1.2.0",
  to: "1.3.0",
  state: "running",
  step: "download",
  error: null,
  backup: null,
  replaced: null,
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...patch,
})

/**
 * Stands in for the server's Updates API. `server.down` makes every API
 * request go unanswered, as while the updater has the app stopped.
 */
async function standIn(page: Page, first: UpdateOverview) {
  const server = { state: first, down: false, started: 0 }
  await page.route("**/api/**", (route) =>
    server.down ? route.abort("connectionrefused") : route.fallback()
  )
  await page.route("**/api/v1/admin/update", async (route) => {
    if (server.down) return route.abort("connectionrefused")
    if (route.request().method() === "POST") {
      server.started++
      server.state = {
        ...server.state,
        requested: {
          id: "req-1",
          to: server.state.available!.version,
          requestedAt: new Date().toISOString(),
        },
      }
      return route.fulfill({ status: 202, json: server.state })
    }
    return route.fulfill({ json: server.state })
  })
  await page.route("**/api/v1/admin/update/check", (route) =>
    route.fulfill({
      json: (server.state = {
        ...server.state,
        check: { ...server.state.check, checkedAt: new Date().toISOString() },
      }),
    })
  )
  return server
}

const updates = (page: Page) =>
  page.locator("section", { has: page.locator("#updates-title") })

async function shot(page: Page, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

test("up to date: the version, when it was checked, and no dot", async ({
  page,
}) => {
  await standIn(page, overview())
  await signIn(page, "/settings?section=server")
  const block = updates(page)
  await expect(block.getByText("Dues v1.2.0")).toBeVisible()
  await expect(block.getByText("1a2b3c4")).toBeVisible()
  await expect(block.getByText("Up to date")).toBeVisible()
  await expect(block.getByText(/Checked 3 hr\. ago/)).toBeVisible()
  await expect(
    page.locator("[data-update-row], [data-update-mark], [data-update-dot]")
  ).toHaveCount(0)
  // Checking again asks the server and says when.
  await block.getByRole("button", { name: "Check now" }).click()
  await expect(block.getByText("Checked just now")).toBeVisible()
  await shot(page, "desktop-light-up-to-date")
})

test("checks turned off or failing are said in one quiet line", async ({
  page,
}) => {
  const server = await standIn(
    page,
    overview({ check: { enabled: false, checkedAt: null, error: null } })
  )
  await signIn(page, "/settings?section=server")
  const block = updates(page)
  await expect(block.getByText(/DUES_UPDATE_CHECK=0/)).toBeVisible()
  await expect(block.getByRole("button", { name: "Check now" })).toHaveCount(0)
  server.state = overview({
    check: {
      enabled: true,
      checkedAt: new Date().toISOString(),
      error: "unreachable",
    },
  })
  await page.reload()
  await expect(
    block.getByText("The release server could not be reached.", {
      exact: false,
    })
  ).toBeVisible()
  await expect(block.getByText("Up to date")).toHaveCount(0)
})

test("a new release: dot, notes folded, and the update asks first", async ({
  page,
}) => {
  const server = await standIn(page, overview({ available: offer() }))
  await signIn(page, "/settings?section=server")
  // The sidebar offers it in a row of its own, which leads to this block.
  const row = page.locator('[data-update-row="update"]')
  await expect(row).toBeVisible()
  await expect(row).toHaveText("Update to v1.3.0")
  await expect(row).toHaveAttribute("href", /section=server/)
  const block = updates(page)
  await expect(block.getByText("Dues v1.3.0")).toBeVisible()
  await expect(block.getByText("Up to date")).toHaveCount(0)
  // Long notes open folded.
  await expect(
    block.getByText("Settings remember the last section")
  ).toHaveCount(0)
  await block.getByRole("button", { name: "Show all notes" }).click()
  await expect(
    block.getByText("Settings remember the last section")
  ).toBeVisible()
  const link = block.getByRole("link", { name: "the full changelog" })
  await expect(link).toHaveAttribute("target", "_blank")
  await expect(link).toHaveAttribute("rel", "noopener noreferrer")
  await shot(page, "desktop-light-available")

  await block.getByRole("button", { name: "Update to v1.3.0" }).click()
  const confirm = page.getByRole("dialog", { name: "Update to v1.3.0?" })
  await expect(confirm.getByText("about a minute")).toBeVisible()
  await expect(confirm.getByRole("checkbox")).toHaveCount(0)
  await confirm.getByRole("button", { name: "Cancel" }).click()
  await expect(confirm).toBeHidden()
  expect(server.started).toBe(0)
})

test("a security fix to a new major version is louder and asks twice", async ({
  page,
}) => {
  await standIn(
    page,
    overview({
      available: offer({ version: "2.0.0", security: true, major: true }),
    })
  )
  await signIn(page, "/settings?section=server")
  await expect(page.locator('[data-update-row="security"]')).toBeVisible()
  const block = updates(page)
  await expect(block.getByText("Security", { exact: true })).toBeVisible()
  await expect(block.getByText("Major", { exact: true })).toBeVisible()
  await expect(block.getByText("fixes a security problem")).toBeVisible()
  await block.getByRole("button", { name: "Update to v2.0.0" }).click()
  const confirm = page.getByRole("dialog", { name: "Update to v2.0.0?" })
  const start = confirm.getByRole("button", { name: "Update now" })
  await expect(start).toBeDisabled()
  await confirm.getByRole("checkbox").click()
  await expect(start).toBeEnabled()
  await shot(page, "desktop-light-confirm-major")
})

test("a release that cannot be installed from here says why", async ({
  page,
}) => {
  const server = await standIn(
    page,
    overview({
      available: offer({ blocked: "upgrade-path", minUpgradeFrom: "1.2.5" }),
    })
  )
  await signIn(page, "/settings?section=server")
  const block = updates(page)
  await expect(
    block.getByText("v1.3.0 updates only from v1.2.5 or later.", {
      exact: false,
    })
  ).toBeVisible()
  await expect(block.getByRole("link", { name: "How to update" })).toBeVisible()
  await expect(block.getByRole("button", { name: /Update to/ })).toHaveCount(0)
  server.state = overview({
    install: "systemd",
    available: offer({ blocked: "node", minNode: 26 }),
  })
  await page.reload()
  await expect(
    block.getByText("v1.3.0 needs Node.js 26 or later.", { exact: false })
  ).toBeVisible()
})

test("without an updater, the commands to update by hand", async ({ page }) => {
  const server = await standIn(
    page,
    overview({ available: offer(), updater: null })
  )
  await signIn(page, "/settings?section=server")
  const block = updates(page)
  await expect(block.getByText("in the folder with compose.yaml")).toBeVisible()
  await expect(block.getByText(MANUAL_DOCKER_UPDATE)).toBeVisible()
  await block.getByRole("button", { name: "Copy command" }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    MANUAL_DOCKER_UPDATE
  )
  await expect(block.getByRole("button", { name: /Update to/ })).toHaveCount(0)
  await shot(page, "desktop-light-manual")

  server.state = overview({
    available: offer(),
    updater: null,
    install: "systemd",
  })
  await page.reload()
  await expect(block.getByText("deploy/install.sh as root")).toBeVisible()
  server.state = overview({
    available: offer(),
    updater: null,
    install: "other",
  })
  await page.reload()
  await expect(block.getByText("installed by hand")).toBeVisible()
  await expect(block.getByRole("link", { name: "How to update" })).toBeVisible()
})

/** The open dialog's box, to check that nothing in it moves. */
const box = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(
      "[data-slot=dialog-content],[data-slot=drawer-popup]"
    )!
    const r = el.getBoundingClientRect()
    return { top: Math.round(r.top), height: Math.round(r.height) }
  })

test("the update from the button to the new release's notes", async ({
  page,
}) => {
  test.setTimeout(60_000)
  const server = await standIn(page, overview({ available: offer() }))
  await signIn(page, "/settings?section=server")
  await updates(page).getByRole("button", { name: "Update to v1.3.0" }).click()
  await page
    .getByRole("dialog", { name: "Update to v1.3.0?" })
    .getByRole("button", { name: "Update now" })
    .click()
  expect(server.started).toBe(1)

  const progress = page.getByRole("dialog", { name: "Update to v1.3.0" })
  const status = progress.getByTestId("update-status")
  await expect(status).toContainText("Waiting for the updater")
  await page.waitForTimeout(400)
  const opened = await box(page)

  const steps = progress.getByRole("listitem")
  server.state = {
    ...server.state,
    requested: null,
    run: run({ step: "download" }),
  }
  await expect(steps.nth(0)).toHaveAttribute("aria-current", "step")
  await expect(status).toContainText("about a minute")
  expect(await box(page)).toEqual(opened)
  await shot(page, "desktop-light-progress")

  server.state = { ...server.state, run: run({ step: "migrate" }) }
  await expect(steps.nth(3)).toHaveAttribute("aria-current", "step")
  expect(await box(page)).toEqual(opened)

  // The updater stops the app: nothing answers.
  server.down = true
  await expect(status).toContainText("Restarting")
  await expect(status).toContainText("reconnects on its own")
  expect(await box(page)).toEqual(opened)
  // The dialog says it; the notice for everyone else stays out of its way.
  await expect(
    page.getByText("The server is updating. Reconnecting")
  ).toBeHidden()
  await shot(page, "desktop-light-restarting")
  // Closed, the update goes on, and the page says the server is updating.
  await progress
    .locator("[data-slot=dialog-footer]")
    .getByRole("button", { name: "Close" })
    .click()
  await expect(
    page.getByText("The server is updating. Reconnecting")
  ).toBeVisible()
  await shot(page, "desktop-light-pill")

  // The new release answers, checked and done: the page reloads into it.
  server.state = overview({
    current: { version: "1.3.0", build: "new-build", commit: "9f8e7d6" },
    run: run({
      state: "done",
      step: "health",
      error:
        "Updated to 1.3.0, but tidying up after it failed: the backup timer did not start",
    }),
  })
  server.down = false
  const news = page.getByRole("dialog", { name: "Updated to v1.3.0" })
  await expect(news).toBeVisible({ timeout: 15_000 })
  await expect(news.getByText("Faster")).toBeVisible()
  // What the updater could not tidy up survives the reload.
  await expect(news.getByText("the backup timer did not start")).toBeVisible()
  await expect(
    news.getByRole("link", { name: "Release notes" })
  ).toHaveAttribute("href", "https://example.com/releases/v1.3.0")
  await shot(page, "desktop-light-whats-new")
  await news
    .locator("[data-slot=dialog-footer]")
    .getByRole("button", { name: "Close" })
    .click()
  await expect(news).toBeHidden()
  await expect(updates(page).getByText("Dues v1.3.0")).toBeVisible()
  // Said once: not again after another reload.
  await page.reload()
  await expect(updates(page).getByText("Dues v1.3.0")).toBeVisible()
  await page.waitForTimeout(500)
  await expect(news).toBeHidden()
})

/**
 * Every frame of the progress dialog's entrance: its height and where its
 * status sits inside it, read from layout offsets (see dialogs.e2e.ts).
 */
const recordOpening = (page: Page) =>
  page.addInitScript(() => {
    const frames: [number, number][] = []
    const w = window as unknown as {
      frames: typeof frames
      ended?: boolean
    }
    w.frames = frames
    const tick = () => {
      const popup = document.querySelector<HTMLElement>(
        "[data-slot=dialog-content],[data-slot=drawer-popup]"
      )
      const status = popup?.querySelector<HTMLElement>(
        "[data-testid=update-status]"
      )
      const entering = popup
        ?.getAnimations()
        .some((a) => a.playState === "running")
      if (frames.length && !entering) {
        w.ended = true
        return
      }
      if (popup && status && entering) {
        let offset = 0
        for (
          let el: HTMLElement | null = status;
          el && el !== popup;
          el = el.offsetParent as HTMLElement | null
        )
          offset += el.offsetTop
        frames.push([popup.offsetHeight, offset])
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

const stillWhileOpening = async (page: Page) => {
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { ended?: boolean }).ended)
    )
    .toBe(true)
  const frames = await page.evaluate(
    () => (window as unknown as { frames: [number, number][] }).frames
  )
  expect(frames.length, "frames of the entrance").toBeGreaterThan(5)
  const [height, offset] = frames.at(-1)!
  expect(
    frames.filter(
      ([h, o]) => Math.abs(h - height) > 1 || Math.abs(o - offset) > 1
    ),
    "frames where the dialog or its status moved"
  ).toEqual([])
}

// Also in the WebKit pass.
test("the progress dialog opens at its final size", async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      // A slow entrance, so many frames of it can be checked.
      const style = document.createElement("style")
      style.textContent =
        "[data-slot=dialog-content]{animation-duration:900ms!important}[data-slot=drawer-popup]{transition-duration:900ms!important}"
      document.head.append(style)
    })
  })
  await recordOpening(page)
  await standIn(
    page,
    overview({ available: offer(), run: run({ step: "stop" }) })
  )
  await signIn(page, "/settings?section=server")
  await updates(page).getByRole("button", { name: "Show progress" }).click()
  await stillWhileOpening(page)
})

test("a run that rolled back says so, with its error and backup", async ({
  page,
}) => {
  const failed = run({
    state: "rolled_back",
    step: "health",
    error: "The new version did not answer its health check.",
    backup: "/data/backups/pre-update-1.2.0-to-1.3.0",
    replaced: null,
  })
  await standIn(page, overview({ available: offer(), run: failed }))
  await signIn(page, "/settings?section=server")
  const block = updates(page)
  await expect(
    block.getByText("The update to v1.3.0 failed its check", { exact: false })
  ).toBeVisible()
  await block.getByRole("button", { name: "Details" }).click()
  const progress = page.getByRole("dialog", { name: "Update to v1.3.0" })
  const status = progress.getByTestId("update-status")
  await expect(status).toContainText("The new version failed its check.")
  await expect(status).toContainText(
    "The previous version and the data are back."
  )
  await expect(status).toContainText("did not answer its health check")
  const steps = progress.getByRole("listitem")
  await expect(steps.nth(5)).toHaveClass(/text-negative/)
  await progress.getByRole("button", { name: "Copy backup path" }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "/data/backups/pre-update-1.2.0-to-1.3.0"
  )
  await shot(page, "desktop-light-rolled-back")
  await progress
    .locator("[data-slot=dialog-footer]")
    .getByRole("button", { name: "Close" })
    .click()
  await expect(progress).toBeHidden()
})

test("an update already running shows in the block and opens again", async ({
  page,
}) => {
  await standIn(
    page,
    overview({ available: offer(), run: run({ step: "backup" }) })
  )
  await signIn(page, "/settings?section=server")
  const block = updates(page)
  await expect(block.getByText("Updating to v1.3.0")).toBeVisible()
  await expect(block.getByText("Back up the data")).toBeVisible()
  await expect(block.getByRole("button", { name: /Update to/ })).toHaveCount(0)
  await block.getByRole("button", { name: "Show progress" }).click()
  const progress = page.getByRole("dialog", { name: "Update to v1.3.0" })
  await expect(progress.getByRole("listitem").nth(2)).toHaveAttribute(
    "aria-current",
    "step"
  )
})

test("a member is never asked about updates", async ({ page }) => {
  let asked = 0
  await page.route("**/api/v1/admin/update", (route) => {
    asked++
    return route.fulfill({ json: overview({ available: offer() }) })
  })
  await page.route("**/api/v1/me", async (route) => {
    const response = await route.fetch()
    const me = await response.json()
    me.user.role = "member"
    await route.fulfill({ response, json: me })
  })
  await signIn(page, "/settings")
  await expect(
    page.getByRole("heading", { name: "Settings" }).first()
  ).toBeVisible()
  await expect(page.getByRole("button", { name: /^Server/ })).toHaveCount(0)
  await page.waitForTimeout(500)
  expect(asked).toBe(0)
  await expect(
    page.locator("[data-update-row], [data-update-mark], [data-update-dot]")
  ).toHaveCount(0)
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("the dot leads through More to Settings, and the block fits", async ({
    page,
  }) => {
    await standIn(page, overview({ available: offer({ security: true }) }))
    await signIn(page, "/")
    const more = page.getByRole("button", { name: /More/ })
    await expect(more.locator('[data-update-dot="security"]')).toBeVisible()
    await more.click()
    const sheet = page.getByRole("dialog")
    await expect(
      sheet.locator('a[href="/settings"] [data-update-mark="security"]')
    ).toBeVisible()
    await sheet.getByRole("link", { name: /Settings/ }).click()
    await page.getByRole("button", { name: /^Server/ }).click()
    const block = updates(page)
    await expect(block.getByText("Dues v1.3.0")).toBeVisible()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true)
    await shot(page, "phone-light-available")
  })

  test("the progress sheet keeps its size as the steps change", async ({
    page,
  }) => {
    const server = await standIn(
      page,
      overview({ available: offer(), run: run({ step: "download" }) })
    )
    await page.emulateMedia({ colorScheme: "dark" })
    await signIn(page, "/settings?section=server")
    await updates(page).getByRole("button", { name: "Show progress" }).click()
    const sheet = page.getByRole("dialog", { name: "Update to v1.3.0" })
    await expect(sheet.getByRole("listitem").first()).toHaveAttribute(
      "aria-current",
      "step"
    )
    await page.waitForTimeout(700)
    const opened = await box(page)
    server.state = { ...server.state, run: run({ step: "start" }) }
    await expect(sheet.getByRole("listitem").nth(4)).toHaveAttribute(
      "aria-current",
      "step"
    )
    expect(await box(page)).toEqual(opened)
    server.state = {
      ...server.state,
      run: run({
        state: "failed",
        step: "start",
        error: "The previous version did not start again. Check the server.",
        backup: "/data/backups/pre-update-1.2.0-to-1.3.0",
        replaced: null,
      }),
    }
    await expect(sheet.getByTestId("update-status")).toContainText(
      "The update needs attention."
    )
    expect(await box(page)).toEqual(opened)
    await shot(page, "phone-dark-failed")
  })
})

test("dark theme, desktop: the release and its notes", async ({ page }) => {
  await standIn(page, overview({ available: offer({ major: true }) }))
  await page.emulateMedia({ colorScheme: "dark" })
  await signIn(page, "/settings?section=server")
  await expect(updates(page).getByText("Dues v1.3.0")).toBeVisible()
  await shot(page, "desktop-dark-available")
})
