import { expect, test } from "@playwright/test"

import { peopleCount } from "@/lib/donors-list/format"
import { movedHiddenKey, MOVED_ITEMS } from "@/lib/home/moved"

import { admin, assertLocalStack, ensureReviewDir, loaded, main, reviewShot, sampleOrgId } from "./v2-helpers"

/**
 * Moving an established organisation from the old interface to Experience v2.
 *
 * The sample organisation starts as it would the moment before a real move: full of data, with
 * no switch rows at all. The file then switches it on the way the production move does (the four
 * keys, stamped now) and checks that every screen in the menu opens with the organisation's own
 * data, that a report saved in the old interface is still listed, that Home shows "Where things
 * moved" and not "Getting set up", and that "Got it" is remembered.
 *
 * Local stack only. It inserts one saved report ("Zz20 ...") and removes it, backdates the sample
 * organisation's created date for the run when it was seeded less than two days ago, and puts the
 * switch rows and that date back afterwards, also after a failure. A run that is killed outright
 * leaves the four switches on: run it against this worktree's own sample organisation
 * (`E2E_ORG_NAME`), as CLAUDE.md -> "Several slices at once" describes.
 */

const KEYS = ["experience_v2", "quick_log", "touchpoint_meter", "giving_pacing"] as const
const REPORT_TITLE = "Zz20 Saved before the move"
const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000

type FeatureRow = { feature_key: string; enabled: boolean; updated_by: string | null; updated_at: string }

let orgId = ""
let priorRows: FeatureRow[] = []
// True once the switch rows as they were have been read: until then afterAll must not touch them.
let captured = false
let priorCreatedAt: string | null = null
let donorCount = 0

async function must<T>(what: string, run: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await run
  if (error) throw new Error(`${what}: ${error.message}`)
  return data
}

async function removeReports() {
  await must(
    "saved_reports",
    admin.from("saved_reports").delete().eq("organization_id", orgId).eq("title", REPORT_TITLE)
  )
}

test.beforeAll(async () => {
  assertLocalStack()
  orgId = await sampleOrgId()
  ensureReviewDir()

  priorRows = ((await must(
    "org_features",
    admin.from("org_features").select("feature_key, enabled, updated_by, updated_at").eq("org_id", orgId)
  )) ?? []) as FeatureRow[]
  captured = true
  const org = (await must(
    "organizations",
    admin.from("organizations").select("created_at").eq("id", orgId).single()
  )) as { created_at: string }
  if (Date.now() - Date.parse(org.created_at) < TWO_DAYS_MS) {
    priorCreatedAt = org.created_at
    await must(
      "organizations",
      admin.from("organizations").update({ created_at: new Date(Date.now() - 300 * 24 * 60 * 60 * 1000).toISOString() }).eq("id", orgId)
    )
  }

  const donors = await admin.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
  if (donors.error) throw new Error(`donors: ${donors.error.message}`)
  donorCount = donors.count ?? 0
  expect(donorCount, "the sample organisation has people").toBeGreaterThan(1)

  const owner = (await must(
    "organization_members",
    admin.from("organization_members").select("user_id").eq("organization_id", orgId).eq("role", "owner").limit(1)
  )) as Array<{ user_id: string }>
  await removeReports()
  await must(
    "saved_reports",
    admin
      .from("saved_reports")
      .insert({
        organization_id: orgId,
        title: REPORT_TITLE,
        type: "CSV",
        query: "",
        content: "Name,Email\nZz20 Person,zz20@example.test",
        created_by_user_id: owner[0]?.user_id ?? null,
        visibility: "shared",
        filter_criteria: {},
      })
      .select("id")
      .single()
  )

  // The moment before the move: an old organisation with no switch rows.
  await must("org_features", admin.from("org_features").delete().eq("org_id", orgId))
  // The move itself: the four keys, stamped now.
  const at = new Date().toISOString()
  await must(
    "org_features",
    admin
      .from("org_features")
      .upsert(KEYS.map((feature_key) => ({ org_id: orgId, feature_key, enabled: true, updated_at: at })), {
        onConflict: "org_id,feature_key",
      })
  )
})

test.afterAll(async () => {
  if (!orgId) return
  const errors: string[] = []
  const step = async (run: () => Promise<unknown>) => {
    try {
      await run()
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e))
    }
  }
  await step(removeReports)
  if (!captured) {
    if (errors.length) throw new Error(`Cleanup left something behind:\n${errors.join("\n")}`)
    return
  }
  await step(() => must("org_features", admin.from("org_features").delete().eq("org_id", orgId)))
  // As global setup leaves it for the other suites: v2 off, every other switch as it was.
  const rows = [
    ...priorRows.filter((r) => r.feature_key !== "experience_v2").map((r) => ({ org_id: orgId, ...r })),
    { org_id: orgId, feature_key: "experience_v2", enabled: false, updated_by: null, updated_at: new Date().toISOString() },
  ]
  await step(() => must("org_features", admin.from("org_features").upsert(rows, { onConflict: "org_id,feature_key" })))
  if (priorCreatedAt) {
    await step(() =>
      must("organizations", admin.from("organizations").update({ created_at: priorCreatedAt }).eq("id", orgId))
    )
  }
  if (errors.length) throw new Error(`Cleanup left something behind:\n${errors.join("\n")}`)
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  // The frame's once-a-session sync and Scout would reach outside: answer them here.
  await page.route("**/api/sync**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }))
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
      : route.continue()
  )
})

test("Home is the new one, with Where things moved and no Getting set up", async ({ page }) => {
  await loaded(page, "/dashboard")
  await expect(page.locator("html")).toHaveAttribute("data-ui", "v2")
  await expect(page.getByTestId("home-v2")).toBeVisible()

  const panel = page.getByTestId("moved-panel")
  await expect(panel).toBeVisible()
  await expect(panel.getByRole("heading", { name: "Where things moved" })).toBeVisible()
  await expect(panel.getByTestId("moved-item")).toHaveCount(MOVED_ITEMS.length)
  await expect(panel.getByTestId("moved-item").first()).toContainText("Dashboard")
  await expect(page.getByTestId("setup-checklist")).toHaveCount(0)
  await reviewShot(page, "move-home-light-1440", true)
})

test("each line of the panel opens the place it names", async ({ page }) => {
  test.setTimeout(180_000)
  const expected: Record<string, RegExp> = {
    home: /\/dashboard$/,
    donors: /view=donor-crm/,
    map: /view=donor-map/,
    giving: /view=donations/,
    "major-gifts": /\/dashboard\/pipeline/,
    reports: /view=saved-reports/,
    connections: /\/settings\?tab=integrations/,
  }
  for (const [id, url] of Object.entries(expected)) {
    await loaded(page, "/dashboard")
    await page.getByTestId(`moved-open-${id}`).click()
    await expect(page, id).toHaveURL(url)
  }
  await loaded(page, "/dashboard")
  await page.getByTestId("moved-open-scout").click()
  await expect(page.getByPlaceholder("Tell Scout what happened, or ask anything")).toBeVisible()
  await page.keyboard.press("Escape")
  await page.getByTestId("moved-feedback").click()
  await expect(page.getByRole("dialog")).toBeVisible()
})

test("every screen in the menu opens with the organisation's own data", async ({ page }) => {
  test.setTimeout(240_000)

  await loaded(page, "/dashboard?view=donor-crm")
  await expect(page.getByTestId("donors-count")).toHaveText(peopleCount(donorCount))

  await loaded(page, "/dashboard?view=saved-reports")
  await expect(page.getByTestId("report-list-row").filter({ hasText: REPORT_TITLE })).toBeVisible()
  await reviewShot(page, "move-reports-light-1440")

  await loaded(page, "/dashboard?view=donations")
  await expect(page.getByTestId("giving-v2")).toBeVisible()
  await expect(page.getByText(/^Showing /).first()).toBeVisible()

  await loaded(page, "/dashboard?view=donor-map")
  await expect(page.getByTestId("donor-map-v2")).toBeVisible()

  await loaded(page, "/dashboard?view=tasks")
  await expect(page.getByTestId("tasks-v2")).toBeVisible()

  await loaded(page, "/dashboard/pipeline")
  await expect(page.getByTestId("major-gifts")).toBeVisible()

  await loaded(page, "/settings?tab=integrations")
  await expect(page.getByTestId("connections-v2")).toBeVisible()

  for (const path of ["/dashboard/campaigns", "/dashboard/mailings", "/dashboard/grants", "/settings", "/dashboard/donations/entry"]) {
    const response = await page.goto(path)
    expect(response?.status(), path).toBe(200)
    await expect(main(page), path).toBeVisible()
  }
})

test("Got it hides the panel and is remembered in this browser", async ({ page }) => {
  await loaded(page, "/dashboard")
  await page.getByTestId("moved-hide").click()
  await expect(page.getByTestId("moved-panel")).toHaveCount(0)
  expect(await page.evaluate((key) => window.localStorage.getItem(key), movedHiddenKey(orgId))).toBe("1")
  await loaded(page, "/dashboard")
  await expect(page.getByTestId("home-v2")).toBeVisible()
  await expect(page.getByTestId("moved-panel")).toHaveCount(0)
})

test("the panel is gone once 30 days have passed since the move", async ({ page }) => {
  const stamp = async (updatedAt: string) =>
    must(
      "org_features",
      admin.from("org_features").update({ updated_at: updatedAt }).eq("org_id", orgId).eq("feature_key", "experience_v2")
    )
  const now = new Date().toISOString()
  try {
    await stamp(new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString())
    await loaded(page, "/dashboard")
    await expect(page.getByTestId("home-v2")).toBeVisible()
    await expect(page.getByTestId("moved-panel")).toHaveCount(0)
  } finally {
    await stamp(now)
  }
})

test("dark and phone", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "dark"))
  await loaded(page, "/dashboard")
  await expect(page.getByTestId("moved-panel")).toBeVisible()
  await reviewShot(page, "move-home-dark-1440", true)
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.getByTestId("moved-panel")).toBeVisible()
  await reviewShot(page, "move-home-dark-375", true)
})
