import { expect, test, type Page } from "@playwright/test"

import { ensureReviewDir, loaded, main, reviewShot, sampleOrgId, setFeature, setup, sidebar } from "./v2-helpers"

/**
 * Experience v2: the new frame (sidebar, top bar, capture dialog) behind the
 * `experience_v2` switch. The switch is turned on for the sample organisation
 * for this file and off again afterwards; Scout's reply route is answered by
 * the test, so no model is called. Nothing here writes data except the switch.
 */

const DONOR = "Vanessa Sorensen"
const QUESTION = "Who gave for the first time this month?"
const PLACEHOLDER = "Tell Scout what happened, or ask anything"

let orgId = ""

test.beforeAll(async () => {
  orgId = await sampleOrgId()
  await setFeature(orgId, "experience_v2", true)
  await setFeature(orgId, "quick_log", true)
  ensureReviewDir()
})

test.afterAll(async () => {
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
})

const bar = (page: Page) => page.getByRole("button", { name: PLACEHOLDER })
const capture = (page: Page) => page.getByRole("dialog").filter({ has: page.getByPlaceholder(PLACEHOLDER) })
const scout = (page: Page) => page.getByRole("complementary", { name: "Scout" })

async function openCapture(page: Page) {
  await expect(async () => {
    if (!(await capture(page).isVisible())) await bar(page).click()
    await expect(capture(page)).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

test("the frame: v2 scope, menu in order, Home current, nothing from v1", async ({ page }) => {
  await loaded(page, "/dashboard")
  await expect(page.locator("html")).toHaveAttribute("data-ui", "v2")
  await expect(main(page).getByRole("link")).toHaveText([
    "Home", "Donors", "Tasks", "Major gifts", "Giving", "Log a gift", "Grants", "Campaigns", "Mailings", "Reports",
  ])
  await expect(setup(page).getByRole("link")).toHaveText(["Connections", "Settings"])
  await expect(main(page).getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page")
  await expect(page.getByRole("button", { name: /^Search/ })).toHaveCount(0)
  await expect(page.getByPlaceholder("Ask Scout anything...")).toHaveCount(0)
})

const ITEMS: { name: string; nav: "Main" | "Setup"; path: string }[] = [
  { name: "Donors", nav: "Main", path: "/dashboard?view=donor-crm" },
  { name: "Tasks", nav: "Main", path: "/dashboard?view=tasks" },
  { name: "Major gifts", nav: "Main", path: "/dashboard/pipeline" },
  { name: "Giving", nav: "Main", path: "/dashboard?view=donations" },
  { name: "Log a gift", nav: "Main", path: "/dashboard/donations/entry" },
  { name: "Grants", nav: "Main", path: "/dashboard/grants" },
  { name: "Campaigns", nav: "Main", path: "/dashboard/campaigns" },
  { name: "Mailings", nav: "Main", path: "/dashboard/mailings" },
  { name: "Reports", nav: "Main", path: "/dashboard?view=saved-reports" },
  { name: "Connections", nav: "Setup", path: "/settings?tab=integrations" },
  { name: "Settings", nav: "Setup", path: "/settings" },
  { name: "Home", nav: "Main", path: "/dashboard" },
]

test("each menu item goes to its screen and is the only one current", async ({ page }) => {
  test.setTimeout(180_000)
  await loaded(page, "/dashboard")
  for (const { name, nav, path } of ITEMS) {
    await page.getByRole("navigation", { name: nav }).getByRole("link", { name, exact: true }).click()
    await expect.soft(page, name).toHaveURL(path)
    await expect.soft(sidebar(page).locator('[aria-current="page"]'), name).toHaveCount(1)
    await expect
      .soft(page.getByRole("navigation", { name: nav }).getByRole("link", { name, exact: true }), name)
      .toHaveAttribute("aria-current", "page")
  }
})

test("the capture bar is on every screen and opens the dialog by click and by keyboard", async ({ page }) => {
  for (const path of ["/dashboard", "/dashboard/pipeline", "/settings"]) {
    await loaded(page, path)
    await expect(bar(page), path).toBeVisible()
  }
  await loaded(page, "/dashboard")
  await bar(page).click()
  await expect(capture(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(capture(page)).toBeHidden()
  await page.keyboard.press("ControlOrMeta+k")
  await expect(capture(page)).toBeVisible()
  await expect(page.getByPlaceholder(PLACEHOLDER)).toBeFocused()
})

// A v1 screen inside the v2 frame (Giving), and the v2 donors list.
for (const [path, header] of [
  ["/dashboard?view=donations", "Campaign"],
  ["/dashboard?view=donor-crm", "Where they stand"],
] as const) {
  test(`a wide table scrolls inside the content column, not the page: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, path)
    await expect(page.getByRole("columnheader", { name: header })).toBeVisible()
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    expect(widths[0]).toBe(widths[1])
  })
}

test("typing a donor's name finds them and Enter opens their profile", async ({ page }) => {
  await loaded(page, "/dashboard")
  await openCapture(page)
  await page.getByPlaceholder(PLACEHOLDER).fill(DONOR)
  // Inside the Donors group: "Ask Scout: “Vanessa Sorensen”" carries the name too, and Enter is
  // held until the lookup has answered.
  const firstDonor = capture(page)
    .getByRole("group", { name: "Donors" })
    .getByRole("option", { name: new RegExp(DONOR) })
    .first()
  await expect(firstDonor).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/dashboard\/donors\/[0-9a-f-]{36}$/)
  await expect(page.getByTestId("profile-v2").getByRole("heading", { level: 1 })).toHaveText(DONOR)
})

test("Enter pressed before the lookup answers is kept, and sends the sentence to Scout when it does", async ({ page }) => {
  await loaded(page, "/dashboard")
  await openCapture(page)
  // Hold the lookup back, so Enter is pressed while it is still on its way.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route("**/dashboard", async (route) => {
    if (route.request().method() === "POST") await held
    await route.continue()
  })
  await page.getByPlaceholder(PLACEHOLDER).fill(QUESTION)
  await expect(capture(page).getByText("Searching…")).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(capture(page)).toBeVisible()
  release()
  // A question is answered in the capture window; "Keep talking" carries it into Scout's panel.
  await expect(page.getByTestId("quick-answer")).toBeVisible()
  await page.getByTestId("quick-keep-talking").click()
  await expect(scout(page)).toBeVisible()
  await expect(scout(page).getByText(QUESTION)).toBeVisible()
})

test("a question that is not a donor goes to Scout on Enter", async ({ page }) => {
  await loaded(page, "/dashboard")
  await openCapture(page)
  await page.getByPlaceholder(PLACEHOLDER).fill(QUESTION)
  await expect(capture(page).getByText("No donors found")).toBeVisible()
  await page.keyboard.press("Enter")
  // A question is answered in the capture window; "Keep talking" carries it into Scout's panel.
  await expect(page.getByTestId("quick-answer")).toBeVisible()
  await page.getByTestId("quick-keep-talking").click()
  await expect(scout(page)).toBeVisible()
  await expect(scout(page).getByText(QUESTION)).toBeVisible()
})

test("Log a touchpoint in the dialog opens the quick log", async ({ page }) => {
  await loaded(page, "/dashboard")
  await openCapture(page)
  await capture(page).getByRole("option", { name: "Log a touchpoint" }).click()
  await expect(page.getByRole("dialog", { name: "Log a touchpoint" })).toBeVisible()
})

/* ───────── Screenshots for a human to look at (not assertions) ───────── */

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots, ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 1440, height: 900 } })

    test(`desktop ${scheme}`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      await page.clock.setFixedTime(new Date("2026-11-01T12:00:00Z"))
      const shots: [string, string][] = [
        ["home", "/dashboard"],
        ["donors", "/dashboard?view=donor-crm"],
        ["settings", "/settings"],
      ]
      for (const [name, path] of shots) {
        await loaded(page, path)
        await reviewShot(page, `${name}-${scheme}-1440`)
      }
      await loaded(page, "/dashboard")
      await openCapture(page)
      await page.getByPlaceholder(PLACEHOLDER).fill("Vanessa")
      await expect(capture(page).getByRole("option", { name: /Vanessa/ }).first()).toBeVisible()
      await reviewShot(page, `capture-${scheme}-1440`)
    })

    test(`phone ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      await page.clock.setFixedTime(new Date("2026-11-01T12:00:00Z"))
      await loaded(page, "/dashboard")
      await reviewShot(page, `home-${scheme}-390`)
    })
  })
}

/* ───────── Switch off: v1 is back ───────── */

test("with the switch off, the v1 frame is back and the page has no v2 mark", async ({ page }) => {
  await setFeature(orgId, "experience_v2", false)
  await loaded(page, "/dashboard")
  await expect(page.locator('header:has([data-slot="sidebar-trigger"])').getByRole("button", { name: /Search/ })).toBeVisible()
  await expect(page.locator("html")).not.toHaveAttribute("data-ui", /.*/)
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0)
})
