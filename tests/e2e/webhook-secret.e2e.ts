import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import { skipTour } from "./people"

// A webhook's signing secret, shown once when the channel is added.
// Synthetic data only; the channel is removed at the end.

test("shows a webhook's signing secret once, as plain text that a press outside cannot close", async ({
  page,
}) => {
  await skipTour(page)
  await signIn(page, "/settings?section=notifications")
  await expect(page.getByRole("heading", { name: "Channels" })).toBeVisible()
  const listed = async () =>
    (
      (await (await page.request.get("/api/v1/me/notifications")).json()) as {
        channels: { id: string }[] | null
      }
    ).channels ?? []
  const before = new Set((await listed()).map((c) => c.id))
  try {
    // With no channel yet, each kind is offered as a button of its own.
    const add = page.getByRole("button", { name: "Add channel" })
    if (await add.isVisible()) {
      await add.click()
      await page
        .getByRole("dialog")
        .getByText("Webhook", { exact: true })
        .click()
    } else await page.getByRole("button", { name: /^Webhook/ }).click()
    const form = page.getByRole("dialog", { name: "Add a channel" })
    await form.getByLabel("Address").fill("https://hooks.example.com/dues")
    await form.getByRole("button", { name: "Add and send a test" }).click()

    const shown = page.getByRole("dialog", { name: "Signing secret" })
    const code = shown.locator("code")
    await expect(code).toHaveText(/^whsec_/)
    await expect(code).toHaveCSS("user-select", "text")
    // A title and one line; Copy and Done side by side, the same height.
    await expect(shown.getByRole("paragraph")).toHaveCount(1)
    const copy = shown.getByRole("button", { name: "Copy" })
    const done = shown.getByRole("button", { name: "Done" })
    expect((await copy.boundingBox())!.height).toBe(
      (await done.boundingBox())!.height
    )
    // A press outside does not throw away the only copy.
    await page.mouse.click(5, 5)
    await expect(shown).toBeVisible()
    const secret = (await code.textContent()) ?? ""
    await done.click()
    await expect(shown).toHaveCount(0)
    await expect(page.getByText(secret)).toHaveCount(0)
  } finally {
    for (const c of await listed())
      if (!before.has(c.id))
        await page.request.delete(`/api/v1/me/notifications/channels/${c.id}`)
  }
})
