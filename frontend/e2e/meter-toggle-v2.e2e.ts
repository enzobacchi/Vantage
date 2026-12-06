import { expect, test, type Locator, type Page } from "@playwright/test"

import { logTouchpoint, loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { pointsForKind } from "@/lib/meter/rules"
import { listReadyToAsk, setMeterCapacity } from "@/lib/meter/service"
import { people } from "@/lib/meter-toggle/rules"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 slice 17, "choose who has a meter", against the local stack.
 *
 * The suite inserts its own people into the sample organisation, named "Zz17 ...",
 * and a temporary second organisation ("Zz17 Other org") for the scoping test. All
 * of it is removed afterwards, also after a failure; a crashed earlier run is
 * cleaned up at the start. Also put back afterwards: the organisation's
 * `org_meter_settings` row (none at the start = "everyone"), the `tracked` columns
 * of any other donor's meter that moving to "Only people we switch on" changed
 * (meter rows it created for them are deleted), the signed-in owner's role, the
 * `meter.*` audit rows written during the run, and `experience_v2`,
 * `touchpoint_meter` and `quick_log` as they were (with `experience_v2` off, as
 * every other suite expects).
 *
 * People (sample organisation):
 *   ready   no meter row, one coffee: full on the suggested capacity (no gifts, so 20).
 *           Already being worked, so it keeps a meter when the organisation moves to
 *           "Only people we switch on"; then switched off from its profile.
 *   pause   capacity 100 set by hand, one text. Switched off, a meeting logged while
 *           off, switched on again: the fill is text + meeting.
 *   listA,  nothing logged, no meter row: "No meter" on the donors list in "chosen",
 *   listB   switched on and off again with the bulk bar.
 */

const PREFIX = "Zz17"
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter", "quick_log"] as const
const SUITE_STARTED = new Date(Date.now() - 60_000).toISOString()
const MG_URL = "/dashboard/pipeline"
const LIST_URL = "/dashboard?view=donor-crm"
const OTHER_ORG = `${PREFIX} Other org`

type Key = "ready" | "pause" | "listA" | "listB"
const PEOPLE: Record<Key, { name: string; first: string; last: string }> = {
  ready: { name: `${PREFIX} Rhea Ready`, first: "Rhea", last: "Ready" },
  pause: { name: `${PREFIX} Paula Pause`, first: "Paula", last: "Pause" },
  listA: { name: `${PREFIX} Lara List`, first: "Lara", last: "List" },
  listB: { name: `${PREFIX} Lenny List`, first: "Lenny", last: "List" },
}
const KEYS = Object.keys(PEOPLE) as Key[]
const PAUSE_CAPACITY = 100

let orgId = ""
let ownerId = ""
let priorRole = ""
let TEXT_POINTS = 0
let MEETING_POINTS = 0
let COFFEE_POINTS = 0
const ids: Partial<Record<Key, string>> = {}
const created = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()
const other = { orgId: "", donorId: "" }

type MeterRowSnap = { donor_id: string; tracked: boolean | null; tracked_changed_at: string | null; tracked_by: string | null }
/** The organisation's meter rows before the run (other people's), to put `tracked` back afterwards. */
const priorMeterRows = new Map<string, MeterRowSnap>()

const idOf = (key: Key): string => {
  const id = ids[key]
  if (!id) throw new Error(`Fixture ${key} was not created`)
  return id
}

/* ───────── Data helpers ───────── */

async function deleteDonors(donorIds: string[]) {
  assertLocalStack()
  if (donorIds.length === 0) return
  for (let i = 0; i < donorIds.length; i += 100) {
    const chunk = donorIds.slice(i, i + 100)
    for (const table of ["meter_asks", "interactions", "donations", "donor_meters", "donor_notes", "opportunities", "pledges", "donor_tags"] as const) {
      const { error } = await admin.from(table).delete().in("donor_id", chunk)
      if (error) throw new Error(`${table}: ${error.message}`)
    }
    for (const column of ["kept_donor_id", "merged_donor_id"] as const) {
      const { error } = await admin.from("donor_merge_history").delete().in(column, chunk)
      if (error) throw new Error(`donor_merge_history: ${error.message}`)
    }
    const { error } = await admin.from("donors").delete().in("id", chunk)
    if (error) throw new Error(`donors: ${error.message}`)
  }
}

async function removeOtherOrg() {
  assertLocalStack()
  const { data: orgs, error } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (error) throw new Error(`organizations: ${error.message}`)
  for (const org of (orgs ?? []) as Array<{ id: string }>) {
    const { data: inOrg } = await admin.from("donors").select("id").eq("org_id", org.id)
    await deleteDonors(((inOrg ?? []) as Array<{ id: string }>).map((d) => d.id))
    await admin.from("org_meter_settings").delete().eq("org_id", org.id)
    const del = await admin.from("organizations").delete().eq("id", org.id)
    if (del.error) throw new Error(`organizations: ${del.error.message}`)
  }
  other.orgId = ""
  other.donorId = ""
}

async function cleanupPeople() {
  assertLocalStack()
  if (!orgId) return
  await removeOtherOrg()
  const found = new Set<string>(created)
  const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  if (error) throw new Error(`donors: ${error.message}`)
  for (const d of (data ?? []) as Array<{ id: string }>) found.add(d.id)
  await deleteDonors([...found])
  created.clear()
}

async function meterRows(org = orgId): Promise<MeterRowSnap[]> {
  return fetchAllRows<MeterRowSnap>((from, to) =>
    admin
      .from("donor_meters")
      .select("donor_id, tracked, tracked_changed_at, tracked_by")
      .eq("org_id", org)
      .order("donor_id")
      .range(from, to)
  )
}

/** Puts other people's meter switches back as they were and removes meter rows the run created for them. */
async function restoreOtherMeters() {
  assertLocalStack()
  const now = await meterRows()
  for (const row of now) {
    const before = priorMeterRows.get(row.donor_id)
    if (!before) {
      const { error } = await admin.from("donor_meters").delete().eq("donor_id", row.donor_id).eq("org_id", orgId)
      if (error) throw new Error(`donor_meters: ${error.message}`)
      continue
    }
    if (before.tracked !== row.tracked || before.tracked_changed_at !== row.tracked_changed_at || before.tracked_by !== row.tracked_by) {
      const { error } = await admin
        .from("donor_meters")
        .update({ tracked: before.tracked, tracked_changed_at: before.tracked_changed_at, tracked_by: before.tracked_by })
        .eq("donor_id", row.donor_id)
        .eq("org_id", orgId)
      if (error) throw new Error(`donor_meters: ${error.message}`)
    }
  }
}

async function readRole(): Promise<string> {
  const { data, error } = await admin
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", ownerId)
    .single()
  if (error || !data) throw new Error(`organization_members: ${error?.message}`)
  return (data as { role: string }).role
}

async function setRole(role: string) {
  assertLocalStack()
  const { error } = await admin.from("organization_members").update({ role }).eq("organization_id", orgId).eq("user_id", ownerId)
  if (error) throw new Error(`organization_members: ${error.message}`)
}

async function insertDonor(row: Record<string, unknown>, org = orgId): Promise<string> {
  assertLocalStack()
  const { data, error } = await admin.from("donors").insert({ org_id: org, donor_type: "individual", ...row }).select("id").single()
  if (error || !data) throw new Error(error?.message ?? "donor insert failed")
  const id = (data as { id: string }).id
  if (org === orgId) created.add(id)
  return id
}

async function touch(donorId: string, kind: string, org = orgId) {
  assertLocalStack()
  const result = await logTouchpoint(admin, { orgId: org, userId: ownerId, donorId, kind, content: `${PREFIX} ${kind}` })
  if (!result.ok) throw new Error(result.message)
}

type Fill = { donor_id: string; capacity: number; fill: number }

async function fills(fn: "donor_meter_fills" | "donor_meter_fills_all", org: string, donorIds: string[] | null = null): Promise<Fill[]> {
  const { data, error } = await admin.rpc(fn, { p_org_id: org, p_donor_ids: donorIds, p_min_fill: 0 })
  if (error) throw new Error(`${fn}: ${error.message}`)
  return ((data ?? []) as Fill[]).map((r) => ({ donor_id: r.donor_id, capacity: Number(r.capacity), fill: Number(r.fill) }))
}

async function fillOf(donorId: string): Promise<Fill | null> {
  return (await fills("donor_meter_fills", orgId, [donorId]))[0] ?? null
}

async function settingsRow(org = orgId): Promise<{ mode: string } | null> {
  const { data, error } = await admin.from("org_meter_settings").select("mode").eq("org_id", org).maybeSingle()
  if (error) throw new Error(`org_meter_settings: ${error.message}`)
  return (data as { mode: string } | null) ?? null
}

async function trackedOf(donorId: string): Promise<boolean | null | "no row"> {
  const { data, error } = await admin.from("donor_meters").select("tracked").eq("donor_id", donorId).maybeSingle()
  if (error) throw new Error(`donor_meters: ${error.message}`)
  return data ? ((data as { tracked: boolean | null }).tracked ?? null) : "no row"
}

async function dryRunCount(mode: "everyone" | "chosen", org = orgId): Promise<number> {
  const { data, error } = await admin.rpc("set_meter_mode", { p_org_id: org, p_mode: mode, p_user_id: null, p_dry_run: true })
  if (error) throw new Error(`set_meter_mode: ${error.message}`)
  return Number(data)
}

/* ───────── Setup and teardown ───────── */

test.beforeAll(async () => {
  test.setTimeout(180_000)
  assertLocalStack()
  orgId = await sampleOrgId()
  ensureReviewDir()

  const { data: rows, error: featureError } = await admin
    .from("org_features")
    .select("feature_key, enabled")
    .eq("org_id", orgId)
    .in("feature_key", [...FEATURE_KEYS])
  if (featureError) throw new Error(featureError.message)
  for (const key of FEATURE_KEYS) {
    const row = ((rows ?? []) as Array<{ feature_key: string; enabled: boolean | null }>).find((r) => r.feature_key === key)
    priorFeatures.set(key, row ? Boolean(row.enabled) : null)
  }

  const email = process.env.SEED_OWNER_EMAIL
  const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (usersError) throw new Error(usersError.message)
  const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
  if (!owner) throw new Error("Sample owner not found")
  ownerId = owner.id

  await cleanupPeople()
  // A crashed earlier run may have left "chosen" on; nothing else writes this table for the sample org.
  await admin.from("org_meter_settings").delete().eq("org_id", orgId)
  priorRole = await readRole()
  if (priorRole === "member") {
    await setRole("owner")
    priorRole = "owner"
  }
  for (const row of await meterRows()) priorMeterRows.set(row.donor_id, row)
  for (const key of FEATURE_KEYS) await setFeature(orgId, key, true)

  const kinds = await loadTouchpointKinds(admin, orgId)
  TEXT_POINTS = pointsForKind(kinds, "text")
  MEETING_POINTS = pointsForKind(kinds, "meeting")
  COFFEE_POINTS = pointsForKind(kinds, "coffee")
  if (COFFEE_POINTS < 20 || TEXT_POINTS < 1 || MEETING_POINTS < 1) {
    throw new Error(`Touchpoint points unexpected: coffee ${COFFEE_POINTS}, text ${TEXT_POINTS}, meeting ${MEETING_POINTS}`)
  }

  for (const key of KEYS) {
    const p = PEOPLE[key]
    ids[key] = await insertDonor({ display_name: p.name, first_name: p.first, last_name: p.last })
  }
  await touch(idOf("ready"), "coffee")
  const cap = await setMeterCapacity(admin, { orgId, donorId: idOf("pause"), userId: ownerId, capacity: PAUSE_CAPACITY })
  if (!cap.ok) throw new Error(cap.message)
  await touch(idOf("pause"), "text")
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  assertLocalStack()
  if (!orgId) return
  try {
    if (priorRole && (await readRole()) !== priorRole) await setRole(priorRole)
    await cleanupPeople()
    const settings = await admin.from("org_meter_settings").delete().eq("org_id", orgId)
    if (settings.error) throw new Error(`org_meter_settings: ${settings.error.message}`)
    await restoreOtherMeters()
    const audit = await admin
      .from("audit_logs")
      .delete()
      .eq("org_id", orgId)
      .like("action", "meter.%")
      .gte("created_at", SUITE_STARTED)
    if (audit.error) throw new Error(`audit_logs: ${audit.error.message}`)
  } finally {
    for (const key of FEATURE_KEYS) {
      const before = priorFeatures.get(key)
      if (before === undefined) continue
      if (before === null) await admin.from("org_features").delete().eq("org_id", orgId).eq("feature_key", key)
      else await setFeature(orgId, key, before)
    }
    await setFeature(orgId, "experience_v2", false)
  }
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" }) : route.continue()
  )
})

/* ───────── Page helpers ───────── */

const mg = (page: Page) => page.locator('[data-testid="major-gifts"]:not([aria-busy="true"])')
const readyCard = (page: Page, donorId: string) => page.locator(`[data-testid="mg-ready-card"][data-donor-id="${donorId}"]`)
const choiceDialog = (page: Page) => page.getByTestId("meter-choice-dialog")
const trackSwitch = (page: Page) => page.getByTestId("meter-track-switch")
const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text })

async function openMajorGifts(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(MG_URL)
  await expect(mg(page)).toBeVisible()
  await expect(page.getByTestId("mg-asks")).toBeVisible()
}

async function openProfile(page: Page, donorId: string, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`/dashboard/donors/${donorId}`)
  await expect(page.getByTestId("profile-v2")).toBeVisible()
  await expect(page.getByTestId("profile-name")).toBeVisible()
  await expect(page.getByTestId("standing-summary")).toBeVisible()
}

async function openList(page: Page, width = 1680) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(LIST_URL)
  await expect(page.getByTestId("donors-v2")).toBeVisible()
  await expect(page.getByTestId("donors-count")).toBeVisible()
}

const listRow = (page: Page, name: string) =>
  page.getByTestId("donor-row").filter({ has: page.getByRole("button", { name, exact: true }) })
const tick = (page: Page, name: string) => page.getByRole("checkbox", { name: `Select ${name}`, exact: true })

async function openHome(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/dashboard")
  await expect(page.getByTestId("home-v2")).toBeVisible()
  await expect(page.getByTestId("home-v2")).not.toHaveAttribute("aria-busy", "true")
  await expect(page.getByTestId("home-headline")).toBeVisible()
}

/** Home's ready-to-ask rows for a name, after opening every "more" button. */
async function homeReadyRows(page: Page, name: string): Promise<Locator> {
  const needs = page.getByTestId("needs-you")
  for (const button of await needs.locator("button[aria-expanded]").all()) {
    if ((await button.getAttribute("aria-expanded")) === "false") await button.click()
  }
  return needs.locator('[data-testid="need-row"][data-reason="ready_to_ask"]').filter({ hasText: name })
}

const radio = (dialog: Locator, label: "Everyone" | "Only people we switch on") =>
  dialog.getByRole("radio", { name: new RegExp(`^${label}`) })

test.describe.configure({ mode: "serial" })

/* ───────── 1. Everyone (no setting) ───────── */

test("everyone: the full meter shows on Major gifts, Home and in donor_meter_fills; the profile has no switch", async ({ page }) => {
  expect(await settingsRow()).toBeNull()
  const f = await fillOf(idOf("ready"))
  expect(f).not.toBeNull()
  expect(f!.fill).toBeGreaterThanOrEqual(f!.capacity)
  // Untouched people have a meter too in "everyone".
  expect(await fillOf(idOf("listA"))).not.toBeNull()

  await openMajorGifts(page)
  await expect(readyCard(page, idOf("ready"))).toBeVisible()
  await expect(mg(page).getByTestId("meter-choice-open")).toBeVisible()

  await openHome(page)
  await expect(await homeReadyRows(page, PEOPLE.ready.name)).toHaveCount(1)

  await openProfile(page, idOf("ready"))
  await expect(page.getByTestId("meter-count")).toBeVisible()
  await expect(trackSwitch(page)).toHaveCount(0)
  await expect(page.getByTestId("meter-off-line")).toHaveCount(0)
  // Owners see the window's link under the Meter heading.
  await expect(page.getByTestId("meter-controls").getByTestId("meter-choice-open")).toBeVisible()
})

/* ───────── 2. Owner moves to "Only people we switch on" ───────── */

test("owner picks 'Only people we switch on' from Major gifts; the worked keep a meter; switching one off removes them everywhere", async ({ page }) => {
  const expected = await dryRunCount("chosen")
  expect(expected).toBeGreaterThanOrEqual(2) // ready and pause at least

  await openMajorGifts(page)
  await mg(page).getByTestId("meter-choice-open").click()
  const dialog = choiceDialog(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("heading", { name: "Who has a meter" })).toBeVisible()
  await expect(radio(dialog, "Everyone")).toBeChecked()
  await expect(dialog.getByTestId("meter-mode-save")).toBeDisabled()

  await radio(dialog, "Only people we switch on").check()
  await expect(dialog).toContainText(`${people(expected)} already being worked will keep a meter.`)
  await dialog.getByTestId("meter-mode-save").click()
  await expect(toast(page, "Saved. Only people you switch on have a meter.")).toBeVisible()
  await expect(dialog).toHaveCount(0)

  expect(await settingsRow()).toEqual({ mode: "chosen" })
  expect(await trackedOf(idOf("ready"))).toBe(true)
  expect(await trackedOf(idOf("pause"))).toBe(true)
  expect(await trackedOf(idOf("listA"))).not.toBe(true)
  expect(await fillOf(idOf("ready"))).not.toBeNull()
  expect(await fillOf(idOf("listA"))).toBeNull()

  // The worked donor still shows as ready after the page reloads.
  await expect(readyCard(page, idOf("ready"))).toBeVisible()

  // Switch Rhea off from her profile.
  await openProfile(page, idOf("ready"))
  await expect(trackSwitch(page)).toBeChecked()
  await trackSwitch(page).click()
  await expect(toast(page, `Meter off for ${PEOPLE.ready.first}.`)).toBeVisible()
  await expect(trackSwitch(page)).not.toBeChecked()
  await expect(page.getByTestId("meter-off-line")).toHaveText(`No meter for ${PEOPLE.ready.first}. Touchpoints are still kept.`)
  await expect(page.getByTestId("meter-count")).toHaveCount(0)
  expect(await trackedOf(idOf("ready"))).toBe(false)

  // Gone from donor_meter_fills (but kept in _all) and from the service's ready list.
  expect(await fillOf(idOf("ready"))).toBeNull()
  expect((await fills("donor_meter_fills_all", orgId, [idOf("ready")]))[0]?.fill).toBe(COFFEE_POINTS)
  const ready = await listReadyToAsk(admin, orgId, {})
  expect(ready.map((r) => r.donorId)).not.toContain(idOf("ready"))

  await openMajorGifts(page)
  await expect(readyCard(page, idOf("ready"))).toHaveCount(0)
  await expect(mg(page)).not.toContainText(PEOPLE.ready.name)

  await openHome(page)
  await expect(await homeReadyRows(page, PEOPLE.ready.name)).toHaveCount(0)
  await expect(page.getByTestId("needs-you")).not.toContainText(PEOPLE.ready.name)
})

/* ───────── 3. Profile: off and on resumes ───────── */

test("profile: switching off hides the meter; a touchpoint logged while off counts when it is switched back on", async ({ page }) => {
  const before = await fillOf(idOf("pause"))
  expect(before).toEqual({ donor_id: idOf("pause"), capacity: PAUSE_CAPACITY, fill: TEXT_POINTS })

  await openProfile(page, idOf("pause"))
  await expect(trackSwitch(page)).toBeChecked()
  await expect(page.getByTestId("meter-count")).toContainText(`${TEXT_POINTS} of ${PAUSE_CAPACITY}`)

  await trackSwitch(page).click()
  await expect(toast(page, `Meter off for ${PEOPLE.pause.first}.`)).toBeVisible()
  await expect(page.getByTestId("meter-off-line")).toBeVisible()
  await expect(page.getByTestId("meter-count")).toHaveCount(0)
  expect(await fillOf(idOf("pause"))).toBeNull()

  // A meeting logged while the meter is off.
  await touch(idOf("pause"), "meeting")

  await openProfile(page, idOf("pause"))
  await expect(trackSwitch(page)).not.toBeChecked()
  await trackSwitch(page).click()
  await expect(toast(page, `Meter on for ${PEOPLE.pause.first}.`)).toBeVisible()
  await expect(trackSwitch(page)).toBeChecked()
  await expect(page.getByTestId("meter-off-line")).toHaveCount(0)
  const resumed = TEXT_POINTS + MEETING_POINTS
  await expect(page.getByTestId("meter-count")).toContainText(`${resumed} of ${PAUSE_CAPACITY}`)
  expect(await fillOf(idOf("pause"))).toEqual({ donor_id: idOf("pause"), capacity: PAUSE_CAPACITY, fill: resumed })
})

/* ───────── 4. Donors list ───────── */

test("donors list: 'No meter' rows, bulk turn on then off", async ({ page }) => {
  await openList(page)
  await page.getByTestId("showme-input").fill("zz17 list")
  const a = listRow(page, PEOPLE.listA.name)
  const b = listRow(page, PEOPLE.listB.name)
  await expect(a.getByTestId("row-no-meter")).toHaveText("No meter")
  await expect(b.getByTestId("row-no-meter")).toHaveText("No meter")

  // The preview says it too.
  await a.getByTestId("row-name").click()
  await expect(page.getByTestId("preview-no-meter")).toHaveText("No meter")

  await tick(page, PEOPLE.listA.name).click()
  await tick(page, PEOPLE.listB.name).click()
  await expect(page.getByTestId("bulk-bar")).toBeVisible()
  await page.getByTestId("bulk-meter").click()
  let dialog = page.getByTestId("bulk-dialog")
  await expect(dialog.getByRole("heading", { name: "Meter for 2 people" })).toBeVisible()
  await expect(dialog.getByRole("radio", { name: "Turn the meter on" })).toBeChecked()
  await expect(dialog.getByTestId("bulk-confirm")).toHaveText("Turn on")
  await dialog.getByTestId("bulk-confirm").click()
  await expect(toast(page, "Meter on for 2 people.")).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await expect(a.getByTestId("row-no-meter")).toHaveCount(0)
  await expect(b.getByTestId("row-no-meter")).toHaveCount(0)
  expect(await trackedOf(idOf("listA"))).toBe(true)
  expect(await trackedOf(idOf("listB"))).toBe(true)
  expect(await fillOf(idOf("listA"))).not.toBeNull()

  // And off again.
  await tick(page, PEOPLE.listA.name).click()
  await tick(page, PEOPLE.listB.name).click()
  await page.getByTestId("bulk-meter").click()
  dialog = page.getByTestId("bulk-dialog")
  await dialog.getByRole("radio", { name: "Turn the meter off" }).check()
  await expect(dialog.getByTestId("bulk-confirm")).toHaveText("Turn off")
  await dialog.getByTestId("bulk-confirm").click()
  await expect(toast(page, "Meter off for 2 people.")).toBeVisible()
  await expect(a.getByTestId("row-no-meter")).toHaveText("No meter")
  await expect(b.getByTestId("row-no-meter")).toHaveText("No meter")
  expect(await trackedOf(idOf("listA"))).toBe(false)
  expect(await trackedOf(idOf("listB"))).toBe(false)
})

/* ───────── 5. A member cannot change the mode ───────── */

test("a member sees the choice in words, without radios or Save, and can still switch a person", async ({ page }) => {
  const count = await dryRunCount("chosen")
  await setRole("member")
  try {
    await openMajorGifts(page)
    await mg(page).getByTestId("meter-choice-open").click()
    const dialog = choiceDialog(page)
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("radio")).toHaveCount(0)
    await expect(dialog.getByTestId("meter-mode-save")).toHaveCount(0)
    await expect(dialog).toContainText(`Only people someone switches on have a meter (${count.toLocaleString("en-US")} now).`)
    await expect(dialog).toContainText("An owner or admin can change this.")
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click()
    await expect(dialog).toHaveCount(0)

    // The profile still offers the switch (any team member) and the link.
    await openProfile(page, idOf("pause"))
    await expect(trackSwitch(page)).toBeVisible()
    await expect(page.getByTestId("meter-controls").getByTestId("meter-choice-open")).toBeVisible()
  } finally {
    await setRole(priorRole || "owner")
  }
  expect(await settingsRow()).toEqual({ mode: "chosen" })
})

/* ───────── 6. Another organisation is never touched ───────── */

test("scoping: the Meter org's writes never reach another organisation's donors or settings", async () => {
  const { data: org, error } = await admin
    .from("organizations")
    .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
    .select("id")
    .single()
  if (error || !org) throw new Error(`organizations: ${error?.message}`)
  other.orgId = (org as { id: string }).id
  other.donorId = await insertDonor({ display_name: `${PREFIX} Quill Elsewhere`, first_name: "Quill", last_name: "Elsewhere" }, other.orgId)
  await touch(other.donorId, "coffee", other.orgId)

  // The Meter org tries to switch on the other org's donor: nothing changes, no row appears.
  const { data: changed, error: rpcError } = await admin.rpc("set_donor_meters_tracked", {
    p_org_id: orgId,
    p_donor_ids: [other.donorId],
    p_tracked: true,
    p_user_id: null,
  })
  if (rpcError) throw new Error(rpcError.message)
  expect(changed ?? []).toEqual([])
  expect(await trackedOf(other.donorId)).toBe("no row")

  // The other org switching the Meter org's donor on does nothing either.
  const { data: changed2, error: rpcError2 } = await admin.rpc("set_donor_meters_tracked", {
    p_org_id: other.orgId,
    p_donor_ids: [idOf("ready")],
    p_tracked: true,
    p_user_id: null,
  })
  if (rpcError2) throw new Error(rpcError2.message)
  expect(changed2 ?? []).toEqual([])
  expect(await trackedOf(idOf("ready"))).toBe(false)

  // A dry run for the Meter org writes nothing anywhere.
  await dryRunCount("chosen")
  expect(await settingsRow(other.orgId)).toBeNull()
  expect(await settingsRow()).toEqual({ mode: "chosen" })

  // The other org is in "everyone": its fills equal the unfiltered ones and include its donor.
  const scoped = await fills("donor_meter_fills", other.orgId)
  const all = await fills("donor_meter_fills_all", other.orgId)
  expect(scoped).toEqual(all)
  expect(scoped.map((r) => r.donor_id)).toEqual([other.donorId])
  expect(scoped[0].fill).toBe(COFFEE_POINTS)

  await removeOtherOrg()
})

/* ───────── Review screenshots (in "chosen") ───────── */

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots, ${scheme}`, () => {
    test.use({ colorScheme: scheme })

    test(`choice window, profile on and off, donors list and bulk window, Major gifts header (${scheme})`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)

      await openMajorGifts(page)
      await page.waitForLoadState("networkidle")
      await reviewShot(page, `meter-toggle-major-gifts-${scheme}`)
      await mg(page).getByTestId("meter-choice-open").click()
      await expect(choiceDialog(page)).toBeVisible()
      await radio(choiceDialog(page), "Everyone").check()
      await expect(choiceDialog(page)).toContainText("Everyone will have a meter again.")
      await reviewShot(page, `meter-toggle-choice-window-${scheme}`)
      await page.keyboard.press("Escape")
      await expect(choiceDialog(page)).toHaveCount(0)

      await openProfile(page, idOf("pause"))
      await expect(trackSwitch(page)).toBeChecked()
      await page.waitForLoadState("networkidle")
      await reviewShot(page, `meter-toggle-profile-on-${scheme}`)
      await openProfile(page, idOf("ready"))
      await expect(page.getByTestId("meter-off-line")).toBeVisible()
      await page.waitForLoadState("networkidle")
      await reviewShot(page, `meter-toggle-profile-off-${scheme}`)

      await openList(page)
      await page.getByTestId("showme-input").fill("zz17")
      await expect(listRow(page, PEOPLE.listA.name).getByTestId("row-no-meter")).toBeVisible()
      await reviewShot(page, `meter-toggle-donors-list-${scheme}`)
      await tick(page, PEOPLE.listA.name).click()
      await tick(page, PEOPLE.listB.name).click()
      await page.getByTestId("bulk-meter").click()
      await expect(page.getByTestId("bulk-dialog")).toBeVisible()
      await reviewShot(page, `meter-toggle-bulk-window-${scheme}`)
      await page.keyboard.press("Escape")
      await expect(page.getByTestId("bulk-dialog")).toHaveCount(0)
    })
  })
}

/* ───────── 7. Back to everyone ───────── */

test("back to 'Everyone' from the window: every Zz17 person has a meter again and the profile switch is gone", async ({ page }) => {
  await openMajorGifts(page)
  await mg(page).getByTestId("meter-choice-open").click()
  const dialog = choiceDialog(page)
  await expect(radio(dialog, "Only people we switch on")).toBeChecked()
  await radio(dialog, "Everyone").check()
  await expect(dialog).toContainText("Everyone will have a meter again. Who you switched on or off is remembered.")
  await dialog.getByTestId("meter-mode-save").click()
  await expect(toast(page, "Saved. Everyone has a meter.")).toBeVisible()
  expect(await settingsRow()).toEqual({ mode: "everyone" })

  const ours = KEYS.map(idOf)
  const back = await fills("donor_meter_fills", orgId, ours)
  expect(back.map((r) => r.donor_id).sort()).toEqual([...ours].sort())
  // Choices are remembered, not reset.
  expect(await trackedOf(idOf("ready"))).toBe(false)
  expect(await trackedOf(idOf("pause"))).toBe(true)

  // Rhea is full again, so she is ready on Major gifts.
  await openMajorGifts(page)
  await expect(readyCard(page, idOf("ready"))).toBeVisible()

  await openProfile(page, idOf("ready"))
  await expect(trackSwitch(page)).toHaveCount(0)
  await expect(page.getByTestId("meter-off-line")).toHaveCount(0)
  await expect(page.getByTestId("meter-count")).toBeVisible()
})
