import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"

// The renewal calendar from the settings page to what a calendar app
// downloads. Runs after flows.e2e.ts (files run in name order), on the
// same throwaway instance. Synthetic data only.

test("makes a calendar link, shows it once and turns it off", async ({
  page,
}) => {
  await signIn(page, "/settings?section=notifications")
  await expect(page.getByRole("heading", { name: "Channels" })).toBeVisible()
  const section = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Calendar" }),
  })
  // A loopback address: cloud calendars cannot reach it, and it says so.
  await expect(section).toContainText("cannot reach 127.0.0.1")
  // One row per workspace (flows.e2e.ts made a second one).
  const row = section.getByRole("listitem").filter({ hasText: "E2E" })
  await row.getByRole("button", { name: "Create link" }).click()
  const address = row.locator("code")
  const url = (await address.textContent()) ?? ""
  expect(url).toMatch(
    /^http:\/\/127\.0\.0\.1:\d+\/api\/public\/calendar\/dcal_/
  )
  // Shown once, so whole and as plain text: a part of it can be selected
  // by hand, and the one Copy is the labelled button beside the apps.
  await expect(address).toHaveCSS("user-select", "text")
  await expect(row.getByRole("button", { name: /^Copy/ })).toHaveCount(1)
  await expect(row.getByRole("button", { name: "Copy link" })).toBeVisible()

  // Apple subscribes by webcal://; the cloud apps are off for this address.
  await expect(
    row.getByRole("button", { name: "Apple Calendar" })
  ).toHaveAttribute("href", url.replace(/^http:/, "webcal:"))
  await expect(
    row.getByRole("button", { name: "Google Calendar" })
  ).toBeDisabled()

  const feed = await page.request.get(url)
  expect(feed.status()).toBe(200)
  expect(feed.headers()["content-type"]).toBe("text/calendar; charset=utf-8")
  expect(await feed.text()).toMatch(/^BEGIN:VCALENDAR\r\n/)

  // Once closed, the address is gone from the page for good.
  await row.getByRole("button", { name: "Done" }).click()
  await expect(page.getByText(url)).toHaveCount(0)

  await row.getByRole("button", { name: "Calendar link options" }).click()
  await page.getByRole("menuitem", { name: "Turn off" }).click()
  await page
    .getByRole("alertdialog", { name: "Turn the calendar link off?" })
    .getByRole("button", { name: "Turn off" })
    .click()
  await expect(page.getByText("Calendar link turned off")).toBeVisible()
  await expect(row.getByRole("button", { name: "Create link" })).toBeVisible()
  expect((await page.request.get(url)).status()).toBe(404)
})
