import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Request, type Route } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { partOf, type PartId } from "@/lib/catalogue/parts"
import { countLine, droppedLine, LIST_WORDS } from "@/lib/donor-lists/words"
import { localDate } from "@/lib/home/week"
import { loadCandidates } from "@/lib/mailings/service"
import { buildFilterCriteria, compile } from "@/lib/reports-v2/criteria"
import { FIELD_WORDS, type FieldTest } from "@/lib/reports-v2/fields"
import { loadStoredReport, runCriteria } from "@/lib/reports-v2/service"
import { DEFAULT_EXPORT_COLUMNS, type Condition, type Criteria, type Visibility } from "@/lib/reports-v2/types"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * The organisation's own fields on lists (slice 1b), on the Experience v2 Donors screen, against
 * the local stack only.
 *
 * The suite inserts into the sample organisation four fields ("Zz25 Notes", "Zz25 Pledge",
 * "Zz25 Joined", "Zz25 Church"), six people named "Zz25 ...", a tag, saved lists titled
 * "Zz25 ...", a teammate (zz25-teammate@example.test) and a temporary second organisation
 * ("Zz25 Other Organisation") with its own field and person. All of it is removed afterwards, also
 * after a failure; a crashed earlier run is cleaned up at the start. `experience_v2` and
 * `touchpoint_meter` go back to what they were, and `experience_v2` is left off.
 *
 * The first test runs before the fields exist (the sample organisation has none of its own), so
 * it sees Donors as an organisation with no fields does.
 */

const PREFIX = "Zz25"
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter"] as const
const LIST_URL = "/dashboard?view=donor-crm"
const REPORTS_URL = "/dashboard?view=saved-reports"
const SUITE_STARTED = new Date(Date.now() - 60_000).toISOString()

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)

const TEAMMATE = { email: "zz25-teammate@example.test", fullName: "Tara Teammate" }
const OTHER_ORG = `${PREFIX} Other Organisation`
const OTHER = { donor: `${PREFIX} Quinn Elsewhere`, field: `${PREFIX} Their church` }
const SIX_TAG = `${PREFIX} Six`

/* ───────── Fields and people ───────── */

type FieldKey = "notes" | "pledge" | "joined" | "church"
const FIELD_KEYS: FieldKey[] = ["notes", "pledge", "joined", "church"]
const FIELDS: Record<FieldKey, { label: string; key: string; type: "text" | "number" | "date" | "select"; options: string[] | null }> = {
  notes: { label: `${PREFIX} Notes`, key: "zz25_notes", type: "text", options: null },
  pledge: { label: `${PREFIX} Pledge`, key: "zz25_pledge", type: "number", options: null },
  joined: { label: `${PREFIX} Joined`, key: "zz25_joined", type: "date", options: null },
  church: { label: `${PREFIX} Church`, key: "zz25_church", type: "select", options: ["Grace", "Hope", "Calvary"] },
}

type PersonKey = "ann" | "ben" | "cat" | "dan" | "eve" | "fay"
const PERSON_KEYS: PersonKey[] = ["ann", "ben", "cat", "dan", "eve", "fay"]

/*
 * Answers as an import writes them: typed, unchecked.
 *
 *          Notes                    Pledge     Joined        Church
 *   ann    "Loves Prayer meetings"  "$1,250"   "3/1/2024"    "Grace"
 *   ben    "  " (blank)             "500"      "2023-06-15"  " hope "
 *   cat    "Board member"           "100"      "03/15/2024"  "Calvary"
 *   dan    {} (no answers at all)
 *   eve    -                        "twelve"   "soon"        "Grace"
 *   fay    "prayer team"            ""         -             ""
 */
const PEOPLE: Record<PersonKey, { first: string; last: string; answers: Partial<Record<FieldKey, string>> }> = {
  ann: { first: "Ann", last: "Answers", answers: { notes: "Loves Prayer meetings", pledge: "$1,250", joined: "3/1/2024", church: "Grace" } },
  ben: { first: "Ben", last: "Blank", answers: { notes: "  ", pledge: "500", joined: "2023-06-15", church: " hope " } },
  cat: { first: "Cat", last: "Calvary", answers: { notes: "Board member", pledge: "100", joined: "03/15/2024", church: "Calvary" } },
  dan: { first: "Dan", last: "Nothing", answers: {} },
  eve: { first: "Eve", last: "Odd", answers: { pledge: "twelve", joined: "soon", church: "Grace" } },
  fay: { first: "Fay", last: "Empty", answers: { notes: "prayer team", pledge: "", church: "" } },
}
const nameOf = (key: PersonKey) => `${PREFIX} ${PEOPLE[key].first} ${PEOPLE[key].last}`

function customFieldsOf(key: PersonKey): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [field, value] of Object.entries(PEOPLE[key].answers)) out[FIELDS[field as FieldKey].key] = value as string
  return out
}

/* ───────── Module state ───────── */

let orgId = ""
let ownerId = ""
let teammateId = ""
let fiscalMonth = 1
const ids: Partial<Record<PersonKey, string>> = {}
const fieldIds: Partial<Record<FieldKey, string>> = {}
let sixTagId = ""
const otherOrg = { id: "", donorId: "", fieldId: "" }
const created = new Set<string>()
const reportIds = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()

type ListKey = "six" | "columns" | "church" | "joinedCond" | "joinedCol" | "remembered" | "removed"
const TITLES: Record<ListKey, string> = {
  six: `${PREFIX} All six`,
  columns: `${PREFIX} Columns list`,
  church: `${PREFIX} Grace or Hope`,
  joinedCond: `${PREFIX} Joined since 2024`,
  joinedCol: `${PREFIX} Joined as a column`,
  remembered: `${PREFIX} Remembered columns`,
  removed: `${PREFIX} Uses a removed field`,
}
const lists: Partial<Record<ListKey, string>> = {}

const idOf = (key: PersonKey): string => {
  const id = ids[key]
  if (!id) throw new Error(`Fixture ${key} was not created`)
  return id
}
const fieldOf = (key: FieldKey): string => {
  const id = fieldIds[key]
  if (!id) throw new Error(`Field ${key} was not created`)
  return id
}
const listOf = (key: ListKey): string => {
  const id = lists[key]
  if (!id) throw new Error(`List ${key} was not created`)
  return id
}
const col = (key: FieldKey) => `field:${fieldOf(key)}`
const clock = () => ({ today: TODAY, fiscalYearStartMonth: fiscalMonth })
const fieldCondition = (key: FieldKey, t: FieldTest): Condition => ({ kind: "field", fieldId: fieldOf(key), test: t }) as Condition

/* ───────── Fixtures ───────── */

async function selectIds(
  query: PromiseLike<{ data: Array<{ id: string }> | null; error: { message: string } | null }>,
  what: string
): Promise<string[]> {
  const { data, error } = await query
  if (error) throw new Error(`${what}: ${error.message}`)
  return (data ?? []).map((r) => r.id)
}

async function deleteDonors(donorIds: string[]) {
  assertLocalStack()
  for (let i = 0; i < donorIds.length; i += 100) {
    const chunk = donorIds.slice(i, i + 100)
    for (const table of ["interactions", "donations", "donor_meters", "donor_notes", "donor_tags"] as const) {
      const { error } = await admin.from(table).delete().in("donor_id", chunk)
      if (error) throw new Error(`${table}: ${error.message}`)
    }
    const { error } = await admin.from("donors").delete().in("id", chunk)
    if (error) throw new Error(`donors: ${error.message}`)
  }
}

async function deleteReports(reports: string[]) {
  assertLocalStack()
  for (let i = 0; i < reports.length; i += 100) {
    const chunk = reports.slice(i, i + 100)
    const shares = await admin.from("report_shares").delete().in("report_id", chunk)
    if (shares.error) throw new Error(`report_shares: ${shares.error.message}`)
    const { error } = await admin.from("saved_reports").delete().in("id", chunk)
    if (error) throw new Error(`saved_reports: ${error.message}`)
  }
}

async function deleteTags(tags: string[]) {
  if (tags.length === 0) return
  const dt = await admin.from("donor_tags").delete().in("tag_id", tags)
  if (dt.error) throw new Error(`donor_tags: ${dt.error.message}`)
  const t = await admin.from("tags").delete().in("id", tags)
  if (t.error) throw new Error(`tags: ${t.error.message}`)
}

async function deleteFields(org: string) {
  assertLocalStack()
  const { error } = await admin.from("custom_field_definitions").delete().eq("org_id", org).ilike("label", `${PREFIX} %`)
  if (error) throw new Error(`custom_field_definitions: ${error.message}`)
}

async function findTeammate(): Promise<string | null> {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(error.message)
  return data.users.find((u) => u.email?.toLowerCase() === TEAMMATE.email)?.id ?? null
}

async function removeTeammate() {
  assertLocalStack()
  const id = teammateId || (await findTeammate())
  if (!id) return
  await deleteReports(await selectIds(admin.from("saved_reports").select("id").eq("created_by_user_id", id), "saved_reports"))
  const shares = await admin.from("report_shares").delete().eq("user_id", id)
  if (shares.error) throw new Error(`report_shares: ${shares.error.message}`)
  const { error } = await admin.from("organization_members").delete().eq("user_id", id)
  if (error) throw new Error(`organization_members: ${error.message}`)
  const removed = await admin.auth.admin.deleteUser(id)
  if (removed.error) throw new Error(`auth user: ${removed.error.message}`)
  teammateId = ""
}

/** Removes everything this file inserts, found by name and by id, so a dead earlier run is cleaned up too. */
async function cleanup() {
  assertLocalStack()
  if (!orgId) return

  for (const org of await selectIds(admin.from("organizations").select("id").eq("name", OTHER_ORG), "organizations")) {
    await deleteDonors(await selectIds(admin.from("donors").select("id").eq("org_id", org), "donors"))
    await deleteReports(await selectIds(admin.from("saved_reports").select("id").eq("organization_id", org), "saved_reports"))
    const defs = await admin.from("custom_field_definitions").delete().eq("org_id", org)
    if (defs.error) throw new Error(`custom_field_definitions: ${defs.error.message}`)
    const { error } = await admin.from("organizations").delete().eq("id", org)
    if (error) throw new Error(`organizations: ${error.message}`)
  }
  otherOrg.id = ""

  const found = new Set<string>(reportIds)
  for (const id of await selectIds(
    admin.from("saved_reports").select("id").eq("organization_id", orgId).ilike("title", `%${PREFIX}%`),
    "saved_reports"
  )) {
    found.add(id)
  }
  for (const id of await selectIds(
    admin.from("saved_reports").select("id").eq("organization_id", orgId).gte("created_at", SUITE_STARTED),
    "saved_reports"
  )) {
    found.add(id)
  }
  await removeTeammate()
  await deleteReports([...found])
  reportIds.clear()

  await deleteTags(await selectIds(admin.from("tags").select("id").eq("organization_id", orgId).ilike("name", `${PREFIX} %`), "tags"))
  await deleteFields(orgId)
  for (const key of FIELD_KEYS) delete fieldIds[key]

  const donors = new Set<string>(created)
  for (const id of await selectIds(admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`), "donors")) {
    donors.add(id)
  }
  await deleteDonors([...donors])
  created.clear()
}

async function restoreFeatures() {
  assertLocalStack()
  for (const key of FEATURE_KEYS) {
    const before = priorFeatures.get(key)
    if (before === undefined) continue
    if (before === null) await admin.from("org_features").delete().eq("org_id", orgId).eq("feature_key", key)
    else await setFeature(orgId, key, before)
  }
  await setFeature(orgId, "experience_v2", false)
}

async function insertDonor(row: Record<string, unknown>, org = orgId): Promise<string> {
  assertLocalStack()
  const { data, error } = await admin.from("donors").insert({ org_id: org, donor_type: "individual", ...row }).select("id").single()
  if (error || !data) throw new Error(error?.message ?? "donor insert failed")
  const id = (data as { id: string }).id
  if (org === orgId) created.add(id)
  return id
}

async function insertField(org: string, f: { label: string; key: string; type: string; options: string[] | null }, order: number) {
  assertLocalStack()
  const { data, error } = await admin
    .from("custom_field_definitions")
    .insert({ org_id: org, key: f.key, label: f.label, field_type: f.type, options: f.options, sort_order: order })
    .select("id")
    .single()
  if (error || !data) throw new Error(`custom_field_definitions: ${error?.message}`)
  return (data as { id: string }).id
}

/** A saved list: a live v2 report that also stores its columns. `minutesAgo` orders the picker. */
async function insertList(row: {
  title: string
  visibility: Visibility
  criteria: Criteria
  columns: string[]
  minutesAgo: number
}): Promise<string> {
  assertLocalStack()
  const filterCriteria = buildFilterCriteria({
    criteria: row.criteria,
    compiled: compile(row.criteria, clock()),
    rowCount: 0,
    summary: "",
    visibility: row.visibility,
    exportColumns: [...DEFAULT_EXPORT_COLUMNS],
    listColumns: row.columns,
  })
  const { data, error } = await admin
    .from("saved_reports")
    .insert({
      organization_id: orgId,
      title: row.title,
      type: "CSV",
      query: "",
      content: null,
      created_by_user_id: ownerId,
      visibility: row.visibility,
      filter_criteria: filterCriteria,
      created_at: new Date(Date.now() - row.minutesAgo * 1000).toISOString(),
    })
    .select("id")
    .single()
  if (error || !data) throw new Error(`saved_reports: ${error?.message}`)
  const id = (data as { id: string }).id
  reportIds.add(id)
  return id
}

/** The four fields and the lists that use them. Run once, after the "no fields" test. */
let fieldsReady = false
async function withFields() {
  if (fieldsReady) return
  assertLocalStack()
  for (const [i, key] of FIELD_KEYS.entries()) fieldIds[key] = await insertField(orgId, FIELDS[key], i)

  lists.church = await insertList({
    title: TITLES.church,
    visibility: "private",
    criteria: { conditions: [fieldCondition("church", { type: "choice", op: "one_of", choices: ["Grace", "Hope"] })] },
    columns: ["last_gift", col("church")],
    minutesAgo: 50,
  })
  lists.joinedCond = await insertList({
    title: TITLES.joinedCond,
    visibility: "private",
    criteria: { conditions: [fieldCondition("joined", { type: "date", op: "on_or_after", date: "2024-01-01" })] },
    columns: ["last_gift"],
    minutesAgo: 40,
  })
  lists.joinedCol = await insertList({
    title: TITLES.joinedCol,
    visibility: "private",
    criteria: { conditions: [fieldCondition("pledge", { type: "any", op: "filled" })] },
    columns: ["last_gift", col("joined")],
    minutesAgo: 30,
  })
  lists.remembered = await insertList({
    title: TITLES.remembered,
    visibility: "private",
    criteria: { conditions: [{ kind: "tagged", tagIds: [sixTagId] }] },
    columns: ["last_gift"],
    minutesAgo: 20,
  })
  // A field id no organisation has: the list can never be checked.
  lists.removed = await insertList({
    title: TITLES.removed,
    visibility: "private",
    criteria: {
      conditions: [
        { kind: "field", fieldId: "00000000-0000-4000-8000-0000000000f5", test: { type: "choice", op: "one_of", choices: ["Grace"] } } as Condition,
      ],
    },
    columns: ["last_gift"],
    minutesAgo: 10,
  })
  fieldsReady = true
}

async function orgDonorCount(): Promise<number> {
  const { count, error } = await admin.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
  if (error || count === null) throw new Error(`donors: ${error?.message}`)
  return count
}

/** What Reports states for these conditions: the rows its own reader returns. */
async function reportsRows(criteria: Criteria): Promise<string[]> {
  const answer = await runCriteria(admin, orgId, { criteria, clock: clock(), touchpointMeter: false })
  expect(answer.mayBeIncomplete).toBe(false)
  return answer.rows.map((r) => r.id)
}

/** Who Mailings would email for this saved list (its ids), or its refusal. */
async function mailingGroup(reportId: string): Promise<string[] | string> {
  const result = await loadCandidates(admin, orgId, { kind: "report", reportId }, { today: TODAY, timeZone: TZ, viewerId: ownerId, meterOn: false })
  return typeof result === "string" ? result : result.map((c) => c.donorId).sort()
}

async function storedColumns(id: string): Promise<string[] | null> {
  const stored = await loadStoredReport(admin, orgId, id)
  return Array.isArray(stored?.listColumns) ? (stored.listColumns as string[]) : null
}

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

  {
    const { data, error } = await admin.from("organizations").select("fiscal_year_start_month").eq("id", orgId).single()
    if (error || !data) throw new Error(`organizations: ${error?.message}`)
    fiscalMonth = Number((data as { fiscal_year_start_month: number | null }).fiscal_year_start_month ?? 1) || 1
  }

  await cleanup()
  // The "no fields" test needs an organisation with no fields of its own.
  const { count: ownFields, error: fieldsError } = await admin
    .from("custom_field_definitions")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
  if (fieldsError) throw new Error(fieldsError.message)
  if (ownFields !== 0) throw new Error("The sample organisation already has fields of its own; this suite needs it to have none")

  await setFeature(orgId, "experience_v2", true)
  await setFeature(orgId, "touchpoint_meter", false)

  {
    const { data, error } = await admin.auth.admin.createUser({
      email: TEAMMATE.email,
      email_confirm: true,
      user_metadata: { full_name: TEAMMATE.fullName },
    })
    if (error || !data.user) throw new Error(`auth user: ${error?.message}`)
    teammateId = data.user.id
    const member = await admin.from("organization_members").insert({
      user_id: teammateId,
      organization_id: orgId,
      role: "member",
      tos_accepted_at: new Date().toISOString(),
    })
    if (member.error) throw new Error(`organization_members: ${member.error.message}`)
  }

  {
    const { data, error } = await admin.from("tags").insert({ organization_id: orgId, name: SIX_TAG }).select("id").single()
    if (error || !data) throw new Error(`tags: ${error?.message}`)
    sixTagId = (data as { id: string }).id
  }
  for (const key of PERSON_KEYS) {
    const p = PEOPLE[key]
    ids[key] = await insertDonor({
      display_name: nameOf(key),
      first_name: `${PREFIX} ${p.first}`,
      last_name: p.last,
      email: `zz25-${key}@example.test`,
      custom_fields: customFieldsOf(key),
    })
    const tagged = await admin.from("donor_tags").insert({ donor_id: idOf(key), tag_id: sixTagId })
    if (tagged.error) throw new Error(`donor_tags: ${tagged.error.message}`)
  }
  const six: Criteria = { conditions: [{ kind: "tagged", tagIds: [sixTagId] }] }
  lists.six = await insertList({ title: TITLES.six, visibility: "shared", criteria: six, columns: ["last_gift"], minutesAgo: 70 })
  lists.columns = await insertList({ title: TITLES.columns, visibility: "private", criteria: six, columns: ["last_gift"], minutesAgo: 60 })

  // Another organisation with its own choice field and a person who has answered it.
  {
    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !org) throw new Error(`organizations: ${error?.message}`)
    otherOrg.id = (org as { id: string }).id
    otherOrg.fieldId = await insertField(otherOrg.id, { label: OTHER.field, key: "zz25_church", type: "select", options: ["Grace"] }, 0)
    otherOrg.donorId = await insertDonor(
      { display_name: OTHER.donor, first_name: "Quinn", last_name: "Elsewhere", custom_fields: { zz25_church: "Grace" } },
      otherOrg.id
    )
  }
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  assertLocalStack()
  if (!orgId) return
  try {
    await cleanup()
  } finally {
    await restoreFeatures()
  }
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" }) : route.continue()
  )
})

test.describe.configure({ mode: "serial" })

/* ───────── Page helpers ───────── */

const rows = (page: Page) => page.getByTestId("donor-row")
const showMe = (page: Page) => page.getByTestId("showme-input")
const count = (page: Page) => page.getByTestId("donors-count")
const listsButton = (page: Page) => page.getByTestId("lists-button")
const picker = (page: Page) => page.getByTestId("lists-picker")
const bar = (page: Page) => page.getByTestId("list-bar")
const barLine = (page: Page) => page.getByTestId("list-bar-line")
const saveButton = (page: Page) => page.getByTestId("list-save")
const columnsButton = (page: Page) => page.getByTestId("list-columns")
const columnsWindow = (page: Page) => page.getByTestId("columns-popover")
const conditionsWindow = (page: Page) => page.getByTestId("conditions-dialog")
const nameWindow = (page: Page) => page.getByTestId("name-list-dialog")
const nameInput = (page: Page) => page.getByTestId("name-list-input")
const headers = (page: Page) => page.getByTestId("donors-table").getByRole("columnheader")
const fieldRowIn = (dialog: Locator, key: FieldKey) => dialog.locator(`li[data-testid="condition-row"][data-kind="field"][data-field-id="${fieldOf(key)}"]`)
const toastText = (page: Page, text: string) => page.getByText(text, { exact: true })
const rowOf = (page: Page, key: PersonKey) => rows(page).filter({ hasText: nameOf(key) })
const fieldCell = (page: Page, person: PersonKey, field: FieldKey) =>
  rowOf(page, person).locator(`td[data-testid="row-field"][data-column="${col(field)}"]`)
const setupSheet = (page: Page) => page.getByTestId("fields-tags-sheet")
const sheetFieldRow = (page: Page, label: string) =>
  setupSheet(page).getByTestId("field-row").filter({ has: page.getByTestId("field-name").getByText(label, { exact: true }) })

async function settled(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
        .map((a) => a.finished.catch(() => null))
    )
  )
}

async function openDonors(page: Page, width = 1440, url = LIST_URL) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  await expect(page.getByTestId("donors-v2")).toBeVisible()
  await expect(count(page)).toBeVisible()
}

async function openPicker(page: Page) {
  await listsButton(page).click()
  await expect(picker(page)).toBeVisible()
  await expect(picker(page).locator('[aria-busy="true"]')).toHaveCount(0)
  await settled(page)
}

async function choose(page: Page, key: ListKey) {
  await openPicker(page)
  await page.locator(`[data-testid="list-option"][data-list-id="${listOf(key)}"]`).click()
  await expect(picker(page)).toBeHidden()
  await expect(bar(page)).toBeVisible()
  await expect(listsButton(page)).toContainText(TITLES[key].slice(0, 20))
}

async function openColumns(page: Page) {
  await columnsButton(page).click()
  await expect(columnsWindow(page)).toBeVisible()
  await settled(page)
}

async function newList(page: Page): Promise<Locator> {
  await openPicker(page)
  await page.getByTestId("lists-new").click()
  const dialog = conditionsWindow(page)
  await expect(dialog).toBeVisible()
  await settled(page)
  return dialog
}

/** Adds a "Your fields" row from the window's menu. */
async function addFieldRow(page: Page, dialog: Locator, key: FieldKey): Promise<Locator> {
  await dialog.getByTestId("add-condition").click()
  await page.getByRole("menuitem", { name: FIELDS[key].label, exact: true }).click()
  const row = fieldRowIn(dialog, key)
  await expect(row).toHaveCount(1)
  return row
}

/** The rule's words in the window's select, and the short form in an input's name ("Zz25 Pledge, at least"). */
const RULE: Record<FieldTest["op"], string> = {
  contains: "contains",
  is: "is",
  eq: "is",
  gte: "is at least",
  lte: "is at most",
  between: "is between",
  on: "is on",
  on_or_after: "is on or after",
  on_or_before: "is on or before",
  one_of: "is one of",
  not_one_of: "is not one of",
  filled: "is filled in",
  empty: "is empty",
}
const short = (op: FieldTest["op"]) => RULE[op].replace(/^is /, "")

/** Fills a field row as a person would: the rule, then its input. */
async function fillFieldRow(row: Locator, key: FieldKey, t: FieldTest) {
  const label = FIELDS[key].label
  await row.getByRole("combobox", { name: "Rule" }).selectOption({ label: RULE[t.op] })
  switch (t.type) {
    case "any":
      return
    case "text":
      await row.getByRole("textbox", { name: `${label}, ${short(t.op)}`, exact: true }).fill(t.text)
      return
    case "number":
      if (t.op === "between") {
        await row.getByRole("textbox", { name: `${label}, from`, exact: true }).fill(String(t.value))
        await row.getByRole("textbox", { name: `${label}, to`, exact: true }).fill(String(t.value2))
      } else {
        await row.getByRole("textbox", { name: `${label}, ${short(t.op)}`, exact: true }).fill(String(t.value))
      }
      return
    case "date":
      if (t.op === "between") {
        await row.getByLabel(`${label}, from`, { exact: true }).fill(t.date)
        await row.getByLabel(`${label}, to`, { exact: true }).fill(t.date2 ?? "")
      } else {
        await row.getByLabel(`${label}, ${short(t.op)}`, { exact: true }).fill(t.date)
      }
      return
    case "choice": {
      const group = row.getByRole("group", { name: `${label}, ${short(t.op)}`, exact: true })
      for (const choice of t.choices) await group.getByRole("checkbox", { name: choice, exact: true }).check()
      return
    }
  }
}

async function names(page: Page): Promise<string[]> {
  return rows(page).getByTestId("row-name").allTextContents()
}

/** Waits until exactly these Zz25 people are listed (others in the organisation may be too). */
async function expectZz(page: Page, shown: PersonKey[]) {
  const want = shown.map(nameOf).sort()
  await expect(async () => {
    const got = (await names(page)).filter((n) => n.startsWith(PREFIX)).sort()
    expect(got).toEqual(want)
  }).toPass({ timeout: 15_000 })
}

/** The labels of the table's columns after the tick box. */
async function columnLabels(page: Page): Promise<string[]> {
  const all = (await headers(page).allTextContents()).map((t) => t.trim())
  return all.filter((t) => t !== "" && !/^select/i.test(t))
}
const builtIn = (id: PartId) => partOf(id)?.label ?? id

/** The plain-object result of a server action response (React's line format: `<id>:<json>`). */
function actionResult(text: string): Record<string, unknown> {
  for (const line of text.split("\n")) {
    const m = /^[0-9a-f]+:(.*)$/.exec(line)
    if (!m) continue
    try {
      const value: unknown = JSON.parse(m[1])
      if (value !== null && typeof value === "object" && "ok" in value) return value as Record<string, unknown>
    } catch {
      // not JSON: a reference or a module line
    }
  }
  throw new Error(`No action result in: ${text.slice(0, 300)}`)
}

/**
 * Forged arguments: every server-action request from the page whose body holds `from` is sent with
 * `to` in its place, exactly as a hand-made request would be, and its answer is recorded.
 */
async function forge(page: Page, from: string, to: string) {
  const answers: Array<{ body: string; result: Record<string, unknown> }> = []
  const handler = async (route: Route) => {
    const request = route.request()
    const body = request.postData() ?? ""
    if (request.method() === "POST" && request.headers()["next-action"] && body.includes(from)) {
      const forged = body.split(from).join(to)
      const response = await route.fetch({ postData: forged })
      const text = await response.text()
      answers.push({ body: forged, result: actionResult(text) })
      await route.fulfill({ response, body: text })
      return
    }
    await route.continue()
  }
  await page.route("**/dashboard**", handler)
  return { answers, stop: () => page.unroute("**/dashboard**", handler) }
}

/** A browser signed in as the teammate, with a one-time link (as `e2e/global-setup.ts` does for the owner). */
async function teammateContext(browser: Browser): Promise<BrowserContext> {
  assertLocalStack()
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!anonKey) throw new Error("Set NEXT_PUBLIC_SUPABASE_ANON_KEY (the local stack's) to sign the teammate in")
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: TEAMMATE.email })
  const tokenHash = link?.properties?.hashed_token
  if (linkError || !tokenHash) throw new Error(`Could not make a one-time link: ${linkError?.message ?? "no token"}`)

  const jar = new Map<string, string>()
  const client = createServerClient(supabaseUrl, anonKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) {
          if (value) jar.set(name, value)
          else jar.delete(name)
        }
      },
    },
  })
  const { error } = await client.auth.verifyOtp({ type: "email", token_hash: tokenHash })
  if (error) throw new Error(`One-time sign-in failed: ${error.message}`)
  if (jar.size === 0) throw new Error("One-time sign-in set no cookies")

  const expires = Math.floor(Date.now() / 1000) + 60 * 60
  const context = await browser.newContext({
    baseURL: BASE_URL,
    storageState: {
      cookies: [...jar].map(([name, value]) => ({
        name,
        value,
        domain: new URL(BASE_URL).hostname,
        path: "/",
        expires,
        httpOnly: false,
        secure: false,
        sameSite: "Lax" as const,
      })),
      origins: [],
    },
  })
  await context.addInitScript(() => window.localStorage.setItem("theme", "light"))
  return context
}

type ActionCall = { action: string; body: string }

/** Every server-action request the page sends from now on, in the order sent, with its body. */
function logActions(page: Page): ActionCall[] {
  const log: ActionCall[] = []
  page.on("request", (request: Request) => {
    const action = request.headers()["next-action"]
    if (request.method() === "POST" && action) log.push({ action, body: request.postData() ?? "" })
  })
  return log
}

/** The one action id among `calls` whose body matches; fails unless exactly one request matches. */
function onlyAction(calls: ActionCall[], what: string, match: (body: string) => boolean): string {
  const hits = calls.filter((c) => match(c.body))
  expect(hits.map((c) => c.body), `${what}: expected exactly one request`).toHaveLength(1)
  return hits[0].action
}

/**
 * Proves the plain Donors load (no list chosen) calls none of the list actions. Action ids are
 * opaque, so each list action is first named by calling it on purpose in this same page and
 * telling its request apart by its arguments:
 *   getListsV2       opening the picker; its only argument is the time zone
 *   openListV2       choosing a saved list; carries that list's id as `reportId`
 *   getColumnValuesV2 ticking a fetched column; carries `parts`
 *   previewListV2    "Show these people" on a new list; carries `criteria`
 * Every request sent before the picker is pressed counts as the plain load, however late it came.
 * Returns the plain load's action ids.
 */
async function plainLoadCallsNoListAction(page: Page): Promise<Set<string>> {
  const log = logActions(page)
  await openDonors(page)
  await expect(bar(page)).toHaveCount(0)
  await expect(rows(page).first()).toBeVisible()
  await expect(page.locator('[data-testid="row-given"] .animate-pulse')).toHaveCount(0)

  // The lists read happens exactly when the picker opens, once, and not before.
  const atPicker = log.length
  await openPicker(page)
  const plain = log.slice(0, atPicker)
  const listsId = onlyAction(log.slice(atPicker), "getListsV2", (body) => /^\[\{"timeZone":"[^"]*"\}\]$/.test(body))
  expect(plain.filter((c) => c.action === listsId), "getListsV2 before the picker was opened").toEqual([])
  expect(log.slice(atPicker).filter((c) => c.action === listsId)).toHaveLength(1)

  const atOpen = log.length
  await page.locator(`[data-testid="list-option"][data-list-id="${listOf("six")}"]`).click()
  await expect(bar(page)).toBeVisible()
  await expectZz(page, PERSON_KEYS)
  const openId = onlyAction(log.slice(atOpen), "openListV2", (body) => body.includes(`"reportId":"${listOf("six")}"`))

  const atColumn = log.length
  await openColumns(page)
  await page.getByTestId("column-lifetime").click()
  await page.keyboard.press("Escape")
  await expect(columnsWindow(page)).toBeHidden()
  await expect.poll(() => log.slice(atColumn).filter((c) => c.body.includes('"parts"')).length).toBeGreaterThan(0)
  const columnIds = new Set(log.slice(atColumn).filter((c) => c.body.includes('"parts"')).map((c) => c.action))
  expect(columnIds.size, "getColumnValuesV2 is one action").toBe(1)
  const columnId = [...columnIds][0]

  const atPreview = log.length
  const dialog = await newList(page)
  await dialog.getByTestId("add-condition").click()
  await page.getByRole("menuitem", { name: "Looked after by", exact: true }).click()
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  await expect(barLine(page)).toHaveText("Not saved yet")
  const previewId = onlyAction(log.slice(atPreview), "previewListV2", (body) => body.includes('"criteria"') && !body.includes('"title"'))

  // Four different actions, and the plain load called none of them.
  const listActions = { getListsV2: listsId, openListV2: openId, getColumnValuesV2: columnId, previewListV2: previewId }
  expect(new Set(Object.values(listActions)).size).toBe(4)
  const plainIds = new Set(plain.map((c) => c.action))
  expect(plainIds.size).toBeGreaterThan(0)
  for (const [name, id] of Object.entries(listActions)) expect(plainIds.has(id), `${name} in the plain Donors load`).toBe(false)
  return plainIds
}

/* ───────── 1. No fields ───────── */

let noFieldsLoad = new Set<string>()

test("no fields: Columns has no Your fields group, the owner sees the line and a member does not; the conditions window adds nothing; Donors asks nothing new", async ({ page, browser }) => {
  expect(fieldsReady).toBe(false)
  noFieldsLoad = await plainLoadCallsNoListAction(page)
  await openDonors(page)
  await openPicker(page)
  await expect(page.locator(`[data-testid="list-option"][data-list-id="${listOf("six")}"]`)).toBeVisible()
  await page.keyboard.press("Escape")

  await choose(page, "six")
  await expectZz(page, PERSON_KEYS)
  await openColumns(page)
  await expect(columnsWindow(page).getByRole("group", { name: FIELD_WORDS.group })).toHaveCount(0)
  await expect(columnsWindow(page).getByTestId(/^column-field:/)).toHaveCount(0)
  const line = page.getByTestId("columns-no-fields")
  await expect(line).toBeVisible()
  await expect(line).toHaveText(`${LIST_WORDS.noFields.before}Fields and tags${LIST_WORDS.noFields.after}`)
  for (const group of Object.values(LIST_WORDS.groups)) {
    await expect(columnsWindow(page).getByRole("group", { name: group })).toBeVisible()
  }
  await reviewShot(page, "fields-columns-no-fields-light-1440")
  // The link opens Fields and tags.
  await page.getByTestId("columns-open-fields-tags").click()
  await expect(setupSheet(page)).toBeVisible()
  await page.keyboard.press("Escape")

  // The conditions window: no "Your fields" in its menu.
  await openDonors(page)
  const dialog = await newList(page)
  await dialog.getByTestId("add-condition").click()
  await expect(page.getByRole("menu")).toBeVisible()
  await expect(page.getByRole("menu")).not.toContainText(FIELD_WORDS.group)
  await page.keyboard.press("Escape")

  // A member: no line, no group.
  const context = await teammateContext(browser)
  try {
    const theirs = await context.newPage()
    await openDonors(theirs)
    await choose(theirs, "six")
    await expectZz(theirs, PERSON_KEYS)
    await openColumns(theirs)
    await expect(theirs.getByTestId("columns-no-fields")).toHaveCount(0)
    await expect(columnsWindow(theirs).getByRole("group", { name: FIELD_WORDS.group })).toHaveCount(0)
    await expect(columnsWindow(theirs)).not.toContainText("Your own fields")
  } finally {
    await context.close()
  }
})

test("with fields, a plain Donors load (no list chosen) calls none of the list actions, the lists read waits for the picker, and the load's actions are the same as with no fields", async ({ page }) => {
  await withFields()
  const withLoad = await plainLoadCallsNoListAction(page)
  // The same actions as the organisation with no fields (a set: how often each one fires depends on timing).
  expect([...withLoad].sort()).toEqual([...noFieldsLoad].sort())
})

/* ───────── 2. Columns ───────── */

test("Columns: Your fields after Contact in the fields' order; Pledge shows 1,250 right-aligned, Joined Mar 1, 2024, an empty cell reads Not filled in; field columns sit after the built-in ones; saved, they come back on reload", async ({ page }) => {
  await withFields()
  await openDonors(page)
  await choose(page, "columns")
  await expectZz(page, PERSON_KEYS)
  await openColumns(page)

  const group = columnsWindow(page).getByRole("group", { name: FIELD_WORDS.group })
  await expect(group).toBeVisible()
  await expect(group.getByRole("checkbox")).toHaveCount(4)
  // In the fields' own order, each labelled by the field.
  for (const key of FIELD_KEYS) await expect(group.getByTestId(`column-${col(key)}`)).toHaveAccessibleName(FIELDS[key].label)
  const order = await group.getByRole("checkbox").evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")))
  expect(order).toEqual(FIELD_KEYS.map((k) => `column-${col(k)}`))
  // After Contact.
  const groupNames = await columnsWindow(page)
    .getByRole("group")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.textContent ?? ""))
  expect(groupNames.indexOf(FIELD_WORDS.group)).toBeGreaterThan(groupNames.indexOf(LIST_WORDS.groups.contact))
  await expect(page.getByTestId("columns-no-fields")).toHaveCount(0)

  // Ticked out of order, plus a built-in one after them.
  await group.getByTestId(`column-${col("church")}`).click()
  await group.getByTestId(`column-${col("joined")}`).click()
  await group.getByTestId(`column-${col("pledge")}`).click()
  await page.getByTestId("column-email").click()
  await page.keyboard.press("Escape")
  await expect(columnsWindow(page)).toBeHidden()

  const want = ["Person", builtIn("last_gift"), builtIn("email"), FIELDS.pledge.label, FIELDS.joined.label, FIELDS.church.label]
  await expect.poll(() => columnLabels(page)).toEqual(want)
  await expect(page.locator('[data-testid="donors-table"] .animate-pulse')).toHaveCount(0)

  await expect(fieldCell(page, "ann", "pledge")).toHaveText("1,250")
  expect(await fieldCell(page, "ann", "pledge").evaluate((el) => getComputedStyle(el).textAlign)).toBe("right")
  await expect(fieldCell(page, "ann", "joined")).toHaveText("Mar 1, 2024")
  await expect(fieldCell(page, "cat", "joined")).toHaveText("Mar 15, 2024")
  await expect(fieldCell(page, "ann", "church")).toHaveText("Grace")
  // Not a number or not a date: as typed.
  await expect(fieldCell(page, "eve", "pledge")).toHaveText("twelve")
  await expect(fieldCell(page, "eve", "joined")).toHaveText("soon")
  // No answer, or a blank one: a dash read as "Not filled in".
  for (const [person, field] of [
    ["dan", "pledge"],
    ["dan", "church"],
    ["fay", "pledge"],
    ["fay", "joined"],
  ] as const) {
    const cell = fieldCell(page, person, field)
    await expect(cell).toContainText("—")
    await expect(cell.locator(".sr-only")).toHaveText(FIELD_WORDS.notFilled)
  }
  // The header carries the whole label.
  await expect(page.locator(`th[data-column="${col("pledge")}"]`)).toHaveAttribute("title", FIELDS.pledge.label)
  await reviewShot(page, "fields-columns-cells-light-1440")

  await expect(barLine(page)).toHaveText("Changed, not saved")
  await saveButton(page).click()
  await expect(toastText(page, LIST_WORDS.saved)).toBeVisible()
  await expect(barLine(page)).toHaveText("Made by you · Only me")
  await expect.poll(() => storedColumns(listOf("columns"))).toEqual(["last_gift", "email", col("pledge"), col("joined"), col("church")])

  // Reloaded, and opened afresh: still there.
  await page.reload()
  await expect(bar(page)).toBeVisible()
  await expect.poll(() => columnLabels(page)).toEqual(want)
  await expect(fieldCell(page, "ann", "pledge")).toHaveText("1,250")
  await openDonors(page)
  await choose(page, "columns")
  await expect.poll(() => columnLabels(page)).toEqual(want)
  await expect(fieldCell(page, "ann", "joined")).toHaveText("Mar 1, 2024")
})

/* ───────── 3. Each rule kind ───────── */

type RuleCase = { field: FieldKey; test: FieldTest; zz: PersonKey[] }
const CASES: RuleCase[] = [
  { field: "notes", test: { type: "text", op: "contains", text: "PRAYER" }, zz: ["ann", "fay"] },
  { field: "notes", test: { type: "text", op: "is", text: "board MEMBER" }, zz: ["cat"] },
  { field: "notes", test: { type: "any", op: "filled" }, zz: ["ann", "cat", "fay"] },
  { field: "notes", test: { type: "any", op: "empty" }, zz: ["ben", "dan", "eve"] },
  { field: "pledge", test: { type: "number", op: "eq", value: 1250 }, zz: ["ann"] },
  { field: "pledge", test: { type: "number", op: "gte", value: 500 }, zz: ["ann", "ben"] },
  { field: "pledge", test: { type: "number", op: "lte", value: 100 }, zz: ["cat"] },
  { field: "pledge", test: { type: "number", op: "between", value: 100, value2: 600 }, zz: ["ben", "cat"] },
  { field: "pledge", test: { type: "any", op: "filled" }, zz: ["ann", "ben", "cat", "eve"] },
  { field: "pledge", test: { type: "any", op: "empty" }, zz: ["dan", "fay"] },
  { field: "joined", test: { type: "date", op: "on", date: "2024-03-01" }, zz: ["ann"] },
  { field: "joined", test: { type: "date", op: "on_or_after", date: "2024-03-01" }, zz: ["ann", "cat"] },
  { field: "joined", test: { type: "date", op: "on_or_before", date: "2024-03-01" }, zz: ["ann", "ben"] },
  { field: "joined", test: { type: "date", op: "between", date: "2024-01-01", date2: "2024-12-31" }, zz: ["ann", "cat"] },
  { field: "joined", test: { type: "any", op: "filled" }, zz: ["ann", "ben", "cat", "eve"] },
  { field: "joined", test: { type: "any", op: "empty" }, zz: ["dan", "fay"] },
  { field: "church", test: { type: "choice", op: "one_of", choices: ["Hope"] }, zz: ["ben"] },
  { field: "church", test: { type: "choice", op: "one_of", choices: ["Grace", "Hope"] }, zz: ["ann", "ben", "eve"] },
  { field: "church", test: { type: "choice", op: "not_one_of", choices: ["Grace"] }, zz: ["ben", "cat", "dan", "fay"] },
  { field: "church", test: { type: "any", op: "filled" }, zz: ["ann", "ben", "cat", "eve"] },
  { field: "church", test: { type: "any", op: "empty" }, zz: ["dan", "fay"] },
]

test("each rule kind, through “Who is on this list”: the count is Reports' count and the Zz25 people are the expected ones; “not one of Grace” includes the person with no answers", async ({ page }) => {
  test.setTimeout(420_000)
  await withFields()
  await openDonors(page)
  const others = (await orgDonorCount()) - PERSON_KEYS.length

  for (const c of CASES) {
    const label = `${c.field} ${c.test.op} ${JSON.stringify(c.test)}`
    const criteria: Criteria = { conditions: [fieldCondition(c.field, c.test)] }
    const inReports = await reportsRows(criteria)
    // The Zz25 people Reports' reader finds are the expected ones…
    const zzInReports = PERSON_KEYS.filter((k) => inReports.includes(idOf(k)))
    expect(zzInReports.sort(), label).toEqual([...c.zz].sort())
    // …and the rest of the organisation (who have no answers) only on the rules no answer meets.
    const noAnswerMatches = c.test.op === "empty" || c.test.op === "not_one_of"
    expect(inReports.length, label).toBe(c.zz.length + (noAnswerMatches ? others : 0))

    const dialog = await newList(page)
    const row = await addFieldRow(page, dialog, c.field)
    await fillFieldRow(row, c.field, c.test)
    await dialog.getByTestId("conditions-submit").click()
    await expect(dialog, label).toBeHidden()
    await expect(barLine(page)).toHaveText("Not saved yet")
    await expect(count(page), label).toHaveText(countLine(inReports.length))
    await showMe(page).fill(PREFIX)
    await expectZz(page, c.zz)
    await showMe(page).fill("")
    await page.getByTestId("list-show-everyone").click()
    await expect(bar(page)).toHaveCount(0)
  }
})

/* ───────── 4. Counts agree ───────── */

test("counts agree: Donors' count, the count Reports states, and the Mailings group are the same for a list with a field condition", async ({ page }) => {
  await withFields()
  const expected = ["ann", "ben", "eve"].map((k) => idOf(k as PersonKey)).sort()

  await openDonors(page)
  await choose(page, "church")
  await expectZz(page, ["ann", "ben", "eve"])
  await expect(count(page)).toHaveText(countLine(3))
  // The list's own column shows each person's answer.
  await expect(fieldCell(page, "ben", "church")).toHaveText(/hope/i)

  await page.goto(`${REPORTS_URL}&reportId=${listOf("church")}`)
  const answer = page.getByTestId("answer-live")
  await expect(answer).toBeVisible()
  await expect(page.getByTestId("answer-loading")).toHaveCount(0)
  const sentence = (await answer.getByTestId("scout-sentence").innerText()).trim()
  const stated = /^([\d,]+) (?:people|person) /.exec(sentence)
  expect(stated, sentence).not.toBeNull()
  expect(Number(stated?.[1].replace(/,/g, ""))).toBe(3)
  await expect(answer.getByTestId("scout-sentence")).toContainText(FIELDS.church.label)

  expect(await mailingGroup(listOf("church"))).toEqual(expected)
  expect([...(await reportsRows({ conditions: [fieldCondition("church", { type: "choice", op: "one_of", choices: ["Grace", "Hope"] })] }))].sort()).toEqual(expected)
})

/* ───────── 5. Errors ───────── */

test("errors: an empty number shows “Enter a number.” tied to the input, focus lands on it; an unticked choice says “Tick at least one choice.”", async ({ page }) => {
  await withFields()
  await openDonors(page)
  const dialog = await newList(page)
  const pledge = await addFieldRow(page, dialog, "pledge")
  await dialog.getByTestId("conditions-submit").click()
  // "Show these people" stays enabled and the window stays open.
  await expect(dialog).toBeVisible()
  const message = pledge.getByRole("alert")
  await expect(message).toHaveText(FIELD_WORDS.problems.number)
  await expect(message).toHaveText("Enter a number.")
  const input = pledge.getByRole("textbox", { name: `${FIELDS.pledge.label}, is`, exact: true })
  await expect(input).toBeFocused()
  const messageId = await message.getAttribute("id")
  expect(messageId).toBeTruthy()
  await expect(input).toHaveAttribute("aria-describedby", messageId ?? "missing")
  await expect(input).toHaveAttribute("aria-invalid", "true")
  await reviewShot(page, "fields-window-error-light-1440")

  // Typed in, the line goes; a choice row with nothing ticked gets its own line.
  await input.fill("500")
  const church = await addFieldRow(page, dialog, "church")
  await dialog.getByTestId("conditions-submit").click()
  await expect(church.getByRole("alert")).toHaveText(FIELD_WORDS.problems.choice)
  await expect(pledge.getByRole("alert")).toHaveCount(0)
  await expect(church.getByRole("group", { name: `${FIELDS.church.label}, one of` }).getByRole("checkbox").first()).toBeFocused()
})

/* ───────── 6. Phone ───────── */

test("on a phone (375px): the choice ticks are inside the window and every control is at least 44px", async ({ page }) => {
  await withFields()
  await openDonors(page, 375)
  const dialog = await newList(page)
  await addFieldRow(page, dialog, "notes")
  await addFieldRow(page, dialog, "pledge")
  const joined = await addFieldRow(page, dialog, "joined")
  await fillFieldRow(joined, "joined", { type: "date", op: "between", date: "2024-01-01", date2: "2024-12-31" })
  const church = await addFieldRow(page, dialog, "church")
  await settled(page)

  const win = await dialog.boundingBox()
  if (!win) throw new Error("no window")
  const ticks = church.getByRole("group", { name: `${FIELDS.church.label}, one of` })
  await ticks.scrollIntoViewIfNeeded()
  const box = await ticks.boundingBox()
  if (!box) throw new Error("no ticks")
  expect(box.x).toBeGreaterThanOrEqual(win.x)
  expect(box.x + box.width).toBeLessThanOrEqual(win.x + win.width + 0.5)
  await expect(ticks.getByRole("checkbox")).toHaveCount(3)
  // A list in the window, not a popover.
  await expect(page.locator('[data-slot="popover-content"]')).toHaveCount(0)

  const controls = dialog.locator('li[data-testid="condition-row"]').locator("select, input:not([type=checkbox]), button")
  for (const control of await controls.all()) {
    await control.scrollIntoViewIfNeeded()
    const b = await control.boundingBox()
    expect(b?.height ?? 0, await control.evaluate((el) => el.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(44)
  }
  for (const tick of await ticks.locator("label").all()) {
    const b = await tick.boundingBox()
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(44)
  }
  for (const control of [dialog.getByTestId("add-condition"), dialog.getByTestId("conditions-submit")]) {
    const b = await control.boundingBox()
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(44)
  }
})

/* ───────── 7. Scoping ───────── */

test("another organisation's field id: previewListV2 answers needs_attention, saveReportV2 answers invalid; as a column getColumnValuesV2 and saveReportV2 answer invalid", async ({ page }) => {
  await withFields()
  const church = fieldOf("church")
  const pledge = fieldOf("pledge")
  const forgedTitle = `${PREFIX} Forged`

  // Conditions: a new list's preview.
  await openDonors(page)
  let forged = await forge(page, church, otherOrg.fieldId)
  let dialog = await newList(page)
  let row = await addFieldRow(page, dialog, "church")
  await fillFieldRow(row, "church", { type: "choice", op: "one_of", choices: ["Grace"] })
  await dialog.getByTestId("conditions-submit").click()
  await expect.poll(() => forged.answers.length).toBeGreaterThan(0)
  expect(forged.answers[0].body).toContain(otherOrg.fieldId)
  expect(forged.answers[0].result).toEqual({ ok: true, state: "needs_attention" })
  await expect(page.getByTestId("list-attention")).toBeVisible()
  await expect(page.locator("body")).not.toContainText(OTHER.donor)
  await forged.stop()

  // Conditions: saving the list.
  await page.getByTestId("list-show-everyone").click()
  dialog = await newList(page)
  row = await addFieldRow(page, dialog, "church")
  await fillFieldRow(row, "church", { type: "choice", op: "one_of", choices: ["Grace"] })
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  await showMe(page).fill(PREFIX)
  await expectZz(page, ["ann", "eve"])
  forged = await forge(page, church, otherOrg.fieldId)
  await saveButton(page).click()
  await nameInput(page).fill(forgedTitle)
  await nameWindow(page).getByRole("button", { name: LIST_WORDS.save, exact: true }).click()
  await expect(nameWindow(page).getByRole("alert")).toHaveText(LIST_WORDS.saveError)
  const save = forged.answers.find((a) => a.body.includes(forgedTitle))
  expect(save?.result).toEqual({ ok: false, reason: "invalid" })
  await forged.stop()
  await nameWindow(page).getByRole("button", { name: LIST_WORDS.cancel, exact: true }).click()
  await expect(nameWindow(page)).toBeHidden()

  // Columns: the figures for the rows on screen.
  forged = await forge(page, pledge, otherOrg.fieldId)
  await openColumns(page)
  await page.getByTestId(`column-${col("pledge")}`).click()
  await page.keyboard.press("Escape")
  await expect.poll(() => forged.answers.filter((a) => a.body.includes('"parts"')).length).toBeGreaterThan(0)
  for (const a of forged.answers.filter((x) => x.body.includes('"parts"'))) {
    expect(a.body).toContain(`field:${otherOrg.fieldId}`)
    expect(a.result).toEqual({ ok: false, reason: "invalid" })
  }

  // Columns: saving the list with that column.
  await saveButton(page).click()
  await nameInput(page).fill(forgedTitle)
  await nameWindow(page).getByRole("button", { name: LIST_WORDS.save, exact: true }).click()
  await expect(nameWindow(page).getByRole("alert")).toHaveText(LIST_WORDS.saveError)
  const columnSave = forged.answers.find((a) => a.body.includes(forgedTitle))
  expect(columnSave?.body).toContain(`"field:${otherOrg.fieldId}"`)
  expect(columnSave?.result).toEqual({ ok: false, reason: "invalid" })
  await forged.stop()

  const stored = await selectIds(admin.from("saved_reports").select("id").eq("organization_id", orgId).eq("title", forgedTitle), "saved_reports")
  expect(stored).toEqual([])
})

/* ───────── 8. Rename ───────── */

async function openSetupSheet(page: Page) {
  await openDonors(page)
  await page.getByTestId("open-fields-tags").click()
  await expect(setupSheet(page).getByTestId("tag-list")).toBeVisible()
}

async function editField(page: Page, label: string, change: { label?: string; choices?: string }) {
  const row = sheetFieldRow(page, label)
  await row.getByTestId("row-menu").click()
  await page.getByTestId("row-action-rename").click()
  const edit = setupSheet(page).getByTestId("field-edit-panel")
  await expect(edit).toBeVisible()
  if (change.label !== undefined) await edit.getByTestId("field-label-input").fill(change.label)
  if (change.choices !== undefined) await edit.getByTestId("field-choices-input").fill(change.choices)
  await edit.getByTestId("field-save").click()
  await expect(edit).toBeHidden()
}

test("rename: renaming the field in Fields and tags keeps the list's people, and its words show the new label", async ({ page }) => {
  await withFields()
  const renamed = `${PREFIX} Parish`
  await openSetupSheet(page)
  await editField(page, FIELDS.church.label, { label: renamed })
  await expect(sheetFieldRow(page, renamed)).toBeVisible()
  try {
    await openDonors(page)
    await choose(page, "church")
    await expectZz(page, ["ann", "ben", "eve"])
    await expect(count(page)).toHaveText(countLine(3))
    await expect.poll(() => columnLabels(page)).toContain(renamed)

    // In the window the row is named by the new label.
    await page.getByTestId("list-more").click()
    await page.getByRole("menuitem", { name: LIST_WORDS.changeWho, exact: true }).click()
    const dialog = conditionsWindow(page)
    await expect(dialog).toBeVisible()
    await expect(fieldRowIn(dialog, "church")).toHaveAccessibleName(renamed)
    await page.keyboard.press("Escape")

    // In Reports' sentence too.
    await page.goto(`${REPORTS_URL}&reportId=${listOf("church")}`)
    const answer = page.getByTestId("answer-live")
    await expect(answer.getByTestId("scout-sentence")).toContainText(`whose ${renamed} is Grace or Hope`)
    await expect(answer).not.toContainText(FIELDS.church.label)
  } finally {
    const { error } = await admin.from("custom_field_definitions").update({ label: FIELDS.church.label }).eq("id", fieldOf("church")).eq("org_id", orgId)
    if (error) throw new Error(error.message)
  }
})

/* ───────── 9. A choice removed ───────── */

test("removing a choice the list names: “This list needs attention.”; the window shows “Grace (no longer offered)”, ticked; unticking it and saving fixes the list", async ({ page }) => {
  await withFields()
  await openSetupSheet(page)
  await editField(page, FIELDS.church.label, { choices: "Hope\nCalvary" })
  await expect(sheetFieldRow(page, FIELDS.church.label)).toContainText("Hope, Calvary")
  try {
    await openDonors(page)
    await choose(page, "church")
    const panel = page.getByTestId("list-attention")
    await expect(panel).toBeVisible()
    await expect(panel).toContainText(LIST_WORDS.attentionTitle)
    await expect(panel).toContainText(LIST_WORDS.attentionBody)
    await expect(count(page)).toHaveCount(0)
    await expect(rows(page)).toHaveCount(0)

    await page.getByTestId("list-change-who").click()
    const dialog = conditionsWindow(page)
    await expect(dialog).toBeVisible()
    const ticks = fieldRowIn(dialog, "church").getByRole("group", { name: `${FIELDS.church.label}, one of` })
    const gone = ticks.getByRole("checkbox", { name: FIELD_WORDS.notOffered("Grace"), exact: true })
    await expect(gone).toBeChecked()
    await expect(ticks.getByRole("checkbox", { name: "Grace (no longer offered)", exact: true })).toBeVisible()
    await expect(ticks.getByRole("checkbox", { name: "Hope", exact: true })).toBeChecked()
    await settled(page)
    await reviewShot(page, "fields-window-not-offered-light-1440")
    // Unticked, a choice no longer offered is gone from the window (it was there only because it was stored).
    await gone.click()
    await expect(gone).toHaveCount(0)
    await expect(ticks.getByRole("checkbox")).toHaveCount(2)
    await dialog.getByTestId("conditions-submit").click()
    await expect(dialog).toBeHidden()

    await expectZz(page, ["ben"])
    await expect(count(page)).toHaveText(countLine(1))
    await expect(saveButton(page)).toHaveText(LIST_WORDS.saveChanges)
    await saveButton(page).click()
    await expect(toastText(page, LIST_WORDS.saved)).toBeVisible()
    await expect(barLine(page)).toHaveText("Made by you · Only me")

    // Opened again, it is a working list of one.
    await openDonors(page)
    await choose(page, "church")
    await expect(page.getByTestId("list-attention")).toHaveCount(0)
    await expectZz(page, ["ben"])
    const stored = await loadStoredReport(admin, orgId, listOf("church"))
    expect(stored?.v2).toEqual({ conditions: [fieldCondition("church", { type: "choice", op: "one_of", choices: ["Hope"] })] })
  } finally {
    const { error } = await admin.from("custom_field_definitions").update({ options: FIELDS.church.options }).eq("id", fieldOf("church")).eq("org_id", orgId)
    if (error) throw new Error(error.message)
  }
})

/* ───────── 10. Review pictures ───────── */

async function reviewPictures(context: BrowserContext, theme: "light" | "dark") {
  for (const width of [375, 1440] as const) {
    const page = await context.newPage()
    await page.addInitScript((t) => window.localStorage.setItem("theme", t), theme)
    await page.addInitScript(() => {
      const hide = new CSSStyleSheet()
      hide.replaceSync("nextjs-portal{display:none!important}")
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, hide]
    })
    const shot = async (state: string) => {
      await settled(page)
      await reviewShot(page, `fields-${state}-${theme}-${width}`)
    }

    // Columns with fields.
    await openDonors(page, width)
    await choose(page, "columns")
    await expect(page.locator('[data-testid="donors-table"] .animate-pulse')).toHaveCount(0)
    await shot("table")
    await openColumns(page)
    const group = columnsWindow(page).getByRole("group", { name: FIELD_WORDS.group })
    await group.scrollIntoViewIfNeeded()
    await shot("columns")
    await page.keyboard.press("Escape")

    // The window's menu, with the fields at its end.
    const dialog = await newList(page)
    await dialog.getByTestId("add-condition").click()
    const menu = page.getByRole("menu")
    await expect(menu).toBeVisible()
    await expect(menu).toContainText(FIELD_WORDS.group)
    await menu.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await shot("window-menu")
    await page.keyboard.press("Escape")
    await expect(menu).toHaveCount(0)

    // The window with each kind.
    await fillFieldRow(await addFieldRow(page, dialog, "notes"), "notes", { type: "text", op: "contains", text: "prayer" })
    await fillFieldRow(await addFieldRow(page, dialog, "pledge"), "pledge", { type: "number", op: "between", value: 100, value2: 600 })
    await fillFieldRow(await addFieldRow(page, dialog, "joined"), "joined", { type: "date", op: "on_or_after", date: "2024-03-01" })
    await fillFieldRow(await addFieldRow(page, dialog, "church"), "church", { type: "choice", op: "one_of", choices: ["Grace", "Hope"] })
    await dialog.locator("div.overflow-y-auto").first().evaluate((el) => el.scrollTo(0, 0))
    await shot("window")

    // Needs attention.
    await openDonors(page, width)
    await choose(page, "removed")
    await expect(page.getByTestId("list-attention")).toBeVisible()
    await shot("attention")
    await page.close()
  }
}

test("review pictures, light: Columns with fields, the window with each kind, needs attention, at 375 and 1440", async ({ context }) => {
  test.setTimeout(240_000)
  await withFields()
  await reviewPictures(context, "light")
})

test.describe("review pictures, dark", () => {
  test.use({ colorScheme: "dark" })
  test("the same states in dark", async ({ context }) => {
    test.setTimeout(240_000)
    await withFields()
    await reviewPictures(context, "dark")
  })
})

/* ───────── 11. Deleting a field ───────── */

test("deleting a field: a list using it shows needs attention with no count; a list using it only as a column says “1 column … left out”; a tab remembering its column drops it on reload and still saves", async ({ page, context }) => {
  await withFields()

  // A tab remembers an unsaved column of the field about to go (and one more change).
  await openDonors(page)
  await choose(page, "remembered")
  await expectZz(page, PERSON_KEYS)
  await openColumns(page)
  await page.getByTestId(`column-${col("joined")}`).click()
  await page.getByTestId("column-email").click()
  await page.keyboard.press("Escape")
  await expect.poll(() => columnLabels(page)).toEqual(["Person", builtIn("last_gift"), builtIn("email"), FIELDS.joined.label])
  await expect(barLine(page)).toHaveText("Changed, not saved")

  // Someone deletes the field in Fields and tags (another tab).
  const other = await context.newPage()
  await openSetupSheet(other)
  const row = sheetFieldRow(other, FIELDS.joined.label)
  await row.getByTestId("row-menu").click()
  await other.getByTestId("row-action-delete").click()
  await setupSheet(other).getByTestId("field-delete-confirm").click()
  await expect(sheetFieldRow(other, FIELDS.joined.label)).toHaveCount(0)
  await other.close()
  await expect
    .poll(async () => (await admin.from("custom_field_definitions").select("id").eq("id", fieldOf("joined"))).data?.length)
    .toBe(0)

  // The remembering tab, reloaded: the column is not drawn, and Save changes succeeds.
  await page.reload()
  await expect(bar(page)).toBeVisible()
  await expectZz(page, PERSON_KEYS)
  await expect.poll(() => columnLabels(page)).toEqual(["Person", builtIn("last_gift"), builtIn("email")])
  await expect(page.locator(`th[data-column="${col("joined")}"]`)).toHaveCount(0)
  await expect(saveButton(page)).toHaveText(LIST_WORDS.saveChanges)
  await saveButton(page).click()
  await expect(toastText(page, LIST_WORDS.saved)).toBeVisible()
  await expect(toastText(page, LIST_WORDS.saveError)).toHaveCount(0)
  await expect.poll(() => storedColumns(listOf("remembered"))).toEqual(["last_gift", "email"])

  // A list with a condition on it: needs attention, no one, no count.
  await openDonors(page)
  await choose(page, "joinedCond")
  const panel = page.getByTestId("list-attention")
  await expect(panel).toBeVisible()
  await expect(panel).toContainText(LIST_WORDS.attentionTitle)
  await expect(count(page)).toHaveCount(0)
  await expect(rows(page)).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText("on this list")
  // It never runs without its condition: Mailings reaches no one either.
  expect(await mailingGroup(listOf("joinedCond"))).toEqual([])

  // A list with it only as a column: the rest shows, with the line.
  await choose(page, "joinedCol")
  await expectZz(page, ["ann", "ben", "cat", "eve"])
  await expect(page.getByTestId("list-note")).toHaveText(droppedLine(1))
  await expect(page.getByTestId("list-note")).toHaveText("1 column on this list is no longer available and was left out.")
  await expect.poll(() => columnLabels(page)).toEqual(["Person", builtIn("last_gift")])
  await expect(barLine(page)).toHaveText("Made by you · Only me")
})

/* ───────── 12. A column's field deleted on the same screen ───────── */

test("deleting a column's field in Fields and tags on the same screen: the field column goes and Lifetime giving and Tags are read again, not left as bars or older figures", async ({ page }) => {
  await withFields()
  const gone = { label: `${PREFIX} Gone soon`, key: "zz25_gone_soon", type: "text" as const, options: null }
  const goneId = await insertField(orgId, gone, FIELD_KEYS.length)
  const listId = await insertList({
    title: `${PREFIX} Lifetime and a field`,
    visibility: "private",
    criteria: { conditions: [{ kind: "tagged", tagIds: [sixTagId] }] },
    columns: ["lifetime", "tags", `field:${goneId}`],
    minutesAgo: 5,
  })
  const before = await admin.from("donors").select("total_lifetime_value").eq("id", idOf("ann")).single()
  if (before.error) throw new Error(before.error.message)
  const lifetimeBefore = (before.data as { total_lifetime_value: number | null }).total_lifetime_value
  const set = await admin.from("donors").update({ total_lifetime_value: 4321 }).eq("id", idOf("ann")).eq("org_id", orgId)
  if (set.error) throw new Error(set.error.message)

  try {
    await openDonors(page)
    await openPicker(page)
    await page.locator(`[data-testid="list-option"][data-list-id="${listId}"]`).click()
    await expect(picker(page)).toBeHidden()
    await expectZz(page, PERSON_KEYS)
    await expect.poll(() => columnLabels(page)).toEqual(["Person", builtIn("lifetime"), builtIn("tags"), gone.label])
    const lifetime = rowOf(page, "ann").getByTestId("row-lifetime")
    await expect(lifetime).toContainText("4,321")
    await expect(page.locator('[data-testid="donors-table"] .animate-pulse')).toHaveCount(0)

    // Ann's lifetime giving changes meanwhile: the reload the deletion starts must read it again.
    const moved = await admin.from("donors").update({ total_lifetime_value: 5678 }).eq("id", idOf("ann")).eq("org_id", orgId)
    if (moved.error) throw new Error(moved.error.message)

    // The owner deletes the field in Fields and tags, on this screen, without reloading the page.
    await page.getByTestId("open-fields-tags").click()
    await expect(setupSheet(page).getByTestId("tag-list")).toBeVisible()
    const row = sheetFieldRow(page, gone.label)
    await row.getByTestId("row-menu").click()
    await page.getByTestId("row-action-delete").click()
    await setupSheet(page).getByTestId("field-delete-confirm").click()
    await expect(sheetFieldRow(page, gone.label)).toHaveCount(0)

    // The field column is gone, and the other columns hold their values, not bars.
    await expect(page.locator(`th[data-column="field:${goneId}"]`)).toHaveCount(0)
    await expect.poll(() => columnLabels(page)).toEqual(["Person", builtIn("lifetime"), builtIn("tags")])
    await expect(lifetime).toContainText("5,678")
    await expect(lifetime.locator(".animate-pulse")).toHaveCount(0)
    await expect(rowOf(page, "ann").getByTestId("row-tags")).toContainText(SIX_TAG)
    await expect(page.locator('[data-testid="donors-table"] .animate-pulse')).toHaveCount(0)

    // Settled: no further column reads (the retry after the failed read does not loop).
    const later = logActions(page)
    await page.waitForTimeout(2_000)
    expect(later.filter((c) => c.body.includes('"parts"'))).toEqual([])
  } finally {
    const reset = await admin.from("donors").update({ total_lifetime_value: lifetimeBefore }).eq("id", idOf("ann")).eq("org_id", orgId)
    if (reset.error) throw new Error(reset.error.message)
  }
})
