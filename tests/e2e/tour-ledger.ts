import { expect, type Locator, type Page } from "@playwright/test"
import { signIn } from "./owner-session"

/*
 * A ledger the product tour has something real to walk through, written
 * through the API and removed afterwards, so the walk reads the same
 * whatever the other suites left behind. Shared by the suites that put the
 * walk itself under strain: a page that takes its time to open, and a list
 * too long to render whole.
 */

const DAY = 86_400_000
export const iso = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10)

/** Writes through the agent API, in this page's session. */
export function writer(page: Page) {
  const origin = new URL(page.url()).origin
  const post = async <T>(path: string, data: unknown): Promise<T> => {
    const response = await page.request.post(`/api/v1${path}`, {
      data,
      headers: { origin },
    })
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true)
    return (await response.json()) as T
  }
  const drop = async (path: string) => {
    const gone = await page.request.delete(`/api/v1${path}`, {
      headers: { origin },
    })
    expect(gone.status(), `${path}: ${await gone.text()}`).toBe(204)
  }
  const dropPayments = async (ids: string[]) => {
    if (ids.length === 0) return
    const dropped = await page.request.post("/api/v1/payments/bulk-delete", {
      data: { ids },
      headers: { origin },
    })
    expect(dropped.ok(), await dropped.text()).toBe(true)
  }
  return { post, drop, dropPayments }
}

/** Runs `count` writes a handful at a time, rather than one by one. */
export async function inBatches(
  count: number,
  run: (i: number) => Promise<unknown>,
  at = 20
) {
  for (let from = 0; from < count; from += at)
    await Promise.all(
      Array.from({ length: Math.min(at, count - from) }, (_, k) =>
        run(from + k)
      )
    )
}

export type Walk = {
  serviceName: string
  serviceId: string
  accountId: string
  label: string
  spendingAccountId: string
  paymentIds: string[]
  entryIds: string[]
}

/**
 * One running subscription with the most history in this ledger — so the
 * walk drills into it — costing almost nothing, so every other running
 * subscription sorts above it on the Subscriptions page. A month of
 * spending beside it gives the walk its Spending step.
 */
export async function seedWalk(page: Page): Promise<Walk> {
  const { post } = writer(page)
  const serviceName = "Walk Archive"
  const service = await post<{ id: string }>("/services", {
    name: serviceName,
    category: "cloud",
  })
  const plan = await post<{ id: string }>("/plans", {
    serviceId: service.id,
    name: "Walk Plus",
    rank: 1,
  })
  const label = "walk@example.test"
  const account = await post<{ id: string }>("/accounts", {
    serviceId: service.id,
    label,
    intervalUnit: "month",
    intervalCount: 1,
  })
  // Three periods back to back: the bar has history and the next charge
  // falls where the newest one ends.
  const paymentIds: string[] = []
  for (const daysAgo of [64, 34, 4]) {
    const payment = await post<{ id: string }>("/payments", {
      accountId: account.id,
      planId: plan.id,
      kind: "subscription",
      paidOn: iso(daysAgo),
      amountMinor: 1,
      currency: "USD",
    })
    paymentIds.push(payment.id)
  }
  const spendingAccount = await post<{ id: string }>("/spending/accounts", {
    name: "Walk Card Account",
    kind: "card",
    currency: "USD",
  })
  const entry = await post<{ id: string }>("/spending/entries", {
    accountId: spendingAccount.id,
    occurredOn: iso(2),
    currency: "USD",
    amountMinor: -2500,
    description: "Walk Corner Shop",
    purpose: "spend",
  })
  return {
    serviceName,
    serviceId: service.id,
    accountId: account.id,
    label,
    spendingAccountId: spendingAccount.id,
    paymentIds,
    entryIds: [entry.id],
  }
}

export async function unseedWalk(page: Page, made: Walk) {
  const { drop, dropPayments } = writer(page)
  await dropPayments(made.paymentIds)
  // In the order the ledger allows: its records, then what holds them.
  for (const id of made.entryIds) await drop(`/spending/entries/${id}`)
  await drop(`/services/${made.serviceId}`)
  await drop(`/spending/accounts/${made.spendingAccountId}`)
}

/**
 * The window the tour cuts: PAD of room around the section and a hairline.
 * Both boxes are read in the browser's own pixels, so a page zoom scales
 * that room along with them and is given as `zoom`.
 */
export async function ringHugs(page: Page, target: Locator, zoom = 1) {
  const ring = page.locator("[data-tour-ring]")
  const room = 7 * zoom
  await expect(async () => {
    const [r, b] = await Promise.all([ring.boundingBox(), target.boundingBox()])
    expect(Math.abs(b!.x - r!.x - room)).toBeLessThan(1)
    expect(Math.abs(b!.y - r!.y - room)).toBeLessThan(1)
    expect(Math.abs(r!.width - b!.width - room * 2)).toBeLessThan(1)
    expect(Math.abs(r!.height - b!.height - room * 2)).toBeLessThan(1)
  }).toPass({ timeout: 3000 })
}

/**
 * Signed in with the one-time offer already behind this person, so these
 * tests always start the tour the same way: from Settings.
 */
export async function signInSeen(page: Page) {
  await signIn(page)
  const response = await page.request.put("/api/v1/me/tour", {
    data: { done: true },
    headers: { origin: new URL(page.url()).origin },
  })
  expect(response.status()).toBe(204)
}

/** Takes the tour again, from Settings (its General section on a phone). */
export async function replay(page: Page, from = "/settings?section=general") {
  await page.goto(from)
  await page.getByRole("button", { name: "Show the tour" }).click()
}

/**
 * What a step has to hold whatever the screen does: the whole card and the
 * button that leads on inside the screen, and the window around the section
 * clear of both. Read in the browser's own pixels, so a page zoom counts.
 */
export async function framed(page: Page) {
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
    const w = window.innerWidth
    const h = window.innerHeight
    // A fraction of a pixel is rounding, not a card off the screen.
    const out = (r: DOMRect) =>
      r.x < -0.6 || r.y < -0.6 || r.right > w + 0.6 || r.bottom > h + 0.6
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
    }
  })
}

/** The whole of what a step holds, once it has settled into place. */
export async function holds(page: Page, where: string) {
  await expect(async () => {
    expect(await framed(page), where).toEqual({
      cardOffScreen: false,
      leadOffScreen: false,
      lit: true,
      overTheSection: false,
    })
  }).toPass({ timeout: 5000 })
}
