import { expect, test, type Page } from "@playwright/test"
import { signIn } from "./owner-session"
import { readBeforeAdded } from "./catalog"
import { skipTour } from "./people"

// Archived payers: kept out of new charges, restored rather than added
// again. Runs on the shared throwaway instance and removes what it adds.

/** A name of this run: a retried test does not meet the last one's entry. */
const named = (name: string) => `${name} ${Date.now().toString(36)}`

type Party = { id: string; name: string; archivedAt: string | null }

async function addPayer(page: Page, name: string, archived = false) {
  const made = await page.request.post("/api/v1/parties", {
    data: { name, currency: "USD" },
  })
  expect(made.ok()).toBe(true)
  const party = (await made.json()) as Party
  if (archived) {
    const done = await page.request.patch(`/api/v1/parties/${party.id}`, {
      data: { archived: true },
    })
    expect(done.ok()).toBe(true)
  }
  return party
}

async function removeAll(page: Page, path: string, ids: string[]) {
  for (const id of ids) {
    const gone = await page.request.delete(`${path}/${id}`)
    expect(gone.ok()).toBe(true)
  }
}

/** The options a select offers, read from its open list. */
async function options(page: Page, dialog: string, trigger: string) {
  await page
    .getByRole("dialog", { name: dialog })
    .getByRole("combobox")
    .filter({
      hasText: trigger,
    })
    .click()
  const list = page.getByRole("listbox")
  await expect(list).toBeVisible()
  const texts = await list.getByRole("option").allInnerTexts()
  await page.keyboard.press("Escape")
  await expect(list).toHaveCount(0)
  return texts.map((t) => t.trim())
}

test("offers only active payers for a new charge, in the form and in its classification", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const active = await addPayer(page, named("Active payer"))
  const archived = await addPayer(page, named("Archived payer"), true)
  const account = await page.request.post("/api/v1/spending/accounts", {
    data: { name: named("Checking"), kind: "current", currency: "USD" },
  })
  expect(account.ok()).toBe(true)
  const accountId = ((await account.json()) as { id: string }).id
  const description = named("Lunch with the team")
  let entryId: string | undefined
  try {
    const entry = await page.request.post("/api/v1/spending/entries", {
      data: {
        accountId,
        occurredOn: new Date().toISOString().slice(0, 10),
        amountMinor: -1250,
        description,
      },
    })
    expect(entry.ok()).toBe(true)
    entryId = ((await entry.json()) as { id: string }).id

    await page.goto("/spending")
    await page.getByRole("button", { name: "Add", exact: true }).click()
    const added = await options(page, "Add", "Nobody, it's mine")
    expect(added).toContain(active.name)
    expect(added).not.toContain(archived.name)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog", { name: "Add" })).toHaveCount(0)

    await page.getByRole("button", { name: new RegExp(description) }).click()
    await expect(
      page.getByRole("dialog", { name: "What is this?" })
    ).toBeVisible()
    const classified = await options(page, "What is this?", "Nobody, it's mine")
    expect(classified).toContain(active.name)
    expect(classified).not.toContain(archived.name)
  } finally {
    if (entryId) await removeAll(page, "/api/v1/spending/entries", [entryId])
    await removeAll(page, "/api/v1/spending/accounts", [accountId])
    await removeAll(page, "/api/v1/parties", [active.id, archived.id])
  }
})

test("archives a payer from its menu and restores them from Archived", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const payer = await addPayer(page, named("Grandma"))
  try {
    await page.goto("/money")
    const block = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: payer.name }) })
    await block.getByRole("button", { name: "Edit" }).click()
    await page.getByRole("menuitem", { name: "Archive" }).click()
    await expect(page.getByText(`Payer “${payer.name}” archived`)).toBeVisible()
    await expect(page.getByRole("heading", { name: payer.name })).toHaveCount(0)

    await page.getByRole("button", { name: /^Archived payers · \d+$/ }).click()
    await page.getByRole("button", { name: `Restore ${payer.name}` }).click()
    await expect(page.getByText(`Payer “${payer.name}” restored`)).toBeVisible()
    await expect(page.getByRole("heading", { name: payer.name })).toBeVisible()
  } finally {
    await removeAll(page, "/api/v1/parties", [payer.id])
  }
})

test("offers to restore an archived payer whose name is added again", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const uncle = await addPayer(page, named("Uncle"), true)
  const aunt = await addPayer(
    page,
    `Тётя Вера ${Date.now().toString(36)}`,
    true
  )
  const made: string[] = []
  const catalog = async () =>
    (
      (await (await page.request.get("/api/v1/catalog")).json()) as {
        parties: Party[]
      }
    ).parties
  try {
    await page.goto("/money")
    const open = async () => {
      await page.getByRole("button", { name: "Add payer" }).first().click()
      return page.getByRole("dialog", { name: "Add payer" })
    }
    // In other letters, Latin or not: one name, as the pickers count it.
    for (const payer of [uncle, aunt]) {
      const dialog = await open()
      const name = dialog.locator("#pt-name")
      await name.fill(payer.name.toUpperCase())
      await name.press("Enter")
      await expect(
        dialog.getByText(`An archived payer is already named “${payer.name}”.`)
      ).toBeVisible()
      await expect(name).toHaveAttribute("aria-invalid", "true")
      await dialog.getByRole("button", { name: "Restore" }).click()
      await expect(dialog).toHaveCount(0)
      await expect(
        page.getByRole("heading", { name: payer.name })
      ).toBeVisible()
    }
    for (const payer of [uncle, aunt]) {
      const same = (await catalog()).filter(
        (p) => p.name.toLowerCase() === payer.name.toLowerCase()
      )
      expect(same).toHaveLength(1)
      expect(same[0].archivedAt).toBeNull()
    }

    // Archived after this page read its payers: the refusal names them.
    const dialog = await open()
    const late = await addPayer(page, named("Cousin"), true)
    made.push(late.id)
    const refused = await readBeforeAdded(page, late.name)
    await dialog.locator("#pt-name").fill(late.name)
    await dialog.locator("#pt-name").press("Enter")
    await refused()
    await expect(
      dialog.getByText(`An archived payer is already named “${late.name}”.`)
    ).toBeVisible()
    // Now, not eventually: a toast would be gone within the wait.
    expect(
      await page.locator('[data-sonner-toast][data-type="error"]').count()
    ).toBe(0)
  } finally {
    await removeAll(page, "/api/v1/parties", [uncle.id, aunt.id, ...made])
  }
})

test("keeps a chosen payer in sight after they are archived", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const payer = await addPayer(page, named("Former colleague"))
  const account = await page.request.post("/api/v1/spending/accounts", {
    data: { name: named("Checking"), kind: "current", currency: "USD" },
  })
  expect(account.ok()).toBe(true)
  const accountId = ((await account.json()) as { id: string }).id
  const description = named("Team dinner")
  let entryId: string | undefined
  try {
    const entry = await page.request.post("/api/v1/spending/entries", {
      data: {
        accountId,
        occurredOn: new Date().toISOString().slice(0, 10),
        amountMinor: -4200,
        description,
        reimburseById: payer.id,
      },
    })
    expect(entry.ok()).toBe(true)
    entryId = ((await entry.json()) as { id: string }).id
    const archived = await page.request.patch(`/api/v1/parties/${payer.id}`, {
      data: { archived: true },
    })
    expect(archived.ok()).toBe(true)

    await page.goto("/spending")
    await page.getByRole("button", { name: new RegExp(description) }).click()
    // The line still names them, and they can be chosen again as they were.
    expect(await options(page, "What is this?", payer.name)).toContain(
      payer.name
    )
  } finally {
    if (entryId) await removeAll(page, "/api/v1/spending/entries", [entryId])
    await removeAll(page, "/api/v1/spending/accounts", [accountId])
    await removeAll(page, "/api/v1/parties", [payer.id])
  }
})
