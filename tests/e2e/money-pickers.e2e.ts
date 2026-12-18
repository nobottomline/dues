import { expect, test, type Page, type Route } from "@playwright/test"
import {
  forgetOwnerSession,
  PASSWORD,
  rememberOwnerSession,
  signIn,
} from "./owner-session"

// The card and payer pickers add a typed name at once, not when the form is
// saved. Runs on the shared throwaway instance and removes what it adds.

type Catalog = {
  settings: { reportingCurrency: string }
  methods: { id: string; label: string }[]
  parties: { id: string; name: string }[]
}

/** A name of this run: a retried test does not meet the last one's entry. */
const named = (name: string) => `${name} ${Date.now().toString(36)}`

async function openPaymentForm(page: Page) {
  await signIn(page, "/")
  // Skipped before the form opens: under its scrim the offer takes no press.
  const skip = page
    .getByRole("dialog", { name: "Welcome to Dues" })
    .getByRole("button", { name: "Skip" })
  if (await skip.isVisible().catch(() => false)) await skip.click()
  await page.goto("/?add=payment")
  await expect(page.locator("#pf-method")).toBeVisible()
}

/** Calls without a workspace go to the one opened last; name it. */
const inWorkspace = (id?: string) =>
  id ? { "x-dues-workspace": id } : undefined

async function catalog(page: Page, workspace?: string) {
  const response = await page.request.get("/api/v1/catalog", {
    headers: inWorkspace(workspace),
  })
  expect(response.ok()).toBe(true)
  return (await response.json()) as Catalog
}

/** Types into a picker and picks a row, by click or by Enter. */
async function pick(
  page: Page,
  field: string,
  typed: string,
  row: RegExp,
  by: "click" | "enter" = "click"
) {
  await page.locator(field).click()
  await page.keyboard.type(typed)
  const option = page.getByRole("option", { name: row })
  await expect(option).toBeVisible()
  if (by === "click") await option.click()
  else await page.keyboard.press("Enter")
  await expect(page.getByRole("listbox")).toHaveCount(0)
}

/**
 * Holds the POSTs to `path` until released, and remembers what each one
 * created, so a test can clean up even when it fails midway.
 */
async function holdPosts(page: Page, path: string) {
  let open!: () => void
  const gate = new Promise<void>((resolve) => (open = resolve))
  const handled: Promise<void>[] = []
  const held = {
    count: 0,
    created: [] as string[],
    release: () => open(),
    /** Releases what is held and waits until the server has answered. */
    settle: async () => {
      open()
      await Promise.allSettled(handled)
      await page.unrouteAll({ behavior: "wait" })
    },
  }
  await page.route(`**${path}`, (route: Route) => {
    if (route.request().method() !== "POST") return route.continue()
    held.count++
    const done = (async () => {
      await gate
      const response = await route.fetch()
      if (response.ok())
        held.created.push(((await response.json()) as { id: string }).id)
      await route.fulfill({ response })
    })()
    handled.push(done)
    return done
  })
  return held
}

async function remove(
  page: Page,
  path: string,
  ids: string[],
  workspace?: string
) {
  const origin = new URL(page.url()).origin
  for (const id of ids) {
    const response = await page.request.delete(`${path}/${id}`, {
      headers: { origin, ...inWorkspace(workspace) },
    })
    expect(response.ok()).toBe(true)
  }
}

const kinds = [
  {
    name: "card",
    field: "#pf-method",
    path: "/api/v1/methods",
    add: (name: string) => new RegExp(`^Add “${name}”`),
    find: (c: Catalog, name: string) =>
      c.methods.filter((m) => m.label === name),
  },
  {
    name: "payer",
    field: "#pf-party",
    path: "/api/v1/parties",
    add: (name: string) => new RegExp(`^Add payer “${name}”`),
    find: (c: Catalog, name: string) =>
      c.parties.filter((p) => p.name === name),
  },
] as const

for (const kind of kinds) {
  test(`adds a ${kind.name} once when its name is picked again while it is being added`, async ({
    page,
  }) => {
    await openPaymentForm(page)
    const name = named(`Held ${kind.name}`)
    const held = await holdPosts(page, kind.path)
    const field = page.locator(kind.field)
    const save = page.getByRole("button", { name: "Add payment" })
    try {
      await pick(page, kind.field, name, kind.add(name))
      // The field says what is being added instead of going blank.
      await expect(field).toHaveValue(name)
      await expect(save).toBeDisabled()
      await pick(page, kind.field, name, kind.add(name), "enter")
      await expect(field).toHaveValue(name)

      held.release()
      await expect(save).toBeEnabled()
      await expect(field).toHaveValue(name)
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
      expect(held.count).toBe(1)
      expect(kind.find(await catalog(page), name)).toHaveLength(1)
    } finally {
      await held.settle()
      await remove(page, kind.path, held.created)
    }
  })
}

test("adds a card once when the form is closed and opened again meanwhile", async ({
  page,
}) => {
  await openPaymentForm(page)
  const name = named("Reopened card")
  const held = await holdPosts(page, "/api/v1/methods")
  try {
    await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
    await page.getByRole("button", { name: "Cancel" }).click()
    await expect(page.locator("#pf-method")).toHaveCount(0)
    // Opened again in the same page, not reloaded.
    await page.locator('[data-tour="add-payment"]:visible').click()
    await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
    held.release()
    await expect(page.locator("#pf-method")).toHaveValue(name)
    await expect(
      page.getByRole("button", { name: "Add payment" })
    ).toBeEnabled()
    expect(held.count).toBe(1)
  } finally {
    await held.settle()
    await remove(page, "/api/v1/methods", held.created)
  }
})

test("leaves a payer field alone once it has gone while its payer was added", async ({
  page,
}) => {
  await openPaymentForm(page)
  const name = named("Hidden payer")
  const held = await holdPosts(page, "/api/v1/parties")
  const field = page.locator("#pf-party")
  try {
    await pick(page, "#pf-party", name, new RegExp(`^Add payer “${name}”`))
    // A refund has no payer field; back to a payment, it starts over.
    await page.getByRole("button", { name: "Refund", exact: true }).click()
    await expect(field).toHaveCount(0)
    await page
      .getByRole("button", { name: "Subscription", exact: true })
      .click()
    await expect(field).toHaveValue("")
    // Still being added: the form waits for it.
    const save = page.getByRole("button", { name: "Add payment" })
    await expect(save).toBeDisabled()
    held.release()
    await expect(save).toBeEnabled()
    await expect(field).toHaveValue("")
    await expect(field).toHaveAttribute("placeholder", "Nobody")
  } finally {
    await held.settle()
    await remove(page, "/api/v1/parties", held.created)
  }
})

test("keeps the amounts typed while a new card was being added", async ({
  page,
}) => {
  await signIn(page)
  const origin = new URL(page.url()).origin
  const { reportingCurrency } = (await catalog(page)).settings
  const foreign = await page.request.post("/api/v1/methods", {
    data: {
      label: named("Foreign card"),
      kind: "card",
      currency: reportingCurrency === "EUR" ? "GBP" : "EUR",
    },
    headers: { origin },
  })
  expect(foreign.ok()).toBe(true)
  const card = (await foreign.json()) as { id: string; label: string }
  const name = named("Plain card")
  let held: Awaited<ReturnType<typeof holdPosts>> | undefined
  try {
    await openPaymentForm(page)
    held = await holdPosts(page, "/api/v1/methods")
    await page.locator("#pf-amount").fill("10")
    await pick(page, "#pf-method", card.label, new RegExp(card.label))
    await page.locator("#pf-charged").fill("11")
    await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
    // Corrected while the new card is on its way.
    await page.locator("#pf-charged").fill("12")
    held.release()
    await expect(page.locator("#pf-method")).toHaveValue(name)
    // Leaving the foreign card, the bank's figure becomes the amount.
    await expect(page.locator("#pf-amount")).toHaveValue(/^12(\.00)?$/)
  } finally {
    await held?.settle()
    await remove(page, "/api/v1/methods", [...(held?.created ?? []), card.id])
  }
})

test("says why a card was not added, and adds it on a retry", async ({
  page,
}) => {
  await openPaymentForm(page)
  const name = named("Retried card")
  const field = page.locator("#pf-method")
  let posts = 0
  await page.route("**/api/v1/methods", (route) => {
    if (route.request().method() !== "POST" || posts++) return route.continue()
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "The workspace is busy: try again" }),
    })
  })
  const created: string[] = []
  try {
    await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
    // In the reader's words, not the server's.
    await expect(page.locator("[data-sonner-toast]")).toHaveText(
      "The server is busy. Try again in a moment."
    )
    await expect(field).toHaveValue("")
    await expect(
      page.getByRole("button", { name: "Add payment" })
    ).toBeEnabled()

    const answer = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/methods")
    )
    await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
    created.push(((await (await answer).json()) as { id: string }).id)
    await expect(field).toHaveValue(name)
    expect(posts).toBe(2)
  } finally {
    await page.unrouteAll({ behavior: "wait" })
    const left = (await catalog(page)).methods.filter((m) => m.label === name)
    await remove(page, "/api/v1/methods", [
      ...new Set([...created, ...left.map((m) => m.id)]),
    ])
  }
})

test("offers an archived payer in a search instead of adding the name again", async ({
  page,
}) => {
  await signIn(page)
  const origin = new URL(page.url()).origin
  const name = named("Archived payer")
  const archived = await page.request.post("/api/v1/parties", {
    data: { name, archived: true },
    headers: { origin },
  })
  expect(archived.ok()).toBe(true)
  const id = ((await archived.json()) as { id: string }).id
  let posts = 0
  try {
    await openPaymentForm(page)
    await page.route("**/api/v1/parties", (route) => {
      if (route.request().method() === "POST") posts++
      return route.continue()
    })
    const field = page.locator("#pf-party")
    await field.click()
    // Not in the whole list.
    await expect(page.getByRole("listbox")).toBeVisible()
    await expect(page.getByRole("option", { name })).toHaveCount(0)
    await page.keyboard.type(name.toLowerCase())
    await expect(page.getByRole("group", { name: "Archived" })).toBeVisible()
    await expect(page.getByRole("option", { name: /^Add payer/ })).toHaveCount(
      0
    )
    await page.getByRole("option", { name }).click()
    await expect(field).toHaveValue(name)
    expect(posts).toBe(0)
  } finally {
    await page.unrouteAll({ behavior: "wait" })
    await remove(page, "/api/v1/parties", [id])
  }
})

test("picks a payer added elsewhere meanwhile instead of failing on its name", async ({
  page,
}) => {
  await openPaymentForm(page)
  const origin = new URL(page.url()).origin
  const name = named("Raced payer")
  const ids: string[] = []
  const statuses: number[] = []
  // Another tab adds the same name while this one's request is on its way.
  await page.route("**/api/v1/parties", async (route) => {
    if (route.request().method() !== "POST") return route.continue()
    const other = await page.request.post("/api/v1/parties", {
      data: { name },
      headers: { origin },
    })
    statuses.push(other.status())
    if (other.ok()) ids.push(((await other.json()) as { id: string }).id)
    const response = await route.fetch()
    statuses.push(response.status())
    await route.fulfill({ response })
  })
  try {
    // Typed in other letters: the field shows the payer's own name.
    await pick(
      page,
      "#pf-party",
      name.toLowerCase(),
      new RegExp(`^Add payer “${name.toLowerCase()}”`)
    )
    await expect(
      page.getByRole("button", { name: "Add payment" })
    ).toBeEnabled()
    await expect(page.locator("#pf-party")).toHaveValue(name)
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
    expect(statuses).toEqual([201, 409])
  } finally {
    await page.unrouteAll({ behavior: "wait" })
    await remove(page, "/api/v1/parties", ids)
  }
})

test("keeps an existing card picked while a new one was being added", async ({
  page,
}) => {
  await signIn(page)
  const origin = new URL(page.url()).origin
  const made = await page.request.post("/api/v1/methods", {
    data: { label: named("Kept card"), kind: "card" },
    headers: { origin },
  })
  expect(made.ok()).toBe(true)
  const card = (await made.json()) as { id: string; label: string }
  let held: Awaited<ReturnType<typeof holdPosts>> | undefined
  try {
    await openPaymentForm(page)
    held = await holdPosts(page, "/api/v1/methods")
    const name = named("Dropped card")
    await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
    await pick(page, "#pf-method", card.label, new RegExp(card.label))
    held.release()
    await expect(
      page.getByRole("button", { name: "Add payment" })
    ).toBeEnabled()
    await expect(page.locator("#pf-method")).toHaveValue(card.label)
  } finally {
    await held?.settle()
    await remove(page, "/api/v1/methods", [...(held?.created ?? []), card.id])
  }
})

test("waits for a card being added before switching workspace", async ({
  page,
}) => {
  await signIn(page)
  // The app has opened its workspace before another is made: a new one
  // becomes the server's default, which a page still starting would take.
  await expect(page.locator("#main-content")).not.toBeEmpty()
  const origin = new URL(page.url()).origin
  const me = await page.request.get("/api/v1/me")
  const home = ((await me.json()) as { defaultWorkspaceId: string })
    .defaultWorkspaceId
  const other = await page.request.post("/api/v1/workspaces", {
    data: { name: named("Other books") },
    headers: { origin },
  })
  expect(other.ok()).toBe(true)
  const workspace = (await other.json()) as { id: string; name: string }
  let held: Awaited<ReturnType<typeof holdPosts>> | undefined
  try {
    await openPaymentForm(page)
    held = await holdPosts(page, "/api/v1/methods")
    const name = named("Waiting card")
    await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
    await page.getByRole("button", { name: "Cancel" }).click()
    await page.getByRole("button", { name: /^Workspace .*, switch$/ }).click()
    await page.getByRole("menuitem", { name: workspace.name }).click()
    await expect(page.locator("[data-sonner-toast]")).toHaveText(
      "Wait until the change is saved, then switch."
    )
    held.release()
    await expect
      .poll(async () => (await catalog(page, home)).methods.map((m) => m.label))
      .toContain(name)
    await held.settle()
    expect(held.created).toHaveLength(1)
  } finally {
    await held?.settle()
    await remove(page, "/api/v1/methods", held?.created ?? [], home)
    const gone = await page.request.delete(
      `/api/v1/workspaces/${workspace.id}`,
      { headers: { origin } }
    )
    expect(gone.ok()).toBe(true)
  }
})

test("says a refused payer name is archived instead of picking it", async ({
  page,
}) => {
  await openPaymentForm(page)
  const origin = new URL(page.url()).origin
  const name = named("Shelved payer")
  const ids: string[] = []
  // Archived elsewhere under this name while the request is on its way.
  await page.route("**/api/v1/parties", async (route) => {
    if (route.request().method() !== "POST") return route.continue()
    const other = await page.request.post("/api/v1/parties", {
      data: { name, archived: true },
      headers: { origin },
    })
    if (other.ok()) ids.push(((await other.json()) as { id: string }).id)
    await route.continue()
  })
  const field = page.locator("#pf-party")
  try {
    await pick(page, "#pf-party", name, new RegExp(`^Add payer “${name}”`))
    await expect(page.locator("[data-sonner-toast]")).toHaveText(
      `The payer “${name}” is archived. Pick them under Archived.`
    )
    await expect(field).toHaveValue("")
    expect(ids).toHaveLength(1)
    await field.click()
    await page.keyboard.type(name)
    await expect(page.getByRole("group", { name: "Archived" })).toBeVisible()
    await page.getByRole("option", { name }).click()
    await expect(field).toHaveValue(name)
  } finally {
    await page.unrouteAll({ behavior: "wait" })
    await remove(page, "/api/v1/parties", ids)
  }
})

test("says a card cannot be added offline, and does not add it later", async ({
  page,
  context,
}) => {
  await openPaymentForm(page)
  const name = named("Offline card")
  const field = page.locator("#pf-method")
  const created: string[] = []
  try {
    await context.setOffline(true)
    await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
    await expect(page.locator("[data-sonner-toast]")).toHaveText(
      "The connection to the server failed. Check it, then refresh the page to see whether this was saved."
    )
    await expect(field).toHaveValue("")
    await expect(
      page.getByRole("button", { name: "Add payment" })
    ).toBeEnabled()

    // Back online, nothing abandoned is sent: only the next pick adds it.
    const answer = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/methods")
    )
    await context.setOffline(false)
    await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
    created.push(((await (await answer).json()) as { id: string }).id)
    await expect(field).toHaveValue(name)
    expect(
      (await catalog(page)).methods.filter((m) => m.label === name)
    ).toHaveLength(1)
  } finally {
    await context.setOffline(false)
    const left = (await catalog(page)).methods.filter((m) => m.label === name)
    await remove(page, "/api/v1/methods", [
      ...new Set([...created, ...left.map((m) => m.id)]),
    ])
  }
})

test("adds a card again in a new session while the old one's request is on its way", async ({
  page,
}) => {
  await openPaymentForm(page)
  const origin = new URL(page.url()).origin
  const card = page.locator("#pf-method")
  const save = page.getByRole("button", { name: "Add payment" })
  // Signed in through the page, never reloaded: a reload would forget
  // everything on its way anyway.
  const signInHere = async () => {
    await expect(page).toHaveURL(/\/login/)
    await page.locator("#login").fill("owner")
    await page.locator("#password").fill(PASSWORD)
    await page.keyboard.press("Enter")
    await expect(page).toHaveURL("/")
    await page.locator('[data-tour="add-payment"]:visible').click()
  }
  /** Picks the name in this session and in the next: two requests. */
  const twice = async (name: string, endSession: () => Promise<void>) => {
    const held = await holdPosts(page, "/api/v1/methods")
    try {
      await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
      await page.getByRole("button", { name: "Cancel" }).click()
      await endSession()
      await signInHere()
      await pick(page, "#pf-method", name, new RegExp(`^Add “${name}”`))
      await expect.poll(() => held.count).toBe(2)
      await held.settle()
      await expect(save).toBeEnabled()
      await expect(card).toHaveValue(name)
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
      // Removed while signed in: the next path ends this session.
      await remove(page, "/api/v1/methods", held.created)
    } finally {
      await held.settle()
    }
  }
  // Signed out from the account menu, then back in as the same person.
  await twice(named("Signed out card"), async () => {
    await page.getByRole("button", { name: "E2E", exact: true }).click()
    await page.getByRole("menuitem", { name: "Sign out" }).click()
    forgetOwnerSession()
  })
  // Revoked from elsewhere, and the tab goes back to the sign-in page.
  await twice(named("Revoked card"), async () => {
    const out = await page.request.post("/api/auth/sign-out", {
      data: {},
      headers: { origin },
    })
    expect(out.ok()).toBe(true)
    await page.goBack()
  })
  // The next tests go on in this session.
  await rememberOwnerSession(page)
})

test("adds a payer once when the name is picked again in other letters meanwhile", async ({
  page,
}) => {
  await openPaymentForm(page)
  const name = named("Ира")
  const held = await holdPosts(page, "/api/v1/parties")
  const field = page.locator("#pf-party")
  try {
    await pick(page, "#pf-party", name, new RegExp(`^Add payer “${name}”`))
    // The server would take both names; the picker means one payer.
    const lower = name.toLowerCase()
    await pick(page, "#pf-party", lower, new RegExp(`^Add payer “${lower}”`))
    held.release()
    await expect(
      page.getByRole("button", { name: "Add payment" })
    ).toBeEnabled()
    await expect(field).toHaveValue(name)
    expect(held.count).toBe(1)
  } finally {
    await held.settle()
    await remove(page, "/api/v1/parties", held.created)
  }
})
