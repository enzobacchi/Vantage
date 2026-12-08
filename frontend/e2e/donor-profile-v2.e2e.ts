import { expect, test, type Page } from "@playwright/test"

import { countWord, money } from "@/lib/donor-profile/format"
import { logTouchpoint } from "@/lib/meter/log-touchpoint"
import { setMeterCapacity } from "@/lib/meter/service"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 donor profile against the local stack. The suite inserts its own
 * donors (named "E2E Profile ..."), a second temporary organisation with one donor
 * the signed-in user cannot see, and one custom field, and removes all of it again.
 * The `experience_v2`, `touchpoint_meter` and `quick_log` switches go back to the
 * value they had before the run. The server computes "today" from the real clock
 * in the browser's time zone, so no fake browser clock is used.
 */

const PREFIX = "E2E Profile"
const VANESSA = `${PREFIX} Vanessa`
const EMPTY = `${PREFIX} Empty`
const ELSEWHERE = `${PREFIX} Elsewhere`
const OTHER_ORG = `${PREFIX} Other Organisation`
const EXTERNAL_PREFIX = "e2e-profile-"
const FIELD_KEY = "e2e_profile_field"
const OPPORTUNITY = `${PREFIX} Gift`
const OPPORTUNITY_AMOUNT = 5000
const FOLLOW_UP = `${PREFIX} send the thank-you`
const NEW_FOLLOW_UP = `${PREFIX} call back`
const CAPACITY = 100
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter", "quick_log"] as const

const thisYear = new Date().getFullYear()
const local = (d: Date) => d.toLocaleDateString("en-CA") // YYYY-MM-DD in the machine's zone

/**
 * Six calendar years ending this year; December gifts in four of them (so "Usually gives"
 * reads "In December"), every other month in one year only. This year's gift is on 1 January
 * so it is never in the future. Whole dollars: the sum is $2,000.
 */
const GIFTS: { date: string; amount: number; memo?: string }[] = [
  { date: `${thisYear - 5}-03-15`, amount: 100 },
  { date: `${thisYear - 4}-12-10`, amount: 200 },
  { date: `${thisYear - 4}-09-05`, amount: 50 },
  { date: `${thisYear - 3}-12-10`, amount: 300 },
  { date: `${thisYear - 3}-07-07`, amount: 75 },
  { date: `${thisYear - 2}-12-10`, amount: 400 },
  { date: `${thisYear - 1}-12-10`, amount: 500 },
  { date: `${thisYear - 1}-10-12`, amount: 125 },
  { date: `${thisYear}-01-01`, amount: 250, memo: "qb_sales_receipt_id:E2E-4821" },
]
const FIRST_YEAR = thisYear - 5
const GIFT_TOTAL = GIFTS.reduce((sum, g) => sum + g.amount, 0)
const TOUCHPOINTS = 3 // coffee (50) + text (10) + text (10) = 70 of CAPACITY
const FIXTURE_ROWS = GIFTS.length + TOUCHPOINTS

let orgId = ""
let otherOrgId = ""
let ownerId = ""
let ownerName = ""
const ids = { vanessa: "", empty: "", elsewhere: "" }
const priorFeatures = new Map<string, boolean | null>()

/** Removes everything under these donors (rows that hang off a donor go first). */
async function deleteDonors(donorIds: string[]) {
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
    const { error } = await admin.from(table).delete().in("donor_id", donorIds)
    if (error) throw new Error(`${table}: ${error.message}`)
  }
  const { error } = await admin.from("donors").delete().in("id", donorIds)
  if (error) throw new Error(`donors: ${error.message}`)
}

/**
 * Removes what this suite inserted, found by name (and by external id, in case the edit test
 * renamed a donor and died) so a dead earlier run is cleaned up too.
 */
async function cleanup() {
  if (!orgId) return
  const { data: orgs, error: orgsError } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (orgsError) throw new Error(`organizations: ${orgsError.message}`)
  for (const org of orgs ?? []) {
    const { data: inOrg } = await admin.from("donors").select("id").eq("org_id", org.id)
    await deleteDonors((inOrg ?? []).map((d) => d.id))
    const { error } = await admin.from("organizations").delete().eq("id", org.id)
    if (error) throw new Error(`organizations: ${error.message}`)
  }

  const byName = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  const byExternal = await admin.from("donors").select("id").eq("org_id", orgId).like("external_id", `${EXTERNAL_PREFIX}%`)
  const donorIds = [...new Set([...(byName.data ?? []), ...(byExternal.data ?? [])].map((d) => d.id))]
  await deleteDonors(donorIds)

  const { error } = await admin.from("custom_field_definitions").delete().eq("org_id", orgId).eq("key", FIELD_KEY)
  if (error) throw new Error(`custom_field_definitions: ${error.message}`)
}

async function restoreFeatures() {
  for (const key of FEATURE_KEYS) {
    const before = priorFeatures.get(key)
    if (before === undefined) continue
    if (before === null) {
      await admin.from("org_features").delete().eq("org_id", orgId).eq("feature_key", key)
    } else {
      await setFeature(orgId, key, before)
    }
  }
}

async function insertDonor(row: Record<string, unknown>, org = orgId): Promise<string> {
  const { data, error } = await admin
    .from("donors")
    .insert({ org_id: org, donor_type: "individual", ...row })
    .select("id")
    .single()
  if (error || !data) throw new Error(error?.message ?? "donor insert failed")
  return data.id
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

test.beforeAll(async () => {
  assertLocalStack()
  orgId = await sampleOrgId()
  ensureReviewDir()

  // What the switches were, so afterAll can put them back.
  const { data: rows, error: featureError } = await admin
    .from("org_features")
    .select("feature_key, enabled")
    .eq("org_id", orgId)
    .in("feature_key", [...FEATURE_KEYS])
  if (featureError) throw new Error(featureError.message)
  for (const key of FEATURE_KEYS) {
    const row = (rows ?? []).find((r) => r.feature_key === key)
    priorFeatures.set(key, row ? Boolean(row.enabled) : null)
  }

  await cleanup()
  for (const key of FEATURE_KEYS) await setFeature(orgId, key, true)

  const email = process.env.SEED_OWNER_EMAIL
  const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (usersError) throw new Error(usersError.message)
  const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
  if (!owner) throw new Error("Sample owner not found")
  ownerId = owner.id
  // The name the screen shows for the owner (getOrganizationMembers resolves it the same way).
  const meta = owner.user_metadata as Record<string, unknown> | undefined
  const resolved = (meta?.full_name as string | undefined) ?? (meta?.name as string | undefined) ?? owner.email?.split("@")[0] ?? "—"
  ownerName = String(resolved).trim() || "—"

  // A custom field, so the "Custom Fields" card exists under "More about".
  {
    const { error } = await admin
      .from("custom_field_definitions")
      .insert({ org_id: orgId, key: FIELD_KEY, label: "E2E Profile Field", field_type: "text" })
    if (error) throw new Error(`custom_field_definitions: ${error.message}`)
  }

  // Vanessa: contact details, gifts, a meter, touchpoints, notes, one open ask, one follow-up.
  ids.vanessa = await insertDonor({
    display_name: VANESSA,
    first_name: "Vanessa",
    email: "vanessa.e2e@example.com",
    phone: "555-0100",
    billing_address: "12 Orchard Lane",
    city: "Austin",
    state: "TX",
    zip: "78701",
    external_id: `${EXTERNAL_PREFIX}vanessa`,
  })
  {
    const { error } = await admin.from("donations").insert(
      GIFTS.map((g) => ({
        org_id: orgId,
        donor_id: ids.vanessa,
        amount: g.amount,
        date: g.date,
        ...(g.memo ? { memo: g.memo } : {}),
      }))
    )
    if (error) throw new Error(`donations: ${error.message}`)
  }

  // The capacity first: the meter's cycle starts then, so the touchpoints below count.
  const cap = await setMeterCapacity(admin, { orgId, donorId: ids.vanessa, userId: ownerId, capacity: CAPACITY })
  if (!cap.ok) throw new Error(cap.message)
  for (const [kind, ago, content] of [
    ["coffee", 40, `${PREFIX} coffee`],
    ["text", 20, `${PREFIX} text one`],
    ["text", 5, `${PREFIX} text two`],
  ] as const) {
    const result = await logTouchpoint(admin, {
      orgId,
      userId: ownerId,
      donorId: ids.vanessa,
      kind,
      content,
      date: daysAgo(ago),
    })
    if (!result.ok) throw new Error(result.message)
  }

  {
    const { error } = await admin.from("donor_notes").insert(
      ["one", "two", "three"].map((word, i) => ({
        donor_id: ids.vanessa,
        note: `${PREFIX} note ${word}`,
        created_at: daysAgo(10 + i),
      }))
    )
    if (error) throw new Error(`donor_notes: ${error.message}`)
  }
  {
    const { error } = await admin.from("opportunities").insert({
      organization_id: orgId,
      donor_id: ids.vanessa,
      title: OPPORTUNITY,
      amount: OPPORTUNITY_AMOUNT,
      status: "committed",
    })
    if (error) throw new Error(`opportunities: ${error.message}`)
  }
  {
    // A pending follow-up due tomorrow (stored at noon UTC, as the screen stores its own).
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const task = await logTouchpoint(admin, {
      orgId,
      userId: ownerId,
      donorId: ids.vanessa,
      type: "task",
      subject: FOLLOW_UP,
      content: "",
      date: `${local(tomorrow)}T12:00:00.000Z`,
    })
    if (!task.ok) throw new Error(task.message)
  }

  // Empty: nothing at all.
  ids.empty = await insertDonor({ display_name: EMPTY, external_id: `${EXTERNAL_PREFIX}empty` })

  // Elsewhere: a donor in an organisation the signed-in user does not belong to.
  {
    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !org) throw new Error(`organizations: ${error?.message}`)
    otherOrgId = org.id
    ids.elsewhere = await insertDonor({ display_name: ELSEWHERE, first_name: "Elsewhere" }, otherOrgId)
  }
})

test.afterAll(async () => {
  try {
    await removeProfileTeammate()
    await cleanup()
  } finally {
    await restoreFeatures()
  }
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
})

const profile = (page: Page) => page.getByTestId("profile-v2")
const timelineRows = (page: Page) => page.getByTestId("timeline").getByTestId("timeline-row")
const meterCount = (page: Page) => page.getByTestId("meter-count")

async function openProfile(page: Page, donorId: string) {
  await page.goto(`/dashboard/donors/${donorId}`)
  await expect(profile(page)).toBeVisible()
  await expect(page.getByTestId("profile-name")).toBeVisible()
}

async function withFeatureOff<T>(key: (typeof FEATURE_KEYS)[number], run: () => Promise<T>): Promise<T> {
  await setFeature(orgId, key, false)
  try {
    return await run()
  } finally {
    await setFeature(orgId, key, true)
  }
}

test.describe.configure({ mode: "serial" })

test("page and header: the name, where they live, giving since, Call, Write and one primary button", async ({ page }) => {
  await openProfile(page, ids.vanessa)
  await expect(profile(page).getByRole("heading", { level: 1 })).toHaveText(VANESSA)
  const line = page.getByTestId("profile-header-line")
  await expect(line).toContainText("Austin, TX")
  await expect(line).toContainText(`Giving since ${FIRST_YEAR}`)
  await expect(page.getByTestId("profile-call")).toBeVisible()
  await expect(page.getByTestId("profile-write")).toBeVisible()
  await expect(page.getByTestId("profile-log")).toHaveCount(1)
  await expect(page.getByTestId("profile-log")).toHaveText("Log a touchpoint")
})

test("the numbers agree: summary, meter, giving total, span, bars, usual month, open ask", async ({ page }) => {
  await openProfile(page, ids.vanessa)

  const count = `70 of ${CAPACITY}`
  await expect(meterCount(page)).toHaveText(count)
  await expect(page.getByTestId("standing-summary")).toHaveText(
    `Vanessa is one coffee or meal from ready. Three touchpoints so far have brought the meter to ${count}.`
  )
  await expect(page.getByTestId("standing-summary")).toContainText(count)

  await expect(page.getByTestId("giving-total")).toHaveText(money(GIFT_TOTAL))
  await expect(page.getByTestId("giving-span")).toHaveText(`Across six years, ${countWord(GIFTS.length)} gifts`)
  await expect(page.getByTestId("giving-bar")).toHaveCount(6)
  await expect(page.getByTestId("giving-usually")).toContainText("In December")

  await expect(
    page.getByTestId("giving").getByRole("link", { name: `${OPPORTUNITY}, ${money(OPPORTUNITY_AMOUNT)}` })
  ).toBeVisible()
})

test("timeline: eight rows, then everything; filters; no QuickBooks memo; who logged it", async ({ page }) => {
  await openProfile(page, ids.vanessa)
  await expect(timelineRows(page)).toHaveCount(8)
  await page.getByTestId("timeline-more").click()
  await expect(timelineRows(page)).toHaveCount(FIXTURE_ROWS)

  await page.getByTestId("timeline-filter-gifts").click()
  if (await page.getByTestId("timeline-more").isVisible()) await page.getByTestId("timeline-more").click()
  await expect(timelineRows(page)).toHaveCount(GIFTS.length)
  await expect(page.getByTestId("timeline").locator('[data-testid="timeline-row"][data-kind="gift"]')).toHaveCount(
    GIFTS.length
  )

  // The memo that carries the QuickBooks receipt id is never shown.
  await page.getByTestId("timeline-filter-all").click()
  await page.getByTestId("timeline-more").click()
  await expect(page.locator("body")).not.toContainText("qb_sales_receipt_id")

  await page.getByTestId("timeline-filter-touchpoints").click()
  await expect(timelineRows(page)).toHaveCount(TOUCHPOINTS)
  for (const row of await timelineRows(page).all()) {
    await expect(row.getByTestId("timeline-who")).toContainText(ownerName)
  }

  await expect(page.getByTestId("timeline-filter-asks")).toBeVisible()
})

test("Log a touchpoint: a new first row and a changed meter, without reloading", async ({ page }) => {
  await openProfile(page, ids.vanessa)
  const before = (await meterCount(page).textContent()) ?? ""
  // A mark on the page itself: it survives a quiet refresh of the data and is lost only if
  // the document is loaded again. (`framenavigated` also counts the router's own history updates.)
  await page.evaluate(() => {
    ;(window as unknown as { e2eMark?: boolean }).e2eMark = true
  })

  await page.getByTestId("profile-log").click()
  const dialog = page.getByRole("dialog", { name: "Log a touchpoint" })
  await expect(dialog.getByText(VANESSA)).toBeVisible()
  await dialog.getByRole("radio", { name: /^Text/ }).click()
  await dialog.getByLabel("Note (optional)").fill(`${PREFIX} quick log`)
  await dialog.getByRole("button", { name: "Log touchpoint" }).click()

  await expect(dialog).toBeHidden()
  await expect(timelineRows(page).first()).toContainText(`${PREFIX} quick log`)
  await expect(meterCount(page)).not.toHaveText(before)
  await expect(meterCount(page)).toHaveText(`80 of ${CAPACITY}`)
  expect(await page.evaluate(() => (window as unknown as { e2eMark?: boolean }).e2eMark === true)).toBe(true)
})

test("Record an ask: a row under Asks and a changed meter", async ({ page }) => {
  await openProfile(page, ids.vanessa)
  const before = (await meterCount(page).textContent()) ?? ""

  await page.getByTestId("standing-record-ask").click()
  const dialog = page.getByRole("dialog", { name: "Record an ask" })
  await expect(dialog.getByRole("radio", { name: "Gave in full" })).toHaveAttribute("aria-checked", "true")
  await dialog.getByLabel(/Amount asked/).fill("1000")
  await dialog.getByRole("button", { name: "Record ask" }).click()
  await expect(dialog).toBeHidden()

  await page.getByTestId("timeline-filter-asks").click()
  await expect(timelineRows(page)).toHaveCount(1)
  await expect(timelineRows(page).first()).toHaveAttribute("data-kind", "ask")
  await expect(timelineRows(page).first()).toContainText("Asked for $1,000")
  await expect(meterCount(page)).not.toHaveText(before)
  await expect(meterCount(page)).toHaveText(`0 of ${CAPACITY}`)
})

test("Change what full means: 200 is saved; an out-of-range value is refused", async ({ page }) => {
  await openProfile(page, ids.vanessa)
  const button = page.getByTestId("standing-capacity")
  await expect(button).toHaveText(`Change what full means (${CAPACITY})`)

  await button.click()
  const dialog = page.getByRole("dialog", { name: "Change what full means" })
  await dialog.getByLabel("Points for a full meter").fill("200")
  await dialog.getByRole("button", { name: "Save", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(button).toHaveText("Change what full means (200)")
  await expect(meterCount(page)).toHaveText(/of 200$/)

  await button.click()
  await dialog.getByLabel("Points for a full meter").fill("3")
  await dialog.getByRole("button", { name: "Save", exact: true }).click()
  await expect(dialog.getByRole("alert")).toHaveText("Capacity must be a whole number between 5 and 2000.")
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await expect(dialog).toBeHidden()
  await expect(button).toHaveText("Change what full means (200)")
})

test("Notes: a new note is first; with more than four, N more shows the rest", async ({ page }) => {
  await openProfile(page, ids.vanessa)
  const notes = page.getByTestId("notes")
  const items = notes.getByTestId("note-item")
  await expect(items).toHaveCount(3)

  for (const word of ["four", "five"]) {
    await page.getByTestId("notes-add").click()
    await notes.getByLabel("Note", { exact: true }).fill(`${PREFIX} note ${word}`)
    await notes.getByRole("button", { name: "Save", exact: true }).click()
    await expect(items.first()).toContainText(`${PREFIX} note ${word}`)
  }

  // Five notes, four shown.
  await expect(items).toHaveCount(4)
  const more = notes.getByTestId("notes-more")
  await expect(more).toHaveText("1 more")
  await more.click()
  await expect(items).toHaveCount(5)
  await expect(more).toHaveText("Show fewer")
})

test("Follow-ups: due tomorrow; add one; done with Undo; done again and gone", async ({ page }) => {
  test.setTimeout(120_000)
  await openProfile(page, ids.vanessa)
  const items = page.getByTestId("followup-item")
  const fixture = items.filter({ hasText: FOLLOW_UP })
  await expect(fixture).toContainText("Due tomorrow")

  await page.getByTestId("followup-add").click()
  const dialog = page.getByRole("dialog", { name: "Add a follow-up" })
  await dialog.getByLabel("What needs doing").fill(NEW_FOLLOW_UP)
  // The owner is the whole team: nobody to choose.
  await expect(dialog.getByText("Who will do it")).toHaveCount(0)
  await dialog.getByRole("button", { name: "Save", exact: true }).click()
  await expect(dialog).toBeHidden()
  const added = items.filter({ hasText: NEW_FOLLOW_UP })
  await expect(added).toHaveCount(1)
  await expect(added).toContainText("Due tomorrow")

  const resolved = page.getByTestId("followup-resolved")
  await page.getByRole("button", { name: `Mark done: ${NEW_FOLLOW_UP}` }).click()
  await expect(resolved).toContainText("Done.")
  await resolved.getByRole("button", { name: "Undo" }).click()
  await expect(resolved).toHaveCount(0)
  await expect(added).toHaveCount(1)

  // The undo window is eight seconds; after it the list is reloaded without the follow-up.
  await page.getByRole("button", { name: `Mark done: ${NEW_FOLLOW_UP}` }).click()
  await expect(resolved).toContainText("Done.")
  await expect(added).toHaveCount(0, { timeout: 12_000 })
  await expect(resolved).toHaveCount(0)
  await expect(fixture).toHaveCount(1)
})

const PROFILE_TEAMMATE_EMAIL = "e2e-profile-teammate@example.test"
const PROFILE_TEAMMATE_NAME = "E2E Profile Teammate"
const TEAM_FOLLOW_UP = `${PREFIX} visit with the teammate`

/** Removes the teammate login this file makes (its membership first; leaving clears its task owners). */
async function removeProfileTeammate() {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(error.message)
  const user = data.users.find((u) => u.email?.toLowerCase() === PROFILE_TEAMMATE_EMAIL)
  if (!user) return
  await admin.from("organization_members").delete().eq("user_id", user.id)
  await admin.from("interactions").update({ created_by: null }).eq("created_by", user.id)
  const r = await admin.auth.admin.deleteUser(user.id)
  if (r.error) throw new Error(r.error.message)
}

test("Follow-ups: with a teammate, Add a follow-up asks who will do it and the row says whose it is", async ({ page }) => {
  await removeProfileTeammate()
  try {
    const created = await admin.auth.admin.createUser({
      email: PROFILE_TEAMMATE_EMAIL,
      password: `E2E-${crypto.randomUUID()}`,
      email_confirm: true,
      user_metadata: { full_name: PROFILE_TEAMMATE_NAME },
    })
    if (created.error || !created.data.user) throw new Error(created.error?.message ?? "teammate not created")
    const mateId = created.data.user.id
    const member = await admin.from("organization_members").insert({ user_id: mateId, organization_id: orgId, role: "member" })
    if (member.error) throw new Error(`organization_members: ${member.error.message}`)

    await openProfile(page, ids.vanessa)
    await page.getByTestId("followup-add").click()
    const dialog = page.getByRole("dialog", { name: "Add a follow-up" })
    const owner = dialog.getByLabel("Who will do it")
    await expect(owner).toHaveText("Me")
    await dialog.getByLabel("What needs doing").fill(TEAM_FOLLOW_UP)
    await owner.click()
    await page.getByRole("option", { name: PROFILE_TEAMMATE_NAME, exact: true }).click()
    await expect(owner).toHaveText(PROFILE_TEAMMATE_NAME)
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog).toBeHidden()

    const added = page.getByTestId("followup-item").filter({ hasText: TEAM_FOLLOW_UP })
    await expect(added).toHaveCount(1)
    await expect(added).toContainText(`For ${PROFILE_TEAMMATE_NAME}`)

    const { data } = await admin
      .from("interactions")
      .select("assigned_to, created_by, touchpoint_type, type, status, donor_id")
      .eq("org_id", orgId)
      .eq("subject", TEAM_FOLLOW_UP)
    expect(data ?? []).toHaveLength(1)
    const row = (data ?? [])[0] as {
      assigned_to: string | null
      created_by: string | null
      touchpoint_type: string | null
      type: string
      status: string
      donor_id: string
    }
    expect(row.assigned_to).toBe(mateId)
    expect(row.donor_id).toBe(ids.vanessa)
    // Written through logTouchpoint(): the signed-in owner, with a kind.
    expect(row.created_by).toBe(ownerId)
    expect(row.touchpoint_type).not.toBeNull()
    expect([row.type, row.status]).toEqual(["task", "pending"])
  } finally {
    await removeProfileTeammate()
    await admin.from("interactions").delete().eq("org_id", orgId).eq("subject", TEAM_FOLLOW_UP)
  }
})

test("Edit contact details: a new phone shows in Reach; no first name saves nothing", async ({ page }) => {
  await openProfile(page, ids.vanessa)
  await page.getByTestId("reach-edit").click()
  const dialog = page.getByRole("dialog", { name: `Edit ${VANESSA}` })

  try {
    await dialog.getByLabel("First name (required)").fill("")
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog.getByRole("alert")).toHaveText("First name is required.")
    await expect(dialog).toBeVisible()
    const { data: unchanged } = await admin.from("donors").select("first_name, phone").eq("id", ids.vanessa).single()
    expect(unchanged).toEqual({ first_name: "Vanessa", phone: "555-0100" })

    await dialog.getByLabel("First name (required)").fill("Vanessa")
    await dialog.getByLabel("Phone").fill("555-0199")
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId("reach-card")).toContainText("555-0199")
  } finally {
    // Saving a person's name rebuilds it from first and last name; put the fixture's name back.
    await admin.from("donors").update({ display_name: VANESSA, first_name: "Vanessa", phone: "555-0100" }).eq("id", ids.vanessa)
  }
})

test("More about: tags, pledges and custom fields appear when asked for", async ({ page }) => {
  await openProfile(page, ids.vanessa)
  const region = page.getByRole("region", { name: "More about Vanessa" })
  await expect(region).toBeHidden()
  await page.getByTestId("more-about").click()
  await expect(region).toBeVisible()
  await expect(region.getByTestId("more-tags").getByText("Tags", { exact: true })).toBeVisible()
  await expect(region.getByTestId("more-pledges").getByText("Pledges", { exact: true })).toBeVisible()
  await expect(region.getByTestId("more-custom-fields").getByText("Custom Fields", { exact: true })).toBeVisible()
})

test("a donor with nothing yet shows the empty lines", async ({ page }) => {
  await openProfile(page, ids.empty)
  await expect(page.getByTestId("timeline")).toContainText("Nothing logged yet. Log a touchpoint and it shows here.")
  await expect(page.getByTestId("notes-add").locator("xpath=ancestor::section[1]")).toContainText(
    "No notes yet. Add what is worth remembering."
  )
  await expect(page.getByTestId("giving")).toContainText("No gifts have arrived yet.")
  await expect(page.getByTestId("followups")).toContainText("Nothing is waiting. Add a follow-up and it shows here.")
  await expect(page.getByTestId("standing-summary")).toContainText("meter is empty. No touchpoints have been logged yet.")
  await expect(timelineRows(page)).toHaveCount(0)
  await expect(page.getByTestId("giving-bar")).toHaveCount(0)
})

test("a donor that is not found, or belongs to another organisation, says so and shows no name", async ({ page }) => {
  for (const id of [ids.elsewhere, crypto.randomUUID()]) {
    await page.goto(`/dashboard/donors/${id}`)
    await expect(profile(page)).toContainText("We couldn't find this donor.")
    await expect(page.getByText(ELSEWHERE)).toHaveCount(0)
    await expect(page.locator("body")).not.toContainText("Elsewhere")
  }
})

test("with the meter switched off there is no meter, no Asks filter and no points", async ({ page }) => {
  await withFeatureOff("touchpoint_meter", async () => {
    await openProfile(page, ids.vanessa)
    await expect(timelineRows(page).first()).toBeVisible()
    await expect(page.getByTestId("meter-track")).toHaveCount(0)
    await expect(page.getByTestId("standing-record-ask")).toHaveCount(0)
    await expect(page.getByTestId("timeline-filter-asks")).toHaveCount(0)
    await page.getByTestId("timeline-more").click()
    await expect(timelineRows(page).filter({ hasText: /\+\d/ })).toHaveCount(0)
  })
})

test("with experience_v2 switched off the old profile is back", async ({ page }) => {
  await withFeatureOff("experience_v2", async () => {
    await page.goto(`/dashboard/donors/${ids.vanessa}`)
    await expect(page.getByText(VANESSA).first()).toBeVisible()
    await expect(page.getByTestId("profile-v2")).toHaveCount(0)
  })
})

test("at 375 wide the page does not scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await openProfile(page, ids.vanessa)
  await expect(timelineRows(page).first()).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

/* ───────── Screenshots for a human to look at (not assertions) ───────── */

/** The profile scrolls inside the app frame: make the window as tall as the content. */
async function growToContent(page: Page, width: number) {
  for (let i = 0; i < 2; i++) {
    const extra = await page.evaluate(() => {
      let most = 0
      for (const el of document.querySelectorAll("*")) most = Math.max(most, el.scrollHeight - el.clientHeight)
      return most
    })
    if (extra <= 0) break
    await page.setViewportSize({ width, height: (page.viewportSize()?.height ?? 900) + extra })
    await page.waitForTimeout(400)
  }
}

/** Collects page errors, console errors and failed requests from now on. */
function watchProblems(page: Page): string[] {
  const problems: string[] = []
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.split("\n")[0]}`))
  page.on("console", (m) => {
    // A failed request is reported below with its address, which the console line leaves out.
    if (m.type() !== "error" || m.text().startsWith("Failed to load resource")) return
    problems.push(`console.error: ${m.text().slice(0, 900)}`)
  })
  page.on("response", (r) => {
    const path = new URL(r.url()).pathname
    // The app's metadata names two favicon files that are not in `public/` (every page, not this one).
    if (r.status() >= 400 && !path.startsWith("/icon")) problems.push(`${r.status()} ${r.request().method()} ${path}`)
  })
  return problems
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots, ${scheme}`, () => {
    test.use({ colorScheme: scheme })

    test(`Vanessa's profile, ${scheme}, four widths`, async ({ page }) => {
      test.setTimeout(180_000)
      const problems = watchProblems(page)
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      for (const width of [375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        await openProfile(page, ids.vanessa)
        await expect(timelineRows(page).first()).toBeVisible()
        await page.waitForLoadState("networkidle")
        await growToContent(page, width)
        await reviewShot(page, `profile-${scheme}-${width}`, true)
      }
      // Every load above finished without a page error, a console error or a failed request.
      expect(problems).toEqual([])
    })
  })
}
