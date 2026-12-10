import { expect, test, type Locator, type Page } from "@playwright/test"

import { buildChart } from "@/lib/campaigns/chart"
import {
  amountsLine,
  datesLine,
  leadPill,
  noGoalLine,
  otherStatus,
  percentOf,
  priorYearRowLine,
  priorYearSummary,
  progressLabel,
} from "@/lib/campaigns/format"
import { computePace } from "@/lib/campaigns/pace"
import { scoutLine } from "@/lib/campaigns/scout"
import { loadCampaignDays, loadCampaignLabel, loadCampaigns, loadPriorYearPage } from "@/lib/campaigns/service"
import { priorYearWindow } from "@/lib/campaigns/status"
import { PRIOR_YEAR_PAGE, type Campaign, type DayTotal, type PriorYearPerson } from "@/lib/campaigns/types"
import { longDate } from "@/lib/donor-profile/format"
import { addDays, localDate } from "@/lib/home/week"
import { logTouchpoint, loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { pointsForKind } from "@/lib/meter/rules"
import { setMeterCapacity } from "@/lib/meter/service"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"

import { admin, assertLocalStack, ensureReviewDir, loaded, main, reviewShot, sampleOrgId, setFeature, sidebar } from "./v2-helpers"

/**
 * Experience v2 Campaigns (`/dashboard/campaigns`) against the local stack.
 *
 * The suite inserts its own campaign labels and people into the sample
 * organisation, all named "Zz9 ...", and a temporary second organisation
 * ("Zz9 Other Organisation") with one campaign, one donor and one gift the
 * signed-in user must never see. All of it is removed afterwards, also after a
 * failure; a crashed earlier run is cleaned up at the start. The audit rows the
 * campaign window writes for "Zz9" campaigns are removed too. `touchpoint_meter`
 * and `quick_log` go back to what they were; `experience_v2` is left off, as
 * every other suite expects.
 *
 * Dates: the server works out "today" in the browser's time zone, and the
 * browser runs on this machine, so every fixture date is built from this
 * machine's local date with the app's own pure date helpers. No fake clock.
 *
 * ── Campaign labels (T = today) ──
 *
 *   yearEnd   goal $100,000   T−29 to T+31 (61 days, today is day 30)
 *   building  goal $250,000   since T−100, no end
 *   spring    goal $5,000     T−80 to T−40 (finished, goal met: $5,200)
 *   autumn    goal $8,000     T−200 to T−150 (finished, short: $6,000)
 *   plain     no goal, no dates ($300 from 2 gifts)
 *
 * ── Gifts (see GIFTS) ──
 *
 *   yearEnd counts $68,400 by today in 4 gifts from Dana, Fred and Gwen (Fred's
 *   $20,000 on the start day, Dana's $30,000 the largest), plus Gwen's $1,000
 *   tomorrow: raised $69,400 in 5 gifts from 3 people. Fred's $5,000 tagged to
 *   it the day before the start and Dana's $7,000 inside its dates but tagged to
 *   building do not count.
 *
 * ── Last year's list for yearEnd (W = priorYearWindow(T−29, T+31)) ──
 *
 *   Theo   three gifts in W, $310,000         → first row
 *   Lara   one gift in W, $250,000, full meter → second row, Ready to ask
 *   Gina   $400,000 in W and $50 yesterday    → not listed (gave again)
 *   Edge Before / First / Last / After: the day before W, W's first day,
 *   W's last day, the day after W → only First and Last are listed.
 */

const PREFIX = "Zz9"
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter", "quick_log"] as const
const PAGE_URL = "/dashboard/campaigns"
const OTHER_ORG = `${PREFIX} Other Organisation`
const SEEDED_LABELS = ["Church Giving", "Corporate Giving", "Year-End Appeal", "Monthly Partners"]
const NEW_DRIVE = `${PREFIX} New drive`
const WIDTHS = [1440, 1024, 768, 375]

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)
const T = (n: number) => addDays(TODAY, n)
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

type LabelKey = "yearEnd" | "building" | "spring" | "autumn" | "plain"

interface LabelFixture {
  name: string
  goal: number | null
  startsOn: string | null
  endsOn: string | null
}

const LABELS: Record<LabelKey, LabelFixture> = {
  yearEnd: { name: `${PREFIX} Year-end`, goal: 100_000, startsOn: T(-29), endsOn: T(31) },
  building: { name: `${PREFIX} Building fund`, goal: 250_000, startsOn: T(-100), endsOn: null },
  spring: { name: `${PREFIX} Spring drive`, goal: 5_000, startsOn: T(-80), endsOn: T(-40) },
  autumn: { name: `${PREFIX} Autumn drive`, goal: 8_000, startsOn: T(-200), endsOn: T(-150) },
  plain: { name: `${PREFIX} Plain label`, goal: null, startsOn: null, endsOn: null },
}
const LABEL_KEYS = Object.keys(LABELS) as LabelKey[]

type PersonKey =
  | "dana"
  | "fred"
  | "gwen"
  | "hana"
  | "ivan"
  | "theo"
  | "lara"
  | "gina"
  | "edgeBefore"
  | "edgeFirst"
  | "edgeLast"
  | "edgeAfter"

const PEOPLE: Record<PersonKey, { name: string; first: string; last: string }> = {
  dana: { name: `${PREFIX} Dana Donor`, first: "Dana", last: "Donor" },
  fred: { name: `${PREFIX} Fred Friend`, first: "Fred", last: "Friend" },
  gwen: { name: `${PREFIX} Gwen Giver`, first: "Gwen", last: "Giver" },
  hana: { name: `${PREFIX} Hana Hidden`, first: "Hana", last: "Hidden" },
  ivan: { name: `${PREFIX} Ivan Ives`, first: "Ivan", last: "Ives" },
  theo: { name: `${PREFIX} Theo Three`, first: "Theo", last: "Three" },
  lara: { name: `${PREFIX} Lara Lastyear`, first: "Lara", last: "Lastyear" },
  gina: { name: `${PREFIX} Gina Gaveagain`, first: "Gina", last: "Gaveagain" },
  edgeBefore: { name: `${PREFIX} Edge Before`, first: "Edge", last: "Before" },
  edgeFirst: { name: `${PREFIX} Edge First`, first: "Edge", last: "First" },
  edgeLast: { name: `${PREFIX} Edge Last`, first: "Edge", last: "Last" },
  edgeAfter: { name: `${PREFIX} Edge After`, first: "Edge", last: "After" },
}
const PERSON_KEYS = Object.keys(PEOPLE) as PersonKey[]

/** Last year's dates for the year-end campaign (the app's own rule; the database must agree). */
const W = priorYearWindow(LABELS.yearEnd.startsOn as string, LABELS.yearEnd.endsOn as string)

interface GiftFixture {
  donor: PersonKey
  amount: number
  date: string
  campaign: LabelKey | null
  anonymous?: boolean
}

const GIFTS: GiftFixture[] = [
  // Year-end: $68,400 by today in four gifts, one on the start day, the largest Dana's $30,000.
  { donor: "fred", amount: 20_000, date: T(-29), campaign: "yearEnd" },
  { donor: "fred", amount: 8_400, date: T(-20), campaign: "yearEnd" },
  { donor: "dana", amount: 30_000, date: T(-10), campaign: "yearEnd" },
  { donor: "gwen", amount: 10_000, date: T(-5), campaign: "yearEnd" },
  // Dated tomorrow: counts in raised, not in the pace.
  { donor: "gwen", amount: 1_000, date: T(1), campaign: "yearEnd" },
  // The day before the start: does not count.
  { donor: "fred", amount: 5_000, date: T(-30), campaign: "yearEnd" },
  // Inside the year-end dates but tagged to the building fund.
  { donor: "dana", amount: 7_000, date: T(-15), campaign: "building" },
  { donor: "fred", amount: 3_000, date: T(-60), campaign: "building" },
  // Spring: $5,200, the largest anonymous.
  { donor: "hana", amount: 3_000, date: T(-70), campaign: "spring", anonymous: true },
  { donor: "ivan", amount: 2_200, date: T(-50), campaign: "spring" },
  // Autumn: $6,000.
  { donor: "hana", amount: 4_000, date: T(-190), campaign: "autumn" },
  { donor: "ivan", amount: 2_000, date: T(-160), campaign: "autumn" },
  // Plain label: $300 from two gifts.
  { donor: "gwen", amount: 100, date: T(-12), campaign: "plain" },
  { donor: "gwen", amount: 200, date: T(-3), campaign: "plain" },
  // Last year's people (no campaign).
  { donor: "theo", amount: 100_000, date: addDays(W.from, 2), campaign: null },
  { donor: "theo", amount: 110_000, date: addDays(W.from, 10), campaign: null },
  { donor: "theo", amount: 100_000, date: addDays(W.from, 20), campaign: null },
  { donor: "lara", amount: 250_000, date: addDays(W.from, 5), campaign: null },
  { donor: "gina", amount: 400_000, date: addDays(W.from, 3), campaign: null },
  { donor: "gina", amount: 50, date: T(-1), campaign: null },
  { donor: "edgeBefore", amount: 900, date: addDays(W.from, -1), campaign: null },
  { donor: "edgeFirst", amount: 900, date: W.from, campaign: null },
  { donor: "edgeLast", amount: 800, date: W.to, campaign: null },
  { donor: "edgeAfter", amount: 800, date: addDays(W.to, 1), campaign: null },
]

const OTHER_CAMPAIGN = { name: `${PREFIX} Elsewhere drive`, goal: 77_777, startsOn: T(-10), endsOn: T(20) }
const OTHER_DONOR = { name: `${PREFIX} Elsa Elsewhere`, first: "Elsa", last: "Elsewhere" }

// ── Module state (filled in beforeAll) ──────────────────────────────────────

let orgId = ""
let ownerId = ""
let textPoints = 0
const ids: Partial<Record<PersonKey, string>> = {}
const labelIds: Partial<Record<LabelKey, string>> = {}
const otherOrg = { id: "", campaignId: "", donorId: "" }
let otherSnapshot: Record<string, unknown> | null = null
/** Every donor id this file created in the sample organisation, so afterAll can remove them even if a name changed. */
const created = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()

const idOf = (key: PersonKey): string => {
  const id = ids[key]
  if (!id) throw new Error(`Fixture ${key} was not created`)
  return id
}
const labelIdOf = (key: LabelKey): string => {
  const id = labelIds[key]
  if (!id) throw new Error(`Label ${key} was not created`)
  return id
}

// ── What the fixtures should add up to (worked out here, not by the app) ────

const inDates = (date: string, l: Pick<LabelFixture, "startsOn" | "endsOn">) =>
  (l.startsOn === null || date >= l.startsOn) && (l.endsOn === null || date <= l.endsOn)

const countedGifts = (key: LabelKey) => GIFTS.filter((g) => g.campaign === key && inDates(g.date, LABELS[key]))

/** The campaign as the page should see it, built from the fixtures alone. */
function expectedCampaign(key: LabelKey): Campaign {
  const l = LABELS[key]
  const gifts = countedGifts(key)
  const cents = gifts.reduce((s, g) => s + Math.round(g.amount * 100), 0)
  const largest = gifts.reduce<GiftFixture | null>((b, g) => (b === null || g.amount > b.amount ? g : b), null)
  const dates = gifts.map((g) => g.date).sort()
  return {
    id: labelIdOf(key),
    name: l.name,
    goal: l.goal,
    startsOn: l.startsOn,
    endsOn: l.endsOn,
    raised: cents / 100,
    gifts: gifts.length,
    people: new Set(gifts.map((g) => g.donor)).size,
    largest: largest
      ? {
          amount: largest.amount,
          date: largest.date,
          donorId: largest.anonymous ? null : idOf(largest.donor),
          donorName: largest.anonymous ? null : PEOPLE[largest.donor].name,
          anonymous: largest.anonymous === true,
        }
      : null,
    firstGiftOn: dates[0] ?? null,
    lastGiftOn: dates[dates.length - 1] ?? null,
  }
}

/** One row per day with gifts, inside the campaign's dates (as `campaign_daily_totals` returns them). */
function expectedDays(key: LabelKey): DayTotal[] {
  const byDay = new Map<string, DayTotal>()
  for (const g of countedGifts(key)) {
    const d = byDay.get(g.date) ?? { day: g.date, amount: 0, gifts: 0 }
    d.amount += g.amount
    d.gifts += 1
    byDay.set(g.date, d)
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))
}

function yearEndPace() {
  const l = LABELS.yearEnd
  return computePace({
    goal: l.goal as number,
    startsOn: l.startsOn as string,
    endsOn: l.endsOn as string,
    days: expectedDays("yearEnd"),
    today: TODAY,
  })
}

function priorPerson(key: PersonKey): PriorYearPerson {
  const gifts = GIFTS.filter((g) => g.donor === key && g.date >= W.from && g.date <= W.to)
  const largest = gifts.reduce((b, g) => (g.amount > b.amount || (g.amount === b.amount && g.date > b.date) ? g : b))
  return {
    donorId: idOf(key),
    name: PEOPLE[key].name,
    total: gifts.reduce((s, g) => s + g.amount, 0),
    gifts: gifts.length,
    largestAmount: largest.amount,
    largestDate: largest.date,
    ready: key === "lara",
  }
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

/** Removes everything this file inserts, found by name and by id, so a dead earlier run is cleaned up too. */
async function cleanup() {
  assertLocalStack()
  if (!orgId) return

  const { data: orgs, error: orgsError } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (orgsError) throw new Error(`organizations: ${orgsError.message}`)
  for (const org of (orgs ?? []) as Array<{ id: string }>) {
    const { data: inOrg, error: donorsError } = await admin.from("donors").select("id").eq("org_id", org.id)
    if (donorsError) throw new Error(`donors: ${donorsError.message}`)
    await deleteDonors(((inOrg ?? []) as Array<{ id: string }>).map((d) => d.id))
    const gifts = await admin.from("donations").delete().eq("org_id", org.id)
    if (gifts.error) throw new Error(`donations: ${gifts.error.message}`)
    const options = await admin.from("org_donation_options").delete().eq("org_id", org.id)
    if (options.error) throw new Error(`org_donation_options: ${options.error.message}`)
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

  // Every "Zz9" campaign label, including those the tests created through the screen.
  const labels = await admin.from("org_donation_options").delete().eq("org_id", orgId).ilike("name", `${PREFIX} %`)
  if (labels.error) throw new Error(`org_donation_options: ${labels.error.message}`)

  const audit = await admin
    .from("audit_logs")
    .delete()
    .eq("org_id", orgId)
    .eq("entity_type", "campaign")
    .ilike("summary", `%${PREFIX}%`)
  if (audit.error) throw new Error(`audit_logs: ${audit.error.message}`)
}

async function restoreFeatures() {
  assertLocalStack()
  if (!orgId) return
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

async function insertLabel(org: string, l: LabelFixture): Promise<string> {
  assertLocalStack()
  const { data, error } = await admin
    .from("org_donation_options")
    .insert({
      org_id: org,
      type: "campaign",
      name: l.name,
      goal_amount: l.goal,
      starts_on: l.startsOn,
      ends_on: l.endsOn,
    })
    .select("id")
    .single()
  if (error || !data) throw new Error(`org_donation_options: ${error?.message}`)
  return (data as { id: string }).id
}

async function touch(donorId: string, kind: string, iso: string) {
  assertLocalStack()
  const result = await logTouchpoint(admin, { orgId, userId: ownerId, donorId, kind, content: `${PREFIX} ${kind}`, date: iso })
  if (!result.ok) throw new Error(result.message)
}

/** A campaign label as stored, by id only (any organisation); null when it does not exist. */
async function labelSnapshot(id: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await admin
    .from("org_donation_options")
    .select("id, org_id, type, name, goal_amount, starts_on, ends_on, sort_order, updated_at")
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(`org_donation_options: ${error.message}`)
  return (data as Record<string, unknown> | null) ?? null
}

/** The sample organisation's campaign labels whose name matches, ignoring case. */
async function labelsNamed(name: string): Promise<Array<{ id: string; name: string; goal_amount: unknown }>> {
  const { data, error } = await admin
    .from("org_donation_options")
    .select("id, name, goal_amount")
    .eq("org_id", orgId)
    .eq("type", "campaign")
    .ilike("name", name)
  if (error) throw new Error(`org_donation_options: ${error.message}`)
  return (data ?? []) as Array<{ id: string; name: string; goal_amount: unknown }>
}

test.describe("Campaigns v2", () => {
  test.describe.configure({ mode: "serial" })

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
    for (const key of FEATURE_KEYS) await setFeature(orgId, key, true)

    const kinds = await loadTouchpointKinds(admin, orgId)
    textPoints = pointsForKind(kinds, "text")
    if (textPoints < 3) throw new Error(`The "text" touchpoint is worth ${textPoints} points; the meter fixture needs 3 or more`)

    for (const key of LABEL_KEYS) labelIds[key] = await insertLabel(orgId, LABELS[key])

    for (const key of PERSON_KEYS) {
      const p = PEOPLE[key]
      ids[key] = await insertDonor({ display_name: p.name, first_name: p.first, last_name: p.last })
    }

    {
      const { error } = await admin.from("donations").insert(
        GIFTS.map((g) => ({
          org_id: orgId,
          donor_id: idOf(g.donor),
          amount: g.amount,
          date: g.date,
          campaign_id: g.campaign ? labelIdOf(g.campaign) : null,
          is_anonymous: g.anonymous === true,
        }))
      )
      if (error) throw new Error(`donations: ${error.message}`)
    }

    // Lara's meter: the capacity first (the cycle starts then), then two texts fill it.
    {
      const cap = await setMeterCapacity(admin, { orgId, donorId: idOf("lara"), userId: ownerId, capacity: 2 * textPoints })
      if (!cap.ok) throw new Error(cap.message)
      await touch(idOf("lara"), "text", daysAgoIso(4))
      await touch(idOf("lara"), "text", daysAgoIso(2))
    }

    // Another organisation with a running campaign, one donor and one gift.
    {
      const { data: org, error } = await admin
        .from("organizations")
        .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
        .select("id")
        .single()
      if (error || !org) throw new Error(`organizations: ${error?.message}`)
      otherOrg.id = (org as { id: string }).id
      otherOrg.campaignId = await insertLabel(otherOrg.id, OTHER_CAMPAIGN)
      otherOrg.donorId = await insertDonor(
        { display_name: OTHER_DONOR.name, first_name: OTHER_DONOR.first, last_name: OTHER_DONOR.last },
        otherOrg.id
      )
      const gift = await admin
        .from("donations")
        .insert({ org_id: otherOrg.id, donor_id: otherOrg.donorId, amount: 4_321, date: T(-2), campaign_id: otherOrg.campaignId })
      if (gift.error) throw new Error(`donations (other org): ${gift.error.message}`)
      otherSnapshot = await labelSnapshot(otherOrg.campaignId)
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
    // "Ask Scout" would ask a model: answer with an empty stream. Only the POST; history stays real.
    await page.route("**/api/chat", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
        : route.continue()
    )
  })

  /* ───────── Page helpers ───────── */

  const root = (page: Page) => page.getByTestId("campaigns-v2")
  const lead = (page: Page) => page.getByTestId("campaign-lead")
  const leadHeading = (page: Page) => lead(page).getByRole("heading", { level: 2 })
  const scout = (page: Page) => page.getByTestId("campaign-scout-line")
  const dialog = (page: Page) => page.getByTestId("campaign-dialog")
  const priorList = (page: Page) => page.getByTestId("campaign-prior-year")
  const others = (page: Page) => page.getByRole("region", { name: "Other campaigns" })
  const noGoal = (page: Page) => page.getByRole("region", { name: "No goal yet" })
  const panel = (page: Page, name: string) => others(page).getByRole("button").filter({ hasText: name })
  const noGoalRow = (page: Page, name: string) => noGoal(page).getByRole("listitem").filter({ hasText: name })
  const toastText = (page: Page, text: string) => page.getByText(text, { exact: true }).first()
  /** A figure under the lead card ("People who gave", "Gifts", "Largest gift"). */
  const figure = (page: Page, label: string) =>
    lead(page).locator("dt", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]")

  /** Opens the page and waits until the lead card has loaded. */
  async function openPage(page: Page, url = PAGE_URL, width = 1440) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(url)
    await expect(lead(page)).toBeVisible()
    await expect(scout(page)).toBeVisible()
  }

  /** Collects page errors, console errors, hydration warnings and failed requests from now on. */
  function watchProblems(page: Page): string[] {
    const problems: string[] = []
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.split("\n")[0]}`))
    page.on("console", (m) => {
      const text = m.text()
      if (m.type() === "error" && !text.startsWith("Failed to load resource")) {
        problems.push(`console.error: ${text.slice(0, 900)}`)
      } else if (/hydrat/i.test(text)) {
        problems.push(`console.${m.type()}: ${text.slice(0, 900)}`)
      }
    })
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname
      // The app's metadata names two favicon files that are not in `public/` (every page, not this one).
      if (r.status() >= 400 && !path.startsWith("/icon")) problems.push(`${r.status()} ${r.request().method()} ${path}`)
    })
    return problems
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
  async function settled(box: Locator) {
    // A cancelled animation rejects its `finished`: that is as settled as a finished one.
    await box.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined)))
    )
  }

  async function expectNoSidewaysScroll(page: Page, label: string) {
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
        message: `sideways scroll, ${label}`,
      })
      .toBeLessThanOrEqual(0)
  }

  /** Every person on the year-end campaign's last-year list, paged through the service. */
  async function wholePriorList(): Promise<string[]> {
    const l = LABELS.yearEnd
    const campaign = { id: labelIdOf("yearEnd"), startsOn: l.startsOn as string, endsOn: l.endsOn as string }
    const first = await loadPriorYearPage(admin, orgId, campaign, { offset: 0, meterOn: true })
    const all = first.rows.map((r) => r.donorId)
    for (let offset = PRIOR_YEAR_PAGE; offset < first.people; offset += PRIOR_YEAR_PAGE) {
      const next = await loadPriorYearPage(admin, orgId, campaign, { offset, meterOn: true })
      all.push(...next.rows.map((r) => r.donorId))
    }
    return all
  }

  /* ───────── 1. Switch off ───────── */

  test("with experience_v2 off the address is not found", async ({ page }) => {
    await setFeature(orgId, "experience_v2", false)
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(PAGE_URL)
      // The not-found page's own words (reworded with the signed-out pages, slice 21).
      await expect(page.getByRole("heading", { name: "We couldn't find that page", level: 1 })).toBeVisible()
      await expect(page.getByTestId("campaigns-v2")).toHaveCount(0)
    } finally {
      await setFeature(orgId, "experience_v2", true)
    }
  })

  /* ───────── 2. Menu ───────── */

  test("the menu has Campaigns after Giving and before Reports, and it is current on the page", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, "/dashboard")
    const names = (await main(page).getByRole("link").allTextContents()).map((t) => t.trim())
    const giving = names.indexOf("Giving")
    expect(giving, `menu: ${names.join(", ")}`).toBeGreaterThanOrEqual(0)
    // Only Giving's own sub-items sit between them.
    const between = names.slice(giving + 1, names.indexOf("Campaigns"))
    expect(between.filter((name) => !["Log a gift", "Grants"].includes(name)), `menu: ${names.join(", ")}`).toEqual([])
    // Reports comes later in the menu (Mailings joined between them in slice 11).
    expect(names.indexOf("Reports")).toBeGreaterThan(names.indexOf("Campaigns"))

    await main(page).getByRole("link", { name: "Campaigns", exact: true }).click()
    await expect(page).toHaveURL(PAGE_URL)
    await expect(lead(page)).toBeVisible()
    await expect(main(page).getByRole("link", { name: "Campaigns", exact: true })).toHaveAttribute("aria-current", "page")
    await expect(sidebar(page).locator('[aria-current="page"]')).toHaveCount(1)
  })

  /* ───────── 3. Lead card on arrival ───────── */

  test("the lead card on arrival is the year-end campaign, with its figures, Scout's line and chart", async ({ page }) => {
    const problems = watchProblems(page)
    await openPage(page)
    const c = expectedCampaign("yearEnd")
    const pace = yearEndPace()

    // Pinned by hand, so a bug shared by the page and the helpers cannot hide.
    expect(c.raised).toBe(69_400)
    expect(c.gifts).toBe(5)
    expect(c.people).toBe(3)
    expect(pace.raisedToDate).toBe(68_400)

    await expect(leadHeading(page)).toHaveText(LABELS.yearEnd.name)
    await expect(page.getByTestId("campaign-raised")).toHaveText("$69,400")
    await expect(lead(page)).toContainText("raised of $100,000")
    await expect(lead(page)).toContainText(`raised of $100,000 · ${percentOf(c.raised, 100_000)}%`)
    await expect(lead(page)).toContainText("69%")

    const pill = leadPill(c, TODAY)
    expect(pill).toBe("31 days left")
    await expect(lead(page).getByText("31 days left", { exact: true })).toBeVisible()
    const dates = datesLine(c, TODAY)
    expect(dates).toBe(`${longDate(T(-29), TODAY)} to ${longDate(T(31), TODAY)}`)
    await expect(lead(page).getByText(dates as string, { exact: true })).toBeVisible()

    const barLabel = progressLabel(c)
    expect(barLabel).toBe(`${LABELS.yearEnd.name}: $69,400 of $100,000, 69 percent`)
    await expect(lead(page).getByRole("img", { name: barLabel, exact: true })).toBeVisible()

    const line = scoutLine(c, pace, TODAY)
    expect(line).toContain("You are $19,220 ahead of a steady pace.")
    expect(line).toContain(`If giving holds at this rate, the goal is met around ${longDate(T(14), TODAY)}.`)
    await expect(scout(page)).toHaveText(line)
    await expect(scout(page)).toContainText("ahead of a steady pace")
    await expect(scout(page)).toContainText("If giving holds at this rate")

    const chart = buildChart({
      name: c.name,
      goal: 100_000,
      startsOn: T(-29),
      endsOn: T(31),
      days: expectedDays("yearEnd"),
      today: TODAY,
      pace,
      width: "wide",
    })
    expect(chart.summary).toContain("Raised $68,400 by")
    expect(chart.summary).toContain("against $49,180 at a steady pace toward the $100,000 goal")
    await expect(lead(page).getByRole("img", { name: chart.summary, exact: true })).toBeVisible()

    await expect(figure(page, "People who gave")).toHaveText("3")
    await expect(figure(page, "Gifts")).toHaveText("5")
    await expect(figure(page, "Largest gift")).toHaveText(`$30,000 · ${PEOPLE.dana.name}`)
    await expect(figure(page, "Largest gift").getByRole("link", { name: PEOPLE.dana.name })).toHaveAttribute(
      "href",
      `/dashboard/donors/${idOf("dana")}`
    )

    await page.waitForLoadState("networkidle")
    expect(problems).toEqual([])
  })

  /* ───────── 4. Raised equals the Giving list ───────── */

  test("raised equals what the Giving list holds for the campaign and its dates", async ({ page }) => {
    const l = LABELS.yearEnd
    let cents = 0
    let rowsSeen = 0
    let total = -1
    for (let p = 0; total < 0 || rowsSeen < total; p++) {
      const res = await page.request.get(
        `/api/donations?campaign_id=${labelIdOf("yearEnd")}&from=${l.startsOn}&to=${l.endsOn}&limit=100&page=${p}`
      )
      expect(res.ok()).toBe(true)
      const body = (await res.json()) as { donations: Array<{ amount: number }>; total: number }
      total = body.total
      if (body.donations.length === 0) break
      rowsSeen += body.donations.length
      for (const d of body.donations) cents += Math.round(Number(d.amount) * 100)
      if (p > 50) throw new Error("Too many pages from /api/donations")
    }
    expect(cents / 100).toBe(69_400)
    expect(rowsSeen).toBe(total)

    await openPage(page)
    const gifts = Number(((await figure(page, "Gifts").textContent()) ?? "").replace(/,/g, ""))
    expect(rowsSeen).toBe(gifts)

    // The service agrees for all five fixture labels.
    const loadedCampaigns = await loadCampaigns(admin, orgId)
    for (const key of LABEL_KEYS) {
      const want = expectedCampaign(key)
      const got = loadedCampaigns.find((x) => x.id === labelIdOf(key))
      expect(got, LABELS[key].name).toBeDefined()
      expect(got).toMatchObject({
        name: want.name,
        goal: want.goal,
        startsOn: want.startsOn,
        endsOn: want.endsOn,
        raised: want.raised,
        gifts: want.gifts,
        people: want.people,
      })
      expect(got?.largest).toEqual(want.largest)
    }
    expect(expectedCampaign("building").raised).toBe(10_000)
    expect(expectedCampaign("spring").raised).toBe(5_200)
    expect(expectedCampaign("autumn").raised).toBe(6_000)
    expect(expectedCampaign("plain").raised).toBe(300)
  })

  /* ───────── 5. Last-year list ───────── */

  test("the last-year list: summary, order, Ready to ask, paging, edges, Reach out", async ({ page }) => {
    const l = LABELS.yearEnd
    const startsOn = l.startsOn as string
    const page0 = await loadPriorYearPage(
      admin,
      orgId,
      { id: labelIdOf("yearEnd"), startsOn, endsOn: l.endsOn as string },
      { offset: 0, meterOn: true }
    )
    expect(page0.from).toBe(W.from)
    expect(page0.to).toBe(W.to)

    // An independent count: every positive gift in last year's dates, by person, minus anyone who has given since the start.
    type GiftRow = { id: string; donor_id: string | null; amount: unknown; date: string }
    const inWindow = await fetchAllRows<GiftRow>((from, to) =>
      admin
        .from("donations")
        .select("id, donor_id, amount, date")
        .eq("org_id", orgId)
        .gt("amount", 0)
        .gte("date", W.from)
        .lte("date", W.to)
        .order("id")
        .range(from, to)
    )
    const since = await fetchAllRows<GiftRow>((from, to) =>
      admin
        .from("donations")
        .select("id, donor_id, amount, date")
        .eq("org_id", orgId)
        .gt("amount", 0)
        .gte("date", startsOn)
        .order("id")
        .range(from, to)
    )
    const gaveAgain = new Set(since.map((r) => r.donor_id).filter((x): x is string => x !== null))
    const perDonor = new Map<string, number>()
    for (const r of inWindow) {
      if (!r.donor_id || gaveAgain.has(r.donor_id)) continue
      perDonor.set(r.donor_id, (perDonor.get(r.donor_id) ?? 0) + Math.round(Number(r.amount) * 100))
    }
    const inOrg = await fetchAllByIds<{ id: string }>([...perDonor.keys()], (chunk, from, to) =>
      admin.from("donors").select("id").eq("org_id", orgId).in("id", chunk).order("id").range(from, to)
    )
    const members = new Set(inOrg.map((d) => d.id))
    let people = 0
    let cents = 0
    for (const [donorId, c] of perDonor) {
      if (!members.has(donorId)) continue
      people += 1
      cents += c
    }
    expect(page0.people).toBe(people)
    expect(Math.round(page0.total * 100)).toBe(cents)
    expect(people, "the list should run past two pages").toBeGreaterThan(PRIOR_YEAR_PAGE)

    // The whole list, paged through the service: the edges of last year's dates.
    const everyone = await wholePriorList()
    expect(everyone.length).toBe(page0.people)
    expect(new Set(everyone).size).toBe(everyone.length)
    for (const key of ["theo", "lara", "edgeFirst", "edgeLast"] as const) expect(everyone, PEOPLE[key].name).toContain(idOf(key))
    for (const key of ["gina", "edgeBefore", "edgeAfter", "dana", "fred", "gwen"] as const) {
      expect(everyone, PEOPLE[key].name).not.toContain(idOf(key))
    }

    await openPage(page)
    const section = priorList(page)
    await expect(section.getByRole("heading", { name: "Gave in these dates last year, not yet this year" })).toBeVisible()
    await expect(section).toContainText(priorYearSummary(page0))

    const rows = section.getByRole("listitem")
    await expect(rows).toHaveCount(5)
    const theo = priorPerson("theo")
    const lara = priorPerson("lara")
    expect(priorYearRowLine(theo)).toBe("Gave $310,000 in 3 gifts")
    expect(priorYearRowLine(lara)).toMatch(/^Gave \$250,000 on /)
    await expect(rows.nth(0)).toContainText(PEOPLE.theo.name)
    await expect(rows.nth(0)).toContainText("Gave $310,000 in 3 gifts")
    await expect(rows.nth(0)).not.toContainText("Ready to ask")
    await expect(rows.nth(0).getByRole("link", { name: PEOPLE.theo.name })).toHaveAttribute(
      "href",
      `/dashboard/donors/${idOf("theo")}`
    )
    await expect(rows.nth(1)).toContainText(PEOPLE.lara.name)
    await expect(rows.nth(1)).toContainText(priorYearRowLine(lara))
    await expect(rows.nth(1).getByText("Ready to ask", { exact: true })).toBeVisible()

    // See all N, then Show K more.
    const n = page0.people
    await section.getByRole("button", { name: `See all ${n.toLocaleString("en-US")}`, exact: true }).click()
    await expect(rows).toHaveCount(Math.min(n, PRIOR_YEAR_PAGE))
    const k = Math.min(PRIOR_YEAR_PAGE, n - PRIOR_YEAR_PAGE)
    await section.getByRole("button", { name: `Show ${k.toLocaleString("en-US")} more`, exact: true }).click()
    await expect(rows).toHaveCount(PRIOR_YEAR_PAGE + k)
    const hrefs = await section.getByRole("listitem").getByRole("link").evaluateAll((els) =>
      els.map((el) => el.getAttribute("href") ?? "")
    )
    expect(hrefs.length).toBe(PRIOR_YEAR_PAGE + k)
    expect(new Set(hrefs).size).toBe(hrefs.length)

    // Reach out opens the quick log for that person; closing it saves nothing.
    const { count: before, error } = await admin
      .from("interactions")
      .select("id", { count: "exact", head: true })
      .eq("donor_id", idOf("theo"))
    if (error) throw new Error(error.message)
    await rows.nth(0).getByRole("button", { name: `Reach out to ${PEOPLE.theo.name}` }).click()
    const log = page.getByRole("dialog", { name: "Log a touchpoint" })
    await expect(log).toBeVisible()
    await expect(log.getByText(PEOPLE.theo.name)).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(log).toBeHidden()
    const { count: after } = await admin
      .from("interactions")
      .select("id", { count: "exact", head: true })
      .eq("donor_id", idOf("theo"))
    expect(after).toBe(before)
  })

  /* ───────── 6. Other campaigns ───────── */

  test("other campaigns: status and amounts, opening one as the lead, Back", async ({ page }) => {
    const problems = watchProblems(page)
    await openPage(page)
    await expect(others(page).getByRole("heading", { name: "Other campaigns" })).toBeVisible()

    for (const key of ["building", "spring", "autumn"] as const) {
      const c = expectedCampaign(key)
      const p = panel(page, c.name)
      await expect(p, c.name).toHaveCount(1)
      const status = otherStatus(c, TODAY)
      await expect(p).toContainText(status.text)
      const amounts = amountsLine(c)
      await expect(p).toContainText(amounts.raised)
      if (amounts.rest) await expect(p).toContainText(amounts.rest)
      if (status.goalMet) await expect(p).toContainText("goal met")
    }
    expect(otherStatus(expectedCampaign("building"), TODAY).text).toBe("No end date")
    expect(amountsLine(expectedCampaign("building")).rest).toBe("of $250,000 · $240,000 to go")
    expect(otherStatus(expectedCampaign("spring"), TODAY).goalMet).toBe(true)
    expect(amountsLine(expectedCampaign("spring")).rest).toBe("of $5,000 · $200 over")
    expect(otherStatus(expectedCampaign("autumn"), TODAY).goalMet).toBe(false)
    await expect(panel(page, LABELS.spring.name)).toContainText("goal met")
    await expect(panel(page, LABELS.autumn.name)).not.toContainText("goal met")

    // Open the spring drive.
    const spring = expectedCampaign("spring")
    await panel(page, spring.name).click()
    await expect(page).toHaveURL(new RegExp(`[?&]campaign=${labelIdOf("spring")}(&|$)`))
    await expect(leadHeading(page)).toHaveText(spring.name)
    await expect(leadHeading(page)).toBeFocused()
    const springLine = scoutLine(spring, null, TODAY)
    expect(springLine).toBe(`Finished on ${longDate(T(-40), TODAY)}. $5,200 raised, $200 over the goal.`)
    await expect(scout(page)).toHaveText(springLine)
    await expect(scout(page)).toContainText("$200 over the goal")
    await expect(figure(page, "Largest gift")).toHaveText("$3,000 · given anonymously")
    await expect(figure(page, "Largest gift").getByRole("link")).toHaveCount(0)
    await expect(priorList(page)).toHaveCount(0)

    // Back returns to the year-end campaign.
    await page.goBack()
    await expect(leadHeading(page)).toHaveText(LABELS.yearEnd.name)
    expect(new URL(page.url()).searchParams.get("campaign")).toBeNull()

    // The autumn drive came up short.
    const autumn = expectedCampaign("autumn")
    await panel(page, autumn.name).click()
    await expect(leadHeading(page)).toHaveText(autumn.name)
    await expect(scout(page)).toHaveText(scoutLine(autumn, null, TODAY))
    await expect(scout(page)).toContainText("$2,000 short of the goal")

    await page.waitForLoadState("networkidle")
    expect(problems).toEqual([])
  })

  /* ───────── 7. No goal yet ───────── */

  test("no goal yet: the list, the window's checks, and setting a goal", async ({ page }) => {
    const plain = expectedCampaign("plain")
    await openPage(page)
    await expect(noGoal(page).getByRole("heading", { name: "No goal yet" })).toBeVisible()
    await expect(noGoalRow(page, plain.name)).toContainText(noGoalLine(plain, TODAY))
    expect(noGoalLine(plain, TODAY)).toMatch(/^\$300 from 2 gifts · last gift /)
    for (const name of SEEDED_LABELS) await expect(noGoal(page).getByText(name, { exact: true }), name).toBeVisible()

    await page.getByRole("button", { name: `Set a goal for ${plain.name}`, exact: true }).click()
    const box = dialog(page)
    await expect(box).toBeVisible()
    await expect(box.getByRole("heading", { name: "Set a goal" })).toBeVisible()
    await expect(box.locator("#campaign-name")).toHaveValue(plain.name)
    const save = box.getByTestId("campaign-save")

    // An empty name.
    await box.locator("#campaign-name").fill("")
    await save.click()
    await expect(box.locator("#campaign-name-error")).toHaveText("Give the campaign a name.")
    await expect(box.locator("#campaign-name")).toBeFocused()

    // Name and goal both wrong: focus goes to the first, the name.
    await box.locator("#campaign-goal").fill("abc")
    await save.click()
    await expect(box.locator("#campaign-goal-error")).toHaveText("Enter the goal as an amount above zero, like 25000.")
    await expect(box.locator("#campaign-name")).toBeFocused()

    // Only the goal wrong.
    await box.locator("#campaign-name").fill(plain.name)
    await save.click()
    await expect(box.locator("#campaign-name-error")).toHaveCount(0)
    await expect(box.locator("#campaign-goal-error")).toHaveText("Enter the goal as an amount above zero, like 25000.")
    await expect(box.locator("#campaign-goal")).toBeFocused()

    await box.locator("#campaign-goal").fill("0")
    await save.click()
    await expect(box.locator("#campaign-goal-error")).toHaveText("Enter the goal as an amount above zero, like 25000.")
    await expect(box.locator("#campaign-goal")).toBeFocused()

    // An end before the start.
    await box.locator("#campaign-goal").fill("25,000")
    await box.locator("#campaign-starts").fill(TODAY)
    await box.locator("#campaign-ends").fill(T(-1))
    await save.click()
    await expect(box.locator("#campaign-endsOn-error")).toHaveText("The end date is before the start date.")
    await expect(box.locator("#campaign-ends")).toBeFocused()
    expect(await labelSnapshot(labelIdOf("plain"))).toMatchObject({ goal_amount: null, starts_on: null, ends_on: null })

    // A goal of 25,000 and no dates.
    await box.locator("#campaign-starts").fill("")
    await box.locator("#campaign-ends").fill("")
    await save.click()
    await expect(toastText(page, `Saved ${plain.name}`)).toBeVisible()
    await expect(box).toBeHidden()

    await expect(noGoalRow(page, plain.name)).toHaveCount(0)
    const withGoal: Campaign = { ...plain, goal: 25_000 }
    await expect(panel(page, plain.name)).toHaveCount(1)
    await expect(panel(page, plain.name)).toContainText(otherStatus(withGoal, TODAY).text)
    await expect(panel(page, plain.name)).toContainText("of $25,000 · $24,700 to go")

    const stored = await labelSnapshot(labelIdOf("plain"))
    expect(Number(stored?.goal_amount)).toBe(25_000)
    expect(stored).toMatchObject({ starts_on: null, ends_on: null })

    const { data: audit, error } = await admin
      .from("audit_logs")
      .select("action, entity_type, entity_id, user_id")
      .eq("org_id", orgId)
      .eq("action", "campaign.updated")
      .eq("entity_id", labelIdOf("plain"))
    if (error) throw new Error(`audit_logs: ${error.message}`)
    expect((audit ?? []).length).toBeGreaterThanOrEqual(1)
    expect((audit ?? [])[0]).toMatchObject({ entity_type: "campaign", user_id: ownerId })
  })

  /* ───────── 8. Start a campaign ───────── */

  test("start a campaign, refuse a second with the same name, then give it a goal and dates", async ({ page }) => {
    await openPage(page)
    await page.getByRole("button", { name: "Start a campaign", exact: true }).click()
    const box = dialog(page)
    await expect(box.getByRole("heading", { name: "Start a campaign" })).toBeVisible()
    await box.locator("#campaign-name").fill(NEW_DRIVE)
    await expect(box.getByTestId("campaign-save")).toHaveText("Start campaign")
    await box.getByTestId("campaign-save").click()
    await expect(toastText(page, `Started ${NEW_DRIVE}`)).toBeVisible()
    await expect(box).toBeHidden()
    await expect(noGoalRow(page, NEW_DRIVE)).toContainText("No gifts yet")
    const made = await labelsNamed(NEW_DRIVE)
    expect(made).toHaveLength(1)
    const newId = made[0].id

    // The same name in other capitals.
    const twin = NEW_DRIVE.toUpperCase()
    await page.getByRole("button", { name: "Start a campaign", exact: true }).click()
    await expect(box.getByRole("heading", { name: "Start a campaign" })).toBeVisible()
    await box.locator("#campaign-name").fill(twin)
    await box.getByTestId("campaign-save").click()
    await expect(box.locator("#campaign-name-error")).toHaveText(
      `There is already a campaign called "${twin}". Find it on this page and change it there.`
    )
    await expect(box.locator("#campaign-name")).toBeFocused()
    expect(await labelsNamed(NEW_DRIVE)).toHaveLength(1)
    await page.keyboard.press("Escape")
    await expect(box).toBeHidden()

    // A goal and both dates, running today: it opens as the lead.
    await page.getByRole("button", { name: `Set a goal for ${NEW_DRIVE}`, exact: true }).click()
    await expect(box.getByRole("heading", { name: "Set a goal" })).toBeVisible()
    await box.locator("#campaign-goal").fill("12000")
    await box.locator("#campaign-starts").fill(T(-5))
    await box.locator("#campaign-ends").fill(T(10))
    await box.getByTestId("campaign-save").click()
    await expect(toastText(page, `Saved ${NEW_DRIVE}`)).toBeVisible()
    await expect(box).toBeHidden()
    await expect(leadHeading(page)).toHaveText(NEW_DRIVE)

    const fresh: Campaign = {
      id: newId,
      name: NEW_DRIVE,
      goal: 12_000,
      startsOn: T(-5),
      endsOn: T(10),
      raised: 0,
      gifts: 0,
      people: 0,
      largest: null,
      firstGiftOn: null,
      lastGiftOn: null,
    }
    const line = scoutLine(
      fresh,
      computePace({ goal: 12_000, startsOn: T(-5), endsOn: T(10), days: [], today: TODAY }),
      TODAY
    )
    expect(line).toBe("Nothing has arrived yet. A steady pace would be about $4,500 by today.")
    await expect(scout(page)).toHaveText(line)
  })

  /* ───────── 9. Gone while the window is open ───────── */

  test("a campaign deleted while its window is open is not saved or made again", async ({ page }) => {
    const made = await labelsNamed(NEW_DRIVE)
    expect(made).toHaveLength(1)
    const newId = made[0].id
    await openPage(page, `${PAGE_URL}?campaign=${newId}`)
    await expect(leadHeading(page)).toHaveText(NEW_DRIVE)
    await lead(page).getByRole("button", { name: "Change goal or dates", exact: true }).click()
    const box = dialog(page)
    await expect(box.getByRole("heading", { name: "Change goal or dates" })).toBeVisible()

    {
      assertLocalStack()
      const { error } = await admin.from("org_donation_options").delete().eq("id", newId).eq("org_id", orgId)
      if (error) throw new Error(`org_donation_options: ${error.message}`)
    }
    await box.locator("#campaign-goal").fill("13000")
    await box.getByTestId("campaign-save").click()
    await expect(box.getByRole("alert").filter({ hasText: "That campaign is no longer here. Reload the page." })).toBeVisible()
    await expect(box).toBeVisible()
    expect(await labelsNamed(NEW_DRIVE)).toHaveLength(0)
    expect(await labelSnapshot(newId)).toBeNull()
    await page.keyboard.press("Escape")
    await expect(box).toBeHidden()
  })

  /* ───────── 10. Another organisation's campaign ───────── */

  test("another organisation's campaign is never shown or read", async ({ page }) => {
    await openPage(page, `${PAGE_URL}?campaign=${otherOrg.campaignId}`)
    await expect(leadHeading(page)).toHaveText(LABELS.yearEnd.name)
    await page.waitForLoadState("networkidle")
    await expect(page.locator("body")).not.toContainText(OTHER_CAMPAIGN.name)
    await expect(page.locator("body")).not.toContainText(OTHER_DONOR.name)

    expect(await loadCampaignLabel(admin, orgId, otherOrg.campaignId)).toBeNull()
    expect(await loadCampaignDays(admin, orgId, otherOrg.campaignId)).toEqual([])
    const prior = await loadPriorYearPage(
      admin,
      orgId,
      { id: otherOrg.campaignId, startsOn: OTHER_CAMPAIGN.startsOn, endsOn: OTHER_CAMPAIGN.endsOn },
      { offset: 0, meterOn: true }
    )
    expect(prior.people).toBe(0)
    expect(prior.rows).toEqual([])
    const ours = await loadCampaigns(admin, orgId)
    expect(ours.some((c) => c.id === otherOrg.campaignId)).toBe(false)
    expect(ours.some((c) => c.name === OTHER_CAMPAIGN.name)).toBe(false)

    // The other organisation's campaign is untouched.
    expect(otherSnapshot).not.toBeNull()
    expect(await labelSnapshot(otherOrg.campaignId)).toEqual(otherSnapshot)
  })

  /* ───────── 11. Keyboard ───────── */

  test("a first load that fails says so and Try again loads the page", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    // The page's loader is a server action: a POST to the page's own address.
    let failing = true
    await page.route(`**${PAGE_URL}**`, (route) =>
      failing && route.request().method() === "POST" ? route.abort() : route.continue()
    )
    await page.goto(PAGE_URL)
    await expect(root(page)).toContainText("Couldn't load this.")
    await expect(lead(page)).toHaveCount(0)
    failing = false
    await root(page).getByRole("button", { name: "Try again", exact: true }).click()
    await expect(lead(page)).toBeVisible()
    await expect(leadHeading(page)).toHaveText(LABELS.yearEnd.name)
  })

  test("keyboard only: Tab reaches Start a campaign, Enter opens, Escape closes and focus returns", async ({ page }) => {
    await openPage(page)
    const start = page.getByRole("button", { name: "Start a campaign", exact: true })
    let reached = false
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press("Tab")
      reached = await start.evaluate((el) => el === document.activeElement)
    }
    expect(reached, "Start a campaign reached with Tab").toBe(true)
    await page.keyboard.press("Enter")
    await expect(dialog(page)).toBeVisible()
    await expect(dialog(page).getByRole("heading", { name: "Start a campaign" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog(page)).toBeHidden()
    await expect(start).toBeFocused()
  })

  /* ───────── 12. Widths, themes, review shots ───────── */

  for (const scheme of ["light", "dark"] as const) {
    test.describe(`widths and review screenshots, ${scheme}`, () => {
      test.use({ colorScheme: scheme })

      test.beforeEach(async ({ page }) => {
        await page.addInitScript((value) => window.localStorage.setItem("theme", value), scheme)
      })

      test(`no sideways scroll at four widths, and review shots, ${scheme}`, async ({ page }) => {
        test.setTimeout(240_000)
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 })
          const started = Date.now()
          await page.goto(PAGE_URL)
          await expect(lead(page)).toBeVisible()
          await expect(scout(page)).toBeVisible()
          if (width === 1440) console.log(`[campaigns-v2] ${scheme}: ${Date.now() - started} ms from navigation to Scout's line at 1440`)
          await page.waitForLoadState("networkidle")
          await expectNoSidewaysScroll(page, `${width}px ${scheme}`)
          await growToContent(page, width)
          await expectNoSidewaysScroll(page, `${width}px ${scheme}, full height`)
          await reviewShot(page, `campaigns-${width}-${scheme}`, true)
        }

        // The window with validation errors.
        await openPage(page)
        await page.getByRole("button", { name: "Start a campaign", exact: true }).click()
        const box = dialog(page)
        await expect(box).toBeVisible()
        await box.locator("#campaign-goal").fill("abc")
        await box.locator("#campaign-starts").fill(TODAY)
        await box.locator("#campaign-ends").fill(T(-1))
        await box.getByTestId("campaign-save").click()
        await expect(box.locator("#campaign-name-error")).toBeVisible()
        await settled(box)
        await reviewShot(page, `campaigns-window-errors-${scheme}`)
        await page.keyboard.press("Escape")
        await expect(box).toBeHidden()

        // A finished campaign as the lead.
        await openPage(page, `${PAGE_URL}?campaign=${labelIdOf("spring")}`)
        await expect(leadHeading(page)).toHaveText(LABELS.spring.name)
        await page.waitForLoadState("networkidle")
        await growToContent(page, 1440)
        await reviewShot(page, `campaigns-finished-lead-${scheme}`, true)

        // The last-year list opened.
        await openPage(page)
        const n = (await loadPriorYearPage(
          admin,
          orgId,
          { id: labelIdOf("yearEnd"), startsOn: LABELS.yearEnd.startsOn as string, endsOn: LABELS.yearEnd.endsOn as string },
          { offset: 0, meterOn: true }
        )).people
        await priorList(page).getByRole("button", { name: `See all ${n.toLocaleString("en-US")}`, exact: true }).click()
        await expect(priorList(page).getByRole("listitem")).toHaveCount(Math.min(n, PRIOR_YEAR_PAGE))
        await page.waitForLoadState("networkidle")
        await growToContent(page, 1440)
        await reviewShot(page, `campaigns-last-year-open-${scheme}`, true)
      })
    })
  }
})
