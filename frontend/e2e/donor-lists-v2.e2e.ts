import { readFileSync } from "node:fs"

import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Request } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { DEFAULT_COLUMNS, MAX_COLUMNS, partOf, type PartId } from "@/lib/catalogue/parts"
import {
  copyName,
  countLine,
  deletedToast,
  droppedLine,
  exportedToast,
  leftToast,
  LIST_WORDS,
  madeLine,
  pickerLine,
  savedToast,
} from "@/lib/donor-lists/words"
import { peopleCount } from "@/lib/donors-list/format"
import { DEFAULT_LIST_STATE, LIST_STATE_KEY, serialiseListState } from "@/lib/donors-list/list-state"
import { localDate } from "@/lib/home/week"
import { toListItem } from "@/lib/reports-v2/access"
import { buildFilterCriteria, classifyStored, compile } from "@/lib/reports-v2/criteria"
import { loadStoredReport, loadTeam, runCriteria, runMembers } from "@/lib/reports-v2/service"
import { DEFAULT_EXPORT_COLUMNS, type Criteria, type Visibility } from "@/lib/reports-v2/types"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Lists on the Experience v2 Donors screen (`/dashboard?view=donor-crm`) against the local stack.
 *
 * The suite inserts its own people into the sample organisation, named "Zz24 ...", two tags, a
 * teammate (zz24-teammate@example.test), saved lists titled "Zz24 ..." and a temporary second
 * organisation ("Zz24 Other Organisation") with its own person, tag and list. All of it is removed
 * afterwards, also after a failure; a crashed earlier run is cleaned up at the start.
 * `touchpoint_meter` is off for the run; both switches go back to what they were and
 * `experience_v2` is left off, as every other suite expects.
 *
 * A list is a saved v2 report whose `filter_criteria` also carries `listColumns`; the fixtures are
 * written with the slice's own writer (`buildFilterCriteria`).
 */

const PREFIX = "Zz24"
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter"] as const
const LIST_URL = "/dashboard?view=donor-crm"
const SUITE_STARTED = new Date(Date.now() - 60_000).toISOString()

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)
const YEAR = Number(TODAY.slice(0, 4))
const LONG_AGO = `${YEAR - 2}-06-15`

const TEAMMATE = { email: "zz24-teammate@example.test", fullName: "Tessa Teammate", firstName: "Tessa" }
const OTHER_ORG = `${PREFIX} Other Organisation`
const OTHER = { donor: `${PREFIX} Quinn Elsewhere`, tag: `${PREFIX} Elsewhere tag`, list: `${PREFIX} Elsewhere list` }
const TAGS = { board: `${PREFIX} Board`, gone: `${PREFIX} Gone`, alumni: `${PREFIX} Alumni`, monthly: `${PREFIX} Monthly` } as const
type TagKey = keyof typeof TAGS

type Gift = { date: string; amount: number }
type Owner = "you" | "teammate" | null
type PersonKey = "ada" | "bo" | "cy" | "dee" | "eli"

/*
 *            tagged Board   looked after by   given this year
 *   ada      yes            you               $600
 *   bo       yes            the teammate      $100
 *   cy       yes            no one            none
 *   dee      no             you               $500 (exactly the gave-list's amount)
 *   eli      no             no one            none (one small gift two years ago)
 */
const ADA = { email: "zz24-ada@example.test", phone: "701 555 0100" }
const PEOPLE: Record<
  PersonKey,
  { first: string; last: string; gifts: Gift[]; tags: TagKey[]; owner: Owner; email?: string; phone?: string }
> = {
  ada: {
    first: "Ada",
    last: "Boardone",
    gifts: [
      { date: LONG_AGO, amount: 10 },
      { date: TODAY, amount: 600 },
    ],
    tags: ["board", "alumni", "monthly"],
    owner: "you",
    ...ADA,
  },
  bo: { first: "Bo", last: "Boardtwo", gifts: [{ date: TODAY, amount: 100 }], tags: ["board"], owner: "teammate" },
  cy: { first: "Cy", last: "Boardthree", gifts: [], tags: ["board"], owner: null },
  dee: { first: "Dee", last: "Fivehundred", gifts: [{ date: TODAY, amount: 500 }], tags: [], owner: "you" },
  eli: { first: "Eli", last: "Plain", gifts: [{ date: LONG_AGO, amount: 25 }], tags: [], owner: null },
}
const PERSON_KEYS = Object.keys(PEOPLE) as PersonKey[]
const nameOf = (key: PersonKey) => `${PREFIX} ${PEOPLE[key].first} ${PEOPLE[key].last}`
const NEWCOMER = `${PREFIX} Nia Newcomer`

type ListKey = "tagged" | "owner" | "gave" | "everyone" | "teammateShared" | "teammatePrivate" | "attention" | "unknown"
const TITLES: Record<ListKey, string> = {
  tagged: `${PREFIX} Board members`,
  owner: `${PREFIX} People I look after`,
  gave: `${PREFIX} Gave 500 this year`,
  everyone: `${PREFIX} Everyone, with contact`,
  teammateShared: `${PREFIX} Tessa's board`,
  teammatePrivate: `${PREFIX} Tessa private`,
  attention: `${PREFIX} Uses a deleted tag`,
  unknown: `${PREFIX} Has a column that is gone`,
}
/** The columns each list stores (Person is always shown). */
const COLUMNS: Record<ListKey, PartId[]> = {
  tagged: ["given_this_year", "last_gift", "owner"],
  owner: ["last_gift", "stand"],
  gave: ["given_this_year"],
  everyone: ["last_gift", "owner"],
  teammateShared: ["last_gift"],
  teammatePrivate: ["last_gift"],
  attention: ["last_gift"],
  // Stored with one more column, "birthday", that the catalogue does not have (see beforeAll).
  unknown: ["last_gift"],
}

// ── Module state (filled in beforeAll) ──────────────────────────────────────

let orgId = ""
let ownerId = ""
let teammateId = ""
let fiscalMonth = 1
const ids: Partial<Record<PersonKey, string>> = {}
const tagIds: Partial<Record<TagKey, string>> = {}
const lists: Partial<Record<ListKey, string>> = {}
const criteriaOf: Partial<Record<ListKey, Criteria>> = {}
const otherOrg = { id: "", donorId: "", tagId: "", listId: "" }
const created = new Set<string>()
const reportIds = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()

const idOf = (key: PersonKey): string => {
  const id = ids[key]
  if (!id) throw new Error(`Fixture ${key} was not created`)
  return id
}
const listOf = (key: ListKey): string => {
  const id = lists[key]
  if (!id) throw new Error(`List ${key} was not created`)
  return id
}
const clock = () => ({ today: TODAY, fiscalYearStartMonth: fiscalMonth })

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
    for (const table of ["meter_asks", "interactions", "donations", "donor_meters", "donor_notes", "opportunities", "pledges", "donor_tags"] as const) {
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

async function findTeammate(): Promise<string | null> {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(error.message)
  return data.users.find((u) => u.email?.toLowerCase() === TEAMMATE.email)?.id ?? null
}

async function removeTeammate() {
  assertLocalStack()
  const id = teammateId || (await findTeammate())
  if (!id) return
  // Their lists first: the maker column is cleared when the login goes, which would make them everyone's.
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
    await deleteTags(await selectIds(admin.from("tags").select("id").eq("organization_id", org), "tags"))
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

  await deleteTags(
    await selectIds(admin.from("tags").select("id").eq("organization_id", orgId).ilike("name", `${PREFIX} %`), "tags")
  )

  const donors = new Set<string>(created)
  for (const id of await selectIds(
    admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`),
    "donors"
  )) {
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
  // Every other suite starts from v1.
  await setFeature(orgId, "experience_v2", false)
}

async function insertDonor(row: Record<string, unknown>, org = orgId): Promise<string> {
  assertLocalStack()
  const { data, error } = await admin
    .from("donors")
    .insert({ org_id: org, donor_type: "individual", ...row })
    .select("id")
    .single()
  if (error || !data) throw new Error(error?.message ?? "donor insert failed")
  const id = (data as { id: string }).id
  if (org === orgId) created.add(id)
  return id
}

async function insertPerson(name: string, gifts: Gift[], row: Record<string, unknown> = {}, org = orgId): Promise<string> {
  const last = gifts.reduce<Gift | null>((a, g) => (a === null || g.date > a.date ? g : a), null)
  const [first, ...rest] = name.replace(`${PREFIX} `, "").split(" ")
  const id = await insertDonor(
    {
      display_name: name,
      first_name: `${PREFIX} ${first}`,
      last_name: rest.join(" "),
      last_donation_date: last?.date ?? null,
      last_donation_amount: last?.amount ?? null,
      total_lifetime_value: gifts.reduce((s, g) => s + g.amount, 0),
      ...row,
    },
    org
  )
  for (const gift of gifts) {
    const { error } = await admin.from("donations").insert({ org_id: org, donor_id: id, amount: gift.amount, date: gift.date })
    if (error) throw new Error(`donations: ${error.message}`)
  }
  return id
}

async function insertTag(name: string, org: string): Promise<string> {
  const { data, error } = await admin.from("tags").insert({ organization_id: org, name }).select("id").single()
  if (error || !data) throw new Error(`tags: ${error?.message}`)
  return (data as { id: string }).id
}

async function tagPerson(donorId: string, tagId: string) {
  const { error } = await admin.from("donor_tags").insert({ donor_id: donorId, tag_id: tagId })
  if (error) throw new Error(`donor_tags: ${error.message}`)
}

/** A saved list: a live v2 report that also stores its columns. `minutesAgo` orders the picker. */
async function insertList(row: {
  org?: string
  title: string
  createdBy: string | null
  visibility: Visibility
  criteria: Criteria
  columns: PartId[]
  minutesAgo: number
}): Promise<string> {
  assertLocalStack()
  const org = row.org ?? orgId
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
      organization_id: org,
      title: row.title,
      type: "CSV",
      query: "",
      content: null,
      created_by_user_id: row.createdBy,
      visibility: row.visibility,
      filter_criteria: filterCriteria,
      // Later than SUITE_STARTED, so a crashed run's lists are found by date too.
      created_at: new Date(Date.now() - row.minutesAgo * 1000).toISOString(),
    })
    .select("id")
    .single()
  if (error || !data) throw new Error(`saved_reports: ${error?.message}`)
  const id = (data as { id: string }).id
  if (org === orgId) reportIds.add(id)
  return id
}

async function orgDonorCount(): Promise<number> {
  const { count, error } = await admin.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
  if (error || count === null) throw new Error(`donors: ${error?.message}`)
  return count
}

/** What Reports states for these conditions: the rows its own reader returns. */
async function reportsRows(criteria: Criteria): Promise<string[]> {
  const answer = await runCriteria(admin, orgId, { criteria, clock: clock(), touchpointMeter: false })
  return answer.rows.map((r) => r.id)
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
  await setFeature(orgId, "experience_v2", true)
  await setFeature(orgId, "touchpoint_meter", false)

  // The teammate.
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
      // Otherwise the terms window covers the page when the teammate signs in.
      tos_accepted_at: new Date().toISOString(),
    })
    if (member.error) throw new Error(`organization_members: ${member.error.message}`)
  }

  tagIds.board = await insertTag(TAGS.board, orgId)
  tagIds.gone = await insertTag(TAGS.gone, orgId)
  tagIds.alumni = await insertTag(TAGS.alumni, orgId)
  tagIds.monthly = await insertTag(TAGS.monthly, orgId)

  for (const key of PERSON_KEYS) {
    const p = PEOPLE[key]
    ids[key] = await insertPerson(nameOf(key), p.gifts, {
      assigned_to: p.owner === "you" ? ownerId : p.owner === "teammate" ? teammateId : null,
      email: p.email ?? null,
      phone: p.phone ?? null,
    })
    for (const tag of p.tags) await tagPerson(idOf(key), tagIds[tag] as string)
  }

  const board: Criteria = { conditions: [{ kind: "tagged", tagIds: [tagIds.board] }] }
  criteriaOf.tagged = board
  criteriaOf.owner = { conditions: [{ kind: "owner", who: ownerId }] }
  criteriaOf.gave = { conditions: [{ kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: 500 } }] }
  criteriaOf.everyone = { conditions: [] }
  criteriaOf.teammateShared = board
  criteriaOf.teammatePrivate = board
  criteriaOf.attention = { conditions: [{ kind: "tagged", tagIds: [tagIds.gone] }] }
  criteriaOf.unknown = board

  // Oldest first, so the picker (newest first) reads: attention, everyone, gave, owner, tagged, unknown.
  const mine: ListKey[] = ["unknown", "tagged", "owner", "gave", "everyone", "attention"]
  for (const [i, key] of mine.entries()) {
    lists[key] = await insertList({
      title: TITLES[key],
      createdBy: ownerId,
      visibility: "private",
      criteria: criteriaOf[key] as Criteria,
      columns: key === "unknown" ? ([...COLUMNS.unknown, "birthday"] as PartId[]) : COLUMNS[key],
      minutesAgo: 60 - i * 10,
    })
  }
  lists.teammateShared = await insertList({
    title: TITLES.teammateShared,
    createdBy: teammateId,
    visibility: "shared",
    criteria: board,
    columns: COLUMNS.teammateShared,
    minutesAgo: 30,
  })
  lists.teammatePrivate = await insertList({
    title: TITLES.teammatePrivate,
    createdBy: teammateId,
    visibility: "private",
    criteria: board,
    columns: COLUMNS.teammatePrivate,
    minutesAgo: 20,
  })
  // The "attention" list's tag goes away after the list was saved.
  await deleteTags([tagIds.gone])

  // Another organisation with a person, a tag and a list the owner must never see.
  {
    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !org) throw new Error(`organizations: ${error?.message}`)
    otherOrg.id = (org as { id: string }).id
    otherOrg.donorId = await insertPerson(OTHER.donor, [{ date: TODAY, amount: 999 }], { assigned_to: ownerId }, otherOrg.id)
    otherOrg.tagId = await insertTag(OTHER.tag, otherOrg.id)
    await tagPerson(otherOrg.donorId, otherOrg.tagId)
    otherOrg.listId = await insertList({
      org: otherOrg.id,
      title: OTHER.list,
      createdBy: null,
      visibility: "shared",
      criteria: { conditions: [] },
      columns: ["last_gift"],
      minutesAgo: 10,
    })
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
  // Scout's window would ask a model: answer with an empty stream.
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
      : route.continue()
  )
})

test.describe.configure({ mode: "serial" })

/* ───────── Page helpers ───────── */

const rows = (page: Page) => page.getByTestId("donor-row")
const showMe = (page: Page) => page.getByTestId("showme-input")
const count = (page: Page) => page.getByTestId("donors-count")
const listsButton = (page: Page) => page.getByTestId("lists-button")
const picker = (page: Page) => page.getByTestId("lists-picker")
const option = (page: Page, key: ListKey) => page.locator(`[data-testid="list-option"][data-list-id="${listOf(key)}"]`)
const bar = (page: Page) => page.getByTestId("list-bar")
const suggestions = (page: Page) => page.getByRole("group", { name: "Suggestions" })
const toastText = (page: Page, text: string) => page.getByText(text, { exact: true })
const headers = (page: Page) => page.getByTestId("donors-table").getByRole("columnheader")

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
  // Let the panel finish fading in, so a picture of it is not see-through.
  await picker(page).evaluate((el) =>
    Promise.all((el.closest('[data-slot="popover-content"], [data-slot="sheet-content"]') ?? el).getAnimations().map((a) => a.finished))
  )
}

/** Chooses a saved list and waits until its people are in. */
async function choose(page: Page, key: ListKey) {
  await openPicker(page)
  await option(page, key).click()
  await expect(picker(page)).toBeHidden()
  await expect(bar(page)).toBeVisible()
  await expect(listsButton(page)).toContainText(TITLES[key].slice(0, 20))
}

async function names(page: Page): Promise<string[]> {
  return rows(page).getByTestId("row-name").allTextContents()
}

/** Waits until exactly these Zz24 people are listed (others in the organisation may be too). */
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
const labelsOf = (columns: readonly PartId[]) => ["Person", ...columns.map((id) => partOf(id)?.label ?? id)]

/** Server actions the page has called, by Next's action id. */
function watchActions(page: Page): Set<string> {
  const seen = new Set<string>()
  page.on("request", (request: Request) => {
    const action = request.headers()["next-action"]
    if (request.method() === "POST" && action) seen.add(action)
  })
  return seen
}

/* ───────── 1. Nothing chosen ───────── */

test("with no list chosen the page is today's: no list bar, the usual columns, the suggestions, no lists request", async ({ page }) => {
  const actions = watchActions(page)
  await openDonors(page)
  await expect(rows(page).first()).toBeVisible()
  await expect(page.locator('[data-testid="row-given"] .animate-pulse')).toHaveCount(0)
  await page.waitForLoadState("networkidle")

  await expect(bar(page)).toHaveCount(0)
  await expect(suggestions(page)).toBeVisible()
  await expect(page.getByTestId("chip-slipping")).toBeVisible()
  await expect(count(page)).toHaveText(peopleCount(await orgDonorCount()))
  expect(await columnLabels(page)).toEqual(labelsOf(DEFAULT_COLUMNS.filter((id) => id !== "meter")))
  await expect(showMe(page)).toHaveAttribute("placeholder", "a name, or a kind of person")

  // The button is the one addition: it says "Lists" and nothing was asked for until it is pressed.
  await expect(listsButton(page)).toHaveText(LIST_WORDS.button)
  await expect(listsButton(page)).toHaveAccessibleName(LIST_WORDS.button)
  const before = new Set(actions)
  await openPicker(page)
  await expect(option(page, "tagged")).toBeVisible()
  const added = [...actions].filter((a) => !before.has(a))
  expect(added.length).toBeGreaterThan(0)
})

/* ───────── 2. The picker ───────── */

test("Lists opens the picker: Everyone first and ticked, Your lists then Shared with you, newest first; a teammate's private list is not there", async ({ page }) => {
  await openDonors(page)
  await openPicker(page)

  const everyone = page.getByTestId("list-option-everyone")
  await expect(everyone).toHaveText(new RegExp(`^${LIST_WORDS.everyone}`))
  await expect(everyone).toHaveAttribute("aria-current", "true")

  // Your lists, newest first; then the teammate's shared one under its own heading.
  const mine = picker(page).getByRole("group", { name: LIST_WORDS.yourLists }).getByTestId("list-option")
  await expect(mine.locator('[data-slot="list-name"]')).toHaveText([
    TITLES.attention,
    TITLES.everyone,
    TITLES.gave,
    TITLES.owner,
    TITLES.tagged,
    TITLES.unknown,
  ])
  const shared = picker(page).getByRole("group", { name: LIST_WORDS.sharedWithYou }).getByTestId("list-option")
  await expect(shared.locator('[data-slot="list-name"]')).toHaveText([TITLES.teammateShared])
  await expect(picker(page)).not.toContainText(TITLES.teammatePrivate)
  await expect(picker(page)).not.toContainText(OTHER.list)
  await reviewShot(page, "lists-t6-picker-1440")

  // Under each name: who sees it, or who made it. The words are the page's own.
  const team = await loadTeam(admin, orgId, { onUnknownName: "placeholder" })
  const stored = await loadStoredReport(admin, orgId, listOf("teammateShared"))
  if (!stored) throw new Error("The teammate's shared list was not stored")
  await expect(option(page, "tagged")).toContainText("Only me")
  await expect(option(page, "teammateShared")).toContainText(pickerLine(toListItem(stored, { viewerId: ownerId, team, sharedWith: [] })))
  await expect(option(page, "teammateShared")).toContainText(`Made by ${TEAMMATE.firstName}`)

  // Fewer than nine lists: no filter box.
  await expect(page.getByTestId("lists-filter")).toHaveCount(0)
  await expect(page.getByTestId("lists-all-reports")).toHaveAttribute("href", "/dashboard?view=saved-reports")

  // Escape closes it and gives the focus back to the button.
  await page.keyboard.press("Escape")
  await expect(picker(page)).toBeHidden()
  await expect(listsButton(page)).toBeFocused()

  // Arrow keys move through it; Enter chooses.
  await listsButton(page).press("Enter")
  await expect(picker(page)).toBeVisible()
  await expect(option(page, "tagged")).toBeVisible()
  await expect(page.getByTestId("list-option-everyone")).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(option(page, "attention")).toBeFocused()
  await page.keyboard.press("ArrowUp")
  await expect(page.getByTestId("list-option-everyone")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(picker(page)).toBeHidden()
  await expect(bar(page)).toHaveCount(0)
})

/* ───────── 3. Choosing ───────── */

test("choosing a list narrows to its people; the header says “N on this list”; the bar replaces the suggestions; the table shows the list's columns", async ({ page }) => {
  await openDonors(page)
  await choose(page, "tagged")

  await expectZz(page, ["ada", "bo", "cy"])
  await expect(rows(page)).toHaveCount(3)
  await expect(count(page)).toHaveText(countLine(3))
  await expect(suggestions(page)).toHaveCount(0)
  await expect(page.getByTestId("showing-line")).toHaveText("Showing 1–3 of 3")

  // The bar: a region named for the list, who made it and who sees it, and nothing filled.
  await expect(page.getByRole("region", { name: `List: ${TITLES.tagged}` })).toBeVisible()
  const team = await loadTeam(admin, orgId, { onUnknownName: "placeholder" })
  const stored = await loadStoredReport(admin, orgId, listOf("tagged"))
  if (!stored) throw new Error("The tagged list was not stored")
  await expect(page.getByTestId("list-bar-line")).toHaveText(madeLine(toListItem(stored, { viewerId: ownerId, team, sharedWith: [] })))
  await expect(page.getByTestId("list-bar-line")).toHaveText("Made by you · Only me")
  await expect(page.getByTestId("list-save")).toHaveCount(0)
  await expect(page.getByTestId("list-show-everyone")).toHaveText(LIST_WORDS.showEveryone)

  // The button carries the name, and the whole name for a screen reader.
  await expect(listsButton(page)).toHaveAccessibleName(`Lists, ${TITLES.tagged} chosen`)
  expect(await columnLabels(page)).toEqual(labelsOf(COLUMNS.tagged))
  await expect(showMe(page)).toHaveAttribute("placeholder", LIST_WORDS.placeholder)
  await expect(page.locator('[data-testid="donors-table"] .animate-pulse')).toHaveCount(0)
  await reviewShot(page, "lists-t6-chosen-1440")

  // It is ticked in the picker, and Everyone no longer is.
  await openPicker(page)
  await expect(option(page, "tagged")).toHaveAttribute("aria-current", "true")
  await expect(page.getByTestId("list-option-everyone")).not.toHaveAttribute("aria-current", "true")
  await page.keyboard.press("Escape")

  // A teammate's list: their name, and "Shared with you".
  await choose(page, "teammateShared")
  await expectZz(page, ["ada", "bo", "cy"])
  await expect(page.getByTestId("list-bar-line")).toHaveText(`Made by ${TEAMMATE.firstName} · Shared with you`)
  expect(await columnLabels(page)).toEqual(labelsOf(COLUMNS.teammateShared))

  // A list of everyone, with its own columns.
  await choose(page, "everyone")
  await expect(count(page)).toHaveText(countLine(await orgDonorCount()))
  expect(await columnLabels(page)).toEqual(labelsOf(COLUMNS.everyone))
  await expect(rows(page)).toHaveCount(50)
})

/* ───────── 4. The same count as Reports ───────── */

test("the count on Donors equals the count Reports states, for the tagged, owner and gave-with-total lists", async ({ page }) => {
  const expected: Record<"tagged" | "owner" | "gave", PersonKey[]> = {
    tagged: ["ada", "bo", "cy"],
    owner: ["ada", "dee"],
    gave: ["ada", "dee"],
  }
  await openDonors(page)
  for (const key of ["tagged", "owner", "gave"] as const) {
    const criteria = criteriaOf[key] as Criteria
    const inReports = await reportsRows(criteria)
    // The list's own reader returns the same people as Reports' reader.
    const members = await runMembers(admin, orgId, { criteria, clock: clock() })
    expect([...members.donorIds].sort()).toEqual([...inReports].sort())
    expect(members.mayBeIncomplete).toBe(false)
    for (const person of expected[key]) expect(inReports).toContain(idOf(person))

    await choose(page, key)
    await expect(count(page)).toHaveText(countLine(inReports.length))
    await expect(page.getByTestId("showing-line")).toContainText(`of ${inReports.length.toLocaleString("en-US")}`)
    // Every Zz24 person the list should hold is on screen (the seeded organisation may add its own).
    await showMe(page).fill(PREFIX)
    await expectZz(page, expected[key])
    await showMe(page).fill("")
  }
})

/* ───────── 5. Words inside a list ───────── */

test("words narrow inside the list; “Show the whole list” clears them; tag offers are gone and owner offers stay; Show everyone returns to the suggestions", async ({ page }) => {
  await openDonors(page)
  await choose(page, "tagged")
  await expectZz(page, ["ada", "bo", "cy"])

  await showMe(page).fill("boardtwo")
  await expectZz(page, ["bo"])
  // The count is the list's, not the words'.
  await expect(count(page)).toHaveText(countLine(3))
  await expect(page.getByTestId("showing-line")).toHaveText("Showing 1–1 of 1 (3 in all)")

  // Someone outside the list is not found inside it.
  await showMe(page).fill("fivehundred")
  await expect(page.getByTestId("list-no-match")).toBeVisible()
  await expect(page.getByTestId("list-no-match")).toContainText(LIST_WORDS.noMatchTitle)
  await expect(rows(page)).toHaveCount(0)
  await page.getByRole("button", { name: LIST_WORDS.showWholeList }).click()
  await expect(showMe(page)).toHaveValue("")
  await expectZz(page, ["ada", "bo", "cy"])

  // One way of narrowing at a time: a tag's name offers nothing; "me" still offers the owner.
  await showMe(page).fill("board")
  await expect(page.getByTestId("filter-suggestion").filter({ hasText: `Tagged ${TAGS.board}` })).toHaveCount(0)
  await showMe(page).fill("me")
  const mine = page.getByTestId("filter-suggestion").filter({ hasText: "You look after" })
  await expect(mine).toBeVisible()
  await mine.click()
  await expectZz(page, ["ada"])
  await expect(count(page)).toHaveText(countLine(3))
  await mine.click()
  await expectZz(page, ["ada", "bo", "cy"])

  // Show everyone: back to the plain screen.
  await page.getByTestId("list-show-everyone").click()
  await expect(bar(page)).toHaveCount(0)
  await expect(suggestions(page)).toBeVisible()
  await expect(listsButton(page)).toHaveText(LIST_WORDS.button)
  await expect(count(page)).toHaveText(peopleCount(await orgDonorCount()))
  expect(await columnLabels(page)).toEqual(labelsOf(DEFAULT_COLUMNS.filter((id) => id !== "meter")))
})

/* ───────── 6. Remembered for the tab ───────── */

test("the list comes back after Open profile and Back, with its words", async ({ page }) => {
  await openDonors(page, 1700)
  await choose(page, "tagged")
  await showMe(page).fill("board")
  await expectZz(page, ["ada", "bo", "cy"])
  await rows(page).filter({ hasText: nameOf("bo") }).getByTestId("row-name").click()

  const preview = page.getByTestId("donor-preview")
  await expect(preview).toContainText(nameOf("bo"))
  await preview.getByRole("link", { name: "Open profile" }).click()
  await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${idOf("bo")}`))
  await page.goBack()

  await expect(bar(page)).toBeVisible()
  await expect(listsButton(page)).toHaveAccessibleName(`Lists, ${TITLES.tagged} chosen`)
  await expect(showMe(page)).toHaveValue("board")
  await expect(count(page)).toHaveText(countLine(3))
  await expectZz(page, ["ada", "bo", "cy"])
  expect(await columnLabels(page)).toEqual(labelsOf(COLUMNS.tagged))
})

/* ───────── 7. A newer list than the page ───────── */

test("a person who newly matches shows when the list is read, and the count follows", async ({ page }) => {
  await openDonors(page)
  await expect(rows(page).first()).toBeVisible()

  // Added after the page read its people: the list knows her, the page does not yet.
  const newcomer = await insertPerson(NEWCOMER, [{ date: TODAY, amount: 40 }])
  await tagPerson(newcomer, tagIds.board as string)
  try {
    await choose(page, "tagged")
    await expect(async () => {
      const got = (await names(page)).filter((n) => n.startsWith(PREFIX)).sort()
      expect(got).toEqual([nameOf("ada"), nameOf("bo"), nameOf("cy"), NEWCOMER].sort())
    }).toPass({ timeout: 15_000 })
    await expect(count(page)).toHaveText(countLine(4))
    await expect(page.getByTestId("showing-line")).toHaveText("Showing 1–4 of 4")
  } finally {
    await deleteDonors([newcomer])
    created.delete(newcomer)
  }
})

/* ───────── 8. Needs attention ───────── */

test("a list naming a deleted tag: “This list needs attention.”, no rows, no count", async ({ page }) => {
  await openDonors(page)
  await choose(page, "attention")

  const panel = page.getByTestId("list-attention")
  await expect(panel).toBeVisible()
  await expect(panel).toContainText(LIST_WORDS.attentionTitle)
  await expect(panel).toContainText(LIST_WORDS.attentionBody)
  await expect(rows(page)).toHaveCount(0)
  await expect(count(page)).toHaveCount(0)
  await expect(page.getByTestId("showing-line")).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText("on this list")
  await reviewShot(page, "lists-t6-attention-1440")

  // Wide enough for the preview beside the list: a person picked before the list was chosen is not
  // left showing beside a list that shows no one.
  await page.getByTestId("list-show-everyone").click()
  await page.setViewportSize({ width: 1700, height: 900 })
  await rows(page).first().getByTestId("row-name").click()
  await expect(page.getByTestId("donor-preview")).toBeVisible()
  await choose(page, "attention")
  await expect(page.getByTestId("list-attention")).toBeVisible()
  await expect(page.getByTestId("donor-preview")).toHaveCount(0)
  // Nobody is listed, the tag's former people included.
  await expect(page.locator("body")).not.toContainText(nameOf("ada"))
})

/* ───────── 9. A remembered list that is gone ───────── */

test("a remembered list deleted meanwhile: back on Everyone with “That list is no longer here.”, once", async ({ page }) => {
  const doomed = await insertList({
    title: `${PREFIX} Doomed`,
    createdBy: ownerId,
    visibility: "private",
    criteria: criteriaOf.tagged as Criteria,
    columns: ["last_gift"],
    minutesAgo: 1,
  })
  await openDonors(page)
  await openPicker(page)
  await page.locator(`[data-testid="list-option"][data-list-id="${doomed}"]`).click()
  await expect(bar(page)).toBeVisible()
  await expectZz(page, ["ada", "bo", "cy"])

  await deleteReports([doomed])
  reportIds.delete(doomed)
  await page.reload()
  await expect(count(page)).toBeVisible()

  await expect(toastText(page, LIST_WORDS.gone)).toHaveCount(1)
  await expect(bar(page)).toHaveCount(0)
  await expect(suggestions(page)).toBeVisible()
  await expect(listsButton(page)).toHaveText(LIST_WORDS.button)
  await expect(count(page)).toHaveText(peopleCount(await orgDonorCount()))
  // It is forgotten: nothing asks for it again, so the message is not repeated.
  const remembered = await page.evaluate((key) => window.sessionStorage.getItem(key), LIST_STATE_KEY)
  expect(JSON.parse(remembered ?? "{}").list ?? null).toBeNull()
  await page.reload()
  await expect(count(page)).toBeVisible()
  await expect(rows(page).first()).toBeVisible()
  await expect(toastText(page, LIST_WORDS.gone)).toHaveCount(0)
})

/* ───────── 10. Another organisation ───────── */

test("another organisation's list id in the tab's memory opens nothing; its person never shows", async ({ page }) => {
  // The reads behind the page, asked directly.
  expect(await loadStoredReport(admin, orgId, otherOrg.listId)).toBeNull()
  expect(await loadStoredReport(admin, otherOrg.id, otherOrg.listId)).not.toBeNull()
  const everyone = await runMembers(admin, orgId, { criteria: { conditions: [] }, clock: clock() })
  expect(everyone.donorIds).not.toContain(otherOrg.donorId)
  expect(everyone.donorIds.length).toBe(await orgDonorCount())
  const looked = await runMembers(admin, orgId, { criteria: { conditions: [{ kind: "owner", who: ownerId }] }, clock: clock() })
  expect(looked.donorIds).not.toContain(otherOrg.donorId)
  expect(looked.donorIds).toContain(idOf("ada"))

  // The tab "remembers" their list.
  const remembered = serialiseListState({ ...DEFAULT_LIST_STATE, list: { id: otherOrg.listId, criteria: null, columns: null } })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(LIST_URL)
  await expect(count(page)).toBeVisible()
  await page.evaluate(([key, value]) => window.sessionStorage.setItem(key, value), [LIST_STATE_KEY, remembered] as const)
  await page.reload()
  await expect(count(page)).toBeVisible()

  await expect(toastText(page, LIST_WORDS.gone)).toHaveCount(1)
  await expect(bar(page)).toHaveCount(0)
  await expect(count(page)).toHaveText(peopleCount(await orgDonorCount()))
  await expect(page.locator("body")).not.toContainText(OTHER.donor)
  await expect(page.locator("body")).not.toContainText(OTHER.list)

  // Nor in the picker, nor by name.
  await openPicker(page)
  await expect(picker(page)).not.toContainText(OTHER.list)
  await page.keyboard.press("Escape")
  await showMe(page).fill("Quinn Elsewhere")
  await expect(page.getByTestId("donors-empty")).toBeVisible()
})

/* ───────── 11. Switch off ───────── */

test("with experience_v2 switched off the old list is back", async ({ page }) => {
  await setFeature(orgId, "experience_v2", false)
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(LIST_URL)
    await expect(page.getByRole("columnheader", { name: "Lifetime Amount" })).toBeVisible()
    await expect(page.getByTestId("donors-v2")).toHaveCount(0)
    await expect(page.getByTestId("lists-button")).toHaveCount(0)
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }
})

/* ───────── 12-17. Columns ───────── */

const columnsButton = (page: Page) => page.getByTestId("list-columns")
const columnsWindow = (page: Page) => page.getByTestId("columns-popover")
const columnTick = (page: Page, id: PartId | "person") => page.getByTestId(`column-${id}`)
const rowOf = (page: Page, key: PersonKey) => rows(page).filter({ hasText: nameOf(key) })

async function openColumns(page: Page) {
  await columnsButton(page).click()
  await expect(columnsWindow(page)).toBeVisible()
  await columnsWindow(page).evaluate((el) =>
    Promise.all((el.closest('[data-slot="popover-content"], [data-slot="sheet-content"]') ?? el).getAnimations().map((a) => a.finished))
  )
}

/** Neither the window nor the page's own scrolling area is wider than what shows. */
async function expectNoSidewaysScroll(page: Page, width: number) {
  const measure = () =>
    page.evaluate(() => {
      const doc = document.documentElement
      const box = document.querySelector<HTMLElement>('[data-slot="page-scroll"]')
      const over = box ? box.scrollWidth - box.clientWidth : 0
      // What sticks out, for the failure message: the elements whose right edge passes the box's.
      const culprits: string[] = []
      if (box && over > 0) {
        const edge = box.getBoundingClientRect().right
        for (const el of box.querySelectorAll<HTMLElement>("*")) {
          if (el.getBoundingClientRect().right > edge + 0.5 && !el.closest('[data-testid="donors-table"]')) {
            culprits.push(`${el.tagName.toLowerCase()}[${el.getAttribute("data-testid") ?? ""}].${String(el.className).slice(0, 60)}`)
          }
        }
      }
      return { doc: doc.scrollWidth - doc.clientWidth, box: over, culprits: culprits.slice(0, 6) }
    })
  await expect.poll(measure, { message: `sideways scroll at ${width}px` }).toEqual({ doc: 0, box: 0, culprits: [] })
}

test("Columns opens with Person fixed and the list's columns ticked, in three groups", async ({ page }) => {
  await openDonors(page)
  await choose(page, "tagged")
  await expect(columnsButton(page)).toHaveText(LIST_WORDS.columns)
  await openColumns(page)

  await expect(columnsWindow(page)).toContainText(LIST_WORDS.columnsHint)
  await expect(columnTick(page, "person")).toBeChecked()
  await expect(columnTick(page, "person")).toBeDisabled()
  for (const id of ["given_this_year", "last_gift", "lifetime", "first_gift", "stand", "owner", "tags", "email", "phone"] as const) {
    if (COLUMNS.tagged.includes(id)) await expect(columnTick(page, id)).toBeChecked()
    else await expect(columnTick(page, id)).not.toBeChecked()
    await expect(columnTick(page, id)).toBeEnabled()
  }
  // Meters are off for the run, so the Meter column is not offered.
  await expect(columnTick(page, "meter")).toHaveCount(0)
  for (const group of Object.values(LIST_WORDS.groups)) {
    await expect(columnsWindow(page).getByRole("group", { name: group })).toBeVisible()
  }
  // Nothing was changed, so the usual-columns button can be used, and the limit is not mentioned.
  await expect(page.getByTestId("columns-limit")).toHaveCount(0)

  await page.keyboard.press("Escape")
  await expect(columnsWindow(page)).toBeHidden()
  await expect(columnsButton(page)).toBeFocused()
})

test("ticking Tags, Lifetime giving, First gift, Email and Phone adds each column with the person's real values; the ninth is refused; the usual columns come back", async ({ page }) => {
  await openDonors(page)
  await choose(page, "tagged")
  await openColumns(page)

  // One at a time: the table follows at once, in the catalogue's order whatever order they are ticked in.
  await columnTick(page, "phone").click()
  expect(await columnLabels(page)).toEqual(labelsOf(["given_this_year", "last_gift", "owner", "phone"]))
  await columnTick(page, "tags").click()
  await columnTick(page, "lifetime").click()
  await columnTick(page, "email").click()
  await columnTick(page, "first_gift").click()
  const eight: PartId[] = ["given_this_year", "last_gift", "lifetime", "first_gift", "owner", "tags", "email", "phone"]
  expect(eight).toHaveLength(MAX_COLUMNS)
  expect(await columnLabels(page)).toEqual(labelsOf(eight))

  // At eight the rest cannot be ticked, and the reason is given and tied to them.
  const limit = page.getByTestId("columns-limit")
  await expect(limit).toHaveText(LIST_WORDS.columnsLimit)
  await expect(columnTick(page, "stand")).toBeDisabled()
  await expect(columnTick(page, "stand")).toHaveAttribute("aria-describedby", (await limit.getAttribute("id")) ?? "missing")
  await expect(columnTick(page, "phone")).toBeEnabled()
  await reviewShot(page, "lists-t7-columns-limit-1440")
  await page.keyboard.press("Escape")
  await expect(columnsWindow(page)).toBeHidden()

  // Ada: every figure as the database holds it.
  const ada = rowOf(page, "ada")
  await expect(ada.getByTestId("row-lifetime")).toHaveText("$610")
  await expect(ada.getByTestId("row-first-gift")).toHaveText(`$10 · Jun 15, ${YEAR - 2}`)
  await expect(ada.getByTestId("row-email")).toHaveText(ADA.email)
  await expect(ada.getByTestId("row-email")).toHaveAttribute("title", ADA.email)
  await expect(ada.getByTestId("row-phone")).toHaveText(ADA.phone)
  // Three tags: two chips A to Z, then "+1"; every name in the title.
  const tags = ada.getByTestId("row-tags")
  await expect(tags).toContainText(TAGS.alumni)
  await expect(tags).toContainText(TAGS.board)
  await expect(tags).toContainText("+1")
  await expect(tags.locator("[title]")).toHaveAttribute("title", [TAGS.alumni, TAGS.board, TAGS.monthly].join(", "))
  // Bo has one tag and one gift, this year.
  const bo = rowOf(page, "bo")
  await expect(bo.getByTestId("row-tags")).toHaveText(TAGS.board)
  await expect(bo.getByTestId("row-lifetime")).toHaveText("$100")
  await expect(bo.getByTestId("row-first-gift")).toContainText("$100 · ")
  // Cy has given nothing and has no address or number: a dash, read aloud as what it means.
  const cy = rowOf(page, "cy")
  await expect(cy.getByTestId("row-lifetime")).toContainText(LIST_WORDS.noGift)
  await expect(cy.getByTestId("row-first-gift")).toContainText(LIST_WORDS.noGift)
  await expect(cy.getByTestId("row-email")).toContainText("—")
  await expect(cy.getByTestId("row-phone")).toContainText("—")
  await expect(page.locator('[data-testid="donors-table"] .animate-pulse')).toHaveCount(0)

  // The list now differs from what is stored.
  await expect(page.getByTestId("list-bar-line")).toHaveText("Changed, not saved")
  await reviewShot(page, "lists-t7-eight-columns-1440")

  // Eight columns never make the page itself scroll sideways: the table scrolls in its own box.
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(rowOf(page, "ada")).toBeVisible()
    await expectNoSidewaysScroll(page, width)
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Unticking one frees a place.
  await openColumns(page)
  await columnTick(page, "phone").click()
  await expect(page.getByTestId("columns-limit")).toHaveCount(0)
  await expect(columnTick(page, "stand")).toBeEnabled()

  // Put back the usual columns (meters are off, so without Meter).
  await page.getByTestId("columns-usual").click()
  const usual: PartId[] = DEFAULT_COLUMNS.filter((id) => id !== "meter")
  expect(await columnLabels(page)).toEqual(labelsOf(usual))
  await expect(page.getByTestId("columns-usual")).toBeDisabled()
  // Back on the list's own columns is no change at all.
  for (const id of usual) if (!COLUMNS.tagged.includes(id)) await columnTick(page, id).click()
  for (const id of COLUMNS.tagged) if (!usual.includes(id)) await columnTick(page, id).click()
  expect(await columnLabels(page)).toEqual(labelsOf(COLUMNS.tagged))
  await expect(page.getByTestId("list-bar-line")).toHaveText("Made by you · Only me")
})

test("the chosen columns come back after Open profile and Back", async ({ page }) => {
  await openDonors(page, 1700)
  await choose(page, "tagged")
  await openColumns(page)
  await columnTick(page, "email").click()
  await page.keyboard.press("Escape")
  const withEmail: PartId[] = ["given_this_year", "last_gift", "owner", "email"]
  expect(await columnLabels(page)).toEqual(labelsOf(withEmail))

  await rowOf(page, "ada").getByTestId("row-name").click()
  await page.getByTestId("donor-preview").getByRole("link", { name: "Open profile" }).click()
  await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${idOf("ada")}`))
  await page.goBack()

  await expect(bar(page)).toBeVisible()
  await expect(rowOf(page, "ada").getByTestId("row-email")).toHaveText(ADA.email)
  expect(await columnLabels(page)).toEqual(labelsOf(withEmail))
  await expect(page.getByTestId("list-bar-line")).toHaveText("Changed, not saved")
})

test("a list stored with a column that no longer exists says so, and shows the rest", async ({ page }) => {
  await openDonors(page)
  await choose(page, "unknown")
  await expectZz(page, ["ada", "bo", "cy"])
  expect(await columnLabels(page)).toEqual(labelsOf(COLUMNS.unknown))
  await expect(page.getByTestId("list-note")).toHaveText(droppedLine(1))
  await expect(page.getByTestId("list-note")).toHaveText("1 column on this list is no longer available and was left out.")
  // It is not a change the person made.
  await expect(page.getByTestId("list-bar-line")).toHaveText("Made by you · Only me")
})

test("a list with no Last gift column opens A to Z", async ({ page }) => {
  await openDonors(page)
  await choose(page, "gave")
  await expect(rows(page).first()).toBeVisible()
  expect(await columnLabels(page)).toEqual(labelsOf(COLUMNS.gave))
  await expect(page.getByRole("columnheader", { name: "Person" })).toHaveAttribute("aria-sort", "ascending")
  const shown = await names(page)
  expect(shown.length).toBeGreaterThan(1)
  expect(shown).toEqual([...shown].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })))

  // With the column back, the list is by last gift again, newest first, as everywhere else.
  await openColumns(page)
  await columnTick(page, "last_gift").click()
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("sort-last-gift")).toBeVisible()
  await expect(page.getByRole("columnheader", { name: "Last gift" })).toHaveAttribute("aria-sort", "descending")
})

test("a column's figures are only ever this organisation's: another organisation's person gets none", async () => {
  const { loadPageValues } = await import("@/lib/catalogue/loaders")
  const parts: PartId[] = ["given_this_year", "lifetime", "first_gift", "tags", "email", "phone"]
  const values = await loadPageValues(admin, orgId, [idOf("ada"), otherOrg.donorId], parts, TODAY)
  for (const part of parts) {
    const record = values[part as keyof typeof values] as Record<string, unknown> | undefined
    expect(record, part).toBeDefined()
    expect(Object.keys(record ?? {}), part).toEqual([idOf("ada")])
  }
  expect(values.lifetime?.[idOf("ada")]).toBe(610)
  expect(values.given_this_year?.[idOf("ada")]).toBe(600)
  expect(values.first_gift?.[idOf("ada")]).toEqual({ date: LONG_AGO, amount: 10 })
  expect(values.tags?.[idOf("ada")]).toEqual([TAGS.alumni, TAGS.board, TAGS.monthly])
  expect(values.email?.[idOf("ada")]).toBe(ADA.email)
  // Asked as the other organisation, their own person is found (the read works) and ours is not.
  const theirs = await loadPageValues(admin, otherOrg.id, [idOf("ada"), otherOrg.donorId], ["lifetime", "tags"], TODAY)
  expect(Object.keys(theirs.lifetime ?? {})).toEqual([otherOrg.donorId])
  expect(theirs.tags?.[otherOrg.donorId]).toEqual([OTHER.tag])
})

/* ───────── 18-29. Making, changing and saving a list ───────── */

const REPORTS_URL = "/dashboard?view=saved-reports"
const barLine = (page: Page) => page.getByTestId("list-bar-line")
const saveButton = (page: Page) => page.getByTestId("list-save")
const undoButton = (page: Page) => page.getByTestId("list-undo")
const moreButton = (page: Page) => page.getByTestId("list-more")
const menuItem = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true })
const conditionsWindow = (page: Page) => page.getByTestId("conditions-dialog")
const conditionRow = (dialog: Locator, kind: string) => dialog.locator(`li[data-testid="condition-row"][data-kind="${kind}"]`)
const nameWindow = (page: Page) => page.getByTestId("name-list-dialog")
const nameInput = (page: Page) => page.getByTestId("name-list-input")
const USUAL: PartId[] = DEFAULT_COLUMNS.filter((id) => id !== "meter")

/** Lists the later tests make through the screen. */
const made = { saved: "", team: "", keyboard: "" }
const MADE = { saved: `${PREFIX} Saved from Donors`, renamed: `${PREFIX} Renamed here`, team: `${PREFIX} Team list`, keyboard: `${PREFIX} Keyboard list` }

/** A saved list as the database holds it now; null when it is gone. */
async function storedList(id: string) {
  const stored = await loadStoredReport(admin, orgId, id)
  if (!stored) return null
  const kind = classifyStored(stored)
  return {
    title: stored.title,
    createdBy: stored.createdBy,
    visibility: stored.visibility,
    listColumns: stored.listColumns,
    exportColumns: stored.selectedColumns,
    criteria: kind.kind === "live" ? kind.criteria : null,
  }
}

async function ownListsTitled(title: string): Promise<string[]> {
  return selectIds(
    admin.from("saved_reports").select("id").eq("organization_id", orgId).eq("created_by_user_id", ownerId).eq("title", title),
    "saved_reports"
  )
}

async function sharesOf(id: string): Promise<string[]> {
  const { data, error } = await admin.from("report_shares").select("user_id").eq("report_id", id)
  if (error) throw new Error(`report_shares: ${error.message}`)
  return (data ?? []).map((r) => (r as { user_id: string }).user_id)
}

/** Chooses a saved list by its id (for lists made during the run). */
async function chooseId(page: Page, id: string, title: string) {
  await openPicker(page)
  await page.locator(`[data-testid="list-option"][data-list-id="${id}"]`).click()
  await expect(picker(page)).toBeHidden()
  await expect(bar(page)).toBeVisible()
  await expect(listsButton(page)).toContainText(title.slice(0, 20))
}

/** Switches the Board tag on the plain Donors screen, as a person would. */
async function switchOnBoardTag(page: Page) {
  await showMe(page).fill("Board")
  await page.getByTestId("filter-suggestion").filter({ hasText: `Tagged ${TAGS.board}` }).click()
  await expectZz(page, ["ada", "bo", "cy"])
}

async function newList(page: Page): Promise<Locator> {
  await openPicker(page)
  await page.getByTestId("lists-new").click()
  const dialog = conditionsWindow(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("heading", { name: LIST_WORDS.whoTitle })).toBeVisible()
  await expect(dialog).toContainText(LIST_WORDS.whoDescription)
  return dialog
}

async function openMore(page: Page) {
  await moreButton(page).click()
  await expect(page.getByRole("menu")).toBeVisible()
  await settled(page)
}

/** Waits for every fade that ends (windows, menus) to end, so a picture is not taken half-way through one. */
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

/** Escape, and wait until the menu has gone and handed focus back (a click before that can be undone by it). */
async function closeMore(page: Page) {
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(moreButton(page)).toBeFocused()
}

async function changeWho(page: Page): Promise<Locator> {
  await openMore(page)
  await menuItem(page, LIST_WORDS.changeWho).click()
  const dialog = conditionsWindow(page)
  await expect(dialog).toBeVisible()
  return dialog
}

async function tickColumn(page: Page, id: PartId) {
  await openColumns(page)
  await columnTick(page, id).click()
  await page.keyboard.press("Escape")
  await expect(columnsWindow(page)).toBeHidden()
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
  return browser.newContext({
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
}

test("New list with nothing added shows everyone as “Not saved yet”; Save as a list proposes “Everyone”", async ({ page }) => {
  await openDonors(page)
  const dialog = await newList(page)
  await expect(dialog.locator('li[data-testid="condition-row"]')).toHaveCount(0)
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()

  await expect(bar(page)).toBeVisible()
  await expect(bar(page)).toHaveAttribute("aria-label", `List: ${LIST_WORDS.newListName}`)
  await expect(barLine(page)).toHaveText("Not saved yet")
  await expect(listsButton(page)).toContainText(LIST_WORDS.newListName)
  await expect(count(page)).toHaveText(countLine(await orgDonorCount()))
  await expect(suggestions(page)).toHaveCount(0)
  await expect(saveButton(page)).toHaveText(LIST_WORDS.saveAs)
  await expect(undoButton(page)).toHaveCount(0)

  // An unsaved list offers only Change who is on it.
  await openMore(page)
  await expect(page.getByRole("menuitem")).toHaveText([LIST_WORDS.changeWho])
  await closeMore(page)

  await saveButton(page).click()
  await expect(nameWindow(page).getByRole("heading", { name: LIST_WORDS.nameTitle })).toBeVisible()
  await expect(nameInput(page)).toHaveValue("Everyone")
  await settled(page)
  await reviewShot(page, "lists-t8-name-1440")
  await nameWindow(page).getByRole("button", { name: LIST_WORDS.cancel, exact: true }).click()
  await expect(nameWindow(page)).toBeHidden()
  await expect(barLine(page)).toHaveText("Not saved yet")
})

test("New list while “Tagged Zz24 Board” is on starts with that condition", async ({ page }) => {
  await openDonors(page)
  await switchOnBoardTag(page)
  const dialog = await newList(page)
  const row = conditionRow(dialog, "tagged")
  await expect(row).toHaveCount(1)
  await expect(row.getByRole("checkbox", { name: TAGS.board, exact: true })).toBeChecked()
  await expect(dialog.locator('li[data-testid="condition-row"]')).toHaveCount(1)
  await settled(page)
  await reviewShot(page, "lists-t8-who-1440")
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()

  await expectZz(page, ["ada", "bo", "cy"])
  await expect(count(page)).toHaveText(countLine(3))
  await expect(barLine(page)).toHaveText("Not saved yet")
  // The tag is now the list's condition, not a second way of narrowing.
  await expect(page.getByTestId("filter-suggestion")).toHaveCount(0)
  await reviewShot(page, "lists-t8-unsaved-1440")
  await saveButton(page).click()
  await expect(nameInput(page)).toHaveValue(`Tagged ${TAGS.board}`)
})

test("a new list not saved yet comes back after Open profile and Back", async ({ page }) => {
  await openDonors(page, 1700)
  await switchOnBoardTag(page)
  const dialog = await newList(page)
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  await expectZz(page, ["ada", "bo", "cy"])
  await expect(barLine(page)).toHaveText("Not saved yet")
  await rows(page).filter({ hasText: nameOf("bo") }).getByTestId("row-name").click()

  const preview = page.getByTestId("donor-preview")
  await expect(preview).toContainText(nameOf("bo"))
  await preview.getByRole("link", { name: "Open profile" }).click()
  await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${idOf("bo")}`))
  await page.goBack()

  // Still the unsaved list: its bar, its people and its count, and nothing said about leaving it.
  await expect(bar(page)).toBeVisible()
  await expect(bar(page)).toHaveAttribute("aria-label", `List: ${LIST_WORDS.newListName}`)
  await expect(barLine(page)).toHaveText("Not saved yet")
  await expect(saveButton(page)).toHaveText(LIST_WORDS.saveAs)
  await expectZz(page, ["ada", "bo", "cy"])
  await expect(count(page)).toHaveText(countLine(3))
  await expect(page.getByTestId("filter-suggestion")).toHaveCount(0)
})

test("Save as a list: named, private, in the picker, and in Reports under the same name", async ({ page }) => {
  await openDonors(page)
  await switchOnBoardTag(page)
  const dialog = await newList(page)
  await dialog.getByTestId("conditions-submit").click()
  await expectZz(page, ["ada", "bo", "cy"])

  await saveButton(page).click()
  // An empty name is refused in the window.
  await nameInput(page).fill("   ")
  await nameWindow(page).getByRole("button", { name: LIST_WORDS.save, exact: true }).click()
  await expect(nameWindow(page).getByRole("alert")).toHaveText("Enter a name of 1 to 120 characters.")
  expect(await ownListsTitled(MADE.saved)).toEqual([])

  await nameInput(page).fill(MADE.saved)
  await nameInput(page).press("Enter")
  await expect(nameWindow(page)).toBeHidden()
  await expect(toastText(page, savedToast(MADE.saved))).toBeVisible()
  await expect(toastText(page, `Saved “${MADE.saved}”. Only you can see it until you share it.`)).toBeVisible()

  // The same people stay on screen, now as the saved list.
  await expect(barLine(page)).toHaveText("Made by you · Only me")
  await expect(listsButton(page)).toContainText(MADE.saved.slice(0, 20))
  await expect(saveButton(page)).toHaveCount(0)
  await expectZz(page, ["ada", "bo", "cy"])

  const ids = await ownListsTitled(MADE.saved)
  expect(ids).toHaveLength(1)
  made.saved = ids[0]
  reportIds.add(made.saved)
  const stored = await storedList(made.saved)
  expect(stored?.visibility).toBe("private")
  expect(stored?.createdBy).toBe(ownerId)
  expect(stored?.listColumns).toEqual(USUAL)
  expect(stored?.criteria).toEqual({ conditions: [{ kind: "tagged", tagIds: [tagIds.board] }] })

  // In the picker, under Your lists, and chosen.
  await openPicker(page)
  const mine = picker(page).getByRole("group", { name: LIST_WORDS.yourLists })
  const row = mine.locator(`[data-testid="list-option"][data-list-id="${made.saved}"]`)
  await expect(row).toHaveAttribute("aria-current", "true")
  await expect(row).toContainText("Only me")
  await page.keyboard.press("Escape")

  // And it is a report in Reports, under the same name.
  await page.goto(REPORTS_URL)
  await expect(page.getByTestId("saved-list").getByTestId("report-list-row").filter({ hasText: MADE.saved })).toHaveCount(1)
})

test("the maker changes columns and people and saves; the teammate's next load shows both", async ({ page, browser }) => {
  made.team = await insertList({
    title: MADE.team,
    createdBy: ownerId,
    visibility: "shared",
    criteria: { conditions: [{ kind: "tagged", tagIds: [tagIds.board ?? ""] }] },
    columns: ["last_gift"],
    minutesAgo: 1,
  })
  await openDonors(page)
  await chooseId(page, made.team, MADE.team)
  await expectZz(page, ["ada", "bo", "cy"])
  await expect(barLine(page)).toHaveText("Made by you · Everyone on the team")

  await tickColumn(page, "email")
  const dialog = await changeWho(page)
  await expect(conditionRow(dialog, "tagged")).toHaveCount(1)
  await dialog.getByTestId("add-condition").click()
  await menuItem(page, "Looked after by").click()
  await expect(conditionRow(dialog, "owner")).toHaveCount(1)
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()

  // Board members you look after: Ada.
  await expectZz(page, ["ada"])
  await expect(count(page)).toHaveText(countLine(1))
  await expect(barLine(page)).toHaveText("Changed, not saved")
  await expect(saveButton(page)).toHaveText(LIST_WORDS.saveChanges)
  await expect(undoButton(page)).toHaveText(LIST_WORDS.undo)
  await reviewShot(page, "lists-t8-changed-1440")
  // Nothing is stored until Save changes.
  expect((await storedList(made.team))?.listColumns).toEqual(["last_gift"])

  await saveButton(page).click()
  await expect(toastText(page, LIST_WORDS.savedShared)).toBeVisible()
  await expect(barLine(page)).toHaveText("Made by you · Everyone on the team")
  await expect(saveButton(page)).toHaveCount(0)
  await expect(undoButton(page)).toHaveCount(0)
  await expectZz(page, ["ada"])
  expect(await columnLabels(page)).toEqual(labelsOf(["last_gift", "email"]))

  const stored = await storedList(made.team)
  expect(stored?.listColumns).toEqual(["last_gift", "email"])
  expect(stored?.criteria).toEqual({
    conditions: [
      { kind: "tagged", tagIds: [tagIds.board] },
      { kind: "owner", who: ownerId },
    ],
  })
  expect(stored?.visibility).toBe("shared")
  expect(stored?.title).toBe(MADE.team)

  // The teammate, the next time they load it.
  const context = await teammateContext(browser)
  try {
    const theirs = await context.newPage()
    await openDonors(theirs)
    await chooseId(theirs, made.team, MADE.team)
    await expectZz(theirs, ["ada"])
    expect(await columnLabels(theirs)).toEqual(labelsOf(["last_gift", "email"]))
    await expect(barLine(theirs)).toContainText("· Shared with you")
    await expect(saveButton(theirs)).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test("Undo changes puts the stored columns and people back", async ({ page }) => {
  const before = await storedList(made.team)
  await openDonors(page)
  await chooseId(page, made.team, MADE.team)
  await expectZz(page, ["ada"])

  await tickColumn(page, "phone")
  const dialog = await changeWho(page)
  await conditionRow(dialog, "owner").getByRole("button", { name: /^Remove/ }).click()
  await expect(conditionRow(dialog, "owner")).toHaveCount(0)
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  await expectZz(page, ["ada", "bo", "cy"])
  expect(await columnLabels(page)).toEqual(labelsOf(["last_gift", "email", "phone"]))
  await expect(barLine(page)).toHaveText("Changed, not saved")

  await undoButton(page).click()
  await expectZz(page, ["ada"])
  expect(await columnLabels(page)).toEqual(labelsOf(["last_gift", "email"]))
  await expect(barLine(page)).toHaveText("Made by you · Everyone on the team")
  await expect(saveButton(page)).toHaveCount(0)
  await expect(undoButton(page)).toHaveCount(0)
  expect(await storedList(made.team)).toEqual(before)
})

test("a teammate's shared list offers Save a copy, not Save changes; the original is untouched", async ({ page }) => {
  const before = await storedList(listOf("teammateShared"))
  const copyTitle = copyName(TITLES.teammateShared)
  await openDonors(page)
  await choose(page, "teammateShared")
  await expectZz(page, ["ada", "bo", "cy"])

  // Not the maker: no Rename, Share or Delete.
  await openMore(page)
  await expect(page.getByRole("menuitem")).toHaveText([LIST_WORDS.changeWho, LIST_WORDS.saveCopy, LIST_WORDS.exportList])
  await closeMore(page)

  await tickColumn(page, "email")
  await expect(barLine(page)).toHaveText("Changed, not saved")
  await expect(saveButton(page)).toHaveText(LIST_WORDS.saveCopy)
  await expect(undoButton(page)).toBeVisible()
  await saveButton(page).click()
  await expect(nameInput(page)).toHaveValue(copyTitle)
  await nameWindow(page).getByRole("button", { name: LIST_WORDS.save, exact: true }).click()
  await expect(nameWindow(page)).toBeHidden()
  await expect(toastText(page, savedToast(copyTitle))).toBeVisible()

  // The copy is yours and private, with the columns and people on screen.
  await expect(barLine(page)).toHaveText("Made by you · Only me")
  await expect(listsButton(page)).toContainText(copyTitle.slice(0, 20))
  const ids = await ownListsTitled(copyTitle)
  expect(ids).toHaveLength(1)
  reportIds.add(ids[0])
  const copy = await storedList(ids[0])
  expect(copy?.visibility).toBe("private")
  expect(copy?.listColumns).toEqual(["last_gift", "email"])
  expect(copy?.criteria).toEqual(before?.criteria)
  expect(await sharesOf(ids[0])).toEqual([])

  expect(await storedList(listOf("teammateShared"))).toEqual(before)
})

test("in Reports, Save changes on a list keeps its columns", async ({ page }) => {
  const before = await storedList(made.team)
  expect(before?.listColumns).toEqual(["last_gift", "email"])
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${REPORTS_URL}&reportId=${made.team}`)
  const answer = page.getByTestId("answer-live")
  await expect(answer).toBeVisible()
  await answer.getByTestId("change-conditions").click()
  const dialog = conditionsWindow(page)
  // Reports keeps its own words for the same window.
  await expect(dialog.getByRole("heading", { name: "Who is in this report" })).toBeVisible()
  await conditionRow(dialog, "owner").getByRole("button", { name: /^Remove/ }).click()
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  await answer.getByTestId("save-changes").click()

  await expect
    .poll(async () => (await storedList(made.team))?.criteria)
    .toEqual({ conditions: [{ kind: "tagged", tagIds: [tagIds.board] }] })
  const after = await storedList(made.team)
  expect(after?.listColumns).toEqual(["last_gift", "email"])
  expect(after?.visibility).toBe("shared")
})

test("in Reports, choosing export columns on a list keeps its columns", async ({ page }) => {
  const before = await storedList(made.team)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${REPORTS_URL}&reportId=${made.team}`)
  const answer = page.getByTestId("answer-live")
  await expect(answer).toBeVisible()
  await answer.getByTestId("export-report").click()
  const dialog = page.getByTestId("export-report-dialog")
  await expect(dialog).toBeVisible()
  // One column fewer than what is stored.
  await dialog.getByRole("checkbox", { checked: true }).first().uncheck()
  const download = page.waitForEvent("download")
  await dialog.getByRole("button", { name: "Export", exact: true }).click()
  await download
  await expect(dialog).toBeHidden()

  await expect.poll(async () => (await storedList(made.team))?.exportColumns).not.toEqual(before?.exportColumns)
  const after = await storedList(made.team)
  expect(after?.listColumns).toEqual(["last_gift", "email"])
  expect(after?.criteria).toEqual(before?.criteria)
})

test("Rename, Share (three ways) and Delete from More, worded for a list; Delete lands on Everyone", async ({ page }) => {
  await openDonors(page)
  await chooseId(page, made.saved, MADE.saved)
  await expectZz(page, ["ada", "bo", "cy"])
  await openMore(page)
  await expect(page.getByRole("menuitem")).toHaveText([
    LIST_WORDS.changeWho,
    LIST_WORDS.rename,
    LIST_WORDS.share,
    LIST_WORDS.saveCopy,
    LIST_WORDS.exportList,
    LIST_WORDS.delete,
  ])
  await expect(moreButton(page)).toHaveAttribute("aria-label", LIST_WORDS.moreLabel)
  await reviewShot(page, "lists-t8-more-1440")

  // Rename.
  await menuItem(page, LIST_WORDS.rename).click()
  const rename = page.getByTestId("rename-report-dialog")
  await expect(rename.getByRole("heading", { name: "Rename this list" })).toBeVisible()
  await rename.getByLabel("Name").fill(MADE.renamed)
  await rename.getByRole("button", { name: "Save", exact: true }).click()
  await expect(rename).toBeHidden()
  await expect(listsButton(page)).toContainText(MADE.renamed.slice(0, 20))
  await expect(bar(page)).toHaveAttribute("aria-label", `List: ${MADE.renamed}`)
  expect((await storedList(made.saved))?.title).toBe(MADE.renamed)
  await expectZz(page, ["ada", "bo", "cy"])

  // Share: everyone, then one person, then only me.
  const share = page.getByTestId("share-report-dialog")
  async function shareAs(label: string, pick?: string) {
    await openMore(page)
    await menuItem(page, LIST_WORDS.share).click()
    await expect(share.getByRole("heading", { name: "Share this list" })).toBeVisible()
    await expect(share.getByRole("group", { name: "Who can see this list" })).toBeVisible()
    await share.getByRole("radio", { name: label, exact: true }).check()
    if (pick) await share.getByRole("checkbox", { name: pick, exact: true }).check()
    await share.getByRole("button", { name: "Save", exact: true }).click()
    await expect(share).toBeHidden()
  }
  await shareAs("Everyone on the team")
  await expect(barLine(page)).toHaveText("Made by you · Everyone on the team")
  expect((await storedList(made.saved))?.visibility).toBe("shared")
  await shareAs("Specific people", TEAMMATE.fullName)
  await expect(barLine(page)).toHaveText("Made by you · Shared with 1")
  expect((await storedList(made.saved))?.visibility).toBe("specific")
  expect(await sharesOf(made.saved)).toEqual([teammateId])
  await shareAs("Only me")
  await expect(barLine(page)).toHaveText("Made by you · Only me")
  expect((await storedList(made.saved))?.visibility).toBe("private")
  // Sharing changed nothing else.
  expect((await storedList(made.saved))?.listColumns).toEqual(USUAL)

  // Delete.
  await openMore(page)
  await menuItem(page, LIST_WORDS.delete).click()
  const del = page.getByTestId("delete-report-dialog")
  await expect(del.getByRole("heading", { name: `Delete “${MADE.renamed}”?` })).toBeVisible()
  await del.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(del).toBeHidden()
  await expect(toastText(page, deletedToast(MADE.renamed))).toBeVisible()
  await expect(bar(page)).toHaveCount(0)
  await expect(listsButton(page)).toHaveText(LIST_WORDS.button)
  await expect(count(page)).toHaveText(peopleCount(await orgDonorCount()))
  await expect(page.getByText(/^Left “/)).toHaveCount(0)
  expect(await storedList(made.saved)).toBeNull()
  await openPicker(page)
  await expect(page.locator(`[data-testid="list-option"][data-list-id="${made.saved}"]`)).toHaveCount(0)
})

test("leaving an unsaved list, or unsaved changes, says so once; Go back restores it", async ({ page }) => {
  await openDonors(page)
  // A saved list left as it is: nothing is said.
  await choose(page, "tagged")
  await page.getByTestId("list-show-everyone").click()
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByText(/^Left “/)).toHaveCount(0)

  // A list never saved.
  await switchOnBoardTag(page)
  const dialog = await newList(page)
  await dialog.getByTestId("conditions-submit").click()
  await expectZz(page, ["ada", "bo", "cy"])
  await showMe(page).fill("Boardtwo")
  await expectZz(page, ["bo"])
  await page.getByTestId("list-show-everyone").click()
  await expect(bar(page)).toHaveCount(0)
  const left = toastText(page, leftToast(LIST_WORDS.newListName))
  await expect(left).toBeVisible()
  await expect(left).toHaveCount(1)
  await page.getByRole("button", { name: LIST_WORDS.goBack, exact: true }).click()
  await expect(bar(page)).toBeVisible()
  await expect(barLine(page)).toHaveText("Not saved yet")
  await expect(showMe(page)).toHaveValue("Boardtwo")
  await expectZz(page, ["bo"])
  await showMe(page).fill("")
  await expectZz(page, ["ada", "bo", "cy"])

  // Unsaved changes to a saved list, left by choosing another.
  await choose(page, "tagged")
  // Go back took the first message away; leaving the unsaved list again says it once more.
  await expect(toastText(page, leftToast(LIST_WORDS.newListName))).toHaveCount(1)
  await tickColumn(page, "email")
  await expect(barLine(page)).toHaveText("Changed, not saved")
  await choose(page, "owner")
  await expect(toastText(page, leftToast(TITLES.tagged))).toBeVisible()
  const taggedGoBack = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: leftToast(TITLES.tagged) })
    .getByRole("button", { name: LIST_WORDS.goBack, exact: true })
  await taggedGoBack.click()
  await expect(listsButton(page)).toContainText(TITLES.tagged.slice(0, 20))
  await expect(barLine(page)).toHaveText("Changed, not saved")
  expect(await columnLabels(page)).toEqual(labelsOf([...COLUMNS.tagged, "email"]))

  // Choosing the same list again puts the stored one back, and says so too.
  await expect(taggedGoBack).toHaveCount(0)
  await openPicker(page)
  await option(page, "tagged").click()
  await expect(picker(page)).toBeHidden()
  await expect(barLine(page)).toHaveText("Made by you · Only me")
  expect(await columnLabels(page)).toEqual(labelsOf(COLUMNS.tagged))
  await expect(taggedGoBack).toBeVisible()
})

test("a list that cannot be read does not lose unsaved work: the message offers Go back", async ({ page }) => {
  // The read of people by conditions not saved yet (its request alone carries conditions and no name or columns).
  let failing = true
  await page.route("**/dashboard**", async (route) => {
    const request = route.request()
    const body = request.postData() ?? ""
    const preview =
      request.method() === "POST" &&
      Boolean(request.headers()["next-action"]) &&
      body.includes('"conditions"') &&
      !body.includes('"title"') &&
      !body.includes('"listColumns"')
    if (failing && preview) await route.abort()
    else await route.continue()
  })
  const goBack = (text: string) =>
    page.locator("[data-sonner-toast]").filter({ hasText: text }).getByRole("button", { name: LIST_WORDS.goBack, exact: true })

  // A list never saved.
  await openDonors(page)
  await switchOnBoardTag(page)
  const fresh = await newList(page)
  await fresh.getByTestId("conditions-submit").click()
  await expect(fresh).toBeHidden()
  await expect(toastText(page, LIST_WORDS.loadError)).toBeVisible()
  await expect(bar(page)).toHaveCount(0)
  failing = false
  await goBack(LIST_WORDS.loadError).click()
  await expect(bar(page)).toBeVisible()
  await expect(barLine(page)).toHaveText("Not saved yet")
  await expectZz(page, ["ada", "bo", "cy"])
  await page.getByTestId("list-show-everyone").click()
  await expect(bar(page)).toHaveCount(0)

  // A saved list whose people were changed, with a column changed too.
  await choose(page, "tagged")
  await tickColumn(page, "email")
  failing = true
  const dialog = await changeWho(page)
  await dialog.getByTestId("add-condition").click()
  await menuItem(page, "Looked after by").click()
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  await expect(toastText(page, LIST_WORDS.loadError).last()).toBeVisible()
  failing = false
  await goBack(LIST_WORDS.loadError).last().click()
  await expect(listsButton(page)).toContainText(TITLES.tagged.slice(0, 20))
  await expect(barLine(page)).toHaveText("Changed, not saved")
  await expectZz(page, ["ada"])
  expect(await columnLabels(page)).toEqual(labelsOf([...COLUMNS.tagged, "email"]))
})

test("a save that carries 9 columns, or a column that does not exist, is refused by the server", async ({ page }) => {
  const before = await storedList(listOf("tagged"))
  let carry: string[] = []
  let altered = 0
  // The screen cannot ask for this, so the request is rewritten on its way out.
  await page.route("**/dashboard**", async (route) => {
    const request = route.request()
    const body = request.postData() ?? ""
    if (request.method() === "POST" && request.headers()["next-action"] && /"listColumns":\[[^\]]*\]/.test(body)) {
      altered += 1
      await route.continue({ postData: body.replace(/"listColumns":\[[^\]]*\]/, `"listColumns":${JSON.stringify(carry)}`) })
      return
    }
    await route.continue()
  })

  await openDonors(page)
  await choose(page, "tagged")
  await tickColumn(page, "email")
  await expect(saveButton(page)).toHaveText(LIST_WORDS.saveChanges)

  carry = ["given_this_year", "last_gift", "lifetime", "first_gift", "stand", "owner", "tags", "email", "phone"]
  expect(carry.length).toBe(MAX_COLUMNS + 1)
  await saveButton(page).click()
  await expect(toastText(page, LIST_WORDS.saveError)).toBeVisible()
  expect(altered).toBe(1)
  await expect(barLine(page)).toHaveText("Changed, not saved")
  expect(await storedList(listOf("tagged"))).toEqual(before)

  carry = ["last_gift", "birthday"]
  await saveButton(page).click()
  await expect.poll(() => altered).toBe(2)
  await expect(toastText(page, LIST_WORDS.saveError).first()).toBeVisible()
  await expect(barLine(page)).toHaveText("Changed, not saved")
  expect(await storedList(listOf("tagged"))).toEqual(before)

  // And a list made from this one (Save a copy, the same write as Save as a list): the window stays open with the reason.
  carry = ["given_this_year", "last_gift", "lifetime", "first_gift", "stand", "owner", "tags", "email", "phone"]
  const title = `${PREFIX} Never saved`
  await openMore(page)
  await menuItem(page, LIST_WORDS.saveCopy).click()
  await nameInput(page).fill(title)
  await nameWindow(page).getByRole("button", { name: LIST_WORDS.save, exact: true }).click()
  await expect(nameWindow(page).getByRole("alert")).toHaveText(LIST_WORDS.saveError)
  await expect(nameWindow(page)).toBeVisible()
  expect(altered).toBe(3)
  expect(await ownListsTitled(title)).toEqual([])
})

test("keyboard only: open the picker, choose, open Columns, tick, save", async ({ page }) => {
  made.keyboard = await insertList({
    title: MADE.keyboard,
    createdBy: ownerId,
    visibility: "private",
    criteria: { conditions: [{ kind: "tagged", tagIds: [tagIds.board ?? ""] }] },
    columns: ["last_gift"],
    minutesAgo: 0,
  })
  await openDonors(page)

  const focused = (attr: string) => page.evaluate((a) => document.activeElement?.getAttribute(a) ?? null, attr)
  async function pressUntil(key: string, attr: string, value: string, most = 40) {
    for (let i = 0; i < most; i++) {
      if ((await focused(attr)) === value) return
      await page.keyboard.press(key)
    }
    expect(await focused(attr), `${key} never reached ${attr}=${value}`).toBe(value)
  }

  await pressUntil("Tab", "data-testid", "lists-button")
  await page.keyboard.press("Enter")
  await expect(picker(page)).toBeVisible()
  await expect(picker(page).locator('[aria-busy="true"]')).toHaveCount(0)
  await pressUntil("ArrowDown", "data-list-id", made.keyboard)
  await page.keyboard.press("Enter")
  await expect(picker(page)).toBeHidden()
  await expect(bar(page)).toBeVisible()
  await expectZz(page, ["ada", "bo", "cy"])

  await pressUntil("Tab", "data-testid", "list-columns")
  await page.keyboard.press("Enter")
  await expect(columnsWindow(page)).toBeVisible()
  await pressUntil("Tab", "data-testid", "column-email")
  await page.keyboard.press("Space")
  await expect(columnTick(page, "email")).toBeChecked()
  await page.keyboard.press("Escape")
  await expect(columnsWindow(page)).toBeHidden()
  await expect(columnsButton(page)).toBeFocused()

  await page.keyboard.press("Tab")
  expect(await focused("data-testid")).toBe("list-save")
  await page.keyboard.press("Enter")
  await expect(toastText(page, LIST_WORDS.saved)).toBeVisible()
  await expect(barLine(page)).toHaveText("Made by you · Only me")
  expect((await storedList(made.keyboard))?.listColumns).toEqual(["last_gift", "email"])
})

/* ───────── 30-32. The list's file ───────── */

const CSV_HEADER = "ID,External ID,Name,Email,State,Billing Address,Total Giving,Last Donation Date,Last Donation Amount,Notes"
const tick = (page: Page, key: PersonKey) => page.getByRole("checkbox", { name: `Select ${nameOf(key)}`, exact: true })

/** Today's header: the fixed columns, then the organisation's custom fields in their order. */
async function todaysHeader(): Promise<string> {
  const { data, error } = await admin
    .from("custom_field_definitions")
    .select("label")
    .eq("org_id", orgId)
    .order("sort_order")
    .order("created_at")
  if (error) throw new Error(`custom_field_definitions: ${error.message}`)
  return [CSV_HEADER, ...(data ?? []).map((f) => (f as { label: string }).label)].join(",")
}

/**
 * The requests that ask for a batch of a list's file. The table's own column figures also send
 * `parts`, fifty ids at most, so the file's action is told by a request with more ids than that,
 * and every request to that action is one batch: how many people each one asked for.
 */
function watchExportBatches(page: Page): { sizes: () => number[] } {
  const seen: Array<{ action: string; ids: number }> = []
  page.on("request", (request: Request) => {
    const action = request.headers()["next-action"]
    const body = request.postData() ?? ""
    if (request.method() === "POST" && action && body.includes('"parts"')) {
      seen.push({ action, ids: (body.match(/[0-9a-f]{8}-[0-9a-f-]{27}/g) ?? []).length })
    }
  })
  return {
    sizes: () => {
      const file = seen.find((r) => r.ids > 50)?.action
      return seen.filter((r) => r.action === file).map((r) => r.ids)
    },
  }
}

async function downloaded(page: Page, press: () => Promise<void>): Promise<{ name: string; lines: string[] }> {
  const waiting = page.waitForEvent("download")
  await press()
  const file = await waiting
  const lines = readFileSync(await file.path(), "utf8").split("\n")
  return { name: file.suggestedFilename(), lines }
}

const lineOf = (lines: string[], key: PersonKey): string => {
  const line = lines.find((l) => l.startsWith(`${idOf(key)},`))
  if (!line) throw new Error(`${key} is not in the file`)
  return line
}

test("Export this list writes everyone on it to one file: today's columns, then the list's own", async ({ page }) => {
  test.setTimeout(120_000)
  const total = await orgDonorCount()
  expect(total).toBeGreaterThan(500)
  const batches = watchExportBatches(page)

  await openDonors(page)
  await choose(page, "everyone")
  await expect(count(page)).toHaveText(countLine(total))
  // Columns chosen on screen go in the file, saved or not; typed words do not narrow it.
  await openColumns(page)
  for (const id of ["given_this_year", "tags", "phone"] as const) await columnTick(page, id).click()
  await page.keyboard.press("Escape")
  await expect(columnsWindow(page)).toBeHidden()
  await showMe(page).fill("Boardone")
  await expectZz(page, ["ada"])

  const file = await downloaded(page, async () => {
    await openMore(page)
    await menuItem(page, LIST_WORDS.exportList).click()
  })
  await expect(toastText(page, exportedToast(total))).toBeVisible()
  expect(file.name).toBe(`vantage-zz24-everyone-with-contact-${TODAY}.csv`)

  // Last gift is in today's file already; the others follow it in the catalogue's order.
  expect(file.lines[0]).toBe(`${await todaysHeader()},Given This Year,Owner,Tags,Phone`)
  expect(file.lines.filter((l) => /^[0-9a-f-]{36},/.test(l))).toHaveLength(total)
  expect(new Set(file.lines.slice(1).map((l) => l.slice(0, 36))).size).toBe(total)
  // Five hundred people a request, one request after another.
  const sizes = batches.sizes()
  expect(sizes).toHaveLength(Math.ceil(total / 500))
  expect(Math.max(...sizes)).toBe(500)
  expect(sizes.reduce((a, b) => a + b, 0)).toBe(total)

  const tags = [TAGS.alumni, TAGS.board, TAGS.monthly].join("; ")
  expect(lineOf(file.lines, "ada")).toMatch(new RegExp(`,600,[^,]+,${tags},${ADA.phone}$`))
  // The owner by full name, never "You"; no tags and no phone are empty cells.
  expect(lineOf(file.lines, "bo").endsWith(`,100,${TEAMMATE.fullName},${TAGS.board},`)).toBe(true)
  expect(lineOf(file.lines, "eli").endsWith(",0,,,")).toBe(true)
  expect(lineOf(file.lines, "ada")).not.toContain(",You,")
})

test("ticked people in a list export the list's columns too", async ({ page }) => {
  await openDonors(page)
  await choose(page, "tagged")
  await expectZz(page, ["ada", "bo", "cy"])
  await tick(page, "ada").click()
  await tick(page, "bo").click()
  await expect(page.getByTestId("bulk-count")).toHaveText("2 selected")

  const file = await downloaded(page, () => page.getByTestId("bulk-export").click())
  await expect(toastText(page, exportedToast(2))).toBeVisible()
  expect(file.name).toBe(`vantage-donors-${TODAY}.csv`)
  expect(file.lines).toHaveLength(3)
  expect(file.lines[0]).toBe(`${await todaysHeader()},Given This Year,Owner`)
  expect(lineOf(file.lines, "bo").endsWith(`,100,${TEAMMATE.fullName}`)).toBe(true)
  expect(lineOf(file.lines, "ada")).toMatch(/,600,[^,]+$/)
})

test("with no list chosen the ticked export is today's file exactly", async ({ page }) => {
  const batches: string[] = []
  page.on("request", (request: Request) => {
    if (request.method() === "POST" && request.headers()["next-action"] && (request.postData() ?? "").includes('"parts"')) {
      batches.push(request.postData() ?? "")
    }
  })
  await openDonors(page)
  await showMe(page).fill("Zz24 Board")
  await expectZz(page, ["ada", "bo", "cy"])
  await tick(page, "ada").click()
  await tick(page, "bo").click()

  const file = await downloaded(page, () => page.getByTestId("bulk-export").click())
  await expect(toastText(page, "Exported 2 people")).toBeVisible()
  expect(file.name).toBe(`vantage-donors-${TODAY}.csv`)
  // Today's columns and nothing after them, from today's request.
  const header = await todaysHeader()
  expect(file.lines[0]).toBe(header)
  expect(file.lines).toHaveLength(3)
  const cells = header.split(",").length
  expect(lineOf(file.lines, "ada").split(",")).toHaveLength(cells)
  expect(batches).toEqual([])
})

/* ───────── 34-36. A phone, and the pictures for review ───────── */

const WIDTHS = [375, 768, 1024, 1440] as const
const phoneBar = (page: Page) => page.locator('[data-slot="phone-bar"]')
const sheetOf = (inside: Locator) => inside.locator('xpath=ancestor::*[@data-slot="sheet-content"]')
const EMPTY_TITLE = `${PREFIX} No one yet`

async function boxOf(target: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await target.boundingBox()
  if (!box) throw new Error("not on the page")
  return box
}

/** A list no one is on (nobody has given this much). */
async function emptyList(): Promise<string> {
  return insertList({
    title: EMPTY_TITLE,
    createdBy: ownerId,
    visibility: "private",
    criteria: { conditions: [{ kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: 99_999_999 } }] },
    columns: ["last_gift"],
    minutesAgo: 1,
  })
}

/** Next's development badge sits over the bottom-left corner in development only; it would be in the pictures and take presses. */
async function hideDevBadge(page: Page) {
  await page.addInitScript(() => {
    const hide = new CSSStyleSheet()
    hide.replaceSync("nextjs-portal{display:none!important}")
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, hide]
  })
}

test("on a phone: Lists is full width above Show me, the picker and Columns rise from the bottom, the bar wraps, the last row clears the bottom bar", async ({ page }) => {
  const WIDTH = 375
  const HEIGHT = 900
  await hideDevBadge(page)
  await openDonors(page, WIDTH)
  await expect(phoneBar(page)).toBeVisible()

  // The Lists button: edge to edge of the page's column, above Show me.
  const button = await boxOf(listsButton(page))
  const input = await boxOf(showMe(page))
  expect(button.x).toBeLessThanOrEqual(input.x + 1)
  expect(button.x + button.width).toBeGreaterThanOrEqual(input.x + input.width - 1)
  expect(button.y + button.height).toBeLessThanOrEqual(input.y)
  expect(button.height).toBeGreaterThanOrEqual(44)

  // The picker: a sheet across the bottom of the screen, its last row clear of the edge.
  await openPicker(page)
  const pickerSheet = await boxOf(sheetOf(picker(page)))
  expect(pickerSheet.x).toBe(0)
  expect(pickerSheet.width).toBe(WIDTH)
  expect(Math.round(pickerSheet.y + pickerSheet.height)).toBe(HEIGHT)
  expect(pickerSheet.height).toBeLessThanOrEqual(HEIGHT * 0.85 + 1)
  const scroller = sheetOf(picker(page)).locator(".overflow-y-auto")
  await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  const lastRow = await boxOf(picker(page).locator("[data-picker-item]").last())
  expect(lastRow.y + lastRow.height).toBeLessThanOrEqual(HEIGHT - 16)
  for (const row of await picker(page).locator("[data-picker-item]").all()) {
    expect((await boxOf(row)).height).toBeGreaterThanOrEqual(44)
  }
  await option(page, "everyone").click()
  await expect(picker(page)).toBeHidden()
  await expect(bar(page)).toBeVisible()

  // The bar wraps inside the screen: every control whole, nothing pushing the page sideways.
  for (const control of [columnsButton(page), moreButton(page), page.getByTestId("list-show-everyone")]) {
    const box = await boxOf(control)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(WIDTH)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  await expectNoSidewaysScroll(page, WIDTH)

  // Columns: a sheet too; a tick changes the table behind it.
  await openColumns(page)
  const columnsSheet = await boxOf(sheetOf(columnsWindow(page)))
  expect(columnsSheet.x).toBe(0)
  expect(columnsSheet.width).toBe(WIDTH)
  expect(Math.round(columnsSheet.y + columnsSheet.height)).toBe(HEIGHT)
  const columnsScroller = sheetOf(columnsWindow(page)).locator(".overflow-y-auto")
  await columnsScroller.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  const lastTick = await boxOf(columnTick(page, "phone"))
  expect(lastTick.y + lastTick.height).toBeLessThanOrEqual(HEIGHT - 16)
  await columnTick(page, "phone").click()
  await page.keyboard.press("Escape")
  await expect(columnsWindow(page)).toBeHidden()
  expect(await columnLabels(page)).toEqual(labelsOf([...COLUMNS.everyone, "phone"]))
  await expect(barLine(page)).toHaveText("Changed, not saved")
  // Save changes and Undo changes have joined the bar: still inside the screen.
  for (const control of [saveButton(page), undoButton(page), moreButton(page)]) {
    const box = await boxOf(control)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(WIDTH)
  }
  await expectNoSidewaysScroll(page, WIDTH)

  // The end of a full page of the list: the last row and the pager sit above the bottom bar.
  await page.locator('[data-slot="page-scroll"]').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  const barTop = (await boxOf(phoneBar(page))).y
  const table = await boxOf(page.getByTestId("donors-table"))
  expect(table.y + table.height).toBeLessThanOrEqual(barTop)
  const last = await boxOf(rows(page).last())
  expect(last.y + last.height).toBeLessThanOrEqual(barTop)
})

/**
 * The states Enzo looks at, at four widths: the picker, the bar for a saved, a changed and an
 * unsaved list, Columns at its limit, a list that needs attention and a list no one is on.
 * Each width is a new tab, so nothing is remembered from the one before.
 */
async function reviewPictures(context: BrowserContext, theme: "light" | "dark", emptyId: string) {
  for (const width of WIDTHS) {
    const page = await context.newPage()
    await page.addInitScript((t) => window.localStorage.setItem("theme", t), theme)
    await hideDevBadge(page)
    const shot = async (state: string) => {
      await settled(page)
      await reviewShot(page, `lists-${state}-${theme}-${width}`)
    }

    await openDonors(page, width)
    await openPicker(page)
    await shot("picker")
    await option(page, "tagged").click()
    await expect(picker(page)).toBeHidden()
    await expectZz(page, ["ada", "bo", "cy"])
    await shot("bar-saved")

    await openColumns(page)
    for (const id of ["tags", "lifetime", "first_gift", "email", "phone"] as const) await columnTick(page, id).click()
    await expect(page.getByTestId("columns-limit")).toBeVisible()
    await shot("columns-limit")
    await page.keyboard.press("Escape")
    await expect(columnsWindow(page)).toBeHidden()
    await expect(barLine(page)).toHaveText("Changed, not saved")
    await expect(page.locator('[data-testid="donors-table"] .animate-pulse')).toHaveCount(0)
    await shot("bar-changed")
    await undoButton(page).click()
    await expect(barLine(page)).toHaveText("Made by you · Only me")

    await openPicker(page)
    await option(page, "attention").click()
    await expect(page.getByTestId("list-attention")).toBeVisible()
    await shot("attention")

    await openPicker(page)
    await page.locator(`[data-testid="list-option"][data-list-id="${emptyId}"]`).click()
    await expect(page.getByTestId("list-empty")).toBeVisible()
    await shot("empty")

    const dialog = await newList(page)
    await dialog.getByTestId("conditions-submit").click()
    await expect(dialog).toBeHidden()
    await expect(barLine(page)).toHaveText("Not saved yet")
    await expect(rows(page).first()).toBeVisible()
    await shot("bar-unsaved")
    await page.close()
  }
}

test("review pictures, light: picker, the three bars, Columns at its limit, needs attention, empty, at four widths", async ({ context }) => {
  test.setTimeout(240_000)
  await reviewPictures(context, "light", await emptyList())
})

test.describe("review pictures, dark", () => {
  test.use({ colorScheme: "dark" })
  test("the same states in dark", async ({ context }) => {
    test.setTimeout(240_000)
    const { data } = await admin.from("saved_reports").select("id").eq("organization_id", orgId).eq("title", EMPTY_TITLE).maybeSingle()
    await reviewPictures(context, "dark", (data as { id: string } | null)?.id ?? (await emptyList()))
  })
})
