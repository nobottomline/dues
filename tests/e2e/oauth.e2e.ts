import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js"
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js"
import { expect, test, type Page } from "@playwright/test"
import { PASSWORD, signIn } from "./owner-session"
import { nextClientIp } from "./people"

// Connecting an MCP client over OAuth: the SDK's own client signs in
// through the browser, the consent page binds it to a workspace, and the
// tools answer. Synthetic data only.

const port = process.env.E2E_PORT ?? "8899"
const BASE = `http://127.0.0.1:${port}`
/** Nothing listens here: the browser's arrival is caught by page.route. */
const CALLBACK = "http://127.0.0.1:33999/callback"

/** An in-memory OAuthClientProvider, as a desktop MCP client keeps one. */
function memoryProvider(name: string) {
  const state: {
    client?: OAuthClientInformationMixed
    tokens?: OAuthTokens
    verifier?: string
    authorizeUrl?: URL
  } = {}
  const provider: OAuthClientProvider = {
    get redirectUrl() {
      return CALLBACK
    },
    get clientMetadata(): OAuthClientMetadata {
      return {
        client_name: name,
        redirect_uris: [CALLBACK],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }
    },
    clientInformation: () => state.client,
    saveClientInformation: (info) => {
      state.client = info
    },
    tokens: () => state.tokens,
    saveTokens: (tokens) => {
      state.tokens = tokens
    },
    redirectToAuthorization: (url) => {
      state.authorizeUrl = url
    },
    saveCodeVerifier: (verifier) => {
      state.verifier = verifier
    },
    codeVerifier: () => state.verifier ?? "",
  }
  return { provider, state }
}

/** Follows the authorization URL in a browser and returns where it lands. */
async function consentInBrowser(
  page: Page,
  authorizeUrl: URL,
  options: { signIn?: boolean; access?: string } = {}
) {
  let landed: URL | null = null
  await page.route(`${CALLBACK}**`, (route) => {
    landed = new URL(route.request().url())
    return route.fulfill({ contentType: "text/plain", body: "Connected." })
  })
  await page.goto(authorizeUrl.href)
  if (options.signIn) {
    await expect(page).toHaveURL(/\/login$/)
    await page.getByLabel("Username").fill("owner")
    await page.getByLabel("Password").fill(PASSWORD)
    await page.getByRole("button", { name: "Sign in with password" }).click()
  }
  await expect(page).toHaveURL(/\/oauth\/consent\?/)
  await expect(
    page.getByRole("heading", { name: "Connect an app" })
  ).toBeVisible()
  if (options.access) {
    await page.getByLabel("Access").click()
    await page.getByRole("option", { name: options.access }).click()
  }
  await page.getByRole("button", { name: "Allow", exact: true }).click()
  await expect.poll(() => landed).not.toBeNull()
  return landed! as URL
}

test("connects the MCP SDK client through sign-in and consent", async ({
  browser,
}) => {
  const { provider, state } = memoryProvider("E2E Agent")
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    authProvider: provider,
  })
  const first = new Client({ name: "e2e-agent", version: "1.0.0" })
  // No token yet: discovery, dynamic registration, then off to the browser.
  await expect(first.connect(transport)).rejects.toBeInstanceOf(
    UnauthorizedError
  )
  expect(state.client?.client_id).toBeTruthy()
  expect(state.authorizeUrl?.searchParams.get("resource")).toBe(`${BASE}/mcp`)

  // A browser that is not signed in: through the sign-in page and back.
  const context = await browser.newContext()
  const page = await context.newPage()
  const back = await consentInBrowser(page, state.authorizeUrl!, {
    signIn: true,
  })
  await context.close()
  expect(back.searchParams.get("iss")).toBe(`${BASE}/api/auth`)
  const code = back.searchParams.get("code")
  expect(code).toBeTruthy()

  await transport.finishAuth(code!)
  expect(state.tokens?.access_token).toMatch(/^duesat_/)
  expect(state.tokens?.refresh_token).toMatch(/^duesrt_/)

  const client = new Client({ name: "e2e-agent", version: "1.0.0" })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
      authProvider: provider,
    })
  )
  const { tools } = await client.listTools()
  const names = tools.map((t) => t.name)
  expect(names).toContain("get_ledger_summary")
  expect(names).toContain("record_payment")
  const summary = await client.callTool({
    name: "get_ledger_summary",
    arguments: {},
  })
  expect(summary.isError).toBe(false)
  const text = (summary.content as { type: string; text: string }[])[0].text
  expect(JSON.parse(text)).toBeTruthy()
  await client.close()
})

/** RFC 7636's example pair, for the requests made here by hand. */
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"

/** Registers a client and opens its authorization request, signed in. */
async function openConsent(
  page: Page,
  name: string,
  scope = "read write statements"
) {
  // As the app does it: no browser, no cookies.
  const registered = await fetch(`${BASE}/api/auth/oauth2/register`, {
    method: "POST",
    // Registration allows five a minute from one address.
    headers: {
      "content-type": "application/json",
      "x-real-ip": nextClientIp(),
    },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  })
  expect(registered.status).toBe(201)
  const { client_id } = (await registered.json()) as { client_id: string }
  const url = new URL(`${BASE}/api/auth/oauth2/authorize`)
  url.search = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: CALLBACK,
    scope,
    state: "e2e",
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    resource: `${BASE}/mcp`,
  }).toString()
  await signIn(page, "/")
  await page.goto(url.href)
  await expect(page).toHaveURL(/\/oauth\/consent\?/)
  return client_id
}

for (const [label, size] of [
  ["phone", { width: 375, height: 740 }],
  ["desktop", { width: 1280, height: 860 }],
] as const)
  for (const scheme of ["light", "dark"] as const)
    test(`consent page on a ${label}, ${scheme}`, async ({ page }) => {
      await page.setViewportSize(size)
      await page.emulateMedia({ colorScheme: scheme })
      await openConsent(
        page,
        "An agent with a remarkably long self-declared name that keeps going"
      )
      const allow = page.getByRole("button", { name: "Allow", exact: true })
      await expect(allow).toBeEnabled()
      // The address the app returns to is shown, the name marked as its own.
      await expect(page.getByText("127.0.0.1:33999")).toBeVisible()
      await expect(page.getByText("unverified name")).toBeVisible()
      await expect(page.getByLabel("Workspace")).toBeVisible()
      // Nothing overflows sideways.
      const overflow = await page.evaluate(
        () => document.scrollingElement!.scrollWidth - window.innerWidth
      )
      expect(overflow).toBeLessThanOrEqual(0)
      await page.screenshot({
        path: `test-results/oauth-consent-${label}-${scheme}.png`,
        fullPage: true,
      })
      // The form keeps its place in the page as the access changes (the
      // page itself may scroll to keep the open list in view).
      const place = () =>
        allow.evaluate((el) => {
          const box = el.getBoundingClientRect()
          return { x: box.x, y: box.y + window.scrollY, height: box.height }
        })
      const before = await place()
      await page.getByLabel("Access").click()
      await page.getByRole("option", { name: "Read only" }).click()
      expect(await place()).toEqual(before)
    })

test("the card does not move when the request arrives", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  // Hold the request back, measure, then let it through.
  let release: () => void = () => {}
  const held = new Promise<void>((r) => (release = r))
  await page.route("**/api/oauth/request**", async (route) => {
    await held
    await route.continue()
  })
  const opening = openConsent(page, "Held Agent")
  const heading = page.getByRole("heading", { name: "Connect an app" })
  await expect(heading).toBeVisible()
  const before = await heading.boundingBox()
  release()
  await opening
  await expect(
    page.getByRole("button", { name: "Allow", exact: true })
  ).toBeEnabled()
  expect(await heading.boundingBox()).toEqual(before)
})

test("explains a request it cannot send back, without redirecting", async ({
  page,
}) => {
  await signIn(page, "/")
  const url = new URL(`${BASE}/api/auth/oauth2/authorize`)
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: "no-such-client",
    redirect_uri: "https://evil.example/callback",
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
  }).toString()
  await page.goto(url.href)
  await expect(page).toHaveURL(new RegExp(`^${BASE}/oauth/consent\\?`))
  await expect(
    page.getByRole("heading", { name: "Cannot connect the app" })
  ).toBeVisible()
})

test("a refusal goes back to the app as access_denied", async ({ page }) => {
  await openConsent(page, "Refused Agent")
  let landed: URL | null = null
  await page.route(`${CALLBACK}**`, (route) => {
    landed = new URL(route.request().url())
    return route.fulfill({ body: "ok" })
  })
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect.poll(() => landed).not.toBeNull()
  expect((landed as URL | null)?.searchParams.get("error")).toBe(
    "access_denied"
  )
})

test("lists the connected app in settings and disconnects it", async ({
  page,
}) => {
  const clientId = await openConsent(page, "Settings Agent")
  let landed: URL | null = null
  await page.route(`${CALLBACK}**`, (route) => {
    landed = new URL(route.request().url())
    return route.fulfill({ body: "ok" })
  })
  await page.getByRole("button", { name: "Allow", exact: true }).click()
  await expect.poll(() => landed).not.toBeNull()
  // Settings lists an app once it holds tokens, not a consent left halfway.
  // As the app does it: no browser, no cookies.
  const issued = await fetch(`${BASE}/api/auth/oauth2/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: (landed as URL | null)?.searchParams.get("code") ?? "",
      redirect_uri: CALLBACK,
      client_id: clientId,
      code_verifier: VERIFIER,
      resource: `${BASE}/mcp`,
    }),
  })
  expect(issued.status, await issued.clone().text()).toBe(200)
  await page.goto("/settings?section=api")
  const row = page.getByRole("listitem").filter({ hasText: "Settings Agent" })
  await expect(row).toBeVisible()
  await expect(row).toContainText("127.0.0.1:33999")
  await expect(row).toContainText("connected by you")
  await row.getByRole("button", { name: "Disconnect Settings Agent" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Disconnect" })
    .click()
  await expect(row).toHaveCount(0)
})

for (const scope of ["write", "offline_access"])
  test(`says so when the app asks only for ${scope}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 })
    await openConsent(page, "Odd Agent", scope)
    await expect(
      page.getByText("Dues can’t offer the access this app asks for.")
    ).toBeVisible()
    await expect(page.getByLabel("Workspace")).toHaveCount(0)
    await expect(
      page.getByRole("button", { name: "Allow", exact: true })
    ).toBeDisabled()
    await expect(page.getByRole("button", { name: "Cancel" })).toBeEnabled()
    await page.screenshot({ path: `test-results/oauth-consent-${scope}.png` })
  })

const keptRequest = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem("dues.oauth-request"))

test("forgets the request once it can no longer be answered", async ({
  page,
}) => {
  await openConsent(page, "Forgotten Agent")
  await expect(
    page.getByRole("button", { name: "Allow", exact: true })
  ).toBeEnabled()
  expect(await keptRequest(page)).toBeTruthy()
  // Opened again without a request: nothing from before is offered.
  await page.goto("/oauth/consent")
  expect(await keptRequest(page)).toBeNull()
  await expect(
    page.getByRole("heading", { name: "Cannot connect the app" })
  ).toBeVisible()

  // Expired while the page was open.
  await openConsent(page, "Expired Agent")
  await page.route("**/api/oauth/consent", (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "This request has expired." }),
    })
  )
  await page.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(
    page.getByText("This request has expired. Start connecting again")
  ).toBeVisible()
  expect(await keptRequest(page)).toBeNull()
})

test("keeps the request through sign-in and a reload", async ({ browser }) => {
  // A fresh, signed-out tab, as a person arriving from their app.
  const context = await browser.newContext({
    // Sign-in allows six a minute from one address; this one is its own.
    extraHTTPHeaders: { "x-real-ip": nextClientIp() },
  })
  const page = await context.newPage()
  const registered = await fetch(`${BASE}/api/auth/oauth2/register`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-real-ip": nextClientIp(),
    },
    body: JSON.stringify({
      client_name: "Reloaded Agent",
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  })
  const { client_id } = (await registered.json()) as { client_id: string }
  const url = new URL(`${BASE}/api/auth/oauth2/authorize`)
  url.search = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: CALLBACK,
    scope: "read",
    state: "e2e",
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    resource: `${BASE}/mcp`,
  }).toString()
  await page.goto(url.href)
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel("Username").fill("owner")
  await page.getByLabel("Password").fill(PASSWORD)
  await page.getByRole("button", { name: "Sign in with password" }).click()
  const allow = page.getByRole("button", { name: "Allow", exact: true })
  await expect(allow).toBeEnabled()
  // The phone dropped the tab, or the person pressed reload.
  await page.reload()
  await expect(allow).toBeEnabled()
  await context.close()
})

test("says the request expired when Dues no longer knows it", async ({
  page,
}) => {
  await page.route("**/api/oauth/request**", (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "This request has expired." }),
    })
  )
  await openConsent(page, "Stale Agent")
  await expect(
    page.getByText("This request has expired. Start connecting again")
  ).toBeVisible()
  expect(await keptRequest(page)).toBeNull()
})
