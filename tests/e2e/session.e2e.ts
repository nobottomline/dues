import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import {
  detailsSwitch,
  nextClientIp,
  PASSWORD,
  person,
  skipTour,
} from "./people"

// A session that ends without anyone signing out (revoked from another
// device, expired), and the person who signs in next in the same tab.
// Two invented people of their own, so the owner's session the other tests
// share stays as it is; one sign-in through the form, for the rate limit.

test("a session found gone takes every tab to sign in, and the next person sees none of it", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page)
  const people: string[] = []
  // Each context signs in from its own loopback address, so the form
  // sign-in below never shares the owner's rate-limit bucket with the
  // sign-ins of the tests that ran just before it.
  const context = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-real-ip": nextClientIp() },
  })
  const aside = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-real-ip": nextClientIp() },
  })
  try {
    // The first person, signed in by their invite in this browser.
    const first = await person(page.request, context.request)
    people.push(first.userId)
    // Their own choice, to tell their settings from the next person's.
    const own = await context.request.patch("/api/v1/me/notifications", {
      data: { details: false },
    })
    expect(own.ok()).toBe(true)
    // The next person, made elsewhere.
    const next = await person(page.request, aside.request)
    people.push(next.userId)

    const here = await context.newPage()
    const other = await context.newPage()
    for (const tab of [here, other]) await skipTour(tab)
    await here.clock.install()
    for (const tab of [here, other]) {
      await tab.goto("/settings?section=notifications")
      await expect(detailsSwitch(tab)).toBeVisible()
    }
    await expect(detailsSwitch(here)).not.toBeChecked()

    // Revoked from another device: nothing in this browser hears of it.
    const out = await context.request.post("/api/auth/sign-out", {
      data: {},
      headers: { origin: new URL(baseURL!).origin },
    })
    expect(out.ok()).toBe(true)

    // This tab finds out on its next page, once its profile is old.
    await here.clock.fastForward(61_000)
    await here.getByRole("link", { name: "Settings" }).first().click()
    await expect(here).toHaveURL(/\/login/)
    // The other tab goes to sign in too, without a click of its own, and
    // still knows whose its pages were: one of them opened again there is
    // not kept for whoever signs in next.
    await expect(other).toHaveURL(/\/login/)
    await other.goto("/settings?section=notifications")
    await expect(other).toHaveURL(/\/login/)
    expect(
      await other.evaluate(() => sessionStorage.getItem("dues.next"))
    ).toBeNull()
    // Back to a page the first person had open: still signed out, and not
    // a page to open for whoever signs in next.
    // Not `goBack()`, which waits for that step's own load: a message from
    // the other tab may start this one afresh on the way, which ends on the
    // sign-in page too.
    const checked = here.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/v1/me"
    )
    await here.evaluate(() => history.back())
    await checked
    await expect(here).toHaveURL(/\/login/)
    expect(
      await here.evaluate(() => sessionStorage.getItem("dues.next"))
    ).toBeNull()

    // The next person signs in in the first tab; their settings take a
    // moment, and the first person's are not shown meanwhile.
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    await here.route("**/api/v1/me/notifications", async (route) => {
      await held
      await route.continue()
    })
    await here.locator("#login").fill(next.username)
    await here.locator("#password").fill(PASSWORD)
    await here.keyboard.press("Enter")
    // Not taken back to the page the first person had open.
    await expect(here).toHaveURL("/")
    await here.getByRole("link", { name: "Settings" }).first().click()
    await here.getByRole("button", { name: /^Notifications/ }).click()
    const details = detailsSwitch(here)
    await expect(details).toHaveCount(0)
    release()
    await expect(details).toBeVisible()
    await expect(details).toBeChecked()
  } finally {
    await context.close()
    await aside.close()
    for (const id of people)
      await page.request.delete(`/api/v1/admin/users/${id}`)
  }
})
