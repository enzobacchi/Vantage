import { expect, test, type Locator, type Page } from "@playwright/test"

import { LOGIN_PATH, NOTIFICATION_SETTINGS_PATH } from "@/lib/app-shell"
import { barItems, menuHref, moreGroups } from "@/lib/phone/bar"
import { smsHref, telHref } from "@/lib/phone/contact-links"

import { admin, assertLocalStack, ensureReviewDir, loaded, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 on a phone (under 768px): the bottom bar and its More sheet in place of the
 * sidebar and top bar, the Call and Text buttons on a donor's profile, the pinned name column
 * in the tables, and toasts above the bar. The suite inserts three people into the sample
 * organisation (named "Zz15 ...") and removes them again, at the start of a run as well, in
 * case an earlier run died. The slice adds no read or write, so there is no second organisation.
 * `experience_v2` and `quick_log` are turned on for the file; `experience_v2` goes off again
 * afterwards and `quick_log` stays on, as the other suites expect. The "Profile updated" test
 * saves the owner's existing name back unchanged, and the log-out test answers the sign-out
 * request itself, so no real session is ended.
 */

const PREFIX = "Zz15"
const PAULA = `${PREFIX} Paula Plain`
const EDGAR = `${PREFIX} Edgar Extension`
const NORA = `${PREFIX} Nora Nophone`
const PAULA_PHONE = "(701) 555-0142"
const EDGAR_PHONE = "701-555-0142 x12"
const PLACEHOLDER = "Tell Scout what happened, or ask anything"

const PHONE = 375
const HEIGHT = 812

let orgId = ""
const ids = { paula: "", edgar: "", nora: "" }

/* ───────── Fixtures ───────── */

async function cleanup() {
  const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  if (error) throw new Error(`donors: ${error.message}`)
  const donorIds = (data ?? []).map((d) => d.id)
  if (donorIds.length === 0) return
  for (const table of [
    "meter_asks",
    "interactions",
    "donations",
    "donor_meters",
    "donor_notes",
    "opportunities",
    "pledges",
    "donor_tags",
  ] as const) {
    const { error: childError } = await admin.from(table).delete().in("donor_id", donorIds)
    if (childError) throw new Error(`${table}: ${childError.message}`)
  }
  const { error: deleteError } = await admin.from("donors").delete().in("id", donorIds)
  if (deleteError) throw new Error(`donors: ${deleteError.message}`)
}

async function insertDonor(row: Record<string, unknown>): Promise<string> {
  const { data, error } = await admin
    .from("donors")
    .insert({ org_id: orgId, donor_type: "individual", ...row })
    .select("id")
    .single()
  if (error || !data) throw new Error(error?.message ?? "donor insert failed")
  return data.id
}

test.beforeAll(async () => {
  assertLocalStack()
  orgId = await sampleOrgId()
  ensureReviewDir()
  await cleanup() // a crashed earlier run
  await setFeature(orgId, "experience_v2", true)
  await setFeature(orgId, "quick_log", true)
  ids.paula = await insertDonor({
    display_name: PAULA,
    first_name: "Paula",
    last_name: "Plain",
    phone: PAULA_PHONE,
    email: "zz15-paula@example.test",
  })
  ids.edgar = await insertDonor({ display_name: EDGAR, first_name: "Edgar", last_name: "Extension", phone: EDGAR_PHONE })
  ids.nora = await insertDonor({ display_name: NORA, first_name: "Nora", last_name: "Nophone" })
})

test.afterAll(async () => {
  await cleanup()
  await setFeature(orgId, "experience_v2", false) // quick_log stays on, as the other suites expect
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  // Scout's reply would ask a model: answer with an empty stream. Only the POST; history stays real.
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
      : route.continue()
  )
  await page.setViewportSize({ width: PHONE, height: HEIGHT })
})

/* ───────── Helpers ───────── */

const phoneBar = (page: Page) => page.locator('[data-slot="phone-bar"]')
const barItem = (page: Page, id: string) => phoneBar(page).locator(`[data-bar-item="${id}"]`)
const moreButton = (page: Page) => barItem(page, "more")
const sheet = (page: Page) => page.getByTestId("more-sheet")
const captureDialog = (page: Page) => page.getByRole("dialog").filter({ has: page.getByPlaceholder(PLACEHOLDER) })
const scrollBox = (page: Page) => page.locator('[data-slot="page-scroll"]')

/** True when the address (path and query) is exactly this. */
const atAddress = (address: string) => (url: URL) => `${url.pathname}${url.search}` === address

async function at(page: Page, width: number, path: string) {
  await page.setViewportSize({ width, height: HEIGHT })
  await loaded(page, path)
}

async function openMore(page: Page) {
  await expect(async () => {
    if (!(await sheet(page).isVisible())) await moreButton(page).click()
    await expect(sheet(page)).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

async function openCapture(page: Page) {
  await expect(async () => {
    if (!(await captureDialog(page).isVisible())) await barItem(page, "capture").click()
    await expect(captureDialog(page)).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

async function box(locator: Locator) {
  const found = await locator.boundingBox()
  if (!found) throw new Error("element has no box")
  return found
}

function must(value: string | null, what: string): string {
  if (value === null) throw new Error(`${what} gave no link`)
  return value
}

/** Exactly one bar element has `aria-current`, and it is this one with this value. */
async function expectLit(page: Page, id: string, value: "page" | "true") {
  await expect(barItem(page, id)).toHaveAttribute("aria-current", value)
  await expect(phoneBar(page).locator("[aria-current]")).toHaveCount(1)
}

async function expectNoneLit(page: Page) {
  await expect(phoneBar(page)).toBeVisible()
  await expect(phoneBar(page).locator("[aria-current]")).toHaveCount(0)
}

/** Waits for the v2 profile of one of the fixture people. */
async function openProfile(page: Page, id: string) {
  await loaded(page, `/dashboard/donors/${id}`)
  await expect(page.getByTestId("profile-v2")).toBeVisible()
}

/** Page errors and console errors from now on. "Failed to load resource" is left out as the other suites do (the response carries the address). */
function watchProblems(page: Page): string[] {
  const problems: string[] = []
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.split("\n")[0]}`))
  page.on("console", (m) => {
    if (m.type() !== "error" || m.text().startsWith("Failed to load resource")) return
    problems.push(`console.error: ${m.text().slice(0, 900)}`)
  })
  return problems
}

/* ───────── Behaviour ───────── */

test("where the bar shows: under 768px only, with its five items in order", async ({ page }) => {
  for (const width of [375, 390, 767]) {
    await at(page, width, "/dashboard")
    await expect(phoneBar(page), `${width}px`).toBeVisible()
  }
  for (const width of [768, 1024]) {
    await at(page, width, "/dashboard")
    await expect(phoneBar(page), `${width}px`).toBeHidden()
  }
  for (const path of ["/dashboard", "/settings", "/settings?tab=integrations"]) {
    await at(page, 375, path)
    await expect(phoneBar(page), path).toBeVisible()
    await expect(phoneBar(page).locator("[data-bar-item]"), path).toHaveText(["Home", "Donors", "Capture", "Giving", "More"])
  }
  // The three links are the menu's own (read from the real module, not typed twice).
  expect(barItems().map((item) => item.label)).toEqual(["Home", "Donors", "Giving"])
})

test("each item goes to its screen and is the only one lit", async ({ page }) => {
  await loaded(page, "/dashboard")
  await barItem(page, "donors").click()
  await expect(page).toHaveURL(atAddress("/dashboard?view=donor-crm"))
  await expectLit(page, "donors", "page")

  await barItem(page, "giving").click()
  await expect(page).toHaveURL(atAddress("/dashboard?view=donations"))
  await expectLit(page, "giving", "page")

  await barItem(page, "home").click()
  await expect(page).toHaveURL(atAddress("/dashboard"))
  await expectLit(page, "home", "page")

  await loaded(page, "/dashboard/pipeline")
  await expectLit(page, "more", "true")

  await loaded(page, "/dashboard?view=donor-map")
  await expectLit(page, "donors", "page")

  await openProfile(page, ids.paula)
  await expectLit(page, "donors", "page")

  await loaded(page, "/dashboard?view=settings")
  await expectNoneLit(page)
})

test("More lists what the menu gives, and each row goes where the sidebar goes", async ({ page }) => {
  test.setTimeout(240_000)
  const items = moreGroups().flat()
  await loaded(page, "/dashboard")
  await openMore(page)
  await expect(sheet(page).locator("[data-more-item]")).toHaveText(items.map((item) => item.label))
  await expect(sheet(page).getByRole("button").last()).toHaveText("Log out")
  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()

  for (const item of items) {
    await openMore(page)
    await sheet(page).locator(`[data-more-item="${item.id}"]`).click()
    await expect.soft(page, item.label).toHaveURL((url) => `${url.pathname}${url.search}`.endsWith(menuHref(item)))
    await expect.soft(sheet(page), item.label).toBeHidden()
    await expect.soft(moreButton(page), item.label).toHaveAttribute("aria-current", "true")
  }
})

test("the row for the screen you are on closes the sheet too", async ({ page }) => {
  await loaded(page, "/dashboard/pipeline")
  await openMore(page)
  const row = sheet(page).locator("[data-more-item]").filter({ hasText: "Major gifts" })
  await expect(row).toHaveAttribute("aria-current", "page")
  await row.click()
  await expect(sheet(page)).toBeHidden()
  await expect(page).toHaveURL(atAddress("/dashboard/pipeline"))
})

test("account: profile and feedback windows hand the page back; Notifications goes to its page", async ({ page }) => {
  for (const [row, name] of [
    ["My profile", "Profile Settings"],
    ["Help & feedback", "Help & Feedback"],
  ] as const) {
    await loaded(page, "/dashboard?view=donor-crm")
    await openMore(page)
    await sheet(page).getByRole("button", { name: row }).click()
    await expect(sheet(page)).toBeHidden()
    const dialog = page.getByRole("dialog", { name })
    await expect(dialog, row).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog, row).toBeHidden()

    await expect(page.locator('[data-state="open"][role="dialog"]'), row).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => document.body.style.pointerEvents), row).not.toBe("none")
    await expect(moreButton(page), row).toBeFocused()
    await barItem(page, "home").click()
    await expect(page, row).toHaveURL(atAddress("/dashboard"))
  }

  await loaded(page, "/dashboard")
  await openMore(page)
  await sheet(page).getByRole("button", { name: "Notifications" }).click()
  await expect(page).toHaveURL(atAddress(NOTIFICATION_SETTINGS_PATH))
  await expect(phoneBar(page)).toBeVisible()
  await expect(moreButton(page)).toHaveAttribute("aria-current", "true")
})

test("appearance: Dark and Light change the page and are marked as pressed", async ({ page }) => {
  // No reload in here: the init script would put the theme back to light.
  await loaded(page, "/dashboard")
  await openMore(page)
  const appearance = sheet(page).getByRole("group", { name: "Appearance" })
  await appearance.getByRole("button", { name: "Dark" }).click()
  await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/)
  await expect(appearance.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true")
  await appearance.getByRole("button", { name: "Light" }).click()
  await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/)
  await expect(appearance.getByRole("button", { name: "Light" })).toHaveAttribute("aria-pressed", "true")
})

test("Capture opens the search window, by the bar and by keyboard", async ({ page }) => {
  await loaded(page, "/dashboard")
  await openCapture(page)
  await page.keyboard.press("Escape")
  await expect(captureDialog(page)).toBeHidden()
  for (const keys of ["Control+k", "Meta+k"]) {
    await page.keyboard.press(keys)
    await expect(captureDialog(page), keys).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(captureDialog(page), keys).toBeHidden()
  }
})

test("no top bar and no drawer on a phone; the computer frame is back at 1024", async ({ page }) => {
  await loaded(page, "/dashboard")
  await expect(page.getByRole("button", { name: PLACEHOLDER })).toBeHidden()
  await expect(page.getByRole("button", { name: "Toggle Sidebar" })).toHaveCount(0)
  for (const keys of ["Control+b", "Meta+b"]) {
    await page.keyboard.press(keys)
    await expect(page.locator('[data-slot="sidebar"][data-mobile="true"]'), keys).toHaveCount(0)
  }
  await at(page, 1024, "/dashboard")
  await expect(page.getByRole("button", { name: PLACEHOLDER })).toBeVisible()
  await expect(phoneBar(page)).toBeHidden()
})

test("Scout's full page has no bar", async ({ page }) => {
  await loaded(page, "/chat")
  await expect(phoneBar(page)).toHaveCount(0)
})

test("no sideways page scroll at 320 and 375", async ({ page }) => {
  test.setTimeout(120_000)
  for (const width of [320, 375]) {
    for (const path of ["/dashboard", "/dashboard?view=donor-crm", "/dashboard/pipeline", `/dashboard/donors/${ids.paula}`]) {
      await at(page, width, path)
      await expect(scrollBox(page), `${path} at ${width}`).toHaveCount(1)
      const sizes = await page.evaluate(() => {
        const scroller = document.querySelector('[data-slot="page-scroll"]')
        return {
          pageScroll: document.documentElement.scrollWidth,
          pageInner: window.innerWidth,
          boxScroll: scroller?.scrollWidth ?? 0,
          boxClient: scroller?.clientWidth ?? 0,
        }
      })
      expect.soft(sizes.pageScroll, `${path} at ${width}: page`).toBeLessThanOrEqual(sizes.pageInner + 1)
      expect.soft(sizes.boxScroll, `${path} at ${width}: content area`).toBeLessThanOrEqual(sizes.boxClient + 1)
    }
  }
})

test("the donors table keeps the name where it is and lets the ticks slide away", async ({ page }) => {
  await loaded(page, "/dashboard?view=donor-crm")
  const table = page.getByTestId("donors-table")
  await expect(table).toBeVisible()
  const row = page.getByTestId("donor-row").first()
  await expect(row).toBeVisible()
  const nameCell = row.locator("td").nth(1)
  const tickCell = row.locator("td").nth(0)
  const nameBefore = (await box(nameCell)).x
  const tickBefore = (await box(tickCell)).x

  await table.locator("xpath=..").evaluate((el) => {
    el.scrollLeft = 200
  })
  await expect.poll(async () => (await box(tickCell)).x).toBeLessThan(tickBefore - 1)
  expect(Math.abs((await box(nameCell)).x - nameBefore)).toBeLessThanOrEqual(1)
})

test("Call and Text show only for a plain number, and only Text is phone-only", async ({ page }) => {
  const call = page.getByTestId("profile-call")
  const text = page.getByTestId("profile-text")
  const log = page.getByTestId("profile-log")

  await openProfile(page, ids.paula)
  await expect(call).toHaveAttribute("href", must(telHref(PAULA_PHONE), "telHref"))
  await expect(text).toHaveAttribute("href", must(smsHref(PAULA_PHONE), "smsHref"))
  await expect(call).toBeVisible()
  await expect(text).toBeVisible()
  await expect(log).toBeVisible()
  const callBox = await box(call)
  const textBox = await box(text)
  const logBox = await box(log)
  expect(logBox.y).toBeGreaterThan(Math.max(callBox.y, textBox.y))
  expect(logBox.width).toBeGreaterThanOrEqual(300)

  await at(page, 768, `/dashboard/donors/${ids.paula}`)
  await expect(page.getByTestId("profile-v2")).toBeVisible()
  await expect(call).toBeVisible()
  await expect(text).toBeHidden()

  for (const id of [ids.edgar, ids.nora]) {
    await at(page, PHONE, `/dashboard/donors/${id}`)
    await expect(page.getByTestId("profile-v2")).toBeVisible()
    await expect(call).toHaveCount(0)
    await expect(text).toHaveCount(0)
  }
})

test("a toast sits above the bar", async ({ page }) => {
  // This saves the signed-in owner's existing name back unchanged: it is the one way to get a
  // real success toast ("Profile updated") without adding a write of our own.
  await loaded(page, "/dashboard")
  await openMore(page)
  await sheet(page).getByRole("button", { name: "My profile" }).click()
  const dialog = page.getByRole("dialog", { name: "Profile Settings" })
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Save Changes" }).click()
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Profile updated" })
  await expect(toast).toBeVisible()
  // The toast slides in; wait for it to settle before measuring.
  await expect
    .poll(async () => {
      const toastBox = await box(toast)
      const barBox = await box(phoneBar(page))
      return toastBox.y + toastBox.height <= barBox.y + 1
    })
    .toBe(true)
})

test("keyboard only: Tab reaches More, Enter opens the sheet, Escape gives focus back", async ({ page }) => {
  await loaded(page, "/dashboard")
  await barItem(page, "giving").focus()
  await page.keyboard.press("Tab")
  await expect(moreButton(page)).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(sheet(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()
  await expect(moreButton(page)).toBeFocused()
})

// Keep this last among the behaviour tests.
test("Log out signs out and lands on the sign-in page", async ({ page }) => {
  // The browser's default sign-out is global: it would end every other session of the sample
  // owner on the server, including the one the other suites sign in with. Answer the request
  // here instead; the page still drops its own cookies and goes to the sign-in page.
  await page.route("**/auth/v1/logout**", (route) => route.fulfill({ status: 204, body: "" }))
  await loaded(page, "/dashboard")
  await openMore(page)
  await sheet(page).getByRole("button", { name: "Log out" }).click()
  await expect(page).toHaveURL((url) => url.pathname === LOGIN_PATH)
})

test("no console errors through the bar", async ({ page }) => {
  const problems = watchProblems(page)
  await loaded(page, "/dashboard")
  await openMore(page)
  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()
  await openCapture(page)
  await page.keyboard.press("Escape")
  await expect(captureDialog(page)).toBeHidden()
  await barItem(page, "donors").click()
  await expect(page).toHaveURL(atAddress("/dashboard?view=donor-crm"))
  await page.waitForLoadState("networkidle")
  await barItem(page, "giving").click()
  await expect(page).toHaveURL(atAddress("/dashboard?view=donations"))
  await page.waitForLoadState("networkidle")
  expect(problems).toEqual([])
})

test("with the switch off there is no bar and no v2 mark", async ({ page }) => {
  await setFeature(orgId, "experience_v2", false)
  try {
    for (const width of [375, 1024]) {
      await at(page, width, "/dashboard")
      await expect(phoneBar(page), `${width}px`).toHaveCount(0)
      await expect(page.locator("html"), `${width}px`).not.toHaveAttribute("data-ui", /.*/)
    }
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }
})

/* ───────── Screenshots for a human to look at (not assertions) ───────── */

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots, ${scheme}`, () => {
    test.use({ colorScheme: scheme })

    test(`phone ${scheme}`, async ({ page }) => {
      test.setTimeout(240_000)
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      await page.clock.setFixedTime(new Date("2026-11-01T12:00:00Z"))
      const name = (screen: string, width: number) => `phone-${screen}-${width}-${scheme}`

      const screens: [string, string][] = [
        ["home", "/dashboard"],
        ["donors", "/dashboard?view=donor-crm"],
        ["profile", `/dashboard/donors/${ids.paula}`],
        ["major-gifts", "/dashboard/pipeline"],
        ["settings", "/settings"],
      ]
      for (const [screen, path] of screens) {
        await at(page, 375, path)
        await reviewShot(page, name(screen, 375), true)
      }

      await at(page, 375, "/dashboard")
      await openMore(page)
      await reviewShot(page, name("more", 375), false)

      await at(page, 320, "/dashboard")
      await reviewShot(page, name("bar", 320), false)
      await page.setViewportSize({ width: 767, height: 375 })
      await loaded(page, "/dashboard")
      await reviewShot(page, name("bar", 767), false)

      for (const width of [768, 1024, 1440]) {
        await at(page, width, "/dashboard")
        await reviewShot(page, name("home", width), true)
      }
    })
  })
}
