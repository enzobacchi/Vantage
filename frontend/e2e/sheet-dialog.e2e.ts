import { expect, test, type Locator, type Page } from "@playwright/test"
import { admin, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * A window opened on top of a side sheet: it takes typing, a click inside it does not close the
 * sheet, Escape closes only the top layer, and the page is clickable once both are closed.
 * (Sheet and Dialog once came from two copies of Radix that each kept their own stack of
 * focus traps and layers, so the sheet stole focus from the window and could lock the page.)
 */

const NAME = "Vanessa Sorensen"

async function typeInto(page: Page, field: Locator, text: string) {
  await field.click()
  await page.keyboard.type(text)
  await expect(field).toHaveValue(text)
  await expect(field).toBeFocused()
}

/** While a window is on top, the sheet under it is hidden from screen readers; look at the element. */
const sheetUnder = (page: Page) => page.locator('[data-slot="sheet-content"][data-state="open"]')

async function pageStillClickable(page: Page, sheet: Locator) {
  await expect(sheet).toBeHidden()
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).pointerEvents)).not.toBe("none")
}

test.describe("v1 donor list", () => {
  async function openSheet(page: Page) {
    await page.goto("/dashboard?view=donor-crm")
    const donor = page.getByRole("button", { name: NAME, exact: true }).first()
    const sheet = page.getByRole("dialog", { name: NAME })
    // The list can still be loading or re-sorting when we type and click; start over until the
    // right donor's sheet is open.
    await expect(async () => {
      if (await page.getByRole("dialog").count()) {
        await page.keyboard.press("Escape")
        await expect(page.getByRole("dialog")).toHaveCount(0)
      }
      await page.waitForLoadState("networkidle")
      const search = page.getByRole("searchbox", { name: /Search donors/ })
      await search.fill("")
      await search.fill(NAME)
      await page.waitForLoadState("networkidle")
      await donor.click({ timeout: 10_000 })
      await expect(sheet).toBeVisible({ timeout: 5_000 })
    }).toPass({ timeout: 45_000 })
    return sheet
  }

  test("Log call window over the donor sheet", async ({ page }) => {
    const sheet = await openSheet(page)
    await sheet.getByRole("button", { name: "Log call" }).click()
    const win = page.getByRole("dialog", { name: "Log Activity" })
    await expect(win).toBeVisible()

    await typeInto(page, win.getByLabel("Subject (optional)"), "Sheet focus check")
    await expect(sheetUnder(page)).toBeVisible()

    await page.keyboard.press("Escape")
    await expect(win).toBeHidden()
    await expect(sheet).toBeVisible()
    await page.keyboard.press("Escape")
    await pageStillClickable(page, sheet)

    const search = page.getByRole("searchbox", { name: /Search donors/ })
    await search.click()
    await expect(search).toBeFocused()
  })

  test("search box (Cmd+K) over the donor sheet", async ({ page }) => {
    const sheet = await openSheet(page)
    await page.keyboard.press("ControlOrMeta+k")
    const input = page.getByPlaceholder("Type a command or search donors...")
    await expect(input).toBeVisible()
    await typeInto(page, input, "Sorensen")
    await expect(sheetUnder(page)).toBeVisible()

    await page.keyboard.press("Escape")
    await expect(input).toBeHidden()
    await expect(sheet).toBeVisible()
    await page.keyboard.press("Escape")
    await pageStillClickable(page, sheet)
  })
})

test.describe("v2 donor list below 1600 wide", () => {
  let orgId: string
  let before: { v2: boolean; quickLog: boolean }

  test.beforeAll(async () => {
    orgId = await sampleOrgId()
    const { data } = await admin
      .from("org_features")
      .select("feature_key, enabled")
      .eq("org_id", orgId)
      .in("feature_key", ["experience_v2", "quick_log"])
    const on = (key: string) => data?.some((r) => r.feature_key === key && r.enabled) ?? false
    before = { v2: on("experience_v2"), quickLog: on("quick_log") }
    await setFeature(orgId, "experience_v2", true)
    await setFeature(orgId, "quick_log", true)
  })
  test.afterAll(async () => {
    await setFeature(orgId, "experience_v2", before.v2)
    await setFeature(orgId, "quick_log", before.quickLog)
  })

  test("Log a touchpoint window over the preview sheet", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto("/dashboard?view=donor-crm")
    await expect(page.getByTestId("donors-count")).toBeVisible()
    await page.getByTestId("showme-input").fill(NAME)
    await page.getByTestId("donor-row").filter({ hasText: NAME }).first().getByTestId("row-name").click()
    const sheet = page.getByRole("dialog", { name: NAME })
    await expect(sheet).toBeVisible()

    await sheet.getByTestId("preview-log").click()
    const win = page.getByRole("dialog", { name: "Log a touchpoint" })
    await expect(win).toBeVisible()
    await win.getByRole("radio", { name: /Coffee or meal/ }).click()
    await expect(sheetUnder(page)).toBeVisible()
    await typeInto(page, win.getByLabel("Note (optional)"), "Sheet focus check")

    await page.keyboard.press("Escape")
    await expect(win).toBeHidden()
    await expect(sheet).toBeVisible()
    await page.keyboard.press("Escape")
    await pageStillClickable(page, sheet)

    const showMe = page.getByTestId("showme-input")
    await showMe.click()
    await expect(showMe).toBeFocused()
  })
})
