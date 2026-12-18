import { expect, test, type Locator, type Page } from "@playwright/test"
import { signIn } from "./owner-session"

/*
 * The product tour on a ledger that holds something: it walks the real
 * sections, in order, and each step's button says where it goes. The data
 * is this file's own, written through the API and removed afterwards, so
 * the walk is the same whatever the other suites left behind.
 */

test.describe.configure({ mode: "serial" })

const DAY = 86_400_000
const iso = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10)

type Seed = {
  serviceId: string
  partyId: string
  spendingAccountId: string
  paymentIds: string[]
  entryIds: string[]
}

/** Writes records through the API, as the page's own session. */
function poster(page: Page) {
  const origin = new URL(page.url()).origin
  return async <T>(path: string, data: unknown): Promise<T> => {
    const response = await page.request.post(`/api/v1${path}`, {
      data,
      headers: { origin },
    })
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true)
    return (await response.json()) as T
  }
}

/** A subscription with history, a payer owed something, and a statement. */
async function seed(page: Page): Promise<Seed> {
  const post = poster(page)
  const service = await post<{ id: string }>("/services", {
    name: "Tour Archive",
    category: "cloud",
  })
  const plan = await post<{ id: string }>("/plans", {
    serviceId: service.id,
    name: "Tour Plus",
    rank: 1,
  })
  const account = await post<{ id: string }>("/accounts", {
    serviceId: service.id,
    label: "tour@example.test",
    intervalUnit: "month",
    intervalCount: 1,
  })
  const party = await post<{ id: string }>("/parties", { name: "Tour Payer" })
  // Two periods back to back: the bar has history and the next charge falls
  // where the newer one ends.
  const paymentIds: string[] = []
  for (const daysAgo of [35, 5]) {
    const payment = await post<{ id: string }>("/payments", {
      accountId: account.id,
      planId: plan.id,
      kind: "subscription",
      paidOn: iso(daysAgo),
      amountMinor: 1200,
      currency: "USD",
      // The newer one is someone else's to pay back, so Money has a payer
      // with something still to request.
      ...(daysAgo === 5 ? { reimburseById: party.id } : {}),
    })
    paymentIds.push(payment.id)
  }
  const spendingAccount = await post<{ id: string }>("/spending/accounts", {
    name: "Tour Card Account",
    kind: "card",
    currency: "USD",
  })
  const entry = await post<{ id: string }>("/spending/entries", {
    accountId: spendingAccount.id,
    occurredOn: iso(2),
    currency: "USD",
    amountMinor: -2500,
    description: "Tour Corner Shop",
    purpose: "spend",
  })
  return {
    serviceId: service.id,
    partyId: party.id,
    spendingAccountId: spendingAccount.id,
    paymentIds,
    entryIds: [entry.id],
  }
}

async function unseed(page: Page, made: Seed) {
  const origin = new URL(page.url()).origin
  const dropped = await page.request.post("/api/v1/payments/bulk-delete", {
    data: { ids: made.paymentIds },
    headers: { origin },
  })
  expect(dropped.ok(), await dropped.text()).toBe(true)
  // In the order the ledger allows: its records, then what holds them.
  const paths = [
    ...made.entryIds.map((id) => `/spending/entries/${id}`),
    `/services/${made.serviceId}`,
    `/parties/${made.partyId}`,
    `/spending/accounts/${made.spendingAccountId}`,
  ]
  for (const path of paths) {
    const gone = await page.request.delete(`/api/v1${path}`, {
      headers: { origin },
    })
    expect(gone.status(), `${path}: ${await gone.text()}`).toBe(204)
  }
}

/** The window the tour cuts: PAD of room around the section and a hairline. */
async function ringHugs(page: Page, target: Locator) {
  const ring = page.locator("[data-tour-ring]")
  await expect(async () => {
    const [r, b] = await Promise.all([ring.boundingBox(), target.boundingBox()])
    expect(Math.abs(b!.x - r!.x - 7)).toBeLessThan(1)
    expect(Math.abs(b!.y - r!.y - 7)).toBeLessThan(1)
    expect(Math.abs(r!.width - b!.width - 14)).toBeLessThan(1)
    expect(Math.abs(r!.height - b!.height - 14)).toBeLessThan(1)
  }).toPass({ timeout: 3000 })
}

/** A detail the step talks about really lies inside the window it cuts. */
async function ringCovers(page: Page, inner: Locator) {
  const ring = page.locator("[data-tour-ring]")
  await expect(async () => {
    const [r, b] = await Promise.all([ring.boundingBox(), inner.boundingBox()])
    expect(b!.x).toBeGreaterThanOrEqual(r!.x)
    expect(b!.y).toBeGreaterThanOrEqual(r!.y)
    expect(b!.x + b!.width).toBeLessThanOrEqual(r!.x + r!.width)
    expect(b!.y + b!.height).toBeLessThanOrEqual(r!.y + r!.height)
  }).toPass({ timeout: 3000 })
}

/**
 * The account a marked row is about. Both pages put its label first in the
 * row, so one step's record can be checked against the next one's.
 */
async function accountOf(row: Locator) {
  return (await row.locator("span").first().innerText()).trim()
}

/**
 * Signed in with the one-time offer already behind this person, so these
 * tests always start the tour the same way: from Settings.
 */
async function signInSeen(page: Page) {
  await signIn(page)
  const response = await page.request.put("/api/v1/me/tour", {
    data: { done: true },
    headers: { origin: new URL(page.url()).origin },
  })
  expect(response.status()).toBe(204)
}

/** Takes the tour again, from Settings (its General section on a phone). */
async function replay(page: Page, from = "/settings?section=general") {
  await page.goto(from)
  await page.getByRole("button", { name: "Show the tour" }).click()
}

/**
 * What a step has to hold whatever the screen does: the whole card and the
 * button that leads on inside the screen, the window around the section
 * clear of both and inside the screen as well, and what the step says
 * actually readable — its title and a line of its text in view, the rest of
 * that text reachable inside the card, and the button's name whole rather
 * than an ellipsis. Read in the browser's own pixels, so a page zoom counts.
 */
async function framed(page: Page) {
  return page.evaluate(() => {
    const ring = document.querySelector("[data-tour-ring]")
    const lit =
      ring && getComputedStyle(ring).display !== "none"
        ? ring.getBoundingClientRect()
        : null
    const card = document.querySelector('[role="dialog"]')!
    const box = card.getBoundingClientRect()
    const lead = [...card.querySelectorAll("button")].pop()!
    const button = lead.getBoundingClientRect()
    const title = document.getElementById("tour-step-title")!
    const body = document.getElementById("tour-step-body")!
    const w = window.innerWidth
    const h = window.innerHeight
    // A fraction of a pixel is rounding, not a card off the screen.
    const out = (r: DOMRect) =>
      r.x < -0.6 || r.y < -0.6 || r.right > w + 0.6 || r.bottom > h + 0.6
    // Drawn where a person would look for it, rather than scrolled out of
    // the card or behind something else.
    const seen = (el: Element, down: number) => {
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) return false
      const at = document.elementFromPoint(
        r.x + Math.min(r.width / 2, 40),
        r.y + down
      )
      return !!at && (at === el || el.contains(at))
    }
    // The rest of what the step says: reached inside the card, and reached
    // from the keyboard rather than by a pointer alone.
    const more = body.scrollHeight > body.clientHeight + 1
    body.scrollTop = body.scrollHeight
    const toEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 1.5
    body.scrollTop = 0
    return {
      cardOffScreen: out(box),
      leadOffScreen: out(button),
      lit: !!lit,
      overTheSection:
        !!lit &&
        lit.x < box.right - 0.6 &&
        lit.right > box.x + 0.6 &&
        lit.y < box.bottom - 0.6 &&
        lit.bottom > box.y + 0.6,
      windowOffSide: !!lit && (lit.x < -0.6 || lit.right > w + 0.6),
      titleHidden: !seen(title, 6),
      bodyLost: !seen(body, 6) || (more && (!toEnd || body.tabIndex !== 0)),
      leadCut: lead.scrollWidth > lead.clientWidth + 1,
    }
  })
}

/**
 * Walks the whole tour by clicking the button that leads on, as a person
 * does, checking what each step holds before moving on.
 */
async function walk(page: Page, zoom: number, where: string) {
  await replay(page)
  if (zoom !== 1)
    await page.evaluate((z) => {
      document.documentElement.style.zoom = String(z)
    }, zoom)
  const card = page.getByRole("dialog")
  await expect(card).toBeVisible()
  let steps = 0
  while ((await card.count()) > 0) {
    steps++
    expect(steps, "the walk ends").toBeLessThan(12)
    // Once the step has brought its section to where it wants it.
    await expect(async () => {
      expect(await framed(page), `${where}, step ${steps}`).toEqual({
        cardOffScreen: false,
        leadOffScreen: false,
        lit: true,
        overTheSection: false,
        windowOffSide: false,
        titleHidden: false,
        bodyLost: false,
        leadCut: false,
      })
    }).toPass({ timeout: 5000 })
    await card.getByRole("button").last().click()
    await page.waitForTimeout(150)
  }
  return steps
}

let made: Seed

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signInSeen(page)
  made = await seed(page)
  await page.close()
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signIn(page)
  await unseed(page, made)
  await page.close()
})

test("walks the ledger it finds, section by section", async ({ page }) => {
  await signInSeen(page)
  await replay(page)
  // The month's figure, then what the Spending total is made of.
  await expect(
    page.getByRole("dialog", { name: "What this month counts" })
  ).toBeVisible()
  await expect(page).toHaveURL("/")
  await expect(page.getByText("1/5")).toBeVisible()
  await ringHugs(page, page.locator('[data-tour="overview-month"]'))

  await page.getByRole("button", { name: "Open Spending" }).click()
  await expect(
    page.getByRole("dialog", { name: "What the spending total counts" })
  ).toBeVisible()
  await expect(page).toHaveURL("/spending")
  await ringHugs(page, page.locator('[data-tour="spending-total"]'))

  // One running subscription, then the service it belongs to: the button
  // names that service, so the two steps stay on one record whichever
  // subscription this ledger puts first.
  await page.getByRole("button", { name: "Open Subscriptions" }).click()
  const subs = page.getByRole("dialog", {
    name: "One subscription, month by month",
  })
  await expect(subs).toBeVisible()
  await expect(page).toHaveURL("/subscriptions")
  // Exactly one row carries the step's anchor.
  const row = page.locator('[data-tour="subs-live"]')
  await expect(row).toHaveCount(1)
  const label = await accountOf(row)
  await ringHugs(page, row)

  const onward = subs.getByRole("button", { name: /^Open / })
  const service = (await onward.textContent())!.replace(/^Open /, "").trim()
  await onward.click()
  await expect(
    page.getByRole("dialog", { name: "When the next charge falls" })
  ).toBeVisible()
  await expect(page).toHaveURL(/\/services\//)
  // By the DOM, not by role: the app behind the tour is inert and hidden
  // from assistive tech while a step is up.
  await expect(page.locator("#main-content h1")).toHaveText(service)
  // The step lifts the account itself out of the page, not the timeline
  // above it: one row of the list is marked, it holds the account the step
  // before was about, and the charge this step promises is a date inside
  // the window it cuts.
  const account = page.locator('[data-tour="service-account"]')
  await expect(account).toHaveCount(1)
  await expect(page.locator("#main-content li[data-tour]")).toHaveCount(1)
  expect(await accountOf(account)).toBe(label)
  const due = account.locator("span").filter({ hasText: /Next\b/ })
  await expect(due).toHaveText(/Next\s+\S+/)
  await ringHugs(page, account)
  await ringCovers(page, due)

  // Last, the payer with something still to come back.
  await page.getByRole("button", { name: "Open Money" }).click()
  await expect(
    page.getByRole("dialog", { name: "What is still to come back" })
  ).toBeVisible()
  await expect(page).toHaveURL("/money")
  await expect(page.getByText("5/5")).toBeVisible()
  const owed = page.locator('[data-tour="money-owed"]')
  await expect(owed).toHaveCount(1)
  await expect(owed).toContainText("Not requested yet")
  await ringHugs(page, owed)

  await page.getByRole("button", { name: "Finish tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  // Back at the address the tour started from, and the rows it marked
  // carry nothing once it is over.
  await expect(page).toHaveURL("/settings?section=general")
  await page.goto("/money")
  await expect(page.locator('[data-tour="money-owed"]')).toHaveCount(0)
})

test("marks one account out of several, at a phone's width too", async ({
  page,
}) => {
  await signInSeen(page)
  // Which account the walk drills into is this ledger's choice, so it is
  // read off the step itself; a second account then joins that service, and
  // the walk is taken again to the page that now lists both.
  await replay(page)
  await page.getByRole("button", { name: "Open Spending" }).click()
  await page.getByRole("button", { name: "Open Subscriptions" }).click()
  await page.getByRole("button", { name: /^Open / }).click()
  await expect(page).toHaveURL(/\/services\//)
  const serviceId = new URL(page.url()).pathname.split("/").pop()!
  await page.getByRole("button", { name: "Close the tour" }).click()
  const other = await poster(page)<{ id: string }>("/accounts", {
    serviceId,
    label: "second@example.test",
    intervalUnit: "month",
    intervalCount: 1,
  })
  try {
    // A list row, not a page-wide band: the step needs no anchor of its own
    // for a phone, and the window hugs that one row at this width.
    await page.setViewportSize({ width: 390, height: 780 })
    await replay(page)
    await page.getByRole("button", { name: "Open Spending" }).click()
    await page.getByRole("button", { name: "Open Subscriptions" }).click()
    const label = await accountOf(page.locator('[data-tour="subs-live"]'))
    await page.getByRole("button", { name: /^Open / }).click()
    await expect(
      page.getByRole("dialog", { name: "When the next charge falls" })
    ).toBeVisible()
    const marked = page.locator('[data-tour="service-account"]')
    await expect(marked).toHaveCount(1)
    expect(await accountOf(marked)).toBe(label)
    // The second account is on the page, and carries nothing.
    await expect(page.locator("#main-content")).toContainText(
      "second@example.test"
    )
    await expect(page.locator("#main-content li[data-tour]")).toHaveCount(1)
    await ringHugs(page, marked)
    await page.getByRole("button", { name: "Close the tour" }).click()
    await expect(page.getByRole("dialog")).toHaveCount(0)
  } finally {
    const gone = await page.request.delete(`/api/v1/accounts/${other.id}`, {
      headers: { origin: new URL(page.url()).origin },
    })
    expect(gone.status(), await gone.text()).toBe(204)
  }
})

test("ends where the person goes when they leave a step's page", async ({
  page,
}) => {
  await signInSeen(page)
  await replay(page)
  await page.getByRole("button", { name: "Open Spending" }).click()
  await expect(page).toHaveURL("/spending")
  // Their own step back out of the walk: the tour lets them go, and does
  // not pull them onto the step's page again. The walk left no entry of its
  // own in history, so back goes past Settings to the page before it.
  await page.goBack()
  await expect(page).not.toHaveURL(/\/spending$/)
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("holds every step on the screen, whatever its shape", async ({ page }) => {
  await signInSeen(page)
  // A tablet under a page zoom, where what fits beside a section at full
  // size no longer does; screens too short for a card above or below one;
  // and a phone. Each walk is clicked through, step by step.
  for (const [width, height, zoom] of [
    [820, 1024, 1.25],
    [900, 520, 1],
    [1280, 720, 1.5],
    [390, 760, 1],
    // A phone left on a short screen by a page zoom: neither the sections
    // nor the card fit as they stand, and both still have to be readable.
    [390, 640, 1.5],
  ] as const) {
    await page.setViewportSize({ width, height })
    const where = `${width}×${height} at ${zoom}`
    expect(await walk(page, zoom, where), where).toBe(5)
    await expect(page).toHaveURL("/settings?section=general")
  }
})

test("docks the card at the foot of a phone, clear of the section", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await signInSeen(page)
  await replay(page)
  const card = page.getByRole("dialog", { name: "What this month counts" })
  await expect(card).toBeVisible()
  // The card sits at the bottom, the full width of the screen less its
  // gutters, and the section it is about stays above it. Checked once the
  // card has eased into place.
  const figureBox = page.locator('[data-tour="overview-month-figure"]')
  await expect(async () => {
    const [box, figure] = await Promise.all([
      card.boundingBox(),
      figureBox.boundingBox(),
    ])
    expect(box!.x).toBeCloseTo(12, 0)
    expect(box!.width).toBeCloseTo(390 - 24, 0)
    expect(Math.abs(780 - (box!.y + box!.height) - 12)).toBeLessThan(2)
    expect(figure!.y + figure!.height).toBeLessThan(box!.y)
    expect(figure!.y).toBeGreaterThan(0)
  }).toPass({ timeout: 3000 })
  // The window hugs the figure, not the page-wide section.
  await ringHugs(page, page.locator('[data-tour="overview-month-figure"]'))
  await page.getByRole("button", { name: "Close the tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("says the step on its own where no screen holds both", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 })
  await signInSeen(page)
  await replay(page)
  // A phone at double page zoom: a section and a card worth reading cannot
  // both stand on 195×320 of layout. The step is said on its own, over the
  // app whole, rather than laid across the section it is about.
  await page.evaluate(() => {
    document.documentElement.style.zoom = "2"
  })
  const card = page.getByRole("dialog")
  await expect(card).toBeVisible()
  await expect(async () => {
    const held = await framed(page)
    expect(held.cardOffScreen).toBe(false)
    expect(held.leadOffScreen).toBe(false)
    expect(held.overTheSection).toBe(false)
    expect(held.titleHidden).toBe(false)
    expect(held.bodyLost).toBe(false)
    expect(held.leadCut).toBe(false)
  }).toPass({ timeout: 5000 })
  await page.getByRole("button", { name: "Close the tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("keeps a step still once it has settled", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 })
  await signInSeen(page)
  await replay(page)
  await page.evaluate(() => {
    document.documentElement.style.zoom = "1.5"
  })
  const card = page.getByRole("dialog")
  await expect(card).toBeVisible()
  const where = async () => {
    const box = (await card.boundingBox())!
    return [box.x, box.y, box.width, box.height].map((n) => Math.round(n))
  }
  // Nothing of the card moves or changes size after the step has come to
  // rest: no name swapped under the person, no spacing found a beat late.
  await expect(async () => {
    const first = await where()
    await page.waitForTimeout(400)
    expect(await where()).toEqual(first)
  }).toPass({ timeout: 6000 })
  await page.getByRole("button", { name: "Close the tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("stands on a surface of its own, not a second pane of glass", async ({
  page,
}) => {
  await signInSeen(page)
  await replay(page)
  const card = page.getByRole("dialog")
  await expect(card).toBeVisible()
  // The walk's own glass already blurs and dims the page under it; a step
  // over that is all but opaque, so nothing of the page reads through the
  // two of them — WebKit does not blur the step's backdrop a second time.
  const alpha = (fill: string) => {
    const cut = fill.match(/\/\s*([\d.]+)\s*\)/) ?? fill.match(/,\s*([\d.]+)\)/)
    return cut ? Number(cut[1]) : 1
  }
  // The card, and the arrow that points out of it in the card's own fill.
  const fills = [
    await card.evaluate((el) => getComputedStyle(el).backgroundColor),
    await card
      .locator("[data-tour-tip] path")
      .first()
      .evaluate((el) => getComputedStyle(el).fill),
  ]
  for (const fill of fills)
    expect(alpha(fill), fill).toBeGreaterThanOrEqual(0.95)
  await page.getByRole("button", { name: "Close the tour" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})
