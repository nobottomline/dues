import { expect, type APIRequestContext, type Page } from "@playwright/test"

// Invented people of their own for the session tests, so the owner's
// session the other tests share stays as it is. Each gets a distinct
// loopback X-Real-IP (trusted from 127.0.0.1) so synthetic sign-ins do not
// collide in Better Auth's per-address rate-limit window.

export const PASSWORD = "e2e-person-password-1"

let ipSeq = 0
const ipPrefix = `127.${1 + (process.pid % 250)}`

/**
 * A distinct loopback address for `X-Real-IP`, giving each synthetic person or
 * test context its own Better Auth rate-limit bucket without 60 s sleeps.
 */
export function nextClientIp() {
  ipSeq += 1
  return `${ipPrefix}.${Math.floor(ipSeq / 250) % 250}.${(ipSeq % 250) + 1}`
}

/** The switch for names and amounts in reminders, in its settings row. */
export const detailsSwitch = (tab: Page) =>
  tab
    .locator("div")
    .filter({ has: tab.getByText("Names and amounts", { exact: true }) })
    .filter({ has: tab.getByRole("switch") })
    .last()
    .getByRole("switch")

/** New people, and the owner of a fresh server, are offered the tour. */
export async function skipTour(page: Page) {
  await page.addLocatorHandler(
    page.getByRole("dialog", { name: "Welcome to Dues" }),
    (invite) => invite.getByRole("button", { name: "Skip" }).click()
  )
}

/** Someone with an account of their own; signed in on `request`. */
export async function person(
  owner: APIRequestContext,
  request: APIRequestContext
) {
  const invite = await owner.post("/api/v1/admin/invites", { data: {} })
  expect(invite.ok()).toBe(true)
  const { token } = (await invite.json()) as { token: string }
  const username = `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`
  const made = await request.post("/api/invites/sign-up", {
    headers: { "x-real-ip": nextClientIp() },
    data: { token, name: `Person ${username}`, username, password: PASSWORD },
  })
  expect(made.ok()).toBe(true)
  const { userId, signedIn } = (await made.json()) as {
    userId: string
    signedIn: boolean
  }
  expect(signedIn).toBe(true)
  return { userId, username }
}
