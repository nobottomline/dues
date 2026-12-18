import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import { nextClientIp, PASSWORD } from "./people"

/*
 * The first-use walk for someone who may only look. On an empty ledger the
 * walk hands an editor into their first payment, but a viewer cannot record
 * one, so their step is worded for what they can do and simply ends.
 *
 * A workspace of this test's own, made through the API and removed
 * afterwards, so the walk is not changed by what the other suites recorded.
 */

test("a viewer of an empty ledger is told what will appear, not to fill it", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page)
  const origin = new URL(baseURL!).origin
  const made = await page.request.post("/api/v1/workspaces", {
    data: { name: "Tour Viewer Ledger" },
    headers: { origin },
  })
  expect(made.ok(), await made.text()).toBe(true)
  const { id: workspaceId } = (await made.json()) as { id: string }
  const context = await browser.newContext({ baseURL })
  let userId: string | undefined
  try {
    // One link that both makes the account and joins it as a viewer, so the
    // workspace this person lands in is the empty one, not their own.
    const invited = await page.request.post(
      `/api/v1/workspaces/${workspaceId}/invites`,
      { data: { role: "viewer", newAccount: true }, headers: { origin } }
    )
    expect(invited.ok(), await invited.text()).toBe(true)
    const { token } = (await invited.json()) as { token: string }
    const username = `v${Date.now().toString(36)}`
    const joined = await context.request.post("/api/invites/sign-up", {
      headers: { origin, "x-real-ip": nextClientIp() },
      data: { token, name: `Viewer ${username}`, username, password: PASSWORD },
    })
    expect(joined.ok(), await joined.text()).toBe(true)
    const account = (await joined.json()) as {
      userId: string
      workspaceId: string
      signedIn: boolean
    }
    userId = account.userId
    expect(account.signedIn).toBe(true)
    expect(account.workspaceId).toBe(workspaceId)

    const viewer = await context.newPage()
    await viewer.goto("/")
    // The workspace that opened is the shared empty one, seen as a viewer.
    await expect(viewer.getByText("View only")).toBeVisible()
    // New here: the tour is offered, and taken.
    await viewer
      .getByRole("dialog", { name: "Welcome to Dues" })
      .getByRole("button", { name: "Take the tour" })
      .click()
    const first = viewer.getByRole("dialog", {
      name: "Everything starts from a record",
    })
    await expect(first).toBeVisible()
    await expect(viewer).toHaveURL("/")
    // One step, ending the walk rather than handing them into a payment
    // they cannot record.
    await expect(first.getByText("1/1")).toBeVisible()
    await expect(
      first.getByRole("button", { name: "Add payment" })
    ).toHaveCount(0)
    // In their own words: what this ledger will show them, with nothing
    // about creating the records themselves.
    await expect(first).toContainText("your access here is read-only")
    await expect(first).not.toContainText("created in the same form")

    await first.getByRole("button", { name: "Finish tour" }).click()
    await expect(viewer.getByRole("dialog")).toHaveCount(0)
    await expect(viewer).toHaveURL("/")
    // Remembered: the offer does not come back on the next visit.
    await viewer.reload()
    await expect(viewer.getByText("View only")).toBeVisible()
    await expect(
      viewer.getByRole("dialog", { name: "Welcome to Dues" })
    ).toHaveCount(0)
  } finally {
    await context.close()
    if (userId) await page.request.delete(`/api/v1/admin/users/${userId}`)
    await page.request.delete(`/api/v1/workspaces/${workspaceId}`, {
      headers: { origin },
    })
  }
})
