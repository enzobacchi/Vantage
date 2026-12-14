import { readFileSync } from "node:fs"

import { expect, test, type Locator, type Page } from "@playwright/test"

import { longDate, money, monthAndYear, shortDate, withArticle } from "@/lib/donor-profile/format"
import { touchpointLabel } from "@/lib/home/derive"
import { addDays, addMonths, localDate, monthName } from "@/lib/home/week"
import { logTouchpoint, loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { loadExportRows, loadGivenThisYear, loadTagMembers } from "@/lib/donors-list/service"
import { pointsForKind } from "@/lib/meter/rules"
import { setMeterCapacity } from "@/lib/meter/service"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 donors list (`/dashboard?view=donor-crm`) against the local stack.
 * The suite inserts its own donors into the sample organisation, named "Zz5 ..."
 * (the people the rules are checked on), "Zz6 Bulk ..." (made and removed by the
 * bulk-actions test) and "Zz7 Page ..." (55 extra people so there is always a
 * second page), one tag, and a second temporary organisation with one donor and
 * one tag the signed-in user must never see. All of it is removed afterwards,
 * also after a failure. The `touchpoint_meter` and `quick_log` switches go back to
 * what they were; `experience_v2` is left off, as every other suite expects.
 *
 * Dates: the server works out "today" in the browser's time zone, and the browser
 * runs on this machine, so the fixtures are built from this machine's local date
 * with the same pure date helpers the screen uses. No fake browser clock is used.
 */

const PREFIX = "Zz5"
const BULK_PREFIX = "Zz6 Bulk"
const PAGE_PREFIX = "Zz7 Page"
const PAGE_EXTRAS = 55
const TAG = `${PREFIX} Board`
const OTHER_ORG = `${PREFIX} Other Organisation`
const ELSEWHERE = `${PREFIX} Elsa Elsewhere`
const ELSEWHERE_TAG = `${PREFIX} Elsewhere Tag`
const ADDED_FIRST = PREFIX
const ADDED_LAST = "Newcomer"
const ADDED = `${ADDED_FIRST} ${ADDED_LAST}`
const NOTE = `${PREFIX} remember the garden`
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter", "quick_log"] as const
const LIST_URL = "/dashboard?view=donor-crm"
/** The preview sits beside the list from 1600px wide; below that it opens as a sheet. */
const BESIDE = 1680
const WIDTHS = [BESIDE, 1440, 1280, 1024, 768, 375]
const CSV_HEADER =
  "ID,External ID,Name,Email,State,Billing Address,Total Giving,Last Donation Date,Last Donation Amount,Notes"

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)
const YEAR = Number(TODAY.slice(0, 4))
const FIRST_OF_MONTH = `${TODAY.slice(0, 7)}-01`
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

type Gift = { date: string; amount: number }

type Key =
  | "fresh"
  | "none"
  | "slipDate"
  | "monthly"
  | "quiet"
  | "giving"
  | "lastYear"
  | "full"
  | "twoThirds"
  | "tagged"
  | "assigned"
  | "church"
  | "preview"

interface Fixture {
  key: Key
  name: string
  gifts: Gift[]
  row?: Record<string, unknown>
}

const NEW_GIFT: Gift = { date: addDays(TODAY, -10), amount: 250 }
const GIVING_LAST: Gift = { date: addDays(TODAY, -20), amount: 200 }
const SLIP_GIFT: Gift = { date: addMonths(TODAY, -15), amount: 300 }
const QUIET_GIFT: Gift = { date: addMonths(TODAY, -30), amount: 75 }
/** A gift on the 15th of each of nine months, ending three calendar months ago; nothing since. */
const MONTHLY_GIFTS: Gift[] = [3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => ({
  date: addDays(addMonths(FIRST_OF_MONTH, -k), 14),
  amount: 25,
}))

const FIXTURES: Fixture[] = [
  // Accented on purpose: the search ignores case and accents.
  { key: "fresh", name: `${PREFIX} Zoë Newton`, gifts: [NEW_GIFT], row: { city: "Austin", state: "TX" } },
  { key: "none", name: `${PREFIX} Nora Nogift`, gifts: [] },
  { key: "slipDate", name: `${PREFIX} Sam Slipping`, gifts: [SLIP_GIFT], row: { city: "Zzfivetown", state: "OH" } },
  { key: "monthly", name: `${PREFIX} Molly Monthly`, gifts: MONTHLY_GIFTS },
  { key: "quiet", name: `${PREFIX} Quinn Quiet`, gifts: [QUIET_GIFT] },
  {
    key: "giving",
    name: `${PREFIX} Gail Giving`,
    gifts: [GIVING_LAST, { date: addDays(TODAY, -60), amount: 150 }, { date: addMonths(TODAY, -14), amount: 100 }],
  },
  {
    key: "lastYear",
    name: `${PREFIX} Lars Lastyear`,
    gifts: [
      { date: `${YEAR - 1}-07-01`, amount: 500 },
      { date: addMonths(TODAY, -40), amount: 50 },
    ],
  },
  { key: "full", name: `${PREFIX} Fiona Full`, gifts: [] },
  { key: "twoThirds", name: `${PREFIX} Theo Twothirds`, gifts: [] },
  { key: "tagged", name: `${PREFIX} Tara Tagged`, gifts: [] },
  { key: "assigned", name: `${PREFIX} Asa Assigned`, gifts: [] },
  { key: "church", name: `${PREFIX} Orchard Church`, gifts: [], row: { donor_type: "church" } },
  { key: "preview", name: `${PREFIX} Priya Preview`, gifts: [], row: { email: "priya.zz5@example.com" } },
]

const fx = (key: Key): Fixture => {
  const f = FIXTURES.find((x) => x.key === key)
  if (!f) throw new Error(`No fixture ${key}`)
  return f
}
const nameOf = (key: Key) => fx(key).name

const lastOf = (gifts: Gift[]): Gift | null =>
  gifts.reduce<Gift | null>((best, g) => (best === null || g.date > best.date ? g : best), null)
const firstOf = (gifts: Gift[]): Gift | null =>
  gifts.reduce<Gift | null>((best, g) => (best === null || g.date < best.date ? g : best), null)
const givenThisYear = (gifts: Gift[]) =>
  gifts.filter((g) => g.date.startsWith(`${YEAR}-`) && g.date <= TODAY).reduce((s, g) => s + g.amount, 0)

/** "Where they stand", worked out independently from the page's rule (donors.md → Where they stand). */
function expectedLabel(f: Fixture): string {
  const first = firstOf(f.gifts)
  if (first && first.date > addMonths(TODAY, -6) && first.date <= TODAY) return "New"
  const last = lastOf(f.gifts)
  if (!last) return "No gifts yet"
  if (f.key === "monthly") return "Slipping away"
  if (last.date > addMonths(TODAY, -24) && last.date <= addMonths(TODAY, -12)) return "Slipping away"
  if (last.date <= addMonths(TODAY, -24)) return "Gone quiet"
  return "Giving"
}

const gaveLastYearOnly = (f: Fixture) => {
  const last = lastOf(f.gifts)
  return last !== null && last.date.startsWith(`${YEAR - 1}-`)
}
const NEW_IN_THIS_MONTH = NEW_GIFT.date >= FIRST_OF_MONTH

let orgId = ""
let otherOrgId = ""
let ownerId = ""
let tagId = ""
let textPoints = 0
let textLabel = ""
let emailLabel = ""
const ids: Partial<Record<Key, string>> & { elsewhere?: string } = {}
let elsewhereTagId = ""
/** Every donor id this file created, so afterAll can remove them even if a name changed. */
const created = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()
const touchDays: { none: string; previewText: string; previewEmail: string } = {
  none: "",
  previewText: "",
  previewEmail: "",
}

const idOf = (key: Key): string => {
  const id = ids[key]
  if (!id) throw new Error(`Fixture ${key} was not created`)
  return id
}

/* ───────── Fixtures ───────── */

async function deleteDonors(donorIds: string[]) {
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
  if (!orgId) return
  const { data: orgs, error: orgsError } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (orgsError) throw new Error(`organizations: ${orgsError.message}`)
  for (const org of (orgs ?? []) as Array<{ id: string }>) {
    const { data: inOrg } = await admin.from("donors").select("id").eq("org_id", org.id)
    await deleteDonors(((inOrg ?? []) as Array<{ id: string }>).map((d) => d.id))
    await admin.from("tags").delete().eq("organization_id", org.id)
    const { error } = await admin.from("organizations").delete().eq("id", org.id)
    if (error) throw new Error(`organizations: ${error.message}`)
  }

  const found = new Set<string>(created)
  for (const prefix of [`${PREFIX} `, `${BULK_PREFIX} `, `${PAGE_PREFIX} `]) {
    const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${prefix}%`)
    if (error) throw new Error(`donors: ${error.message}`)
    for (const d of (data ?? []) as Array<{ id: string }>) found.add(d.id)
  }
  await deleteDonors([...found])

  const { error } = await admin.from("tags").delete().eq("organization_id", orgId).eq("name", TAG)
  if (error) throw new Error(`tags: ${error.message}`)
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
  // Every other suite starts from v1.
  await setFeature(orgId, "experience_v2", false)
}

async function insertDonor(row: Record<string, unknown>, org = orgId): Promise<string> {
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

/**
 * A donor with gifts. No database trigger keeps `donors.last_donation_date` /
 * `last_donation_amount` in step with `donations` (checked in
 * supabase/migrations/20261125000000_baseline.sql), and the list reads those
 * columns, so they are set here to match the gifts.
 */
async function insertDonorWithGifts(name: string, gifts: Gift[], row: Record<string, unknown> = {}): Promise<string> {
  const last = lastOf(gifts)
  const id = await insertDonor({
    display_name: name,
    ...row,
    ...(last
      ? {
          last_donation_date: last.date,
          last_donation_amount: last.amount,
          // The stored lifetime total, which the app keeps in step itself (lib/recalc-donor-totals.ts).
          total_lifetime_value: gifts.reduce((sum, g) => sum + g.amount, 0),
        }
      : {}),
  })
  if (gifts.length > 0) {
    const { error } = await admin
      .from("donations")
      .insert(gifts.map((g) => ({ org_id: orgId, donor_id: id, amount: g.amount, date: g.date })))
    if (error) throw new Error(`donations: ${error.message}`)
  }
  return id
}

async function touch(donorId: string, kind: string, iso: string) {
  const result = await logTouchpoint(admin, { orgId, userId: ownerId, donorId, kind, content: `${PREFIX} ${kind}`, date: iso })
  if (!result.ok) throw new Error(result.message)
}

async function orgDonorCount(): Promise<number> {
  const { count, error } = await admin.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
  if (error || count === null) throw new Error(error?.message ?? "count failed")
  return count
}

const n = (x: number) => x.toLocaleString("en-US")
const peopleLine = (x: number) =>
  x === 0 ? "No one yet" : x === 1 ? "1 person or organisation" : `${n(x)} people and organisations`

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

  await cleanup()
  for (const key of FEATURE_KEYS) await setFeature(orgId, key, true)

  const email = process.env.SEED_OWNER_EMAIL
  const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (usersError) throw new Error(usersError.message)
  const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
  if (!owner) throw new Error("Sample owner not found")
  ownerId = owner.id

  const kinds = await loadTouchpointKinds(admin, orgId)
  textPoints = pointsForKind(kinds, "text")
  if (textPoints < 3) throw new Error(`The "text" touchpoint is worth ${textPoints} points; the meter fixtures need 3 or more`)
  textLabel = touchpointLabel(kinds, "text", "note")
  emailLabel = touchpointLabel(kinds, "email", "email")

  for (const f of FIXTURES) {
    const row: Record<string, unknown> = { ...(f.row ?? {}) }
    if (f.key === "assigned") row.assigned_to = ownerId
    ids[f.key] = await insertDonorWithGifts(f.name, f.gifts, row)
  }

  // No gifts, one text (worth less than two thirds of the 20-point meter a donor without gifts gets).
  const noneAt = daysAgoIso(5)
  await touch(idOf("none"), "text", noneAt)
  touchDays.none = localDate(noneAt, TZ)

  // Meters: the capacity first (the cycle starts then), then two texts.
  for (const [key, capacity] of [
    ["full", 2 * textPoints],
    ["twoThirds", 3 * textPoints],
  ] as const) {
    const cap = await setMeterCapacity(admin, { orgId, donorId: idOf(key), userId: ownerId, capacity })
    if (!cap.ok) throw new Error(cap.message)
    await touch(idOf(key), "text", daysAgoIso(4))
    await touch(idOf(key), "text", daysAgoIso(2))
  }

  // The preview person: an email address, a saved note and two touchpoints.
  {
    const { error } = await admin.from("donor_notes").insert({ donor_id: idOf("preview"), note: NOTE, created_at: daysAgoIso(6) })
    if (error) throw new Error(`donor_notes: ${error.message}`)
    const emailAt = daysAgoIso(8)
    const textAt = daysAgoIso(3)
    await touch(idOf("preview"), "email", emailAt)
    await touch(idOf("preview"), "text", textAt)
    touchDays.previewEmail = localDate(emailAt, TZ)
    touchDays.previewText = localDate(textAt, TZ)
  }

  // A tag on one person.
  {
    const { data, error } = await admin.from("tags").insert({ organization_id: orgId, name: TAG }).select("id").single()
    if (error || !data) throw new Error(`tags: ${error?.message}`)
    tagId = (data as { id: string }).id
    const link = await admin.from("donor_tags").insert({ donor_id: idOf("tagged"), tag_id: tagId })
    if (link.error) throw new Error(`donor_tags: ${link.error.message}`)
  }

  // Enough extra people for a second page, whatever the sample organisation holds.
  {
    const extras = Array.from({ length: PAGE_EXTRAS }, (_, i) => ({
      org_id: orgId,
      donor_type: "individual",
      display_name: `${PAGE_PREFIX} ${String(i + 1).padStart(2, "0")}`,
    }))
    const { data, error } = await admin.from("donors").insert(extras).select("id")
    if (error) throw new Error(`donors (extras): ${error.message}`)
    for (const d of (data ?? []) as Array<{ id: string }>) created.add(d.id)
  }

  // Another organisation with one donor and one tag the signed-in user must never see.
  {
    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !org) throw new Error(`organizations: ${error?.message}`)
    otherOrgId = (org as { id: string }).id
    ids.elsewhere = await insertDonor(
      { display_name: ELSEWHERE, first_name: "Elsa", last_donation_date: addDays(TODAY, -3), last_donation_amount: 999 },
      otherOrgId
    )
    const tag = await admin.from("tags").insert({ organization_id: otherOrgId, name: ELSEWHERE_TAG }).select("id").single()
    if (tag.error || !tag.data) throw new Error(`tags (other org): ${tag.error?.message}`)
    elsewhereTagId = (tag.data as { id: string }).id
    const link = await admin.from("donor_tags").insert({ donor_id: ids.elsewhere, tag_id: elsewhereTagId })
    if (link.error) throw new Error(`donor_tags (other org): ${link.error.message}`)
    // A gift this year, so "given this year" has something to leak.
    const gift = await admin
      .from("donations")
      .insert({ org_id: otherOrgId, donor_id: ids.elsewhere, amount: 999, date: TODAY })
    if (gift.error) throw new Error(`donations (other org): ${gift.error.message}`)
  }
})

test.afterAll(async () => {
  test.setTimeout(120_000)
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

const list = (page: Page) => page.getByTestId("donors-v2")
const rows = (page: Page) => page.getByTestId("donor-row")
const rowOf = (page: Page, name: string) =>
  rows(page).filter({ has: page.getByRole("button", { name, exact: true }) })
const showMe = (page: Page) => page.getByTestId("showme-input")
const preview = (page: Page) => page.getByTestId("donor-preview")
const chip = (page: Page, key: string) => page.getByTestId(`chip-${key}`)
const filterPill = (page: Page, label: string) => page.getByTestId("filter-suggestion").filter({ hasText: label })
const scout = (page: Page) => page.getByRole("complementary", { name: "Scout" })
const headerOf = (button: Locator) => button.locator("xpath=ancestor::th[1]")

async function openList(page: Page, width = BESIDE, url = LIST_URL) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  await expect(list(page)).toBeVisible()
  // The skeleton carries the same test id; the count shows only once the list has loaded.
  await expect(page.getByTestId("donors-count")).toBeVisible()
}

async function narrow(page: Page, q: string) {
  await showMe(page).fill(q)
}

/** Waits until every name in `shown` is listed and none in `hidden` is. */
async function expectNames(page: Page, shown: string[], hidden: string[]) {
  await expect(async () => {
    const names = await rows(page).getByTestId("row-name").allTextContents()
    for (const name of shown) expect(names).toContain(name)
    for (const name of hidden) expect(names).not.toContain(name)
  }).toPass({ timeout: 15_000 })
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

/* ───────── 1. Shell and count ───────── */

test("the v2 list: one Donors heading, the organisation's count, no sideways scroll at any width", async ({ page }) => {
  await openList(page)
  const count = await orgDonorCount()
  await expect(page.getByTestId("donors-count")).toHaveText(peopleLine(count))
  await expect(page.locator("h1:visible")).toHaveCount(1)
  await expect(page.locator("h1:visible")).toHaveText("Donors")
  await expect(rows(page).first()).toBeVisible()

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
        message: `sideways scroll at ${width}px`,
      })
      .toBeLessThanOrEqual(0)
  }
})

/* ───────── 2. Labels ───────── */

test("Where they stand: each person shows the label the rules give them; meter and owner cells", async ({ page }) => {
  await openList(page)
  for (const f of FIXTURES) {
    await narrow(page, f.name)
    const row = rowOf(page, f.name)
    await expect(rows(page)).toHaveCount(1)
    await expect(row.getByTestId("row-stand")).toHaveText(expectedLabel(f))
  }

  await narrow(page, nameOf("full"))
  await expect(rowOf(page, nameOf("full")).getByTestId("row-meter")).toHaveText(
    `${2 * textPoints} of ${2 * textPoints} · Ready`
  )
  await narrow(page, nameOf("twoThirds"))
  await expect(rowOf(page, nameOf("twoThirds")).getByTestId("row-meter")).toHaveText(
    `${2 * textPoints} of ${3 * textPoints}`
  )
  await narrow(page, nameOf("quiet"))
  await expect(rowOf(page, nameOf("quiet")).getByTestId("row-meter")).toContainText("Nothing logged yet")

  await narrow(page, nameOf("assigned"))
  await expect(rowOf(page, nameOf("assigned")).getByTestId("row-owner")).toHaveText("You")
  await narrow(page, nameOf("quiet"))
  await expect(rowOf(page, nameOf("quiet")).getByTestId("row-owner")).toHaveText("No one yet")
})

/* ───────── 3. Suggestions ───────── */

test("suggestions keep the right people, one is pressed at a time, pressing it again returns to Everyone", async ({ page }) => {
  await openList(page)
  await narrow(page, PREFIX)
  await expect(chip(page, "everyone")).toHaveAttribute("aria-pressed", "true")
  await expect(rowOf(page, nameOf("fresh"))).toHaveCount(1)

  const labelled: Key[] = ["fresh", "none", "slipDate", "monthly", "quiet", "giving", "lastYear"]
  const split = (keep: (f: Fixture) => boolean) => {
    const fixtures = labelled.map(fx)
    return {
      shown: fixtures.filter(keep).map((f) => f.name),
      hidden: fixtures.filter((f) => !keep(f)).map((f) => f.name),
    }
  }

  const cases: Array<{ key: string; keep: (f: Fixture) => boolean }> = [
    { key: "lapsed_this_year", keep: gaveLastYearOnly },
    { key: "first_this_month", keep: (f) => f.key === "fresh" && NEW_IN_THIS_MONTH },
    { key: "slipping", keep: (f) => expectedLabel(f) === "Slipping away" },
  ]
  for (const c of cases) {
    await chip(page, c.key).click()
    await expect(chip(page, c.key)).toHaveAttribute("aria-pressed", "true")
    await expect(chip(page, "everyone")).toHaveAttribute("aria-pressed", "false")
    await expect(page.locator('[data-testid^="chip-"][aria-pressed="true"]')).toHaveCount(1)
    const { shown, hidden } = split(c.keep)
    await expectNames(page, shown, hidden)
  }
  // The slipping suggestion holds both kinds: by date and the monthly giver who stopped.
  await expectNames(page, [nameOf("slipDate"), nameOf("monthly")], [])

  // Ready or close: the full and the two-thirds meters, fullest first.
  await chip(page, "ready_or_close").click()
  await expect(chip(page, "ready_or_close")).toHaveAttribute("aria-pressed", "true")
  await expectNames(page, [nameOf("full"), nameOf("twoThirds")], [nameOf("fresh"), nameOf("giving"), nameOf("quiet"), nameOf("none")])
  await expect(rows(page).first().getByTestId("row-name")).toHaveText(nameOf("full"))

  // Pressed again: back to Everyone.
  await chip(page, "ready_or_close").click()
  await expect(chip(page, "everyone")).toHaveAttribute("aria-pressed", "true")
  await expect(chip(page, "ready_or_close")).toHaveAttribute("aria-pressed", "false")
  await expectNames(page, [nameOf("fresh"), nameOf("quiet"), nameOf("none")], [])
})

test("with the meter switched off there is no Ready or close suggestion and no Meter column", async ({ page }) => {
  await withFeatureOff("touchpoint_meter", async () => {
    await openList(page)
    await expect(chip(page, "everyone")).toBeVisible()
    await expect(chip(page, "ready_or_close")).toHaveCount(0)
    await expect(page.getByRole("columnheader", { name: "Meter", exact: true })).toHaveCount(0)
  })
})

/* ───────── 4. Show me ───────── */

test("Show me: names without case or accents, towns, two words", async ({ page }) => {
  await openList(page)
  for (const q of ["ZZ5 ZOE NEWTON", "zz5 zoë", "Zz5 Zoe"]) {
    await narrow(page, q)
    await expect(rows(page)).toHaveCount(1)
    await expect(rowOf(page, nameOf("fresh"))).toHaveCount(1)
  }
  await narrow(page, "zzfivetown")
  await expect(rows(page)).toHaveCount(1)
  await expect(rowOf(page, nameOf("slipDate"))).toHaveCount(1)

  await narrow(page, "gail zz5")
  await expect(rows(page)).toHaveCount(1)
  await expect(rowOf(page, nameOf("giving"))).toHaveCount(1)
})

test("Show me: a tag name offers Tagged …, which narrows, clears the box and stays pressed until pressed again", async ({ page }) => {
  await openList(page)
  await narrow(page, "zz5 board")
  const pill = filterPill(page, `Tagged ${TAG}`)
  await expect(pill).toHaveAttribute("aria-pressed", "false")
  await pill.click()
  await expect(showMe(page)).toHaveValue("")
  await expect(pill).toHaveAttribute("aria-pressed", "true")
  await expect(rows(page)).toHaveCount(1)
  await expect(rowOf(page, nameOf("tagged"))).toHaveCount(1)

  // Words narrow within it; it stays pressed when they are cleared.
  await narrow(page, PREFIX)
  await expect(rows(page)).toHaveCount(1)
  await narrow(page, "")
  await expect(pill).toHaveAttribute("aria-pressed", "true")

  await pill.click()
  await expect(filterPill(page, `Tagged ${TAG}`)).toHaveCount(0)
  await expect.poll(() => rows(page).count()).toBeGreaterThan(1)
})

test("Show me: “me” offers You look after, which narrows to the people the viewer looks after", async ({ page }) => {
  await openList(page)
  await narrow(page, "me")
  const pill = filterPill(page, "You look after")
  await expect(pill).toHaveAttribute("aria-pressed", "false")
  await pill.click()
  await expect(showMe(page)).toHaveValue("")
  await expect(pill).toHaveAttribute("aria-pressed", "true")
  await narrow(page, PREFIX)
  await expect(rows(page)).toHaveCount(1)
  await expect(rowOf(page, nameOf("assigned"))).toHaveCount(1)
  await pill.click()
  await expect(pill).toHaveCount(0)
})

test("Show me: no match shows the empty state; Show everyone restores the list; Ask Scout opens Scout", async ({ page }) => {
  await openList(page)
  const nonsense = "zz5qqxv"
  await narrow(page, nonsense)
  const empty = page.getByTestId("donors-empty")
  await expect(empty).toContainText("No one here matches that.")
  await expect(empty).toContainText("Try a shorter name, or pick one of the suggestions above.")
  await expect(rows(page)).toHaveCount(0)

  await empty.getByRole("button", { name: "Show everyone" }).click()
  await expect(showMe(page)).toHaveValue("")
  await expect(chip(page, "everyone")).toHaveAttribute("aria-pressed", "true")
  await expect(rows(page).first()).toBeVisible()

  await narrow(page, nonsense)
  await empty.getByRole("button", { name: `Ask Scout: “${nonsense}”` }).click()
  await expect(scout(page)).toBeVisible()
})

/* ───────── 5. Sorting and paging ───────── */

test("sorting: Last gift newest first on arrival, then oldest; Person A to Z, then Z to A", async ({ page }) => {
  await openList(page)
  await narrow(page, PREFIX)
  const nameHeader = headerOf(page.getByTestId("sort-name"))
  const giftHeader = headerOf(page.getByTestId("sort-last-gift"))
  const firstName = rows(page).first().getByTestId("row-name")

  // Newest last gift among the fixtures: the New person (10 days ago).
  await expect(giftHeader).toHaveAttribute("aria-sort", "descending")
  await expect(nameHeader).toHaveAttribute("aria-sort", "none")
  await expect(firstName).toHaveText(nameOf("fresh"))

  await page.getByTestId("sort-last-gift").click()
  await expect(giftHeader).toHaveAttribute("aria-sort", "ascending")
  await expect(firstName).toHaveText(nameOf("quiet"))

  const byName = FIXTURES.map((f) => f.name).sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }))
  await page.getByTestId("sort-name").click()
  await expect(nameHeader).toHaveAttribute("aria-sort", "ascending")
  await expect(giftHeader).toHaveAttribute("aria-sort", "none")
  await expect(firstName).toHaveText(byName[0])

  await page.getByTestId("sort-name").click()
  await expect(nameHeader).toHaveAttribute("aria-sort", "descending")
  await expect(firstName).toHaveText(byName[byName.length - 1])
})

test("Biggest givers: only people who have given, biggest lifetime first, with the Lifetime giving column", async ({
  page,
}) => {
  await openList(page)
  await narrow(page, PREFIX)
  const lifetimeOf = (f: Fixture) => f.gifts.reduce((sum, g) => sum + g.amount, 0)
  const givers = FIXTURES.filter((f) => lifetimeOf(f) > 0).sort((a, b) => lifetimeOf(b) - lifetimeOf(a))
  const nonGivers = FIXTURES.filter((f) => lifetimeOf(f) === 0)
  const names = rows(page).getByTestId("row-name")

  // With no suggestion pressed the usual table has no Lifetime giving column.
  await expect(page.getByTestId("sort-lifetime")).toHaveCount(0)

  await chip(page, "biggest_givers").click()
  await expect(chip(page, "biggest_givers")).toHaveAttribute("aria-pressed", "true")
  await expect(headerOf(page.getByTestId("sort-lifetime"))).toHaveAttribute("aria-sort", "descending")
  await expect(names).toHaveText(givers.map((f) => f.name))
  for (const f of nonGivers) await expect(rowOf(page, f.name)).toHaveCount(0)
  await expect(rowOf(page, givers[0].name).getByTestId("row-lifetime")).toHaveText(`$${n(lifetimeOf(givers[0]))}`)

  // The heading turns it round: smallest first.
  await page.getByTestId("sort-lifetime").click()
  await expect(headerOf(page.getByTestId("sort-lifetime"))).toHaveAttribute("aria-sort", "ascending")
  await expect(names).toHaveText([...givers].reverse().map((f) => f.name))

  // Pressed again, the suggestion is off: everyone is back, newest gift first, and the column is gone.
  await chip(page, "biggest_givers").click()
  await expect(chip(page, "everyone")).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByTestId("sort-lifetime")).toHaveCount(0)
  await expect(headerOf(page.getByTestId("sort-last-gift"))).toHaveAttribute("aria-sort", "descending")
  await expect(rowOf(page, nonGivers[0].name)).toHaveCount(1)
})

test("sorting by Given this year: the whole list by this year's total, most first, then least", async ({ page }) => {
  await openList(page)
  await narrow(page, PREFIX)
  const header = headerOf(page.getByTestId("sort-given"))
  const names = rows(page).getByTestId("row-name")
  const byName = (a: Fixture, b: Fixture) => a.name.localeCompare(b.name, "en", { sensitivity: "base" })
  // Biggest total first; people with the same total (most gave nothing this year) A to Z.
  const most = [...FIXTURES].sort((a, b) => givenThisYear(b.gifts) - givenThisYear(a.gifts) || byName(a, b))
  const least = [...FIXTURES].sort((a, b) => givenThisYear(a.gifts) - givenThisYear(b.gifts) || byName(a, b))
  expect(givenThisYear(most[0].gifts)).toBeGreaterThan(0)

  await expect(header).toHaveAttribute("aria-sort", "none")
  await page.getByTestId("sort-given").click()
  await expect(header).toHaveAttribute("aria-sort", "descending")
  await expect(header).not.toHaveAttribute("aria-busy", "true")
  await expect(names).toHaveText(most.map((f) => f.name))

  await page.getByTestId("sort-given").click()
  await expect(header).toHaveAttribute("aria-sort", "ascending")
  await expect(names).toHaveText(least.map((f) => f.name))
})

test("paging: fifty at a time, Next and Previous, and the whole when narrowed", async ({ page }) => {
  await openList(page)
  const total = await orgDonorCount()
  const line = page.getByTestId("showing-line")
  await expect(line).toHaveText(`Showing 1–50 of ${n(total)}`)

  await narrow(page, "zz7")
  await expect(line).toHaveText(`Showing 1–50 of ${PAGE_EXTRAS} (${n(total)} in all)`)
  await expect(page.getByTestId("page-prev")).toBeDisabled()
  await page.getByTestId("page-next").click()
  await expect(line).toHaveText(`Showing 51–${PAGE_EXTRAS} of ${PAGE_EXTRAS} (${n(total)} in all)`)
  await expect(rows(page)).toHaveCount(PAGE_EXTRAS - 50)
  await expect(page.getByTestId("page-next")).toBeDisabled()
  await page.getByTestId("page-prev").click()
  await expect(line).toHaveText(`Showing 1–50 of ${PAGE_EXTRAS} (${n(total)} in all)`)
  await expect(rows(page)).toHaveCount(50)

  // Unnarrowed, the second page of the whole organisation.
  await narrow(page, "")
  await page.getByTestId("page-next").click()
  await expect(line).toHaveText(new RegExp(`^Showing 51–[\\d,]+ of ${n(total)}$`))
})

/* ───────── 6. Given this year and Last gift ───────── */

test("Given this year and Last gift: the known total and the formatted gift; — for no gifts", async ({ page }) => {
  await openList(page)
  const giving = fx("giving")
  await narrow(page, giving.name)
  const row = rowOf(page, giving.name)
  await expect(row.getByTestId("row-given")).toHaveText(money(givenThisYear(giving.gifts)))
  await expect(row.getByTestId("row-last-gift")).toHaveText(
    `${money(GIVING_LAST.amount)} · ${shortDate(GIVING_LAST.date, TODAY)}`
  )

  await narrow(page, nameOf("quiet"))
  await expect(rowOf(page, nameOf("quiet")).getByTestId("row-last-gift")).toHaveText(
    `${money(QUIET_GIFT.amount)} · ${shortDate(QUIET_GIFT.date, TODAY)}`
  )

  await narrow(page, nameOf("none"))
  const none = rowOf(page, nameOf("none"))
  await expect(none.getByTestId("row-given")).toHaveText("—")
  await expect(none.getByTestId("row-last-gift").locator('[aria-hidden="true"]')).toHaveText("—")
})

/* ───────── 7. Preview ───────── */

test("preview beside the list: first row on arrival, follows the selection, Scout's line, notes, touchpoints", async ({ page }) => {
  await openList(page)
  const first = rows(page).first()
  await expect(first).toHaveAttribute("data-selected", "true")
  const firstName = (await first.getByTestId("row-name").textContent()) ?? ""
  await expect(preview(page).getByTestId("preview-name")).toHaveText(firstName)

  await narrow(page, PREFIX)
  // The words are applied a moment after typing: read the second name only once they have been.
  await expect(rows(page).first().getByTestId("row-name")).toContainText(PREFIX)
  const second = rows(page).nth(1)
  await expect(second.getByTestId("row-name")).toContainText(PREFIX)
  const secondName = (await second.getByTestId("row-name").textContent()) ?? ""
  await second.click()
  await expect(second).toHaveAttribute("data-selected", "true")
  await expect(rows(page).first()).toHaveAttribute("data-selected", "false")
  await expect(preview(page).getByTestId("preview-name")).toHaveText(secondName)

  const giving = fx("giving")
  const given = givenThisYear(giving.gifts)
  const lines: Array<[Key, string]> = [
    ["fresh", `A first gift of ${money(NEW_GIFT.amount)} arrived on ${longDate(NEW_GIFT.date, TODAY)}.`],
    ["none", `No gift on record yet. The last touchpoint was ${withArticle(textLabel)} on ${longDate(touchDays.none, TODAY)}.`],
    ["quiet", `Gone quiet. The last gift was ${money(QUIET_GIFT.amount)} in ${monthAndYear(QUIET_GIFT.date)}.`],
    [
      "giving",
      given > 0
        ? `Has given ${money(given)} this year. The last gift was ${money(GIVING_LAST.amount)} on ${longDate(GIVING_LAST.date, TODAY)}.`
        : `The last gift was ${money(GIVING_LAST.amount)} in ${monthAndYear(GIVING_LAST.date)}.`,
    ],
    ["slipDate", `Nothing has arrived since ${monthAndYear(SLIP_GIFT.date)}. The last gift was ${money(SLIP_GIFT.amount)}.`],
    [
      "monthly",
      `Gave every month for nine months. ${monthName(addMonths(FIRST_OF_MONTH, -2))} and ${monthName(addMonths(FIRST_OF_MONTH, -1))} did not arrive.`,
    ],
  ]
  for (const [key, sentence] of lines) {
    await narrow(page, nameOf(key))
    await rowOf(page, nameOf(key)).getByTestId("row-name").click()
    await expect(preview(page).getByTestId("preview-name")).toHaveText(nameOf(key))
    await expect(preview(page).getByTestId("preview-scout")).toHaveText(sentence)
  }

  // The preview person: header line, note, touchpoints newest first, Write.
  await narrow(page, nameOf("preview"))
  await rowOf(page, nameOf("preview")).getByTestId("row-name").click()
  const p = preview(page)
  await expect(p.getByTestId("preview-name")).toHaveText(nameOf("preview"))
  await expect(p).toContainText("No gifts yet")
  await expect(p.getByTestId("preview-notes")).toContainText(NOTE)
  const touches = p.getByTestId("preview-touchpoints").locator(":scope > div")
  await expect(touches).toHaveCount(2)
  await expect(touches.nth(0)).toContainText(textLabel)
  await expect(touches.nth(0)).toContainText(shortDate(touchDays.previewText, TODAY))
  await expect(touches.nth(1)).toContainText(emailLabel)
  await expect(touches.nth(1)).toContainText(shortDate(touchDays.previewEmail, TODAY))
  await expect(p.getByTestId("preview-write")).toBeVisible()
  await expect(p.getByTestId("preview-meter")).toBeVisible()
})

test("Open profile leads to the profile, and Back returns to the same words and suggestion", async ({ page }) => {
  await openList(page)
  await narrow(page, PREFIX)
  await chip(page, "slipping").click()
  await expect(chip(page, "slipping")).toHaveAttribute("aria-pressed", "true")
  await rowOf(page, nameOf("slipDate")).getByTestId("row-name").click()
  await expect(preview(page).getByTestId("preview-name")).toHaveText(nameOf("slipDate"))

  await preview(page).getByTestId("preview-open").click()
  await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${idOf("slipDate")}$`))
  await expect(page.getByTestId("profile-v2")).toBeVisible()

  await page.goBack()
  await expect(page.getByTestId("donors-count")).toBeVisible()
  await expect(showMe(page)).toHaveValue(PREFIX)
  await expect(chip(page, "slipping")).toHaveAttribute("aria-pressed", "true")
  await expect(rowOf(page, nameOf("slipDate"))).toHaveCount(1)
})

test("below 1600 wide: no preview until a row is pressed, then a sheet that Escape closes", async ({ page }) => {
  await openList(page, 1440)
  await expect(rows(page).first()).toBeVisible()
  await expect(preview(page)).toHaveCount(0)
  await expect(page.locator('[data-testid="donor-row"][data-selected="true"]')).toHaveCount(0)

  await narrow(page, nameOf("giving"))
  await rowOf(page, nameOf("giving")).getByTestId("row-name").click()
  const sheet = page.getByRole("dialog", { name: nameOf("giving") })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByTestId("donor-preview")).toBeVisible()
  await expect(sheet.getByTestId("preview-name")).toHaveText(nameOf("giving"))
  await page.keyboard.press("Escape")
  await expect(sheet).toBeHidden()
})

/* ───────── 8. Keyboard ───────── */

test("keyboard: Tab to a row's name and Enter selects it; Space on a tick-box ticks without selecting", async ({ page }) => {
  await openList(page)
  await narrow(page, PREFIX)
  const second = rows(page).nth(1)
  const third = rows(page).nth(2)
  await expect(third).toBeVisible()

  await second.getByTestId("row-tick").focus()
  await page.keyboard.press("Tab")
  await expect(second.getByTestId("row-name")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(second.getByTestId("row-name")).toHaveAttribute("aria-pressed", "true")
  await expect(second).toHaveAttribute("data-selected", "true")

  await third.getByTestId("row-tick").focus()
  await page.keyboard.press("Space")
  await expect(third.getByTestId("row-tick")).toBeChecked()
  await expect(third).toHaveAttribute("data-selected", "false")
  await expect(second).toHaveAttribute("data-selected", "true")
  await expect(page.getByTestId("bulk-count")).toHaveText("1 selected")
})

/* ───────── 9. Arriving with ?donorId= ───────── */

test("arriving with ?donorId= opens that person's preview and clears the address", async ({ page }) => {
  await openList(page, BESIDE, `${LIST_URL}&donorId=${idOf("giving")}`)
  await expect(preview(page).getByTestId("preview-name")).toHaveText(nameOf("giving"))
  await expect(page).not.toHaveURL(/donorId=/)
  await expect(preview(page).getByTestId("preview-open")).toHaveAttribute("href", `/dashboard/donors/${idOf("giving")}`)

  await openList(page, 768, `${LIST_URL}&donorId=${idOf("giving")}`)
  const sheet = page.getByRole("dialog", { name: nameOf("giving") })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByTestId("preview-name")).toHaveText(nameOf("giving"))
  await expect(page).not.toHaveURL(/donorId=/)
})

test("arriving with a donorId that is not an id selects no one from it and clears the address", async ({ page }) => {
  await openList(page, BESIDE, `${LIST_URL}&donorId=${encodeURIComponent("../../settings")}`)
  await expect(page).not.toHaveURL(/donorId=/)
  // Beside the list the first row is the selection, as on any arrival; the link is that person's.
  const first = rows(page).first()
  await expect(first).toHaveAttribute("data-selected", "true")
  await expect(preview(page).getByTestId("preview-name")).toHaveText((await first.getByTestId("row-name").textContent()) ?? "")
  await expect(preview(page).getByTestId("preview-open")).toHaveAttribute("href", /^\/dashboard\/donors\/[0-9a-f-]{36}$/)

  await openList(page, 1024, `${LIST_URL}&donorId=${encodeURIComponent("../../settings")}`)
  await expect(page).not.toHaveURL(/donorId=/)
  await expect(rows(page).first()).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("the search window (Cmd+K) opens a donor's profile directly", async ({ page }) => {
  await openList(page)
  const placeholder = "Tell Scout what happened, or ask anything"
  const capture = page.getByRole("dialog").filter({ has: page.getByPlaceholder(placeholder) })
  await expect(async () => {
    if (!(await capture.isVisible())) await page.keyboard.press("ControlOrMeta+k")
    await expect(capture).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  await page.getByPlaceholder(placeholder).fill(nameOf("giving"))
  const option = capture
    .getByRole("group", { name: "Donors" })
    .getByRole("option", { name: new RegExp(nameOf("giving")) })
    .first()
  await expect(option).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${idOf("giving")}$`))
})

/* ───────── 10. Bulk actions ───────── */

test("bulk actions: tag, untag, assign, export, merge, delete; ticks clear when the words change", async ({ page }) => {
  test.setTimeout(180_000)
  const A = `${BULK_PREFIX} A`
  const B = `${BULK_PREFIX} B`
  const C = `${BULK_PREFIX} C`
  const bulk = {
    a: await insertDonorWithGifts(A, []),
    b: await insertDonorWithGifts(B, [{ date: addDays(TODAY, -30), amount: 40 }]),
    c: await insertDonorWithGifts(C, []),
  }
  const all = [bulk.a, bulk.b, bulk.c]
  const tick = (name: string) => page.getByRole("checkbox", { name: `Select ${name}`, exact: true })
  const tickAll = () => page.getByTestId("tick-all").click()
  const count = page.getByTestId("bulk-count")
  const confirm = page.getByTestId("bulk-confirm")

  await openList(page)
  await narrow(page, "zz6")
  await expect(rows(page)).toHaveCount(3)

  await tick(A).click()
  await tick(B).click()
  await expect(count).toHaveText("2 selected")
  await expect(page.getByTestId("bulk-merge")).toBeVisible()
  await tick(C).click()
  await expect(count).toHaveText("3 selected")
  await expect(page.getByTestId("bulk-merge")).toHaveCount(0)

  // Add tag.
  await page.getByTestId("bulk-add-tag").click()
  const addDialog = page.getByRole("dialog", { name: "Add a tag to 3 people" })
  await addDialog.getByRole("radio", { name: TAG, exact: true }).check()
  await confirm.click()
  await expect(addDialog).toBeHidden()
  await expect(page.getByText(`Tagged 3 people as ${TAG}`)).toBeVisible()
  await expect(page.getByTestId("bulk-bar")).toHaveCount(0)
  await expect
    .poll(async () => {
      const { count: c } = await admin.from("donor_tags").select("donor_id", { count: "exact", head: true }).eq("tag_id", tagId).in("donor_id", all)
      return c
    })
    .toBe(3)

  // Remove tag.
  await tickAll()
  await expect(count).toHaveText("3 selected")
  await page.getByTestId("bulk-remove-tag").click()
  const removeDialog = page.getByRole("dialog", { name: "Remove a tag from 3 people" })
  await removeDialog.getByRole("radio", { name: TAG, exact: true }).check()
  await confirm.click()
  await expect(removeDialog).toBeHidden()
  await expect
    .poll(async () => {
      const { count: c } = await admin.from("donor_tags").select("donor_id", { count: "exact", head: true }).eq("tag_id", tagId).in("donor_id", all)
      return c
    })
    .toBe(0)

  // Assign to the viewer, then to no one.
  const owners = async () => {
    const { data } = await admin.from("donors").select("assigned_to").in("id", all)
    return ((data ?? []) as Array<{ assigned_to: string | null }>).map((d) => d.assigned_to)
  }
  for (const [choice, expected] of [
    ["You", ownerId],
    ["No one", null],
  ] as const) {
    await tickAll()
    await page.getByTestId("bulk-assign").click()
    const dialog = page.getByRole("dialog", { name: "Who looks after these 3 people?" })
    await dialog.getByRole("radio", { name: choice, exact: true }).check()
    await confirm.click()
    await expect(dialog).toBeHidden()
    await expect.poll(owners).toEqual([expected, expected, expected])
  }
  await expect(rowOf(page, A).getByTestId("row-owner")).toHaveText("No one yet")

  // Export: the v1 header row and the ticked names.
  await tickAll()
  const downloadPromise = page.waitForEvent("download")
  await page.getByTestId("bulk-export").click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^vantage-donors-\d{4}-\d{2}-\d{2}\.csv$/)
  const path = await download.path()
  const csv = readFileSync(path, "utf8")
  expect(csv.split("\n")[0].startsWith(CSV_HEADER)).toBe(true)
  for (const name of [A, B, C]) expect(csv).toContain(name)

  // Ticks clear when the words change.
  await expect(count).toHaveText("3 selected")
  await narrow(page, "zz6 bulk")
  await expect(page.getByTestId("bulk-bar")).toHaveCount(0)

  // Merge B into A: B's gift moves to A and B is gone.
  await tick(A).click()
  await tick(B).click()
  await page.getByTestId("bulk-merge").click()
  const mergeDialog = page.getByRole("dialog", { name: "Merge these two records" })
  await mergeDialog.getByRole("radio", { name: new RegExp(`^${A}`) }).check()
  await confirm.click()
  await expect(mergeDialog).toBeHidden()
  await expect(page.getByText(`Merged into ${A}`)).toBeVisible()
  await expect
    .poll(async () => {
      const { count: c } = await admin.from("donors").select("id", { count: "exact", head: true }).eq("id", bulk.b)
      return c
    })
    .toBe(0)
  {
    const { count: moved } = await admin.from("donations").select("id", { count: "exact", head: true }).eq("donor_id", bulk.a)
    expect(moved).toBe(1)
  }
  await expect(rows(page)).toHaveCount(2)

  // Delete asks first, then removes both.
  await tickAll()
  await page.getByTestId("bulk-delete").click()
  const deleteDialog = page.getByRole("dialog", { name: "Delete 2 people?" })
  await expect(deleteDialog).toBeVisible()
  await expect(confirm).toHaveText("Delete 2 people")
  await confirm.click()
  await expect(deleteDialog).toBeHidden()
  await expect
    .poll(async () => {
      const { count: c } = await admin.from("donors").select("id", { count: "exact", head: true }).in("id", all)
      return c
    })
    .toBe(0)
  await expect(page.getByTestId("donors-empty")).toBeVisible()
})

/* ───────── 11. Add a person ───────── */

test("Add a person: a name is required; a new person is saved, confirmed and selected", async ({ page }) => {
  await openList(page)
  await narrow(page, PREFIX)
  await page.getByTestId("add-person").click()
  const dialog = page.getByRole("dialog", { name: "Add a person" })
  await expect(dialog).toBeVisible()
  await dialog.getByTestId("add-person-submit").click()
  await expect(dialog.getByRole("alert")).toHaveText("Add a name first.")
  await expect(dialog).toBeVisible()

  await dialog.getByLabel("First name", { exact: true }).fill(ADDED_FIRST)
  await dialog.getByLabel("Last name", { exact: true }).fill(ADDED_LAST)
  await dialog.getByTestId("add-person-submit").click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(`Added ${ADDED}`)).toBeVisible()

  const { data } = await admin.from("donors").select("id").eq("org_id", orgId).eq("display_name", ADDED)
  const found = (data ?? []) as Array<{ id: string }>
  expect(found).toHaveLength(1)
  created.add(found[0].id)

  await expect(rowOf(page, ADDED)).toHaveAttribute("data-selected", "true")
  await expect(preview(page).getByTestId("preview-name")).toHaveText(ADDED)
})

test("Add a person: at the plan's donor limit the window says so and nothing is saved", async ({ page }) => {
  // The 1,000-donor plan, for this test only. Needs an organisation already at or past 1,000.
  const before = await orgDonorCount()
  test.skip(before < 1_000, `the sample organisation holds ${before} donors; the smallest plan allows 1,000`)
  const { data: sub, error: subError } = await admin.from("subscriptions").select("plan_id").eq("org_id", orgId).single()
  if (subError || !sub) throw new Error(`subscriptions: ${subError?.message}`)
  const priorPlan = (sub as { plan_id: string }).plan_id
  const setPlan = async (plan: string) => {
    const { error } = await admin.from("subscriptions").update({ plan_id: plan }).eq("org_id", orgId)
    if (error) throw new Error(`subscriptions: ${error.message}`)
  }
  await setPlan("essentials")
  try {
    await openList(page)
    await page.getByTestId("add-person").click()
    const dialog = page.getByRole("dialog", { name: "Add a person" })
    await dialog.getByLabel("First name", { exact: true }).fill(PREFIX)
    await dialog.getByLabel("Last name", { exact: true }).fill("Overlimit")
    await dialog.getByTestId("add-person-submit").click()
    await expect(dialog.getByRole("alert")).toHaveText("You've reached your plan's donor limit. Upgrade the plan to add more.")
    await expect(dialog.getByRole("link", { name: "Open billing" })).toHaveAttribute("href", "/settings?tab=billing")
    await expect(dialog).toBeVisible()
    expect(await orgDonorCount()).toBe(before)
  } finally {
    await setPlan(priorPlan)
  }
})

/* ───────── 12. Quick log ───────── */

test("logging a touchpoint from the preview refreshes the preview and the row's meter", async ({ page }) => {
  await openList(page)
  const name = nameOf("church")
  await narrow(page, name)
  await rowOf(page, name).getByTestId("row-name").click()
  const p = preview(page)
  await expect(p.getByTestId("preview-name")).toHaveText(name)
  await expect(p.getByTestId("preview-touchpoints")).toContainText("No touchpoints yet.")
  await expect(rowOf(page, name).getByTestId("row-meter")).toContainText("Nothing logged yet")

  await p.getByTestId("preview-log").click()
  const dialog = page.getByRole("dialog", { name: "Log a touchpoint" })
  await expect(dialog.getByText(name)).toBeVisible()
  await dialog.getByRole("radio", { name: /^Text/ }).click()
  await dialog.getByRole("button", { name: "Log touchpoint" }).click()
  await expect(dialog).toBeHidden()

  await expect(p.getByTestId("preview-touchpoints")).not.toContainText("No touchpoints yet.")
  await expect(p.getByTestId("preview-touchpoints")).toContainText(textLabel)
  await expect(p.getByTestId("preview-touchpoints")).toContainText(shortDate(localDate(new Date(), TZ), TODAY))
  await expect(rowOf(page, name).getByTestId("row-meter")).toContainText(`${textPoints} of`)
})

test("with the quick log switched off the preview has no Log a touchpoint button", async ({ page }) => {
  await withFeatureOff("quick_log", async () => {
    await openList(page)
    await narrow(page, nameOf("preview"))
    await rowOf(page, nameOf("preview")).getByTestId("row-name").click()
    await expect(preview(page).getByTestId("preview-name")).toHaveText(nameOf("preview"))
    await expect(preview(page).getByTestId("preview-open")).toBeVisible()
    await expect(preview(page).getByTestId("preview-log")).toHaveCount(0)
  })
})

/* ───────── 13. Organisation scoping ───────── */

test("another organisation's donor and tag never show: not by address, not by name, not in the count", async ({ page }) => {
  const elsewhereId = ids.elsewhere
  if (!elsewhereId) throw new Error("Other organisation's donor was not created")

  // By address: the list ignores an id it does not hold and the address is cleaned.
  // The reads behind the page, asked directly for the other organisation's ids.
  const given = await loadGivenThisYear(admin, orgId, [elsewhereId], TODAY)
  expect(given[elsewhereId]).toBe(0)
  expect((await loadGivenThisYear(admin, otherOrgId, [elsewhereId], TODAY))[elsewhereId]).toBe(999)
  expect(await loadTagMembers(admin, orgId, elsewhereTagId)).toBeNull()
  expect(await loadExportRows(admin, orgId, [elsewhereId])).toEqual([])
  // This organisation's tag put on their donor by mistake: still not listed.
  const ownTagId = tagId
  const stray = await admin.from("donor_tags").insert({ donor_id: elsewhereId, tag_id: ownTagId })
  if (stray.error) throw new Error(`donor_tags: ${stray.error.message}`)
  try {
    const members = await loadTagMembers(admin, orgId, ownTagId)
    expect(members).not.toBeNull()
    expect(members ?? []).not.toContain(elsewhereId)
    expect(members ?? []).toContain(idOf("tagged"))
  } finally {
    await admin.from("donor_tags").delete().eq("donor_id", elsewhereId).eq("tag_id", ownTagId)
  }

  // By address: the page shows its own first person or says it could not find the one asked
  // for (which of the two depends on whether the list or the address is read first), never theirs.
  await openList(page, BESIDE, `${LIST_URL}&donorId=${elsewhereId}`)
  await expect(rows(page).first()).toBeVisible()
  await expect(page).not.toHaveURL(/donorId=/)
  const ownFirst = (await rows(page).first().getByTestId("row-name").textContent()) ?? ""
  await expect(preview(page)).toContainText(
    new RegExp(`${ownFirst.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|We couldn't find this person\\.`)
  )
  await expect(page.locator(`a[href*="${elsewhereId}"]`)).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText(ELSEWHERE)

  // Asked for once the list is in (the router passes a history entry to useSearchParams):
  // the preview reads it from the server, which refuses a donor outside the organisation.
  await page.evaluate(
    (id) => window.history.pushState(null, "", `/dashboard?view=donor-crm&donorId=${id}`),
    elsewhereId
  )
  await expect(preview(page)).toContainText("We couldn't find this person.")
  await expect(page.locator("body")).not.toContainText(ELSEWHERE)
  await expect(page.locator("body")).not.toContainText("Elsa")

  // By name and by tag.
  for (const q of [ELSEWHERE, "elsa elsewhere", "zz5 elsewhere"]) {
    await narrow(page, q)
    await expect(page.getByTestId("donors-empty")).toBeVisible()
    await expect(rows(page)).toHaveCount(0)
    await expect(page.getByTestId("filter-suggestion").filter({ hasText: ELSEWHERE_TAG })).toHaveCount(0)
  }

  // The count is this organisation's only.
  await expect(page.getByTestId("donors-count")).toHaveText(peopleLine(await orgDonorCount()))
})

/* ───────── 14. Switch off ───────── */

test("with experience_v2 switched off the old list is back", async ({ page }) => {
  await withFeatureOff("experience_v2", async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(LIST_URL)
    await expect(page.getByRole("columnheader", { name: "Lifetime Amount" })).toBeVisible()
    await expect(page.getByTestId("donors-v2")).toHaveCount(0)
  })
})

/* ───────── 15. Screenshots for a human to look at (not assertions) ───────── */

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

/** Sheets and windows slide or fade in: wait for that to finish before a screenshot. */
async function settled(dialog: Locator) {
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
}

async function shotList(page: Page, name: string, width: number) {
  await openList(page, width)
  await expect(rows(page).first()).toBeVisible()
  await page.waitForLoadState("networkidle")
  await growToContent(page, width)
  await reviewShot(page, name, true)
}

test.describe("review screenshots, light", () => {
  test.use({ colorScheme: "light" })

  test("the list at six widths, ticked, the sheet, empty and Add a person", async ({ page }) => {
    test.setTimeout(240_000)
    for (const width of WIDTHS) await shotList(page, `donors-list-light-${width}`, width)

    await openList(page, 1440)
    await narrow(page, PREFIX)
    await rows(page).nth(0).getByTestId("row-tick").click()
    await rows(page).nth(1).getByTestId("row-tick").click()
    await expect(page.getByTestId("bulk-count")).toHaveText("2 selected")
    await reviewShot(page, "donors-bulk-1440")

    await openList(page, 768)
    await narrow(page, nameOf("preview"))
    await rowOf(page, nameOf("preview")).getByTestId("row-name").click()
    await expect(page.getByRole("dialog").getByTestId("preview-scout")).toBeVisible()
    await settled(page.getByRole("dialog"))
    await reviewShot(page, "donors-sheet-768")

    await openList(page, 1440)
    await narrow(page, nameOf("preview"))
    await rowOf(page, nameOf("preview")).getByTestId("row-name").click()
    await expect(page.getByRole("dialog").getByTestId("preview-scout")).toBeVisible()
    await settled(page.getByRole("dialog"))
    await reviewShot(page, "donors-sheet-1440")

    await openList(page, 1440)
    await narrow(page, "zz5qqxv")
    await expect(page.getByTestId("donors-empty")).toBeVisible()
    await reviewShot(page, "donors-empty-1440")

    await openList(page, 1440)
    await page.getByTestId("add-person").click()
    await expect(page.getByRole("dialog", { name: "Add a person" })).toBeVisible()
    await settled(page.getByRole("dialog", { name: "Add a person" }))
    await reviewShot(page, "donors-add-person-1440")
    await page.keyboard.press("Escape")
  })
})

test.describe("review screenshots, dark", () => {
  test.use({ colorScheme: "dark" })

  test("the list at six widths, and the sheet at two", async ({ page }) => {
    test.setTimeout(240_000)
    await page.addInitScript(() => window.localStorage.setItem("theme", "dark"))
    for (const width of WIDTHS) await shotList(page, `donors-list-dark-${width}`, width)

    await openList(page, 768)
    await narrow(page, nameOf("preview"))
    await rowOf(page, nameOf("preview")).getByTestId("row-name").click()
    await expect(page.getByRole("dialog").getByTestId("preview-scout")).toBeVisible()
    await settled(page.getByRole("dialog"))
    await reviewShot(page, "donors-sheet-dark-768")

    await openList(page, 1440)
    await narrow(page, nameOf("preview"))
    await rowOf(page, nameOf("preview")).getByTestId("row-name").click()
    await expect(page.getByRole("dialog").getByTestId("preview-scout")).toBeVisible()
    await settled(page.getByRole("dialog"))
    await reviewShot(page, "donors-sheet-dark-1440")
  })
})
