import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import { detailsSwitch, person } from "./people"

// A page holds one person's data. Kept apart from session.e2e.ts: both
// sign people in, and Better Auth allows three sign-ins in ten seconds.

test("a page that reads someone else's profile starts afresh", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page)
  const people: string[] = []
  const context = await browser.newContext({ baseURL })
  try {
    const first = await person(page.request, context.request)
    people.push(first.userId)
    const own = await context.request.patch("/api/v1/me/notifications", {
      data: { details: false },
    })
    expect(own.ok()).toBe(true)
    // No tour: skipping it reads the profile, at a moment of its own.
    const toured = () =>
      context.request.put("/api/v1/me/tour", { data: { done: true } })
    expect((await toured()).ok()).toBe(true)
    const tab = await context.newPage()
    await tab.clock.install()
    await tab.goto("/settings?section=notifications")
    await expect(detailsSwitch(tab)).not.toBeChecked()
    // Another tab of theirs, reloaded later.
    const reloads = await context.newPage()
    await reloads.goto("/settings?section=notifications")
    await expect(detailsSwitch(reloads)).not.toBeChecked()

    // Someone else signs in in this browser (the first signed out
    // elsewhere), and no tab hears of it.
    const out = await context.request.post("/api/auth/sign-out", {
      data: {},
      headers: { origin: new URL(baseURL!).origin },
    })
    expect(out.ok()).toBe(true)
    const reloaded = tab.waitForEvent("load")
    const second = await person(page.request, context.request)
    people.push(second.userId)
    expect((await toured()).ok()).toBe(true)

    // The page's next profile read shows them, whatever makes it (here a
    // move once the profile is old): it starts afresh as theirs.
    await tab.clock.fastForward(61_000)
    await tab.getByRole("button", { name: /^Account/ }).click()
    await reloaded
    // At the app's start, not at the page the person before had open.
    await expect(tab).toHaveURL("/")
    await tab.getByRole("link", { name: "Settings" }).first().click()
    await tab.getByRole("button", { name: /^Notifications/ }).click()
    await expect(detailsSwitch(tab)).toBeChecked()

    // A reload, too, though the page's memory is gone by then: the tab
    // knows whose its address was.
    await reloads.reload()
    await expect(reloads).toHaveURL("/")
  } finally {
    await context.close()
    for (const id of people)
      await page.request.delete(`/api/v1/admin/users/${id}`)
  }
})
