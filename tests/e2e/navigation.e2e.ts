import { expect, test, type Page, type Request } from "@playwright/test"
import { signIn } from "./owner-session"

// Moving between pages on a slow connection: the page being left stays
// until the next one has its data, then that one shows whole. No frame
// may show a placeholder that turns into something else.

/** Skeleton blocks in the page on any frame from now on. */
async function watchSkeletons(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __skeletons: number }
    w.__skeletons = 0
    const tick = () => {
      const n = document.querySelectorAll(
        '#main-content [data-slot="skeleton"]'
      ).length
      w.__skeletons = Math.max(w.__skeletons, n)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  return () =>
    page.evaluate(
      () => (window as unknown as { __skeletons: number }).__skeletons
    )
}

test("pages open whole on a slow connection, never on a placeholder", async ({
  page,
}) => {
  await signIn(page)
  await expect(page.locator("#main-content")).not.toBeEmpty()
  // Every API answer takes a third of a second, as over a slow mobile link.
  await page.route("**/api/v1/**", async (route) => {
    await new Promise((done) => setTimeout(done, 350))
    await route.continue()
  })
  // By address: a link's name also carries its counter ("Spending 3").
  const nav = page.getByRole("navigation").first()
  for (const [link, heading] of [
    ["/spending", "Spending"],
    ["/money", "Money"],
    ["/subscriptions", "Subscriptions"],
    ["/payments", "Payments"],
  ] as const) {
    const skeletons = await watchSkeletons(page)
    await nav.locator(`a[href="${link}"]`).first().click()
    await expect(
      page.getByRole("heading", { level: 1, name: heading })
    ).toBeVisible()
    expect(await skeletons(), `placeholder on the way to ${link}`).toBe(0)
  }
})

test("typing a search never waits for the session check", async ({ page }) => {
  await page.clock.install()
  await signIn(page, "/payments")
  await expect(
    page.getByRole("heading", { level: 1, name: "Payments" })
  ).toBeVisible()
  // A minute later the profile is old: the next address change rechecks
  // the session first, and the server takes its time to answer.
  await page.clock.fastForward(61_000)
  let checks = 0
  await page.route("**/api/v1/me", async (route) => {
    checks++
    await new Promise((done) => setTimeout(done, 1_500))
    await route.continue()
  })
  const box = page.getByPlaceholder("Search").first()
  await box.click()
  await page.keyboard.type("net", { delay: 20 })
  // The pause sends "net" off; typing goes on while the router waits.
  await page.waitForTimeout(400)
  await page.keyboard.type("flix", { delay: 20 })
  await expect(box).toHaveValue("netflix")
  await page.waitForTimeout(600)
  await expect(box).toHaveValue("netflix")
  // Both searches arrive; the box keeps what was typed, the address follows.
  await expect(page).toHaveURL(/q=netflix/, { timeout: 10_000 })
  await expect(box).toHaveValue("netflix")
  // The case at hand: the session was checked while typing went on.
  expect(checks).toBeGreaterThan(0)
})

test("back and forward bring their search and tab with them", async ({
  page,
}) => {
  await signIn(page, "/payments")
  const box = page.getByPlaceholder("Search").first()
  await box.fill("net")
  await expect(page).toHaveURL(/q=net/)
  // Payments in the sidebar: the same page, no search.
  await page
    .getByRole("navigation")
    .first()
    .locator('a[href="/payments"]')
    .first()
    .click()
  await expect(page).not.toHaveURL(/q=/)
  await expect(box).toHaveValue("")
  await page.goBack()
  await expect(page).toHaveURL(/q=net/)
  await expect(box).toHaveValue("net")
  await page.goForward()
  await expect(page).not.toHaveURL(/q=/)
  await expect(box).toHaveValue("")

  await page.goto("/money")
  const tab = (name: RegExp) => page.getByRole("tab", { name })
  await tab(/cards/i).click()
  await expect(page).toHaveURL(/tab=methods/)
  await expect(tab(/cards/i)).toHaveAttribute("aria-selected", "true")
  await page.goBack()
  await expect(tab(/paybacks/i)).toHaveAttribute("aria-selected", "true")
  await page.goForward()
  await expect(page).toHaveURL(/tab=methods/)
  await expect(tab(/cards/i)).toHaveAttribute("aria-selected", "true")
})

test("a search typed just before leaving does not pull the page back", async ({
  page,
}) => {
  await page.clock.install()
  await signIn(page, "/payments")
  // Spending's data is held until the test lets it go: Payments stays on
  // screen for as long as needed.
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route("**/api/v1/spending**", async (route) => {
    await held
    await route.continue()
  })
  const box = page.getByPlaceholder("Search").first()
  await expect(box).toBeVisible()
  // The page's time stands still: the search's pause cannot end yet.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2_000))
  await box.fill("late")
  await page
    .getByRole("navigation")
    .first()
    .locator('a[href="/spending"]')
    .first()
    .click()
  await expect(page).toHaveURL(/\/spending$/)
  // Time runs past the pause while Payments is still mounted: the click
  // cancelled the pending search, and a search due now would see it is
  // leaving; either way the page stays on its way to Spending.
  await page.clock.runFor(300)
  await expect(
    page.getByRole("heading", { level: 1, name: "Payments" })
  ).toBeVisible()
  await expect(box).toHaveValue("late")
  await expect(page).toHaveURL(/\/spending$/)
  release()
  await page.clock.resume()
  await expect(
    page.getByRole("heading", { level: 1, name: "Spending" })
  ).toBeVisible()
  await expect(page).toHaveURL(/\/spending$/)
})

test("an address with a trailing slash or capitals works the same", async ({
  page,
}) => {
  await signIn(page, "/Payments/")
  await page.getByPlaceholder("Search").first().fill("net")
  await expect(page).toHaveURL(/q=net/)
  await page.goto("/money/")
  await page.getByRole("tab", { name: /cards/i }).click()
  await expect(page).toHaveURL(/tab=methods/)
  await page.goBack()
  await expect(page.getByRole("tab", { name: /paybacks/i })).toHaveAttribute(
    "aria-selected",
    "true"
  )
})

test.describe("a page whose code fails to load", () => {
  // The worker's precache would hand the chunk over; this is about the
  // network failing it.
  test.use({ serviceWorkers: "block" })

  /** Counts loads of the page's document from now on. */
  function countLoads(page: Page) {
    let loads = 0
    page.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame())
        loads++
    })
    return () => loads
  }

  /** Waits until every release check of the current document has ended. */
  async function checksAnswered(page: Page) {
    let asked = 0
    const open = new Set<Request>()
    const isCheck = (request: Request) =>
      new URL(request.url()).pathname === "/api/build"
    page.on("request", (request) => {
      // A new document: the old one's checks no longer matter.
      if (
        request.isNavigationRequest() &&
        request.frame() === page.mainFrame()
      ) {
        asked = 0
        open.clear()
      }
      if (!isCheck(request)) return
      asked++
      open.add(request)
    })
    // The page reads only the headers.
    page.on("response", (response) => open.delete(response.request()))
    page.on("requestfailed", (request) => open.delete(request))
    return async () => {
      await expect.poll(() => asked > 0 && open.size === 0).toBe(true)
      // The page's own handling of the answer, then its turn to act on it.
      await page.evaluate(() => new Promise((done) => setTimeout(done, 200)))
    }
  }

  test("says so on the release the server runs, and a retry reloads", async ({
    page,
    browserName,
  }) => {
    // Cut short, not replaced: as Safari does to every load of a page
    // being left, while its scripts still run.
    let cut = true
    await page.route("**/assets/spending-*.js", (route) =>
      cut ? route.abort() : route.continue()
    )
    await signIn(page, "/payments")
    await expect(
      page.getByRole("heading", { level: 1, name: "Payments" })
    ).toBeVisible()
    const loads = countLoads(page)
    const answered = await checksAnswered(page)
    await page
      .getByRole("navigation")
      .first()
      .locator('a[href="/spending"]')
      .first()
      .click()
    await expect(page.getByText("This page could not be shown.")).toBeVisible()
    await expect(page.getByText(/This page could not be loaded/)).toBeVisible()
    await answered()
    expect(loads()).toBe(0)
    // A browser may keep a failed module failed for the page's life:
    // trying again reloads.
    cut = false
    await page.getByRole("button", { name: "Try again" }).click()
    await expect.poll(loads).toBe(1)
    await expect(page).toHaveURL(/\/spending$/)
    // Playwright's WebKit keeps the cut chunk failed for this page even
    // across reloads (a new page loads it); Chromium shows the recovery.
    if (browserName !== "webkit")
      await expect(
        page.getByRole("heading", { level: 1, name: "Spending" })
      ).toBeVisible()
  })

  test("takes a newer release the server names, once", async ({ page }) => {
    await page.route("**/assets/spending-*.js", (route) => route.abort())
    await signIn(page, "/payments")
    await expect(
      page.getByRole("heading", { level: 1, name: "Payments" })
    ).toBeVisible()
    // A deploy happened: the server runs a later build than this page.
    await page.route("**/api/build", async (route) => {
      const response = await route.fetch()
      await route.fulfill({
        response,
        headers: { ...response.headers(), "x-dues-build": "zzzzzzzzz-next" },
      })
    })
    const loads = countLoads(page)
    const answered = await checksAnswered(page)
    const reloaded = page.waitForEvent("load")
    await page
      .getByRole("navigation")
      .first()
      .locator('a[href="/spending"]')
      .first()
      .click()
    await reloaded
    expect(loads()).toBe(1)
    // The reloaded page fails the same way; it does not reload again.
    await expect(page.getByText("This page could not be shown.")).toBeVisible()
    await answered()
    expect(loads()).toBe(1)
  })
})

test("a month's figures and its lines change together", async ({ page }) => {
  await signIn(page)
  // A card with a line in this month and one in the month before, so both
  // months have figures and lines of their own.
  const api = async (path: string, body: unknown) => {
    const answer = await page.request.post(`/api/v1${path}`, {
      headers: { origin: new URL(page.url()).origin },
      data: body,
    })
    expect(answer.ok(), `${path}: ${answer.status()}`).toBe(true)
    return answer.json()
  }
  const account = await api("/spending/accounts", {
    name: "Period card",
    kind: "card",
    currency: "EUR",
  })
  const today = new Date()
  const day = (back: number) =>
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 12))
      .toISOString()
      .slice(0, 10)
  for (const [back, name] of [
    [0, "This month shop"],
    [1, "Month before shop"],
  ] as const)
    await api("/spending/entries", {
      accountId: account.id,
      occurredOn: day(back),
      amountMinor: -2500,
      description: name,
    })
  await page.goto("/spending")
  await expect(
    page.getByRole("heading", { level: 1, name: "Spending" })
  ).toBeVisible()
  await expect(page.getByText("Spent in total")).toBeVisible()
  // The lines of the month take their time; its figures do not.
  await page.route("**/api/v1/spending/operations**", async (route) => {
    await new Promise((done) => setTimeout(done, 900))
    await route.continue()
  })
  // On every frame: the month the period names, and the shop the lines
  // under it name. One is of this month, the other of the month before,
  // so a frame showing both says the halves came apart.
  await page.evaluate(() => {
    const w = window as unknown as { __mixed: string[] }
    w.__mixed = []
    const tick = () => {
      const period = document.querySelector("span.min-w-36")?.textContent ?? ""
      const text = document.querySelector("#main-content")?.textContent ?? ""
      const lines = ["This month shop", "Month before shop"].filter((name) =>
        text.includes(name)
      )
      if (period && lines.length) w.__mixed.push(`${period}|${lines.join("+")}`)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const operationsLanded = (q: string, withMonth: boolean) =>
    page.waitForResponse((response) => {
      const url = new URL(response.url())
      return (
        url.pathname === "/api/v1/spending/operations" &&
        url.searchParams.get("q") === q &&
        url.searchParams.has("month") === withMonth &&
        response.ok()
      )
    })
  const nextFrames = () =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    )
  // The same must hold while a search is on: the figures wait for the
  // searched lines of the new month, not for lines nobody is looking at.
  const firstShop = operationsLanded("shop", false)
  await page.getByPlaceholder("Search").first().fill("shop")
  await firstShop
  await expect(
    page.getByRole("button", { name: /This month shop/ }).first()
  ).toBeVisible()
  await expect(page.getByText("Month before shop")).toHaveCount(0)
  const month = page.locator("span.min-w-36")
  const first = await month.textContent()
  const prevShop = operationsLanded("shop", true)
  await page.getByRole("button", { name: "Previous month" }).click()
  await expect(month).not.toHaveText(first ?? "", { timeout: 10_000 })
  await prevShop
  await expect(
    page.getByRole("button", { name: /Month before shop/ }).first()
  ).toBeVisible()
  await expect(page.getByText("This month shop")).toHaveCount(0)
  await nextFrames()
  const before = await month.textContent()
  // A different search: this month's figures stay in hand, but nobody has
  // asked for its lines under this search yet.
  const prevMonthSearch = operationsLanded("month", true)
  await page.getByPlaceholder("Search").first().fill("month")
  await prevMonthSearch
  await expect(
    page.getByRole("button", { name: /Month before shop/ }).first()
  ).toBeVisible()
  // "Today" goes back to a month whose figures are already cached, while
  // its lines have to be read: the halves must still move together.
  const todayMonthSearch = operationsLanded("month", false)
  await page.getByRole("button", { name: "Today" }).click()
  await expect(month).toHaveText(first ?? "", { timeout: 10_000 })
  await todayMonthSearch
  await expect(
    page.getByRole("button", { name: /This month shop/ }).first()
  ).toBeVisible()
  await expect(page.getByText("Month before shop")).toHaveCount(0)
  await nextFrames()
  const seen = await page.evaluate(
    () => (window as unknown as { __mixed: string[] }).__mixed
  )
  // Every frame showed one month's figures over that month's own lines,
  // and the page went from this month to the one before and back.
  const pairs = seen.filter((pair, i) => pair !== seen[i - 1])
  expect(pairs, "the figures and the lines named different months").toEqual([
    `${first}|This month shop`,
    `${before}|Month before shop`,
    `${first}|This month shop`,
  ])
})
