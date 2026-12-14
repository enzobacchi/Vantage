import { mkdirSync, readFileSync, writeFileSync } from "node:fs"

import { expect, test, type Locator, type Page } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"
import { SAMPLE_ORG_NAME } from "./env"
import { setFeature } from "./v2-helpers"

/**
 * Before/after screenshots for changes that must not move a single pixel
 * (the colour clean-up, shared-shell refactors). Opt-in, from `frontend/`:
 *
 *   PARITY=1 npx playwright test visual-parity --update-snapshots   # on the commit before the change
 *   PARITY=1 npx playwright test visual-parity                      # after the change
 *
 * Snapshots live in `e2e/.parity/` (git-ignored): they only mean something on the
 * machine and database that produced them. Do not run the other suites between
 * the two runs — they add gifts and touchpoints, which would show up as differences.
 */
test.skip(!process.env.PARITY, "opt-in: set PARITY=1")
// Software painting: see `shot()`.
test.use({ launchOptions: { args: ["--disable-gpu"] } })

const PARITY_DIR = "e2e/.parity"
const CLOCK_FILE = `${PARITY_DIR}/clock.json`

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  { auth: { persistSession: false } }
)

// Fixed dates, so the fixture rows render identically on every run. The ids are fixed per
// organisation (see pledgeIds), so worktrees testing different organisations never collide.
const PLEDGES = [
  { status: "active", frequency: "monthly", amount: 100 },
  { status: "fulfilled", frequency: "annual", amount: 1200 },
  { status: "overdue", frequency: "quarterly", amount: 300 },
  { status: "cancelled", frequency: "one_time", amount: 500 },
]
/** The organisation's id with its last group replaced: 0000000000a1 to a4. */
const pledgeIds = (orgId: string) => PLEDGES.map((_, i) => `${orgId.slice(0, 24)}0000000000a${i + 1}`)
const FIXED_AT = "2026-11-01T12:00:00Z"

// The real route asks an AI model, so its words differ on every call.
const INSIGHTS = [
  { id: "1", icon: "trending_up", headline: "Giving is up this month", detail: "Twelve more gifts than the same weeks last year." },
  { id: "2", icon: "heart", headline: "Three donors gave again", detail: "Each had been quiet for more than a year." },
  { id: "3", icon: "alert", headline: "Five donors are slipping away", detail: "No gift in eleven months." },
  { id: "4", icon: "star", headline: "A donor passed $10,000", detail: "Lifetime giving crossed a milestone this week." },
]

let donorId = ""
let orgId = ""
let fixedNow = new Date()

async function removeFixtures() {
  if (orgId) await admin.from("pledges").delete().eq("org_id", orgId).in("id", pledgeIds(orgId))
  if (donorId) await admin.from("donor_meters").delete().eq("donor_id", donorId)
}

test.beforeAll(async ({}, testInfo) => {
  // This file writes fixture rows with the service role: local stack only, checked
  // here as well as in global-setup so the rule holds if this file is ever run alone.
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://unset").hostname
  if (!["127.0.0.1", "localhost"].includes(host)) throw new Error(`Local Supabase stack only, not "${host}"`)

  // One clock for both runs: relative dates ("3 days ago") must not drift between them.
  mkdirSync(PARITY_DIR, { recursive: true })
  if (testInfo.config.updateSnapshots === "all" || testInfo.config.updateSnapshots === "changed") {
    writeFileSync(CLOCK_FILE, JSON.stringify({ now: new Date().toISOString() }))
  }
  try {
    fixedNow = new Date((JSON.parse(readFileSync(CLOCK_FILE, "utf8")) as { now: string }).now)
  } catch {
    throw new Error("No baseline yet: run once with --update-snapshots on the commit before your change")
  }

  const { data: org } = await admin.from("organizations").select("id").eq("name", SAMPLE_ORG_NAME).single()
  if (!org) throw new Error("Sample org not seeded")
  orgId = org.id
  await admin.from("org_features").upsert(
    ["quick_log", "touchpoint_meter", "giving_pacing"].map((feature_key) => ({ org_id: org.id, feature_key, enabled: true })),
    { onConflict: "org_id,feature_key" }
  )
  const { data: donor } = await admin
    .from("donors")
    .select("id")
    .eq("org_id", org.id)
    .eq("display_name", "Vanessa Sorensen")
    .order("total_lifetime_value", { ascending: false })
    .limit(1)
    .single()
  if (!donor) throw new Error("Sample donor not found")
  donorId = donor.id

  await removeFixtures()
  // A full meter (ready to ask) without logging touchpoints, and a pledge in every status.
  const meter = await admin.from("donor_meters").insert({
    donor_id: donorId,
    org_id: org.id,
    capacity: 80,
    capacity_source: "manual",
    carried_points: 80,
    cycle_started_at: FIXED_AT,
  })
  if (meter.error) throw new Error(meter.error.message)
  const pledges = await admin.from("pledges").insert(
    PLEDGES.map((p, i) => ({
      ...p,
      id: pledgeIds(org.id)[i],
      org_id: org.id,
      donor_id: donorId,
      start_date: "2026-01-15",
      created_at: FIXED_AT,
      updated_at: FIXED_AT,
    }))
  )
  if (pledges.error) throw new Error(pledges.error.message)
})
test.afterAll(removeFixtures)

/**
 * Takes one screenshot and compares it with the baseline, after making Chrome
 * paint the page afresh. Without this, identical code gives a slightly different
 * picture about one load in ten: the header's buttons arrive at different moments,
 * and what Chrome painted along the way leaves a few corner pixels changed. Software
 * painting (`--disable-gpu`, below) plus a one-pixel resize and back gives the same
 * picture on every load, with or without a menu or window open.
 */
async function shot(page: Page, name: string, options: { fullPage?: boolean; mask?: Locator[] } = {}) {
  const size = page.viewportSize()
  if (!size) throw new Error("No viewport")
  const painted = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.setViewportSize({ width: size.width + 1, height: size.height + 1 })
  await painted()
  await page.setViewportSize(size)
  await painted()
  await expect(page).toHaveScreenshot(name, options)
}

async function open(page: Page, path: string) {
  await page.clock.setFixedTime(fixedNow)
  await page.route("**/api/dashboard/insights", (route) => route.fulfill({ json: { insights: INSIGHTS } }))
  await page.goto(path)
  await settle(page)
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle")
  // The Next.js dev badge is not part of the product.
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" })
  await page
    .locator('[data-slot="skeleton"]')
    .first()
    .waitFor({ state: "detached", timeout: 15_000 })
    .catch(() => {})
}

const shellHeader = (page: Page) => page.locator('header:has([data-slot="sidebar-trigger"])')
const headerAccountButton = (page: Page) =>
  shellHeader(page).getByRole("button").filter({ has: page.locator('[data-slot="avatar"]') })

async function openMenu(page: Page, trigger: Locator) {
  const menu = page.getByRole("menu")
  // A trigger can be clicked before its menu has hydrated; retry until the menu is there.
  await expect(async () => {
    if (!(await menu.isVisible())) await trigger.click()
    await expect(menu).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  return menu
}

/** Opens a window from its button; the button can be clicked before it has hydrated, so retry. */
async function openWindow(page: Page, trigger: Locator, name?: string) {
  const dialog = name ? page.getByRole("dialog", { name }) : page.getByRole("dialog")
  await expect(async () => {
    if (!(await dialog.isVisible())) await trigger.click()
    await expect(dialog).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  await settle(page)
  return dialog
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 1440, height: 900 } })
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
    })

    const screens: [name: string, path: () => string][] = [
      ["home", () => "/dashboard"],
      ["donors", () => "/dashboard?view=donor-crm"],
      ["donor-profile", () => `/dashboard/donors/${donorId}`],
      ["donations", () => "/dashboard?view=donations"],
      ["pipeline", () => "/dashboard/pipeline"],
      ["tasks", () => "/dashboard?view=tasks"],
      ["reports", () => "/dashboard?view=saved-reports"],
      ["route-planner", () => "/dashboard/routes"],
      ["settings-integrations", () => "/settings?tab=integrations"],
      ["settings-team", () => "/settings?tab=team"],
      ["settings-billing", () => "/settings?tab=billing"],
      ["settings-audit-log", () => "/settings?tab=audit-log"],
      ["settings-profile", () => "/settings"],
      ["settings-organization", () => "/settings?tab=organization"],
      ["settings-notifications", () => "/settings?tab=notifications"],
      ["settings-donation-options", () => "/settings?tab=donation-options"],
    ]
    for (const [name, path] of screens) {
      test(name, async ({ page }) => {
        await open(page, path())
        await shot(page, `${scheme}-${name}.png`, { fullPage: true })
      })
    }

    test("map side panel", async ({ page }) => {
      await open(page, "/dashboard?view=donor-map")
      // Map tiles and pins come from Mapbox and are not ours to compare.
      await shot(page, `${scheme}-map.png`, { mask: [page.locator(".mapboxgl-map")] })
    })

    test("donor side sheet with the briefing card", async ({ page }) => {
      await open(page, "/dashboard?view=donor-crm")
      await page.getByRole("searchbox", { name: /Search donors/ }).fill("Vanessa Sorensen")
      await page.getByRole("button", { name: "Vanessa Sorensen", exact: true }).first().click()
      await expect(page.getByRole("dialog", { name: "Vanessa Sorensen" })).toBeVisible()
      await settle(page)
      await shot(page, `${scheme}-donor-sheet.png`)
    })

    test("chat bar and chat window", async ({ page }) => {
      await open(page, "/dashboard")
      const bar = page.getByPlaceholder("Ask Scout anything...")
      await bar.fill("Who gave last month?")
      await shot(page, `${scheme}-chat-bar.png`)
      await bar.fill("")
      await page.keyboard.press("ControlOrMeta+j")
      const chat = page.getByRole("dialog")
      await expect(chat).toBeVisible()
      await chat.getByRole("textbox").first().fill("Who gave last month?")
      await settle(page)
      await shot(page, `${scheme}-chat-window.png`)
    })

    // The frame's own menus and windows, which none of the screens above open.
    test("sidebar account menu", async ({ page }) => {
      await open(page, "/dashboard")
      await openMenu(page, page.locator('[data-slot="sidebar-footer"]').getByRole("button"))
      await shot(page, `${scheme}-shell-sidebar-account-menu.png`)
    })

    test("header account menu, My Profile window", async ({ page }) => {
      await open(page, "/dashboard")
      const menu = await openMenu(page, headerAccountButton(page))
      await shot(page, `${scheme}-shell-header-account-menu.png`)
      await menu.getByRole("menuitem", { name: "My Profile" }).click()
      await expect(page.getByRole("dialog", { name: "Profile Settings" })).toBeVisible()
      await shot(page, `${scheme}-shell-profile-window.png`)
    })

    test("My Profile window from the sidebar", async ({ page }) => {
      await open(page, "/dashboard")
      const menu = await openMenu(page, page.locator('[data-slot="sidebar-footer"]').getByRole("button"))
      await menu.getByRole("menuitem", { name: "My Profile" }).click()
      await expect(page.getByRole("dialog", { name: "Profile Settings" })).toBeVisible()
      await shot(page, `${scheme}-shell-profile-window-from-sidebar.png`)
    })

    test("Help & Feedback window", async ({ page }) => {
      await open(page, "/dashboard")
      await shellHeader(page).getByRole("button", { name: "Feedback", exact: true }).click()
      await expect(page.getByRole("dialog", { name: "Help & Feedback" })).toBeVisible()
      await shot(page, `${scheme}-shell-feedback-window.png`)
    })

    test("search box", async ({ page }) => {
      await open(page, "/dashboard")
      await shellHeader(page).getByRole("button", { name: /Search/ }).click()
      await expect(page.getByPlaceholder("Type a command or search donors...")).toBeVisible()
      await shot(page, `${scheme}-shell-search-box.png`)
    })

    // Two windows v1 shares with v2; the v2 phone layout restyles them for v2 only.
    test("Log a touchpoint window", async ({ page }) => {
      await open(page, "/dashboard")
      await openWindow(page, shellHeader(page).getByRole("button", { name: "Log touchpoint" }), "Log a touchpoint")
      await shot(page, `${scheme}-quick-log-window.png`)
    })

    test("Record an ask window", async ({ page }) => {
      await open(page, `/dashboard/donors/${donorId}`)
      await openWindow(page, page.getByRole("button", { name: "Record ask" }))
      await shot(page, `${scheme}-record-ask-window.png`)
    })

    test("sidebar collapsed, and with both groups open", async ({ page }) => {
      await open(page, "/dashboard/pipeline")
      const sidebar = page.locator('[data-slot="sidebar-container"]')
      await sidebar.getByRole("button", { name: "Donor CRM", exact: true }).click()
      await sidebar.getByRole("button", { name: "Donations", exact: true }).click()
      await expect(sidebar.getByRole("link", { name: "Log Donation" })).toBeVisible()
      await shot(page, `${scheme}-shell-sidebar-groups-open.png`)
      await page.locator('[data-slot="sidebar-trigger"]').click()
      await expect(page.locator('[data-slot="sidebar"][data-state="collapsed"]')).toBeVisible()
      await shot(page, `${scheme}-shell-sidebar-collapsed.png`)
    })
  })

  test.describe(`${scheme} theme, phone width`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 390, height: 844 } })
    test("header, slide-out menu and its account menu", async ({ page }) => {
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      await open(page, "/dashboard/pipeline")
      await shot(page, `${scheme}-shell-phone-header.png`)
      await page.locator('[data-slot="sidebar-trigger"]').click()
      const drawer = page.locator('[data-sidebar="sidebar"][data-mobile="true"]')
      await expect(drawer).toBeVisible()
      await shot(page, `${scheme}-shell-phone-menu.png`)
      await openMenu(page, drawer.locator('[data-slot="sidebar-footer"]').getByRole("button"))
      await shot(page, `${scheme}-shell-phone-account-menu.png`)
    })
  })

  test.describe(`${scheme} theme, phone width, shared windows`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 390, height: 844 } })
    test("Record an ask and Log a touchpoint windows", async ({ page }) => {
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      await open(page, `/dashboard/donors/${donorId}`)
      const ask = await openWindow(page, page.getByRole("button", { name: "Record ask" }))
      await shot(page, `${scheme}-phone-record-ask-window.png`)
      await page.keyboard.press("Escape")
      await expect(ask).toBeHidden()
      await openWindow(page, page.getByRole("button", { name: "Log touchpoint" }).last(), "Log a touchpoint")
      await shot(page, `${scheme}-phone-quick-log-window.png`)
    })
  })

  // The v2 Donors list with no list chosen: its table reads its columns from the catalogue
  // (lib/catalogue), and with the usual columns it must be the picture it was before that.
  for (const meter of [true, false]) {
    for (const width of [1440, 375]) {
      test.describe(`${scheme} theme, v2 donors list, ${width}px, meter ${meter ? "on" : "off"}`, () => {
        test.use({ colorScheme: scheme, viewport: { width, height: 900 } })
        test.beforeAll(async () => {
          await setFeature(orgId, "experience_v2", true)
          await setFeature(orgId, "touchpoint_meter", meter)
        })
        test.afterAll(async () => {
          await setFeature(orgId, "experience_v2", false)
          await setFeature(orgId, "touchpoint_meter", true)
        })
        test("v2 donors list", async ({ page }) => {
          await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
          await open(page, "/dashboard?view=donor-crm")
          await expect(page.getByTestId("donors-count")).toBeVisible()
          await expect(page.getByTestId("donor-row")).toHaveCount(50)
          // "Given this year" arrives after the rows; wait for every figure.
          await expect(page.locator('[data-testid="row-given"] .animate-pulse')).toHaveCount(0)
          await page.evaluate(() => document.fonts.ready)
          // The v2 frame scrolls its own content area: let the page grow so the picture holds every row.
          // The Lists button is the one thing lists add with no list chosen (pages/donor-lists.md):
          // it is taken out of the picture, so a difference means something else moved.
          await page.addStyleTag({
            content:
              '[data-ui="v2"] [data-slot="sidebar-inset"]{height:auto!important}' +
              '[data-slot="page-scroll"]{overflow:visible!important}' +
              '[data-testid="lists-button"]{display:none!important}',
          })
          const name = `${scheme}-v2-donors-${width}-${meter ? "meter" : "no-meter"}`
          await shot(page, `${name}.png`, { fullPage: true })
          if (width < 768) {
            // The table scrolls sideways in its own box on a phone: photograph its far end too.
            await page.getByTestId("donors-table").evaluate((table) => {
              const box = table.parentElement
              if (box) box.scrollLeft = box.scrollWidth
            })
            await shot(page, `${name}-scrolled.png`, { fullPage: true })
          }
        })
      })
    }
  }

  test.describe(`${scheme} theme, signed out`, () => {
    test.use({
      colorScheme: scheme,
      viewport: { width: 1440, height: 900 },
      storageState: { cookies: [], origins: [] },
    })
    test("sign-in", async ({ page }) => {
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      await page.goto("/login")
      await settle(page)
      await shot(page, `${scheme}-sign-in.png`, { fullPage: true })
    })
  })
}
