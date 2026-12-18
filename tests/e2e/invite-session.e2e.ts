import { expect, test, type APIRequestContext } from "@playwright/test"
import { signIn } from "./owner-session"
import { nextClientIp, PASSWORD, person, skipTour } from "./people"

// Invites and the session of a tab: what an invite being accepted, a
// sign-out elsewhere and the demo's sign-in leave behind. Invented people
// of their own, so the owner's session the other tests share stays as it
// is; each browser context and synthetic person uses a distinct loopback
// X-Real-IP so sign-ins do not share Better Auth's rate-limit bucket.

/** A link to join the owner's workspace, for someone with an account. */
async function joinLink(owner: APIRequestContext) {
  const me = (await (await owner.get("/api/v1/me")).json()) as {
    defaultWorkspaceId: string | null
    workspaces: { id: string }[]
  }
  const workspace = me.defaultWorkspaceId ?? me.workspaces[0].id
  const made = await owner.post(`/api/v1/workspaces/${workspace}/invites`, {
    data: {},
  })
  expect(made.ok()).toBe(true)
  return ((await made.json()) as { token: string }).token
}

const pending = (tab: import("@playwright/test").Page) =>
  tab.evaluate(() => sessionStorage.getItem("dues.pendingInvite"))

test("an invite being accepted opens again when someone else is found signed in", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page)
  const people: string[] = []
  const context = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-real-ip": nextClientIp() },
  })
  try {
    const token = await joinLink(page.request)
    // The first person's tab, in the app.
    const first = await person(page.request, context.request)
    people.push(first.userId)
    const tab = await context.newPage()
    await skipTour(tab)
    await tab.goto("/")
    await expect(
      tab.getByRole("link", { name: "Settings" }).first()
    ).toBeVisible()
    // Signed out without a word to this tab, which then opens the invite
    // and goes to sign in to accept it.
    const out = await context.request.post("/api/auth/sign-out", {
      data: {},
      headers: { origin: new URL(baseURL!).origin },
    })
    expect(out.ok()).toBe(true)
    await tab.goto(`/invite#${token}`)
    await tab.getByRole("button", { name: "Sign in to join" }).click()
    await expect(tab).toHaveURL(/\/login$/)

    // Someone else signs in in another tab; this one is loaded again.
    const next = await person(page.request, context.request)
    people.push(next.userId)
    await tab.reload()
    // Not the app's start with the invite left for a later sign-in: the
    // invite, naming who would join.
    await expect(tab).toHaveURL(`/invite#${token}`)
    await expect(
      tab.getByText(`Signed in as Person ${next.username}`)
    ).toBeVisible()
    expect(await pending(tab)).toBeNull()
    // Its token is in the address: a reload keeps the invite.
    await tab.reload()
    const join = tab.getByRole("button", { name: "Join", exact: true })
    await expect(join).toBeVisible()
    await join.click()
    await expect(tab).toHaveURL("/")
  } finally {
    await context.close()
    for (const id of people)
      await page.request.delete(`/api/v1/admin/users/${id}`)
  }
})

test("an invite is not kept once its page is back after signing in elsewhere", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page)
  const context = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-real-ip": nextClientIp() },
  })
  let userId: string | undefined
  try {
    const token = await joinLink(page.request)
    const tab = await context.newPage()
    await skipTour(tab)
    await tab.goto(`/invite#${token}`)
    const signInToJoin = tab.getByRole("button", { name: "Sign in to join" })
    await expect(signInToJoin).toBeVisible()
    // Signed in in another tab before this one reaches the sign-in page,
    // which sends it straight back to the invite, its page still open.
    const someone = await person(page.request, context.request)
    userId = someone.userId
    await signInToJoin.click()
    await expect(
      tab.getByText(`Signed in as Person ${someone.username}`)
    ).toBeVisible()
    await expect(tab).toHaveURL(`/invite#${token}`)
    expect(await pending(tab)).toBeNull()
  } finally {
    await context.close()
    if (userId) await page.request.delete(`/api/v1/admin/users/${userId}`)
  }
})

test("an account made by an invite but not signed in leaves no page kept for its sign-in", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page)
  const context = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-real-ip": nextClientIp() },
  })
  let userId: string | undefined
  try {
    const tab = await context.newPage()
    await skipTour(tab)
    // A page asked for while signed out, kept for after signing in.
    await tab.goto("/settings?section=notifications")
    await expect(tab).toHaveURL(/\/login$/)
    expect(
      await tab.evaluate(() => sessionStorage.getItem("dues.next"))
    ).not.toBeNull()

    const invite = await page.request.post("/api/v1/admin/invites", {
      data: {},
    })
    expect(invite.ok()).toBe(true)
    const { token } = (await invite.json()) as { token: string }
    // The account is made, and signing it in right away does not work
    // out (too many sign-ins from this address, say): no session.
    await tab.route("**/api/invites/sign-up", async (route) => {
      const response = await route.fetch()
      const made = (await response.json()) as {
        userId: string
        signedIn: boolean
      }
      userId = made.userId
      await context.clearCookies()
      await route.fulfill({
        status: 201,
        json: { ...made, signedIn: false },
      })
    })
    await tab.goto(`/invite#${token}`)
    const username = `n${Date.now().toString(36)}`
    await tab.locator("#name").fill(`Person ${username}`)
    await tab.locator("#username").fill(username)
    await tab.locator("#password").fill(PASSWORD)
    await tab.getByRole("button", { name: "Create account" }).click()
    await expect(
      tab.getByText("Account created. Sign in with your username.")
    ).toBeVisible()
    await expect(tab).toHaveURL(/\/login$/)

    // Signed in next (here by the API, sparing the password form's own
    // budget of six a minute for the tests after): the sign-in page sends
    // the tab to the app's start, not to the page kept before.
    const signedIn = await context.request.post("/api/auth/sign-in/username", {
      data: { username, password: PASSWORD },
      headers: { origin: new URL(baseURL!).origin },
    })
    expect(signedIn.ok()).toBe(true)
    await tab.reload()
    await expect(tab).toHaveURL("/")
  } finally {
    await context.close()
    if (userId) await page.request.delete(`/api/v1/admin/users/${userId}`)
  }
})

test("a sign-out in another tab leaves the pages that show no one's data", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page)
  const context = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-real-ip": nextClientIp() },
  })
  let userId: string | undefined
  try {
    const token = await joinLink(page.request)
    const someone = await person(page.request, context.request)
    userId = someone.userId
    const app = await context.newPage()
    await skipTour(app)
    await app.goto("/settings")
    // An invite, naming who is signed in, and a payback request's public
    // page (a link that leads nowhere is still that page).
    const invite = await context.newPage()
    await invite.goto(`/invite#${token}`)
    await expect(
      invite.getByText(`Signed in as Person ${someone.username}`)
    ).toBeVisible()
    const shared = await context.newPage()
    await shared.goto("/s#no-such-link")
    const expired = shared.getByText("This link has expired or was revoked.")
    await expect(expired).toBeVisible()
    // Heard there: the message the signing-out tab sends.
    const heard = shared
      .evaluate(
        () =>
          new Promise<void>((resolve) => {
            const channel = new BroadcastChannel("dues-session")
            channel.onmessage = () => setTimeout(resolve, 500)
          })
      )
      // A page that left meanwhile ends the wait; the address says it.
      .catch(() => undefined)

    await app
      .getByRole("button", { name: `Person ${someone.username}`, exact: true })
      .click()
    await app.getByRole("menuitem", { name: "Sign out" }).click()
    await expect(app).toHaveURL(/\/login$/)
    await heard
    // The invite stays, and asks whoever comes to sign in to join.
    await expect(invite).toHaveURL(`/invite#${token}`)
    await expect(
      invite.getByRole("button", { name: "Sign in to join" })
    ).toBeVisible()
    await expect(shared).toHaveURL("/s#no-such-link")
    await expect(expired).toBeVisible()
  } finally {
    await context.close()
    if (userId) await page.request.delete(`/api/v1/admin/users/${userId}`)
  }
})

test("the demo's sign-in is said to the other tabs when the visitor left before it answered", async ({
  page,
}) => {
  // The owner's tab, holding their data.
  await signIn(page, "/settings?section=notifications")
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible()
  const token = await joinLink(page.request)
  // Another tab of the same browser, on a server that says it is the
  // public demo and finds no one signed in.
  const tab = await page.context().newPage()
  await tab.route("**/api/setup", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { needsSetup: false, demo: true } })
      : route.continue()
  )
  await tab.route("**/api/auth/get-session", (route) =>
    route.fulfill({ json: null })
  )
  let answer!: () => void
  const answered = new Promise<void>((resolve) => (answer = resolve))
  let asked!: () => void
  const demoAsked = new Promise<void>((resolve) => (asked = resolve))
  await tab.route("**/api/demo/session", async (route) => {
    asked()
    await answered
    await route.fulfill({ json: {} })
  })
  await tab.goto(`/invite#${token}`)
  await tab.evaluate(() => sessionStorage.setItem("dues.next", "/payments"))
  // Reaching the sign-in page says the session there is gone: the owner's
  // tab starts afresh once already.
  const restarted = page.waitForURL((url) => url.pathname === "/")
  await tab.getByRole("button", { name: "Sign in to join" }).click()
  await restarted
  await demoAsked
  await page.goto("/settings?section=notifications")
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible()

  // The visitor goes back before the demo's session is made.
  await tab.goBack()
  await expect(tab).toHaveURL(`/invite#${token}`)
  const restartedAgain = page.waitForURL((url) => url.pathname === "/")
  answer()
  // The session made is said: the owner's tab starts afresh again, and
  // the page kept for after signing in is gone.
  await restartedAgain
  await expect(tab).toHaveURL(`/invite#${token}`)
  await expect
    .poll(() => tab.evaluate(() => sessionStorage.getItem("dues.next")))
    .toBeNull()
  await tab.close()
})
