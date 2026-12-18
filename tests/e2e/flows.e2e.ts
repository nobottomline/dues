import {
  expect,
  test,
  type Page,
  type Locator,
  type Request,
} from "@playwright/test"
import { categoryId } from "../../shared/spending"
import { attachOwnerSession, PASSWORD, signIn } from "./owner-session"
import { nextClientIp, PASSWORD as PERSON_PASSWORD, skipTour } from "./people"

// End-to-end money flows on a throwaway instance (scripts/e2e-server.mjs).
// Synthetic data only.

/** A day of the current month as the bank writes it (dd.mm.yyyy). */
function thisMonth(day: number) {
  const now = new Date()
  const dd = String(Math.min(day, now.getUTCDate())).padStart(2, "0")
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0")
  return `${dd}.${mm}.${now.getUTCFullYear()}`
}

test.describe.configure({ mode: "serial" })

/** What the page copied (playwright.config.ts allows the clipboard). */
function clipboard(page: Page) {
  return page.evaluate(() => navigator.clipboard.readText())
}

/**
 * The window the tour cuts around a section: PAD of room and a hairline,
 * which must hold however the page is zoomed.
 */
async function ringHugs(page: Page, target: Locator, zoom = "1") {
  const ring = page.locator("[data-tour-ring]")
  await page.evaluate((z) => (document.documentElement.style.zoom = z), zoom)
  await expect(async () => {
    const [r, b] = await Promise.all([ring.boundingBox(), target.boundingBox()])
    const out = 7 * Number(zoom)
    expect(Math.abs(b!.x - r!.x - out)).toBeLessThan(1)
    expect(Math.abs(b!.y - r!.y - out)).toBeLessThan(1)
    expect(Math.abs(r!.width - b!.width - 2 * out)).toBeLessThan(1)
    expect(Math.abs(r!.height - b!.height - 2 * out)).toBeLessThan(1)
  }).toPass({ timeout: 3000 })
  await page.evaluate(() => (document.documentElement.style.zoom = ""))
}

test("a new person is offered the tour, can stop at once, and is not asked again", async ({
  page,
}) => {
  // The run starts with the owner's tour done (global-setup.ts).
  await attachOwnerSession(page)
  const asked = await page.request.put("/api/v1/me/tour", {
    data: { done: false },
  })
  expect(asked.ok()).toBe(true)
  try {
    await signIn(page)
    const invite = page.getByRole("dialog", { name: "Welcome to Dues" })
    await expect(invite).toBeVisible()
    await invite.getByRole("button", { name: "Take the tour" }).click()
    // An empty ledger gets the one first-use step, on its real screen.
    const first = page.getByRole("dialog", {
      name: "Everything starts from a record",
    })
    await expect(first).toBeVisible()
    await expect(first.getByText("1/1")).toBeVisible()
    // The button that leads on names the action it hands over to, and takes
    // the focus.
    await expect(
      first.getByRole("button", { name: "Add payment" })
    ).toBeFocused()
    // The app's shortcuts stay quiet underneath.
    await page.keyboard.press("n")
    await expect(page.getByRole("dialog")).toHaveCount(1)
    // The window hugs the whole section the step is about, zoomed in too.
    const empty = page.locator('[data-tour="ledger-empty"]')
    for (const zoom of ["1", "1.25"]) await ringHugs(page, empty, zoom)
    await first.getByRole("button", { name: "Close the tour" }).click()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    // Started from the invite, the tour hands focus to the page: its one main
    // landmark, with the header as the banner beside it.
    await expect(page.getByRole("main")).toBeFocused()
    await expect(page.locator("main")).toHaveCount(1)
    await expect(page.getByRole("banner")).toHaveCount(1)
    // Remembered on the server, not only in this browser.
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    // The page has drawn (an empty ledger has no heading of its own).
    await expect(page.locator("#main-content")).not.toBeEmpty()
    await expect(
      page.getByRole("dialog", { name: "Welcome to Dues" })
    ).toHaveCount(0)
  } finally {
    // Done again however it ended, for the tests after it.
    await page.request.put("/api/v1/me/tour", { data: { done: true } })
  }
})

test("the tour opens its step's own screen, and leaves the page as it was", async ({
  page,
}) => {
  // Short enough that Settings scrolls, so the scroll really has to come
  // back.
  await page.setViewportSize({ width: 1280, height: 520 })
  await signIn(page, "/settings")
  const again = page.getByRole("button", { name: "Show the tour" })
  await again.scrollIntoViewIfNeeded()
  const where = await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight)
    return { entries: history.length, y: Math.round(window.scrollY) }
  })
  expect(where.y).toBeGreaterThan(0)
  await again.click()
  const first = page.getByRole("dialog", {
    name: "Everything starts from a record",
  })
  // The step opens its own page, in place of this one.
  await expect(first).toBeVisible()
  await expect(page).toHaveURL("/")
  await expect(first.getByText("1/1")).toBeVisible()
  await page.keyboard.press("Escape")
  // Back where it started: the same address, scroll and focus, with no step
  // left behind in history.
  await expect(page).toHaveURL("/settings")
  await expect(again).toBeFocused()
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)))
    .toBe(where.y)
  expect(await page.evaluate(() => history.length)).toBe(where.entries)

  // The step hands the person into the payment it talks about, and leaves
  // them on its screen.
  await again.click()
  await expect(first).toBeVisible()
  await first.getByRole("button", { name: "Add payment" }).click()
  const form = page.getByRole("dialog", { name: "New payment" })
  await expect(form).toBeVisible()
  await expect(first).toHaveCount(0)
  await expect(page).toHaveURL("/")
  await page.keyboard.press("Escape")
  await expect(form).toHaveCount(0)
})

test("imports a statement, keeps transfers apart and classifies a line", async ({
  page,
}) => {
  await signIn(page)
  await page.goto("/spending")
  await page.getByRole("button", { name: "Import statement" }).first().click()
  const csv = [
    "operationDate,transactionDate,accountName,accountNumber,cardName,cardNumber,merchant,amount,currency,status,category,mcc,type,comment,bonusValue,bonusTitle",
    `${thisMonth(1)},${thisMonth(1)},"Текущий счёт",40800000000000000501,,,"Corner Shop",500,RUR,Выполнен,"Прочие расходы",,Списание,,,`,
    `${thisMonth(1)},${thisMonth(1)},"Текущий счёт",40800000000000000501,,,"MOSKVA\\YANDEX 4121 GO",350,RUR,Выполнен,"Прочие расходы",4121,Списание,,,`,
    `${thisMonth(1)},${thisMonth(1)},"Текущий счёт",40800000000000000501,,,"Между своими счетами",10000,RUR,,"Пополнения",,Пополнение,,,`,
  ].join("\n")
  await page.locator('input[type="file"]').setInputFiles({
    name: "statement.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  })
  await expect(page.getByText("3 lines · 3 new")).toBeVisible()
  await page.getByRole("button", { name: "Import", exact: true }).click()

  // Spending counts the taxi and the shop, never the own-account move.
  await expect(page.getByText("Spent in total")).toBeVisible()
  const shop = page.getByRole("button", { name: /^Corner Shop/ })
  await expect(shop).toBeVisible()
  await expect(page.getByText("Taxi").first()).toBeVisible()
  // 500 + 350: the 10 000 moved in from another own account is not spending or income.
  await expect(page.getByText("₽850").first()).toBeVisible()

  await shop.click()
  await page.getByRole("button", { name: "Groceries" }).click()
  await page.getByRole("button", { name: "Save" }).click()
  await expect(
    page.getByRole("button", { name: /Corner Shop.*Groceries/ })
  ).toBeVisible()
})

/** A rule an older release accepted, which the server no longer runs. */
const STOPPED_RULE = {
  id: "e2e-stopped-rule",
  field: "description",
  op: "regex",
  value: "yandex.*go.*taxi",
  direction: "out",
  purpose: "spend",
  // A built-in category: it has no name of its own, only a key.
  categoryId: categoryId("taxi"),
  priority: 0,
}

test("lists a stored rule the server no longer runs, for the owner to delete", async ({
  page,
}) => {
  await signIn(page)
  const origin = new URL(page.url()).origin
  // A backup restores a rule an older release accepted; new ones are refused.
  const doc = await (await page.request.get("/api/v1/export")).json()
  doc.spending ??= {}
  doc.spending.rules = [...(doc.spending.rules ?? []), STOPPED_RULE]
  const restored = await page.request.post("/api/v1/import", {
    data: { document: doc, dryRun: false },
    headers: { origin },
  })
  expect((await restored.json()).errors).toEqual([])

  await page.goto("/settings?section=statements")
  const section = page.locator("section", {
    has: page.getByRole("heading", { name: "Rules that sort nothing" }),
  })
  await expect(section.getByText("yandex.*go.*taxi")).toBeVisible()
  // What it looked at and what it set: what the owner needs to rewrite it.
  await expect(
    section.getByText("Looks at the description · Money out only")
  ).toBeVisible()
  await expect(section.getByText("Spending · Taxi")).toBeVisible()
  await expect(
    section.getByText("Delete each one and add simpler rules", { exact: false })
  ).toBeVisible()

  // Deleting asks first, as every other delete in Settings does.
  await section.getByRole("button", { name: "Delete yandex.*go.*taxi" }).click()
  const confirm = page.getByRole("alertdialog", { name: "Delete this rule?" })
  await confirm.getByRole("button", { name: "Cancel" }).click()
  await expect(confirm).toHaveCount(0)
  await expect(section.getByText("yandex.*go.*taxi")).toBeVisible()
  await section.getByRole("button", { name: "Delete yandex.*go.*taxi" }).click()
  await confirm.getByRole("button", { name: "Delete" }).click()
  await expect(page.getByText("Rule deleted")).toBeVisible()
  // Nothing left to fix: the section goes.
  await expect(
    page.getByRole("heading", { name: "Rules that sort nothing" })
  ).toHaveCount(0)
})

test("shows a viewer the rules that sort nothing without asking them to delete", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page)
  const origin = new URL(baseURL!).origin
  const made = await page.request.post("/api/v1/workspaces", {
    data: { name: "Stopped Rules Ledger" },
    headers: { origin },
  })
  expect(made.ok(), await made.text()).toBe(true)
  const { id: workspaceId } = (await made.json()) as { id: string }
  const inWorkspace = { origin, "x-dues-workspace": workspaceId }
  const context = await browser.newContext({ baseURL })
  let userId: string | undefined
  try {
    const doc = await (
      await page.request.get("/api/v1/export", { headers: inWorkspace })
    ).json()
    doc.spending ??= {}
    doc.spending.rules = [STOPPED_RULE]
    const restored = await page.request.post("/api/v1/import", {
      data: { document: doc, dryRun: false },
      headers: inWorkspace,
    })
    expect((await restored.json()).errors).toEqual([])

    const invited = await page.request.post(
      `/api/v1/workspaces/${workspaceId}/invites`,
      { data: { role: "viewer", newAccount: true }, headers: { origin } }
    )
    expect(invited.ok(), await invited.text()).toBe(true)
    const { token } = (await invited.json()) as { token: string }
    const username = `r${Date.now().toString(36)}`
    const joined = await context.request.post("/api/invites/sign-up", {
      headers: { origin, "x-real-ip": nextClientIp() },
      data: {
        token,
        name: `Viewer ${username}`,
        username,
        password: PERSON_PASSWORD,
      },
    })
    expect(joined.ok(), await joined.text()).toBe(true)
    userId = ((await joined.json()) as { userId: string }).userId

    const viewer = await context.newPage()
    await skipTour(viewer)
    await viewer.goto("/settings?section=statements")
    const section = viewer.locator("section", {
      has: viewer.getByRole("heading", { name: "Rules that sort nothing" }),
    })
    await expect(section.getByText("yandex.*go.*taxi")).toBeVisible()
    await expect(section.getByText("Spending · Taxi")).toBeVisible()
    await expect(
      section.getByText("Someone who can edit this workspace", {
        exact: false,
      })
    ).toBeVisible()
    await expect(section).not.toContainText("Delete each one")
    await expect(section.getByRole("button", { name: /Delete/ })).toHaveCount(0)
  } finally {
    await context.close()
    if (userId) await page.request.delete(`/api/v1/admin/users/${userId}`)
    await page.request.delete(`/api/v1/workspaces/${workspaceId}`, {
      headers: { origin },
    })
  }
})

/** Files as the system hands them to a drop, made inside the page. */
type DropFile = { name: string; type?: string; text: string }

/** Drags `files` in from outside the window and drops them on `target`. */
async function dragFiles(
  page: Page,
  target: Locator,
  files: DropFile[],
  { release = true } = {}
) {
  const dataTransfer = await page.evaluateHandle((files) => {
    const dt = new DataTransfer()
    for (const f of files)
      dt.items.add(new File([f.text], f.name, { type: f.type ?? "" }))
    return dt
  }, files)
  await target.dispatchEvent("dragenter", { dataTransfer })
  await target.dispatchEvent("dragover", { dataTransfer })
  if (release) await target.dispatchEvent("drop", { dataTransfer })
}

test("takes a statement dropped on the page or on the import dialog", async ({
  page,
}) => {
  await signIn(page)
  await page.goto("/spending")
  await expect(page.getByText("Spent in total")).toBeVisible()
  const csv = {
    name: "dropped.csv",
    type: "text/csv",
    text: [
      "operationDate,transactionDate,accountName,accountNumber,cardName,cardNumber,merchant,amount,currency,status,category,mcc,type,comment,bonusValue,bonusTitle",
      `${thisMonth(2)},${thisMonth(2)},"Карта",40800000000000000777,,,"Night Bakery",120,RUR,Выполнен,"Прочие расходы",,Списание,,,`,
      `${thisMonth(2)},${thisMonth(2)},"Карта",40800000000000000777,,,"Book Corner",900,RUR,Выполнен,"Прочие расходы",,Списание,,,`,
    ].join("\n"),
  }
  const dialog = page.getByRole("dialog", { name: "Import statement" })

  // Held over the page: it says what a drop will do, and leaving clears it.
  const main = page.locator("main")
  await dragFiles(page, main, [csv], { release: false })
  await expect(page.getByText("Drop to import the statement")).toBeVisible()
  await main.dispatchEvent("dragleave", {
    dataTransfer: await page.evaluateHandle(() => {
      const dt = new DataTransfer()
      dt.items.add(new File(["x"], "x.csv"))
      return dt
    }),
  })
  await expect(page.getByText("Drop to import the statement")).toBeHidden()

  // Not a statement, or more than one: refused before anything opens.
  await dragFiles(page, main, [
    { name: "photo.png", type: "image/png", text: "png" },
  ])
  await expect(
    page.getByText("photo.png isn’t a CSV, XLSX or PDF statement")
  ).toBeVisible()
  await dragFiles(page, main, [csv, { ...csv, name: "second.csv" }])
  await expect(page.getByText("Import one statement at a time")).toBeVisible()
  await expect(dialog).toBeHidden()

  // Dropped on the page: the import opens with the file already checked.
  await dragFiles(page, main, [csv])
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText("dropped.csv")).toBeVisible()
  await expect(dialog.getByText("2 lines · 2 new")).toBeVisible()
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await expect(dialog).toBeHidden()

  // Dropped on the open dialog, beside the zone as well as on it.
  await page.getByRole("button", { name: "Import statement" }).first().click()
  await expect(
    dialog.getByText("Drop a statement here or choose a file")
  ).toBeVisible()
  await dragFiles(
    page,
    dialog.getByText("Re-importing adds only new lines", { exact: false }),
    [csv],
    { release: false }
  )
  await expect(dialog.getByText("Drop to import the statement")).toBeVisible()
  await dragFiles(
    page,
    dialog.getByText("Re-importing adds only new lines", { exact: false }),
    [csv]
  )
  await expect(dialog.getByText("2 lines · 2 new")).toBeVisible()

  // The same file chosen again is read again.
  const input = dialog.locator('input[type="file"]')
  await expect(input).toHaveValue("")
  const checked = page.waitForRequest("**/api/v1/spending/import/preview")
  await input.setInputFiles({
    name: "dropped.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv.text),
  })
  await checked
  await expect(dialog.getByText("2 lines · 2 new")).toBeVisible()
  await expect(input).toHaveValue("")
  // Nothing was imported: the dialog only checked the file.
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByRole("button", { name: /^Night Bakery/ })).toHaveCount(
    0
  )
})

test("a payer pays back everyday spending and gets the request as a link and a PDF", async ({
  page,
  browser,
}) => {
  await signIn(page)
  await page.goto("/money")
  await page.getByRole("button", { name: "Add payer" }).first().click()
  await page.fill("#pt-name", "Parents")
  await page.getByRole("combobox").filter({ hasText: "USD" }).click()
  await page.getByRole("option", { name: "RUB" }).click()
  await page.getByRole("button", { name: "Create" }).click()
  // Saved once the form has closed.
  await expect(page.getByRole("dialog", { name: "Add payer" })).toHaveCount(0)

  await page.goto("/spending")
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await page.fill("#me-amount", "3000")
  await page.fill("#me-what", "Dinner the parents cover")
  await page.getByRole("button", { name: "Cafés and restaurants" }).click()
  await page
    .getByRole("combobox")
    .filter({ hasText: "Nobody, it's mine" })
    .click()
  await page.getByRole("option", { name: "Parents" }).click()
  await page.getByRole("button", { name: "Save" }).click()
  await expect(
    page.getByRole("button", { name: /^Dinner the parents cover/ })
  ).toBeVisible()

  await page.goto("/money")
  await expect(page.getByText("Dinner the parents cover").first()).toBeVisible()
  // Nothing is chosen until the owner picks; the parents rounded up.
  await expect(
    page.getByRole("button", { name: "Already paid back" })
  ).toHaveCount(0)
  await page.getByRole("checkbox", { name: "Choose all" }).click()
  await page.getByRole("button", { name: "Already paid back" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.locator("#pb-amount").fill("3002")
  const save = dialog.getByRole("button", { name: "Save" })
  await dialog.getByText("Keep ₽2 — rounding or a gift").click()
  await expect(save).toBeEnabled()
  await save.click()
  await expect(
    page.getByRole("button", { name: /Request of .*Paid back/ })
  ).toBeVisible()

  await page.getByRole("button", { name: /Request of / }).click()

  // Everything about sending lives in one dialog.
  await page.getByRole("button", { name: "Send", exact: true }).click()
  const send = page.getByRole("dialog")
  await send.getByRole("button", { name: "Create link" }).click()
  await expect(page.getByText("Link copied", { exact: false })).toBeVisible()
  const shareUrl = await clipboard(page)
  expect(shareUrl).toMatch(/\/s#[0-9a-f-]{36}\.[A-Za-z0-9_-]{32}$/)
  await expect(send.getByText("Link not opened yet")).toBeVisible()
  // Shown without its scheme to fit, it is the whole address when it is
  // selected and copied by hand.
  const shown = send.getByTitle(shareUrl)
  await expect(shown).toHaveText(shareUrl.replace(/^https?:\/\//, ""))
  await page.evaluate(() => navigator.clipboard.writeText(""))
  await shown.click()
  await page.keyboard.press("ControlOrMeta+C")
  expect(await clipboard(page)).toBe(shareUrl)
  // The owner's own PDF, in the payer's language.
  const [own] = await Promise.all([
    page.waitForEvent("download"),
    send.getByRole("link", { name: "Download PDF" }).click(),
  ])
  expect(own.suggestedFilename()).toMatch(/\.pdf$/)
  // A document that cannot be brought up to date after a write is never
  // copied with its old amounts.
  await page.route("**/document", (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
  )
  const language = send.getByRole("combobox", { name: "Language" })
  await language.click()
  await page.getByRole("option", { name: "Deutsch" }).click()
  await expect(send.getByRole("button", { name: "Retry" })).toBeVisible()
  await expect(
    send.getByRole("button", { name: "Copy message" })
  ).toBeDisabled()
  await page.unroute("**/document")
  await send.getByRole("button", { name: "Retry" }).click()
  await expect(send.getByRole("button", { name: "Copy message" })).toBeEnabled()
  await language.click()
  await page.getByRole("option", { name: "English" }).click()
  await page.keyboard.press("Escape")

  // The payer opens it without signing in, in their browser's language.
  const stranger = await browser.newContext({ locale: "de-DE" })
  const payer = await stranger.newPage()
  await payer.goto(shareUrl)
  await expect(payer.getByText("Dinner the parents cover")).toBeVisible()
  await expect(payer.getByText("Parents", { exact: true })).toBeVisible()
  await expect(payer.getByText("Zurückgezahlt").first()).toBeVisible()
  const [pdf] = await Promise.all([
    payer.waitForEvent("download"),
    payer.getByRole("button", { name: "PDF herunterladen" }).click(),
  ])
  expect(pdf.suggestedFilename()).toBe("Rückzahlungsanfrage Nr. 1.pdf")

  // The owner sees the visit and the download.
  await page.reload()
  await page.getByRole("button", { name: /Request of / }).click()
  await page.getByRole("button", { name: /Opened once/ }).click()
  const history = page.getByRole("dialog")
  await expect(history.getByText("Opened the request")).toBeVisible()
  await expect(history.getByText("Downloaded the PDF")).toBeVisible()
  await page.keyboard.press("Escape")

  await page.getByRole("button", { name: "More actions" }).click()
  await page.getByRole("menuitem", { name: "Revoke link" }).click()
  await expect(page.getByText("Link revoked").first()).toBeVisible()
  await payer.reload()
  await expect(
    payer.getByText("This link has expired or was revoked.")
  ).toHaveCount(0)
  await expect(
    payer.getByText("Dieser Link ist abgelaufen oder wurde widerrufen.")
  ).toBeVisible()
  await stranger.close()

  // Undoing the payback takes back the request it made.
  await page.goto("/money")
  await page.getByRole("button", { name: /Request of / }).click()
  await page.getByRole("button", { name: "Undo this payback" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Undo" })
    .click()
  await expect(page.getByRole("button", { name: /Request of / })).toHaveCount(0)
  await expect(page.getByText("Dinner the parents cover").first()).toBeVisible()
})

test("money sent over what was asked stays with the owner, never on other debts", async ({
  page,
}) => {
  await signIn(page)
  const origin = new URL(page.url()).origin
  const post = async (path: string, data: unknown) =>
    (await page.request.post(path, { data, headers: { origin } })).json()
  const party = await post("/api/v1/parties", {
    name: "Family",
    currency: "RUB",
  })
  const service = await post("/api/v1/services", { name: "Roundup Tool" })
  const account = await post("/api/v1/accounts", {
    serviceId: service.id,
    label: "Seat",
    reimburseById: party.id,
  })
  const charge = async (amountMinor: number) =>
    (
      await post("/api/v1/payments", {
        accountId: account.id,
        amountMinor,
        currency: "RUB",
        paidOn: thisMonth(2).split(".").reverse().join("-"),
        reimburseById: party.id,
      })
    ).id
  // Two open requests (6 198 ₽ and 2 ₽) and a 1 ₽ charge not requested yet.
  for (const amount of [619800, 200])
    await post("/api/v1/claims", {
      partyId: party.id,
      paymentIds: [await charge(amount)],
      currency: "RUB",
      requestedOn: thisMonth(3).split(".").reverse().join("-"),
    })
  await charge(100)

  await page.goto("/money")
  const block = page.locator("section").filter({ hasText: "Family" })
  await block.getByRole("button", { name: "Got paid back" }).click()
  const dialog = page.getByRole("dialog")
  // Several open requests: nothing is chosen for the owner.
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(0)
  await dialog.locator("#pb-amount").fill("6200")
  await dialog
    .locator("li")
    .filter({ hasText: "₽6,198" })
    .getByRole("checkbox")
    .click()
  const save = dialog.getByRole("button", { name: "Save" })
  await expect(dialog.getByText("Keep ₽2 — rounding or a gift")).toBeVisible()
  await expect(save).toBeDisabled()
  await dialog.getByText("Keep ₽2 — rounding or a gift").click()
  // The 2 ₽ request is still not chosen for the owner.
  await expect(
    dialog.locator("li").filter({ hasText: "₽2" }).first().getByRole("checkbox")
  ).not.toBeChecked()
  await save.click()
  await expect(
    page.getByRole("dialog").filter({ hasText: "What it pays for" })
  ).toHaveCount(0)

  const money = await (await page.request.get("/api/v1/money")).json()
  const mine = money.claims.filter(
    (c: { partyId: string }) => c.partyId === party.id
  )
  expect(
    mine.map((c: { totalMinor: number; receivedMinor: number }) => [
      c.totalMinor,
      c.receivedMinor,
    ])
  ).toEqual(
    expect.arrayContaining([
      [619800, 619800],
      [200, 0],
    ])
  )
  expect(mine).toHaveLength(2)
  expect(
    money.toRequest.filter((r: { partyId: string }) => r.partyId === party.id)
  ).toHaveLength(1)
  expect(
    money.paybacks.find((p: { partyId: string }) => p.partyId === party.id)
  ).toMatchObject({ amountMinor: 620000, leftoverMinor: 200 })
})

test("settings exposes distinct navigation landmarks at the desktop boundary", async ({
  browserName,
  page,
}) => {
  await signIn(page)
  await page.setViewportSize({ width: 730, height: 800 })
  await page.goto("/settings")
  const primary = page.getByRole("navigation", { name: "Main navigation" })
  const sections = page.getByRole("navigation", { name: "Settings sections" })
  const sidebar = page.locator('[data-slot="sidebar"]')
  await expect(sections).toBeVisible()
  await expect(primary).toBeVisible()
  await expect(sidebar).toHaveCount(0)
  await page.setViewportSize({ width: 768, height: 800 })
  await expect(
    sidebar.getByRole("navigation", { name: "Main navigation" })
  ).toBeVisible()
  await expect(primary).toHaveCount(1)

  if (browserName === "chromium") {
    // Changing CSS font-size would not affect media queries. Change the
    // browser preference that defines rem in both CSS and matchMedia.
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 14 } })
    await page.setViewportSize({ width: 700, height: 800 })
    await expect(
      sidebar.getByRole("navigation", { name: "Main navigation" })
    ).toBeVisible()
    await expect(primary).toHaveCount(1)
    await page.setViewportSize({ width: 671, height: 800 })
    await expect(sidebar).toHaveCount(0)
    await expect(primary).toBeVisible()
  }
})

test("toast stays clear of the sidebar and recentres on mobile", async ({
  page,
}) => {
  await signIn(page)
  await page.setViewportSize({ width: 768, height: 800 })
  await page.goto("/settings?section=appearance")
  await page
    .getByRole("main")
    .locator('input[type="file"][accept*=".json"]')
    .setInputFiles({
      name: "invalid-theme.json",
      mimeType: "application/json",
      buffer: Buffer.from("{}"),
    })
  const toast = page
    .locator("[data-sonner-toast]")
    .getByText("This is not a valid Dues theme file")
  await expect(toast).toBeVisible()
  const container = page.locator("[data-sonner-toaster]")
  const inset = page.locator('[data-slot="sidebar-inset"]')
  const isCenteredOnContent = () =>
    expect
      .poll(async () => {
        const [a, b] = await Promise.all([
          container.boundingBox(),
          inset.boundingBox(),
        ])
        return a && b
          ? Math.abs(a.x + a.width / 2 - (b.x + b.width / 2))
          : Infinity
      })
      .toBeLessThanOrEqual(1)
  const sidebar = page.locator('[data-slot="sidebar-container"]')
  expect((await container.boundingBox())!.x).toBeGreaterThanOrEqual(
    (await sidebar.boundingBox())!.width
  )
  await isCenteredOnContent()
  await page.locator('[data-sidebar="trigger"]').first().click()
  await isCenteredOnContent()
  await page.setViewportSize({ width: 730, height: 800 })
  await expect(sidebar).toHaveCount(0)
  await isCenteredOnContent()
})

test("pages fit phones and tablets without scrolling sideways", async ({
  page,
}) => {
  // 17 screens at four widths.
  test.setTimeout(90_000)
  // Every data request the page started has finished, and two frames have
  // painted since (a resize re-renders what follows media queries).
  const pending = new Set<Request>()
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/")) pending.add(r)
  })
  page.on("requestfinished", (r) => pending.delete(r))
  page.on("requestfailed", (r) => pending.delete(r))
  const settled = async () => {
    await expect.poll(() => [...pending].map((r) => r.url()).join(" ")).toBe("")
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        )
    )
  }
  // Russian: the longest labels.
  await page.addInitScript(() => localStorage.setItem("dues.locale", "ru"))
  // Should the tour be offered again (its test failing half-way), its
  // invite would cover the page.
  await page.addLocatorHandler(
    page.getByRole("dialog", { name: "Добро пожаловать в Dues" }),
    (invite) => invite.getByRole("button", { name: "Пропустить" }).click()
  )
  await signIn(page)
  // Its own payer with an open request and a charge not requested yet, so
  // the payer's header shows both figures, the action and the menu.
  const origin = new URL(page.url()).origin
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(path, {
      data,
      headers: { origin },
    })
    expect(response.ok(), path).toBe(true)
    return response.json()
  }
  // Unique, so a retry on the same server finds only its own data.
  const stamp = Date.now()
  const payer = `Grandparents ${stamp}`
  const tool = `Wide Tool ${stamp}`
  const party = await post("/api/v1/parties", {
    name: payer,
    currency: "RUB",
  })
  const service = await post("/api/v1/services", { name: tool })
  const account = await post("/api/v1/accounts", {
    serviceId: service.id,
    label: "Family seat",
    reimburseById: party.id,
  })
  const charge = async (amountMinor: number) =>
    (
      await post("/api/v1/payments", {
        accountId: account.id,
        amountMinor,
        currency: "RUB",
        paidOn: thisMonth(2).split(".").reverse().join("-"),
        reimburseById: party.id,
      })
    ).id
  await post("/api/v1/claims", {
    partyId: party.id,
    paymentIds: [await charge(14853700)],
    currency: "RUB",
    requestedOn: thisMonth(3).split(".").reverse().join("-"),
  })
  await charge(509900)
  // A line in Spending, so its selection bar can show.
  const wallet = await post("/api/v1/spending/accounts", {
    name: `Wallet ${stamp}`,
    currency: "RUB",
  })
  await post("/api/v1/spending/entries", {
    accountId: wallet.id,
    occurredOn: thisMonth(4).split(".").reverse().join("-"),
    amountMinor: -45000,
    description: `Lunch ${stamp}`,
  })

  // Charts size themselves after the page does: the SVG chart measures its
  // box with a ResizeObserver and draws again a task or two later, and frames
  // alone do not wait for that. Until then a chart can keep the width it had
  // before a resize, so the check waits for it; overflow that stays fails.
  const fits = async (label: string) => {
    await settled()
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth
          ),
        label
      )
      .toBeLessThanOrEqual(0)
  }

  // Each page with what shows it has opened (in Russian).
  const main = page.getByRole("main")
  const heading = (name: string) =>
    main.getByRole("heading", { name, exact: true })
  const pages: [string, Locator][] = [
    ["/payments", heading("Платежи")],
    ["/subscriptions", heading("Подписки")],
    [`/services/${service.id}`, heading(tool)],
    ["/spending", heading("Траты")],
    ["/money", heading(payer)],
    [
      "/money?tab=methods",
      main.getByRole("tab", { name: "Карты и счета", selected: true }),
    ],
    ["/settings", heading("Настройки")],
    ...(
      [
        ["general", "Регион и валюта"],
        ["notifications", "Уведомления"],
        ["workspace", "Воркспейс и люди"],
        ["server", "Сервер"],
        ["appearance", "Оформление"],
        ["statements", "Выписки"],
        ["data", "Данные"],
        ["api", "API и агенты"],
        ["security", "Аккаунт"],
        ["about", "О программе"],
      ] as const
    ).map(([section, title]): [string, Locator] => [
      `/settings?section=${section}`,
      heading(title),
    ]),
  ]
  // A small phone, a common phone, a portrait tablet and a small laptop
  // beside the open sidebar.
  const widths = [320, 390, 834, 1024]
  const sidebar = page.locator('[data-slot="sidebar"][data-state="expanded"]')
  const atWidths = async (label: string) => {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 })
      if (width >= 768) await expect(sidebar.first()).toBeVisible()
      await fits(`${label} at ${width}px`)
    }
  }
  // Use in-app navigation to exercise the live layout across route changes.
  const visit = async (path: string, shown: Locator) => {
    await page.evaluate((to) => {
      history.pushState(null, "", to)
      dispatchEvent(new PopStateEvent("popstate"))
    }, path)
    await expect(page).toHaveURL(path)
    await expect(shown.first()).toBeVisible()
  }
  // The overview loads first, the rest the way a person moves around.
  // Reloaded once nothing is in flight (a request a reload cuts off never
  // reports an end), so the overview shows the data made above.
  await settled()
  await page.reload()
  await expect(heading("Последние платежи")).toBeVisible()
  await atWidths("/")
  for (const [path, shown] of pages) {
    await page.setViewportSize({ width: widths[0], height: 800 })
    await visit(path, shown)
    await atWidths(path)
  }

  // The payer's action and menu stay on screen and the menu opens.
  await visit("/money", heading(payer))
  const block = page.locator("section").filter({
    has: page.getByRole("heading", { name: payer, exact: true }),
  })
  const menu = block.getByRole("button", { name: "Изменить", exact: true })
  // 1280: the one-row header.
  for (const width of [...widths, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await settled()
    for (const button of [
      block.getByRole("button", { name: "Получил возврат" }),
      menu,
    ]) {
      const box = await button.boundingBox()
      expect(box, `${width}px`).not.toBeNull()
      expect(box!.x, `${width}px`).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width, `${width}px`).toBeLessThanOrEqual(width)
    }
  }
  await page.setViewportSize({ width: 320, height: 800 })
  await menu.click()
  const remove = page.getByRole("menuitem", { name: "Удалить" })
  await expect(remove).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(remove).toBeHidden()
  // Charges chosen: the request and "already paid back" actions fit too.
  await block.getByRole("checkbox", { name: "Выбрать все" }).click()
  await expect(
    block.getByRole("button", { name: /^Запросить 1/ })
  ).toBeVisible()
  await atWidths("/money with charges chosen")

  // Wide, the payment table has full-size selection boxes. Compact rows
  // (phones, a tablet beside the sidebar) select with a tap on the service
  // mark, and the selection bar stays on screen above the tab bar.
  await visit("/payments", heading("Платежи"))
  const select = main
    .getByRole("checkbox", { name: new RegExp(`^Выбрать ${tool}`) })
    .first()
  await page.setViewportSize({ width: 1280, height: 800 })
  await settled()
  expect((await select.boundingBox())!.width).toBeGreaterThanOrEqual(14)
  const bar = page.locator('[data-slot="bulk-bar"]')
  // Selection bars float over the column beside the sidebar, open or folded
  // into its rail: clear of it, centred on the column, on screen, above the
  // phone's tab bar, and only the bar itself takes clicks. No slides, so
  // boxes are read where they end up.
  await page.emulateMedia({ reducedMotion: "reduce" })
  const desktopSidebar = page.locator('[data-slot="sidebar"]').first()
  const states = (width: number) =>
    width >= 768 ? (["expanded", "collapsed"] as const) : ([null] as const)
  const setSidebar = async (state: "expanded" | "collapsed" | null) => {
    if (!state) return
    if ((await desktopSidebar.getAttribute("data-state")) !== state)
      await page.locator('[data-sidebar="trigger"]').first().click()
    await expect(desktopSidebar).toHaveAttribute("data-state", state)
  }
  const floats = async (shown: Locator, width: number, label: string) => {
    await fits(label)
    const box = (await shown.boundingBox())!
    expect(box.x, label).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, label).toBeLessThanOrEqual(width)
    // Pinned near the bottom of the screen (800px high).
    expect(box.y + box.height, label).toBeLessThanOrEqual(800)
    expect(box.y + box.height, label).toBeGreaterThan(800 - 120)
    const nav = page.locator("nav.fixed")
    if (await nav.isVisible())
      expect(box.y + box.height, label).toBeLessThanOrEqual(
        (await nav.boundingBox())!.y
      )
    if (width >= 768) {
      const side = (await page
        .locator('[data-slot="sidebar-container"]')
        .boundingBox())!
      const column = (await page
        .locator('[data-slot="sidebar-inset"]')
        .boundingBox())!
      expect(box.x, `${label}: clear of the sidebar`).toBeGreaterThanOrEqual(
        side.x + side.width
      )
      expect(
        Math.abs(box.x + box.width / 2 - (column.x + column.width / 2)),
        `${label}: centred on the column`
      ).toBeLessThanOrEqual(1)
    }
    // Beside the bar, a click reaches the page underneath.
    const through = await page.evaluate(
      ([x, y]) => {
        const under = document.elementFromPoint(x, y)
        return (
          !!under &&
          !under.closest("[data-slot=selection-dock]") &&
          !!under.closest("[data-slot=sidebar-inset]")
        )
      },
      [Math.max(box.x - 2, 1), box.y + box.height / 2]
    )
    expect(through, `${label}: clicks pass beside the bar`).toBe(true)
    // Outside the page's query container, which Safari before 18.4 would
    // pin fixed boxes to.
    await expect(page.locator("main [data-slot=selection-dock]")).toHaveCount(0)
    await expect(
      page
        .locator("[data-slot=sidebar-wrapper] > [data-slot=selection-dock]")
        .locator(shown)
    ).toHaveCount(1)
  }
  /** Whether a label in the bar is spelled out rather than kept for readers. */
  const spelled = async (name: string) =>
    ((await bar.getByText(name, { exact: true }).boundingBox())?.width ?? 0) >
    20
  // From 1536 the bar spells out every action; beside the open sidebar at
  // 1024 it is narrower and keeps to icons.
  for (const width of [390, 834, 1024, 1280, 1536])
    for (const state of states(width)) {
      const label = `/payments with a row chosen at ${width}px, ${state ?? "phone"}`
      await page.setViewportSize({ width, height: 800 })
      await setSidebar(state)
      await settled()
      await select.click()
      await expect(select).toBeChecked()
      await expect(bar).toBeVisible()
      await floats(bar, width, label)
      expect(
        (await bar.boundingBox())!.height,
        `${label}: one line`
      ).toBeLessThan(56)
      // Labels follow the bar's own width, not the window's.
      expect(await spelled("Перенести в аккаунт"), `${label}: labels`).toBe(
        width >= 1280 || (width === 1024 && state === "collapsed")
      )
      expect(await spelled("Карта"), `${label}: every label`).toBe(
        width >= 1536
      )
      // Its menus open over the page and close again.
      if (width === 1024) {
        await bar.getByRole("button", { name: "Изменить статус" }).click()
        const paid = page.getByRole("menuitem").first()
        await expect(paid).toBeVisible()
        await page.keyboard.press("Escape")
        await expect(paid).toBeHidden()
      }
      await bar.getByRole("button", { name: "Сбросить" }).click()
      await expect(bar).toBeHidden()
    }
  // The same for lines chosen in Spending.
  await visit("/spending", heading("Траты"))
  await main.getByRole("button", { name: "Выбрать", exact: true }).click()
  await main.getByRole("button", { name: /^Выбрать все показанные/ }).click()
  const pill = page.locator('[data-slot="spending-bulk-bar"]')
  await expect(pill).toBeVisible()
  for (const width of [390, 834, 1024, 1280])
    for (const state of states(width)) {
      await page.setViewportSize({ width, height: 800 })
      await setSidebar(state)
      await settled()
      await floats(
        pill,
        width,
        `/spending with lines chosen at ${width}px, ${state ?? "phone"}`
      )
    }
  // Its action opens the dialog (a drawer on a phone) for every chosen line;
  // the choice stays.
  const classify = page.getByRole("dialog", { name: "Задать категорию" })
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await settled()
    await pill.getByRole("button", { name: "Задать категорию" }).click()
    await expect(classify).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(classify).toBeHidden()
    await expect(pill).toBeVisible()
  }
  await setSidebar("expanded")
  await main.getByRole("button", { name: "Готово", exact: true }).click()
  await expect(pill).toBeHidden()
  await page.emulateMedia({ reducedMotion: null })
  await visit("/payments", heading("Платежи"))
  // The view tabs start inside their track (they scroll if they must)
  // instead of spilling past both of its ends.
  await page.setViewportSize({ width: 320, height: 800 })
  await settled()
  const spill = await main.getByRole("tablist").evaluate((list) => {
    const track = list.getBoundingClientRect()
    const first = list.querySelector("[role=tab]")!.getBoundingClientRect()
    return track.left - first.left
  })
  expect(spill).toBeLessThanOrEqual(0.5)
  // A chosen tab at the far end is scrolled fully into the track.
  const last = main.getByRole("tab", { name: "Не входят в итоги" })
  await last.click()
  await expect(last).toHaveAttribute("aria-selected", "true")
  await settled()
  const cut = await last.evaluate((tab) => {
    const track = tab.parentElement!.getBoundingClientRect()
    const box = tab.getBoundingClientRect()
    return Math.max(track.left - box.left, box.right - track.right)
  })
  expect(cut).toBeLessThanOrEqual(0.5)
})

test("the sidebar collapses to a rail and keeps names for assistive tech", async ({
  page,
}) => {
  await signIn(page)
  await page.goto("/")
  const sidebar = page.locator('[data-slot="sidebar"][data-state]').first()
  await expect(sidebar).toHaveAttribute("data-state", "expanded")
  await page.locator('[data-sidebar="trigger"]').first().click()
  await expect(sidebar).toHaveAttribute("data-state", "collapsed")
  // Links keep accessible names while their words are hidden.
  await expect(page.getByRole("link", { name: "Spending" })).toBeVisible()
  await page.keyboard.press("ControlOrMeta+b")
  await expect(sidebar).toHaveAttribute("data-state", "expanded")
})

test("a skip link leads past the sidebar to the page", async ({ page }) => {
  await signIn(page)
  await page.goto("/payments")
  await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible()
  await page.keyboard.press("Tab")
  const skip = page.getByRole("link", { name: "Skip to content" })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  // Shown on focus, not a one-pixel box kept for screen readers.
  expect((await skip.boundingBox())!.width).toBeGreaterThan(40)
  await page.keyboard.press("Enter")
  await expect(page.getByRole("main")).toBeFocused()
  await expect(page).toHaveURL(/\/payments$/)
  // Out of focus it is hidden again.
  expect((await skip.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1)
})

test("an admin invites someone who gets their own workspace", async ({
  page,
  browser,
}) => {
  await signIn(page)
  await page.goto("/settings?section=server")
  await page.getByRole("button", { name: "Invite person" }).click()
  await expect(page.getByText("Link copied", { exact: false })).toBeVisible()
  const link = await clipboard(page)
  // The fresh link is listed with a copy button.
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible()
  expect(link).toMatch(/\/invite#[A-Za-z0-9_-]{32}$/)

  const other = await browser.newContext()
  const guest = await other.newPage()
  await guest.goto(link)
  await expect(guest.getByText("Create your account")).toBeVisible()
  await guest.fill("#name", "Sam")
  await guest.fill("#username", "sam")
  await guest.fill("#password", "sam password 123")
  await guest.getByRole("button", { name: "Create account" }).click()
  await guest.waitForURL((url) => url.pathname === "/")
  // Their own workspace, empty, without the admin's data.
  await expect(
    guest.getByRole("button", { name: /Workspace Sam, switch/ })
  ).toBeVisible()
  await guest.goto("/spending")
  await expect(guest.getByText("Corner Shop")).toHaveCount(0)
  await other.close()

  // The admin sees them on the server.
  await page.reload()
  await expect(page.getByText("@sam")).toBeVisible()
})

test("creates a second workspace and switches between ledgers", async ({
  page,
}) => {
  await signIn(page)
  await page.goto("/spending")
  await expect(page.getByRole("button", { name: /^Corner Shop/ })).toBeVisible()
  await page.getByRole("button", { name: /^Workspace .*, switch/ }).click()
  await page.getByRole("menuitem", { name: "New workspace" }).click()
  await page.fill("#ws-name", "Trip")
  await page.getByRole("button", { name: "Create", exact: true }).click()
  await expect(
    page.getByRole("button", { name: "Workspace Trip, switch" })
  ).toBeVisible()
  await expect(page.getByText("Corner Shop")).toHaveCount(0)

  await page.getByRole("button", { name: "Workspace Trip, switch" }).click()
  await page.getByRole("menuitem", { name: /^E2E/ }).click()
  await expect(page.getByRole("button", { name: /^Corner Shop/ })).toBeVisible()
})

test("another workspace never borrows this one's figures", async ({ page }) => {
  await signIn(page)
  // Money of this workspace's own, whatever else the run has recorded.
  const origin = new URL(page.url()).origin
  const account = await page.request
    .post("/api/v1/spending/accounts", {
      headers: { origin },
      data: { name: "Borrow card", kind: "card", currency: "EUR" },
    })
    .then((r) => r.json())
  await page.request.post("/api/v1/spending/entries", {
    headers: { origin },
    data: {
      accountId: account.id,
      occurredOn: new Date().toISOString().slice(0, 10),
      amountMinor: -123456,
      description: "Borrow shop",
    },
  })
  // A second workspace to move to, made before anything is watched.
  const switcher = page.getByRole("button", { name: /^Workspace .*, switch/ })
  await page.goto("/spending")
  await switcher.click()
  await page.getByRole("menuitem", { name: "New workspace" }).click()
  await page.fill("#ws-name", "Borrowed")
  await page.getByRole("button", { name: "Create", exact: true }).click()
  await expect(
    page.getByRole("button", { name: "Workspace Borrowed, switch" })
  ).toBeVisible()
  // Money of its own, so its page has figures and lines like this one.
  const theirs = await page.request
    .post("/api/v1/spending/accounts", {
      headers: { origin },
      data: { name: "Their card", kind: "card", currency: "EUR" },
    })
    .then((r) => r.json())
  await page.request.post("/api/v1/spending/entries", {
    headers: { origin },
    data: {
      accountId: theirs.id,
      occurredOn: new Date().toISOString().slice(0, 10),
      amountMinor: -777,
      description: "Their shop",
    },
  })
  await switcher.click()
  await page.getByRole("menuitem", { name: /^E2E/ }).click()
  await expect(page.getByText("Spent in total")).toBeVisible()
  // The figure of this workspace, as the page writes it.
  const spent = await page
    .locator('[data-slot="figure"] .sr-only')
    .first()
    .evaluate((e) => e.textContent)
  expect(spent).toBeTruthy()

  // Moving to the other workspace from this page: its figures come first,
  // its lines later, and then it fails altogether. Workspaces read the
  // same addresses, so none of this may show this workspace's money.
  let refuse = false
  await page.route("**/api/v1/spending?*", async (route) => {
    await new Promise((done) => setTimeout(done, 400))
    if (refuse) await route.fulfill({ status: 500, body: "{}" })
    else await route.continue()
  })
  await page.route("**/api/v1/spending/operations*", async (route) => {
    await new Promise((done) => setTimeout(done, 1_500))
    await route.continue()
  })
  await switcher.click()
  await page.getByRole("menuitem", { name: "Borrowed" }).click()
  // From the moment the other workspace is the one open.
  await expect(
    page.getByRole("button", { name: "Workspace Borrowed, switch" })
  ).toBeVisible()
  const borrowed = await page.evaluate(async (seen) => {
    const until = performance.now() + 2500
    let found = false
    while (performance.now() < until) {
      const text = document.querySelector("#main-content")?.textContent ?? ""
      if (seen && text.includes(seen)) found = true
      await new Promise((r) => requestAnimationFrame(r))
    }
    return found
  }, spent)
  expect(borrowed, `the other workspace showed ${spent}`).toBe(false)
  // Back here, then there again: that reading fails altogether, and when
  // a workspace's figures cannot be read it says so, in place of them.
  await switcher.click()
  await page.getByRole("menuitem", { name: /^E2E/ }).click()
  await expect(page.getByText("Spent in total")).toBeVisible()
  refuse = true
  await switcher.click()
  await page.getByRole("menuitem", { name: "Borrowed" }).click()
  await expect(page.getByText("Something went wrong")).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.getByText(spent ?? "")).toHaveCount(0)
  // The session opens a workspace on the server: leave it on the one the
  // rest of the run works in.
  refuse = false
  await page.unroute("**/api/v1/spending?*")
  await page.unroute("**/api/v1/spending/operations*")
  await switcher.click()
  await page.getByRole("menuitem", { name: /^E2E/ }).click()
  await expect(page.getByText("Spent in total")).toBeVisible()
})

test("a viewer sees the workspace without any way to change it", async ({
  page,
  browser,
}) => {
  await signIn(page, "/settings?section=workspace")
  // The role is picked in the invite dialog; the link carries that role.
  await page.getByRole("button", { name: "Invite", exact: true }).click()
  const invite = page.getByRole("dialog", { name: /^Invite to/ })
  const role = invite.getByRole("combobox", {
    name: "Role for the invited person",
  })
  await expect(role).toContainText("Editor")
  await role.click()
  // The list explains each role; the field shows only the chosen one.
  const viewer = page
    .getByRole("listbox")
    .getByRole("option", { name: "Viewer", exact: true })
  await expect(viewer).toHaveAccessibleDescription(
    "Sees everything, changes nothing."
  )
  await viewer.click()
  await expect(role).toContainText("Viewer")
  const made = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/invites")
  )
  await invite.getByRole("button", { name: "Create link" }).click()
  const response = await made
  expect(response.request().postDataJSON()).toMatchObject({ role: "viewer" })
  const link = await response.json()

  const other = await browser.newContext()
  const sam = await other.newPage()
  await sam.goto("/login")
  await sam.fill("#login", "sam")
  await sam.fill("#password", "sam password 123")
  await sam.keyboard.press("Enter")
  await sam.waitForURL((url) => !url.pathname.startsWith("/login"))
  await sam.goto(`/invite#${link.token}`)
  await sam.getByRole("button", { name: "Join" }).click()
  await sam.waitForURL((url) => url.pathname === "/")
  // New here: the tour is offered, and skipped.
  await sam
    .getByRole("dialog", { name: "Welcome to Dues" })
    .getByRole("button", { name: "Skip" })
    .click()
  await expect(sam.getByText("View only")).toBeVisible()
  await expect(sam.getByRole("button", { name: /Add payment/ })).toHaveCount(0)

  await sam.goto("/spending")
  await expect(sam.getByRole("button", { name: /^Corner Shop/ })).toBeVisible()
  await expect(
    sam.getByRole("button", { name: "Import statement" })
  ).toHaveCount(0)
  await expect(
    sam.getByRole("button", { name: "Add", exact: true })
  ).toHaveCount(0)
  await expect(sam.getByRole("button", { name: "Select" })).toHaveCount(0)
  // A line opens to be looked at, with nothing to save.
  await sam.getByRole("button", { name: /^Corner Shop/ }).click()
  await expect(
    sam.getByRole("dialog").getByRole("button", { name: "Close" }).last()
  ).toBeVisible()
  await expect(
    sam.getByRole("dialog").getByRole("button", { name: "Save" })
  ).toHaveCount(0)
  await sam.keyboard.press("Escape")

  await sam.goto("/money")
  await expect(sam.getByRole("button", { name: "Add payer" })).toHaveCount(0)
  await expect(sam.getByRole("button", { name: "Got paid back" })).toHaveCount(
    0
  )
  await other.close()
})

test("sets a picture, cropped and resized in the browser", async ({ page }) => {
  await signIn(page)
  await page.goto("/settings?section=security")
  // A 600 × 400 picture made on the fly.
  const png = await page.evaluate(async () => {
    const canvas = document.createElement("canvas")
    canvas.width = 600
    canvas.height = 400
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#c2410c"
    ctx.fillRect(0, 0, 600, 400)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r))
    return Array.from(new Uint8Array(await blob!.arrayBuffer()))
  })
  await page.getByRole("button", { name: "Change your picture" }).click()
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("menuitem", { name: "Upload picture" }).click()
  await (
    await chooser
  ).setFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: Buffer.from(png),
  })
  const img = page
    .getByRole("button", { name: "Change your picture" })
    .locator("img")
  await expect(img).toBeVisible()
  // Visible comes before decoded under load: wait for the pixels.
  await expect
    .poll(() =>
      img.evaluate((el) => [
        (el as HTMLImageElement).naturalWidth,
        (el as HTMLImageElement).naturalHeight,
      ])
    )
    .toEqual([256, 256])
})

test("asks which payment a doubtful statement line is", async ({ page }) => {
  await signIn(page)
  const origin = new URL(page.url()).origin
  const post = (path: string, data: unknown) =>
    page.request.post(path, { data, headers: { origin } })
  const service = await (
    await post("/api/v1/services", { name: "Twincharge" })
  ).json()
  for (const label of ["Work", "Personal"]) {
    const account = await (
      await post("/api/v1/accounts", { serviceId: service.id, label })
    ).json()
    await post("/api/v1/payments", {
      accountId: account.id,
      amountMinor: 150000,
      currency: "RUB",
      paidOn: thisMonth(3).split(".").reverse().join("-"),
    })
  }
  const csv = [
    "Дата;Сумма;Описание",
    `${thisMonth(3)};-1500,00;TWINCHARGE.COM`,
    `${thisMonth(3)};-1500,00;TWINCHARGE.COM`,
  ].join("\n")
  await post("/api/v1/spending/import", {
    fileName: "twin.csv",
    data: Buffer.from(csv).toString("base64"),
    assign: {},
  })

  await page.goto("/spending")
  await page.getByRole("button", { name: /payment matches to check/ }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Which payment is this?")).toBeVisible()
  await dialog.getByRole("radio", { name: /Not a subscription/ }).click()
  await dialog.getByRole("button", { name: "Save" }).click()
  // The other line now has the only fitting payment: nothing left to ask.
  await expect(
    page.getByRole("button", { name: /payment matches to check/ })
  ).toHaveCount(0)
})

test("signs out one other device from the account page", async ({
  page,
  browser,
}) => {
  await signIn(page)
  // A second device: another browser profile signed in with the password.
  const other = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0",
  })
  const signedIn = await other.request.post("/api/session/password", {
    headers: { origin: new URL(page.url()).origin },
    data: { login: "owner", password: PASSWORD },
  })
  expect(signedIn.ok()).toBe(true)
  const otherPage = await other.newPage()
  await otherPage.goto("/settings?section=notifications")
  await expect(
    otherPage.getByRole("heading", { name: "Channels" })
  ).toBeVisible()

  await page.goto("/settings?section=security")
  const devices = page
    .getByRole("heading", { name: "Where you’re signed in" })
    .locator("xpath=ancestor::section[1]")
  await expect(devices.getByText("This device")).toBeVisible()
  const windows = devices.getByRole("listitem").filter({
    hasText: "Windows · Edge",
  })
  await expect(windows).toContainText("with a password")
  await windows.getByRole("button", { name: "Sign out" }).click()
  await expect(page.getByText("Signed out on Windows")).toBeVisible()
  await expect(windows).toHaveCount(0)
  // The other device already has a profile cached. Revalidating it when
  // that tab regains focus must not let the next route use the old profile.
  const expired = otherPage.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/me" &&
      response.status() === 401
  )
  await otherPage.clock.setFixedTime(Date.now() + 61_000)
  await otherPage.bringToFront()
  await otherPage.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange"))
  )
  await expired
  await otherPage.evaluate(() => {
    history.pushState(null, "", "/payments")
    dispatchEvent(new PopStateEvent("popstate"))
  })
  await expect(otherPage).toHaveURL("/login")
  await other.close()

  // Changing the password happens in a dialog, not inline.
  await page.getByRole("button", { name: "Change", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Change password" })
  await dialog.getByLabel("New password", { exact: true }).fill("short")
  await expect(dialog.getByText("5 more characters to go.")).toBeVisible()
  await expect(
    dialog.getByRole("button", { name: "Change password" })
  ).toBeDisabled()
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await expect(dialog).toBeHidden()
})

test("a budget picks what it counts from a list that explains each rule", async ({
  page,
}) => {
  await signIn(page)
  // A line this month, so the month (and its budgets) is shown.
  const origin = new URL(page.url()).origin
  const account = await page.request
    .post("/api/v1/spending/accounts", {
      headers: { origin },
      data: { name: "Budget card", kind: "card", currency: "EUR" },
    })
    .then((r) => r.json())
  await page.request.post("/api/v1/spending/entries", {
    headers: { origin },
    data: {
      accountId: account.id,
      occurredOn: new Date().toISOString().slice(0, 10),
      amountMinor: -2500,
      description: "Budget shop",
    },
  })
  await page.goto("/spending")
  await page
    .getByRole("button", {
      name: /^(Add budget|Set up a monthly budget|No budgets this month)/,
    })
    .first()
    .click()
  const dialog = page.getByRole("dialog", { name: "New budget" })
  const counts = dialog.getByRole("combobox", { name: "What it counts" })
  await expect(counts).toContainText("Everyday spending")
  await expect(dialog.getByText("Charge currency")).toBeVisible()
  await counts.click()
  const manual = page
    .getByRole("listbox")
    .getByRole("option", { name: "Only what I assign", exact: true })
  await expect(manual).toHaveAccessibleDescription(/you assign to it/)
  await manual.click()
  await expect(counts).toContainText("Only what I assign")
  // A budget that takes nothing on its own has no charges to filter.
  await expect(dialog.getByText("Charge currency")).toHaveCount(0)
  await dialog.getByLabel("Name").fill("Gift from parents")
  await dialog.getByLabel("Amount").fill("100")
  const made = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/budgets")
  )
  await dialog.getByRole("button", { name: "Save" }).click()
  const response = await made
  expect(response.ok()).toBe(true)
  expect(response.request().postDataJSON()).toMatchObject({
    scope: "manual",
    currencies: [],
  })
})

test("creates an access token, sees it once, then edits, pauses, regenerates and deletes it", async ({
  page,
}) => {
  await signIn(page)
  await page.goto("/settings?section=api")
  // Pick the client; its step 1 makes a token with the right access.
  await page.getByRole("radio", { name: "Cursor" }).click()
  await page.getByRole("button", { name: "Token for Cursor" }).click()
  const dialog = page.getByRole("dialog", { name: "New access token" })
  await expect(dialog.getByLabel("Name")).toHaveValue("Cursor")
  const access = dialog.getByRole("combobox", { name: "Access" })
  await expect(access).toContainText("Read and write")
  // The list explains every choice side by side.
  await access.click()
  const list = page.getByRole("listbox")
  await expect(
    list.getByRole("option", { name: "Read and write", exact: true })
  ).toHaveAccessibleDescription(/Adds and edits records/)
  const statements = list.getByRole("option", {
    name: "Statements",
    exact: true,
  })
  await expect(statements).toHaveAccessibleDescription(/Only uploads/)
  await statements.click()
  await expect(access).toContainText("Statements")
  await dialog.getByRole("button", { name: "Create token" }).click()
  const shown = page.getByRole("dialog", { name: "Save your token" })
  const code = shown.locator("code")
  const secret = (await code.textContent()) ?? ""
  expect(secret).toMatch(/^dues_/)
  // Plain text: a part of it can be selected by hand.
  await expect(code).toHaveCSS("user-select", "text")
  // A press outside does not throw away the only copy.
  await page.mouse.click(5, 5)
  await expect(shown).toBeVisible()
  await shown.getByRole("button", { name: "Done" }).click()
  // The secret is gone from the page once the dialog closes.
  await expect(page.getByText(secret)).toHaveCount(0)
  const row = page.getByRole("row").filter({ hasText: "Cursor" }).first()
  // Made with the access picked in the dialog, not the client's preset.
  await expect(row).toContainText("Statements")
  await expect(row).toContainText("Never")
  const reach = async (token: string) =>
    (
      await page.request.get("/api/v1/spending/accounts", {
        headers: { authorization: `Bearer ${token}` },
      })
    ).status()
  expect(await reach(secret)).toBe(200)
  const menu = async (item: string) => {
    await row.getByRole("button", { name: /^Options for / }).click()
    await page.getByRole("menuitem", { name: item, exact: true }).click()
  }

  // Renamed and given other access in place.
  await menu("Edit")
  const edit = page.getByRole("dialog", { name: "Edit token" })
  await edit.getByLabel("Name").fill("Cursor laptop")
  await edit.getByRole("button", { name: "Save" }).click()
  await expect(edit).toHaveCount(0)
  await expect(row).toContainText("Cursor laptop")

  // Off and on again.
  await menu("Disable")
  await expect(page.getByText("“Cursor laptop” disabled")).toBeVisible()
  await expect(row).toContainText("Disabled")
  expect(await reach(secret)).toBe(401)
  await menu("Enable")
  await expect(row).not.toContainText("Disabled")
  expect(await reach(secret)).toBe(200)

  // A new secret; the old one stops at once.
  await menu("Regenerate")
  const regenerate = page.getByRole("dialog", {
    name: "Regenerate “Cursor laptop”?",
  })
  await regenerate.getByRole("button", { name: "Regenerate" }).click()
  const again = page.getByRole("dialog", { name: "Save your token" })
  const renewed = (await again.locator("code").textContent()) ?? ""
  expect(renewed).toMatch(/^dues_/)
  expect(renewed).not.toBe(secret)
  await again.getByRole("button", { name: "Done" }).click()
  expect(await reach(secret)).toBe(401)
  expect(await reach(renewed)).toBe(200)

  await menu("Delete")
  await page
    .getByRole("alertdialog", { name: "Delete “Cursor laptop”?" })
    .getByRole("button", { name: "Delete" })
    .click()
  await expect(page.getByText("“Cursor laptop” deleted")).toBeVisible()
  expect(await reach(renewed)).toBe(401)
})

test("records a purchase priced in euros on a dollar card", async ({
  page,
}) => {
  await signIn(page)
  const origin = new URL(page.url()).origin
  await page.request.post("/api/v1/methods", {
    data: {
      label: "Travel card",
      kind: "card",
      last4: "5150",
      currency: "USD",
    },
    headers: { origin },
  })
  await page.goto("/spending")
  await page.getByRole("button", { name: "Add", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Add" })
  await dialog.getByRole("combobox").nth(1).click()
  await page.getByRole("option", { name: /Travel card ·· 5150/ }).click()
  await dialog.getByRole("combobox").nth(0).click()
  await page.getByRole("option", { name: "EUR", exact: true }).click()
  await dialog.getByLabel("Price").fill("2")
  await dialog.getByLabel("What for").fill("Milk at the corner shop")
  // Rates are off here: the owner types what the bank took.
  const charged = dialog.getByLabel("Amount charged")
  await expect(dialog.getByText("No rate for this day yet")).toBeVisible()
  await charged.fill("2,17")
  await expect(dialog.getByText("Rate: 1 EUR = 1.085 USD")).toBeVisible()
  await dialog.getByRole("button", { name: "Save" }).click()
  await expect(dialog).toBeHidden()

  // The line keeps the price; the card counts dollars.
  const line = page.getByRole("button", { name: /Milk at the corner shop/ })
  await expect(line).toContainText("$2.17")
  await expect(line).toContainText("€2")
  await page.goto("/money?tab=methods")
  const card = page.getByRole("listitem").filter({ hasText: "Travel card" })
  await expect(card).toContainText("USD")
  await expect(card).toContainText("$2.17")
})
