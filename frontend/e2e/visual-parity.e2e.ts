import { mkdirSync, readFileSync, writeFileSync } from "node:fs"

import { expect, test, type Page } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"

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

const PARITY_DIR = "e2e/.parity"
const CLOCK_FILE = `${PARITY_DIR}/clock.json`

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  { auth: { persistSession: false } }
)

// Fixed ids and dates, so the fixture rows render identically on every run.
const PLEDGES = [
  { id: "00000000-0000-4000-8000-0000000000a1", status: "active", frequency: "monthly", amount: 100 },
  { id: "00000000-0000-4000-8000-0000000000a2", status: "fulfilled", frequency: "annual", amount: 1200 },
  { id: "00000000-0000-4000-8000-0000000000a3", status: "overdue", frequency: "quarterly", amount: 300 },
  { id: "00000000-0000-4000-8000-0000000000a4", status: "cancelled", frequency: "one_time", amount: 500 },
]
const FIXED_AT = "2026-11-01T12:00:00Z"

// The real route asks an AI model, so its words differ on every call.
const INSIGHTS = [
  { id: "1", icon: "trending_up", headline: "Giving is up this month", detail: "Twelve more gifts than the same weeks last year." },
  { id: "2", icon: "heart", headline: "Three donors gave again", detail: "Each had been quiet for more than a year." },
  { id: "3", icon: "alert", headline: "Five donors are slipping away", detail: "No gift in eleven months." },
  { id: "4", icon: "star", headline: "A donor passed $10,000", detail: "Lifetime giving crossed a milestone this week." },
]

let donorId = ""
let fixedNow = new Date()

async function removeFixtures() {
  await admin.from("pledges").delete().in("id", PLEDGES.map((p) => p.id))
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

  const { data: org } = await admin.from("organizations").select("id").eq("name", "Sample Outreach (Local)").single()
  if (!org) throw new Error("Sample org not seeded")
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
    PLEDGES.map((p) => ({
      ...p,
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
      ["settings-integrations", () => "/settings?tab=integrations"],
      ["settings-team", () => "/settings?tab=team"],
      ["settings-billing", () => "/settings?tab=billing"],
      ["settings-audit-log", () => "/settings?tab=audit-log"],
    ]
    for (const [name, path] of screens) {
      test(name, async ({ page }) => {
        await open(page, path())
        await expect(page).toHaveScreenshot(`${scheme}-${name}.png`, { fullPage: true })
      })
    }

    test("map side panel", async ({ page }) => {
      await open(page, "/dashboard?view=donor-map")
      // Map tiles and pins come from Mapbox and are not ours to compare.
      await expect(page).toHaveScreenshot(`${scheme}-map.png`, { mask: [page.locator(".mapboxgl-map")] })
    })

    test("donor side sheet with the briefing card", async ({ page }) => {
      await open(page, "/dashboard?view=donor-crm")
      await page.getByRole("searchbox", { name: /Search donors/ }).fill("Vanessa Sorensen")
      await page.getByRole("button", { name: "Vanessa Sorensen", exact: true }).first().click()
      await expect(page.getByRole("dialog", { name: "Vanessa Sorensen" })).toBeVisible()
      await settle(page)
      await expect(page).toHaveScreenshot(`${scheme}-donor-sheet.png`)
    })

    test("chat bar and chat window", async ({ page }) => {
      await open(page, "/dashboard")
      const bar = page.getByPlaceholder("Ask Scout anything...")
      await bar.fill("Who gave last month?")
      await expect(page).toHaveScreenshot(`${scheme}-chat-bar.png`)
      await bar.fill("")
      await page.keyboard.press("ControlOrMeta+j")
      const chat = page.getByRole("dialog")
      await expect(chat).toBeVisible()
      await chat.getByRole("textbox").first().fill("Who gave last month?")
      await settle(page)
      await expect(page).toHaveScreenshot(`${scheme}-chat-window.png`)
    })
  })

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
      await expect(page).toHaveScreenshot(`${scheme}-sign-in.png`, { fullPage: true })
    })
  })
}
