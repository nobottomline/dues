import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import { skipTour } from "./people"

// The everyday-spending form. Runs on the shared throwaway instance and
// puts back what it changes.

type MoneyAccount = {
  id: string
  name: string
  kind: string
  archivedAt: string | null
}

const TRIES = {
  again: "",
  reopened: " in a form opened anew",
  // Its currency changed elsewhere meanwhile; the list here is old.
  currency: " in a form opened anew after its currency changed",
  // The same, and the form read the list again before the save: it shows
  // the new currency, but the amount was typed for the old one.
  refreshed: " after its currency changed and the form read it again",
  // Archived elsewhere meanwhile, and the form read its lists again: the
  // row still stands for it, not for another wallet or a new one.
  archived: " after it was archived and the form read its lists again",
}

for (const [how, named] of Object.entries(TRIES))
  test(`makes one cash wallet when a save that made it fails and is tried again${named}`, async ({
    page,
  }) => {
    // The currency changes under a form opened anew, which stands on the
    // wallet as on any account. The archived wallet stays under the form
    // that made it, on its "new wallet" row.
    const reopened = how !== "again" && how !== "archived"
    await skipTour(page)
    await signIn(page)
    const accounts = async () =>
      (
        (await (await page.request.get("/api/v1/spending/catalog")).json()) as {
          accounts: MoneyAccount[]
        }
      ).accounts
    const cash = (list: MoneyAccount[]) =>
      list.filter((a) => a.kind === "cash" && !a.archivedAt)
    // The form offers a new wallet only while there is no cash account;
    // they are archived inside the try, so they come back whatever happens.
    const before = cash(await accounts())
    const description = `Held coffee ${Date.now().toString(36)}`
    // The wallets this test made, by their answers: only those are removed.
    const answers: Promise<string>[] = []
    page.on("response", (response) => {
      if (
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/v1/spending/accounts" &&
        response.ok()
      )
        answers.push(
          response.json().then((made) => (made as { id: string }).id)
        )
    })
    const madeIds = () => Promise.all(answers)
    try {
      for (const a of before) {
        const done = await page.request.patch(
          `/api/v1/spending/accounts/${a.id}`,
          { data: { archived: true } }
        )
        expect(done.ok()).toBe(true)
      }
      // The list is read again once it is old, when the window is shown.
      if (how === "refreshed" || how === "archived") await page.clock.install()
      await page.goto("/spending")
      await page.getByRole("button", { name: "Add", exact: true }).click()
      const dialog = page.getByRole("dialog", { name: "Add" })
      // Cards may be offered first; the wallet to make is picked.
      const source = dialog.getByRole("combobox").nth(1)
      await source.click()
      await page.getByRole("option", { name: "New: Cash" }).click()
      await expect(source).toHaveText(/^New: Cash\W?$/)
      await dialog.locator("#me-amount").fill("4.50")
      await dialog.locator("#me-what").fill(description)

      // Every wallet the form asks for, not only the ones left in the list.
      let made = 0
      page.on("request", (request) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/api/v1/spending/accounts"
        )
          made++
      })
      // The wallet is made, then the entry fails once.
      let failed = false
      await page.route("**/api/v1/spending/entries", (route) => {
        if (route.request().method() !== "POST" || failed)
          return route.continue()
        failed = true
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "The workspace is busy: try again" }),
        })
      })
      const save = dialog.getByRole("button", { name: "Save" })
      await save.click()
      await expect(
        page.getByText("The server is busy. Try again in a moment.")
      ).toBeVisible()
      // The form now stands on the wallet it made, ready to try again; so
      // does one opened anew.
      if (reopened) {
        await dialog.getByRole("button", { name: "Cancel" }).click()
        await expect(dialog).toHaveCount(0)
        await page.getByRole("button", { name: "Add", exact: true }).click()
        await dialog.locator("#me-amount").fill("4.50")
        await dialog.locator("#me-what").fill(description)
      }
      await expect(source).toHaveText(/^Cash\W?$/)
      await expect(save).toBeEnabled()
      if (how === "archived") {
        const [wallet] = cash(await accounts())
        const archived = await page.request.patch(
          `/api/v1/spending/accounts/${wallet.id}`,
          { data: { archived: true } }
        )
        expect(archived.ok()).toBe(true)
        // The read that shows it archived, not one already on its way.
        const read = page.waitForResponse(
          async (response) =>
            new URL(response.url()).pathname === "/api/v1/spending/catalog" &&
            (
              (await response.json()) as {
                accounts: { id: string; archivedAt: string | null }[]
              }
            ).accounts.some((a) => a.id === wallet.id && !!a.archivedAt)
        )
        await page.clock.fastForward(31_000)
        await page.evaluate(() =>
          window.dispatchEvent(new Event("visibilitychange"))
        )
        await read
        // The answer reaches the form on a timer the page's clock runs.
        await page.clock.runFor(100)
        await expect(source).toHaveText(/^Cash\W?$/)
      }
      if (how === "currency" || how === "refreshed") {
        const [wallet] = cash(await accounts())
        const changed = await page.request.patch(
          `/api/v1/spending/accounts/${wallet.id}`,
          { data: { currency: "EUR" } }
        )
        expect(changed.ok()).toBe(true)
        if (how === "refreshed") {
          await page.clock.fastForward(31_000)
          await page.evaluate(() =>
            window.dispatchEvent(new Event("visibilitychange"))
          )
          await expect(dialog).toContainText("EUR")
        }
        // The amount was typed for the currency shown: nothing is written,
        // and the form shows the one it has now.
        await save.click()
        await expect(
          page.getByText(
            "This card or account is kept in EUR now. Check the amount and save again."
          )
        ).toBeVisible()
        await expect(dialog).toContainText("EUR")
        await expect(dialog).toBeVisible()
      }
      await save.click()
      await expect(dialog).toHaveCount(0)

      // Archived or not, the one wallet this test made.
      const ids = await madeIds()
      const wallets = (await accounts()).filter((a) => ids.includes(a.id))
      expect(wallets).toHaveLength(1)
      expect(made).toBe(1)
      // The entry went into that wallet, not to a card the form fell back to.
      const saved = (await (
        await page.request.get(
          `/api/v1/spending/operations?range=month&filter=all&q=${encodeURIComponent(description)}`
        )
      ).json()) as { items: { accountId: string | null }[] }
      expect(saved.items.map((e) => e.accountId)).toEqual([wallets[0].id])
    } finally {
      await page.unrouteAll({ behavior: "wait" })
      const entries = (await (
        await page.request.get(
          `/api/v1/spending/operations?range=month&filter=all&q=${encodeURIComponent(description)}`
        )
      )
        .json()
        .catch(() => null)) as { items?: { id: string }[] } | null
      for (const e of entries?.items ?? [])
        await page.request.delete(`/api/v1/spending/entries/${e.id}`)
      // Only the wallets this test made, not the ones it found.
      for (const id of await madeIds().catch(() => []))
        await page.request.delete(`/api/v1/spending/accounts/${id}`)
      for (const a of before)
        await page.request.patch(`/api/v1/spending/accounts/${a.id}`, {
          data: { archived: false },
        })
    }
  })

test("keeps a card chosen in the form when it is archived meanwhile", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const stamp = Date.now().toString(36)
  const name = `Errand card ${stamp}`
  const description = `Errand ${stamp}`
  const made = await page.request.post("/api/v1/methods", {
    data: { label: name, kind: "card", last4: "4821", currency: "USD" },
  })
  expect(made.ok()).toBe(true)
  const card = (await made.json()) as { id: string }
  const operations = async () =>
    (
      (await (
        await page.request.get(
          `/api/v1/spending/operations?range=month&filter=all&q=${encodeURIComponent(description)}`
        )
      ).json()) as { items: { id: string; methodId: string | null }[] }
    ).items
  try {
    // The lists are read again once they are old, when the window shows.
    await page.clock.install()
    await page.goto("/spending")
    await page.getByRole("button", { name: "Add", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Add" })
    const source = dialog.getByRole("combobox").nth(1)
    await source.click()
    await page.getByRole("option", { name: new RegExp(name) }).click()
    await expect(source).toContainText(name)
    await dialog.locator("#me-amount").fill("12")
    await dialog.locator("#me-what").fill(description)

    // Archived elsewhere, and the form reads its lists again: it stays on
    // the card the amount was typed for, not on another it fell back to.
    const archived = await page.request.patch(`/api/v1/methods/${card.id}`, {
      data: { archived: true },
    })
    expect(archived.ok()).toBe(true)
    const read = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/v1/catalog"
    )
    await page.clock.fastForward(31_000)
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange"))
    )
    await read
    // The answer reaches the form on a timer the page's clock runs.
    await page.clock.runFor(100)
    await expect(source).toContainText(name)
    await dialog.getByRole("button", { name: "Save" }).click()
    await expect(dialog).toHaveCount(0)
    expect((await operations()).map((e) => e.methodId)).toEqual([card.id])
  } finally {
    for (const e of await operations().catch(() => []))
      await page.request.delete(`/api/v1/spending/entries/${e.id}`)
    await page.request.delete(`/api/v1/methods/${card.id}`)
  }
})

test("makes one cash wallet when the answer that made it is lost and the save is tried again", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page)
  const accounts = async () =>
    (
      (await (await page.request.get("/api/v1/spending/catalog")).json()) as {
        accounts: MoneyAccount[]
      }
    ).accounts
  const cash = (list: MoneyAccount[]) =>
    list.filter((a) => a.kind === "cash" && !a.archivedAt)
  // The form offers a new wallet only while there is no cash account.
  const before = cash(await accounts())
  const known = new Set((await accounts()).map((a) => a.id))
  const description = `Lost answer ${Date.now().toString(36)}`
  try {
    for (const a of before) {
      const done = await page.request.patch(
        `/api/v1/spending/accounts/${a.id}`,
        { data: { archived: true } }
      )
      expect(done.ok()).toBe(true)
    }
    await page.goto("/spending")
    await page.getByRole("button", { name: "Add", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Add" })
    const source = dialog.getByRole("combobox").nth(1)
    await source.click()
    await page.getByRole("option", { name: "New: Cash" }).click()
    await dialog.locator("#me-amount").fill("3.20")
    await dialog.locator("#me-what").fill(description)

    // The server makes the wallet, and its answer never reaches the page;
    // nor does the list read again after the failure, the connection
    // being down by then.
    const keys: (string | undefined)[] = []
    let down = false
    await page.route("**/api/v1/spending/accounts", async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      keys.push(route.request().headers()["idempotency-key"])
      // The first repeat finds the server busy, which says nothing of the
      // first attempt.
      if (keys.length === 2)
        return route.fulfill({
          status: 503,
          json: { error: "The workspace is busy: try again" },
        })
      if (keys.length > 2) return route.continue()
      const response = await route.fetch()
      expect(response.status()).toBe(201)
      down = true
      await route.abort("connectionreset")
    })
    await page.route(
      (url) => url.pathname === "/api/v1/spending/catalog",
      (route) => (down ? route.abort("internetdisconnected") : route.continue())
    )
    const reread = page.waitForRequest(
      (request) =>
        down && new URL(request.url()).pathname === "/api/v1/spending/catalog"
    )
    const save = dialog.getByRole("button", { name: "Save" })
    await save.click()
    await expect(
      page.getByText(/^The connection to the server failed/)
    ).toBeVisible()
    await reread
    // Back online, the save is tried again, twice.
    down = false
    await expect(save).toBeEnabled()
    await save.click()
    await expect(
      page.getByText("The server is busy. Try again in a moment.")
    ).toBeVisible()
    await expect(save).toBeEnabled()
    await save.click()
    await expect(dialog).toHaveCount(0)

    const made = (await accounts()).filter((a) => !known.has(a.id))
    expect(made.map((a) => a.kind)).toEqual(["cash"])
    // Asked three times with one key, and the server answered the last
    // with the wallet it made for the first.
    expect(keys).toHaveLength(3)
    expect(keys[0]).toBeTruthy()
    expect(new Set(keys).size).toBe(1)
    const saved = (await (
      await page.request.get(
        `/api/v1/spending/operations?range=month&filter=all&q=${encodeURIComponent(description)}`
      )
    ).json()) as { items: { accountId: string | null }[] }
    expect(saved.items.map((e) => e.accountId)).toEqual([made[0].id])
  } finally {
    await page.unrouteAll({ behavior: "wait" })
    const entries = (await (
      await page.request.get(
        `/api/v1/spending/operations?range=month&filter=all&q=${encodeURIComponent(description)}`
      )
    )
      .json()
      .catch(() => null)) as { items?: { id: string }[] } | null
    for (const e of entries?.items ?? [])
      await page.request.delete(`/api/v1/spending/entries/${e.id}`)
    for (const a of await accounts())
      if (!known.has(a.id))
        await page.request.delete(`/api/v1/spending/accounts/${a.id}`)
    for (const a of before)
      await page.request.patch(`/api/v1/spending/accounts/${a.id}`, {
        data: { archived: false },
      })
  }
})
