import { expect, test } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"

import { loadGivingPacing } from "@/lib/pacing/service"
import { SAMPLE_ORG_NAME } from "./env"

/** Giving pacing on Home: the card's numbers equal a direct sum of the gifts table. */

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  { auth: { persistSession: false } }
)

let orgId = ""

async function setFeature(enabled: boolean) {
  await admin
    .from("org_features")
    .upsert({ org_id: orgId, feature_key: "giving_pacing", enabled }, { onConflict: "org_id,feature_key" })
}

/** Every gift in a date range, paged, added up in the test itself. */
async function sumGifts(start: string, end: string) {
  const amounts: number[] = []
  const donors = new Set<string>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("donations")
      .select("amount, donor_id")
      .eq("org_id", orgId)
      .gte("date", start)
      .lte("date", end)
      .order("id")
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    for (const r of data ?? []) {
      amounts.push(Number(r.amount) || 0)
      if (r.donor_id) donors.add(r.donor_id as string)
    }
    if (!data || data.length < 1000) break
  }
  return { total: amounts.reduce((a, b) => a + b, 0), gifts: amounts.length, donors: donors.size }
}

test.beforeAll(async () => {
  const { data: org } = await admin.from("organizations").select("id").eq("name", SAMPLE_ORG_NAME).single()
  if (!org) throw new Error("Sample org not seeded")
  orgId = org.id
})
test.afterAll(async () => {
  await admin.from("organizations").update({ fiscal_year_start_month: 1 }).eq("id", orgId)
  await setFeature(true)
})

test("database totals equal a direct sum, for a January and a July fiscal year", async () => {
  for (const startMonth of [1, 7]) {
    await admin.from("organizations").update({ fiscal_year_start_month: startMonth }).eq("id", orgId)
    const pacing = await loadGivingPacing(admin as never, orgId)

    const now = await sumGifts(pacing.thisYear.start, pacing.thisYear.end)
    expect(now.gifts).toBeGreaterThan(1000) // past the single-query row limit
    expect(pacing.metrics.raised.value).toBeCloseTo(now.total, 2)
    expect(pacing.metrics.donors.value).toBe(now.donors)
    expect(pacing.years[2].total).toBeCloseTo(now.total, 2)
    expect(pacing.years[2].gifts).toBe(now.gifts)

    const then = await sumGifts(pacing.lastYearToDate.start, pacing.lastYearToDate.end)
    expect(pacing.metrics.raised.previous).toBeCloseTo(then.total, 2)

    // The whole of last fiscal year, from the monthly rows.
    const lastStart = pacing.lastYearToDate.start
    const lastEnd = new Date(`${pacing.thisYear.start}T00:00:00Z`)
    lastEnd.setUTCDate(lastEnd.getUTCDate() - 1)
    const lastYear = await sumGifts(lastStart, lastEnd.toISOString().slice(0, 10))
    expect(pacing.years[1].total).toBeCloseTo(lastYear.total, 2)
    expect(pacing.months[11].cumulative[1]).toBeCloseTo(lastYear.total, 2)
  }
})

test("Home shows the pacing card with the year's numbers", async ({ page }) => {
  await admin.from("organizations").update({ fiscal_year_start_month: 1 }).eq("id", orgId)
  await setFeature(true)
  const pacing = await loadGivingPacing(admin as never, orgId)

  await page.goto("/dashboard")
  const card = page.locator('[data-slot="card"]').filter({ hasText: "Giving pacing" }).first()
  const raised = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(
    pacing.metrics.raised.value
  )
  await expect(card.locator('[data-metric="Raised"]')).toContainText(raised)
  for (const label of ["Donors", "Gifts per donor", "Average gift", "Median gift"]) {
    await expect(card.locator(`[data-metric="${label}"]`)).toBeVisible()
  }
  await expect(card.getByText("Running total")).toBeVisible()
  await expect(card.getByText("Month by month", { exact: false }).last()).toBeVisible()
  await expect(card.getByRole("table")).toContainText(pacing.years[2].label)
})

test("the card is absent when the feature is off", async ({ page }) => {
  await setFeature(false)
  await page.goto("/dashboard")
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
  await expect(page.locator('[data-slot="card"]').filter({ hasText: "Ready to ask" }).first()).toBeVisible()
  await expect(page.getByText("Giving pacing")).toHaveCount(0)
})
