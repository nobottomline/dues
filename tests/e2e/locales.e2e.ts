import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import { LANGUAGE_IDS, LANGUAGES } from "../../shared/locales"
import { formatMessage } from "../../shared/message-format"
import { loadCatalog } from "../../src/i18n/catalogs"
import { attachOwnerSession, signIn as enter } from "./owner-session"

async function signIn(page: Page) {
  await enter(page)
  await page.addLocatorHandler(
    page.getByRole("dialog", { name: "Welcome to Dues" }),
    (invite) => invite.getByRole("button", { name: "Skip" }).click()
  )
}

async function visit(page: Page, path: string) {
  await page.evaluate((to) => {
    history.pushState(null, "", to)
    dispatchEvent(new PopStateEvent("popstate"))
  }, path)
  await expect(page).toHaveURL(path)
}

async function fit(page: Page, label: string) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    )
  })
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const root = document.documentElement
          const overflow = root.scrollWidth - root.clientWidth
          if (overflow <= 0) return { overflow: 0, outside: [] }
          const outside = Array.from(document.querySelectorAll("body *"))
            .filter(
              (el) => el.getBoundingClientRect().right > root.clientWidth + 1
            )
            .slice(0, 8)
            .map((el) => [
              el.tagName,
              el.getAttribute("data-slot"),
              el.getAttribute("class")?.slice(0, 72),
              Math.round(el.getBoundingClientRect().right),
            ])
          return { overflow, outside }
        }),
      { message: label }
    )
    .toEqual({ overflow: 0, outside: [] })
}

test("mobile language picker fits all languages and saves the selection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page)
  await page.getByRole("button", { name: "More", exact: true }).click()
  const more = page.getByRole("dialog", { name: "More" })
  await more.getByRole("combobox", { name: "Language" }).click()
  const options = page.getByRole("option")
  await expect(options).toHaveCount(LANGUAGE_IDS.length)
  await expect(options.getByText(LANGUAGES.de.label)).toBeVisible()
  await fit(page, "language picker")
  const out = process.env.E2E_SCREENSHOTS
  if (out) {
    await mkdir(out, { recursive: true })
    await page.screenshot({ path: join(out, "language-picker-390.png") })
  }
  await page.getByRole("option", { name: LANGUAGES.de.label }).click()
  await expect(page.locator("html")).toHaveAttribute("lang", "de")
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("dues.locale")))
    .toBe("de")
  await page.reload()
  await expect(page.locator("html")).toHaveAttribute("lang", "de")
})

test.describe("language load failure", () => {
  // A dictionary is cached by the service worker once used. Test the first
  // visit, when the network supplies the chunk and no worker controls the
  // page.
  test.use({ serviceWorkers: "block" })

  test("keeps the active language and recovers after a reload", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "checks Chromium's failed module cache"
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await signIn(page)
    // The German catalog (vite.config.ts names language chunks `locale-*`).
    const chunk = "**/assets/locale-de-*.js"
    await page.route(chunk, (route) => route.abort())
    const pickGerman = async () => {
      await page.getByRole("button", { name: "More", exact: true }).click()
      await page
        .getByRole("dialog", { name: "More" })
        .getByRole("combobox", { name: "Language" })
        .click()
      await page.getByRole("option", { name: "Deutsch" }).click()
    }
    await pickGerman()
    const more = page.getByRole("dialog", { name: "More" })
    const error = page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Could not load that language." })
    await expect(error).toBeVisible()
    await expect(page.locator("html")).toHaveAttribute("lang", "en")
    expect(
      await page.evaluate(() => localStorage.getItem("dues.locale"))
    ).toBeNull()
    // Recovery is available without dismissing the picker first.
    await expect(more).toBeVisible()
    await page.unroute(chunk)
    await Promise.all([
      page.waitForEvent("domcontentloaded"),
      error.getByRole("button", { name: "Reload page" }).click(),
    ])
    await pickGerman()
    await expect(page.locator("html")).toHaveAttribute("lang", "de")
  })
})

for (const locale of ["de", "zh-Hans", "ja"] as const) {
  test(`pages fit phones and tablets without scrolling sideways in ${locale}`, async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(55_000)
    await attachOwnerSession(page)
    const { messages: t } = await loadCatalog(locale)
    const headings = (name: string) =>
      page.getByRole("main").getByRole("heading", { name, exact: true })
    const out = process.env.E2E_SCREENSHOTS
    if (out) await mkdir(out, { recursive: true })
    const origin = new URL(baseURL!).origin
    const post = async (path: string, data: unknown) => {
      const response = await page.request.post(path, {
        data,
        headers: { origin },
      })
      expect(response.ok(), path).toBe(true)
      return response.json()
    }
    const tool = `Locale QA ${locale} ${Date.now()}`
    const today = new Date().toISOString().slice(0, 10)
    const service = await post("/api/v1/services", { name: tool })
    const account = await post("/api/v1/accounts", {
      serviceId: service.id,
      label: "Annual",
    })
    await post("/api/v1/payments", {
      accountId: account.id,
      amountMinor: 8900,
      currency: "USD",
      paidOn: today,
    })
    const wallet = await post("/api/v1/spending/accounts", {
      name: tool,
      currency: "USD",
    })
    await post("/api/v1/spending/entries", {
      accountId: wallet.id,
      occurredOn: today,
      amountMinor: -1200,
      description: "Synthetic lunch",
    })

    await page.addInitScript(
      (tag) => localStorage.setItem("dues.locale", tag),
      locale
    )
    await page.goto("/")
    await page.addLocatorHandler(
      page.getByRole("dialog", { name: t["tour.invite.title"] }),
      (invite) => invite.getByRole("button", { name: t["tour.skip"] }).click()
    )
    await expect(page.locator("html")).toHaveAttribute("lang", locale)
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr")
    await page.emulateMedia({ reducedMotion: "reduce" })
    const dock = page.locator(
      "[data-slot=sidebar-wrapper] > [data-slot=selection-dock]"
    )
    const shot = async (screen: string, width: number) => {
      await fit(page, `${locale} ${screen} at ${width}px`)
      if (out)
        await page.screenshot({
          path: join(out, `${locale}-${screen}-${width}.png`),
        })
    }
    const screens = [
      ["/", "overview", t["overview.recent"]],
      ["/payments", "payments", t["nav.payments"]],
      ["/spending", "spending", t["nav.spending"]],
      ["/settings", "settings", t["settings.title"]],
    ] as const
    const widths = [320, 390, 1024, 1280]
    for (const [path, label, heading] of screens) {
      await visit(page, path)
      await expect(headings(heading).first()).toBeVisible()
      for (const width of widths) {
        await page.setViewportSize({ width, height: 844 })
        await shot(label, width)
      }
      if (path === "/payments" || path === "/spending") {
        if (path === "/payments") {
          await page
            .getByRole("checkbox", { name: new RegExp(tool) })
            .first()
            .click()
        } else {
          await page
            .getByRole("button", { name: t["spending.select"], exact: true })
            .click()
          const title = formatMessage(
            t["spending.selectAllShown"],
            { count: "COUNT" },
            locale
          )
          const [start, end] = title.split("COUNT")
          const escape = (value: string) =>
            value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          await page
            .getByRole("button", {
              name: new RegExp(`^${escape(start)}.+${escape(end)}$`),
            })
            .click()
        }
        const bar = dock.locator(
          path === "/payments"
            ? "[data-slot=bulk-bar]"
            : "[data-slot=spending-bulk-bar]"
        )
        for (const width of widths) {
          await page.setViewportSize({ width, height: 844 })
          await expect(bar).toBeVisible()
          const box = (await bar.boundingBox())!
          expect(box.x).toBeGreaterThanOrEqual(0)
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1)
          await shot(`${label}-selection`, width)
        }
      }
    }
  })
}
