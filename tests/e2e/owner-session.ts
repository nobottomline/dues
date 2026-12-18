import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { nextClientIp } from "./people"

// One shared throwaway server per run, and one owner session for it: signed
// in once by `global-setup.ts` and shared through a file, so a worker
// restarted after a failed test goes on in it. Production rate limits stay
// as they are; the signed-in browser's UI state is not copied.
export const PASSWORD = "e2e-password-123"
const port = process.env.E2E_PORT ?? "8899"
export const OWNER_STATE = join(tmpdir(), `dues-e2e-owner-${port}.json`)

type Cookies = Awaited<ReturnType<BrowserContext["cookies"]>>
let session: Cookies | undefined

function stored(): Cookies | undefined {
  try {
    return (
      JSON.parse(readFileSync(OWNER_STATE, "utf8")) as {
        cookies: Cookies
      }
    ).cookies
  } catch {
    return undefined
  }
}

/** Only the session's own cookies, not the page's UI state (the sidebar). */
function keep(cookies: Cookies) {
  session = cookies.filter((c) => /^(__Secure-)?dues\./.test(c.name))
  writeFileSync(
    OWNER_STATE,
    JSON.stringify({ cookies: session, origins: [] }),
    {
      mode: 0o600,
    }
  )
}

export async function attachOwnerSession(page: Page) {
  session ??= stored()
  if (session) {
    await page.context().addCookies(session)
    return
  }
  // A test ended the shared session and failed before it signed back in.
  // Signed in again from an address of its own, as the people of the
  // session tests are, so this never spends the run's sign-in budget.
  const signedIn = await page.request.post("/api/session/password", {
    headers: {
      origin: `http://127.0.0.1:${port}`,
      "x-real-ip": nextClientIp(),
    },
    data: { login: "owner", password: PASSWORD },
  })
  if (!signedIn.ok())
    throw new Error(`The owner could not sign in: ${signedIn.status()}`)
  keep(await page.context().cookies())
}

/** After a test signs out: the session kept for the next tests is gone. */
export function forgetOwnerSession() {
  session = undefined
  rmSync(OWNER_STATE, { force: true })
}

/** After a test signs back in: the next tests go on in its session. */
export async function rememberOwnerSession(page: Page) {
  keep(await page.context().cookies())
}

export async function signIn(page: Page, path = "/") {
  await attachOwnerSession(page)
  const { pathname, search } = new URL(page.url())
  if (pathname + search !== path) await page.goto(path)
}
