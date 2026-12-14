import { expect, test, type Locator, type Page } from "@playwright/test"

import {
  atLeastLabel,
  leftOffLine,
  nearLine,
  noMatchLine,
  notOnMapLine,
  overflowLine,
  peopleLine,
  pinLabel,
  placeShortName,
  reasonWords,
  retryResultLine,
} from "@/lib/donor-map/format"
import { milesBetween } from "@/lib/donor-map/geo"
import { loadMapPeople } from "@/lib/donor-map/service"
import { showMeCountLine } from "@/lib/donor-map/show-me"
import { MAX_STOPS, type AtLeast, type LatLng, type Within } from "@/lib/donor-map/types"
import { money } from "@/lib/donor-profile/format"
import { lastGiftCell, meterText, peopleCount } from "@/lib/donors-list/format"
import { addDays, localDate } from "@/lib/home/week"
import { logTouchpoint, loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { pointsForKind } from "@/lib/meter/rules"
import { setMeterCapacity } from "@/lib/meter/service"

import { admin, assertLocalStack, ensureReviewDir, main, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 donors on a map (`/dashboard?view=donor-map`) against the local stack.
 *
 * The organisation is `sampleOrgId()` from ./v2-helpers (pointed at this suite's own
 * sample organisation and port before the first run). Its own donors are in Central
 * Florida; this suite inserts its people, named "Zz8 ...", around Bismarck, North
 * Dakota, with `location_lat` / `location_lng` set directly so nothing is ever looked
 * up: centre C (46.8083, -100.7837) holds the people the giving and distance rules are
 * checked on, at known distances north of it; centre B, 0.9° south of C (about 62
 * miles, so outside every circle around C), holds twelve "Zz8 Extra NN" people and one
 * full meter for the more-than-ten case. Two more are not on the map: "Zz8 Una
 * Unplaced" (an address, no position) and "Zz8 Nia Noaddress" (neither). A temporary
 * second organisation holds one placed person at C with a big gift this year, who must
 * never show. All of it is removed afterwards, also after a failure. `touchpoint_meter`
 * goes back to what it was; `experience_v2` is left off, as every other suite expects.
 *
 * Mapbox is never needed: "Where" is always typed as a latitude and longitude, so the
 * server never geocodes, and the address look-up route is stubbed in the browser.
 * Driving times may or may not come back, so every sentence that depends on them
 * accepts both forms ("About … of driving from …, in this order" or "In straight-line
 * order. Driving times aren't available right now."; "N minutes from …" or "N miles
 * from …"). The visiting order is never asserted (unit tests prove it): only who is on
 * the trip, counts, reasons and the link.
 *
 * The map canvas may not start here (no public Mapbox key, no WebGL, offline). Then
 * `map-unavailable` shows and there are no `map-pin-*` buttons. `mapReady()` says which;
 * tests about pins skip when it is false, every other test passes either way.
 *
 * Planned trips: the server allows 30 per user per five minutes, and changing "Within"
 * or "Giving at least" with a trip on screen plans again. Each test notes its count;
 * the suite plans 25 in all (1+0+0+1+3+4+1+1+1+1+1+1+1+0+2+0+1+1+1+0+0+2 = 23 before Show
 * me, and 1+0+0+1+0+0 = 2 in it).
 *
 * Show me: exact counts are asserted only for words this suite controls ("Zz8 …", "Linton"),
 * so the sample organisation's own people never change them; with everyone shown, only the
 * agreement between the count line, the legend and the dots is asserted.
 *
 * Dates: the server works out "today" in the browser's time zone, and the browser
 * runs on this machine, so the fixtures are built from this machine's local date
 * with the same pure date helpers the screen uses. No fake browser clock is used.
 */

const PREFIX = "Zz8"
const OTHER_ORG = `${PREFIX} Other Organisation`
const ELSEWHERE = `${PREFIX} Elsa Elsewhere`
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter"] as const
const MAP_URL = "/dashboard?view=donor-map"
const LIST_URL = "/dashboard?view=donor-crm"
const BACKFILL = "**/api/donors/geocode-backfill"
const WIDTHS = [375, 768, 1024, 1440]
/** The list's preview sits beside it from 1600px wide. */
const LIST_BESIDE = 1680
const MILES_PER_DEGREE = 69.1
const EXTRAS = 12

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)
const YEAR = Number(TODAY.slice(0, 4))
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
/** `k` days ago, kept inside this calendar year (early January falls back to the 1st). */
const thisYearDay = (k: number): string => {
  const d = addDays(TODAY, -k)
  return d.startsWith(`${YEAR}-`) ? d : `${YEAR}-01-01`
}

const CENTRES = {
  C: { lat: 46.8083, lng: -100.7837 },
  B: { lat: 45.9083, lng: -100.7837 },
} as const
type CentreKey = keyof typeof CENTRES
const centreText = (c: CentreKey) => `${CENTRES[c].lat.toFixed(4)}, ${CENTRES[c].lng.toFixed(4)}`
/** Far from every fixture and every sample donor. */
const NOWHERE = "60.0, -100.0"
const NOWHERE_LABEL = "60.0000, -100.0000"

type Gift = { date: string; amount: number }
const gift = (date: string, amount: number): Gift => ({ date, amount })

interface Fixture {
  key: string
  name: string
  /** Null: not on the map. */
  centre: CentreKey | null
  /** Miles north of the centre. */
  north: number
  gifts: Gift[]
  /** A full meter (capacity set, then filled with two texts). */
  full?: boolean
  row?: Record<string, unknown>
}

const BISMARCK = { city: "Bismarck", state: "ND" }
const LINTON = { city: "Linton", state: "ND" }

const FIXTURES: Fixture[] = [
  // Around C.
  { key: "big", name: `${PREFIX} Bea Bigyear`, centre: "C", north: 3, gifts: [{ date: thisYearDay(5), amount: 5000 }] },
  { key: "none", name: `${PREFIX} Nell Nogift`, centre: "C", north: 4, gifts: [] },
  {
    key: "lastYear",
    name: `${PREFIX} Leo Lastyear`,
    centre: "C",
    north: 6,
    gifts: [{ date: `${YEAR - 1}-06-15`, amount: 1200 }],
  },
  { key: "small", name: `${PREFIX} Sol Small`, centre: "C", north: 8, gifts: [{ date: thisYearDay(12), amount: 200 }] },
  // Over $1,000 across the two years, never in one.
  {
    key: "split",
    name: `${PREFIX} Sid Split`,
    centre: "C",
    north: 9,
    gifts: [
      { date: `${YEAR - 1}-09-10`, amount: 600 },
      { date: thisYearDay(20), amount: 600 },
    ],
  },
  // An old gift only (three years ago).
  { key: "old", name: `${PREFIX} Otto Oldgift`, centre: "C", north: 12, gifts: [gift(`${YEAR - 3}-06-15`, 3000)] },
  { key: "mid", name: `${PREFIX} Mae Middle`, centre: "C", north: 15, gifts: [gift(thisYearDay(30), 750)] },
  { key: "tom", name: `${PREFIX} Tom Twenty`, centre: "C", north: 20, gifts: [gift(thisYearDay(8), 1500)] },
  { key: "far", name: `${PREFIX} Fay Farther`, centre: "C", north: 35, gifts: [gift(thisYearDay(15), 2000)] },
  { key: "beyond", name: `${PREFIX} Bo Beyond`, centre: "C", north: 70, gifts: [gift(thisYearDay(3), 8000)] },
  // Around B: a full meter and a small gift, and twelve people who each gave a little more.
  {
    key: "ready",
    name: `${PREFIX} Rhea Ready`,
    centre: "B",
    north: 1.2,
    gifts: [{ date: thisYearDay(25), amount: 100 }],
    full: true,
  },
  ...Array.from({ length: EXTRAS }, (_, i): Fixture => {
    const nn = String(i + 1).padStart(2, "0")
    return {
      key: `extra${nn}`,
      name: `${PREFIX} Extra ${nn}`,
      centre: "B",
      north: 0.5 + i * 0.4,
      gifts: [{ date: thisYearDay(40), amount: 150 }],
    }
  }),
  // Not on the map.
  {
    key: "una",
    name: `${PREFIX} Una Unplaced`,
    centre: null,
    north: 0,
    gifts: [],
    row: { ...BISMARCK, billing_address: "1 Zz8 Main Street" },
  },
  { key: "nia", name: `${PREFIX} Nia Noaddress`, centre: null, north: 0, gifts: [] },
]

const fx = (key: string): Fixture => {
  const f = FIXTURES.find((x) => x.key === key)
  if (!f) throw new Error(`No fixture ${key}`)
  return f
}
const nameOf = (key: string) => fx(key).name
const townOfFixture = (f: Fixture): string | null => {
  if (f.centre === null) return null
  return f.centre === "C" ? "Bismarck, ND" : "Linton, ND"
}

const round6 = (x: number) => Number(x.toFixed(6))
const positionOf = (f: Fixture): LatLng | null => {
  if (f.centre === null) return null
  const c = CENTRES[f.centre]
  return { lat: round6(c.lat + f.north / MILES_PER_DEGREE), lng: c.lng }
}
const lastOf = (gifts: Gift[]): Gift | null =>
  gifts.reduce<Gift | null>((best, g) => (best === null || g.date > best.date ? g : best), null)

/** This calendar year's and last calendar year's gifts, in cents. */
function totalsOf(f: Fixture): { thisYear: number; lastYear: number } {
  let thisYear = 0
  let lastYear = 0
  for (const g of f.gifts) {
    const year = Number(g.date.slice(0, 4))
    if (year === YEAR) thisYear += Math.round(g.amount * 100)
    else if (year === YEAR - 1) lastYear += Math.round(g.amount * 100)
  }
  return { thisYear, lastYear }
}

/** The page's rule (donor-map.md → Plan a trip), worked out independently from lib/donor-map/trip.ts. */
function meets(f: Fixture, atLeast: AtLeast): boolean {
  const t = totalsOf(f)
  if (atLeast === "anyone") return true
  if (atLeast === "recent") return t.thisYear > 0 || t.lastYear > 0
  return t.thisYear >= atLeast * 100 || t.lastYear >= atLeast * 100
}

interface Expected {
  /** Fixture keys of the stops, in no particular order. */
  stops: string[]
  matched: number
  /** Fixtures inside the circle. */
  inside: number
}

/** Who the trip should hold, from this suite's people only (nobody else is near either centre). */
function expectedTrip(centre: CentreKey, within: Within, atLeast: AtLeast, meterOn: boolean): Expected {
  const at = CENTRES[centre]
  const inside: Array<{ f: Fixture; miles: number }> = []
  for (const f of FIXTURES) {
    const p = positionOf(f)
    if (p === null) continue
    const miles = milesBetween(at, p)
    if (miles <= within) inside.push({ f, miles })
  }
  const qualifying = inside.filter(({ f }) => meets(f, atLeast))
  qualifying.sort((a, b) => {
    if (meterOn && Boolean(a.f.full) !== Boolean(b.f.full)) return a.f.full ? -1 : 1
    const ta = totalsOf(a.f)
    const tb = totalsOf(b.f)
    const big = Math.max(tb.thisYear, tb.lastYear) - Math.max(ta.thisYear, ta.lastYear)
    if (big !== 0) return big
    const la = lastOf(a.f.gifts)?.date ?? null
    const lb = lastOf(b.f.gifts)?.date ?? null
    if (la !== lb) {
      if (la === null) return 1
      if (lb === null) return -1
      return la > lb ? -1 : 1
    }
    return a.miles - b.miles
  })
  return {
    stops: qualifying.slice(0, MAX_STOPS).map(({ f }) => f.key),
    matched: qualifying.length,
    inside: inside.length,
  }
}

let orgId = ""
let otherOrgId = ""
let ownerId = ""
let textPoints = 0
let elsewhereId = ""
const ids = new Map<string, string>()
/** Every donor id this file created, so afterAll can remove them even if a name changed. */
const created = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()
/** How often the browser asked the (stubbed) address look-up route in the current test. */
let backfillCalls = 0

const idOf = (key: string): string => {
  const id = ids.get(key)
  if (!id) throw new Error(`Fixture ${key} was not created`)
  return id
}
const keyOfId = (id: string): string => [...ids.entries()].find(([, v]) => v === id)?.[0] ?? id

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
    const { error } = await admin.from("organizations").delete().eq("id", org.id)
    if (error) throw new Error(`organizations: ${error.message}`)
  }

  const found = new Set<string>(created)
  const { data, error } = await admin
    .from("donors")
    .select("id")
    .eq("org_id", orgId)
    .ilike("display_name", `${PREFIX} %`)
  if (error) throw new Error(`donors: ${error.message}`)
  for (const d of (data ?? []) as Array<{ id: string }>) found.add(d.id)
  await deleteDonors([...found])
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
 * `last_donation_amount` in step with `donations`, and the map reads those columns
 * (and decides from them whose gifts to sum), so they are set here to match the gifts.
 */
async function insertDonorWithGifts(f: Fixture): Promise<string> {
  const last = lastOf(f.gifts)
  const at = positionOf(f)
  const town = f.centre === null ? {} : f.centre === "C" ? BISMARCK : LINTON
  const id = await insertDonor({
    display_name: f.name,
    ...town,
    ...(f.row ?? {}),
    location_lat: at?.lat ?? null,
    location_lng: at?.lng ?? null,
    ...(last ? { last_donation_date: last.date, last_donation_amount: last.amount } : {}),
  })
  if (f.gifts.length > 0) {
    const { error } = await admin
      .from("donations")
      .insert(f.gifts.map((g) => ({ org_id: orgId, donor_id: id, amount: g.amount, date: g.date })))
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

const mapPeople = () => loadMapPeople(admin, orgId, { meterOn: true })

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
  if (textPoints < 3) throw new Error(`The "text" touchpoint is worth ${textPoints} points; the meter needs 3 or more`)

  for (const f of FIXTURES) ids.set(f.key, await insertDonorWithGifts(f))

  // Full meters: the capacity first (the cycle starts then), then two texts that fill it.
  for (const f of FIXTURES.filter((x) => x.full)) {
    const donorId = idOf(f.key)
    const cap = await setMeterCapacity(admin, { orgId, donorId, userId: ownerId, capacity: 2 * textPoints })
    if (!cap.ok) throw new Error(cap.message)
    await touch(donorId, "text", daysAgoIso(4))
    await touch(donorId, "text", daysAgoIso(2))
  }

  // Another organisation with one placed person at C, with a big gift this year, the signed-in user must never see.
  {
    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !org) throw new Error(`organizations: ${error?.message}`)
    otherOrgId = (org as { id: string }).id
    elsewhereId = await insertDonor(
      {
        display_name: ELSEWHERE,
        first_name: "Elsa",
        ...BISMARCK,
        location_lat: CENTRES.C.lat,
        location_lng: CENTRES.C.lng,
        last_donation_date: TODAY,
        last_donation_amount: 9000,
      },
      otherOrgId
    )
    const given = await admin
      .from("donations")
      .insert({ org_id: otherOrgId, donor_id: elsewhereId, amount: 9000, date: TODAY })
    if (given.error) throw new Error(`donations (other org): ${given.error.message}`)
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
  backfillCalls = 0
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  // "Ask Scout" would ask a model: answer with an empty stream. Only the POST; history stays real.
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
      : route.continue()
  )
  // No real address look-ups: the quiet retry and "Try placing them again" get "nothing placed".
  await stubBackfill(page, 0)
})

async function stubBackfill(page: Page, geocoded: number) {
  await page.route(BACKFILL, (route) => {
    backfillCalls++
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ geocoded, failed: 0, total: geocoded, hasMore: false }),
    })
  })
}

/* ───────── Page helpers ───────── */

const mapRoot = (page: Page) => page.getByTestId("donor-map-v2").filter({ visible: true })
const whereInput = (page: Page) => page.getByTestId("trip-where")
const withinSelect = (page: Page) => page.getByTestId("trip-within")
const atLeastSelect = (page: Page) => page.getByTestId("trip-at-least")
const findButton = (page: Page) => page.getByTestId("trip-find")
const stopRow = (page: Page, key: string) => page.getByTestId(`trip-stop-${idOf(key)}`)
const stopName = (page: Page, key: string) => page.getByTestId(`trip-stop-name-${idOf(key)}`)
const stopRows = (page: Page) => page.locator('[data-testid="trip-stops"] > li')
const card = (page: Page) => page.getByTestId("map-card")
const pin = (page: Page, key: string) => page.getByTestId(`map-pin-${idOf(key)}`)
const toggle = (page: Page, which: "list" | "map") =>
  page.getByTestId(`view-toggle-${which}`).filter({ visible: true })
/** Filled (indigo) buttons and links on the map page. */
const filled = (page: Page) => mapRoot(page).locator("button.bg-indigo, a.bg-indigo")

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const DURATION = "(?:\\d+ minutes?|\\d+ hours?(?: \\d+ minutes)?)"
const MILES = "(?:Under a mile|[\\d,]+ miles?)"

/** The summary's driving line, in either of its two forms. */
function drivingPattern(place: string, stops: number): RegExp {
  const timed =
    stops === 1
      ? `About ${DURATION} from ${escapeRe(place)}`
      : `About ${DURATION} of driving from ${escapeRe(place)}, in this order`
  return new RegExp(`^(?:${timed}|In straight-line order\\. Driving times aren't available right now\\.)$`)
}
/** A stop's leg line, in minutes or in miles. */
const legPattern = (place: string) =>
  new RegExp(`(?:${DURATION}|${MILES}) from (?:${escapeRe(place)}|the last stop)`)

async function openMap(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(MAP_URL)
  await expect(mapRoot(page)).toBeVisible()
  // The skeleton carries the same test id; the count shows only once the map has loaded.
  await expect(page.getByTestId("map-count")).toBeVisible()
}

async function openList(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(LIST_URL)
  await expect(page.getByTestId("donors-v2").filter({ visible: true })).toBeVisible()
  await expect(page.getByTestId("donors-count")).toBeVisible()
}

/** Waits for the map to start or to say it cannot. True when the canvas is there. */
async function mapReady(page: Page): Promise<boolean> {
  const canvas = page.getByTestId("map-region").locator("canvas")
  const unavailable = page.getByTestId("map-unavailable")
  await expect(canvas.or(unavailable).first()).toBeVisible({ timeout: 30_000 })
  return (await unavailable.count()) === 0
}

/**
 * Plans a trip from a page with no trip yet (with one on screen, changing a choice plans again).
 * One planned trip.
 */
async function plan(page: Page, centre: CentreKey | "nowhere", opts: { within?: Within; atLeast?: AtLeast } = {}) {
  if (opts.within !== undefined) await withinSelect(page).selectOption(String(opts.within))
  if (opts.atLeast !== undefined) await atLeastSelect(page).selectOption(String(opts.atLeast))
  const typed = centre === "nowhere" ? NOWHERE : centreText(centre)
  const label = centre === "nowhere" ? NOWHERE_LABEL : centreText(centre)
  await whereInput(page).fill(typed)
  await findButton(page).click()
  await expect(page.getByTestId("trip-near")).toHaveText(nearLine(label))
  await expect(findButton(page)).toHaveText("Find people")
}

/** Waits until the stops are exactly these people (compared by name, in any order). */
async function expectStops(page: Page, keys: string[]) {
  const want = keys.map(nameOf).sort()
  await expect(async () => {
    const testIds = await stopRows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") ?? ""))
    const shown = testIds.map((t) => t.replace(/^trip-stop-/, "")).map(keyOfId)
    const names = shown.map((k) => (ids.has(k) ? nameOf(k) : `(not this suite's: ${k})`)).sort()
    expect(names).toEqual(want)
  }).toPass({ timeout: 15_000 })
}

/** Presses Tab (or Shift+Tab) until an element whose test id starts with `prefix` has focus; returns that id. */
async function tabTo(page: Page, prefix: string, backward = false, max = 60): Promise<string> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press(backward ? "Shift+Tab" : "Tab")
    const testId = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "")
    if (testId.startsWith(prefix)) return testId
  }
  throw new Error(`Tab never reached ${prefix}`)
}

async function noSidewaysScroll(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 })
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
      message: `sideways scroll at ${width}px`,
    })
    .toBeLessThanOrEqual(0)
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

/* ───────── 1. The page ───────── */

// Planned trips: 1.
test("the v2 map: one Donors heading, the organisation's count, everyone placed, no sideways scroll", async ({ page }) => {
  await openMap(page)
  await expect(page.locator("h1:visible")).toHaveCount(1)
  await expect(page.locator("h1:visible")).toHaveText("Donors")
  await expect(page.getByTestId("map-count")).toHaveText(peopleCount(await orgDonorCount()))
  const { people } = await mapPeople()
  await expect(page.getByTestId("map-region")).toHaveAttribute("data-placed", String(people.length))

  // With a trip on screen and a person selected.
  await plan(page, "C")
  await stopName(page, "big").click()
  await expect(card(page)).toBeVisible()
  for (const width of WIDTHS) await noSidewaysScroll(page, width)
})

/* ───────── 2. The List / Map switch ───────── */

// Planned trips: 0.
test("the List / Map switch moves between the two, Donors stays the current menu item, no Map item", async ({ page }) => {
  await openList(page)
  await expect(toggle(page, "list")).toHaveAttribute("aria-current", "page")
  await expect(toggle(page, "map")).not.toHaveAttribute("aria-current", "page")
  await expect(main(page).locator('[aria-current="page"]')).toHaveText("Donors")
  await expect(main(page).getByRole("link", { name: "Map", exact: true })).toHaveCount(0)

  await toggle(page, "map").click()
  await expect(page).toHaveURL(/view=donor-map/)
  await expect(page.getByTestId("map-count")).toBeVisible()
  await expect(toggle(page, "map")).toHaveAttribute("aria-current", "page")
  await expect(toggle(page, "list")).not.toHaveAttribute("aria-current", "page")
  await expect(main(page).locator('[aria-current="page"]')).toHaveText("Donors")
  await expect(main(page).getByRole("link", { name: "Map", exact: true })).toHaveCount(0)

  await toggle(page, "list").click()
  await expect(page).toHaveURL(/view=donor-crm/)
  await expect(page.getByTestId("donors-v2").filter({ visible: true })).toBeVisible()
  await expect(toggle(page, "list")).toHaveAttribute("aria-current", "page")
  await expect(main(page).locator('[aria-current="page"]')).toHaveText("Donors")
})

/* ───────── 3. No trip yet ───────── */

// Planned trips: 0.
test("no trip yet: three labelled fields, the defaults, the hint, and Find people the one filled button", async ({ page }) => {
  await openMap(page)
  await expect(page.getByLabel("Where", { exact: true })).toBeVisible()
  await expect(page.getByLabel("Within", { exact: true })).toBeVisible()
  await expect(page.getByLabel("Giving at least", { exact: true })).toBeVisible()
  await expect(page.getByText("A town, a zip code or an address", { exact: true })).toBeVisible()

  await expect(withinSelect(page)).toHaveValue("25")
  await expect(withinSelect(page).locator("option:checked")).toHaveText("25 miles")
  await expect(atLeastSelect(page)).toHaveValue("1000")
  await expect(atLeastSelect(page).locator("option:checked")).toHaveText(atLeastLabel(1000))
  await expect(page.getByTestId("trip-empty")).toHaveText("Type a place to see who is nearby.")

  await expect(page.getByTestId("trip-google")).toHaveCount(0)
  await expect(filled(page)).toHaveCount(1)
  await expect(filled(page)).toHaveAttribute("data-testid", "trip-find")
  await expect(findButton(page)).toHaveText("Find people")
})

/* ───────── 4. A trip at the defaults ───────── */

// Planned trips: 1.
test("a trip at the defaults: the place, the stops, the counts, and the dashed line", async ({ page }) => {
  await openMap(page)
  const ready = await mapReady(page)
  await plan(page, "C")
  const place = centreText("C")
  await expect(page.getByTestId("trip-near")).toHaveText(`Near ${place}`)

  const want = expectedTrip("C", 25, 1000, true)
  await expectStops(page, want.stops)
  for (const key of ["split", "small"]) await expect(stopRow(page, key)).toHaveCount(0)
  await expect(page.getByTestId("trip-people")).toHaveText(peopleLine(want.stops.length))
  await expect(page.getByTestId("trip-driving")).toHaveText(drivingPattern(place, want.stops.length))
  const left = leftOffLine(want.inside - want.stops.length, 25)
  if (left === null) throw new Error("The fixtures should leave people off this trip")
  await expect(page.getByTestId("trip-left-off")).toHaveText(left)
  await expect(page.getByTestId("trip-overflow")).toHaveCount(0)

  // Open in Google Maps is now the one filled button.
  await expect(filled(page)).toHaveCount(1)
  await expect(filled(page)).toHaveAttribute("data-testid", "trip-google")

  if (ready) {
    await expect(page.getByTestId("map-ring-pill")).toHaveText("Dashed line: 25 miles")
    // The map zooms to the circle: the stops (all within 25 miles) are spread out, not one heap
    // as they are when the whole country is in view.
    await expect(async () => {
      const boxes = await page.locator("[data-testid^='map-pin-'][data-stop]").evaluateAll((els) =>
        els.map((e) => {
          const r = e.getBoundingClientRect()
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
        })
      )
      expect(boxes.length).toBe(want.stops.length)
      let widest = 0
      for (const a of boxes) for (const b of boxes) widest = Math.max(widest, Math.hypot(a.x - b.x, a.y - b.y))
      expect(widest).toBeGreaterThan(60)
    }).toPass({ timeout: 10_000 })
  }
})

/* ───────── 5. Within ───────── */

// Planned trips: 3 (one, then each change of Within plans again).
test("Within: 10 miles and 50 miles change the stops without pressing Find people", async ({ page }) => {
  await openMap(page)
  await plan(page, "C")
  await expectStops(page, expectedTrip("C", 25, 1000, true).stops)

  await withinSelect(page).selectOption("10")
  await expectStops(page, expectedTrip("C", 10, 1000, true).stops)

  await withinSelect(page).selectOption("50")
  await expectStops(page, expectedTrip("C", 50, 1000, true).stops)
  await expect(stopRow(page, "beyond")).toHaveCount(0)
})

/* ───────── 6. Giving at least ───────── */

// Planned trips: 4 (Anyone, then three changes).
test("Giving at least: Anyone, Gave this year or last, $500 and $5,000 each give their people", async ({ page }) => {
  await openMap(page)
  await plan(page, "C", { atLeast: "anyone" })
  const anyone = expectedTrip("C", 25, "anyone", true)
  expect(anyone.stops).toContain("none")
  await expectStops(page, anyone.stops)
  await expect(stopRow(page, "none")).toBeVisible()

  await atLeastSelect(page).selectOption("recent")
  await expectStops(page, expectedTrip("C", 25, "recent", true).stops)
  for (const key of ["old", "none"]) await expect(stopRow(page, key)).toHaveCount(0)

  await atLeastSelect(page).selectOption("500")
  await expectStops(page, expectedTrip("C", 25, 500, true).stops)
  await expect(stopRow(page, "split")).toBeVisible()

  await atLeastSelect(page).selectOption("5000")
  await expectStops(page, expectedTrip("C", 25, 5000, true).stops)
})

/* ───────── 7. More than ten ───────── */

// Planned trips: 1.
test("more than ten match: ten stops, the overflow sentence, and the full meter among them", async ({ page }) => {
  await openMap(page)
  await plan(page, "B", { within: 10, atLeast: "recent" })
  const want = expectedTrip("B", 10, "recent", true)
  expect(want.matched).toBeGreaterThan(MAX_STOPS)
  // The full meter gave the least of everyone here, and is still on the trip.
  expect(want.stops).toContain("ready")
  await expectStops(page, want.stops)
  await expect(stopRows(page)).toHaveCount(MAX_STOPS)
  await expect(page.getByTestId("trip-overflow")).toHaveText(
    overflowLine({ matched: want.matched, stops: MAX_STOPS, meterOn: true }) ?? ""
  )
  await expect(stopRow(page, "ready")).toContainText(meterText({ fill: 2 * textPoints, capacity: 2 * textPoints }))
})

/* ───────── 8. Nobody matches ───────── */

// Planned trips: 1.
test("nobody matches: the two sentences and no Google Maps link", async ({ page }) => {
  await openMap(page)
  await plan(page, "nowhere")
  const none = page.getByTestId("trip-none")
  await expect(none).toContainText(noMatchLine({ place: placeShortName(NOWHERE_LABEL), within: 25, atLeast: 1000 }))
  await expect(none).toContainText("Try a wider distance or a lower amount.")
  await expect(page.getByTestId("trip-google")).toHaveCount(0)
  await expect(stopRows(page)).toHaveCount(0)
})

/* ───────── 9. The stop list ───────── */

// Planned trips: 1.
test("the stop list: name, town, last gift, meter and leg for a stop; numbered 1 to n with no gaps", async ({ page }) => {
  await openMap(page)
  await plan(page, "C")
  const want = expectedTrip("C", 25, 1000, true)
  await expectStops(page, want.stops)

  const bea = fx("big")
  const last = lastOf(bea.gifts)
  if (!last) throw new Error("Bea has a gift")
  const row = stopRow(page, "big")
  await expect(row).toContainText(bea.name)
  await expect(row).toContainText("Bismarck, ND")
  await expect(row).toContainText(lastGiftCell(last.amount, last.date, TODAY))
  await expect(row).toContainText("Nothing logged yet")
  await expect(row).toContainText(legPattern(centreText("C")))

  const orders = await stopRows(page).evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-order"))))
  expect([...orders].sort((a, b) => a - b)).toEqual(Array.from({ length: want.stops.length }, (_, i) => i + 1))
})

/* ───────── 10. Selecting ───────── */

// Planned trips: 1.
test("selecting a stop shows its card; pressing again or Close clears it; its pin selects the same person", async ({ page }) => {
  await openMap(page)
  const ready = await mapReady(page)
  await plan(page, "C")
  await expectStops(page, expectedTrip("C", 25, 1000, true).stops)

  const bea = fx("big")
  const last = lastOf(bea.gifts)
  if (!last) throw new Error("Bea has a gift")
  const order = await stopRow(page, "big").getAttribute("data-order")
  await stopName(page, "big").click()
  await expect(card(page).getByTestId("map-card-name")).toHaveText(bea.name)
  await expect(card(page).getByTestId("map-card-line")).toContainText(`Stop ${order}`)
  await expect(card(page).getByTestId("map-card-given")).toHaveText(money(totalsOf(bea).thisYear / 100))
  await expect(card(page).getByTestId("map-card-last-gift")).toHaveText(lastGiftCell(last.amount, last.date, TODAY))
  await expect(stopName(page, "big")).toHaveAttribute("aria-pressed", "true")

  await stopName(page, "big").click()
  await expect(card(page)).toHaveCount(0)
  await expect(stopName(page, "big")).toHaveAttribute("aria-pressed", "false")

  await stopName(page, "big").click()
  await expect(card(page)).toBeVisible()
  await card(page).getByTestId("map-card-close").click()
  await expect(card(page)).toHaveCount(0)

  if (!ready) return
  // The pin: by keyboard, so a neighbouring pin drawn over it cannot take the press.
  const leo = fx("lastYear")
  const leoOrder = Number(await stopRow(page, "lastYear").getAttribute("data-order"))
  await expect(pin(page, "lastYear")).toHaveAttribute(
    "aria-label",
    pinLabel({ name: leo.name, town: townOfFixture(leo), order: leoOrder, tripPlanned: true, ready: false })
  )
  await pin(page, "lastYear").focus()
  await page.keyboard.press("Enter")
  await expect(card(page).getByTestId("map-card-name")).toHaveText(leo.name)
  await expect(stopName(page, "lastYear")).toHaveAttribute("aria-pressed", "true")
  await expect(pin(page, "lastYear")).toHaveAttribute("aria-pressed", "true")
})

/* ───────── 11. Reasons ───────── */

// Planned trips: 1 (0 when the map cannot start here).
test("a ready person left off for giving under the amount says why on the card", async ({ page }) => {
  await openMap(page)
  const ready = await mapReady(page)
  test.skip(!ready, "the map cannot start here")

  await plan(page, "B", { within: 10, atLeast: 5000 })
  await expect(page.getByTestId("trip-none")).toBeVisible()
  const rhea = fx("ready")
  await expect(pin(page, "ready")).toHaveAttribute("data-ready", "true")
  await expect(pin(page, "ready")).toHaveAttribute(
    "aria-label",
    pinLabel({ name: rhea.name, town: townOfFixture(rhea), order: null, tripPlanned: true, ready: true })
  )
  await pin(page, "ready").focus()
  await page.keyboard.press("Enter")
  await expect(card(page).getByTestId("map-card-name")).toHaveText(rhea.name)
  await expect(card(page).getByTestId("map-card-line")).toHaveText(
    `Linton, ND · Not on this trip: ${reasonWords("under", { atLeast: 5000, within: 10 })}`
  )
  await expect(card(page).getByTestId("map-card-line")).toContainText("Not on this trip: gives under $5,000")
})

/* ───────── 12. Scout's line ───────── */

// Planned trips: 1.
test("Scout's line on the card is the donors list preview's line for the same person", async ({ page }) => {
  await openMap(page)
  await plan(page, "C")
  await stopName(page, "big").click()
  const onMap = card(page).getByTestId("map-card-scout")
  await expect(onMap).not.toHaveText("")
  const sentence = (await onMap.textContent()) ?? ""
  expect(sentence.trim()).not.toBe("")

  await openList(page, LIST_BESIDE)
  await page.getByTestId("showme-input").fill(nameOf("big"))
  const nameButton = page.getByRole("button", { name: nameOf("big"), exact: true })
  const row = page.getByTestId("donor-row").filter({ has: nameButton })
  await row.getByTestId("row-name").click()
  const preview = page.getByTestId("donor-preview")
  await expect(preview.getByTestId("preview-name")).toHaveText(nameOf("big"))
  await expect(preview.getByTestId("preview-scout")).toHaveText(sentence)
})

/* ───────── 13. The Google Maps link ───────── */

// Planned trips: 1.
test("Open in Google Maps: a new tab, the typed start, the stops' positions only, and Copy link", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  await openMap(page)
  await plan(page, "C")
  const want = expectedTrip("C", 25, 1000, true)
  await expectStops(page, want.stops)

  const link = page.getByTestId("trip-google")
  await expect(link).toHaveAttribute("target", "_blank")
  const href = (await link.getAttribute("href")) ?? ""
  expect(href.startsWith("https://www.google.com/maps/dir/?api=1")).toBe(true)
  const url = new URL(href)
  expect(url.searchParams.get("origin")).toBe(`${CENTRES.C.lat},${CENTRES.C.lng}`)

  const { people } = await mapPeople()
  const point = (p: LatLng) => `${Number(p.lat.toFixed(6))},${Number(p.lng.toFixed(6))}`
  const expected = want.stops.map((key) => {
    const p = people.find((x) => x.id === idOf(key))
    if (!p) throw new Error(`${key} is not on the map`)
    return point(p)
  })
  const waypoints = url.searchParams.get("waypoints")
  const shown = [url.searchParams.get("destination") ?? "", ...(waypoints ? waypoints.split("|") : [])]
  expect([...shown].sort()).toEqual([...expected].sort())

  // No name in the link.
  const decoded = decodeURIComponent(href).toLowerCase()
  expect(decoded).not.toContain(PREFIX.toLowerCase())
  for (const key of want.stops) {
    for (const word of nameOf(key).split(" ").slice(1)) expect(decoded).not.toContain(word.toLowerCase())
  }

  await page.getByTestId("trip-copy").click()
  await expect(page.getByText("Link copied", { exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(href)
})

/* ───────── 14. Not on the map ───────── */

// Planned trips: 0.
test("not on the map: the real counts once the quiet retry ends; Try placing them again places one", async ({ page }) => {
  const before = await mapPeople()
  const beforeLine = notOnMapLine(before.notOnMap, false)
  if (beforeLine === null) throw new Error("Una and Nia should be off the map")

  await openMap(page)
  // A fresh browser session: the quiet retry asks the (stubbed) route once.
  await expect.poll(() => backfillCalls).toBeGreaterThanOrEqual(1)
  const line = page.getByTestId("not-on-map").locator("p").first()
  await expect(line).toHaveText(beforeLine)

  // The look-up "places" Una: put her on the map ourselves, far from every trip, and answer 1.
  const una = idOf("una")
  const at = { lat: round6(CENTRES.C.lat + 80 / MILES_PER_DEGREE), lng: CENTRES.C.lng }
  try {
    const { error } = await admin.from("donors").update({ location_lat: at.lat, location_lng: at.lng }).eq("id", una)
    if (error) throw new Error(error.message)
    await page.unroute(BACKFILL)
    await stubBackfill(page, 1)

    await page.getByTestId("not-on-map-retry").click()
    await expect(page.getByTestId("not-on-map-result")).toHaveText(retryResultLine(1))
    await expect(page.getByTestId("not-on-map-retry")).toHaveCount(0)
    const after = await mapPeople()
    expect(after.notOnMap.unplaced).toBe(before.notOnMap.unplaced - 1)
    const afterLine = notOnMapLine(after.notOnMap, false)
    if (afterLine === null) throw new Error("Nia should still be off the map")
    await expect(line).toHaveText(afterLine)
  } finally {
    await admin.from("donors").update({ location_lat: null, location_lng: null }).eq("id", una)
  }
})

/* ───────── 15. Remembered trip ───────── */

// Planned trips: 2 (the trip, then the same trip again on return).
test("Open profile then Back: the fields are restored and the same trip is on screen again", async ({ page }) => {
  await openMap(page)
  await plan(page, "C", { within: 50 })
  const want = expectedTrip("C", 50, 1000, true)
  await expectStops(page, want.stops)

  await stopName(page, "big").click()
  await card(page).getByTestId("map-card-open").click()
  await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${idOf("big")}\\?from=map$`))
  await expect(page.getByTestId("profile-v2")).toBeVisible()
  // See the Show me Back test: a profile server action finishing after Back puts the profile back.
  await actionsSettled(page)

  await page.goBack()
  await expect(page.getByTestId("map-count")).toBeVisible()
  await expect(whereInput(page)).toHaveValue(centreText("C"))
  await expect(withinSelect(page)).toHaveValue("50")
  await expect(atLeastSelect(page)).toHaveValue("1000")
  await expect(page.getByTestId("trip-near")).toHaveText(nearLine(centreText("C")))
  await expectStops(page, want.stops)
})

// Planned trips: 1.
test("a fresh visit opens on everyone: the remembered place is filled in but no trip is planned", async ({ page }) => {
  await openMap(page)
  await plan(page, "C", { within: 50 })
  await expect(stopRows(page)).not.toHaveCount(0)

  // Not the way Back from a profile: a visit of its own.
  await page.goto(MAP_URL)
  await expect(page.getByTestId("map-count")).toBeVisible()
  await expect(whereInput(page)).toHaveValue(centreText("C"))
  await expect(withinSelect(page)).toHaveValue("50")
  await expect(page.getByTestId("trip-near")).toHaveCount(0)
  await expect(stopRows(page)).toHaveCount(0)
  await expect(page.getByTestId("map-ring-pill")).toHaveCount(0)
  await expect(page.locator("[data-testid^='map-pin-'][data-stop]")).toHaveCount(0)
})

/* ───────── 16. Add a person ───────── */

// Planned trips: 0.
test("Add a person opens the same window as the list, and Cancel closes it without saving", async ({ page }) => {
  const before = await orgDonorCount()
  await openMap(page)
  await page.getByTestId("map-add-person").click()
  const dialog = page.getByRole("dialog", { name: "Add a person" })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId("add-person-submit")).toBeVisible()
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(await orgDonorCount()).toBe(before)
})

/* ───────── 17. Keyboard ───────── */

// Planned trips: 1.
test("keyboard only: type a place and Enter plans; Tab to a stop and Enter selects; Close by keyboard", async ({ page }) => {
  await openMap(page)
  await whereInput(page).focus()
  await page.keyboard.type(centreText("C"))
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("trip-near")).toHaveText(nearLine(centreText("C")))
  await expectStops(page, expectedTrip("C", 25, 1000, true).stops)

  await whereInput(page).focus()
  const stopTestId = await tabTo(page, "trip-stop-name-")
  const stop = page.getByTestId(stopTestId)
  await page.keyboard.press("Enter")
  await expect(stop).toHaveAttribute("aria-pressed", "true")
  await expect(card(page)).toBeVisible()
  await expect(card(page).getByTestId("map-card-name")).toHaveText((await stop.textContent()) ?? "")

  await tabTo(page, "map-card-close", true)
  await page.keyboard.press("Enter")
  await expect(card(page)).toHaveCount(0)
})

/* ───────── 18. Meter off ───────── */

// Planned trips: 1.
test("with the meter switched off: no meter in the stops, no Ready pins, the largest-gifts overflow", async ({ page }) => {
  await withFeatureOff("touchpoint_meter", async () => {
    await openMap(page)
    await plan(page, "B", { within: 10, atLeast: "recent" })
    const want = expectedTrip("B", 10, "recent", false)
    expect(want.stops).not.toContain("ready")
    await expectStops(page, want.stops)
    await expect(page.getByTestId("trip-overflow")).toHaveText(
      overflowLine({ matched: want.matched, stops: MAX_STOPS, meterOn: false }) ?? ""
    )
    const stops = page.getByTestId("trip-stops")
    await expect(stops).not.toContainText("Nothing logged yet")
    await expect(stops).not.toContainText("Ready")
    await expect(stops).not.toContainText(/\d+ of \d+/)
    await expect(page.locator("[data-ready]")).toHaveCount(0)
  })
})

/* ───────── 19. Organisation scoping ───────── */

// Planned trips: 1.
test("another organisation's person never shows: not counted, not placed, not on a trip, not in the page", async ({ page }) => {
  await openMap(page)
  await expect(page.getByTestId("map-count")).toHaveText(peopleCount(await orgDonorCount()))
  const { people } = await mapPeople()
  expect(people.some((p) => p.id === elsewhereId)).toBe(false)
  await expect(page.getByTestId("map-region")).toHaveAttribute("data-placed", String(people.length))

  await plan(page, "C", { within: 50, atLeast: "anyone" })
  await expectStops(page, expectedTrip("C", 50, "anyone", true).stops)
  await expect(page.getByTestId(`trip-stop-${elsewhereId}`)).toHaveCount(0)
  await expect(page.getByTestId(`map-pin-${elsewhereId}`)).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText(ELSEWHERE)
  await expect(page.locator("body")).not.toContainText("Elsa")
  const href = (await page.getByTestId("trip-google").getAttribute("href")) ?? ""
  expect(href).not.toContain(`${CENTRES.C.lat},${CENTRES.C.lng}|`)
  expect(new URL(href).searchParams.get("destination")).not.toBe(`${CENTRES.C.lat},${CENTRES.C.lng}`)
})

/* ───────── 20. The old address ───────── */

// Planned trips: 0.
test("/dashboard/routes lands on the map", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/dashboard/routes")
  await expect(page).toHaveURL(/\/dashboard\?view=donor-map/)
  await expect(mapRoot(page)).toBeVisible()
  await expect(page.getByTestId("map-count")).toBeVisible()
})

/* ───────── 21. Switch off ───────── */

// Planned trips: 0.
test("with experience_v2 switched off the old map, list and route planner are back", async ({ page }) => {
  await withFeatureOff("experience_v2", async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(MAP_URL)
    await expect(page.getByText("Find donor on map…", { exact: true })).toBeVisible()
    await expect(page.getByTestId("donor-map-v2")).toHaveCount(0)

    await page.goto(LIST_URL)
    await expect(page.getByRole("columnheader", { name: "Lifetime Amount" })).toBeVisible()
    await expect(page.getByTestId("view-toggle")).toHaveCount(0)

    await page.goto("/dashboard/routes")
    await expect(page).toHaveURL(/\/dashboard\/routes$/)
    await expect(page.getByText("Plan Your Trip", { exact: true })).toBeVisible()
    await expect(page.getByLabel("Starting City or Zip")).toBeVisible()
  })
})

/* ───────── 22. Giving bands ───────── */

const bandCounts = (page: Page) =>
  Promise.all(
    [0, 1, 2, 3].map(async (i) => Number(await page.getByTestId(`map-legend-band-${i}`).getAttribute("data-count")))
  )

// Planned trips: 0.
test("the legend: four bands that add up to everyone placed; changed bands apply, survive a reload and reset", async ({
  page,
}) => {
  await openMap(page)
  test.skip(!(await mapReady(page)), "the legend sits on the map, which needs a Mapbox key")
  const placed = Number(await page.getByTestId("map-region").getAttribute("data-placed"))
  await expect(page.getByTestId("map-legend-toggle")).toHaveAttribute("aria-expanded", "false")
  await page.getByTestId("map-legend-toggle").click()
  await expect(page.getByTestId("map-legend-toggle")).toHaveAttribute("aria-expanded", "true")
  await expect(page.getByTestId("map-legend-band-0")).toContainText("Under $500")
  await expect(page.getByTestId("map-legend-band-3")).toContainText("$20,000 and up")
  const before = await bandCounts(page)
  expect(before.reduce((a, b) => a + b, 0)).toBe(placed)
  await expect(page.getByTestId("map-legend-summary")).toHaveText(/^Dots are coloured and sized by lifetime giving: /)

  // Lowering where the second band starts moves people up out of the first.
  await page.getByTestId("map-legend-edit").click()
  await page.getByTestId("map-bands-field-0").fill("1")
  await expect(page.getByTestId("map-legend-band-0")).toContainText("Under $1")
  const after = await bandCounts(page)
  expect(after.reduce((a, b) => a + b, 0)).toBe(placed)
  expect(after[0]).toBeLessThanOrEqual(before[0])
  expect(after[1]).toBeGreaterThanOrEqual(before[1])

  // Out of order: the message is on the field being typed in, and nothing changes.
  await page.getByTestId("map-bands-field-0").fill("6000")
  await expect(page.getByRole("alert").filter({ hasText: "Must be less than $5,000." })).toBeVisible()
  await expect(page.getByTestId("map-legend-band-0")).toContainText("Under $1")
  await page.getByTestId("map-bands-done").click()

  // Kept for this user in this browser.
  await page.reload()
  await expect(page.getByTestId("map-count")).toBeVisible()
  await mapReady(page)
  await page.getByTestId("map-legend-toggle").click()
  await expect(page.getByTestId("map-legend-band-0")).toContainText("Under $1")

  await page.getByTestId("map-legend-edit").click()
  await page.getByTestId("map-bands-reset").click()
  await expect(page.getByTestId("map-legend-band-0")).toContainText("Under $500")
  expect(await bandCounts(page)).toEqual(before)
})

// Planned trips: 0.
test("at every width the legend starts folded to its title and opens when pressed", async ({ page }) => {
  for (const width of [375, 1440]) {
    await openMap(page, width)
    test.skip(!(await mapReady(page)), "the legend sits on the map, which needs a Mapbox key")
    const toggle = page.getByTestId("map-legend-toggle")
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await expect(page.getByTestId("map-legend-band-0")).toBeHidden()
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
    await expect(page.getByTestId("map-legend-band-0")).toBeVisible()
  }
})

/* ───────── 23. The panel beside the map ───────── */

// Planned trips: 1.
test("from 1024px the trip panel is as tall as the map and its stops scroll inside it, so the page does not", async ({
  page,
}) => {
  await openMap(page)
  await plan(page, "B", { within: 10, atLeast: "recent" })
  await expect(stopRows(page)).toHaveCount(MAX_STOPS)
  const box = await page.evaluate(() => {
    // The panel's box (with its tabs) sits beside the map; the open tab's content is what scrolls.
    const panel = document.querySelector('[data-testid="map-panel"]') as HTMLElement
    const content = document.querySelector('[data-testid="map-panel-content-trip"]') as HTMLElement
    const map = document.querySelector('[data-testid="map-box"]') as HTMLElement
    const p = panel.getBoundingClientRect()
    const m = map.getBoundingClientRect()
    return {
      panelTop: p.top,
      mapTop: m.top,
      panelScrolls: content.scrollHeight > content.clientHeight,
      pageScroll: document.scrollingElement!.scrollHeight - window.innerHeight,
      mapBottom: m.bottom,
    }
  })
  expect(Math.abs(box.panelTop - box.mapTop)).toBeLessThan(2)
  expect(box.panelScrolls).toBe(true)
  // The whole map is in the window, and the page has (almost) nothing to scroll.
  expect(box.mapBottom).toBeLessThanOrEqual(900)
  expect(box.pageScroll).toBeLessThan(120)
})

/* ───────── 24. Show me ───────── */

const tab = (page: Page, which: "show" | "trip") => page.getByTestId(`map-panel-tab-${which}`)
const showQ = (page: Page) => page.getByTestId("show-me-q")
const showCount = (page: Page) => page.getByTestId("show-me-count")
const showRows = (page: Page) => page.locator('[data-testid="show-me-list"] > li')
const showRow = (page: Page, key: string) => page.getByTestId(`show-me-row-${idOf(key)}`)
const showName = (page: Page, key: string) => page.getByTestId(`show-me-name-${idOf(key)}`)
const filtersButton = (page: Page) => page.getByTestId("show-me-filters")
/** This suite's placed people: ten around C and thirteen around B. */
const ZZ8_PLACED = FIXTURES.filter((f) => f.centre !== null).length

async function openShowMe(page: Page, width = 1440) {
  await openMap(page, width)
  await tab(page, "show").click()
  await expect(page.getByTestId("show-me-panel")).toBeVisible()
}

async function openFilters(page: Page) {
  if ((await filtersButton(page).getAttribute("aria-expanded")) !== "true") await filtersButton(page).click()
  await expect(filtersButton(page)).toHaveAttribute("aria-expanded", "true")
}

/** The number at the start of the count line. */
async function shownNumber(page: Page): Promise<number> {
  const text = (await showCount(page).textContent()) ?? ""
  const m = /^([\d,]+)/.exec(text)
  if (!m) throw new Error(`No number in "${text}"`)
  return Number(m[1].replace(/,/g, ""))
}

/**
 * The count line, the legend's four counts and the dots drawn on the map all come from one list:
 * with no trip and nobody selected, dots on the layer plus Ready pins are exactly the people kept.
 */
async function expectAgreement(page: Page, ready: boolean) {
  await expect(async () => {
    const n = await shownNumber(page)
    const region = page.getByTestId("map-region")
    const drawn =
      Number(await region.getAttribute("data-on-layer")) + Number(await region.getAttribute("data-ready-pins"))
    expect(drawn).toBe(n)
    if (ready) expect((await bandCounts(page)).reduce((a, b) => a + b, 0)).toBe(n)
    if (n > 0) expect(await showRows(page).count()).toBe(Math.min(n, 50))
  }).toPass({ timeout: 10_000 })
}

/** Waits until no POST (server action) has been in flight for a full second. */
async function actionsSettled(page: Page) {
  let pending = 0
  let quietSince = Date.now()
  const start = (r: { method(): string }) => {
    if (r.method() === "POST") pending++
  }
  const end = (r: { method(): string }) => {
    if (r.method() !== "POST") return
    // One that started before listening ends without having been counted: never below zero.
    pending = Math.max(0, pending - 1)
    quietSince = Date.now()
  }
  page.on("request", start)
  page.on("requestfinished", end)
  page.on("requestfailed", end)
  try {
    await expect.poll(() => pending === 0 && Date.now() - quietSince >= 1_000, { timeout: 20_000 }).toBe(true)
  } finally {
    page.off("request", start)
    page.off("requestfinished", end)
    page.off("requestfailed", end)
  }
}

/** Every row on screen contains the text. */
async function everyRowSays(page: Page, text: string) {
  const texts = await showRows(page).allTextContents()
  expect(texts.length).toBeGreaterThan(0)
  for (const t of texts) expect(t).toContain(text)
}

// Planned trips: 1.
test("the panel has two tabs: Plan a trip opens first, arrow keys move between them, a trip stays while Show me is open", async ({
  page,
}) => {
  await openMap(page)
  const list = page.getByRole("tablist", { name: "Map tools" })
  await expect(list).toBeVisible()
  await expect(list.getByRole("tab")).toHaveText(["Show me", "Plan a trip"])
  await expect(tab(page, "trip")).toHaveAttribute("aria-selected", "true")
  await expect(tab(page, "show")).toHaveAttribute("aria-selected", "false")
  await expect(page.getByRole("tabpanel", { name: "Plan a trip" })).toBeVisible()
  await expect(page.getByTestId("show-me-panel")).toBeHidden()

  await tab(page, "trip").focus()
  await page.keyboard.press("ArrowLeft")
  await expect(tab(page, "show")).toBeFocused()
  await expect(tab(page, "show")).toHaveAttribute("aria-selected", "true")
  await expect(page.getByRole("tabpanel", { name: "Show me" })).toBeVisible()
  await expect(whereInput(page)).toBeHidden()
  await page.keyboard.press("ArrowRight")
  await expect(tab(page, "trip")).toHaveAttribute("aria-selected", "true")

  await plan(page, "C", { within: 50 })
  const want = expectedTrip("C", 50, 1000, true)
  await tab(page, "show").click()
  await expect(page.getByTestId("show-me-trip-note")).toHaveText(
    "The trip's numbered stops stay on the map whatever is chosen here."
  )
  await tab(page, "trip").click()
  await expect(whereInput(page)).toHaveValue(centreText("C"))
  await expectStops(page, want.stops)
})

// Planned trips: 0.
test("Show me: a name finds the person; picking them selects them, opens their card and brings their pin into view", async ({
  page,
}) => {
  await openShowMe(page)
  const placed = Number(await page.getByTestId("map-region").getAttribute("data-placed"))
  await expect(showCount(page)).toHaveText(showMeCountLine(placed, placed, false))
  await expect(filtersButton(page)).toHaveAttribute("aria-expanded", "false")
  await expect(filtersButton(page)).toHaveText("Filters")

  await showQ(page).fill(`${PREFIX} Bea`)
  await expect(showCount(page)).toHaveText(showMeCountLine(1, placed, true))
  await expect(showRows(page)).toHaveCount(1)
  await expect(showRow(page, "big")).toContainText(nameOf("big"))
  await expect(showRow(page, "big")).toContainText("Bismarck, ND")

  await showName(page, "big").click()
  await expect(showName(page, "big")).toHaveAttribute("aria-pressed", "true")
  await expect(card(page)).toBeVisible()
  await expect(card(page).getByTestId("map-card-name")).toHaveText(nameOf("big"))
  if (await mapReady(page)) {
    // The map moves to the person: their pin ends up inside the map's box.
    await expect(async () => {
      const p = await pin(page, "big").boundingBox()
      const m = await page.getByTestId("map-box").boundingBox()
      expect(p && m).toBeTruthy()
      expect(p!.x).toBeGreaterThanOrEqual(m!.x)
      expect(p!.x + p!.width).toBeLessThanOrEqual(m!.x + m!.width)
      expect(p!.y).toBeGreaterThanOrEqual(m!.y)
      expect(p!.y + p!.height).toBeLessThanOrEqual(m!.y + m!.height)
    }).toPass({ timeout: 15_000 })
    await expect(pin(page, "big")).toHaveAttribute("data-selected", "true")
  }

  // Pressing the selected name again clears the selection.
  await showName(page, "big").click()
  await expect(showName(page, "big")).toHaveAttribute("aria-pressed", "false")
  await expect(card(page)).toHaveCount(0)

  // A town finds everyone placed there.
  await showQ(page).fill("Linton")
  const linton = FIXTURES.filter((f) => f.centre === "B").length
  await expect(showCount(page)).toHaveText(showMeCountLine(linton, placed, true))
  await everyRowSays(page, "Linton, ND")
})

// Planned trips: 0.
test("Show me filters: each narrows, and the count line, the legend and the dots on the map always agree", async ({
  page,
}) => {
  await openShowMe(page)
  const ready = await mapReady(page)
  const placed = Number(await page.getByTestId("map-region").getAttribute("data-placed"))
  await expectAgreement(page, ready)

  await showQ(page).fill(PREFIX)
  await expect(showCount(page)).toHaveText(showMeCountLine(ZZ8_PLACED, placed, true))
  await expectAgreement(page, ready)

  // Where they stand: no gift ever, and nothing for over two years.
  await openFilters(page)
  await page.getByTestId("show-me-stand-none").click()
  await expect(page.getByTestId("show-me-stand-none")).toHaveAttribute("aria-pressed", "true")
  await expect(filtersButton(page)).toHaveText("Filters · 1")
  await expect(showRow(page, "none")).toBeVisible()
  await expect(showRow(page, "big")).toHaveCount(0)
  await everyRowSays(page, "No gifts yet")
  await expectAgreement(page, ready)
  // Two choices in one filter add together.
  await page.getByTestId("show-me-stand-quiet").click()
  await expect(showRow(page, "none")).toBeVisible()
  await expect(showRow(page, "old")).toBeVisible()
  await expectAgreement(page, ready)
  await page.getByTestId("show-me-stand-none").click()
  await page.getByTestId("show-me-stand-quiet").click()
  await expect(filtersButton(page)).toHaveText("Filters")

  // Looks after them: nobody here is looked after, and the signed-in owner looks after none of them.
  await page.getByTestId("show-me-owner").selectOption({ label: "No one" })
  await expect(showCount(page)).toHaveText(showMeCountLine(ZZ8_PLACED, placed, true))
  await page.getByTestId("show-me-owner").selectOption({ label: "You" })
  await expect(showCount(page)).toHaveText(showMeCountLine(0, placed, true))
  await expect(page.getByTestId("show-me-none")).toContainText("No one on the map matches.")
  await expect(page.getByTestId("show-me-none")).toContainText("Try fewer filters.")
  await expect(page.getByTestId("show-me-list")).toHaveCount(0)
  await expect(page.getByTestId("show-me-fit")).toHaveCount(0)
  await expectAgreement(page, ready)
  await page.getByTestId("show-me-owner").selectOption({ label: "Anyone" })

  // Ready to ask: the one full meter.
  await page.getByTestId("show-me-ready").click()
  await expect(showCount(page)).toHaveText(showMeCountLine(1, placed, true))
  await expect(showRow(page, "ready")).toBeVisible()
  await expectAgreement(page, ready)
  await page.getByTestId("show-me-ready").click()

  // Lifetime giving, with the words cleared: every row is in the band chosen.
  await showQ(page).fill("")
  await page.getByTestId("show-me-band-0").click()
  const inBand = await shownNumber(page)
  expect(inBand).toBeGreaterThan(0)
  expect(inBand).toBeLessThanOrEqual(placed)
  for (const band of await showRows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-band"))))
    expect(band).toBe("0")
  await expectAgreement(page, ready)

  // Clear puts everyone back.
  await page.getByTestId("show-me-clear").click()
  await expect(showCount(page)).toHaveText(showMeCountLine(placed, placed, false))
  await expect(showQ(page)).toHaveValue("")
  await expect(filtersButton(page)).toHaveText("Filters")
  await expect(page.getByTestId("show-me-clear")).toHaveCount(0)
  await expectAgreement(page, ready)
})

// Planned trips: 1.
test("Show me and a trip are separate: the trip's stops stay on the map whatever Show me keeps", async ({ page }) => {
  await openMap(page)
  const ready = await mapReady(page)
  await plan(page, "C", { within: 50 })
  const want = expectedTrip("C", 50, 1000, true)
  await expectStops(page, want.stops)

  await tab(page, "show").click()
  // Only the people around B: none of the trip's stops.
  await showQ(page).fill("Linton")
  await expect(showRow(page, "big")).toHaveCount(0)
  await expect(page.getByTestId("show-me-trip-note")).toBeVisible()
  if (ready) await expect(page.locator("[data-testid^='map-pin-'][data-stop]")).toHaveCount(want.stops.length)

  await tab(page, "trip").click()
  await expectStops(page, want.stops)
})

// Planned trips: 0 (Open profile with no trip on screen: Back restores the panel and plans nothing).
test("Show me: Open profile then Back brings the tab and its words back; a fresh visit opens on Plan a trip", async ({
  page,
}) => {
  await openShowMe(page)
  await showQ(page).fill(`${PREFIX} Bea`)
  await showName(page, "big").click()
  await card(page).getByTestId("map-card-open").click()
  await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${idOf("big")}\\?from=map$`))
  await expect(page.getByTestId("profile-v2")).toBeVisible()
  // The profile loads its sections with server actions. One still running when Back is pressed finishes
  // afterwards and puts the profile back (seen in traces: map, then the profile again). Wait for them.
  await actionsSettled(page)

  await page.goBack()
  await expect(page.getByTestId("map-count")).toBeVisible()
  await expect(tab(page, "show")).toHaveAttribute("aria-selected", "true")
  await expect(showQ(page)).toHaveValue(`${PREFIX} Bea`)
  await expect(showRows(page)).toHaveCount(1)

  await page.goto(MAP_URL)
  await expect(page.getByTestId("map-count")).toBeVisible()
  await expect(tab(page, "trip")).toHaveAttribute("aria-selected", "true")
  await tab(page, "show").click()
  await expect(showQ(page)).toHaveValue("")
})

// Planned trips: 0.
test("Show me on a phone: no sideways scroll, and picking a person scrolls the map into view with their card", async ({
  page,
}) => {
  await openShowMe(page, 375)
  await showQ(page).fill(PREFIX)
  await openFilters(page)
  await noSidewaysScroll(page, 375)
  // Every control in the tab is at least 44px tall.
  const short = await page
    .getByTestId("show-me-panel")
    .locator("button:visible, input:visible, select:visible")
    .evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.outerHTML.slice(0, 80)))
  expect(short).toEqual([])

  await showName(page, "big").click()
  await expect(card(page)).toBeVisible()
  await expect(async () => {
    const m = await page.getByTestId("map-box").boundingBox()
    expect(m).toBeTruthy()
    expect(m!.y).toBeGreaterThanOrEqual(-2)
    expect(m!.y).toBeLessThan(200)
  }).toPass({ timeout: 10_000 })
})

/* ───────── 25. Screenshots for a human to look at (not assertions) ───────── */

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

/** One planned trip, a stop selected, then a screenshot at each width. */
async function shotTrip(page: Page, theme: "light" | "dark") {
  await openMap(page)
  await mapReady(page)
  await plan(page, "C", { within: 50 })
  await stopName(page, "big").click()
  for (const width of [1440, 1024, 768, 375]) {
    await page.setViewportSize({ width, height: 900 })
    const shown: Locator = card(page)
    await expect(shown).toBeVisible()
    await page.waitForLoadState("networkidle")
    await growToContent(page, width)
    await reviewShot(page, `donor-map-${theme}-${width}`, true)
  }
}

/* ───────── 17. Notes on the card, and the way back ───────── */

const noteBox = (page: Page) => card(page).getByTestId("map-card-note-text")
const MAP_SPOT_KEY = "vantage:v2:donor-map-spot"

/** The spot the map wrote when Open profile was pressed (still in the tab's storage on the profile). */
async function savedSpot(page: Page): Promise<{ lng: number; lat: number; zoom: number; selectedId: string | null }> {
  const raw = await page.evaluate((key) => window.sessionStorage.getItem(key), MAP_SPOT_KEY)
  expect(raw, "Open profile should remember where the map was").not.toBeNull()
  return JSON.parse(raw as string)
}

/** Picks a person by name in Show me, which takes the map in close and opens their card. */
async function pickByName(page: Page, key: string) {
  await showQ(page).fill(nameOf(key))
  await showName(page, key).click()
  await expect(card(page).getByTestId("map-card-name")).toHaveText(nameOf(key))
}

// Planned trips: 0.
test("a note can be written on the map card: saved, shown on the card, and the map stays put", async ({ page }) => {
  await openShowMe(page)
  await pickByName(page, "big")
  await expect(card(page).getByTestId("map-card-note-none")).toHaveText("Nothing saved yet.")

  // Saving an empty box says what to do and saves nothing.
  await card(page).getByTestId("map-card-note-save").click()
  await expect(card(page).getByRole("alert")).toHaveText("Write the note first.")

  // A half-typed note is kept while another person's card is looked at, and when the card is closed.
  await noteBox(page).fill("Half a thought")
  await pickByName(page, "lastYear")
  await expect(noteBox(page)).toHaveValue("")
  await pickByName(page, "big")
  await expect(noteBox(page)).toHaveValue("Half a thought")
  await card(page).getByTestId("map-card-close").click()
  await expect(card(page)).toHaveCount(0)
  await pickByName(page, "big")
  await expect(noteBox(page)).toHaveValue("Half a thought")

  const text = `${PREFIX} asked about the spring visit`
  await noteBox(page).fill(text)
  await card(page).getByTestId("map-card-note-save").click()
  await expect(page.getByText("Note saved")).toBeVisible()
  await expect(noteBox(page)).toHaveValue("")
  await expect(card(page).getByTestId("map-card-note")).toHaveText(text)
  await expect(page).toHaveURL(/view=donor-map/)

  const { data, error } = await admin.from("donor_notes").select("note").eq("donor_id", idOf("big"))
  if (error) throw new Error(error.message)
  expect((data ?? []).map((r: { note: string }) => r.note)).toContain(text)
})

// Planned trips: 0.
test("Back to map, and the browser's Back, reopen the map at the same spot with the same card", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openShowMe(page)
  test.skip(!(await mapReady(page)), "The map canvas did not start here (no Mapbox key or WebGL)")
  await pickByName(page, "big")
  // Somewhere no fit would land: in close, then one step closer.
  await page.getByRole("button", { name: "Zoom in" }).click()
  await page.waitForTimeout(1_000)

  await card(page).getByTestId("map-card-open").click()
  await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${idOf("big")}\\?from=map$`))
  const first = await savedSpot(page)
  expect(first.selectedId).toBe(idOf("big"))
  const back = page.getByTestId("profile-back")
  await expect(back).toHaveText("Back to map")
  await actionsSettled(page)

  await back.click()
  await expect(page.getByTestId("map-count")).toBeVisible()
  await expect(card(page).getByTestId("map-card-name")).toHaveText(nameOf("big"))
  await mapReady(page)
  await page.waitForTimeout(1_000)

  // Leaving again records the camera as it is now: it must be where it was left.
  const expectSame = (a: typeof first, b: typeof first) => {
    expect(Math.abs(a.lng - b.lng)).toBeLessThan(1e-4)
    expect(Math.abs(a.lat - b.lat)).toBeLessThan(1e-4)
    expect(Math.abs(a.zoom - b.zoom)).toBeLessThan(0.01)
  }
  await card(page).getByTestId("map-card-open").click()
  await expect(page.getByTestId("profile-v2")).toBeVisible()
  const second = await savedSpot(page)
  expectSame(second, first)
  await actionsSettled(page)

  await page.goBack()
  await expect(page.getByTestId("map-count")).toBeVisible()
  await expect(card(page).getByTestId("map-card-name")).toHaveText(nameOf("big"))
  await mapReady(page)
  await page.waitForTimeout(1_000)
  await card(page).getByTestId("map-card-open").click()
  await expect(page.getByTestId("profile-v2")).toBeVisible()
  expectSame(await savedSpot(page), first)
  await actionsSettled(page)
})

// Planned trips: 0.
test("the profile's back link says Back to map only when it was opened from the map", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/dashboard/donors/${idOf("big")}`)
  const back = page.getByTestId("profile-back")
  await expect(back).toHaveText("All donors")
  await expect(back).toHaveAttribute("href", /view=donor-crm/)

  await page.goto(`/dashboard/donors/${idOf("big")}?from=elsewhere`)
  await expect(back).toHaveText("All donors")

  await page.goto(`/dashboard/donors/${idOf("big")}?from=map`)
  await expect(back).toHaveText("Back to map")
  await expect(back).toHaveAttribute("href", /view=donor-map/)
  await reviewShot(page, "donor-map-profile-back-to-map")
  await actionsSettled(page)
})

for (const theme of ["light", "dark"] as const) {
  test.describe(`review screenshots of the note box, ${theme}`, () => {
    test.use({ colorScheme: theme })

    // Planned trips: 0.
    test("the card with its note box, over the map and below it", async ({ page }) => {
      if (theme === "dark") await page.addInitScript(() => window.localStorage.setItem("theme", "dark"))
      for (const width of [1440, 375]) {
        await openShowMe(page, width)
        await pickByName(page, "big")
        await mapReady(page)
        await card(page).scrollIntoViewIfNeeded()
        await page.waitForLoadState("networkidle")
        await reviewShot(page, `donor-map-note-${theme}-${width}`, width === 375)
      }
    })
  })
}

test.describe("review screenshots, light", () => {
  test.use({ colorScheme: "light" })

  // Planned trips: 1.
  test("the map with no trip, then with a trip and a stop selected at four widths", async ({ page }) => {
    test.setTimeout(180_000)
    await openMap(page)
    await mapReady(page)
    await page.waitForLoadState("networkidle")
    await reviewShot(page, "donor-map-light-1440-empty", true)
    await shotTrip(page, "light")
  })
})

test.describe("review screenshots, dark", () => {
  test.use({ colorScheme: "dark" })

  // Planned trips: 1.
  test("the map with a trip and a stop selected at four widths", async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript(() => window.localStorage.setItem("theme", "dark"))
    await shotTrip(page, "dark")
  })
})
