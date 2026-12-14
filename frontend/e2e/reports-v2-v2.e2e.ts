import { readFileSync } from "node:fs"

import { expect, test, type Download, type Locator, type Page } from "@playwright/test"

import { money, shortDate } from "@/lib/donor-profile/format"
import { addMonths, localDate } from "@/lib/home/week"
import { setMeterCapacity } from "@/lib/meter/service"
import { REPORT_COLUMN_CONFIG } from "@/lib/reports/run-filter-query"
import { canSee, splitLists, toListItem } from "@/lib/reports-v2/access"
import { SUGGESTIONS, buildFilterCriteria, compile, resolvePeriod } from "@/lib/reports-v2/criteria"
import {
  FIRST_ROWS,
  PAGE_SIZE,
  csvFileName,
  fixedCopyLine,
  parseCsv,
  proposedName,
  showingLine,
  showingRange,
  understoodLine,
  visibilityLabel,
  type Resolve,
} from "@/lib/reports-v2/results"
import {
  exportTable,
  listStoredReports,
  loadFolders,
  loadMemberIds,
  loadShares,
  loadStoredReport,
  loadTags,
  loadTeam,
  runCriteria,
} from "@/lib/reports-v2/service"
import { DEFAULT_EXPORT_COLUMNS, type Criteria, type Lookups, type ReportListItem, type Visibility } from "@/lib/reports-v2/types"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Reports (`/dashboard?view=saved-reports`) against the local stack.
 *
 * The suite inserts its own people into the sample organisation, named "Zz12 ...",
 * two tags and a folder named "Zz12 ...", and a temporary second organisation
 * ("Zz12 Other Organisation") with its own person, tag, folder and report. Halfway
 * through it adds a teammate (TEAMMATE) and the stored reports that need one. All of
 * it is removed afterwards, also after a failure; a crashed earlier run is cleaned up
 * at the start. Saved reports are removed by id, by a "Zz12" title, by the one
 * suggestion title the suite saves, and by `created_at` after the run started.
 * `touchpoint_meter` is off except inside the test that needs it; both switches go
 * back to what they were afterwards and `experience_v2` is left off, as every other
 * suite expects.
 *
 * Dates: the server works out "today" in the browser's time zone, and the browser
 * runs on this machine, so the fixtures are built from this machine's local date
 * with the same pure date helpers the screen uses. Every gift date is fixed relative
 * to TODAY so the designed people are in or out of each suggestion on any day of the
 * year (including January and the first of a month).
 *
 * The tests run in order and share state: the first half has one login (the owner);
 * `ensureTeam()` then adds the teammate and the stored reports for the second half.
 */

const PREFIX = "Zz12"
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter"] as const
const PAGE_URL = "/dashboard?view=saved-reports"
/** Rows written from here on are this run's (a little slack for clock skew). */
const SUITE_STARTED = new Date(Date.now() - 60_000).toISOString()

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)
const YEAR = Number(TODAY.slice(0, 4))
const MONTH_START = `${TODAY.slice(0, 7)}-01`
/** Day `day` of the calendar month `k` months before this one. */
const monthsBack = (k: number, day: "01" | "15") => `${addMonths(MONTH_START, -k).slice(0, 7)}-${day}`
/** Far enough back to be nobody's "first gift this month" and outside every suggestion's window. */
const LONG_AGO = `${YEAR - 2}-06-15`
const LAST_YEAR_END = `${YEAR - 1}-11-15`

const TEAMMATE = {
  email: "zz12-teammate@example.test",
  /** `loadTeam` reads `user_metadata.full_name`; the page shows the first name. */
  fullName: "Tessa Teammate",
  firstName: "Tessa",
}

const OTHER_ORG = `${PREFIX} Other Organisation`
const OTHER = {
  donor: `${PREFIX} Quinn Elsewhere`,
  tag: `${PREFIX} Elsewhere tag`,
  folder: `${PREFIX} Elsewhere folder`,
  report: `${PREFIX} Elsewhere report`,
}

const TAGS = { board: `${PREFIX} Board`, volunteer: `${PREFIX} Volunteer` } as const
type TagKey = keyof typeof TAGS
const FOLDER = `${PREFIX} Folder`
const FOLDER_TWO = `${PREFIX} Folder Two`

const FORMULA_STREET = "=SUM(1+1)"
const FORMULA_MAILING = "@Zz12 Mailing"

type PersonKey =
  | "yearEnd"
  | "yearEndAndNow"
  | "firstToday"
  | "monthlyMissed"
  | "monthlySteady"
  | "over500"
  | "exactly500"
  | "formula"
  | "boardTeammate"
  | "boardNoOne"
  | "ready"
  | "late"

type Gift = { date: string; amount: number }
type Owner = "you" | "teammate" | null

interface PersonFixture {
  first: string
  last: string
  gifts: Gift[]
  tags: TagKey[]
  owner: Owner
  extra?: Record<string, unknown>
}

/*
 * Who each suggestion must list (see SUGGESTION_PEOPLE):
 *   yearEnd        a gift last Nov 15, nothing this year           → in "gave last year-end, not yet this year"
 *   yearEndAndNow  the same plus a gift today                      → out of it
 *   firstToday     one gift, today                                 → in "first gift this month"
 *   monthlyMissed  a gift on the 15th of months M−8 … M−3          → in "monthly givers who missed" (Home's rule)
 *   monthlySteady  a gift on the 1st of months M−8 … M−1           → out of it (not quiet for three months)
 *   over500 / exactly500  $750 / $500 today, plus a small gift two years ago (so not a first gift this month)
 */
const PEOPLE: Record<PersonKey, PersonFixture> = {
  yearEnd: { first: "Yara", last: "Yearend", gifts: [{ date: LAST_YEAR_END, amount: 300 }], tags: [], owner: null },
  yearEndAndNow: {
    first: "Yves",
    last: "Yearendnow",
    gifts: [
      { date: LAST_YEAR_END, amount: 300 },
      { date: TODAY, amount: 200 },
    ],
    tags: [],
    owner: null,
  },
  firstToday: { first: "Fern", last: "Firsttoday", gifts: [{ date: TODAY, amount: 100 }], tags: [], owner: null },
  monthlyMissed: {
    first: "Mona",
    last: "Missed",
    gifts: [3, 4, 5, 6, 7, 8].map((k) => ({ date: monthsBack(k, "15"), amount: 50 })),
    tags: [],
    owner: null,
  },
  monthlySteady: {
    first: "Milo",
    last: "Steady",
    gifts: [1, 2, 3, 4, 5, 6, 7, 8].map((k) => ({ date: monthsBack(k, "01"), amount: 50 })),
    tags: [],
    owner: null,
  },
  over500: {
    first: "Otto",
    last: "Overfive",
    gifts: [
      { date: LONG_AGO, amount: 10 },
      { date: TODAY, amount: 750 },
    ],
    tags: [],
    owner: null,
  },
  exactly500: {
    first: "Ezra",
    last: "Exactfive",
    gifts: [
      { date: LONG_AGO, amount: 10 },
      { date: TODAY, amount: 500 },
    ],
    tags: [],
    owner: null,
  },
  formula: {
    first: "Fay",
    last: "Formula",
    gifts: [{ date: LONG_AGO, amount: 25 }],
    tags: ["board"],
    owner: "you",
    extra: {
      billing_address: FORMULA_STREET,
      city: "Zz12ville",
      state: "NE",
      zip: "68001",
      mailing_address: FORMULA_MAILING,
      mailing_city: "Zz12 Mailtown",
    },
  },
  boardTeammate: { first: "Bea", last: "Boardmate", gifts: [], tags: ["board"], owner: "teammate" },
  boardNoOne: { first: "Ben", last: "Boardnone", gifts: [], tags: ["board"], owner: null },
  ready: {
    first: "Rhea",
    last: "Ready",
    gifts: [
      { date: LONG_AGO, amount: 10 },
      { date: TODAY, amount: 40 },
    ],
    tags: ["volunteer"],
    owner: null,
  },
  late: { first: "Lars", last: "Late", gifts: [], tags: ["volunteer"], owner: null },
}
const PERSON_KEYS = Object.keys(PEOPLE) as PersonKey[]
const nameOf = (key: PersonKey) => `${PREFIX} ${PEOPLE[key].first} ${PEOPLE[key].last}`

const SUGGESTION_PEOPLE: Record<string, { in: PersonKey[]; out: PersonKey[] }> = {
  year_end_not_yet: { in: ["yearEnd"], out: ["yearEndAndNow", "firstToday", "over500", "exactly500"] },
  first_gift_this_month: { in: ["firstToday"], out: ["yearEnd", "yearEndAndNow", "over500", "exactly500", "ready", "monthlySteady"] },
  monthly_missed: { in: ["monthlyMissed"], out: ["monthlySteady", "yearEnd", "firstToday"] },
}

/** The one suggestion the suite saves; its name holds no tag or teammate, so it is known before the run. */
const YEAR_END = SUGGESTIONS.find((s) => s.id === "year_end_not_yet")
if (!YEAR_END) throw new Error("The year-end suggestion is missing")
const YEAR_END_TITLE = proposedName(
  YEAR_END.criteria,
  { viewerId: "", team: [], tags: [], clock: { today: TODAY, fiscalYearStartMonth: 1 }, fields: [] },
  (p) => resolvePeriod(p, { today: TODAY, fiscalYearStartMonth: 1 })
)

// ── Module state (filled in beforeAll; read by every test) ──────────────────

let orgId = ""
let ownerId = ""
let teammateId = ""
let fiscalMonth = 1
const ids: Partial<Record<PersonKey, string>> = {}
const tagIds: Partial<Record<TagKey, string>> = {}
let folderId = ""
const otherOrg = { id: "", donorId: "", tagId: "", folderId: "", reportId: "" }
/** Every saved report this file created or saw the screen create, so afterAll removes them. */
const reportIds = new Set<string>()
/** Every donor id this file created in the sample organisation. */
const created = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()

/** Stored-report fixtures of the second half (see ensureTeam). */
const stored = {
  fixedNoMaker: "",
  fixedMine: "",
  teammateShared: "",
  teammateSpecific: "",
  teammatePrivate: "",
}
const STORED_TITLES = {
  fixedNoMaker: `${PREFIX} Fixed copy, no maker`,
  fixedMine: `${PREFIX} Fixed copy`,
  teammateShared: `${PREFIX} Tessa team-wide`,
  teammateSpecific: `${PREFIX} Tessa for you`,
  teammatePrivate: `${PREFIX} Tessa private`,
}
const FIXED_CSV = `Name,City,Amount\n${PREFIX} Alpha,Springfield,100\n${PREFIX} Beta,=Shelbyville,200`

/** Reports saved through the screen during the run. */
const saved = {
  live: { id: "", title: "", criteria: { conditions: [] } as Criteria },
}

const idOf = (key: PersonKey): string => {
  const id = ids[key]
  if (!id) throw new Error(`Fixture ${key} was not created`)
  return id
}
const tagOf = (key: TagKey): string => {
  const id = tagIds[key]
  if (!id) throw new Error(`Tag ${key} was not created`)
  return id
}

/* ───────── Fixtures ───────── */

async function deleteDonors(donorIds: string[]) {
  assertLocalStack()
  if (donorIds.length === 0) return
  for (let i = 0; i < donorIds.length; i += 100) {
    const chunk = donorIds.slice(i, i + 100)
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

async function selectIds(
  query: PromiseLike<{ data: Array<{ id: string }> | null; error: { message: string } | null }>,
  what: string
): Promise<string[]> {
  const { data, error } = await query
  if (error) throw new Error(`${what}: ${error.message}`)
  return (data ?? []).map((r) => r.id)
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
  // Their reports first: the maker column is set to null when the login goes, which would make them everyone's.
  const theirs = await selectIds(admin.from("saved_reports").select("id").eq("created_by_user_id", id), "saved_reports")
  await deleteReports(theirs)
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

  const orgs = await selectIds(admin.from("organizations").select("id").eq("name", OTHER_ORG), "organizations")
  for (const org of orgs) {
    await deleteDonors(await selectIds(admin.from("donors").select("id").eq("org_id", org), "donors"))
    await deleteReports(await selectIds(admin.from("saved_reports").select("id").eq("organization_id", org), "saved_reports"))
    const tags = await selectIds(admin.from("tags").select("id").eq("organization_id", org), "tags")
    if (tags.length > 0) {
      const dt = await admin.from("donor_tags").delete().in("tag_id", tags)
      if (dt.error) throw new Error(`donor_tags: ${dt.error.message}`)
      const t = await admin.from("tags").delete().in("id", tags)
      if (t.error) throw new Error(`tags: ${t.error.message}`)
    }
    const f = await admin.from("report_folders").delete().eq("organization_id", org)
    if (f.error) throw new Error(`report_folders: ${f.error.message}`)
    const { error } = await admin.from("organizations").delete().eq("id", org)
    if (error) throw new Error(`organizations: ${error.message}`)
  }
  otherOrg.id = ""

  // Saved reports: by id, by title, by maker and date.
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
  if (ownerId) {
    for (const id of await selectIds(
      admin.from("saved_reports").select("id").eq("organization_id", orgId).eq("created_by_user_id", ownerId).eq("title", YEAR_END_TITLE),
      "saved_reports"
    )) {
      found.add(id)
    }
  }
  await removeTeammate()
  await deleteReports([...found])
  reportIds.clear()

  const folders = await admin.from("report_folders").delete().eq("organization_id", orgId).ilike("name", `${PREFIX} %`)
  if (folders.error) throw new Error(`report_folders: ${folders.error.message}`)

  const tags = await selectIds(
    admin.from("tags").select("id").eq("organization_id", orgId).ilike("name", `${PREFIX} %`),
    "tags"
  )
  if (tags.length > 0) {
    const dt = await admin.from("donor_tags").delete().in("tag_id", tags)
    if (dt.error) throw new Error(`donor_tags: ${dt.error.message}`)
    const t = await admin.from("tags").delete().in("id", tags)
    if (t.error) throw new Error(`tags: ${t.error.message}`)
  }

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
    if (before === null) {
      await admin.from("org_features").delete().eq("org_id", orgId).eq("feature_key", key)
    } else {
      await setFeature(orgId, key, before)
    }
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

async function insertGift(donorId: string, gift: Gift, org = orgId): Promise<string> {
  assertLocalStack()
  const { data, error } = await admin
    .from("donations")
    .insert({ org_id: org, donor_id: donorId, amount: gift.amount, date: gift.date })
    .select("id")
    .single()
  if (error || !data) throw new Error(`donations: ${error?.message}`)
  return (data as { id: string }).id
}

async function insertTag(name: string, org: string): Promise<string> {
  const { data, error } = await admin.from("tags").insert({ organization_id: org, name }).select("id").single()
  if (error || !data) throw new Error(`tags: ${error?.message}`)
  return (data as { id: string }).id
}

async function insertFolder(name: string, org: string): Promise<string> {
  const { data, error } = await admin.from("report_folders").insert({ organization_id: org, name }).select("id").single()
  if (error || !data) throw new Error(`report_folders: ${error?.message}`)
  return (data as { id: string }).id
}

/** The `filter_criteria` of a live v2 report, built by the slice's own writer. */
function liveFilterCriteria(criteria: Criteria, visibility: Visibility): Record<string, unknown> {
  const clock = { today: TODAY, fiscalYearStartMonth: fiscalMonth }
  return buildFilterCriteria({
    criteria,
    compiled: compile(criteria, clock),
    rowCount: 0,
    summary: "",
    visibility,
    exportColumns: [...DEFAULT_EXPORT_COLUMNS],
  })
}

async function insertReport(row: {
  org?: string
  title: string
  createdBy: string | null
  visibility: Visibility
  content?: string
  filterCriteria?: Record<string, unknown>
}): Promise<string> {
  assertLocalStack()
  const org = row.org ?? orgId
  const { data, error } = await admin
    .from("saved_reports")
    .insert({
      organization_id: org,
      title: row.title,
      type: "CSV",
      query: "",
      content: row.content ?? null,
      created_by_user_id: row.createdBy,
      visibility: row.visibility,
      filter_criteria: row.filterCriteria ?? {},
    })
    .select("id")
    .single()
  if (error || !data) throw new Error(`saved_reports: ${error?.message}`)
  const id = (data as { id: string }).id
  if (org === orgId) reportIds.add(id)
  return id
}

type ReportSnapshot = {
  organization_id: string | null
  title: string
  type: string | null
  content: string | null
  visibility: string
  folder_id: string | null
  created_by_user_id: string | null
  filter_criteria: unknown
}

/** A saved report as stored, by id only (any organisation); null when it does not exist. */
async function reportSnapshot(id: string): Promise<ReportSnapshot | null> {
  const { data, error } = await admin
    .from("saved_reports")
    .select("organization_id, title, type, content, visibility, folder_id, created_by_user_id, filter_criteria")
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(`saved_reports: ${error.message}`)
  return (data as ReportSnapshot | null) ?? null
}

async function createdAtOf(id: string): Promise<string> {
  const { data, error } = await admin.from("saved_reports").select("created_at").eq("id", id).single()
  if (error || !data) throw new Error(`saved_reports: ${error?.message}`)
  return (data as { created_at: string }).created_at
}

/** "Made by you · Dec 4", as `madeByLine` writes the date: the stored timestamp's date part. */
const listDate = (createdAt: string) => shortDate(createdAt.slice(0, 10), TODAY)

/** The owner's reports with this title made since the run started. */
async function ownReportsTitled(title: string): Promise<string[]> {
  return selectIds(
    admin
      .from("saved_reports")
      .select("id")
      .eq("organization_id", orgId)
      .eq("created_by_user_id", ownerId)
      .eq("title", title)
      .gte("created_at", SUITE_STARTED),
    "saved_reports"
  )
}

async function sharing(id: string): Promise<{ visibility: string | null; users: string[] }> {
  const snap = await reportSnapshot(id)
  const { data, error } = await admin.from("report_shares").select("user_id").eq("report_id", id)
  if (error) throw new Error(`report_shares: ${error.message}`)
  return { visibility: snap?.visibility ?? null, users: ((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id).sort() }
}

async function memberCount(): Promise<number> {
  const { count, error } = await admin
    .from("organization_members")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
  if (error || count === null) throw new Error(`organization_members: ${error?.message}`)
  return count
}

async function savedReportCount(): Promise<number> {
  const { count, error } = await admin
    .from("saved_reports")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
  if (error || count === null) throw new Error(`saved_reports: ${error?.message}`)
  return count
}

/** The words the page's sentences use, read the same way the server reads them. */
async function words(): Promise<{ lookups: Lookups; resolve: Resolve }> {
  const [team, tags] = await Promise.all([loadTeam(admin, orgId, { onUnknownName: "placeholder" }), loadTags(admin, orgId)])
  const clock = { today: TODAY, fiscalYearStartMonth: fiscalMonth }
  // The suite makes no field condition, so no field's name is needed.
  return { lookups: { viewerId: ownerId, team, tags, clock, fields: [] }, resolve: (p) => resolvePeriod(p, clock) }
}

/** A list item with only what `visibilityLabel` reads filled in. */
function labelFor(visibility: Visibility, sharedWithCount: number): string {
  const item: ReportListItem = {
    id: "",
    title: "",
    createdAt: "",
    madeBy: null,
    mine: true,
    canManage: true,
    visibility,
    sharedWithCount,
    sharedWith: [],
    folderId: null,
    kind: "live",
  }
  return visibilityLabel(item)
}

/** Second half: the teammate, their reports, the fixed copies, and the teammate's person. Runs once. */
async function ensureTeam() {
  if (teammateId) return
  assertLocalStack()
  const { data, error } = await admin.auth.admin.createUser({
    email: TEAMMATE.email,
    email_confirm: true,
    user_metadata: { full_name: TEAMMATE.fullName },
  })
  if (error || !data.user) throw new Error(`auth user: ${error?.message}`)
  teammateId = data.user.id
  const member = await admin.from("organization_members").insert({ user_id: teammateId, organization_id: orgId, role: "member" })
  if (member.error) throw new Error(`organization_members: ${member.error.message}`)

  const assign = await admin.from("donors").update({ assigned_to: teammateId }).eq("id", idOf("boardTeammate")).eq("org_id", orgId)
  if (assign.error) throw new Error(`donors: ${assign.error.message}`)

  const board: Criteria = { conditions: [{ kind: "tagged", tagIds: [tagOf("board")] }] }
  stored.fixedNoMaker = await insertReport({ title: STORED_TITLES.fixedNoMaker, createdBy: null, visibility: "shared", content: FIXED_CSV })
  stored.fixedMine = await insertReport({ title: STORED_TITLES.fixedMine, createdBy: ownerId, visibility: "private", content: FIXED_CSV })
  stored.teammateShared = await insertReport({
    title: STORED_TITLES.teammateShared,
    createdBy: teammateId,
    visibility: "shared",
    filterCriteria: liveFilterCriteria(board, "shared"),
  })
  stored.teammateSpecific = await insertReport({
    title: STORED_TITLES.teammateSpecific,
    createdBy: teammateId,
    visibility: "specific",
    content: FIXED_CSV,
  })
  const share = await admin.from("report_shares").insert({ report_id: stored.teammateSpecific, user_id: ownerId })
  if (share.error) throw new Error(`report_shares: ${share.error.message}`)
  stored.teammatePrivate = await insertReport({
    title: STORED_TITLES.teammatePrivate,
    createdBy: teammateId,
    visibility: "private",
    filterCriteria: liveFilterCriteria(board, "private"),
  })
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

  tagIds.board = await insertTag(TAGS.board, orgId)
  tagIds.volunteer = await insertTag(TAGS.volunteer, orgId)
  folderId = await insertFolder(FOLDER, orgId)

  for (const key of PERSON_KEYS) {
    const p = PEOPLE[key]
    const last = p.gifts.reduce<Gift | null>((a, g) => (a === null || g.date > a.date ? g : a), null)
    ids[key] = await insertDonor({
      display_name: nameOf(key),
      first_name: `${PREFIX} ${p.first}`,
      last_name: p.last,
      assigned_to: p.owner === "you" ? ownerId : null,
      last_donation_date: last?.date ?? null,
      last_donation_amount: last?.amount ?? null,
      total_lifetime_value: p.gifts.reduce((s, g) => s + g.amount, 0),
      ...p.extra,
    })
    for (const gift of p.gifts) await insertGift(idOf(key), gift)
    for (const tag of p.tags) {
      const { error } = await admin.from("donor_tags").insert({ donor_id: idOf(key), tag_id: tagOf(tag) })
      if (error) throw new Error(`donor_tags: ${error.message}`)
    }
  }

  // A full meter for "Ready to ask".
  {
    const cap = await setMeterCapacity(admin, { orgId, donorId: idOf("ready"), userId: ownerId, capacity: 10 })
    if (!cap.ok) throw new Error(cap.message)
    const full = await admin.from("donor_meters").update({ carried_points: 10 }).eq("donor_id", idOf("ready")).eq("org_id", orgId)
    if (full.error) throw new Error(`donor_meters: ${full.error.message}`)
  }

  // Another organisation with a person, a tag, a folder and a report the owner must never see.
  {
    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !org) throw new Error(`organizations: ${error?.message}`)
    otherOrg.id = (org as { id: string }).id
    otherOrg.donorId = await insertDonor(
      {
        display_name: OTHER.donor,
        first_name: "Quinn",
        last_name: "Elsewhere",
        assigned_to: ownerId,
        last_donation_date: TODAY,
        last_donation_amount: 999,
      },
      otherOrg.id
    )
    await insertGift(otherOrg.donorId, { date: TODAY, amount: 999 }, otherOrg.id)
    otherOrg.tagId = await insertTag(OTHER.tag, otherOrg.id)
    const dt = await admin.from("donor_tags").insert({ donor_id: otherOrg.donorId, tag_id: otherOrg.tagId })
    if (dt.error) throw new Error(`donor_tags: ${dt.error.message}`)
    otherOrg.folderId = await insertFolder(OTHER.folder, otherOrg.id)
    otherOrg.reportId = await insertReport({
      org: otherOrg.id,
      title: OTHER.report,
      createdBy: null,
      visibility: "shared",
      filterCriteria: liveFilterCriteria({ conditions: [{ kind: "tagged", tagIds: [otherOrg.tagId] }] }, "shared"),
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
  // Scout's window would ask a model: answer with an empty stream. Only the POST; history stays real.
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
      : route.continue()
  )
})

test.describe.configure({ mode: "serial" })

/* ───────── Page helpers ───────── */

/** Opens Reports and waits until it has loaded (the skeleton carries the same test id with aria-busy). */
async function openPage(page: Page, width = 1440, url = PAGE_URL) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  await waitLoaded(page)
}

async function waitLoaded(page: Page) {
  await expect(page.locator('[data-testid="reports-v2"]:not([aria-busy="true"])')).toBeVisible()
  await expect(page.getByRole("heading", { name: "Saved reports", level: 2 })).toBeVisible()
}

const toastText = (page: Page, text: string) => page.getByText(text, { exact: true }).first()

const savedList = (page: Page) => page.getByTestId("saved-list")
const sharedList = (page: Page) => page.getByTestId("shared-list")
/** A report's row in a list, by its exact name. */
const listRow = (list: Locator, title: string) =>
  list.getByTestId("report-list-row").filter({ has: list.page().getByRole("button", { name: title, exact: true }) })
const savedRow = (page: Page, title: string) => listRow(savedList(page), title)
const sharedRow = (page: Page, title: string) => listRow(sharedList(page), title)

async function openMenu(row: Locator) {
  await row.getByTestId("report-menu").click()
  await expect(row.page().getByRole("menu")).toBeVisible()
}

const menuItem = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true })

const answer = (page: Page) => page.getByTestId("answer-live")
const tableRows = (page: Page) => answer(page).getByTestId("report-row")
const rowOf = (page: Page, key: PersonKey) => answer(page).locator(`[data-testid="report-row"][data-donor-id="${idOf(key)}"]`)
const headerOf = (page: Page, testId: "sort-name" | "sort-window" | "sort-last-gift") =>
  answer(page).locator("th").filter({ has: page.getByTestId(testId) })

/** Waits until the answer on screen is the one for these conditions. */
async function expectAnswer(page: Page, criteria: Criteria) {
  const w = await words()
  await expect(page.getByTestId("answer-loading")).toHaveCount(0)
  await expect(answer(page).getByTestId("understood-line")).toHaveText(understoodLine(criteria, w.lookups, w.resolve))
  await expect(answer(page).getByTestId("scout-sentence")).toBeVisible()
}

/** The count Scout's sentence states (0 for "No one matches that."). */
async function sentenceCount(page: Page): Promise<number> {
  const text = (await answer(page).getByTestId("scout-sentence").innerText()).trim()
  if (text.startsWith("No one matches that.")) return 0
  const m = /^([\d,]+) (?:people|person) /.exec(text)
  if (!m) throw new Error(`Scout's sentence states no count: ${text}`)
  return Number(m[1].replace(/,/g, ""))
}

const visibleIds = (page: Page) => tableRows(page).evaluateAll((els) => els.map((el) => el.getAttribute("data-donor-id") ?? ""))

/**
 * Every donor id the answer lists, read through "Show all" and every page. Checks the
 * "Showing …" lines and the paging buttons on the way. Leaves the table on its first page.
 */
async function listedIds(page: Page, n: number): Promise<string[]> {
  const box = answer(page)
  const showing = box.getByTestId("showing-line")
  if (n === 0) {
    await expect(box.getByTestId("reports-table")).toHaveCount(0)
    return []
  }
  if (n <= FIRST_ROWS) {
    await expect(tableRows(page)).toHaveCount(n)
    await expect(showing).toHaveCount(0)
    return visibleIds(page)
  }
  await expect(tableRows(page)).toHaveCount(FIRST_ROWS)
  await expect(showing).toHaveText(showingLine(FIRST_ROWS, n))
  const showAll = box.getByTestId("show-all")
  await expect(showAll).toHaveText(`Show all ${n.toLocaleString("en-US")}`)
  await showAll.click()

  const pages = Math.ceil(n / PAGE_SIZE)
  const next = box.getByTestId("page-next")
  const prev = box.getByTestId("page-prev")
  const out: string[] = []
  for (let p = 0; p < pages; p++) {
    const from = p * PAGE_SIZE + 1
    const to = Math.min(n, (p + 1) * PAGE_SIZE)
    await expect(showing).toHaveText(showingRange(from, to, n))
    await expect(tableRows(page)).toHaveCount(to - from + 1)
    out.push(...(await visibleIds(page)))
    if (p < pages - 1) await next.click()
  }
  if (pages > 1) {
    await expect(next).toBeDisabled()
    await prev.click()
    await expect(showing).toHaveText(showingRange((pages - 2) * PAGE_SIZE + 1, (pages - 1) * PAGE_SIZE, n))
    for (let p = pages - 2; p > 0; p--) await prev.click()
    await expect(prev).toBeDisabled()
    await expect(showing).toHaveText(showingRange(1, PAGE_SIZE, n))
  } else {
    await expect(next).toHaveCount(0)
  }
  expect(new Set(out).size, "each person listed once").toBe(n)
  return out
}

/** Gifts of the listed people dated inside the window, summed in cents, read directly. */
async function windowCents(donorIds: string[], from: string, to: string): Promise<number> {
  const wanted = new Set(donorIds)
  type Row = { id: string; donor_id: string | null; amount: unknown }
  const rows = await fetchAllRows<Row>((start, end) =>
    admin
      .from("donations")
      .select("id, donor_id, amount")
      .eq("org_id", orgId)
      .gte("date", from)
      .lte("date", to)
      .order("id")
      .range(start, end)
  )
  let cents = 0
  for (const r of rows) if (r.donor_id && wanted.has(r.donor_id)) cents += Math.round(Number(r.amount) * 100)
  return cents
}

/** Last gift dates of these donors, in the order given (null when none). */
async function lastGiftDates(donorIds: string[]): Promise<Array<string | null>> {
  const { data, error } = await admin.from("donors").select("id, last_donation_date").eq("org_id", orgId).in("id", donorIds)
  if (error) throw new Error(`donors: ${error.message}`)
  const byId = new Map(((data ?? []) as Array<{ id: string; last_donation_date: string | null }>).map((r) => [r.id, r.last_donation_date]))
  return donorIds.map((id) => byId.get(id)?.slice(0, 10) ?? null)
}

const conditionsDialog = (page: Page) => page.getByTestId("conditions-dialog")
const conditionRows = (dialog: Locator) => dialog.locator('li[data-testid="condition-row"]')
const conditionRow = (dialog: Locator, kind: string) => dialog.locator(`li[data-testid="condition-row"][data-kind="${kind}"]`)

async function addCondition(dialog: Locator, name: string): Promise<void> {
  await dialog.getByTestId("add-condition").click()
  await menuItem(dialog.page(), name).click()
}

/** Opens "Build one by hand", lets `build` fill the window, shows the people and waits for the answer. */
async function buildByHand(page: Page, criteria: Criteria, build: (dialog: Locator) => Promise<void>) {
  await page.getByTestId("build-by-hand").click()
  const dialog = conditionsDialog(page)
  await expect(dialog).toBeVisible()
  await build(dialog)
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  await expectAnswer(page, criteria)
}

const taggedCriteria = (...keys: TagKey[]): Criteria => ({ conditions: [{ kind: "tagged", tagIds: keys.map(tagOf) }] })

async function tickTags(dialog: Locator, ...keys: TagKey[]) {
  await addCondition(dialog, "Tagged")
  const row = conditionRow(dialog, "tagged")
  for (const key of keys) await row.getByRole("checkbox", { name: TAGS[key], exact: true }).check()
}

/** Saves the live answer on screen and returns the new report's id (found in the database). */
async function saveAnswer(page: Page, criteria: Criteria): Promise<{ id: string; title: string }> {
  const w = await words()
  const title = proposedName(criteria, w.lookups, w.resolve)
  const before = new Set(await ownReportsTitled(title))
  await answer(page).getByTestId("save-report").click()
  await expect(answer(page).getByTestId("saved-line")).toContainText(`Saved as “${title}”. It updates itself as gifts arrive.`)
  await expect.poll(async () => (await ownReportsTitled(title)).filter((id) => !before.has(id)).length).toBe(1)
  const id = (await ownReportsTitled(title)).filter((x) => !before.has(x))[0]
  reportIds.add(id)
  return { id, title }
}

async function withFeature<T>(key: (typeof FEATURE_KEYS)[number], on: boolean, run: () => Promise<T>): Promise<T> {
  await setFeature(orgId, key, on)
  try {
    return await run()
  } finally {
    // The suite's own resting state: experience_v2 on, touchpoint_meter off.
    await setFeature(orgId, key, key === "experience_v2")
  }
}

async function readDownload(download: Download): Promise<Buffer> {
  return readFileSync(await download.path())
}

/** The page's own width never exceeds the window's. */
async function expectNoSidewaysScroll(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 })
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
      message: `sideways scroll at ${width}px`,
    })
    .toBeLessThanOrEqual(0)
}

/** The page scrolls inside the app frame: make the window as tall as the content. */
async function growToContent(page: Page, width: number) {
  for (let i = 0; i < 2; i++) {
    const extra = await page.evaluate(() => {
      let most = 0
      for (const el of document.querySelectorAll("*")) most = Math.max(most, el.scrollHeight - el.clientHeight)
      return most
    })
    if (extra <= 0) break
    await page.setViewportSize({ width, height: (page.viewportSize()?.height ?? 900) + extra })
    await page.waitForLoadState("networkidle")
  }
}

/** Windows fade in: wait for that to finish before a screenshot. */
async function settled(dialog: Locator) {
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
}

const WIDTHS = [375, 768, 1024, 1440]

/* ═════════ First half: one login ═════════ */

/* ───────── 1. The page ───────── */

test("the page loads: heading, the labelled question box, three suggestions, Build one by hand, nothing saved yet", async ({ page }) => {
  expect(await memberCount(), "the sample organisation should have one login at the start").toBe(1)
  await openPage(page)

  await expect(page.locator("h1:visible")).toHaveCount(1)
  await expect(page.locator("h1:visible")).toHaveText("Reports")
  const box = page.getByLabel("Ask a question about your donors or giving", { exact: true })
  await expect(box).toBeVisible()
  await expect(box).toHaveAttribute("placeholder", "Who gave last year-end but not yet this year?")
  await expect(page.getByTestId("ask-button")).toHaveText("Ask")

  const chips = page.getByRole("group", { name: "Suggestions" }).getByRole("button")
  await expect(chips).toHaveText(SUGGESTIONS.map((s) => s.label))
  await expect(page.getByRole("button", { name: "Build one by hand", exact: true })).toBeVisible()
  await expect(answer(page)).toHaveCount(0)

  // Reports the owner can see that this suite did not make (other suites may have left some).
  const [reports, shares, team] = await Promise.all([listStoredReports(admin, orgId), loadShares(admin, orgId), loadTeam(admin, orgId, { onUnknownName: "placeholder" })])
  const visible = reports.flatMap((r) => {
    const sharedWith = shares.get(r.id) ?? []
    return canSee(r, ownerId, sharedWith) ? [toListItem(r, { viewerId: ownerId, team, sharedWith })] : []
  })
  const lists = splitLists(visible)
  if (lists.saved.length === 0) {
    await expect(page.getByTestId("saved-empty")).toContainText("Nothing saved yet.")
    await expect(page.getByTestId("saved-empty")).toContainText("Ask a question, or try one of the suggestions above.")
  } else {
    await expect(savedList(page).getByTestId("report-list-row")).toHaveCount(lists.saved.length)
  }
  await expect(page.getByRole("heading", { name: "Shared with you" })).toHaveCount(0)
})

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots of the page before anything is saved, ${scheme}`, () => {
    test.use({ colorScheme: scheme })
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => window.localStorage.setItem("theme", value), scheme)
    })

    test(`the empty page at four widths, ${scheme}`, async ({ page }) => {
      test.setTimeout(180_000)
      for (const width of WIDTHS) {
        await openPage(page, width)
        await page.waitForLoadState("networkidle")
        await growToContent(page, width)
        await reviewShot(page, `reports-empty-${width}-${scheme}`, true)
      }
    })
  })
}

/* ───────── 2. The three suggestions ───────── */

for (const suggestion of SUGGESTIONS) {
  test(`suggestion “${suggestion.label}”: the count is the rows, the right people, the total, the order and paging`, async ({ page }) => {
    test.setTimeout(300_000)
    const designed = SUGGESTION_PEOPLE[suggestion.id]
    if (!designed) throw new Error(`No fixtures planned for ${suggestion.id}`)
    await openPage(page)
    await page.getByTestId(`suggestion-${suggestion.id}`).click()
    await expectAnswer(page, suggestion.criteria)

    const n = await sentenceCount(page)
    const gave = suggestion.criteria.conditions.find((c) => c.kind === "gave")

    // The default order, on the first rows.
    if (n > 0) {
      const first = await visibleIds(page)
      if (gave) {
        await expect(headerOf(page, "sort-window")).toHaveAttribute("aria-sort", "descending")
        const sums = (await answer(page).getByTestId("row-window").allInnerTexts()).map((t) => Number(t.replace(/[$,]/g, "")))
        for (let i = 1; i < sums.length; i++) expect(sums[i - 1]).toBeGreaterThanOrEqual(sums[i])
      } else {
        await expect(headerOf(page, "sort-window")).toHaveCount(0)
        await expect(headerOf(page, "sort-last-gift")).toHaveAttribute("aria-sort", "descending")
        const dates = await lastGiftDates(first)
        for (let i = 1; i < dates.length; i++) {
          const a = dates[i - 1]
          const b = dates[i]
          if (a === null) expect(b, "people with no gift come last").toBeNull()
          else if (b !== null) expect(a >= b).toBe(true)
        }
      }
      await expect(headerOf(page, "sort-name")).toHaveAttribute("aria-sort", "none")
    }

    const listed = await listedIds(page, n)
    for (const key of designed.in) expect(listed, `${nameOf(key)} is listed`).toContain(idOf(key))
    for (const key of designed.out) expect(listed, `${nameOf(key)} is not listed`).not.toContain(idOf(key))

    // The total is a direct sum of that window's gifts for the listed people.
    const sentence = answer(page).getByTestId("scout-sentence")
    if (gave && gave.kind === "gave" && n > 0) {
      const w = resolvePeriod(gave.period, { today: TODAY, fiscalYearStartMonth: fiscalMonth })
      const cents = await windowCents(listed, w.from, w.to)
      await expect(sentence).toContainText(
        n === 1 ? `They gave ${money(cents / 100)} then.` : `Together they gave ${money(cents / 100)} then.`
      )
    } else {
      await expect(sentence).not.toContainText(" then.")
    }

    // Header sorts flip aria-sort.
    if (n > 0) {
      await answer(page).getByTestId("sort-name").click()
      await expect(headerOf(page, "sort-name")).toHaveAttribute("aria-sort", "ascending")
      await expect(headerOf(page, "sort-last-gift")).toHaveAttribute("aria-sort", "none")
      await answer(page).getByTestId("sort-name").click()
      await expect(headerOf(page, "sort-name")).toHaveAttribute("aria-sort", "descending")
      await answer(page).getByTestId("sort-last-gift").click()
      await expect(headerOf(page, "sort-last-gift")).toHaveAttribute("aria-sort", "descending")
      await answer(page).getByTestId("sort-last-gift").click()
      await expect(headerOf(page, "sort-last-gift")).toHaveAttribute("aria-sort", "ascending")
      if (gave) {
        await answer(page).getByTestId("sort-window").click()
        await expect(headerOf(page, "sort-window")).toHaveAttribute("aria-sort", "descending")
        await answer(page).getByTestId("sort-window").click()
        await expect(headerOf(page, "sort-window")).toHaveAttribute("aria-sort", "ascending")
      }
    }
  })
}

/* ───────── 3. The conditions window ───────── */

test("conditions window: empty and unfinished rows are caught, rows add and remove, At least and More than $500 differ, Change opens a suggestion's rows", async ({ page }) => {
  test.setTimeout(300_000)
  await openPage(page)
  await page.getByTestId("build-by-hand").click()
  const dialog = conditionsDialog(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText("No conditions yet.")).toBeVisible()

  // Nothing to show.
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog.getByRole("alert")).toHaveText("Add at least one condition.")
  await expect(dialog).toBeVisible()

  // A row that is not finished, then removed.
  await addCondition(dialog, "City")
  await expect(conditionRows(dialog)).toHaveCount(1)
  await dialog.getByTestId("conditions-submit").click()
  await expect(conditionRow(dialog, "city").getByRole("alert")).toHaveText("Finish this one, or remove it.")
  await conditionRow(dialog, "city").getByRole("button", { name: "Remove: City", exact: true }).click()
  await expect(conditionRows(dialog)).toHaveCount(0)

  // Tagged lists both tags; Looked after by is not offered with one login.
  await addCondition(dialog, "Tagged")
  for (const key of ["board", "volunteer"] as const) {
    await expect(conditionRow(dialog, "tagged").getByRole("checkbox", { name: TAGS[key], exact: true })).toBeVisible()
  }
  await conditionRow(dialog, "tagged").getByRole("button", { name: /^Remove: / }).click()
  await expect(conditionRows(dialog)).toHaveCount(0)
  await dialog.getByTestId("add-condition").click()
  await expect(menuItem(page, "Gave")).toBeVisible()
  await expect(menuItem(page, "Looked after by")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)

  // Gave this year so far, at least $500: the $500 person is in.
  await addCondition(dialog, "Gave")
  const gaveRow = conditionRow(dialog, "gave")
  await expect(gaveRow.getByLabel("Period", { exact: true })).toHaveValue("this_year")
  await gaveRow.getByLabel("Amount in that time", { exact: true }).selectOption({ label: "At least" })
  await gaveRow.getByLabel("Amount", { exact: true }).fill("500")
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  const atLeast: Criteria = { conditions: [{ kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: 500 } }] }
  await expectAnswer(page, atLeast)
  let listed = await listedIds(page, await sentenceCount(page))
  expect(listed).toContain(idOf("exactly500"))
  expect(listed).toContain(idOf("over500"))

  // More than $500: out.
  await answer(page).getByTestId("change-conditions").click()
  await expect(dialog).toBeVisible()
  await conditionRow(dialog, "gave").getByLabel("Amount in that time", { exact: true }).selectOption({ label: "More than" })
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  const moreThan: Criteria = { conditions: [{ kind: "gave", period: { preset: "this_year" }, total: { op: "gt", amount: 500 } }] }
  await expectAnswer(page, moreThan)
  listed = await listedIds(page, await sentenceCount(page))
  expect(listed).not.toContain(idOf("exactly500"))
  expect(listed).toContain(idOf("over500"))

  // Change after a suggestion opens with that suggestion's rows; Cancel hands focus back.
  await page.getByTestId("suggestion-year_end_not_yet").click()
  await expectAnswer(page, YEAR_END.criteria)
  const change = answer(page).getByTestId("change-conditions")
  await change.click()
  await expect(dialog).toBeVisible()
  await expect(conditionRows(dialog)).toHaveCount(2)
  await expect(conditionRows(dialog).nth(0)).toHaveAttribute("data-kind", "gave")
  await expect(conditionRows(dialog).nth(1)).toHaveAttribute("data-kind", "no_gift")
  await expect(conditionRow(dialog, "gave").getByLabel("Period", { exact: true })).toHaveValue("last_year_end")
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(change).toBeFocused()
})

/* ───────── 4. Save ───────── */

test("Save this report: one press saves it, the green line, the row says Made by you; Undo takes it away", async ({ page }) => {
  await openPage(page)
  await page.getByTestId("suggestion-year_end_not_yet").click()
  await expectAnswer(page, YEAR_END.criteria)

  const report = await saveAnswer(page, YEAR_END.criteria)
  expect(report.title).toBe(YEAR_END_TITLE)
  await expect(answer(page).getByTestId("save-report")).toHaveCount(0)
  expect(await ownReportsTitled(report.title)).toEqual([report.id])

  const row = savedRow(page, report.title)
  await expect(row).toHaveCount(1)
  const meta = row.locator("p")
  await expect(meta).toHaveText(`Made by you · ${listDate(await createdAtOf(report.id))}`)
  await expect(meta).not.toContainText("Only me")
  await expect(row.getByTestId("report-name")).toHaveAttribute("aria-current", "true")
  expect((await reportSnapshot(report.id))?.visibility).toBe("private")

  await answer(page).getByTestId("undo-save").click()
  await expect(answer(page).getByTestId("save-report")).toBeVisible()
  await expect(answer(page).getByTestId("saved-line")).toHaveCount(0)
  await expect(savedRow(page, report.title)).toHaveCount(0)
  await expect.poll(() => reportSnapshot(report.id)).toBeNull()
})

/* ───────── 5. A saved report is live ───────── */

test("a saved report is live: a new qualifying gift shows when it is opened again", async ({ page }) => {
  const criteria: Criteria = {
    conditions: [
      { kind: "tagged", tagIds: [tagOf("volunteer")] },
      { kind: "gave", period: { preset: "this_year" } },
    ],
  }
  await openPage(page)
  await buildByHand(page, criteria, async (dialog) => {
    await tickTags(dialog, "volunteer")
    await addCondition(dialog, "Gave")
  })
  const before = await sentenceCount(page)
  expect(await listedIds(page, before)).toEqual([idOf("ready")])
  saved.live = { ...(await saveAnswer(page, criteria)), criteria }

  const giftId = await insertGift(idOf("late"), { date: TODAY, amount: 60 })
  try {
    // Something else on screen first, then the report from the list.
    await page.getByTestId("suggestion-monthly_missed").click()
    await expectAnswer(page, { conditions: [{ kind: "monthly_missed" }] })
    await savedRow(page, saved.live.title).getByTestId("report-name").click()
    await expectAnswer(page, criteria)
    await expect.poll(() => sentenceCount(page)).toBe(before + 1)
    await expect(rowOf(page, "late")).toHaveCount(1)
    await expect(rowOf(page, "late").getByTestId("row-name")).toHaveText(nameOf("late"))
  } finally {
    const { error } = await admin.from("donations").delete().eq("id", giftId)
    if (error) throw new Error(`donations: ${error.message}`)
  }
})

/* ───────── 6. Save changes ───────── */

test("Save changes: a changed condition is saved to the report and comes back when it is reopened", async ({ page }) => {
  const changed: Criteria = {
    conditions: [
      { kind: "tagged", tagIds: [tagOf("volunteer")] },
      { kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: 10 } },
    ],
  }
  await openPage(page)
  await savedRow(page, saved.live.title).getByTestId("report-name").click()
  await expectAnswer(page, saved.live.criteria)
  await expect(answer(page).getByTestId("save-changes")).toHaveCount(0)
  await expect(answer(page).getByTestId("save-report")).toHaveCount(0)

  await answer(page).getByTestId("change-conditions").click()
  const dialog = conditionsDialog(page)
  const gaveRow = conditionRow(dialog, "gave")
  await gaveRow.getByLabel("Amount in that time", { exact: true }).selectOption({ label: "At least" })
  await gaveRow.getByLabel("Amount", { exact: true }).fill("10")
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  await expectAnswer(page, changed)

  const saveChanges = answer(page).getByTestId("save-changes")
  await expect(saveChanges).toHaveText("Save changes")
  await expect(answer(page).getByTestId("save-as-new")).toHaveCount(0)
  await saveChanges.click()
  await expect(toastText(page, `Saved changes to “${saved.live.title}”.`)).toBeVisible()
  await expect(saveChanges).toHaveCount(0)

  await expect
    .poll(async () => {
      const fc = (await reportSnapshot(saved.live.id))?.filter_criteria as Record<string, unknown> | undefined
      return { source: fc?.reportSource, v2: fc?.v2 }
    })
    .toEqual({ source: "v2", v2: changed })
  saved.live.criteria = changed

  await openPage(page)
  await savedRow(page, saved.live.title).getByTestId("report-name").click()
  await expectAnswer(page, changed)
  await answer(page).getByTestId("change-conditions").click()
  await expect(conditionRow(dialog, "gave").getByLabel("Amount in that time", { exact: true })).toHaveValue("gte")
  await expect(conditionRow(dialog, "gave").getByLabel("Amount", { exact: true })).toHaveValue("10")
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
})

/* ───────── 12. Export from a live answer ───────── */

test("Export a live answer: chosen columns in engine order, a byte-order mark, formula cells quoted, the choice remembered; PDF downloads", async ({ page }) => {
  test.setTimeout(120_000)
  const criteria = taggedCriteria("board")
  await openPage(page)
  await buildByHand(page, criteria, (dialog) => tickTags(dialog, "board"))
  const report = await saveAnswer(page, criteria)

  await answer(page).getByTestId("export-report").click()
  const dialog = page.getByTestId("export-report-dialog")
  await expect(dialog).toBeVisible()
  const box = (id: string) => dialog.getByRole("checkbox", { name: REPORT_COLUMN_CONFIG[id].label, exact: true })
  for (const id of Object.keys(REPORT_COLUMN_CONFIG)) {
    if (DEFAULT_EXPORT_COLUMNS.includes(id)) await expect(box(id)).toBeChecked()
    else await expect(box(id)).not.toBeChecked()
  }
  for (const id of ["email", "lifetime_value", "last_gift_date"]) await box(id).uncheck()
  for (const id of ["mailing_street", "mailing_city"]) await box(id).check()
  const chosen = new Set([...DEFAULT_EXPORT_COLUMNS.filter((c) => !["email", "lifetime_value", "last_gift_date"].includes(c)), "mailing_street", "mailing_city"])
  const ordered = Object.keys(REPORT_COLUMN_CONFIG).filter((id) => chosen.has(id))

  await expect(dialog.getByRole("radio", { name: "Spreadsheet (CSV)" })).toBeChecked()
  const downloadPromise = page.waitForEvent("download")
  await dialog.getByRole("button", { name: "Export", exact: true }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe(csvFileName(report.title, TODAY))
  const bytes = await readDownload(download)
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  const csv = parseCsv(bytes.toString("utf8").replace(/^\uFEFF/, ""))
  expect(csv.headers).toEqual(ordered.map((id) => REPORT_COLUMN_CONFIG[id].label))
  expect(csv.rows).toHaveLength(3)
  const street = csv.headers.indexOf(REPORT_COLUMN_CONFIG.street_address.label)
  const mailing = csv.headers.indexOf(REPORT_COLUMN_CONFIG.mailing_street.label)
  const formulaRow = csv.rows.find((r) => r[street]?.includes("SUM"))
  expect(formulaRow, "the person with a formula-like address is exported").toBeDefined()
  expect(formulaRow?.[street]).toBe(`'${FORMULA_STREET}`)
  expect(formulaRow?.[mailing]).toBe(`'${FORMULA_MAILING}`)
  await expect(toastText(page, "Exported.")).toBeVisible()
  await expect(dialog).toBeHidden()

  // Remembered for a report the owner made.
  await expect
    .poll(async () => ((await reportSnapshot(report.id))?.filter_criteria as Record<string, unknown> | undefined)?.selectedColumns)
    .toEqual(ordered)
  await answer(page).getByTestId("export-report").click()
  await expect(dialog).toBeVisible()
  for (const id of Object.keys(REPORT_COLUMN_CONFIG)) {
    if (chosen.has(id)) await expect(box(id)).toBeChecked()
    else await expect(box(id)).not.toBeChecked()
  }

  // None ticked.
  for (const id of ordered) await box(id).uncheck()
  await dialog.getByRole("button", { name: "Export", exact: true }).click()
  await expect(dialog.getByRole("alert")).toHaveText("Pick at least one column.")
  await expect(dialog).toBeVisible()

  // PDF.
  await box("display_name").check()
  await dialog.getByRole("radio", { name: "PDF" }).check()
  const pdfPromise = page.waitForEvent("download")
  await dialog.getByRole("button", { name: "Export", exact: true }).click()
  const pdf = await pdfPromise
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/)
  expect((await readDownload(pdf)).subarray(0, 4).toString("latin1")).toBe("%PDF")
})

/* ───────── 14. Ready-made reports ───────── */

test("Ready-made reports open in place with the four v1 reports, and close again", async ({ page }) => {
  await openPage(page)
  const toggle = page.getByTestId("ready-made-toggle")
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await expect(page.getByTestId("ready-made")).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-expanded", "true")
  const section = page.getByTestId("ready-made")
  await expect(section).toBeVisible()
  for (const title of ["Retention rate", "Acquisition rate", "Recapture", "New leads by source"]) {
    await expect(section.getByText(title, { exact: true })).toBeVisible()
  }
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await expect(page.getByTestId("ready-made")).toHaveCount(0)
})

/* ───────── 15. Bring in a spreadsheet ───────── */

test("Bring in a spreadsheet adds a fixed copy; a file over 10 MB is refused before it is sent", async ({ page }) => {
  await openPage(page)
  const input = page.getByTestId("spreadsheet-input")
  await input.setInputFiles({
    name: `${PREFIX} upload.csv`,
    mimeType: "text/csv",
    buffer: Buffer.from(`Name,City\n${PREFIX} Uploaded person,Springfield\n`, "utf8"),
  })
  await expect(toastText(page, `Added “${PREFIX} upload” as a fixed copy.`)).toBeVisible()
  const row = savedRow(page, `${PREFIX} upload`)
  await expect(row).toHaveCount(1)
  await expect(row.locator("p")).toContainText("Fixed copy")
  for (const id of await selectIds(
    admin.from("saved_reports").select("id").eq("organization_id", orgId).eq("title", `${PREFIX} upload`),
    "saved_reports"
  )) {
    reportIds.add(id)
  }

  const before = await savedReportCount()
  await input.setInputFiles({
    name: `${PREFIX} too big.csv`,
    mimeType: "text/csv",
    buffer: Buffer.alloc(10 * 1024 * 1024 + 1, "a"),
  })
  await expect(toastText(page, "That file is over 10 MB. Try a smaller one.")).toBeVisible()
  expect(await savedReportCount()).toBe(before)
  await expect(savedRow(page, `${PREFIX} too big`)).toHaveCount(0)
})

/* ───────── 16. Arriving with ?reportId= ───────── */

test("arriving with ?reportId= opens that report and cleans the address, also a second time without leaving", async ({ page }) => {
  await openPage(page, 1440, `${PAGE_URL}&reportId=${saved.live.id}`)
  await expectAnswer(page, saved.live.criteria)
  await expect(page).not.toHaveURL(/reportId=/)
  await expect(savedRow(page, saved.live.title).getByTestId("report-name")).toHaveAttribute("aria-current", "true")

  // Something else, then the same link again (the router passes a history entry to useSearchParams).
  await page.getByTestId("suggestion-monthly_missed").click()
  await expectAnswer(page, { conditions: [{ kind: "monthly_missed" }] })
  await page.evaluate((id) => window.history.pushState(null, "", `/dashboard?view=saved-reports&reportId=${id}`), saved.live.id)
  await expectAnswer(page, saved.live.criteria)
  await expect(page).not.toHaveURL(/reportId=/)
})

/* ───────── 19. Keyboard ───────── */

test("keyboard only: Tab to the question box and a suggestion, Enter runs it, focus on Scout's sentence; Rename from the row menu and back", async ({ page }) => {
  await openPage(page)
  await page.getByRole("heading", { name: "Reports", level: 1 }).click()
  await page.keyboard.press("Tab")
  await expect(page.getByTestId("ask-input")).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(page.getByTestId("ask-button")).toBeFocused()
  await page.keyboard.press("Tab")
  const chip = page.getByTestId("suggestion-year_end_not_yet")
  await expect(chip).toBeFocused()
  await page.keyboard.press("Enter")
  await expectAnswer(page, YEAR_END.criteria)
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.querySelector('[data-testid="scout-sentence"]') !== null))
    .toBe(true)

  const menuButton = savedRow(page, saved.live.title).getByTestId("report-menu")
  await menuButton.focus()
  await page.keyboard.press("Enter")
  await expect(menuItem(page, "Rename")).toBeFocused()
  await page.keyboard.press("Enter")
  const dialog = page.getByTestId("rename-report-dialog")
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(menuButton).toBeFocused()
})

/* ───────── 17a. One login ───────── */

test("with one login: no Owner column, no Share, no visibility words, no Shared with you", async ({ page }) => {
  expect(await memberCount()).toBe(1)
  await openPage(page)
  await expect(page.getByRole("heading", { name: "Shared with you" })).toHaveCount(0)
  const row = savedRow(page, saved.live.title)
  await expect(row.locator("p")).not.toContainText("Only me")
  await openMenu(row)
  await expect(menuItem(page, "Rename")).toBeVisible()
  await expect(menuItem(page, "Share")).toHaveCount(0)
  await page.keyboard.press("Escape")

  await row.getByTestId("report-name").click()
  await expectAnswer(page, saved.live.criteria)
  await expect(answer(page).getByTestId("share-report")).toHaveCount(0)
  await expect(answer(page).getByRole("columnheader", { name: "Owner" })).toHaveCount(0)
  await expect(answer(page).getByTestId("row-owner")).toHaveCount(0)
})

/* ───────── 18. Ready to ask ───────── */

test("Ready to ask shows beside a full meter only with touchpoint_meter on", async ({ page }) => {
  const criteria = taggedCriteria("volunteer")
  await withFeature("touchpoint_meter", true, async () => {
    await openPage(page)
    await buildByHand(page, criteria, (dialog) => tickTags(dialog, "volunteer"))
    await expect(rowOf(page, "ready")).toContainText("Ready to ask")
    await expect(rowOf(page, "late")).not.toContainText("Ready to ask")
  })
  await openPage(page)
  await buildByHand(page, criteria, (dialog) => tickTags(dialog, "volunteer"))
  await expect(rowOf(page, "ready")).toBeVisible()
  await expect(answer(page)).not.toContainText("Ready to ask")
})

/* ═════════ Second half: a teammate ═════════ */

/* ───────── 17b. Two logins ───────── */

test("with two logins: the Owner column reads You, Tessa and No one yet; Share and Looked after by are offered", async ({ page }) => {
  await ensureTeam()
  const criteria = taggedCriteria("board")
  await openPage(page)
  await expect(page.getByRole("heading", { name: "Shared with you" })).toBeVisible()
  await buildByHand(page, criteria, (dialog) => tickTags(dialog, "board"))
  await expect(answer(page).getByRole("columnheader", { name: "Owner" })).toBeVisible()
  await expect(rowOf(page, "formula").getByTestId("row-owner")).toHaveText("You")
  await expect(rowOf(page, "boardTeammate").getByTestId("row-owner")).toHaveText(TEAMMATE.firstName)
  await expect(rowOf(page, "boardNoOne").getByTestId("row-owner")).toHaveText("No one yet")

  await answer(page).getByTestId("change-conditions").click()
  const dialog = conditionsDialog(page)
  await dialog.getByTestId("add-condition").click()
  await expect(menuItem(page, "Looked after by")).toBeVisible()
  await page.keyboard.press("Escape")
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()

  await savedRow(page, saved.live.title).getByTestId("report-name").click()
  await expectAnswer(page, saved.live.criteria)
  await expect(answer(page).getByTestId("share-report")).toBeVisible()
  await expect(savedRow(page, saved.live.title).locator("p")).toContainText(labelFor("private", 0))
  await openMenu(savedRow(page, saved.live.title))
  await expect(menuItem(page, "Share")).toBeVisible()
  await page.keyboard.press("Escape")
})

/* ───────── 7. Rename, move, folders ───────── */

test("Rename checks the name; Move to folder files it, New folder makes one, chips filter; Remove this folder asks and keeps the reports", async ({ page }) => {
  test.setTimeout(120_000)
  await ensureTeam()
  const renamed = `${PREFIX} Volunteers who gave`
  await openPage(page)
  await savedRow(page, saved.live.title).getByTestId("report-name").click()
  await expectAnswer(page, saved.live.criteria)

  // Rename.
  await openMenu(savedRow(page, saved.live.title))
  await menuItem(page, "Rename").click()
  const rename = page.getByTestId("rename-report-dialog")
  await expect(rename).toBeVisible()
  const name = rename.getByLabel("Name", { exact: true })
  await expect(name).toHaveValue(saved.live.title)
  await name.fill("   ")
  await rename.getByRole("button", { name: "Save", exact: true }).click()
  await expect(rename.getByText("Enter a name of 1 to 120 characters.")).toBeVisible()
  await expect(rename).toBeVisible()
  await name.fill(renamed)
  await rename.getByRole("button", { name: "Save", exact: true }).click()
  await expect(toastText(page, "Renamed.")).toBeVisible()
  await expect(rename).toBeHidden()
  saved.live.title = renamed
  await expect(savedRow(page, renamed)).toHaveCount(1)
  await expect(savedRow(page, renamed).getByTestId("report-name")).toHaveAttribute("aria-current", "true")
  expect((await reportSnapshot(saved.live.id))?.title).toBe(renamed)

  // Move to an existing folder.
  const folders = page.getByRole("group", { name: "Folders" })
  const chip = (folder: string) => folders.getByRole("button", { name: folder, exact: true })
  await expect(chip(FOLDER)).toBeVisible()
  await openMenu(savedRow(page, renamed))
  await menuItem(page, "Move to folder").click()
  const move = page.getByTestId("move-report-dialog")
  await expect(move.getByRole("radio", { name: "No folder" })).toBeChecked()
  await move.getByRole("radio", { name: FOLDER, exact: true }).check()
  await move.getByRole("button", { name: "Save", exact: true }).click()
  await expect(toastText(page, "Moved.")).toBeVisible()
  await expect(move).toBeHidden()
  await expect.poll(async () => (await reportSnapshot(saved.live.id))?.folder_id).toBe(folderId)

  await chip(FOLDER).click()
  await expect(chip(FOLDER)).toHaveAttribute("aria-pressed", "true")
  await expect(savedList(page).getByTestId("report-list-row")).toHaveCount(1)
  await expect(savedRow(page, renamed)).toHaveCount(1)

  // New folder.
  await openMenu(savedRow(page, renamed))
  await menuItem(page, "Move to folder").click()
  await move.getByRole("radio", { name: "New folder…" }).check()
  await move.getByLabel("Folder name", { exact: true }).fill(FOLDER_TWO)
  await move.getByRole("button", { name: "Save", exact: true }).click()
  await expect(toastText(page, "Moved.")).toBeVisible()
  await expect(chip(FOLDER_TWO)).toBeVisible()
  const { data: two, error: twoError } = await admin
    .from("report_folders")
    .select("id")
    .eq("organization_id", orgId)
    .eq("name", FOLDER_TWO)
    .single()
  if (twoError || !two) throw new Error(`report_folders: ${twoError?.message}`)
  const twoId = (two as { id: string }).id
  await expect.poll(async () => (await reportSnapshot(saved.live.id))?.folder_id).toBe(twoId)
  await expect(page.getByTestId("saved-empty")).toHaveText("Nothing in this folder yet.")

  // Remove the new folder: asks first, Keep it keeps it, then the report is kept unfiled.
  await chip(FOLDER_TWO).click()
  await expect(savedRow(page, renamed)).toHaveCount(1)
  await page.getByTestId("remove-folder").click()
  const remove = page.getByTestId("remove-folder-dialog")
  await expect(remove.getByRole("heading")).toHaveText(`Remove the folder “${FOLDER_TWO}”?`)
  await remove.getByRole("button", { name: "Keep it", exact: true }).click()
  await expect(remove).toBeHidden()
  expect((await reportSnapshot(saved.live.id))?.folder_id).toBe(twoId)
  await page.getByTestId("remove-folder").click()
  await remove.getByRole("button", { name: "Remove folder", exact: true }).click()
  await expect(toastText(page, "Folder removed.")).toBeVisible()
  await expect(chip(FOLDER_TWO)).toHaveCount(0)
  await expect(page.getByTestId("folder-all")).toHaveAttribute("aria-pressed", "true")
  await expect.poll(async () => (await reportSnapshot(saved.live.id))?.folder_id).toBeNull()
  const { count } = await admin.from("report_folders").select("id", { count: "exact", head: true }).eq("id", twoId)
  expect(count).toBe(0)
  await expect(savedRow(page, renamed)).toHaveCount(1)
})

/* ───────── 8. Sharing ───────── */

test("Share: everyone on the team, specific people, only me, each written to the report and its share rows", async ({ page }) => {
  await ensureTeam()
  const id = saved.live.id
  await openPage(page)
  const row = () => savedRow(page, saved.live.title)
  const dialog = page.getByTestId("share-report-dialog")

  async function openShare() {
    await openMenu(row())
    await menuItem(page, "Share").click()
    await expect(dialog).toBeVisible()
  }
  async function saveShare() {
    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expect(toastText(page, "Sharing updated.")).toBeVisible()
    await expect(dialog).toBeHidden()
  }

  await openShare()
  await expect(dialog.getByRole("radio", { name: "Only me" })).toBeChecked()
  await dialog.getByRole("radio", { name: "Everyone on the team" }).check()
  await saveShare()
  await expect.poll(() => sharing(id)).toEqual({ visibility: "shared", users: [] })
  await expect(row().locator("p")).toContainText(labelFor("shared", 0))

  await openShare()
  await dialog.getByRole("radio", { name: "Specific people" }).check()
  const tessa = dialog.getByRole("checkbox", { name: TEAMMATE.fullName, exact: true })
  await expect(tessa).not.toBeChecked()
  await dialog.getByRole("button", { name: "Save", exact: true }).click()
  await expect(dialog.getByRole("alert")).toHaveText("Pick at least one person.")
  await expect(dialog).toBeVisible()
  expect(await sharing(id)).toEqual({ visibility: "shared", users: [] })
  await tessa.check()
  await saveShare()
  await expect.poll(() => sharing(id)).toEqual({ visibility: "specific", users: [teammateId] })
  await expect(row().locator("p")).toContainText(labelFor("specific", 1))

  await openShare()
  await expect(dialog.getByRole("radio", { name: "Specific people" })).toBeChecked()
  await expect(tessa).toBeChecked()
  await dialog.getByRole("radio", { name: "Only me" }).check()
  await saveShare()
  await expect.poll(() => sharing(id)).toEqual({ visibility: "private", users: [] })
  await expect(row().locator("p")).toContainText(labelFor("private", 0))
})

/* ───────── 9. Shared with you ───────── */

test("Shared with you: the teammate's team-wide and specific reports with Export only; the private one is not there; Save as a new report leaves theirs alone", async ({ page }) => {
  await ensureTeam()
  await openPage(page)

  for (const key of ["teammateShared", "teammateSpecific"] as const) {
    const row = sharedRow(page, STORED_TITLES[key])
    await expect(row).toHaveCount(1)
    await expect(row.locator("p")).toContainText(`Shared by ${TEAMMATE.firstName} · ${listDate(await createdAtOf(stored[key]))}`)
    await openMenu(row)
    await expect(page.getByRole("menuitem")).toHaveCount(1)
    await expect(menuItem(page, "Export")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("menu")).toHaveCount(0)
  }
  await expect(page.getByRole("button", { name: STORED_TITLES.teammatePrivate, exact: true })).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText(STORED_TITLES.teammatePrivate)

  await openPage(page, 1440, `${PAGE_URL}&reportId=${stored.teammatePrivate}`)
  await expect(page.getByTestId("answer-message")).toHaveText("That report is no longer here.")
  await expect(page.locator("body")).not.toContainText(STORED_TITLES.teammatePrivate)

  // Their live report, changed: Save as a new report, never Save changes.
  const theirsBefore = await reportSnapshot(stored.teammateShared)
  await sharedRow(page, STORED_TITLES.teammateShared).getByTestId("report-name").click()
  await expectAnswer(page, taggedCriteria("board"))
  await expect(answer(page).getByTestId("save-report")).toHaveCount(0)
  await answer(page).getByTestId("change-conditions").click()
  const dialog = conditionsDialog(page)
  await conditionRow(dialog, "tagged").getByRole("checkbox", { name: TAGS.volunteer, exact: true }).check()
  await dialog.getByTestId("conditions-submit").click()
  await expect(dialog).toBeHidden()
  const both = taggedCriteria("board", "volunteer")
  await expectAnswer(page, both)
  await expect(answer(page).getByTestId("save-changes")).toHaveCount(0)
  await expect(answer(page).getByTestId("save-as-new")).toHaveText("Save as a new report")

  const w = await words()
  const title = proposedName(both, w.lookups, w.resolve)
  const before = new Set(await ownReportsTitled(title))
  await answer(page).getByTestId("save-as-new").click()
  await expect(answer(page).getByTestId("saved-line")).toContainText(`Saved as “${title}”.`)
  await expect.poll(async () => (await ownReportsTitled(title)).filter((x) => !before.has(x)).length).toBe(1)
  const newId = (await ownReportsTitled(title)).filter((x) => !before.has(x))[0]
  reportIds.add(newId)
  const fresh = await reportSnapshot(newId)
  expect(fresh?.created_by_user_id).toBe(ownerId)
  expect(fresh?.visibility).toBe("private")
  expect((fresh?.filter_criteria as Record<string, unknown> | undefined)?.v2).toEqual(both)
  expect(await reportSnapshot(stored.teammateShared)).toEqual(theirsBefore)
  await expect(savedRow(page, title)).toHaveCount(1)
})

/* ───────── 10. Another organisation ───────── */

test("another organisation: its report does not open by address, a report moved there cannot be renamed, and the reads behind the page refuse its ids", async ({ page }) => {
  await ensureTeam()

  // By address.
  await openPage(page, 1440, `${PAGE_URL}&reportId=${otherOrg.reportId}`)
  await expect(page.getByTestId("answer-message")).toHaveText("That report is no longer here.")
  await expect(page).not.toHaveURL(/reportId=/)
  const body = page.locator("body")
  for (const text of [OTHER.report, OTHER.donor, OTHER.tag, OTHER.folder]) await expect(body).not.toContainText(text)

  // A report moved to the other organisation while its Rename window is open.
  const id = stored.fixedMine
  const before = await reportSnapshot(id)
  if (!before) throw new Error("fixed copy missing")
  await openPage(page)
  await openMenu(savedRow(page, STORED_TITLES.fixedMine))
  await menuItem(page, "Rename").click()
  const rename = page.getByTestId("rename-report-dialog")
  await expect(rename).toBeVisible()
  const moved = await admin.from("saved_reports").update({ organization_id: otherOrg.id }).eq("id", id)
  if (moved.error) throw new Error(`saved_reports: ${moved.error.message}`)
  try {
    await rename.getByLabel("Name", { exact: true }).fill(`${PREFIX} Renamed from elsewhere`)
    await rename.getByRole("button", { name: "Save", exact: true }).click()
    await expect(rename.getByRole("alert")).toHaveText("That report is no longer here.")
    await expect(rename).toBeVisible()
    expect(await reportSnapshot(id)).toEqual({ ...before, organization_id: otherOrg.id })
  } finally {
    const back = await admin.from("saved_reports").update({ organization_id: orgId }).eq("id", id)
    if (back.error) throw new Error(`saved_reports: ${back.error.message}`)
  }
  expect(await reportSnapshot(id)).toEqual(before)

  // The reads, asked directly with this organisation and the other organisation's ids.
  const share = await admin.from("report_shares").insert({ report_id: otherOrg.reportId, user_id: teammateId })
  if (share.error) throw new Error(`report_shares: ${share.error.message}`)
  expect(await loadStoredReport(admin, orgId, otherOrg.reportId)).toBeNull()
  expect(await loadStoredReport(admin, otherOrg.id, otherOrg.reportId)).not.toBeNull()
  expect((await listStoredReports(admin, orgId)).map((r) => r.id)).not.toContain(otherOrg.reportId)
  expect((await loadShares(admin, orgId, [otherOrg.reportId])).size).toBe(0)
  expect([...(await loadShares(admin, orgId)).keys()]).not.toContain(otherOrg.reportId)
  expect((await loadShares(admin, otherOrg.id, [otherOrg.reportId])).get(otherOrg.reportId)).toEqual([teammateId])
  expect((await loadFolders(admin, orgId)).map((f) => f.id)).not.toContain(otherOrg.folderId)
  expect((await loadTags(admin, orgId)).map((t) => t.id)).not.toContain(otherOrg.tagId)
  const members = await loadMemberIds(admin, orgId)
  expect(members.has(ownerId) && members.has(teammateId)).toBe(true)
  expect(await loadMemberIds(admin, otherOrg.id)).toEqual(new Set())
  expect((await loadTeam(admin, otherOrg.id, { onUnknownName: "throw" })).map((t) => t.userId)).not.toContain(teammateId)

  const clock = { today: TODAY, fiscalYearStartMonth: fiscalMonth }
  const theirTag: Criteria = { conditions: [{ kind: "tagged", tagIds: [otherOrg.tagId] }] }
  const run = await runCriteria(admin, orgId, { criteria: theirTag, clock, touchpointMeter: false })
  expect(run.rows).toEqual([])
  const table = await exportTable(admin, orgId, { criteria: theirTag, clock, columns: ["display_name"], touchpointMeter: false })
  expect(table.rows).toEqual([])
  const control = await runCriteria(admin, otherOrg.id, { criteria: theirTag, clock, touchpointMeter: false })
  expect(control.rows.map((r) => r.id)).toEqual([otherOrg.donorId])
  const theirOwner: Criteria = { conditions: [{ kind: "owner", who: ownerId }] }
  const owned = await runCriteria(admin, orgId, { criteria: theirOwner, clock, touchpointMeter: false })
  expect(owned.rows.map((r) => r.id)).not.toContain(otherOrg.donorId)
})

/* ───────── 11. Delete ───────── */

test("Delete asks first with the report's name; Keep it keeps it; Delete removes it and clears the open answer", async ({ page }) => {
  await ensureTeam()
  const title = `${PREFIX} Delete me`
  const id = await insertReport({ title, createdBy: ownerId, visibility: "private", content: FIXED_CSV })
  await openPage(page)
  await savedRow(page, title).getByTestId("report-name").click()
  await expect(page.getByTestId("answer-stored")).toBeVisible()

  await openMenu(savedRow(page, title))
  await menuItem(page, "Delete").click()
  const dialog = page.getByTestId("delete-report-dialog")
  await expect(dialog.getByRole("heading")).toHaveText(`Delete “${title}”?`)
  await dialog.getByRole("button", { name: "Keep it", exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(await reportSnapshot(id)).not.toBeNull()
  await expect(savedRow(page, title)).toHaveCount(1)

  await openMenu(savedRow(page, title))
  await menuItem(page, "Delete").click()
  await dialog.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(toastText(page, "Deleted.")).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(savedRow(page, title)).toHaveCount(0)
  await expect.poll(() => reportSnapshot(id)).toBeNull()
  await expect(page.getByTestId("answer-stored")).toHaveCount(0)
  await expect(page.getByTestId("answer-region")).toBeEmpty()
})

/* ───────── 13. Fixed copies (and their export, from 12) ───────── */

test("a fixed copy opens as it is stored, cannot be changed, and exports its stored columns with no column picker", async ({ page }) => {
  await ensureTeam()
  const table = parseCsv(FIXED_CSV)
  await openPage(page)

  for (const key of ["fixedMine", "fixedNoMaker"] as const) {
    const row = savedRow(page, STORED_TITLES[key])
    await expect(row.locator("p")).toContainText("Fixed copy")
    if (key === "fixedMine") await expect(row.locator("p")).toContainText(`Made by you · ${listDate(await createdAtOf(stored[key]))}`)
    else await expect(row.locator("p")).not.toContainText("Made by")
  }

  await savedRow(page, STORED_TITLES.fixedMine).getByTestId("report-name").click()
  const area = page.getByTestId("answer-stored")
  await expect(area.getByRole("heading", { level: 2 })).toHaveText(STORED_TITLES.fixedMine)
  await expect(area.getByTestId("fixed-copy-line")).toHaveText(fixedCopyLine("copy", await createdAtOf(stored.fixedMine)))
  await expect(area.getByTestId("stored-table").locator("th")).toHaveText(table.headers)
  await expect(area.getByTestId("stored-table").locator("tbody tr")).toHaveCount(table.rows.length)
  await expect(area.getByTestId("export-report")).toBeEnabled()
  await expect(page.getByTestId("change-conditions")).toHaveCount(0)
  await expect(page.getByTestId("save-report")).toHaveCount(0)
  await expect(page.getByTestId("save-changes")).toHaveCount(0)
  await expect(page.getByTestId("scout-sentence")).toHaveCount(0)

  await area.getByTestId("export-report").click()
  const dialog = page.getByTestId("export-report-dialog")
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("checkbox")).toHaveCount(0)
  const downloadPromise = page.waitForEvent("download")
  await dialog.getByRole("button", { name: "Export", exact: true }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe(csvFileName(STORED_TITLES.fixedMine, TODAY))
  const bytes = await readDownload(download)
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  const csv = parseCsv(bytes.toString("utf8").replace(/^\uFEFF/, ""))
  expect(csv.headers).toEqual(table.headers)
  expect(csv.rows.map((r) => r[1])).toEqual(table.rows.map((r) => (r[1].startsWith("=") ? `'${r[1]}` : r[1])))
})

/* ───────── 20. No sideways scroll ───────── */

test("no sideways scroll at four widths with an answer open; at 375 the table scrolls inside its own box", async ({ page }) => {
  await ensureTeam()
  await openPage(page, 1440)
  await page.getByTestId("suggestion-year_end_not_yet").click()
  await expectAnswer(page, YEAR_END.criteria)
  for (const width of WIDTHS) await expectNoSidewaysScroll(page, width)

  await page.setViewportSize({ width: 375, height: 900 })
  if ((await sentenceCount(page)) > 0) {
    await expect
      .poll(() =>
        page.getByTestId("reports-table-box").evaluate((el) => {
          const inner = el.firstElementChild
          return inner instanceof HTMLElement ? inner.scrollWidth - inner.clientWidth : 0
        })
      )
      .toBeGreaterThan(0)
  }
})

/* ───────── 21. Review screenshots ───────── */

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots, ${scheme}`, () => {
    test.use({ colorScheme: scheme })

    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => window.localStorage.setItem("theme", value), scheme)
    })

    test(`an answer, the lists with folders, and a fixed copy at four widths, ${scheme}`, async ({ page }) => {
      test.setTimeout(300_000)
      await ensureTeam()
      for (const width of WIDTHS) {
        await openPage(page, width)
        await page.getByTestId("suggestion-year_end_not_yet").click()
        await expectAnswer(page, YEAR_END.criteria)
        await page.waitForLoadState("networkidle")
        await growToContent(page, width)
        await reviewShot(page, `reports-answer-${width}-${scheme}`, true)

        await openPage(page, width)
        await expect(page.getByRole("group", { name: "Folders" })).toBeVisible()
        await expect(sharedList(page)).toBeVisible()
        await page.waitForLoadState("networkidle")
        await growToContent(page, width)
        await reviewShot(page, `reports-lists-${width}-${scheme}`, true)

        await openPage(page, width)
        await savedRow(page, STORED_TITLES.fixedMine).getByTestId("report-name").click()
        await expect(page.getByTestId("stored-table")).toBeVisible()
        await page.waitForLoadState("networkidle")
        await growToContent(page, width)
        await reviewShot(page, `reports-fixed-copy-${width}-${scheme}`, true)
      }
    })

    test(`the conditions window and the export window at four widths, ${scheme}`, async ({ page }) => {
      test.setTimeout(300_000)
      await ensureTeam()
      for (const width of WIDTHS) {
        await openPage(page, width)
        await page.getByTestId("build-by-hand").click()
        const conditions = conditionsDialog(page)
        await addCondition(conditions, "Gave")
        await conditionRow(conditions, "gave").getByLabel("Amount in that time", { exact: true }).selectOption({ label: "More than" })
        await conditionRow(conditions, "gave").getByLabel("Amount", { exact: true }).fill("500")
        await addCondition(conditions, "Tagged")
        await settled(conditions)
        await reviewShot(page, `reports-conditions-${width}-${scheme}`, true)
        await conditions.getByRole("button", { name: "Cancel", exact: true }).click()
        await expect(conditions).toBeHidden()

        await page.getByTestId("suggestion-year_end_not_yet").click()
        await expectAnswer(page, YEAR_END.criteria)
        await answer(page).getByTestId("export-report").click()
        const exportDialog = page.getByTestId("export-report-dialog")
        await expect(exportDialog).toBeVisible()
        await settled(exportDialog)
        await reviewShot(page, `reports-export-${width}-${scheme}`, true)
        await exportDialog.getByRole("button", { name: "Cancel", exact: true }).click()
        await expect(exportDialog).toBeHidden()
      }
    })
  })
}

/* ───────── 22. One real question ───────── */

test("one real question: Asking…, then an answer; nothing is saved", async ({ page }) => {
  test.skip(!process.env.ANTHROPIC_API_KEY, "needs ANTHROPIC_API_KEY for the dev server's model call")
  test.setTimeout(120_000)
  const before = await savedReportCount()
  await openPage(page)
  await page.getByTestId("ask-input").fill("Who gave last year-end but not yet this year?")
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("ask-button")).toHaveText("Asking…")
  await expect(page.getByTestId("ask-button")).toBeDisabled()
  await expect(answer(page).getByTestId("scout-sentence")).toBeVisible({ timeout: 45_000 })
  await expect(answer(page).getByTestId("understood-line")).toBeVisible()
  await expect(page.getByTestId("ask-button")).toHaveText("Ask")
  await expect(answer(page).getByTestId("save-report")).toBeVisible()
  expect(await savedReportCount()).toBe(before)
})

/* ───────── 23. Last: switch off ───────── */

test("with experience_v2 switched off the v1 Reports screen is back at the same address", async ({ page }) => {
  await withFeature("experience_v2", false, async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(PAGE_URL)
    await expect(page.getByRole("tab", { name: "Saved Reports" })).toBeVisible()
    await expect(page.getByTestId("reports-v2")).toHaveCount(0)
  })
})
