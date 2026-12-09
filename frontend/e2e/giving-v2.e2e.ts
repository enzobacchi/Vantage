import { expect, test, type Locator, type Page } from "@playwright/test"

import { giftDate, giftMoney, panelHeading, showingLine, wholeMoney } from "@/lib/giving/format"
import { fiscalYearLabel, resolvePeriod } from "@/lib/giving/period"
import { DEFAULT_QUERY, activeFilters, parseQuery, resolveQuery } from "@/lib/giving/query"
import { quickBooksWords } from "@/lib/giving/quickbooks-state"
import { trendsSummary } from "@/lib/giving/scout"
import { monthNameAt } from "@/lib/giving/trends"
import { findGifts, findOption, loadGiftsPage, loadTotalsByFund, loadTrendsPacing } from "@/lib/giving/service"
import type { GiftsQuery } from "@/lib/giving/types"
import { addDays, localDate } from "@/lib/home/week"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Giving (`/dashboard?view=donations`) against the local stack.
 * The suite inserts into the sample organisation its own givers named "Zz7 ...",
 * one fund, one campaign and one category named "Zz7 ...", and gifts with unusual
 * exact amounts ($7,311.07 and up) so each can be found on its own; plus a second
 * temporary organisation with one donor, one fund and one gift ($7,399.99) the
 * signed-in user must never see, and one gift in the sample organisation that
 * points at that other organisation's donor ($7,398.88). Everything is removed
 * afterwards by exact name and memo, also after a failure, and `experience_v2`
 * is switched off again, as every other suite expects.
 *
 * Dates: the server works out "today" in the browser's time zone, and the browser
 * runs on this machine, so the fixtures are built from this machine's local date
 * with the same pure date helpers the screen uses. No fake browser clock is used.
 */

const PREFIX = "Zz7"
const LIST_URL = "/dashboard?view=donations"
const ENTRY_HREF = "/dashboard/donations/entry"
const ADD_URL = "/dashboard?view=donations&add=1"
const WIDTHS = [375, 768, 1024, 1440]
const PAGE_SIZE = 50

const ALICE = `${PREFIX} Alice Marlowe`
const BOB = `${PREFIX} Bob Marlowe`
const CAROL = `${PREFIX} Carol Pike`
const DAN = `${PREFIX} Dan Quill`
const ERIN = `${PREFIX} Erin Vale`
const DONOR_NAMES = [ALICE, BOB, CAROL, DAN, ERIN]

const FUND = `${PREFIX} Building`
const CAMPAIGN = `${PREFIX} Spring`
const CATEGORY = `${PREFIX} In kind`
const OPTION_NAMES = [FUND, CAMPAIGN, CATEGORY]

// Made through the add-a-gift sheet, not by the set-up; removed with the rest.
const NEW_PERSON_FIRST = `${PREFIX} Nora`
const NEW_PERSON_LAST = "Byhand"
const NEW_PERSON = `${NEW_PERSON_FIRST} ${NEW_PERSON_LAST}`
const NEW_FUND = `${PREFIX} Roof`
const HAND_NOTE = `${PREFIX} by hand`
const HAND_AMOUNTS = { first: 7322.19, second: 7323.5, third: 7324 }

const OTHER_ORG = `${PREFIX} Other Organisation`
const OTHER_DONOR = `${PREFIX} Olive Elsewhere`
const OTHER_FUND = `${PREFIX} Other Fund`
const OTHER_AMOUNT = 7399.99
const OTHER_MEMO = `${PREFIX} other gift`
const STRAY_AMOUNT = 7398.88
const STRAY_MEMO = `${PREFIX} stray gift`

const QB_ERROR = `${PREFIX} QuickBooks said: duplicate document number`
const EARLIER_THANKER = `${PREFIX} Earlier`
const TESTER = `${PREFIX} Tester`

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)

type GiftKey =
  | "aliceSynced"
  | "aliceNoFund"
  | "aliceToThank"
  | "bobThanked"
  | "bobFailed"
  | "carolCheck"
  | "carolOld"
  | "danCash"
  | "bulkA"
  | "bulkB"
  | "erinOld"

type Method = "check" | "cash" | "online" | "ach"

interface GiftFixture {
  key: GiftKey
  donor: string
  amount: number
  /** Days after today (negative) in this fiscal year, or days after last fiscal year's first day. */
  when: { thisYear: number } | { lastYear: number }
  fund?: boolean
  campaign?: boolean
  category?: boolean
  method: Method
  thanked?: boolean
  qb?: "synced" | "failed"
}

const GIFTS: GiftFixture[] = [
  { key: "aliceSynced", donor: ALICE, amount: 7311.07, when: { thisYear: 3 }, fund: true, campaign: true, method: "online", qb: "synced" },
  { key: "aliceNoFund", donor: ALICE, amount: 7312.13, when: { thisYear: 5 }, method: "online" },
  { key: "aliceToThank", donor: ALICE, amount: 7321.03, when: { thisYear: 4 }, fund: true, method: "online" },
  { key: "bobThanked", donor: BOB, amount: 7313.21, when: { thisYear: 7 }, fund: true, method: "online", thanked: true },
  { key: "bobFailed", donor: BOB, amount: 7314.33, when: { thisYear: 9 }, fund: true, method: "online", qb: "failed" },
  { key: "carolCheck", donor: CAROL, amount: 7315.47, when: { lastYear: 20 }, fund: true, method: "check" },
  { key: "carolOld", donor: CAROL, amount: 7316.59, when: { lastYear: 30 }, method: "cash" },
  { key: "danCash", donor: DAN, amount: 7317.61, when: { thisYear: 11 }, fund: true, method: "cash" },
  // The bulk-change test moves these two; no other test looks at their fund, campaign, category or method.
  { key: "bulkA", donor: DAN, amount: 7318.73, when: { thisYear: 13 }, category: true, method: "cash" },
  { key: "bulkB", donor: DAN, amount: 7319.89, when: { thisYear: 15 }, category: true, method: "cash" },
  { key: "erinOld", donor: ERIN, amount: 7320.97, when: { lastYear: 40 }, fund: true, method: "ach" },
]

const memoOf = (key: GiftKey) => `${PREFIX} gift ${key}`
const MEMOS = [...GIFTS.map((g) => memoOf(g.key)), STRAY_MEMO]

const gift = (key: GiftKey): GiftFixture => {
  const g = GIFTS.find((x) => x.key === key)
  if (!g) throw new Error(`No gift ${key}`)
  return g
}
const amountText = (key: GiftKey) => giftMoney(gift(key).amount)
const headingOf = (key: GiftKey) => panelHeading({ amount: gift(key).amount, donorName: gift(key).donor })

let orgId = ""
let otherOrgId = ""
let startMonth = 1
let fyStart = ""
let lastFyStart = ""
const donorIds = new Map<string, string>()
const giftIds = new Map<GiftKey, string>()
const optionIds = { fund: "", campaign: "", category: "" }
const other = { donorId: "", fundId: "", giftId: "" }
/** What the other organisation's gift looked like right after it was inserted. */
let otherGiftBefore: Record<string, unknown> | null = null
/** The stored thanked timestamp of the already-thanked gift, as read back from the database. */
let bobThankedAt = ""

const idOf = (key: GiftKey): string => {
  const id = giftIds.get(key)
  if (!id) throw new Error(`Gift ${key} was not created`)
  return id
}

/** The fixture's date: in this fiscal year never before its first day; in last fiscal year always inside it. */
function dateOf(g: GiftFixture): string {
  if ("thisYear" in g.when) {
    const d = addDays(TODAY, -g.when.thisYear)
    return d < fyStart ? fyStart : d
  }
  return addDays(lastFyStart, g.when.lastYear)
}

/* ───────── Fixtures ───────── */

/** Removes everything this file inserts, found by exact name and memo, so a dead earlier run is cleaned up too. */
async function cleanup() {
  if (!orgId) return
  const { data: orgs, error: orgsError } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (orgsError) throw new Error(`organizations: ${orgsError.message}`)
  for (const org of (orgs ?? []) as Array<{ id: string }>) {
    const { data: inOrg } = await admin.from("donors").select("id").eq("org_id", org.id)
    const ids = ((inOrg ?? []) as Array<{ id: string }>).map((d) => d.id)
    if (ids.length > 0) {
      // Includes the stray gift in the sample organisation that points at their donor.
      const gifts = await admin.from("donations").delete().in("donor_id", ids)
      if (gifts.error) throw new Error(`donations (other org donors): ${gifts.error.message}`)
    }
    for (const table of ["donations", "donors", "org_donation_options"] as const) {
      const { error } = await admin.from(table).delete().eq("org_id", org.id)
      if (error) throw new Error(`${table} (other org): ${error.message}`)
    }
    const { error } = await admin.from("organizations").delete().eq("id", org.id)
    if (error) throw new Error(`organizations: ${error.message}`)
  }

  {
    const { error } = await admin.from("donations").delete().eq("org_id", orgId).in("memo", MEMOS)
    if (error) throw new Error(`donations: ${error.message}`)
  }
  const { data: mine, error: mineError } = await admin
    .from("donors")
    .select("id")
    .eq("org_id", orgId)
    .in("display_name", [...DONOR_NAMES, NEW_PERSON])
  if (mineError) throw new Error(`donors: ${mineError.message}`)
  const ids = ((mine ?? []) as Array<{ id: string }>).map((d) => d.id)
  if (ids.length > 0) {
    const gifts = await admin.from("donations").delete().in("donor_id", ids)
    if (gifts.error) throw new Error(`donations: ${gifts.error.message}`)
    const donors = await admin.from("donors").delete().in("id", ids)
    if (donors.error) throw new Error(`donors: ${donors.error.message}`)
  }
  const { error } = await admin.from("org_donation_options").delete().eq("org_id", orgId).in("name", [...OPTION_NAMES, NEW_FUND])
  if (error) throw new Error(`org_donation_options: ${error.message}`)
}

async function insertOption(org: string, type: "fund" | "campaign" | "category", name: string): Promise<string> {
  const { data, error } = await admin.from("org_donation_options").insert({ org_id: org, type, name }).select("id").single()
  if (error || !data) throw new Error(`org_donation_options: ${error?.message}`)
  return (data as { id: string }).id
}

async function insertDonor(org: string, name: string): Promise<string> {
  const { data, error } = await admin
    .from("donors")
    .insert({ org_id: org, donor_type: "individual", display_name: name })
    .select("id")
    .single()
  if (error || !data) throw new Error(`donors: ${error?.message}`)
  return (data as { id: string }).id
}

async function orgGiftCount(): Promise<number> {
  const { count, error } = await admin.from("donations").select("id", { count: "exact", head: true }).eq("org_id", orgId)
  if (error || count === null) throw new Error(error?.message ?? "count failed")
  return count
}

type GiftDbRow = {
  fund_id: string | null
  campaign_id: string | null
  category_id: string | null
  payment_method: string | null
  acknowledgment_sent_at: string | null
  acknowledgment_sent_by: string | null
  amount: unknown
}

async function giftRow(id: string): Promise<GiftDbRow> {
  const { data, error } = await admin
    .from("donations")
    .select("fund_id, campaign_id, category_id, payment_method, acknowledgment_sent_at, acknowledgment_sent_by, amount")
    .eq("id", id)
    .single()
  if (error || !data) throw new Error(`donations: ${error?.message}`)
  return data as GiftDbRow
}

test.beforeAll(async () => {
  test.setTimeout(120_000)
  assertLocalStack()
  orgId = await sampleOrgId()
  ensureReviewDir()
  await cleanup()
  await setFeature(orgId, "experience_v2", true)

  const { data: org, error: orgError } = await admin
    .from("organizations")
    .select("fiscal_year_start_month")
    .eq("id", orgId)
    .single()
  if (orgError || !org) throw new Error(`organizations: ${orgError?.message}`)
  const month = Number((org as { fiscal_year_start_month: unknown }).fiscal_year_start_month)
  startMonth = Number.isInteger(month) && month >= 1 && month <= 12 ? month : 1
  const period = resolvePeriod("this", TODAY, startMonth)
  fyStart = period.start
  lastFyStart = period.lastStart

  optionIds.fund = await insertOption(orgId, "fund", FUND)
  optionIds.campaign = await insertOption(orgId, "campaign", CAMPAIGN)
  optionIds.category = await insertOption(orgId, "category", CATEGORY)

  for (const name of DONOR_NAMES) donorIds.set(name, await insertDonor(orgId, name))

  const thankedAt = new Date(Date.now() - 30 * 86_400_000).toISOString()
  for (const g of GIFTS) {
    const { data, error } = await admin
      .from("donations")
      .insert({
        org_id: orgId,
        donor_id: donorIds.get(g.donor) ?? null,
        amount: g.amount,
        date: dateOf(g),
        memo: memoOf(g.key),
        source: "manual",
        payment_method: g.method,
        fund_id: g.fund ? optionIds.fund : null,
        campaign_id: g.campaign ? optionIds.campaign : null,
        category_id: g.category ? optionIds.category : null,
        acknowledgment_sent_at: g.thanked ? thankedAt : null,
        acknowledgment_sent_by: g.thanked ? EARLIER_THANKER : null,
        qb_sync_status: g.qb ?? null,
        qb_sync_error: g.qb === "failed" ? QB_ERROR : null,
      })
      .select("id, acknowledgment_sent_at")
      .single()
    if (error || !data) throw new Error(`donations (${g.key}): ${error?.message}`)
    const row = data as { id: string; acknowledgment_sent_at: string | null }
    giftIds.set(g.key, row.id)
    if (g.key === "bobThanked") bobThankedAt = row.acknowledgment_sent_at ?? ""
  }

  // Another organisation with one donor, one fund and one gift the signed-in user must never see.
  {
    const { data: created, error } = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !created) throw new Error(`organizations: ${error?.message}`)
    otherOrgId = (created as { id: string }).id
    other.donorId = await insertDonor(otherOrgId, OTHER_DONOR)
    other.fundId = await insertOption(otherOrgId, "fund", OTHER_FUND)
    const inserted = await admin
      .from("donations")
      .insert({
        org_id: otherOrgId,
        donor_id: other.donorId,
        amount: OTHER_AMOUNT,
        date: TODAY,
        memo: OTHER_MEMO,
        source: "manual",
        payment_method: "cash",
        fund_id: other.fundId,
      })
      .select("id")
      .single()
    if (inserted.error || !inserted.data) throw new Error(`donations (other org): ${inserted.error?.message}`)
    other.giftId = (inserted.data as { id: string }).id
    otherGiftBefore = { ...(await giftRow(other.giftId)) }

    // A gift of this organisation that points at their donor by mistake: the name must never show.
    const stray = await admin.from("donations").insert({
      org_id: orgId,
      donor_id: other.donorId,
      amount: STRAY_AMOUNT,
      date: TODAY,
      memo: STRAY_MEMO,
      source: "manual",
      payment_method: "cash",
    })
    if (stray.error) throw new Error(`donations (stray): ${stray.error.message}`)
  }
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  try {
    await cleanup()
  } finally {
    // Every other suite starts from v1.
    await setFeature(orgId, "experience_v2", false)
  }
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
})

/* ───────── Page helpers ───────── */

const giving = (page: Page) => page.getByTestId("giving-v2")
const tab = (page: Page, name: "All gifts" | "Trends") => page.getByRole("tab", { name, exact: true })
const showMe = (page: Page) => page.getByTestId("gifts-showme-input")
const rows = (page: Page) => page.getByTestId("gift-row")
const showingLineOf = (page: Page) => page.getByTestId("gifts-showing-line")
const shortcut = (page: Page, key: string) => page.getByTestId(`shortcut-${key}`)
const chips = (page: Page) => page.getByTestId("active-filters").locator("li > span")
const bar = (page: Page) => page.getByTestId("gifts-bar")
const panel = (page: Page) => page.getByTestId("gift-panel")
const trends = (page: Page) => page.getByTestId("trends")
const tick = (page: Page, key: GiftKey) => page.getByRole("checkbox", { name: `Select ${headingOf(key)}`, exact: true })
const headerOf = (button: Locator) => button.locator("xpath=ancestor::th[1]")

/** Opens Giving and waits for the real screen (the skeleton carries the same test id, but no tabs). */
async function openGiving(page: Page, width = 1440, url = LIST_URL) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  await expect(giving(page)).toBeVisible()
  await expect(page.getByRole("tablist", { name: "Giving" })).toBeVisible()
}

/** Opens All gifts and waits until the first page of gifts is in. */
async function openGifts(page: Page, width = 1440) {
  await openGiving(page, width)
  await expect(tab(page, "All gifts")).toHaveAttribute("aria-selected", "true")
  await expect(showingLineOf(page)).toHaveText(/^Showing /)
}

/** Opens Trends and waits until its numbers are in. */
async function openTrends(page: Page, width = 1440) {
  await openGiving(page, width)
  await tab(page, "Trends").click()
  await expect(tab(page, "Trends")).toHaveAttribute("aria-selected", "true")
  await expect(page.getByTestId("trends-running-total")).toBeVisible()
}

async function narrow(page: Page, q: string) {
  await showMe(page).fill(q)
}

/** Waits until every gift in `shown` is listed and none in `hidden` is. */
async function expectGifts(page: Page, shown: GiftKey[], hidden: GiftKey[]) {
  await expect(async () => {
    const amounts = await rows(page).getByTestId("row-amount").allTextContents()
    for (const key of shown) expect(amounts).toContain(amountText(key))
    for (const key of hidden) expect(amounts).not.toContain(amountText(key))
  }).toPass({ timeout: 15_000 })
}

/** The labels the chips should carry for a query, worked out with the screen's own rule. */
function chipLabels(query: Partial<GiftsQuery>): string[] {
  return activeFilters(
    { ...DEFAULT_QUERY, ...query },
    {
      funds: [{ id: optionIds.fund, name: FUND }],
      campaigns: [{ id: optionIds.campaign, name: CAMPAIGN }],
      categories: [{ id: optionIds.category, name: CATEGORY }],
      fiscalYearStartMonth: startMonth,
      today: TODAY,
    }
  ).map((f) => f.label)
}

async function openFilter(page: Page): Promise<Locator> {
  await page.getByTestId("gifts-filter-open").click()
  const dialog = page.getByRole("dialog", { name: "Filter" })
  await expect(dialog).toBeVisible()
  return dialog
}

async function withFeatureOff<T>(run: () => Promise<T>): Promise<T> {
  await setFeature(orgId, "experience_v2", false)
  try {
    return await run()
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }
}

async function noSidewaysScroll(page: Page, what: string) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
      message: `sideways scroll: ${what}`,
    })
    .toBeLessThanOrEqual(0)
}

test.describe.configure({ mode: "serial" })

/* ───────── 1. The screen ───────── */

test("the v2 Giving screen: heading, tabs, hand-entry link, no sideways scroll at any width", async ({ page }) => {
  await openGifts(page)
  await expect(page.getByRole("heading", { name: "Giving", level: 1 })).toBeVisible()
  await expect(page.locator("h1:visible")).toHaveCount(1)
  await expect(tab(page, "All gifts")).toHaveAttribute("aria-selected", "true")
  await expect(tab(page, "Trends")).toHaveAttribute("aria-selected", "false")
  await expect(page.getByRole("button", { name: "Add a gift by hand" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Add a gift by hand" })).toHaveCount(0)
  // No filled indigo button on this screen.
  await expect(giving(page).locator("button.bg-indigo, a.bg-indigo")).toHaveCount(0)

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    await tab(page, "All gifts").click()
    await expect(rows(page).first()).toBeVisible()
    await noSidewaysScroll(page, `All gifts at ${width}px`)
    await tab(page, "Trends").click()
    await expect(page.getByTestId("trends-running-total")).toBeVisible()
    await noSidewaysScroll(page, `Trends at ${width}px`)
  }
})

/* ───────── 2. Tabs ───────── */

test("tabs: arrow keys, Home and End move between them; ?tab=trends opens Trends once; the tab is remembered", async ({ page }) => {
  await openGifts(page)
  const gifts = tab(page, "All gifts")
  const trendsTab = tab(page, "Trends")

  await gifts.focus()
  await page.keyboard.press("ArrowRight")
  await expect(trendsTab).toHaveAttribute("aria-selected", "true")
  await expect(trendsTab).toBeFocused()
  await expect(gifts).toHaveAttribute("tabindex", "-1")
  await page.keyboard.press("ArrowRight")
  await expect(gifts).toHaveAttribute("aria-selected", "true")
  await expect(gifts).toBeFocused()
  await page.keyboard.press("ArrowLeft")
  await expect(trendsTab).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Home")
  await expect(gifts).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("End")
  await expect(trendsTab).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Home")
  await expect(gifts).toHaveAttribute("aria-selected", "true")
  await expect(page.locator("#giving-panel-gifts")).toBeVisible()

  // The address names Trends (over the remembered All gifts), and the parameter is then taken out.
  await openGiving(page, 1440, `${LIST_URL}&tab=trends`)
  await expect(tab(page, "Trends")).toHaveAttribute("aria-selected", "true")
  await expect(page.getByTestId("trends-running-total")).toBeVisible()
  await expect(page).not.toHaveURL(/[?&]tab=/)
  await expect(page).toHaveURL(/[?&]view=donations(&|$)/)

  // Remembered for the browser tab: a reload (no tab in the address) stays on Trends.
  await page.reload()
  await expect(page.getByRole("tablist", { name: "Giving" })).toBeVisible()
  await expect(tab(page, "Trends")).toHaveAttribute("aria-selected", "true")
  await expect(page).not.toHaveURL(/[?&]tab=/)
})

/* ───────── 3. Show me ───────── */

test("Show me: two name words, an exact amount written two ways, and the organisation's count when cleared", async ({ page }) => {
  await openGifts(page)
  const alice = GIFTS.filter((g) => g.donor === ALICE)

  await narrow(page, "marlowe alice")
  await expect(rows(page).getByTestId("row-name")).toHaveText(alice.map(() => ALICE))
  await expectGifts(
    page,
    alice.map((g) => g.key),
    GIFTS.filter((g) => g.donor !== ALICE).map((g) => g.key)
  )

  for (const q of ["7,311.07", "$7311.07"]) {
    await narrow(page, q)
    await expect(rows(page).getByTestId("row-amount")).toHaveText([amountText("aliceSynced")])
    await expect(rows(page).getByTestId("row-name")).toHaveText([ALICE])
  }

  await narrow(page, "")
  const total = await orgGiftCount()
  await expect(showingLineOf(page)).toHaveText(showingLine({ page: 0, pageSize: PAGE_SIZE, total }))
  await expect(shortcut(page, "everything")).toHaveAttribute("aria-pressed", "true")
})

/* ───────── 4. Shortcuts and filters ───────── */

test("shortcuts: Not thanked yet, No fund yet with name words, Didn't reach QuickBooks; pressing again switches off", async ({ page }) => {
  await openGifts(page)
  await narrow(page, PREFIX.toLowerCase())
  await expectGifts(page, ["aliceSynced", "bobThanked", "carolOld"], [])

  await shortcut(page, "not_thanked").click()
  await expect(shortcut(page, "not_thanked")).toHaveAttribute("aria-pressed", "true")
  await expect(shortcut(page, "everything")).toHaveAttribute("aria-pressed", "false")
  await expect(chips(page)).toHaveText(chipLabels({ thanked: "no" }))
  await expectGifts(page, ["aliceSynced", "bobFailed", "carolOld"], ["bobThanked"])
  // The words stay when a shortcut is pressed.
  await expect(showMe(page)).toHaveValue(PREFIX.toLowerCase())

  // Pressed again: back to Everything, which also clears the words.
  await shortcut(page, "not_thanked").click()
  await expect(shortcut(page, "everything")).toHaveAttribute("aria-pressed", "true")
  await expect(shortcut(page, "not_thanked")).toHaveAttribute("aria-pressed", "false")
  await expect(page.getByTestId("active-filters")).toHaveCount(0)
  await expect(showMe(page)).toHaveValue("")

  await narrow(page, "marlowe alice")
  await shortcut(page, "no_fund").click()
  await expect(shortcut(page, "no_fund")).toHaveAttribute("aria-pressed", "true")
  await expect(chips(page)).toHaveText(["Fund: No fund yet"])
  await expect(rows(page).getByTestId("row-amount")).toHaveText([amountText("aliceNoFund")])
  await expect(rows(page).getByTestId("row-fund")).toHaveText(["No fund yet"])

  // Offered because a failed push exists; shows that gift with its state in words.
  await narrow(page, PREFIX.toLowerCase())
  const failed = shortcut(page, "quickbooks_failed")
  await expect(failed).toHaveText("Didn't reach QuickBooks")
  await failed.click()
  await expect(failed).toHaveAttribute("aria-pressed", "true")
  await expect(rows(page).getByTestId("row-amount")).toHaveText([amountText("bobFailed")])
  await expect(rows(page).getByTestId("row-quickbooks")).toHaveText([quickBooksWords("failed")])
  await expect(chips(page)).toHaveText([quickBooksWords("failed")])
})

test("Filter window: fund, dates between, how it was given and thanked, alone and combined; chips remove and Clear all", async ({ page }) => {
  await openGifts(page)
  await narrow(page, PREFIX.toLowerCase())
  await expectGifts(page, ["aliceSynced", "carolOld"], [])

  // Fund alone.
  {
    const dialog = await openFilter(page)
    await dialog.getByLabel("Fund", { exact: true }).selectOption({ label: FUND })
    await dialog.getByRole("button", { name: "Show gifts" }).click()
    await expect(dialog).toBeHidden()
  }
  await expect(chips(page)).toHaveText(chipLabels({ fund: optionIds.fund }))
  await expectGifts(page, ["aliceSynced", "bobThanked", "bobFailed", "carolCheck", "danCash", "erinOld"], ["aliceNoFund", "carolOld"])
  await expect(shortcut(page, "everything")).toHaveAttribute("aria-pressed", "false")

  await page.getByRole("button", { name: `Remove filter: Fund: ${FUND}` }).click()
  await expect(page.getByTestId("active-filters")).toHaveCount(0)
  await expectGifts(page, ["aliceNoFund", "carolOld"], [])

  // Dates between two days in last fiscal year, alone.
  const from = lastFyStart
  const to = addDays(lastFyStart, 60)
  {
    const dialog = await openFilter(page)
    await dialog.getByLabel("Dates", { exact: true }).selectOption({ label: "Between two dates" })
    // Both dates are needed before the window applies.
    await expect(dialog.getByRole("button", { name: "Show gifts" })).toBeDisabled()
    await dialog.getByLabel("From", { exact: true }).fill(from)
    await dialog.getByLabel("To", { exact: true }).fill(to)
    await dialog.getByRole("button", { name: "Show gifts" }).click()
    await expect(dialog).toBeHidden()
  }
  const datesChip = chipLabels({ dates: { kind: "between", from, to } })
  await expect(chips(page)).toHaveText(datesChip)
  await expectGifts(page, ["carolCheck", "carolOld", "erinOld"], ["aliceSynced", "aliceNoFund", "bobThanked", "bobFailed", "danCash"])

  // Combined: those dates, the fund and Check.
  {
    const dialog = await openFilter(page)
    // The window opens on the filters that are on.
    await expect(dialog.getByLabel("Dates", { exact: true })).toHaveValue("between")
    await expect(dialog.getByLabel("From", { exact: true })).toHaveValue(from)
    await dialog.getByLabel("Fund", { exact: true }).selectOption({ label: FUND })
    await dialog.getByLabel("How it was given", { exact: true }).selectOption({ label: "Check" })
    await dialog.getByRole("button", { name: "Show gifts" }).click()
    await expect(dialog).toBeHidden()
  }
  await expect(chips(page)).toHaveText(
    chipLabels({ dates: { kind: "between", from, to }, fund: optionIds.fund, method: "check" })
  )
  await expect(rows(page).getByTestId("row-amount")).toHaveText([amountText("carolCheck")])

  // Removing one chip widens again: without the method, Erin's ACH gift is back.
  await page.getByRole("button", { name: "Remove filter: Given by: Check" }).click()
  await expectGifts(page, ["carolCheck", "erinOld"], ["carolOld"])

  await page.getByTestId("filters-clear-all").click()
  await expect(page.getByTestId("active-filters")).toHaveCount(0)
  await expect(shortcut(page, "everything")).toHaveAttribute("aria-pressed", "true")
  // Clear all is Everything: it clears the words as well.
  await expect(showMe(page)).toHaveValue("")

  // Thanked alone.
  await narrow(page, PREFIX.toLowerCase())
  await expectGifts(page, ["aliceSynced", "bobThanked"], [])
  {
    const dialog = await openFilter(page)
    await dialog.getByLabel("Thanked", { exact: true }).selectOption({ label: "Thanked" })
    await dialog.getByRole("button", { name: "Show gifts" }).click()
    await expect(dialog).toBeHidden()
  }
  await expect(chips(page)).toHaveText(["Thanked"])
  await expectGifts(page, ["bobThanked"], ["aliceSynced", "aliceNoFund", "bobFailed", "carolOld"])
  await expect(
    rows(page).filter({ has: page.getByTestId("row-amount").filter({ hasText: amountText("bobThanked") }) }).getByTestId("row-thanked")
  ).toContainText("Thanked")

  // Cancel leaves the filters as they were.
  {
    const dialog = await openFilter(page)
    await dialog.getByLabel("Thanked", { exact: true }).selectOption({ label: "Not yet" })
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
  }
  await expect(chips(page)).toHaveText(["Thanked"])
})

/* ───────── 5. Sorting and paging ───────── */

test("sorting: Date newest first on arrival, then oldest; Amount largest first, then smallest", async ({ page }) => {
  await openGifts(page)
  await narrow(page, PREFIX.toLowerCase())
  await expectGifts(page, ["aliceSynced", "erinOld"], [])

  const dateHeader = headerOf(page.getByTestId("sort-date"))
  const amountHeader = headerOf(page.getByTestId("sort-amount"))
  const firstDate = rows(page).first().getByTestId("row-date")
  const firstAmount = rows(page).first().getByTestId("row-amount")

  const dates = GIFTS.map(dateOf).sort()
  const amounts = GIFTS.map((g) => g.amount).sort((a, b) => a - b)

  await expect(dateHeader).toHaveAttribute("aria-sort", "descending")
  await expect(amountHeader).toHaveAttribute("aria-sort", "none")
  await expect(firstDate).toHaveText(giftDate(dates[dates.length - 1], TODAY))

  await page.getByTestId("sort-date").click()
  await expect(dateHeader).toHaveAttribute("aria-sort", "ascending")
  await expect(firstDate).toHaveText(giftDate(dates[0], TODAY))

  await page.getByTestId("sort-amount").click()
  await expect(amountHeader).toHaveAttribute("aria-sort", "descending")
  await expect(dateHeader).toHaveAttribute("aria-sort", "none")
  await expect(firstAmount).toHaveText(giftMoney(amounts[amounts.length - 1]))

  await page.getByTestId("sort-amount").click()
  await expect(amountHeader).toHaveAttribute("aria-sort", "ascending")
  await expect(firstAmount).toHaveText(giftMoney(amounts[0]))
})

test("paging: Next and Previous change the showing line", async ({ page }) => {
  const total = await orgGiftCount()
  test.skip(total <= PAGE_SIZE, `the sample organisation holds ${total} gifts; paging needs more than ${PAGE_SIZE}`)
  await openGifts(page)
  const line = showingLineOf(page)
  await expect(line).toHaveText(showingLine({ page: 0, pageSize: PAGE_SIZE, total }))
  await expect(page.getByTestId("gifts-page-prev")).toBeDisabled()
  await expect(rows(page)).toHaveCount(PAGE_SIZE)

  await page.getByTestId("gifts-page-next").click()
  await expect(line).toHaveText(showingLine({ page: 1, pageSize: PAGE_SIZE, total }))
  await expect(page.getByTestId("gifts-page-prev")).toBeEnabled()

  await page.getByTestId("gifts-page-prev").click()
  await expect(line).toHaveText(showingLine({ page: 0, pageSize: PAGE_SIZE, total }))
})

/* ───────── 6. Details panel ───────── */

test("details panel: the failed gift shows its heading, Didn't go through, the reason and Open profile", async ({ page }) => {
  await openGifts(page)
  await narrow(page, "7,314.33")
  await expect(rows(page).getByTestId("row-amount")).toHaveText([amountText("bobFailed")])
  await rows(page).first().getByTestId("row-name").click()

  const p = panel(page)
  await expect(p).toBeVisible()
  await expect(page.getByRole("dialog", { name: headingOf("bobFailed") })).toBeVisible()
  await expect(rows(page).first()).toHaveAttribute("data-selected", "true")
  await expect(p).toContainText(quickBooksWords("failed"))
  await expect(p.getByTestId("qb-reason")).toHaveText(QB_ERROR)
  // Not pressed: Try again would call QuickBooks.
  await expect(p.getByTestId("qb-retry")).toBeVisible()
  await expect(p.getByRole("button", { name: "Open profile" })).toBeVisible()
  await expect(p).toContainText(FUND)
  await expect(p).toContainText("Not thanked yet")

  await page.keyboard.press("Escape")
  await expect(p).toBeHidden()
})

/* ───────── 7. Bulk changes ───────── */

test("bulk changes: fund, campaign, category to none, how it was given, each saved to the database", async ({ page }) => {
  const a = idOf("bulkA")
  const b = idOf("bulkB")
  const both = async <K extends keyof GiftDbRow>(column: K) => [(await giftRow(a))[column], (await giftRow(b))[column]]

  await openGifts(page)
  await narrow(page, "zz7 dan")
  await expectGifts(page, ["bulkA", "bulkB", "danCash"], ["aliceSynced"])

  const tickBoth = async () => {
    await tick(page, "bulkA").click()
    await tick(page, "bulkB").click()
    await expect(page.getByTestId("gifts-bar-count")).toHaveText("2 selected")
  }

  // Fund.
  await tickBoth()
  await page.getByTestId("gifts-bar-fund").click()
  {
    const dialog = page.getByRole("dialog", { name: "Change fund" })
    await expect(dialog.getByTestId("bulk-confirm")).toBeDisabled()
    await dialog.getByRole("radio", { name: FUND, exact: true }).check()
    await expect(dialog.getByTestId("bulk-confirm")).toHaveText("Move 2 gifts")
    await dialog.getByTestId("bulk-confirm").click()
    await expect(dialog).toBeHidden()
  }
  await expect(page.getByText(`Moved 2 gifts to ${FUND}`)).toBeVisible()
  await expect(bar(page)).toHaveCount(0)
  await expect.poll(() => both("fund_id")).toEqual([optionIds.fund, optionIds.fund])

  // Campaign.
  await tickBoth()
  await page.getByTestId("gifts-bar-campaign").click()
  {
    const dialog = page.getByRole("dialog", { name: "Change campaign" })
    await dialog.getByRole("radio", { name: CAMPAIGN, exact: true }).check()
    await dialog.getByTestId("bulk-confirm").click()
    await expect(dialog).toBeHidden()
  }
  await expect(page.getByText(`Moved 2 gifts to ${CAMPAIGN}`)).toBeVisible()
  await expect.poll(() => both("campaign_id")).toEqual([optionIds.campaign, optionIds.campaign])

  // Category to none.
  await tickBoth()
  await page.getByTestId("gifts-bar-category").click()
  {
    const dialog = page.getByRole("dialog", { name: "Change category" })
    await dialog.getByRole("radio", { name: "No category", exact: true }).check()
    await dialog.getByTestId("bulk-confirm").click()
    await expect(dialog).toBeHidden()
  }
  await expect(page.getByText("Moved 2 gifts to no category")).toBeVisible()
  await expect.poll(() => both("category_id")).toEqual([null, null])

  // How it was given.
  await tickBoth()
  await page.getByTestId("gifts-bar-method").click()
  {
    const dialog = page.getByRole("dialog", { name: "Change how it was given" })
    await dialog.getByRole("radio", { name: "Check", exact: true }).check()
    await dialog.getByTestId("bulk-confirm").click()
    await expect(dialog).toBeHidden()
  }
  await expect(page.getByText("Changed how 2 gifts were given to Check")).toBeVisible()
  await expect.poll(() => both("payment_method")).toEqual(["check", "check"])

  // The list shows the new values after its quiet reload.
  for (const key of ["bulkA", "bulkB"] as const) {
    const row = rows(page).filter({ has: page.getByTestId("row-amount").filter({ hasText: amountText(key) }) })
    await expect(row.getByTestId("row-fund")).toHaveText(FUND)
    await expect(row.getByTestId("row-campaign")).toHaveText(CAMPAIGN)
  }
})

/* ───────── 8. Thanked ───────── */

test("Mark thanked leaves an already-thanked gift alone; Undo restores; Clear thanked asks first", async ({ page }) => {
  const toThank = idOf("aliceToThank")
  const thanked = idOf("bobThanked")
  expect((await giftRow(toThank)).acknowledgment_sent_at).toBeNull()

  await openGifts(page)
  await narrow(page, "marlowe")
  await expectGifts(page, ["aliceToThank", "bobThanked"], ["danCash"])

  await tick(page, "aliceToThank").click()
  await tick(page, "bobThanked").click()
  await page.getByTestId("gifts-bar-thank").click()
  {
    const dialog = page.getByRole("dialog", { name: "Mark thanked" })
    await expect(dialog).toContainText("1 of these is already thanked and will be left as it is.")
    await dialog.getByLabel("Thanked by", { exact: true }).fill(TESTER)
    await dialog.getByTestId("bulk-confirm").click()
    await expect(dialog).toBeHidden()
  }
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Marked 1 gift as thanked" })
  await expect(toast).toBeVisible()

  await expect
    .poll(async () => (await giftRow(toThank)).acknowledgment_sent_by)
    .toBe(TESTER)
  expect((await giftRow(toThank)).acknowledgment_sent_at).not.toBeNull()
  {
    const untouched = await giftRow(thanked)
    expect(untouched.acknowledgment_sent_by).toBe(EARLIER_THANKER)
    expect(Date.parse(untouched.acknowledgment_sent_at ?? "")).toBe(Date.parse(bobThankedAt))
  }

  // Undo clears only the gift this action marked.
  await toast.getByRole("button", { name: "Undo" }).click()
  await expect(page.getByText("Undone.")).toBeVisible()
  await expect.poll(async () => (await giftRow(toThank)).acknowledgment_sent_at).toBeNull()
  expect((await giftRow(toThank)).acknowledgment_sent_by).toBeNull()
  expect(Date.parse((await giftRow(thanked)).acknowledgment_sent_at ?? "")).toBe(Date.parse(bobThankedAt))

  // Mark it again, alone, then clear it: the window asks first.
  await tick(page, "aliceToThank").click()
  await page.getByTestId("gifts-bar-thank").click()
  {
    const dialog = page.getByRole("dialog", { name: "Mark thanked" })
    await expect(dialog).toContainText("Mark 1 gift as thanked.")
    await dialog.getByTestId("bulk-confirm").click()
    await expect(dialog).toBeHidden()
  }
  await expect.poll(async () => (await giftRow(toThank)).acknowledgment_sent_at).not.toBeNull()

  await tick(page, "aliceToThank").click()
  await bar(page).getByRole("button", { name: "Clear thanked", exact: true }).click()
  {
    const dialog = page.getByRole("dialog", { name: "Clear thanked" })
    await expect(dialog).toContainText(
      "Clear the thanked mark on 1 gift? The date and who thanked them will be removed."
    )
    // Not red: nothing is deleted.
    await expect(dialog.getByTestId("bulk-confirm")).toHaveText("Clear thanked")
    await dialog.getByTestId("bulk-confirm").click()
    await expect(dialog).toBeHidden()
  }
  await expect(page.getByText("Cleared the thanked mark on 1 gift")).toBeVisible()
  await expect.poll(async () => (await giftRow(toThank)).acknowledgment_sent_at).toBeNull()
  expect(Date.parse((await giftRow(thanked)).acknowledgment_sent_at ?? "")).toBe(Date.parse(bobThankedAt))
})

test("from the details panel: Mark thanked takes typing, Undo works with the panel open, the toast goes by itself, Change closes on Escape", async ({ page }) => {
  const toThank = idOf("aliceToThank")
  expect((await giftRow(toThank)).acknowledgment_sent_at).toBeNull()

  await openGifts(page)
  await narrow(page, "marlowe")
  // Wait for the search to land: a search arriving after the row is opened puts the panel away.
  await expect(rows(page).getByTestId("row-name").filter({ hasNotText: "Marlowe" })).toHaveCount(0)
  await expect(rows(page).first()).toBeVisible()
  const row = rows(page).filter({ has: page.getByRole("checkbox", { name: `Select ${headingOf("aliceToThank")}`, exact: true }) })
  await row.getByTestId("row-name").click()
  const p = panel(page)
  await expect(p).toBeVisible()

  // Mark thanked from the panel: the window opens over the panel, the field takes typing.
  await p.getByTestId("panel-thank").click()
  const dialog = page.getByRole("dialog", { name: "Mark thanked" })
  await expect(dialog).toBeVisible()
  const field = dialog.getByLabel("Thanked by", { exact: true })
  await field.click()
  await expect(field).toBeFocused()
  await field.fill("")
  await page.keyboard.type(TESTER)
  await expect(field).toHaveValue(TESTER)
  await expect(p).toBeVisible()
  await dialog.getByTestId("bulk-confirm").click()
  await expect(dialog).toBeHidden()
  const marked = page.locator("[data-sonner-toast]").filter({ hasText: "Marked 1 gift as thanked" })
  await expect(marked).toBeVisible()
  await expect.poll(async () => (await giftRow(toThank)).acknowledgment_sent_by).toBe(TESTER)
  await expect(p).toContainText(TESTER)

  // Undo can be pressed while the panel is open, and the panel stays.
  await marked.getByRole("button", { name: "Undo" }).click()
  await expect(page.getByText("Undone.")).toBeVisible()
  await expect.poll(async () => (await giftRow(toThank)).acknowledgment_sent_at).toBeNull()
  await expect(p).toBeVisible()
  await expect(p).toContainText("Not thanked yet")

  // Mark it again and leave the toast alone: it goes by itself after a few seconds.
  await p.getByTestId("panel-thank").click()
  await page.getByRole("dialog", { name: "Mark thanked" }).getByTestId("bulk-confirm").click()
  const again = page.locator("[data-sonner-toast]").filter({ hasText: "Marked 1 gift as thanked" })
  await expect(again).toBeVisible()
  await expect(again).toBeHidden({ timeout: 12_000 })
  await expect.poll(async () => (await giftRow(toThank)).acknowledgment_sent_at).not.toBeNull()

  // Clear it again from the panel.
  await p.getByTestId("panel-clear-thanked").click()
  const clear = page.getByRole("dialog", { name: "Clear thanked" })
  await clear.getByTestId("bulk-confirm").click()
  await expect(clear).toBeHidden()
  await expect.poll(async () => (await giftRow(toThank)).acknowledgment_sent_at).toBeNull()

  // Change fund from the panel: Escape closes the window only, then the panel.
  await p.getByRole("button", { name: "Change fund" }).click()
  const change = page.getByRole("dialog", { name: "Change fund" })
  await expect(change).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(change).toBeHidden()
  await expect(p).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(p).toBeHidden()

  // The page takes clicks again.
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).pointerEvents)).not.toBe("none")
  await tab(page, "Trends").click()
  await expect(tab(page, "Trends")).toHaveAttribute("aria-selected", "true")
})

/* ───────── 9. Organisation scoping ───────── */

test("another organisation's gift, fund and donor never show, and its gift is untouched by every write above", async ({ page }) => {
  const period = resolvePeriod("this", TODAY, startMonth)
  const resolved = (q: string) => resolveQuery(parseQuery({ q }), { today: TODAY, fiscalYearStartMonth: startMonth })

  // The reads and checks behind the page, asked directly for the other organisation's ids.
  expect(await findGifts(admin, orgId, [other.giftId])).toEqual([])
  expect(await findOption(admin, orgId, other.fundId, "fund")).toBe(false)
  expect((await loadGiftsPage(admin, orgId, resolved(String(OTHER_AMOUNT)), 0)).total).toBe(0)
  expect((await loadGiftsPage(admin, orgId, resolved("olive elsewhere"), 0)).total).toBe(0)
  {
    // Their donor on one of this organisation's gifts: the gift is listed, the name is not.
    const stray = await loadGiftsPage(admin, orgId, resolved(String(STRAY_AMOUNT)), 0)
    expect(stray.total).toBe(1)
    expect(stray.rows[0].donorName).toBeNull()
  }
  {
    const byFund = (await loadTotalsByFund(admin, orgId, period)) ?? []
    expect(byFund.map((r) => r.fundId)).not.toContain(other.fundId)
  }

  await openGifts(page)

  // By amount and by name.
  await narrow(page, "7,399.99")
  const empty = page.getByTestId("gifts-empty")
  await expect(empty).toContainText("No gifts match that.")
  await expect(empty).toContainText("Try a shorter name, or clear a filter.")
  await expect(rows(page)).toHaveCount(0)
  await narrow(page, "olive elsewhere")
  await expect(empty).toContainText("No gifts match that.")
  await narrow(page, "7,398.88")
  await expect(rows(page).getByTestId("row-name")).toHaveText(["No name on record"])
  await expect(page.locator("body")).not.toContainText(OTHER_DONOR)

  await narrow(page, "")
  await expect(showingLineOf(page)).toHaveText(showingLine({ page: 0, pageSize: PAGE_SIZE, total: await orgGiftCount() }))

  // Not in the Filter window's fund list.
  {
    const dialog = await openFilter(page)
    const funds = await dialog.getByLabel("Fund", { exact: true }).locator("option").allTextContents()
    expect(funds).toContain(FUND)
    expect(funds).not.toContain(OTHER_FUND)
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
  }

  // Not in the Change fund window.
  await narrow(page, "7,311.07")
  await expect(rows(page).getByTestId("row-amount")).toHaveText([amountText("aliceSynced")])
  await tick(page, "aliceSynced").click()
  await page.getByTestId("gifts-bar-fund").click()
  {
    const dialog = page.getByRole("dialog", { name: "Change fund" })
    await expect(dialog.getByRole("radio", { name: FUND, exact: true })).toBeVisible()
    await expect(dialog.getByRole("radio", { name: OTHER_FUND, exact: true })).toHaveCount(0)
    // A gift already sent to QuickBooks: the window says QuickBooks keeps the old value.
    await expect(dialog).toContainText("QuickBooks keeps the old value for gifts already sent.")
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
  }

  // Not in Trends' By fund.
  await tab(page, "Trends").click()
  const byFundCard = page.getByTestId("trends-by-fund")
  await expect(byFundCard).toBeVisible()
  await expect(byFundCard).not.toContainText(OTHER_FUND)
  await expect(byFundCard).not.toContainText(`${PREFIX} Other`)

  // Their gift is exactly as it was inserted, after every write this suite made.
  expect({ ...(await giftRow(other.giftId)) }).toEqual(otherGiftBefore)
  expect((await giftRow(other.giftId)).fund_id).toBe(other.fundId)
})

/* ───────── 10. Trends ───────── */

test("Trends: Scout's line, the sections, the period, See the numbers, the year-to-date figure, and No fund yet", async ({ page }) => {
  const period = resolvePeriod("this", TODAY, startMonth)
  const pacing = await loadTrendsPacing(admin, orgId, period, startMonth)

  // This fiscal year to date, added up by the database (the same function and range as lib/pacing/service.ts).
  const { data: metrics, error } = await admin.rpc("giving_period_metrics", {
    p_org_id: orgId,
    p_start: period.start,
    p_end: period.asOf,
  })
  if (error) throw new Error(`giving_period_metrics: ${error.message}`)
  const metricsRow = (Array.isArray(metrics) ? metrics[0] : metrics) as { total?: unknown } | null
  const raised = Number(metricsRow?.total ?? 0)

  await openTrends(page)
  const t = trends(page)
  await expect(t).toHaveAttribute("aria-busy", "false")

  const scout = t.locator("p.font-scout").first()
  await expect(scout).toHaveText(/\S/)
  await expect(scout).toHaveText(trendsSummary(pacing, period, startMonth))

  for (const name of ["Running total by month", "Month by month", "Key numbers", "How gifts were given", "By fund"]) {
    await expect(t.getByRole("heading", { name, level: 2 })).toBeVisible()
  }

  const running = page.getByTestId("trends-running-total")
  const legend = running.locator("ul").first().locator("li")
  await expect(legend).toHaveCount(3)
  await expect(legend.first()).toContainText("This year")
  await expect(legend.first()).toContainText(wholeMoney(raised))
  await expect(running.getByRole("img")).toHaveAttribute("aria-label", /^Running total by month\./)

  await running.getByRole("button", { name: "See the numbers" }).click()
  await expect(running.getByRole("button", { name: "See the numbers" })).toHaveAttribute("aria-expanded", "true")
  await expect(running.getByRole("table").locator("tbody tr")).toHaveCount(12)

  const months = page.getByTestId("trends-month-bars")
  await months.getByRole("button", { name: "See the numbers" }).click()
  await expect(months.getByRole("table").locator("tbody tr")).toHaveCount(12)

  // The period: This year, then the earlier years with gifts (the fixtures put gifts in last fiscal year).
  const earlier = fiscalYearLabel(period.fiscalYear - 1, startMonth)
  const periodButton = t.getByRole("button", { name: "Period: This year" })
  await expect(periodButton).toBeVisible()
  await periodButton.click()
  await expect(page.getByRole("menuitemradio", { name: "This year", exact: true })).toHaveAttribute("aria-checked", "true")
  await page.getByRole("menuitemradio", { name: earlier, exact: true }).click()
  await expect(t.getByRole("button", { name: `Period: ${earlier}` })).toBeVisible()
  await expect(t).toHaveAttribute("aria-busy", "false")
  await expect(legend.first()).toContainText(earlier)
  await expect(legend.first()).not.toContainText("This year")
  await expect(running.locator("ul").first()).not.toContainText("at this date")
  await expect(page.getByTestId("trends-key-numbers")).toContainText(`Against ${fiscalYearLabel(period.fiscalYear - 2, startMonth)}`)

  // Back to This year, then No fund yet in By fund opens All gifts with that fund and the period's dates.
  await t.getByRole("button", { name: `Period: ${earlier}` }).click()
  await page.getByRole("menuitemradio", { name: "This year", exact: true }).click()
  await expect(t.getByRole("button", { name: "Period: This year" })).toBeVisible()
  await expect(t).toHaveAttribute("aria-busy", "false")
  await expect(legend.first()).toContainText("This year")

  const byFund = page.getByTestId("trends-by-fund")
  await byFund.getByRole("button", { name: "No fund yet" }).click()
  await expect(tab(page, "All gifts")).toHaveAttribute("aria-selected", "true")
  await expect(chips(page)).toHaveText(
    chipLabels({ dates: { kind: "between", from: period.start, to: period.asOf }, fund: "none" })
  )
  await expect(chips(page).filter({ hasText: "Fund: No fund yet" })).toHaveCount(1)
  await expect(shortcut(page, "no_fund")).toHaveAttribute("aria-pressed", "false")
  await narrow(page, "marlowe alice")
  await expect(rows(page).getByTestId("row-amount")).toHaveText([amountText("aliceNoFund")])
})

/* ───────── 11. Switch off ───────── */

test("Trends: hovering or using the arrow keys on each chart shows that month's figures", async ({ page }) => {
  await openTrends(page)
  await expect(trends(page)).toHaveAttribute("aria-busy", "false")
  const first = monthNameAt(0, startMonth)
  const second = monthNameAt(1, startMonth)

  // Running total: hover the plot, then the keyboard.
  const running = page.getByTestId("trends-running-total")
  const runBox = running.getByRole("group", { name: /^Running total by month\. Use the left and right arrow keys/ })
  const runSvg = running.getByRole("img")
  const rb = await runSvg.boundingBox()
  if (!rb) throw new Error("no running total chart")
  await page.mouse.move(rb.x + rb.width * 0.5, rb.y + rb.height * 0.5)
  await expect(running.getByTestId("chart-tip")).toBeVisible()
  await expect(running.getByTestId("chart-tip")).toContainText(/This year|\d{4}/)
  await page.mouse.move(0, 0)
  await expect(running.getByTestId("chart-tip")).toBeHidden()

  await runBox.focus()
  await page.keyboard.press("Home")
  await expect(running.getByTestId("chart-tip")).toContainText(new RegExp(`(End of ${first}|${first} so far|^${first})`))
  await page.keyboard.press("ArrowRight")
  await expect(running.getByTestId("chart-tip")).toContainText(second)
  await page.keyboard.press("Escape")
  await expect(running.getByTestId("chart-tip")).toBeHidden()

  // Month by month.
  const months = page.getByTestId("trends-month-bars")
  const monthBox = months.getByRole("group", { name: /^Month by month, this year against last year\./ })
  await monthBox.focus()
  await page.keyboard.press("Home")
  await expect(months.getByTestId("chart-tip")).toContainText(first)
  await expect(months.getByTestId("chart-tip")).toContainText(resolvePeriod("this", TODAY, startMonth).labels.lastYear)
  const mb = await months.getByRole("img").boundingBox()
  if (!mb) throw new Error("no month bars chart")
  await page.mouse.move(mb.x + mb.width * 0.2, mb.y + mb.height * 0.5)
  await expect(months.getByTestId("chart-tip")).toBeVisible()
})

test("the tabs: the chosen tab is a filled pill with no line under it", async ({ page }) => {
  await openGifts(page)
  const chosen = tab(page, "All gifts")
  const other = tab(page, "Trends")
  await expect(chosen).toHaveAttribute("aria-selected", "true")
  const look = (l: Locator) =>
    l.evaluate((el) => {
      const cs = getComputedStyle(el)
      return { bg: cs.backgroundColor, border: cs.borderBottomWidth, height: el.getBoundingClientRect().height }
    })
  const a = await look(chosen)
  const b = await look(other)
  expect(a.bg).not.toBe("rgba(0, 0, 0, 0)")
  expect(b.bg).toBe("rgba(0, 0, 0, 0)")
  expect(a.border).toBe("0px")
  expect(a.height).toBeGreaterThanOrEqual(44)
  const listBorder = await page.getByRole("tablist", { name: "Giving" }).evaluate((el) => getComputedStyle(el).borderBottomWidth)
  expect(listBorder).toBe("0px")
})

/* ───────── 11b. Add a gift by hand ───────── */

const sheet = (page: Page) => page.getByTestId("add-gift-sheet")

async function handGifts(): Promise<Array<Record<string, unknown>>> {
  const { data, error } = await admin
    .from("donations")
    .select("amount, date, payment_method, fund_id, campaign_id, category_id, memo, source, donor_id")
    .eq("org_id", orgId)
    .in("amount", Object.values(HAND_AMOUNTS))
    .order("amount", { ascending: true })
  if (error) throw new Error(`donations: ${error.message}`)
  return (data ?? []) as Array<Record<string, unknown>>
}

test("Add a gift by hand: what is missing is said, a gift is saved with its labels, and the list shows it", async ({ page }) => {
  await openGifts(page)
  await page.getByTestId("add-gift-by-hand").click()
  await expect(sheet(page)).toBeVisible()
  await expect(sheet(page).getByRole("heading", { name: "Add a gift by hand" })).toBeVisible()
  // Today in this machine's time zone, never UTC's.
  await expect(page.getByTestId("add-gift-date")).toHaveValue(TODAY)
  await expect(page.getByTestId("add-gift-search")).toBeFocused()

  // Nothing filled in: each problem is named and the first field takes the cursor.
  await page.getByTestId("add-gift-save").click()
  await expect(sheet(page).getByText("Choose who gave it.")).toBeVisible()
  await expect(sheet(page).getByText("Enter an amount above zero, like 50 or 1,250.00.")).toBeVisible()
  await expect(page.getByTestId("add-gift-search")).toBeFocused()
  expect(await handGifts()).toHaveLength(0)

  // The page behind stays where it is: a click outside does not close the sheet.
  await page.getByRole("heading", { name: "Giving", level: 1 }).click({ force: true })
  await expect(sheet(page)).toBeVisible()

  await page.getByTestId("add-gift-search").fill("Zz7 Alice")
  await page.getByTestId("add-gift-match").filter({ hasText: ALICE }).click()
  await expect(page.getByTestId("add-gift-person")).toHaveText(ALICE)
  await expect(page.getByTestId("add-gift-amount")).toBeFocused()
  await page.getByTestId("add-gift-amount").fill("$7,322.19")

  await page.getByTestId("add-gift-method").click()
  await page.getByRole("option", { name: "Cash", exact: true }).click()
  await page.getByTestId("add-gift-fund").click()
  await page.getByRole("option", { name: FUND, exact: true }).click()
  await page.getByTestId("add-gift-campaign").click()
  await page.getByRole("option", { name: CAMPAIGN, exact: true }).click()
  await page.getByTestId("add-gift-note").fill(HAND_NOTE)
  await reviewShot(page, "giving-add-gift-filled-light-1440")

  await page.getByTestId("add-gift-save").click()
  await expect(page.getByText(`Added $7,322.19 from ${ALICE}`)).toBeVisible()
  await expect(sheet(page)).toHaveCount(0)

  const saved = await handGifts()
  expect(saved).toHaveLength(1)
  expect(saved[0]).toMatchObject({
    amount: HAND_AMOUNTS.first,
    date: TODAY,
    payment_method: "cash",
    fund_id: optionIds.fund,
    campaign_id: optionIds.campaign,
    category_id: null,
    memo: HAND_NOTE,
    source: "manual",
    donor_id: donorIds.get(ALICE),
  })

  // The list behind was read again without a reload.
  await narrow(page, "7322.19")
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page).first()).toContainText(ALICE)
})

test("Add a gift by hand: a new person and a new fund are made in place, and Save and add another keeps going", async ({ page }) => {
  await openGiving(page, 1440, ADD_URL)
  // Asked for in the address: the sheet opens once and the word is taken out.
  await expect(sheet(page)).toBeVisible()
  await expect(page).toHaveURL(/view=donations$/)

  await page.getByTestId("add-gift-new-person").click()
  const person = page.getByTestId("add-person-dialog")
  await expect(person).toBeVisible()
  await person.locator("#add-person-first-name").fill(NEW_PERSON_FIRST)
  await person.locator("#add-person-last-name").fill(NEW_PERSON_LAST)
  await page.getByTestId("add-person-submit").click()
  await expect(person).toHaveCount(0)
  // Saving the person saved no gift and left the sheet open.
  await expect(sheet(page)).toBeVisible()
  await expect(page.getByTestId("add-gift-person")).toHaveText(NEW_PERSON)
  expect(await handGifts()).toHaveLength(1)

  await page.getByTestId("add-gift-amount").fill("7323.50")
  await page.getByTestId("add-gift-fund").click()
  await page.getByTestId("add-gift-fund-new").click()
  // Escape in the name box cancels the naming only: the sheet and what was typed stay.
  await page.getByTestId("add-gift-fund-name").fill("Zz7 Never")
  await page.getByTestId("add-gift-fund-name").press("Escape")
  await expect(page.getByTestId("add-gift-fund-name")).toHaveCount(0)
  await expect(sheet(page)).toBeVisible()
  await expect(page.getByTestId("add-gift-amount")).toHaveValue("7323.50")
  await page.getByTestId("add-gift-fund").click()
  await page.getByTestId("add-gift-fund-new").click()
  await page.getByTestId("add-gift-fund-name").fill(NEW_FUND)
  // A name typed but not added is not silently left off the gift.
  await page.getByTestId("add-gift-save-another").click()
  await expect(page.getByTestId("add-gift-error")).toContainText(`Press Add to keep "${NEW_FUND}"`)
  expect(await handGifts()).toHaveLength(1)
  await page.getByTestId("add-gift-fund-add").click()
  await expect(page.getByTestId("add-gift-fund")).toHaveText(NEW_FUND)
  await page.getByTestId("add-gift-note").fill(HAND_NOTE)

  await page.getByTestId("add-gift-save-another").click()
  await expect(page.getByText(`Added $7,323.50 from ${NEW_PERSON}`)).toBeVisible()
  await expect(sheet(page)).toBeVisible()
  await expect(page.getByTestId("add-gift-count")).toHaveText("1 gift added so far.")
  // Ready for the next one: the person, amount and note are cleared; the fund stays.
  await expect(page.getByTestId("add-gift-search")).toBeFocused()
  await expect(page.getByTestId("add-gift-amount")).toHaveValue("")
  await expect(page.getByTestId("add-gift-note")).toHaveValue("")
  await expect(page.getByTestId("add-gift-fund")).toHaveText(NEW_FUND)

  await page.getByTestId("add-gift-search").fill("Zz7 Bob")
  await page.getByTestId("add-gift-match").filter({ hasText: BOB }).click()
  await page.getByTestId("add-gift-note").fill(HAND_NOTE)
  await page.getByTestId("add-gift-amount").fill("7324")
  // Enter in a one-line field saves and closes (in the note it is a new line).
  await page.getByTestId("add-gift-amount").press("Enter")
  await expect(page.getByText(`Added $7,324 from ${BOB}`)).toBeVisible()
  await expect(sheet(page)).toHaveCount(0)

  const saved = await handGifts()
  expect(saved.map((g) => g.amount)).toEqual([HAND_AMOUNTS.first, HAND_AMOUNTS.second, HAND_AMOUNTS.third])
  const { data: fund } = await admin.from("org_donation_options").select("id, type").eq("org_id", orgId).eq("name", NEW_FUND).single()
  expect(fund).toMatchObject({ type: "fund" })
  expect(saved[1].fund_id).toBe((fund as { id: string }).id)
  expect(saved[2]).toMatchObject({ fund_id: (fund as { id: string }).id, donor_id: donorIds.get(BOB), payment_method: "check" })

  // The old page's address brings a v2 organisation here, with the sheet open.
  await page.goto(ENTRY_HREF)
  await expect(sheet(page)).toBeVisible()
  await expect(page).toHaveURL(/view=donations$/)
})

test("with experience_v2 switched off the old donations list is back", async ({ page }) => {
  await withFeatureOff(async () => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(LIST_URL)
    await expect(page.getByRole("heading", { name: "Donations", level: 1 })).toBeVisible()
    await expect(page.getByTestId("giving-v2")).toHaveCount(0)
    await expect(page.getByTestId("all-gifts")).toHaveCount(0)
    await expect(page.getByTestId("trends")).toHaveCount(0)
    await expect(page.getByRole("tablist", { name: "Giving" })).toHaveCount(0)
  })
})

/* ───────── 12. Screenshots for a human to look at (not assertions) ───────── */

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

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots, ${scheme}`, () => {
    test.use({ colorScheme: scheme })

    test(`All gifts and Trends, ${scheme}, four widths`, async ({ page }) => {
      test.setTimeout(240_000)
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      for (const width of WIDTHS) {
        await openGifts(page, width)
        await expect(rows(page).first()).toBeVisible()
        await page.waitForLoadState("networkidle")
        await growToContent(page, width)
        await reviewShot(page, `giving-gifts-${scheme}-${width}`, true)

        await page.setViewportSize({ width, height: 900 })
        await tab(page, "Trends").click()
        await expect(page.getByTestId("trends-running-total")).toBeVisible()
        await page.waitForLoadState("networkidle")
        await growToContent(page, width)
        await reviewShot(page, `giving-trends-${scheme}-${width}`, true)
        // The next width starts on All gifts again.
        await tab(page, "All gifts").click()
      }
      // The add-a-gift sheet: 440px beside the list, and the full width of a phone.
      for (const width of [1440, 375]) {
        await openGiving(page, width, ADD_URL)
        await expect(sheet(page)).toBeVisible()
        const wide = width === 375 ? 375 : 440
        // Wait for the sheet to finish sliding in and the list behind it to arrive.
        await expect.poll(async () => (await sheet(page).boundingBox())?.x).toBe(width - wide)
        expect((await sheet(page).boundingBox())?.width).toBe(wide)
        await page.waitForLoadState("networkidle")
        // Both save buttons sit wholly inside the sheet, phone included.
        for (const id of ["add-gift-save-another", "add-gift-save"]) {
          const b = await page.getByTestId(id).boundingBox()
          expect(b && b.x >= width - wide && b.x + b.width <= width).toBe(true)
        }
        await reviewShot(page, `giving-add-gift-${scheme}-${width}`)
        await page.keyboard.press("Escape")
        await expect(sheet(page)).toHaveCount(0)
      }
    })
  })
}
