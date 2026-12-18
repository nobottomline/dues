import { expect, test } from "@playwright/test"
import { signIn } from "./owner-session"

// Settings → About: the running version, the licence and where the source
// is (AGPL section 13), and the third-party notices the build wrote.

test("names the version and links the source and the notices", async ({
  page,
}) => {
  await signIn(page, "/settings?section=about")
  const about = (await (await page.request.get("/api/build")).json()) as {
    build: string
    version: string
    source: string
  }
  expect(about.version).toMatch(/^\d+\.\d+\.\d+/)
  expect(about.source).toBe("https://github.com/nobottomline/dues")

  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { name: "About" })).toBeVisible()
  await expect(main.getByText(about.version, { exact: true })).toBeVisible()
  await expect(main.getByText(about.build, { exact: true })).toBeVisible()
  await expect(main.getByRole("link", { name: "AGPL-3.0" })).toHaveAttribute(
    "href",
    "https://www.gnu.org/licenses/agpl-3.0.html"
  )
  const source = main.getByRole("link", {
    name: "github.com/nobottomline/dues",
  })
  await expect(source).toHaveAttribute("href", about.source)
  await expect(source).toHaveAttribute("target", "_blank")

  const notices = main.getByRole("link", { name: "View licenses" })
  const href = await notices.getAttribute("href")
  const response = await page.request.get(href!)
  expect(response.ok()).toBe(true)
  expect(response.headers()["content-type"]).toMatch(/^text\/plain/)
  const text = await response.text()
  expect(text).toContain("Web app")
  expect(text).toMatch(/^react \d/m)
  expect(text).toContain("GeoNames")
  await expect(main.getByText(/GeoNames \(CC BY 4\.0\)/)).toBeVisible()
})

test("is in the settings list on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, "/settings")
  await page.getByRole("button", { name: /^About/ }).click()
  await expect(page).toHaveURL(/section=about/)
  await expect(
    page.getByRole("link", { name: "github.com/nobottomline/dues" })
  ).toBeVisible()
})
