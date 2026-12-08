import { expect, test, type Locator, type Page } from "@playwright/test"

import { BTN_PRIMARY } from "@/components/v2/home/home-utils"
import { money } from "@/lib/donor-profile/format"
import { daysBetween, localDate } from "@/lib/home/week"
import { declinedLabel, fiscalYearWindow, receivedLabel } from "@/lib/major-gifts/asks"
import { GROUP_CAP, READY_CAP } from "@/lib/major-gifts/rules"
import { meterToGo } from "@/lib/major-gifts/scout"
import type { AskStage, AskStatus, GroupKey, PersonMeter } from "@/lib/major-gifts/types"
import { logTouchpoint, loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { pointsForKind } from "@/lib/meter/rules"
import { setMeterCapacity } from "@/lib/meter/service"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Major gifts (`/dashboard/pipeline`) against the local stack.
 *
 * The suite inserts its own people into the sample organisation, named "Zz6 ...",
 * a second team member (TEAMMATE), the asks below, and a temporary second
 * organisation ("Zz6 Other Org") the signed-in user must never see. All of it is
 * removed afterwards, also after a failure; a crashed earlier run is cleaned up
 * at the start. `org_major_gift_rules` is deleted for the sample organisation
 * before and after (so the defaults apply: working on, assigned on, amount off),
 * the signed-in owner's role is put back, the `major_gift_rules.updated` audit
 * rows written during the run are removed, `touchpoint_meter` and `quick_log` go
 * back to what they were, and `experience_v2` is left off, as every other suite
 * expects.
 *
 * Dates: the server works out "today" in the browser's time zone, and the browser
 * runs on this machine, so fixtures are built from this machine's clock. Meters
 * use manual capacities in multiples of the organisation's "text" touchpoint
 * points (TEXT_POINTS, checked to be 3 or more so 2 × TEXT_POINTS ≥ 5, the
 * smallest capacity). Every touchpoint is logged now (so it counts on the meter,
 * whose first cycle starts at the epoch) but dated `daysAgo` days back (so "last
 * touchpoint" and Out of touch read that date).
 *
 * ── Fixture people (sample organisation; ids in `ids`, names in PEOPLE) ──
 *
 *   key          owner     meter (cap / fill)   touchpoints (days ago)  ask              expected group
 *   ready        you       2t / 2t  (full)      text 4, text 2          won (closed)     ready
 *   close        teammate  3t / 2t  (2/3)       text 5, text 3          solicited        close
 *   building     you       6t / 1t              text 3                  qualified        building
 *   silent       you       6t / 1t              text 70                 committed        out_of_touch
 *   never        teammate  none                 none                    none             out_of_touch (no touchpoint)
 *   closeSilent  no one    3t / 2t  (2/3)       text 75, text 65        lost (closed)    out_of_touch (not close: silence wins)
 *   openAsk      no one    none                 none                    identified       out_of_touch (listed only for the open ask)
 *   notListed    no one    none                 none                    none             NOT LISTED with default rules; one
 *                                                                                         $25,000 gift dated today, so the
 *                                                                                         amount rule (any measure, ≤ $25,000)
 *                                                                                         brings them in
 *
 *   (t = TEXT_POINTS. closeSilent is brought in by "People you're working": the
 *   meter is two thirds full and its size was set by hand.)
 *
 * ── Fixture asks (sample organisation; ids in `asks`, details in ASKS) ──
 *
 *   identified  openAsk      $12,340  Planning
 *   qualified   building     $8,760   Planning
 *   solicited   close        $15,430  Asked
 *   committed   silent       $20,210  Promised
 *   won         ready        $5,120   Received (inserted closed today, so the trigger stamps closed_at)
 *   lost        closeSilent  $3,090   Declined (inserted closed today)
 *
 * ── The other organisation (`otherOrg`) ──
 *
 *   OTHER_DONOR ("Zz6 Quillon Elsewhere"): full meter (capacity 10, 10 carried
 *   points), assigned to the signed-in owner's user id, one recent text, one
 *   open ask of $7,777,777 (otherOrg.askId).
 *   A misfiled ask (otherOrg.misfiledAskId, $6,666,666): organization_id is the
 *   SAMPLE organisation but donor_id is OTHER_DONOR. The page must never show it.
 */

const PREFIX = "Zz6"
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter", "quick_log"] as const
const PAGE_URL = "/dashboard/pipeline"
const RULES_ACTION = "major_gift_rules.updated"
/** Audit rows written from here on are this run's (a little slack for clock skew). */
const SUITE_STARTED = new Date(Date.now() - 60_000).toISOString()

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

const TEAMMATE = {
  email: "zz6-teammate@example.test",
  /** `getOrgAssignees` reads `user_metadata.full_name`; pills show the first name. */
  fullName: "Tessa Teammate",
  firstName: "Tessa",
}

const OTHER_ORG = `${PREFIX} Other Org`
const OTHER_DONOR = { name: `${PREFIX} Quillon Elsewhere`, first: "Quillon", last: "Elsewhere" }
const OTHER_ASK = { title: `${PREFIX} Elsewhere legacy gift`, amount: 7_777_777 }
const MISFILED_ASK = { title: `${PREFIX} Misfiled ask`, amount: 6_666_666 }

/** The amount rule's person: one gift of this much, dated today. */
const BIG_GIFT = 25_000

type PersonKey = "ready" | "close" | "building" | "silent" | "never" | "closeSilent" | "openAsk" | "notListed"
type Owner = "you" | "teammate" | null

interface PersonFixture {
  name: string
  first: string
  last: string
  owner: Owner
  /** The group the page should put them in with default rules; null = not listed. */
  group: GroupKey | null
  /** Manual meter capacity in multiples of TEXT_POINTS; null = no meter row. */
  capacityTexts: number | null
  /** One "text" touchpoint per entry, dated this many days ago. */
  textsDaysAgo: number[]
}

const PEOPLE: Record<PersonKey, PersonFixture> = {
  ready: { name: `${PREFIX} Rhea Ready`, first: "Rhea", last: "Ready", owner: "you", group: "ready", capacityTexts: 2, textsDaysAgo: [4, 2] },
  close: { name: `${PREFIX} Cleo Close`, first: "Cleo", last: "Close", owner: "teammate", group: "close", capacityTexts: 3, textsDaysAgo: [5, 3] },
  building: { name: `${PREFIX} Bram Building`, first: "Bram", last: "Building", owner: "you", group: "building", capacityTexts: 6, textsDaysAgo: [3] },
  silent: { name: `${PREFIX} Sid Silent`, first: "Sid", last: "Silent", owner: "you", group: "out_of_touch", capacityTexts: 6, textsDaysAgo: [70] },
  never: { name: `${PREFIX} Nell Never`, first: "Nell", last: "Never", owner: "teammate", group: "out_of_touch", capacityTexts: null, textsDaysAgo: [] },
  closeSilent: { name: `${PREFIX} Cass Quietclose`, first: "Cass", last: "Quietclose", owner: null, group: "out_of_touch", capacityTexts: 3, textsDaysAgo: [75, 65] },
  openAsk: { name: `${PREFIX} Otis Openask`, first: "Otis", last: "Openask", owner: null, group: "out_of_touch", capacityTexts: null, textsDaysAgo: [] },
  notListed: { name: `${PREFIX} Nina Notlisted`, first: "Nina", last: "Notlisted", owner: null, group: null, capacityTexts: null, textsDaysAgo: [] },
}
const PERSON_KEYS = Object.keys(PEOPLE) as PersonKey[]

type AskKey = "identified" | "qualified" | "solicited" | "committed" | "won" | "lost"

interface AskFixture {
  person: PersonKey
  title: string
  amount: number
  status: AskStatus
  stage: AskStage
}

const ASKS: Record<AskKey, AskFixture> = {
  identified: { person: "openAsk", title: `${PREFIX} Year-end gift`, amount: 12_340, status: "identified", stage: "planning" },
  qualified: { person: "building", title: `${PREFIX} Building fund`, amount: 8_760, status: "qualified", stage: "planning" },
  solicited: { person: "close", title: `${PREFIX} Scholarship`, amount: 15_430, status: "solicited", stage: "asked" },
  committed: { person: "silent", title: `${PREFIX} Roof appeal`, amount: 20_210, status: "committed", stage: "promised" },
  won: { person: "ready", title: `${PREFIX} Spring gift`, amount: 5_120, status: "closed_won", stage: "received" },
  lost: { person: "closeSilent", title: `${PREFIX} Capital pledge`, amount: 3_090, status: "closed_lost", stage: "declined" },
}
const ASK_KEYS = Object.keys(ASKS) as AskKey[]

const OPEN_STAGE_STATUSES: Record<"planning" | "asked" | "promised", AskStatus[]> = {
  planning: ["identified", "qualified"],
  asked: ["solicited"],
  promised: ["committed"],
}

// ── Module state (filled in beforeAll; read by every test) ──────────────────

let orgId = ""
let ownerId = ""
let teammateId = ""
/** The signed-in owner's role in the sample organisation at the start ("owner" from the seed). */
let priorRole = ""
/** Points of one "text" touchpoint in the sample organisation. */
let TEXT_POINTS = 0
const ids: Partial<Record<PersonKey, string>> = {}
const asks: Partial<Record<AskKey, string>> = {}
/** The local day of each person's last seeded touchpoint (absent = none). */
const lastTouchDay: Partial<Record<PersonKey, string>> = {}
const otherOrg = { id: "", donorId: "", askId: "", misfiledAskId: "" }
/** Every donor id this file created in the sample organisation, so afterAll can remove them even if a name changed. */
const created = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()

const idOf = (key: PersonKey): string => {
  const id = ids[key]
  if (!id) throw new Error(`Fixture ${key} was not created`)
  return id
}
const askIdOf = (key: AskKey): string => {
  const id = asks[key]
  if (!id) throw new Error(`Ask ${key} was not created`)
  return id
}
const ownerIdOf = (owner: Owner): string | null =>
  owner === "you" ? ownerId : owner === "teammate" ? teammateId : null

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

async function deleteRulesRow() {
  assertLocalStack()
  const { error } = await admin.from("org_major_gift_rules").delete().eq("org_id", orgId)
  if (error) throw new Error(`org_major_gift_rules: ${error.message}`)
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
  const { data: orgs, error: orgsError } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (orgsError) throw new Error(`organizations: ${orgsError.message}`)
  for (const org of (orgs ?? []) as Array<{ id: string }>) {
    // Its donors take the misfiled ask (sample org, their donor) with them, and a donor moved there by a crashed test.
    const { data: inOrg } = await admin.from("donors").select("id").eq("org_id", org.id)
    await deleteDonors(((inOrg ?? []) as Array<{ id: string }>).map((d) => d.id))
    const opps = await admin.from("opportunities").delete().eq("organization_id", org.id)
    if (opps.error) throw new Error(`opportunities: ${opps.error.message}`)
    const { error } = await admin.from("organizations").delete().eq("id", org.id)
    if (error) throw new Error(`organizations: ${error.message}`)
  }
  otherOrg.id = ""

  const found = new Set<string>(created)
  const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  if (error) throw new Error(`donors: ${error.message}`)
  for (const d of (data ?? []) as Array<{ id: string }>) found.add(d.id)
  await deleteDonors([...found])
  created.clear()

  await removeTeammate()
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
  const { error } = await admin
    .from("organization_members")
    .update({ role })
    .eq("organization_id", orgId)
    .eq("user_id", ownerId)
  if (error) throw new Error(`organization_members: ${error.message}`)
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

async function touch(donorId: string, kind: string, iso: string, org = orgId) {
  assertLocalStack()
  const result = await logTouchpoint(admin, { orgId: org, userId: ownerId, donorId, kind, content: `${PREFIX} ${kind}`, date: iso })
  if (!result.ok) throw new Error(result.message)
}

async function insertAsk(row: { organizationId: string; donorId: string; title: string; amount: number; status: AskStatus }): Promise<string> {
  assertLocalStack()
  const { data, error } = await admin
    .from("opportunities")
    .insert({
      organization_id: row.organizationId,
      donor_id: row.donorId,
      title: row.title,
      amount: row.amount,
      status: row.status,
    })
    .select("id")
    .single()
  if (error || !data) throw new Error(`opportunities: ${error?.message}`)
  return (data as { id: string }).id
}

type AskSnapshot = { organization_id: string; donor_id: string; title: string; amount: number; status: string }

/** An ask as stored, by id only (any organisation); null when it does not exist. */
async function askSnapshot(id: string): Promise<AskSnapshot | null> {
  const { data, error } = await admin
    .from("opportunities")
    .select("organization_id, donor_id, title, amount, status")
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(`opportunities: ${error.message}`)
  if (!data) return null
  const r = data as { organization_id: string; donor_id: string; title: string; amount: unknown; status: string }
  return { ...r, amount: Number(r.amount) }
}

/** Points an ask at another organisation and donor (or back). */
async function pointAsk(id: string, to: { organizationId: string; donorId: string }) {
  assertLocalStack()
  const { error } = await admin
    .from("opportunities")
    .update({ organization_id: to.organizationId, donor_id: to.donorId })
    .eq("id", id)
  if (error) throw new Error(`opportunities: ${error.message}`)
}

async function moveDonor(donorId: string, toOrg: string) {
  assertLocalStack()
  const { error } = await admin.from("donors").update({ org_id: toOrg }).eq("id", donorId)
  if (error) throw new Error(`donors: ${error.message}`)
}

type RulesRow = {
  org_id: string
  include_working: boolean
  include_assigned: boolean
  include_amount: boolean
  amount: number | string | null
  amount_measure: string
  updated_by: string | null
}

/** The sample organisation's `org_major_gift_rules` row; null when it has none (defaults apply). */
async function rulesRow(): Promise<RulesRow | null> {
  const { data, error } = await admin.from("org_major_gift_rules").select("*").eq("org_id", orgId).maybeSingle()
  if (error) throw new Error(`org_major_gift_rules: ${error.message}`)
  return (data as RulesRow | null) ?? null
}

async function rulesAuditCount(): Promise<number> {
  const { count, error } = await admin
    .from("audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("action", RULES_ACTION)
  if (error || count === null) throw new Error(error?.message ?? "count failed")
  return count
}

/** The sample organisation's own open asks per stage: by organization_id AND the donor's org_id. */
async function ownOpenStages(): Promise<Record<"planning" | "asked" | "promised", { count: number; cents: number }>> {
  type Row = { id: string; amount: unknown; status: string }
  const rows = await fetchAllRows<Row>((from, to) =>
    admin
      .from("opportunities")
      .select("id, amount, status, donors!inner(org_id)")
      .eq("organization_id", orgId)
      .eq("donors.org_id", orgId)
      .in("status", ["identified", "qualified", "solicited", "committed"])
      .order("id")
      .range(from, to)
  )
  const out = { planning: { count: 0, cents: 0 }, asked: { count: 0, cents: 0 }, promised: { count: 0, cents: 0 } }
  for (const r of rows) {
    for (const stage of ["planning", "asked", "promised"] as const) {
      if (!OPEN_STAGE_STATUSES[stage].includes(r.status as AskStatus)) continue
      out[stage].count += 1
      out[stage].cents += Math.round(Number(r.amount) * 100)
    }
  }
  return out
}

/** "2 asks · $250,000", as the page writes a stage's line. */
const stageLine = (g: { count: number; cents: number }) =>
  `${g.count.toLocaleString("en-US")} ${g.count === 1 ? "ask" : "asks"} · ${money(g.cents / 100)}`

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

  await cleanup()
  await deleteRulesRow()
  priorRole = await readRole()
  if (priorRole === "member") {
    // The seed makes this user the owner; only a crashed run of this file sets "member".
    await setRole("owner")
    priorRole = "owner"
  }
  for (const key of FEATURE_KEYS) await setFeature(orgId, key, true)

  const kinds = await loadTouchpointKinds(admin, orgId)
  TEXT_POINTS = pointsForKind(kinds, "text")
  if (TEXT_POINTS < 3) throw new Error(`The "text" touchpoint is worth ${TEXT_POINTS} points; the meter fixtures need 3 or more`)

  // A second team member, so the owner pills and Portfolios show.
  {
    const { data, error } = await admin.auth.admin.createUser({
      email: TEAMMATE.email,
      email_confirm: true,
      user_metadata: { full_name: TEAMMATE.fullName },
    })
    if (error || !data.user) throw new Error(`auth user: ${error?.message}`)
    teammateId = data.user.id
    const member = await admin
      .from("organization_members")
      .insert({ user_id: teammateId, organization_id: orgId, role: "member" })
    if (member.error) throw new Error(`organization_members: ${member.error.message}`)
  }

  // The people. Meters first (manual size; the first cycle starts at the epoch), then their touchpoints.
  for (const key of PERSON_KEYS) {
    const p = PEOPLE[key]
    const row: Record<string, unknown> = {
      display_name: p.name,
      first_name: p.first,
      last_name: p.last,
      assigned_to: ownerIdOf(p.owner),
    }
    if (key === "notListed") {
      row.last_donation_date = TODAY
      row.last_donation_amount = BIG_GIFT
    }
    ids[key] = await insertDonor(row)

    if (p.capacityTexts !== null) {
      const cap = await setMeterCapacity(admin, {
        orgId,
        donorId: idOf(key),
        userId: ownerId,
        capacity: p.capacityTexts * TEXT_POINTS,
      })
      if (!cap.ok) throw new Error(cap.message)
    }
    for (const days of p.textsDaysAgo) {
      const at = daysAgoIso(days)
      await touch(idOf(key), "text", at)
      const day = localDate(at, TZ)
      const seen = lastTouchDay[key]
      if (!seen || day > seen) lastTouchDay[key] = day
    }
  }

  // The amount rule's person: one large gift today.
  {
    const { error } = await admin
      .from("donations")
      .insert({ org_id: orgId, donor_id: idOf("notListed"), amount: BIG_GIFT, date: TODAY })
    if (error) throw new Error(`donations: ${error.message}`)
  }

  // The asks. Closed ones are inserted closed, so the trigger stamps closed_at now.
  for (const key of ASK_KEYS) {
    const a = ASKS[key]
    asks[key] = await insertAsk({ organizationId: orgId, donorId: idOf(a.person), title: a.title, amount: a.amount, status: a.status })
  }

  // Another organisation with a ready donor and an open ask, plus one ask misfiled under the sample organisation.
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
        display_name: OTHER_DONOR.name,
        first_name: OTHER_DONOR.first,
        last_name: OTHER_DONOR.last,
        assigned_to: ownerId,
        last_donation_date: TODAY,
        last_donation_amount: 999,
      },
      otherOrg.id
    )
    const cap = await setMeterCapacity(admin, { orgId: otherOrg.id, donorId: otherOrg.donorId, userId: ownerId, capacity: 10 })
    if (!cap.ok) throw new Error(cap.message)
    const full = await admin
      .from("donor_meters")
      .update({ carried_points: 10 })
      .eq("donor_id", otherOrg.donorId)
      .eq("org_id", otherOrg.id)
    if (full.error) throw new Error(`donor_meters: ${full.error.message}`)
    await touch(otherOrg.donorId, "text", daysAgoIso(1), otherOrg.id)
    otherOrg.askId = await insertAsk({
      organizationId: otherOrg.id,
      donorId: otherOrg.donorId,
      title: OTHER_ASK.title,
      amount: OTHER_ASK.amount,
      status: "identified",
    })
    otherOrg.misfiledAskId = await insertAsk({
      organizationId: orgId,
      donorId: otherOrg.donorId,
      title: MISFILED_ASK.title,
      amount: MISFILED_ASK.amount,
      status: "identified",
    })
  }
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  assertLocalStack()
  if (!orgId) return
  try {
    if (priorRole && (await readRole()) !== priorRole) await setRole(priorRole)
    await deleteRulesRow()
    const audit = await admin
      .from("audit_logs")
      .delete()
      .eq("org_id", orgId)
      .eq("action", RULES_ACTION)
      .gte("created_at", SUITE_STARTED)
    if (audit.error) throw new Error(`audit_logs: ${audit.error.message}`)
    await cleanup()
  } finally {
    await restoreFeatures()
  }
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  // "Ask Scout" would ask a model: answer with an empty stream. Only the POST; history stays real.
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
      : route.continue()
  )
})

/* ───────── Page helpers ───────── */

/** Opens Major gifts and waits until it has loaded (the skeleton carries the same test id with aria-busy). */
async function openPage(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(PAGE_URL)
  await expect(page.locator('[data-testid="major-gifts"]:not([aria-busy="true"])')).toBeVisible()
  await expect(page.getByTestId("mg-asks")).toBeVisible()
}

/** A person's row in Getting close, Building, Out of touch or In touch. */
const row = (page: Page, donorId: string) => page.locator(`[data-testid="mg-row"][data-donor-id="${donorId}"]`)
/** A person's Ready card. */
const readyCard = (page: Page, donorId: string) => page.locator(`[data-testid="mg-ready-card"][data-donor-id="${donorId}"]`)
const askRow = (page: Page, askId: string) => page.locator(`[data-testid="mg-ask-row"][data-ask-id="${askId}"]`)
const askDialog = (page: Page) => page.getByTestId("mg-ask-dialog")
const rulesDialog = (page: Page) => page.getByTestId("mg-rules-dialog")
const ruleSwitch = (dialog: Locator, label: "People you're working" | "People someone looks after" | "Givers over an amount") =>
  dialog.getByRole("switch", { name: label, exact: true })

/** Makes every ask of a stage visible: opens Received / Declined and presses "Show all" when there is one. */
async function revealAsks(page: Page, stage: AskStage) {
  const box = page.getByTestId(`mg-stage-${stage}`)
  if (stage === "received" || stage === "declined") {
    const toggle = box.locator('button[aria-expanded="false"]')
    if ((await toggle.count()) > 0) await toggle.click()
  }
  const more = box.getByRole("button", { name: /^Show all \d/ })
  if ((await more.count()) > 0) await more.click()
}

async function revealAllAsks(page: Page) {
  for (const stage of ["planning", "asked", "promised", "received", "declined"] as const) {
    if ((await page.getByTestId(`mg-stage-${stage}`).count()) > 0) await revealAsks(page, stage)
  }
}

/** Opens a fixture ask's window from its row. */
async function openAsk(page: Page, key: AskKey): Promise<Locator> {
  await revealAsks(page, ASKS[key].stage)
  await askRow(page, askIdOf(key)).getByRole("button").click()
  await expect(askDialog(page)).toBeVisible()
  return askDialog(page)
}

/** Opens "Who's on this list" from the header. */
async function openRules(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Who's on this list", exact: true }).first().click()
  await expect(rulesDialog(page)).toBeVisible()
  return rulesDialog(page)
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

/* ───────── 1. Organisation scoping ───────── */

test("another organisation never shows: not its person, not its ask, not a misfiled ask, not in the totals", async ({ page }) => {
  await openPage(page)
  await revealAllAsks(page)
  // The fixtures are on the page, so it is not empty for some other reason.
  await expect(askRow(page, askIdOf("identified"))).toBeVisible()

  const body = page.locator("body")
  for (const text of [
    OTHER_DONOR.name,
    OTHER_DONOR.first,
    OTHER_ASK.title,
    money(OTHER_ASK.amount),
    MISFILED_ASK.title,
    money(MISFILED_ASK.amount),
  ]) {
    await expect(body).not.toContainText(text)
  }
  await expect(row(page, otherOrg.donorId)).toHaveCount(0)
  await expect(readyCard(page, otherOrg.donorId)).toHaveCount(0)
  await expect(askRow(page, otherOrg.askId)).toHaveCount(0)
  await expect(askRow(page, otherOrg.misfiledAskId)).toHaveCount(0)
  await expect(page.locator(`a[href*="${otherOrg.donorId}"]`)).toHaveCount(0)

  // Each open stage's line equals the organisation's own open asks, read independently.
  const own = await ownOpenStages()
  for (const stage of ["planning", "asked", "promised"] as const) {
    const box = page.getByTestId(`mg-stage-${stage}`)
    if (own[stage].count === 0) await expect(box).toHaveCount(0)
    else await expect(box).toContainText(stageLine(own[stage]))
  }
})

test("an ask moved to another organisation cannot be changed", async ({ page }) => {
  const id = askIdOf("solicited")
  const before = await askSnapshot(id)
  if (!before) throw new Error("solicited ask missing")
  await openPage(page)
  const dialog = await openAsk(page, "solicited")
  await pointAsk(id, { organizationId: otherOrg.id, donorId: otherOrg.donorId })
  try {
    await dialog.locator("#mg-ask-amount").fill("99999")
    await dialog.locator("#mg-ask-title").fill(`${PREFIX} Changed from elsewhere`)
    await dialog.getByTestId("mg-ask-save").click()
    await expect(page.getByText("That ask is no longer there.")).toBeVisible()
    expect(await askSnapshot(id)).toEqual({ ...before, organization_id: otherOrg.id, donor_id: otherOrg.donorId })
  } finally {
    await pointAsk(id, { organizationId: before.organization_id, donorId: before.donor_id })
  }
  expect(await askSnapshot(id)).toEqual(before)
})

test("…nor deleted", async ({ page }) => {
  const id = askIdOf("committed")
  const before = await askSnapshot(id)
  if (!before) throw new Error("committed ask missing")
  await openPage(page)
  const dialog = await openAsk(page, "committed")
  await pointAsk(id, { organizationId: otherOrg.id, donorId: otherOrg.donorId })
  try {
    await dialog.getByTestId("mg-ask-delete").click()
    await dialog.getByTestId("mg-ask-delete-confirm").click()
    await expect(page.getByText("That ask is no longer there.")).toBeVisible()
    expect(await askSnapshot(id)).toEqual({ ...before, organization_id: otherOrg.id, donor_id: otherOrg.donorId })
  } finally {
    await pointAsk(id, { organizationId: before.organization_id, donorId: before.donor_id })
  }
  expect(await askSnapshot(id)).toEqual(before)
})

test("an ask cannot be added for a person who has moved to another organisation", async ({ page }) => {
  const donorId = idOf("never")
  const name = PEOPLE.never.name
  await openPage(page)
  await page.getByTestId("mg-add-ask").click()
  const dialog = askDialog(page)
  await expect(dialog).toBeVisible()
  await dialog.locator("#mg-ask-person").fill(name)
  await dialog.getByRole("button", { name, exact: true }).click()
  await expect(dialog.getByTestId("mg-ask-person")).toHaveText(name)

  await moveDonor(donorId, otherOrg.id)
  try {
    await dialog.locator("#mg-ask-title").fill(`${PREFIX} Moved away gift`)
    await dialog.locator("#mg-ask-amount").fill("4321")
    await dialog.getByTestId("mg-ask-save").click()
    await expect(dialog.getByText("That person isn't in your list any more.")).toBeVisible()
    await expect(dialog).toBeVisible()
    const { count, error } = await admin
      .from("opportunities")
      .select("id", { count: "exact", head: true })
      .eq("donor_id", donorId)
    if (error) throw new Error(error.message)
    expect(count).toBe(0)
  } finally {
    await moveDonor(donorId, orgId)
  }
})

/* ───────── 2. Roles ───────── */

test("a member cannot change who's on the list", async ({ page }) => {
  await openPage(page)
  const dialog = await openRules(page)
  await setRole("member")
  try {
    // The window was opened as an owner; the save is refused on the server.
    await ruleSwitch(dialog, "People you're working").click()
    await dialog.getByTestId("mg-rules-save").click()
    await expect(dialog.getByRole("alert")).toHaveText("Only an owner or admin can change this.")
    expect(await rulesRow()).toBeNull()

    // Loaded as a member: read-only.
    await openPage(page)
    const readOnly = await openRules(page)
    await expect(readOnly).toContainText("Only an owner or admin can change this.")
    const switches = readOnly.getByRole("switch")
    await expect(switches).toHaveCount(3)
    for (let i = 0; i < 3; i++) await expect(switches.nth(i)).toBeDisabled()
    await expect(readOnly.getByTestId("mg-rules-save")).toHaveCount(0)
  } finally {
    await setRole(priorRole)
  }
})

test("an owner's save is written and audited", async ({ page }) => {
  const auditBefore = await rulesAuditCount()
  try {
    await openPage(page)
    const dialog = await openRules(page)
    const assigned = ruleSwitch(dialog, "People someone looks after")
    await expect(assigned).toHaveAttribute("aria-checked", "true")
    await assigned.click()
    await expect(assigned).toHaveAttribute("aria-checked", "false")
    await dialog.getByTestId("mg-rules-save").click()
    await expect(page.getByText("List updated")).toBeVisible()
    await expect(dialog).toBeHidden()

    await expect.poll(async () => (await rulesRow())?.include_assigned).toBe(false)
    const saved = await rulesRow()
    expect(saved).toMatchObject({ include_working: true, include_assigned: false, include_amount: false, updated_by: ownerId })

    await expect.poll(rulesAuditCount).toBe(auditBefore + 1)
    const { data, error } = await admin
      .from("audit_logs")
      .select("user_id, entity_type, entity_id, details")
      .eq("org_id", orgId)
      .eq("action", RULES_ACTION)
      .order("created_at", { ascending: false })
      .limit(1)
      .single()
    if (error || !data) throw new Error(`audit_logs: ${error?.message}`)
    expect(data).toMatchObject({
      user_id: ownerId,
      entity_type: "organization",
      entity_id: orgId,
      details: {
        before: { includeWorking: true, includeAssigned: true, includeAmount: false },
        after: { includeWorking: true, includeAssigned: false, includeAmount: false },
      },
    })
  } finally {
    // Later tests start from the defaults.
    await deleteRulesRow()
  }
})

/* ───────── 3. Switch off while the page is open ───────── */

test("with experience_v2 switched off, every action refuses", async ({ page }) => {
  // (a) The rules window.
  await openPage(page)
  const rules = await openRules(page)
  await withFeatureOff("experience_v2", async () => {
    await ruleSwitch(rules, "People you're working").click()
    await rules.getByTestId("mg-rules-save").click()
    await expect(rules.getByRole("alert")).toHaveText("Couldn't save that. Try again.")
    expect(await rulesRow()).toBeNull()
  })

  // (b) An ask's window.
  const id = askIdOf("qualified")
  const before = await askSnapshot(id)
  if (!before) throw new Error("qualified ask missing")
  await openPage(page)
  const dialog = await openAsk(page, "qualified")
  await withFeatureOff("experience_v2", async () => {
    await dialog.locator("#mg-ask-amount").fill("1")
    await dialog.getByTestId("mg-ask-save").click()
    await expect(dialog.getByRole("alert")).toHaveText("Couldn't save that. Try again.")
    expect(await askSnapshot(id)).toEqual(before)
  })
})

// ── Everyday behaviour (added by the second half) ──

const WIDTHS = [375, 768, 1024, 1280, 1440]
const MEASURES = ["In one fiscal year", "In their lifetime", "In a single gift"] as const

/* ───────── Helpers for the everyday tests ───────── */

/** Opens an address (with a query, say) and waits until the page has loaded. */
async function openPageAt(page: Page, url: string, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  await waitLoaded(page)
}

async function waitLoaded(page: Page) {
  await expect(page.locator('[data-testid="major-gifts"]:not([aria-busy="true"])')).toBeVisible()
  await expect(page.getByTestId("mg-asks")).toBeVisible()
}

/** Presses every "Show all" in Ready to ask and in the people groups until none is left. */
async function revealPeople(page: Page) {
  const scopes = [page.getByTestId("mg-ready"), page.locator('section[aria-labelledby="mg-people-heading"]')]
  for (const scope of scopes) {
    for (let guard = 0; guard < 20; guard++) {
      const more = scope.getByRole("button", { name: /^Show all \d/ })
      if ((await more.count()) === 0) break
      await more.first().click()
    }
  }
}

const peopleGroup = (page: Page, group: GroupKey) => page.getByTestId(`mg-group-${group}`)

/** A person's row (or Ready card) inside one group. */
const inGroup = (page: Page, group: GroupKey, donorId: string) =>
  group === "ready"
    ? peopleGroup(page, "ready").locator(`[data-testid="mg-ready-card"][data-donor-id="${donorId}"]`)
    : peopleGroup(page, group).locator(`[data-testid="mg-row"][data-donor-id="${donorId}"]`)

/** Whether a person is in a group once every group is open (use inside `expect.poll`). */
async function isIn(page: Page, group: GroupKey, key: PersonKey): Promise<boolean> {
  await revealPeople(page)
  return (await inGroup(page, group, idOf(key)).count()) > 0
}

/** Whether a person is listed anywhere on the page, as a row or a Ready card. */
async function isListed(page: Page, key: PersonKey): Promise<boolean> {
  await revealPeople(page)
  const id = idOf(key)
  return (await row(page, id).count()) + (await readyCard(page, id).count()) > 0
}

/** A fixture ask's row inside one stage of Asks in motion. */
const askIn = (page: Page, stage: AskStage, askId: string) =>
  page.getByTestId(`mg-stage-${stage}`).locator(`[data-testid="mg-ask-row"][data-ask-id="${askId}"]`)

/** Opens an ask's window from its row in a stage, opening the stage first. */
async function openAskIn(page: Page, stage: AskStage, askId: string): Promise<Locator> {
  await revealAsks(page, stage)
  await askIn(page, stage, askId).getByRole("button").click()
  await expect(askDialog(page)).toBeVisible()
  return askDialog(page)
}

/** Waits until an ask shows in a stage (after the page's quiet reload). */
async function expectAskIn(page: Page, stage: AskStage, askId: string) {
  await expect
    .poll(
      async () => {
        await revealAsks(page, stage)
        return askIn(page, stage, askId).count()
      },
      { timeout: 15_000, message: `ask ${askId} under ${stage}` }
    )
    .toBe(1)
}

const toastText = (page: Page, text: string) => page.getByText(text, { exact: true }).first()

async function setSwitch(sw: Locator, on: boolean) {
  if (((await sw.getAttribute("aria-checked")) === "true") !== on) await sw.click()
}

/** Opens "Who's on this list", lets `change` edit it, saves, and waits for the window to close. */
async function saveRules(page: Page, change: (dialog: Locator) => Promise<void>) {
  const dialog = await openRules(page)
  await change(dialog)
  await dialog.getByTestId("mg-rules-save").click()
  await expect(toastText(page, "List updated")).toBeVisible()
  await expect(dialog).toBeHidden()
}

async function meterAskCount(donorId: string): Promise<number> {
  const { count, error } = await admin.from("meter_asks").select("id", { count: "exact", head: true }).eq("donor_id", donorId)
  if (error || count === null) throw new Error(`meter_asks: ${error?.message}`)
  return count
}

async function interactionIds(donorId: string): Promise<Set<string>> {
  const { data, error } = await admin.from("interactions").select("id").eq("donor_id", donorId)
  if (error) throw new Error(`interactions: ${error.message}`)
  return new Set(((data ?? []) as Array<{ id: string }>).map((r) => r.id))
}

/** Removes interactions a test added to a person (everything not in `keep`). */
async function deleteInteractionsExcept(donorId: string, keep: Set<string>) {
  assertLocalStack()
  const extra = [...(await interactionIds(donorId))].filter((id) => !keep.has(id))
  if (extra.length === 0) return
  const { error } = await admin.from("interactions").delete().in("id", extra)
  if (error) throw new Error(`interactions: ${error.message}`)
}

async function deleteAsk(askId: string) {
  assertLocalStack()
  const { error } = await admin.from("opportunities").delete().eq("id", askId)
  if (error) throw new Error(`opportunities: ${error.message}`)
}

async function deleteAsksTitled(title: string) {
  assertLocalStack()
  const { error } = await admin.from("opportunities").delete().eq("organization_id", orgId).eq("title", title)
  if (error) throw new Error(`opportunities: ${error.message}`)
}

async function askStored(askId: string): Promise<{ status: string; title: string; amount: number; closed_at: string | null } | null> {
  const { data, error } = await admin.from("opportunities").select("status, title, amount, closed_at").eq("id", askId).maybeSingle()
  if (error) throw new Error(`opportunities: ${error.message}`)
  if (!data) return null
  const r = data as { status: string; title: string; amount: unknown; closed_at: string | null }
  return { ...r, amount: Number(r.amount) }
}

/** Saves a rules row with every rule off (the empty state); undone by `deleteRulesRow()`. */
async function allRulesOff() {
  assertLocalStack()
  const { error } = await admin.from("org_major_gift_rules").upsert(
    { org_id: orgId, include_working: false, include_assigned: false, include_amount: false, amount: null, amount_measure: "fiscal_year" },
    { onConflict: "org_id" }
  )
  if (error) throw new Error(`org_major_gift_rules: ${error.message}`)
}

async function orgFiscalWindow() {
  const { data, error } = await admin.from("organizations").select("fiscal_year_start_month").eq("id", orgId).single()
  if (error || !data) throw new Error(`organizations: ${error?.message}`)
  return fiscalYearWindow(TODAY, Number((data as { fiscal_year_start_month: number | null }).fiscal_year_start_month ?? 1))
}

const sameClasses = (a: string, b: string) => {
  const left = a.trim().split(/\s+/).sort()
  const right = b.trim().split(/\s+/).sort()
  return left.length === right.length && left.every((c, i) => c === right[i])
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

/* ───────── 4. The page ───────── */

test("the page: one Major gifts heading, Scout's summary says nothing that is not on the page, no sideways scroll", async ({ page }) => {
  await openPage(page)
  await expect(page.locator("h1:visible")).toHaveCount(1)
  await expect(page.locator("h1:visible")).toHaveText("Major gifts")

  const summary = page.getByTestId("mg-summary")
  await expect(summary).toBeVisible()
  const text = (await summary.innerText()).trim()
  expect(text.length).toBeGreaterThan(0)
  // The summary's numbers are in the data: each one is written somewhere on the page too.
  const bodyText = await page.locator("body").innerText()
  for (const n of text.match(/\d[\d,.]*/g) ?? []) expect(bodyText).toContain(n.replace(/[.,]+$/, ""))

  for (const width of WIDTHS) await expectNoSidewaysScroll(page, width)
})

/* ───────── 5. Groups ───────── */

test("each person is in the group the rules give them, with the right row text", async ({ page }) => {
  await openPage(page)
  await revealPeople(page)

  for (const key of PERSON_KEYS) {
    const { group } = PEOPLE[key]
    if (group === null) continue
    await expect(inGroup(page, group, idOf(key)), `${PEOPLE[key].name} in ${group}`).toHaveCount(1)
  }

  // Silence wins over a nearly full meter.
  await expect(inGroup(page, "out_of_touch", idOf("closeSilent"))).toHaveCount(1)
  await expect(inGroup(page, "close", idOf("closeSilent"))).toHaveCount(0)
  await expect(page.getByTestId("mg-group-close").getByText(PEOPLE.closeSilent.name)).toHaveCount(0)

  // Not listed anywhere with the default rules.
  await expect(row(page, idOf("notListed"))).toHaveCount(0)
  await expect(readyCard(page, idOf("notListed"))).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText(PEOPLE.notListed.name)

  // Row texts.
  const closeMeter: PersonMeter = {
    fill: 2 * TEXT_POINTS,
    capacity: 3 * TEXT_POINTS,
    manual: true,
    cycleStartedAt: null,
  }
  await expect(inGroup(page, "close", idOf("close"))).toContainText(meterToGo(closeMeter))
  const silentDay = lastTouchDay.silent
  if (!silentDay) throw new Error("silent has no seeded touchpoint")
  await expect(inGroup(page, "out_of_touch", idOf("silent"))).toContainText(`${daysBetween(silentDay, TODAY)} days ago`)
  await expect(inGroup(page, "out_of_touch", idOf("never"))).toContainText("no touchpoint yet")
})

/* ───────── 6. Caps ───────── */

test("long groups show ten rows and Ready shows three cards, then Show all opens the rest in place", async ({ page }) => {
  try {
    await openPage(page)
    // With the default rules only the fixture people are listed, too few to fill a group. The amount
    // rule at one dollar brings in everyone in the sample organisation who has ever given.
    await saveRules(page, async (dialog) => {
      await setSwitch(ruleSwitch(dialog, "Givers over an amount"), true)
      await dialog.locator("#mg-rule-amount-value").fill("1")
      await dialog.getByRole("radio", { name: "In their lifetime" }).check()
    })
    await expect(page.getByRole("button", { name: /^Show all \d+$/ }).first()).toBeVisible()
    await capsHold(page)
  } finally {
    await deleteRulesRow()
  }
})

async function capsHold(page: Page) {
  let checked = 0

  const countOf = async (button: Locator): Promise<number> => {
    const match = /^Show all (\d+)$/.exec(((await button.first().textContent()) ?? "").trim())
    if (!match) throw new Error("Show all button without a count")
    return Number(match[1])
  }

  for (const key of ["close", "building", "out_of_touch"] as const) {
    const group = peopleGroup(page, key)
    if ((await group.count()) === 0) continue
    const rows = group.getByTestId("mg-row")
    const more = group.getByRole("button", { name: /^Show all \d+$/ })
    if ((await more.count()) === 0) {
      expect(await rows.count()).toBeLessThanOrEqual(GROUP_CAP)
      continue
    }
    await expect(rows).toHaveCount(GROUP_CAP)
    const n = await countOf(more)
    expect(n).toBeGreaterThan(GROUP_CAP)
    await more.click()
    await expect(rows).toHaveCount(n)
    await expect(more).toHaveCount(0)
    checked++
  }

  const ready = page.getByTestId("mg-ready")
  const cards = ready.getByTestId("mg-ready-card")
  const readyMore = ready.getByRole("button", { name: /^Show all \d+$/ })
  if ((await readyMore.count()) === 0) {
    expect(await cards.count()).toBeLessThanOrEqual(READY_CAP)
  } else {
    await expect(cards).toHaveCount(READY_CAP)
    const n = await countOf(readyMore)
    await readyMore.click()
    await expect(cards).toHaveCount(n)
    await expect(readyMore).toHaveCount(0)
    checked++
  }
  expect(checked, "no group was long enough to need Show all").toBeGreaterThan(0)
}

/* ───────── 7. Ready to ask ───────── */

test("Ready to ask: the card says Ready and what filled the meter; only the first Plan the ask is filled", async ({ page }) => {
  await openPage(page)
  await revealPeople(page)
  const card = readyCard(page, idOf("ready"))
  await expect(card).toBeVisible()
  await expect(card).toContainText("Ready")
  await expect(card).toContainText(meterToGo({ fill: 2 * TEXT_POINTS, capacity: 2 * TEXT_POINTS, manual: true, cycleStartedAt: null }))
  await expect(card.getByText(/^The meter filled/)).toBeVisible()

  const plan = page.getByRole("button", { name: "Plan the ask", exact: true })
  const total = await plan.count()
  expect(total).toBeGreaterThan(0)
  const filled: number[] = []
  for (let i = 0; i < total; i++) {
    if (sameClasses((await plan.nth(i).getAttribute("class")) ?? "", BTN_PRIMARY)) filled.push(i)
  }
  expect(filled).toEqual([0])
  const firstCardButton = page.getByTestId("mg-ready-card").first().getByRole("button", { name: "Plan the ask", exact: true })
  expect(sameClasses((await firstCardButton.getAttribute("class")) ?? "", BTN_PRIMARY)).toBe(true)
})

/* ───────── 8. Who's on this list changes who is listed ───────── */

test("People someone looks after, switched off, drops the person only an owner brought in", async ({ page }) => {
  try {
    await openPage(page)
    await expect.poll(() => isListed(page, "never")).toBe(true)
    await saveRules(page, (dialog) => setSwitch(ruleSwitch(dialog, "People someone looks after"), false))
    await expect.poll(() => isListed(page, "never"), { timeout: 15_000 }).toBe(false)
    expect(await isListed(page, "openAsk")).toBe(true)
  } finally {
    await deleteRulesRow()
  }
})

test("People you're working, switched off, drops the person only an open ask brought in", async ({ page }) => {
  try {
    await openPage(page)
    await expect.poll(() => isListed(page, "openAsk")).toBe(true)
    await saveRules(page, (dialog) => setSwitch(ruleSwitch(dialog, "People you're working"), false))
    await expect.poll(() => isListed(page, "openAsk"), { timeout: 15_000 }).toBe(false)
    expect(await isListed(page, "never")).toBe(true)
  } finally {
    await deleteRulesRow()
  }
})

test("Givers over an amount brings in the person at the amount, in each of the three measures, and not one cent over", async ({ page }) => {
  try {
    await openPage(page)
    expect(await isListed(page, "notListed")).toBe(false)
    for (const measure of MEASURES) {
      await saveRules(page, async (dialog) => {
        await setSwitch(ruleSwitch(dialog, "Givers over an amount"), true)
        await dialog.locator("#mg-rule-amount-value").fill("25000")
        await dialog.getByRole("radio", { name: measure }).check()
      })
      await expect.poll(() => isListed(page, "notListed"), { timeout: 15_000, message: `${measure}, 25,000` }).toBe(true)

      await saveRules(page, async (dialog) => {
        await dialog.locator("#mg-rule-amount-value").fill("25000.01")
      })
      await expect.poll(() => isListed(page, "notListed"), { timeout: 15_000, message: `${measure}, 25,000.01` }).toBe(false)
    }
  } finally {
    await deleteRulesRow()
  }
})

test("with every rule off the page lists no one and says so", async ({ page }) => {
  try {
    await openPage(page)
    await saveRules(page, async (dialog) => {
      await setSwitch(ruleSwitch(dialog, "People you're working"), false)
      await setSwitch(ruleSwitch(dialog, "People someone looks after"), false)
      await expect(ruleSwitch(dialog, "Givers over an amount")).toHaveAttribute("aria-checked", "false")
    })
    await expect(page.getByTestId("mg-empty")).toContainText("Every rule is switched off, so no one is listed.", { timeout: 15_000 })
    await expect(page.getByTestId("mg-summary")).toHaveCount(0)
    await expect(page.getByTestId("mg-row")).toHaveCount(0)
  } finally {
    await deleteRulesRow()
  }
})

test("the amount rule needs an amount; Save waits for a change and saves nothing when the amount is missing", async ({ page }) => {
  try {
    await openPage(page)
    const dialog = await openRules(page)
    const save = dialog.getByTestId("mg-rules-save")
    await expect(save).toBeDisabled()
    await ruleSwitch(dialog, "Givers over an amount").click()
    await expect(save).toBeEnabled()
    await save.click()
    await expect(dialog.getByText("Enter an amount more than zero.")).toBeVisible()
    await expect(dialog).toBeVisible()
    expect(await rulesRow()).toBeNull()
    // Back to how it was: Save is disabled again.
    await ruleSwitch(dialog, "Givers over an amount").click()
    await expect(save).toBeDisabled()
  } finally {
    await deleteRulesRow()
  }
})

/* ───────── 9. Owner pills and Portfolios ───────── */

test("the owner pills narrow the page, are kept in the address, and Portfolios switch them on", async ({ page }) => {
  await openPage(page)
  const pills = page.getByTestId("mg-owner-pills")
  const tessa = pills.getByRole("button", { name: TEAMMATE.firstName, exact: true })
  const everyone = pills.getByRole("button", { name: "Everyone", exact: true })
  await expect(everyone).toHaveAttribute("aria-pressed", "true")
  await expect(pills.getByRole("button", { name: "You", exact: true })).toBeVisible()
  await expect(tessa).toBeVisible()

  const ownerParam = () => new URL(page.url()).searchParams.get("owner")

  await tessa.click()
  await expect(tessa).toHaveAttribute("aria-pressed", "true")
  await expect.poll(ownerParam).toBe(teammateId)
  await revealPeople(page)
  await revealAllAsks(page)
  // Her people stay, the signed-in owner's go.
  await expect(row(page, idOf("close"))).toHaveCount(1)
  await expect(row(page, idOf("never"))).toHaveCount(1)
  for (const key of ["building", "silent"] as const) await expect(row(page, idOf(key))).toHaveCount(0)
  await expect(readyCard(page, idOf("ready"))).toHaveCount(0)
  await expect(page.getByTestId("mg-row").filter({ hasNotText: `${TEAMMATE.firstName} looks after this` })).toHaveCount(0)
  await expect(page.getByTestId("mg-ready-card").filter({ hasNotText: `${TEAMMATE.firstName}'s relationship` })).toHaveCount(0)
  // The asks shown are her people's.
  await expect(askRow(page, askIdOf("solicited"))).toHaveCount(1)
  for (const key of ["qualified", "committed", "identified"] as const) await expect(askRow(page, askIdOf(key))).toHaveCount(0)

  // A reload keeps the pill.
  await page.reload()
  await waitLoaded(page)
  await expect(tessa).toHaveAttribute("aria-pressed", "true")
  expect(ownerParam()).toBe(teammateId)

  // Everyone takes the parameter away.
  await everyone.click()
  await expect(everyone).toHaveAttribute("aria-pressed", "true")
  await expect.poll(ownerParam).toBeNull()
  await revealPeople(page)
  await expect(row(page, idOf("building"))).toHaveCount(1)

  // Something that is not a team member is ignored and removed.
  await openPageAt(page, `${PAGE_URL}?owner=not-a-user`)
  await expect(pills.getByRole("button", { name: "Everyone", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect.poll(ownerParam).toBeNull()

  // A Portfolios entry switches on that person's pill.
  await openPage(page)
  const portfolios = page.getByTestId("mg-portfolios")
  const entry = portfolios.getByRole("button", { name: new RegExp(TEAMMATE.fullName) })
  await expect(entry).toContainText("2 people")
  await expect(entry).toContainText("1 close, 1 out of touch")
  await entry.click()
  await expect(pills.getByRole("button", { name: TEAMMATE.firstName, exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect.poll(ownerParam).toBe(teammateId)
})

/* ───────── 10. Asks in motion ───────── */

test("asks sit under their stage, each stage's line is the organisation's own, Received and Declined read right", async ({ page }) => {
  await openPage(page)
  for (const key of ASK_KEYS) {
    const ask = ASKS[key]
    await revealAsks(page, ask.stage)
    await expect(askIn(page, ask.stage, askIdOf(key)), `${key} under ${ask.stage}`).toHaveCount(1)
  }
  // Planning holds both the To Contact and the Qualified ask.
  await revealAsks(page, "planning")
  await expect(askIn(page, "planning", askIdOf("identified"))).toHaveCount(1)
  await expect(askIn(page, "planning", askIdOf("qualified"))).toHaveCount(1)

  const own = await ownOpenStages()
  for (const stage of ["planning", "asked", "promised"] as const) {
    await expect(page.getByTestId(`mg-stage-${stage}`)).toContainText(stageLine(own[stage]))
  }

  const fy = await orgFiscalWindow()
  const received = page.getByTestId("mg-stage-received")
  await expect(received.locator("button[aria-expanded]").first()).toContainText(`${receivedLabel(fy)} · `)
  const declined = page.getByTestId("mg-stage-declined")
  const declinedToggle = declined.locator("button[aria-expanded]").first()
  await expect(declinedToggle).toHaveText(new RegExp(`^${declinedLabel(fy)} · \\d[\\d,]* asks?$`))
  await expect(declinedToggle).not.toContainText("$")
})

/* ───────── 11. Add an ask ───────── */

test("Add an ask: the window checks its fields, finds a person by name, and the ask lands under Planning", async ({ page }) => {
  const title = `${PREFIX} Added from the page`
  try {
    await openPage(page)
    await page.getByTestId("mg-add-ask").click()
    const dialog = askDialog(page)
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("heading", { name: "Add an ask" })).toBeVisible()

    await dialog.getByTestId("mg-ask-save").click()
    await expect(dialog.getByText("Choose a person.")).toBeVisible()
    await expect(dialog.getByText("Say what the ask is for.")).toBeVisible()
    await expect(dialog.getByText("Enter an amount more than zero.")).toBeVisible()

    await dialog.locator("#mg-ask-person").fill(`${PREFIX} Zzqnomatch`)
    await expect(dialog.getByText("No one by that name.")).toBeVisible()

    const name = PEOPLE.building.name
    await dialog.locator("#mg-ask-person").fill(name)
    await dialog.getByRole("button", { name, exact: true }).click()
    await expect(dialog.getByTestId("mg-ask-person")).toHaveText(name)
    await dialog.locator("#mg-ask-title").fill(title)
    await dialog.locator("#mg-ask-amount").fill("6,500")
    await dialog.getByTestId("mg-ask-save").click()

    await expect(toastText(page, "Ask saved")).toBeVisible()
    await expect(dialog).toBeHidden()
    const { data, error } = await admin.from("opportunities").select("id, status, amount, donor_id").eq("organization_id", orgId).eq("title", title)
    if (error) throw new Error(`opportunities: ${error.message}`)
    const saved = (data ?? []) as Array<{ id: string; status: string; amount: unknown; donor_id: string }>
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ status: "identified", donor_id: idOf("building") })
    expect(Number(saved[0].amount)).toBe(6500)
    await expectAskIn(page, "planning", saved[0].id)
    await expect(askIn(page, "planning", saved[0].id)).toContainText(`${name} · ${title}`)
  } finally {
    await deleteAsksTitled(title)
  }
})

/* ───────── 12. Edit, move, close, delete ───────── */

test("editing only the title leaves a Qualified ask Qualified", async ({ page }) => {
  const id = askIdOf("qualified")
  const before = await askStored(id)
  if (!before) throw new Error("qualified ask missing")
  const renamed = `${PREFIX} Building fund, renamed`
  try {
    await openPage(page)
    const dialog = await openAskIn(page, "planning", id)
    await expect(dialog.getByRole("heading", { name: "Edit this ask" })).toBeVisible()
    await expect(dialog.locator("#mg-ask-title")).toHaveValue(ASKS.qualified.title)
    await dialog.locator("#mg-ask-title").fill(renamed)
    await dialog.getByTestId("mg-ask-save").click()
    await expect(toastText(page, "Ask saved")).toBeVisible()
    await expect(dialog).toBeHidden()
    expect(await askStored(id)).toMatchObject({ status: "qualified", title: renamed, amount: before.amount })
  } finally {
    const { error } = await admin.from("opportunities").update({ title: before.title }).eq("id", id)
    if (error) throw new Error(`opportunities: ${error.message}`)
  }
})

test("an ask moves from stage to stage, offers Record an ask when it closes, reopens, and can be deleted", async ({ page }) => {
  const donorId = idOf("building")
  const title = `${PREFIX} Throwaway ask`
  const askId = await insertAsk({ organizationId: orgId, donorId, title, amount: 4321, status: "identified" })
  const asksBefore = await meterAskCount(donorId)
  try {
    await openPage(page)

    // Planning to Asked.
    let dialog = await openAskIn(page, "planning", askId)
    await dialog.locator("#mg-ask-stage").selectOption({ label: "Asked" })
    await dialog.getByTestId("mg-ask-save").click()
    await expect(toastText(page, "Ask saved")).toBeVisible()
    await expect(dialog).toBeHidden()
    await expectAskIn(page, "asked", askId)
    expect(await askStored(askId)).toMatchObject({ status: "solicited", closed_at: null })

    // Asked to Received: the record-ask window is offered, and closing it saves nothing.
    dialog = await openAskIn(page, "asked", askId)
    await dialog.locator("#mg-ask-stage").selectOption({ label: "Received" })
    await dialog.getByTestId("mg-ask-save").click()
    await expect(toastText(page, "Ask saved")).toBeVisible()
    const record = page.getByRole("dialog", { name: "Record an ask" })
    await expect(record).toBeVisible()
    await expect(record).toContainText(title)
    await expect(record).toContainText(PEOPLE.building.name)
    await expect(record).toContainText("as won")
    await page.keyboard.press("Escape")
    await expect(record).toBeHidden()
    expect(await meterAskCount(donorId)).toBe(asksBefore)
    const closed = await askStored(askId)
    expect(closed?.status).toBe("closed_won")
    expect(closed?.closed_at).not.toBeNull()
    await expectAskIn(page, "received", askId)

    // Received back to Planning: open again, no close date.
    dialog = await openAskIn(page, "received", askId)
    await dialog.locator("#mg-ask-stage").selectOption({ label: "Planning" })
    await dialog.getByTestId("mg-ask-save").click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole("dialog", { name: "Record an ask" })).toHaveCount(0)
    await expectAskIn(page, "planning", askId)
    expect(await askStored(askId)).toMatchObject({ status: "identified", closed_at: null })

    // Delete asks first; "Keep it" cancels.
    dialog = await openAskIn(page, "planning", askId)
    await dialog.getByTestId("mg-ask-delete").click()
    await expect(dialog.getByText("Delete this ask?")).toBeVisible()
    await dialog.getByRole("button", { name: "Keep it" }).click()
    await expect(dialog.getByText("Delete this ask?")).toHaveCount(0)
    expect(await askStored(askId)).not.toBeNull()
    await dialog.getByTestId("mg-ask-delete").click()
    await dialog.getByTestId("mg-ask-delete-confirm").click()
    await expect(toastText(page, "Ask deleted")).toBeVisible()
    await expect(dialog).toBeHidden()
    expect(await askStored(askId)).toBeNull()
    await expect.poll(() => askIn(page, "planning", askId).count(), { timeout: 15_000 }).toBe(0)
  } finally {
    await deleteAsk(askId)
  }
})

/* ───────── 13. Plan the ask and Record an ask ───────── */

test("Plan the ask opens a new ask for the person, or their open ask; Record an ask opens its window and saves nothing", async ({ page }) => {
  const donorId = idOf("ready")
  const name = PEOPLE.ready.name
  const asksBefore = await meterAskCount(donorId)

  // No open ask (the fixture's only ask is closed): a new one, with the person fixed.
  await openPage(page)
  await revealPeople(page)
  await readyCard(page, donorId).getByRole("button", { name: "Plan the ask", exact: true }).click()
  let dialog = askDialog(page)
  await expect(dialog.getByRole("heading", { name: "Add an ask" })).toBeVisible()
  await expect(dialog.getByTestId("mg-ask-person")).toHaveText(name)
  await expect(dialog.locator("#mg-ask-person")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()

  // An open ask: that ask.
  const title = `${PREFIX} Plan ahead`
  const askId = await insertAsk({ organizationId: orgId, donorId, title, amount: 9999, status: "qualified" })
  try {
    await openPage(page)
    await revealPeople(page)
    await readyCard(page, donorId).getByRole("button", { name: "Plan the ask", exact: true }).click()
    dialog = askDialog(page)
    await expect(dialog.getByRole("heading", { name: "Edit this ask" })).toBeVisible()
    await expect(dialog.locator("#mg-ask-title")).toHaveValue(title)
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
  } finally {
    await deleteAsk(askId)
  }

  // Record an ask.
  await openPage(page)
  await revealPeople(page)
  await readyCard(page, donorId).getByRole("button", { name: "Record an ask", exact: true }).click()
  const record = page.getByRole("dialog", { name: "Record an ask" })
  await expect(record).toBeVisible()
  await expect(record).toContainText(name)
  await page.keyboard.press("Escape")
  await expect(record).toBeHidden()
  expect(await meterAskCount(donorId)).toBe(asksBefore)
})

/* ───────── 14. Reach out ───────── */

test("Reach out opens the quick log for that person, and a logged touchpoint moves them out of Out of touch", async ({ page }) => {
  const donorId = idOf("silent")
  const name = PEOPLE.silent.name
  const keep = await interactionIds(donorId)
  try {
    await openPage(page)
    await expect.poll(() => isIn(page, "out_of_touch", "silent")).toBe(true)
    await inGroup(page, "out_of_touch", donorId).getByRole("button", { name: `Reach out to ${name}` }).click()
    const dialog = page.getByRole("dialog", { name: "Log a touchpoint" })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(name)).toBeVisible()
    await dialog.getByRole("radio", { name: /^Text/ }).click()
    await dialog.getByRole("button", { name: "Log touchpoint" }).click()
    await expect(dialog).toBeHidden()

    // The page reloads quietly: their meter is two sixths full, so Building.
    await expect.poll(() => isIn(page, "out_of_touch", "silent"), { timeout: 15_000 }).toBe(false)
    await expect.poll(() => isIn(page, "building", "silent"), { timeout: 15_000 }).toBe(true)
  } finally {
    await deleteInteractionsExcept(donorId, keep)
  }
})

test("with quick_log off, Reach out is a link to the profile", async ({ page }) => {
  await withFeatureOff("quick_log", async () => {
    await openPage(page)
    await revealPeople(page)
    const donorId = idOf("silent")
    const link = inGroup(page, "out_of_touch", donorId).getByRole("link", { name: `Reach out to ${PEOPLE.silent.name}` })
    await expect(link).toHaveAttribute("href", `/dashboard/donors/${donorId}`)
    await expect(inGroup(page, "out_of_touch", donorId).getByRole("button", { name: /^Reach out/ })).toHaveCount(0)
  })
})

/* ───────── 15. Meter off ───────── */

test("with the meter off there is no Ready or Getting close, and rows show the last gift", async ({ page }) => {
  const donorId = idOf("silent")
  const giftDay = localDate(daysAgoIso(100), TZ)
  {
    const { error } = await admin
      .from("donors")
      .update({ last_donation_date: giftDay, last_donation_amount: 1234 })
      .eq("id", donorId)
      .eq("org_id", orgId)
    if (error) throw new Error(`donors: ${error.message}`)
  }
  try {
    await withFeatureOff("touchpoint_meter", async () => {
      await openPage(page)
      await expect(page.getByTestId("mg-ready")).toHaveCount(0)
      await expect(page.getByTestId("mg-group-close")).toHaveCount(0)
      await expect(page.getByTestId("mg-group-building")).toHaveCount(0)
      await expect(page.getByTestId("mg-group-in_touch")).toBeVisible()
      await expect(page.getByTestId("mg-group-out_of_touch")).toBeVisible()
      await revealPeople(page)
      // The ready fixture has been in touch lately; the silent one has not.
      await expect(inGroup(page, "in_touch", idOf("ready"))).toHaveCount(1)
      const silent = inGroup(page, "out_of_touch", donorId)
      await expect(silent).toContainText(`Last gift ${money(1234)} · `)
      await expect(silent.getByRole("img")).toHaveCount(0)
      await expect(page.getByTestId("mg-summary")).not.toContainText(/ready/i)
    })
  } finally {
    const { error } = await admin
      .from("donors")
      .update({ last_donation_date: null, last_donation_amount: null })
      .eq("id", donorId)
      .eq("org_id", orgId)
    if (error) throw new Error(`donors: ${error.message}`)
  }
})

/* ───────── 16. Keyboard ───────── */

test("keyboard only: header buttons by Tab, windows open with Enter and close with Escape, pills with Space, an ask with Enter", async ({ page }) => {
  await openPage(page)
  await page.getByRole("heading", { name: "Major gifts", level: 1 }).click()
  const rules = page.getByRole("button", { name: "Who's on this list", exact: true }).first()
  const add = page.getByTestId("mg-add-ask")
  await page.keyboard.press("Tab")
  await expect(rules).toBeFocused()
  // An owner with the meter on also has "Who has a meter" (slice 17) between the two.
  const meterChoice = page.getByTestId("meter-choice-open")
  if (await meterChoice.isVisible()) {
    await page.keyboard.press("Tab")
    await expect(meterChoice).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("dialog", { name: "Who has a meter" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog", { name: "Who has a meter" })).toBeHidden()
    await expect(meterChoice).toBeFocused()
  }
  // With the meter on there is also "Points per touchpoint" (slice 20) before "Add an ask".
  await expect(add).toBeVisible()
  const points = page.getByTestId("points-open")
  if (await points.isVisible()) {
    await page.keyboard.press("Tab")
    await expect(points).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("dialog", { name: "Points per touchpoint" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog", { name: "Points per touchpoint" })).toBeHidden()
    await expect(points).toBeFocused()
  }
  await page.keyboard.press("Tab")
  await expect(add).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(askDialog(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(askDialog(page)).toBeHidden()
  await expect(add).toBeFocused()

  await rules.focus()
  await page.keyboard.press("Enter")
  await expect(rulesDialog(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(rulesDialog(page)).toBeHidden()
  await expect(rules).toBeFocused()

  const pills = page.getByTestId("mg-owner-pills")
  const tessa = pills.getByRole("button", { name: TEAMMATE.firstName, exact: true })
  await tessa.focus()
  await page.keyboard.press("Space")
  await expect(tessa).toHaveAttribute("aria-pressed", "true")
  const everyone = pills.getByRole("button", { name: "Everyone", exact: true })
  await everyone.focus()
  await page.keyboard.press("Space")
  await expect(everyone).toHaveAttribute("aria-pressed", "true")

  await revealAsks(page, "planning")
  await askIn(page, "planning", askIdOf("qualified")).getByRole("button").focus()
  await page.keyboard.press("Enter")
  await expect(askDialog(page)).toBeVisible()
  await expect(askDialog(page).getByRole("heading", { name: "Edit this ask" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(askDialog(page)).toBeHidden()
})

// Not tested: a section failing on its own ("Couldn't load this." with Try again). It needs a read to fail,
// which cannot be done without breaking the local database.

/* ───────── Screenshots for a human to look at (not assertions) ───────── */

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

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots, ${scheme}`, () => {
    test.use({ colorScheme: scheme })

    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => window.localStorage.setItem("theme", value), scheme)
    })

    test(`the page at four widths, ${scheme}`, async ({ page }) => {
      test.setTimeout(240_000)
      for (const width of WIDTHS) {
        await openPageAt(page, PAGE_URL, width)
        await expect(page.getByTestId("mg-group-out_of_touch")).toBeVisible()
        await page.waitForLoadState("networkidle")
        await growToContent(page, width)
        await reviewShot(page, `major-gifts-${width}-${scheme}`, true)
      }
    })

    test(`with the teammate's pill on, ${scheme}`, async ({ page }) => {
      await openPage(page, 1440)
      await page.getByTestId("mg-owner-pills").getByRole("button", { name: TEAMMATE.firstName, exact: true }).click()
      await expect(page.getByTestId("mg-row").first()).toBeVisible()
      await page.waitForLoadState("networkidle")
      await growToContent(page, 1440)
      await reviewShot(page, `major-gifts-owner-1440-${scheme}`, true)
    })

    test(`the ask window and the rules window, ${scheme}`, async ({ page }) => {
      test.setTimeout(240_000)
      for (const width of [1440, 375]) {
        await openPage(page, width)

        await page.getByTestId("mg-add-ask").click()
        await expect(askDialog(page)).toBeVisible()
        await settled(askDialog(page))
        await reviewShot(page, `major-gifts-ask-add-${width}-${scheme}`)
        await page.keyboard.press("Escape")
        await expect(askDialog(page)).toBeHidden()

        await openAsk(page, "qualified")
        await settled(askDialog(page))
        await reviewShot(page, `major-gifts-ask-edit-${width}-${scheme}`)
        await page.keyboard.press("Escape")
        await expect(askDialog(page)).toBeHidden()

        // The amount rule switched on and not saved.
        const dialog = await openRules(page)
        await ruleSwitch(dialog, "Givers over an amount").click()
        await dialog.locator("#mg-rule-amount-value").fill("25,000")
        await settled(dialog)
        await reviewShot(page, `major-gifts-rules-${width}-${scheme}`)
        await page.keyboard.press("Escape")
        await expect(dialog).toBeHidden()
      }
      expect(await rulesRow()).toBeNull()
    })

    test(`no one listed, ${scheme}`, async ({ page }) => {
      await allRulesOff()
      try {
        await openPage(page, 1440)
        await expect(page.getByTestId("mg-empty")).toBeVisible()
        await page.waitForLoadState("networkidle")
        await reviewShot(page, `major-gifts-empty-1440-${scheme}`)
      } finally {
        await deleteRulesRow()
      }
    })

    test(`the meter off, ${scheme}`, async ({ page }) => {
      test.setTimeout(120_000)
      await withFeatureOff("touchpoint_meter", async () => {
        await openPage(page, 1440)
        await expect(page.getByTestId("mg-group-in_touch")).toBeVisible()
        await page.waitForLoadState("networkidle")
        await growToContent(page, 1440)
        await reviewShot(page, `major-gifts-meter-off-1440-${scheme}`, true)
      })
    })
  })
}

/* ───────── Last: switch off ───────── */

test("with experience_v2 switched off the old board is back", async ({ page }) => {
  await withFeatureOff("experience_v2", async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(PAGE_URL)
    await expect(page.getByRole("heading", { name: "To Contact", exact: true })).toBeVisible()
    await expect(page.getByTestId("major-gifts")).toHaveCount(0)
  })
})
