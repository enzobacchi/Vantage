import { expect, test } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"

import { incompleteLine } from "@/lib/donor-lists/words"
import { localDate } from "@/lib/home/week"
import { runFilterQuery } from "@/lib/reports/run-filter-query"
import { buildFilterCriteria, compile } from "@/lib/reports-v2/criteria"
import { ENGINE_CAP } from "@/lib/reports-v2/members"
import { DEFAULT_EXPORT_COLUMNS, type Criteria } from "@/lib/reports-v2/types"
import { SAMPLE_ORG_NAME } from "./env"
import { assertLocalStack, setFeature } from "./v2-helpers"

/**
 * The report builder's query, run directly against the local 3,000-donor
 * sample org. No browser needed: this checks rows are not cut at 1,000 and
 * that filters matching thousands of donors still work.
 */

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  { auth: { persistSession: false } }
)

async function sampleOrgId(): Promise<string> {
  const { data } = await admin.from("organizations").select("id").eq("name", SAMPLE_ORG_NAME).single()
  if (!data) throw new Error("Sample org not seeded")
  return data.id as string
}

/** Distinct donors with a gift in [from, to], paged by primary key. */
async function donorsWhoGave(orgId: string, from: string, to: string): Promise<Set<string>> {
  const ids = new Set<string>()
  let lastId = "00000000-0000-0000-0000-000000000000"
  for (;;) {
    const { data, error } = await admin
      .from("donations")
      .select("id, donor_id")
      .eq("org_id", orgId)
      .gte("date", from)
      .lte("date", to)
      .gt("id", lastId)
      .order("id")
      .limit(500)
    if (error) throw new Error(error.message)
    for (const r of data ?? []) ids.add(r.donor_id as string)
    if ((data ?? []).length < 500) return ids
    lastId = String(data![data!.length - 1].id)
  }
}

const year = new Date().getFullYear()
const from = `${year - 2}-01-01`
const to = `${year}-12-31`

test("an unfiltered report returns every donor", async () => {
  const orgId = await sampleOrgId()
  const { count } = await admin.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
  const result = await runFilterQuery({ orgId, filters: [], selectedColumns: ["display_name"] })
  expect(count).toBeGreaterThan(1000)
  expect(result.rowCount).toBe(count)
  expect(new Set(result.rows.map((r) => r.id)).size).toBe(count)
})

test("'gave between' matches every donor who gave in the range", async () => {
  const orgId = await sampleOrgId()
  const expected = await donorsWhoGave(orgId, from, to)
  expect(expected.size).toBeGreaterThan(1000)
  const result = await runFilterQuery({
    orgId,
    filters: [{ field: "donation_activity", operator: "gave_between", value: from, value2: to }],
    selectedColumns: ["display_name"],
  })
  expect(result.rowCount).toBe(expected.size)
})

test("'no gift between' excludes every donor who gave in the range", async () => {
  const orgId = await sampleOrgId()
  const gave = await donorsWhoGave(orgId, from, to)
  const { count } = await admin.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
  const result = await runFilterQuery({
    orgId,
    filters: [{ field: "donation_activity", operator: "no_gift_between", value: from, value2: to }],
    selectedColumns: ["display_name"],
  })
  expect(result.rowCount).toBe((count ?? 0) - gave.size)
  expect(result.rows.some((r) => gave.has(r.id as string))).toBe(false)
})

test("a gift-count filter counts every gift of the matching donors", async () => {
  const orgId = await sampleOrgId()
  const result = await runFilterQuery({
    orgId,
    filters: [{ field: "gift_count", operator: "gte", value: 1 }],
    selectedColumns: ["display_name"],
  })
  const { data: all } = await admin.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
  void all
  const everGave = await donorsWhoGave(orgId, "1900-01-01", "2999-12-31")
  expect(result.rowCount).toBe(everGave.size)
})

/**
 * Opt-in (`LISTS_SCALE=1`), because it adds about two thousand people to the sample organisation
 * for a minute and takes them out again: a saved list narrowed after the engine's 5,000-person
 * read states no count anywhere on Donors and says it may be incomplete. Local stack only; run it
 * on its own.
 */
test("a list narrowed late, in an organisation over 5,000 people, states no count on Donors", async ({ page }) => {
  test.skip(process.env.LISTS_SCALE !== "1", "opt-in: LISTS_SCALE=1")
  test.setTimeout(240_000)
  assertLocalStack()
  const orgId = await sampleOrgId()
  const FILLER = "Zz24s Filler"
  const TITLE = "Zz24s Gave 500 this year"

  const removeFiller = async () => {
    await admin.from("saved_reports").delete().eq("organization_id", orgId).eq("title", TITLE)
    for (;;) {
      const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).like("display_name", `${FILLER} %`).limit(200)
      if (error) throw new Error(`donors: ${error.message}`)
      const ids = (data ?? []).map((r) => r.id as string)
      if (ids.length === 0) return
      const gone = await admin.from("donors").delete().eq("org_id", orgId).in("id", ids)
      if (gone.error) throw new Error(`donors: ${gone.error.message}`)
    }
  }
  const featureBefore = await admin.from("org_features").select("enabled").eq("org_id", orgId).eq("feature_key", "experience_v2").maybeSingle()
  const wasOn = (featureBefore.data as { enabled: boolean } | null)?.enabled ?? false

  await removeFiller()
  try {
    const { count } = await admin.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
    const missing = Math.max(0, ENGINE_CAP + 1 - (count ?? 0))
    for (let at = 0; at < missing; at += 500) {
      const rows = Array.from({ length: Math.min(500, missing - at) }, (_, i) => ({
        org_id: orgId,
        donor_type: "individual",
        display_name: `${FILLER} ${at + i}`,
        first_name: FILLER,
        last_name: String(at + i),
      }))
      const { error } = await admin.from("donors").insert(rows)
      if (error) throw new Error(`donors: ${error.message}`)
    }

    const { data: owner } = await admin.from("organization_members").select("user_id").eq("organization_id", orgId).eq("role", "owner").limit(1).single()
    const { data: org } = await admin.from("organizations").select("fiscal_year_start_month").eq("id", orgId).single()
    // "Gave this year" is the engine's part; "500 or more in all" is checked afterwards, on the 5,000 people it read.
    const criteria: Criteria = { conditions: [{ kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: 500 } }] }
    const clock = { today: localDate(new Date(), "UTC"), fiscalYearStartMonth: Number(org?.fiscal_year_start_month ?? 1) || 1 }
    const { data: list, error } = await admin
      .from("saved_reports")
      .insert({
        organization_id: orgId,
        title: TITLE,
        type: "CSV",
        query: "",
        content: null,
        created_by_user_id: (owner as { user_id: string }).user_id,
        visibility: "private",
        filter_criteria: buildFilterCriteria({
          criteria,
          compiled: compile(criteria, clock),
          rowCount: 0,
          summary: "",
          visibility: "private",
          exportColumns: [...DEFAULT_EXPORT_COLUMNS],
          listColumns: ["given_this_year", "last_gift"],
        }),
      })
      .select("id")
      .single()
    if (error || !list) throw new Error(`saved_reports: ${error?.message}`)

    await setFeature(orgId, "experience_v2", true)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/dashboard?view=donor-crm")
    await expect(page.getByTestId("donors-count")).toBeVisible()
    await page.getByTestId("lists-button").click()
    await page.locator(`[data-testid="list-option"][data-list-id="${(list as { id: string }).id}"]`).click()
    await expect(page.getByTestId("list-bar")).toBeVisible()
    await expect(page.getByTestId("donor-row").first()).toBeVisible()

    // The line under the bar says why; the header and the foot of the table state no total.
    await expect(page.getByTestId("list-note")).toHaveText(incompleteLine)
    await expect(page.getByTestId("donors-count")).toHaveCount(0)
    await expect(page.getByTestId("showing-line")).toHaveText(/^Showing [\d,]+–[\d,]+$/)
    await expect(page.getByText(/on this list/)).toHaveCount(0)

    // Its file says it was made, and how many it holds stays unsaid too.
    const waiting = page.waitForEvent("download")
    await page.getByTestId("list-more").click()
    await page.getByRole("menuitem", { name: "Export this list", exact: true }).click()
    await waiting
    await expect(page.getByText("Exported this list.", { exact: true })).toBeVisible()
    await expect(page.getByText(/^Exported [\d,]+ (person|people)$/)).toHaveCount(0)
  } finally {
    await removeFiller()
    await setFeature(orgId, "experience_v2", wasOn)
  }
})
