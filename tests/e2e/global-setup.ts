import { rmSync, writeFileSync } from "node:fs"
import { request, type FullConfig } from "@playwright/test"
import { OWNER_STATE, PASSWORD } from "./owner-session"

// One sign-in for the whole run. The server allows six a minute from one
// address, and every Playwright project and every worker restarted after a
// failed test used to sign in again, so one failure turned every later test
// into a stop at the sign-in page. The session is kept in a file for the
// run; `owner-session.ts` reads it.
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL
  if (!baseURL) throw new Error("No baseURL in the Playwright config")
  const context = await request.newContext({ baseURL })
  try {
    const signedIn = await context.post("/api/session/password", {
      headers: { origin: baseURL },
      data: { login: "owner", password: PASSWORD },
    })
    if (!signedIn.ok())
      throw new Error(`The owner could not sign in: ${signedIn.status()}`)
    // The tour's offer lies over the page, and under any dialog a test
    // opens, where a press on its Skip would land on the scrim. The tour's
    // own test asks for it again; invented people are offered it as usual.
    const toured = await context.put("/api/v1/me/tour", {
      headers: { origin: baseURL },
      data: { done: true },
    })
    if (!toured.ok())
      throw new Error(`The owner's tour could not be set: ${toured.status()}`)
    const { cookies } = await context.storageState()
    writeFileSync(OWNER_STATE, JSON.stringify({ cookies, origins: [] }), {
      mode: 0o600,
    })
  } finally {
    await context.dispose()
  }
  return () => rmSync(OWNER_STATE, { force: true })
}
