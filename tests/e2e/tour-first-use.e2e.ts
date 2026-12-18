import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"
import { replay, ringHugs, signInSeen, writer } from "./tour-ledger"

/*
 * The walk through a ledger with nothing in it: one step on the empty
 * overview, whose button hands the person straight into their first
 * payment and lets go of focus so the form keeps it.
 */

test.describe.configure({ mode: "serial" })

const NAME = "First use"
let workspaceId: string

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signInSeen(page)
  const made = await writer(page).post<{ id: string }>("/workspaces", {
    name: NAME,
    reportingCurrency: "USD",
  })
  workspaceId = made.id
  await page.close()
})

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage()
  await signIn(page)
  await writer(page).drop(`/workspaces/${workspaceId}`)
  await page.close()
})

test("a first-use walk hands the person into their first payment", async ({
  page,
}) => {
  await signInSeen(page)
  // Into the empty ledger, through the switcher as a person would.
  await page.goto("/")
  await page.getByRole("button", { name: /^Workspace .*, switch/ }).click()
  await page.getByRole("menuitem", { name: NAME }).click()
  await expect(
    page.getByRole("button", { name: `Workspace ${NAME}, switch` })
  ).toBeVisible()

  await replay(page)
  const step = page.getByRole("dialog", {
    name: "Everything starts from a record",
  })
  await expect(step).toBeVisible()
  await expect(page).toHaveURL("/")
  // The one step there is: nothing about statements before a first payment.
  await expect(step.getByText("1/1")).toBeVisible()
  await ringHugs(page, page.locator('[data-tour="ledger-empty"]'))

  await step.getByRole("button", { name: "Add payment" }).click()
  const form = page.getByRole("dialog", { name: "New payment" })
  await expect(form).toBeVisible()
  await expect(step).toHaveCount(0)
  await expect(page).toHaveURL("/")
  await expect(page.locator("#root")).not.toHaveAttribute("aria-hidden", "true")

  // Focus belongs to the form once it is open, and stays there: the walk
  // reaches for nothing after handing over.
  await page.waitForTimeout(500)
  expect(
    await page.evaluate(
      () => !!document.activeElement?.closest('[role="dialog"]')
    )
  ).toBe(true)
  await expect(form).toBeVisible()
})
