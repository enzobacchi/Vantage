import { mkdirSync } from "node:fs"

import { expect, test, type Page } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"

/**
 * Experience v2: the new frame (sidebar, top bar, capture dialog) behind the
 * `experience_v2` switch. The switch is turned on for the sample organisation
 * for this file and off again afterwards; Scout's reply route is answered by
 * the test, so no model is called. Nothing here writes data except the switch.
 */

const DONOR = "Vanessa Sorensen"
const SENTENCE = "Coffee with someone who is not a donor, check in two weeks"
const PLACEHOLDER = "Tell Scout what happened, or ask anything"
const REVIEW_DIR = "e2e/.v2-review" // not .results: Playwright empties that folder on every run

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://unset",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  { auth: { persistSession: false } }
)
let orgId = ""

async function setFeature(key: string, enabled: boolean) {
  const { error } = await admin
    .from("org_features")
    .upsert({ org_id: orgId, feature_key: key, enabled }, { onConflict: "org_id,feature_key" })
  if (error) throw new Error(error.message)
}

test.beforeAll(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://unset"
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("Local Supabase stack only")
  const { data: org } = await admin.from("organizations").select("id").eq("name", "Sample Outreach (Local)").single()
  if (!org) throw new Error("Sample org not seeded")
  orgId = org.id
  await setFeature("experience_v2", true)
  await setFeature("quick_log", true)
  mkdirSync(REVIEW_DIR, { recursive: true })
})

test.afterAll(async () => {
  await setFeature("experience_v2", false) // quick_log stays on, as the other suites expect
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

const sidebar = (page: Page) => page.locator('[data-slot="sidebar-container"]')
const main = (page: Page) => page.getByRole("navigation", { name: "Main" })
const setup = (page: Page) => page.getByRole("navigation", { name: "Setup" })
const bar = (page: Page) => page.getByRole("button", { name: PLACEHOLDER })
const capture = (page: Page) => page.getByRole("dialog").filter({ has: page.getByPlaceholder(PLACEHOLDER) })
const scout = (page: Page) => page.getByRole("dialog", { name: "Scout, the Vantage Agent" })

/** Opens a page and waits for it to finish loading (see shell-navigation.e2e.ts for why). */
async function loaded(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState("networkidle")
}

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
    "Home", "Donors", "Map", "Tasks", "Major gifts", "Giving", "Log a gift", "Reports",
  ])
  await expect(setup(page).getByRole("link")).toHaveText(["Connections", "Settings"])
  await expect(main(page).getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page")
  for (const absent of ["Campaigns", "Grants", "Mailings"]) {
    await expect(sidebar(page).getByText(absent, { exact: true })).toHaveCount(0)
  }
  await expect(page.getByRole("button", { name: /^Search/ })).toHaveCount(0)
  await expect(page.getByPlaceholder("Ask Scout anything...")).toHaveCount(0)
})

const ITEMS: { name: string; nav: "Main" | "Setup"; path: string }[] = [
  { name: "Donors", nav: "Main", path: "/dashboard?view=donor-crm" },
  { name: "Map", nav: "Main", path: "/dashboard?view=donor-map" },
  { name: "Tasks", nav: "Main", path: "/dashboard?view=tasks" },
  { name: "Major gifts", nav: "Main", path: "/dashboard/pipeline" },
  { name: "Giving", nav: "Main", path: "/dashboard?view=donations" },
  { name: "Log a gift", nav: "Main", path: "/dashboard/donations/entry" },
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

test("a wide table scrolls inside the content column, not the page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await loaded(page, "/dashboard?view=donor-crm")
  await expect(page.getByRole("columnheader", { name: "Lifetime Amount" })).toBeVisible()
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  expect(widths[0]).toBe(widths[1])
})

test("typing a donor's name finds them and Enter opens them", async ({ page }) => {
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
  await expect(page.getByRole("dialog", { name: DONOR })).toBeVisible()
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
  await page.getByPlaceholder(PLACEHOLDER).fill(SENTENCE)
  await expect(capture(page).getByText("Searching…")).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(capture(page)).toBeVisible()
  release()
  await expect(scout(page)).toBeVisible()
  await expect(scout(page).getByText(SENTENCE)).toBeVisible()
})

test("a sentence that is not a donor goes to Scout on Enter", async ({ page }) => {
  await loaded(page, "/dashboard")
  await openCapture(page)
  await page.getByPlaceholder(PLACEHOLDER).fill(SENTENCE)
  await expect(capture(page).getByText("No donors found")).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(scout(page)).toBeVisible()
  await expect(scout(page).getByText(SENTENCE)).toBeVisible()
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
        await page.screenshot({ path: `${REVIEW_DIR}/${name}-${scheme}-1440.png` })
      }
      await loaded(page, "/dashboard")
      await openCapture(page)
      await page.getByPlaceholder(PLACEHOLDER).fill("Vanessa")
      await expect(capture(page).getByRole("option", { name: /Vanessa/ }).first()).toBeVisible()
      await page.screenshot({ path: `${REVIEW_DIR}/capture-${scheme}-1440.png` })
    })

    test(`phone ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      await page.clock.setFixedTime(new Date("2026-11-01T12:00:00Z"))
      await loaded(page, "/dashboard")
      await page.screenshot({ path: `${REVIEW_DIR}/home-${scheme}-390.png` })
    })
  })
}

/* ───────── Switch off: v1 is back ───────── */

test("with the switch off, the v1 frame is back and the page has no v2 mark", async ({ page }) => {
  await setFeature("experience_v2", false)
  await loaded(page, "/dashboard")
  await expect(page.locator('header:has([data-slot="sidebar-trigger"])').getByRole("button", { name: /Search/ })).toBeVisible()
  await expect(page.locator("html")).not.toHaveAttribute("data-ui", /.*/)
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0)
})
