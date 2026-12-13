import { readFileSync } from "node:fs"

import { expect, test, type Page, type Route } from "@playwright/test"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Bringing in a spreadsheet (the import steps on v2 Connections), against the local stack.
 *
 * Real files go through the real screen: amounts written "$1,234.56", US dates, a person on
 * several rows, repeated notes, payment methods as other systems write them, a gift history
 * long enough to go in several requests, and a request that fails partway.
 *
 * Everything the suite adds to the sample organisation (E2E_ORG_NAME) is named "Zz23 ...":
 * three people, their gifts, and one fund. A temporary second organisation ("Zz23 Other
 * Organisation") holds a person with the same name, email and ID as one in the files, and one
 * person who exists only there; neither may ever be matched or changed. All of it is removed
 * afterwards, also after a failure; a crashed earlier run is cleaned up at the start.
 *
 * The tests run in order and build on each other. Nothing leaves this machine: the dev server
 * must be started without a Mapbox key, so the one street address in these files is never
 * looked up (which is also what the map-pin test relies on). `experience_v2` is left off at the end, as every other suite expects.
 */

const PREFIX = "Zz23"
const PAGE_URL = "/settings?tab=integrations"
const OTHER_ORG = `${PREFIX} Other Organisation`
const FUND = `${PREFIX} Building`

const ADA = { id: "ZZ23-1", name: `${PREFIX} Ada Lovelace`, email: "zz23-ada@example.test" }
const BO = { id: "ZZ23-2", name: `${PREFIX} Bo Diddley` }
const CY = { id: "ZZ23-3", name: `${PREFIX} Cy Young` }
/** Exists only in the other organisation. */
const ELSEWHERE = { id: "ZZ23-OTHER", name: `${PREFIX} Only Elsewhere` }

let orgId = ""
let priorV2: boolean | null = null
const otherOrg = { id: "", adaId: "" }

// ── Files ────────────────────────────────────────────────────────────────────

const cents = (n: number) => Math.round(n * 100)
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const quoted = (cell: string) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)
const csv = (lines: string[][]) => lines.map((line) => line.map(quoted).join(",")).join("\r\n") + "\r\n"

/** M/D/YYYY for the day `offset` days after `start` (a local calendar day, no time zone in it). */
function usDate(start: [number, number, number], offset: number): { us: string; iso: string } {
  const d = new Date(Date.UTC(start[0], start[1] - 1, start[2] + offset))
  const iso = d.toISOString().slice(0, 10)
  return { us: `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`, iso }
}

/** The donors file, as Bloomerang-style exports look. Row numbers are the spreadsheet's. */
const DONORS_FILE = csv([
  // row 1
  ["Account Number", "Name", "Primary Email Address", "Primary Phone Number", "Primary City", "Primary State", "Primary ZIP Code", "Amount", "Date", "Method", "Note"],
  // rows 2-4: one person, a row per gift, the same note each time
  [ADA.id, ADA.name, ADA.email, "555-0101", "Bismarck", "ND", "58501", "$1,234.56", "3/15/2024", "Credit Card", "Monthly gift"],
  [ADA.id, ADA.name, ADA.email, "", "", "", "", "$50.00", "4/15/2024", "Credit Card", "Monthly gift"],
  [ADA.id, ADA.name, ADA.email, "", "", "", "", "$50.00", "5/15/2024", "ACH", "Monthly gift"],
  // row 5: a refund. The person comes in, the gift does not.
  [BO.id, BO.name, "", "", "", "", "", "(25.00)", "1/5/2024", "Check", "Refund"],
  // row 6: a date that is not a day.
  [CY.id, CY.name, "", "", "", "", "", "10", "13/45/2024", "Cash", ""],
  // row 7: blank, so the next row is still row 8
  ["", "", "", "", "", "", "", "", "", "", ""],
  // row 8: nobody
  ["", "", "", "", "", "", "", "5", "1/1/2024", "", ""],
])

/** Only an ID, a name and a gift: nothing here may blank what Vantage already knows. */
const NARROW_FILE = csv([
  ["Account Number", "Name", "Amount", "Date"],
  [ADA.id, ADA.name, "$75", "6/15/2024"],
])

const HISTORY_GIFTS = 1200
/** Gifts in one request (GIFT_BATCH_ROWS in the screen). */
const GIFT_BATCH = 500
// 1,200 days from here end in April 2022, clear of the 2024 gifts in the donors file.
const HISTORY_START: [number, number, number] = [2019, 1, 1]

interface HistoryGift {
  donor: "ada" | "bo" | "cy"
  amount: number
  iso: string
}

/** 1,200 gifts over three people (two found by ID, one by name alone), then four rows that must not come in. */
function historyFile(): { text: string; gifts: HistoryGift[] } {
  const gifts: HistoryGift[] = []
  const lines: string[][] = [["Account Number", "Name", "Amount", "Date", "Payment Type", "Fund", "Note"]]
  const methods = ["Check", "Credit Card", "ACH", "PayPal"]
  for (let i = 0; i < HISTORY_GIFTS; i++) {
    const donor = (["ada", "bo", "cy"] as const)[i % 3]
    // Row 502, the first of the second request, is a real second gift: the same person, day and
    // amount as row 499, which went in with the first request. Both must come in.
    const like = i === GIFT_BATCH ? GIFT_BATCH - 3 : i
    const amount = 1000 + like + 0.5
    const { us, iso } = usDate(HISTORY_START, like)
    gifts.push({ donor, amount, iso })
    lines.push([
      donor === "ada" ? ADA.id : donor === "bo" ? BO.id : "",
      donor === "cy" ? CY.name : "",
      money(amount),
      us,
      methods[i % methods.length],
      i % 2 === 0 ? FUND : "",
      i % 2 === 0 ? `${PREFIX} history` : "",
    ])
  }
  // rows 1202-1205
  lines.push([ADA.id, "", "($25.00)", "1/5/2022", "Check", "", ""]) // a refund
  lines.push([ADA.id, "", "$10", "2/30/2022", "", "", ""]) // not a day
  lines.push(["", `${PREFIX} Nobody Known`, "$10", "1/5/2022", "", "", ""]) // no such person
  lines.push([ELSEWHERE.id, "", "$10", "1/5/2022", "", "", ""]) // a person in another organisation
  return { text: csv(lines), gifts }
}

const RETRY_GIFTS = 1100
const RETRY_START: [number, number, number] = [2014, 1, 1]

/** 1,100 gifts for one person: three requests (500, 500, 100). */
function retryFile(): { text: string; total: number } {
  const lines: string[][] = [["Account Number", "Amount", "Date"]]
  let total = 0
  for (let i = 0; i < RETRY_GIFTS; i++) {
    const amount = i + 1 + 0.77
    total += cents(amount)
    lines.push([BO.id, money(amount), usDate(RETRY_START, i).us])
  }
  return { text: csv(lines), total }
}

// ── Database ────────────────────────────────────────────────────────────────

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

async function removeOtherOrgs() {
  assertLocalStack()
  const { data: orgs, error } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (error) throw new Error(`organizations: ${error.message}`)
  for (const org of (orgs ?? []) as Array<{ id: string }>) {
    const { data: inOrg, error: donorsError } = await admin.from("donors").select("id").eq("org_id", org.id)
    if (donorsError) throw new Error(`donors: ${donorsError.message}`)
    await deleteDonors(((inOrg ?? []) as Array<{ id: string }>).map((d) => d.id))
    await admin.from("org_donation_options").delete().eq("org_id", org.id)
    const removed = await admin.from("organizations").delete().eq("id", org.id)
    if (removed.error) throw new Error(`organizations: ${removed.error.message}`)
  }
  otherOrg.id = ""
  otherOrg.adaId = ""
}

/** Removes everything this file adds, found by name, so a dead earlier run is cleaned up too. */
async function cleanup() {
  assertLocalStack()
  if (!orgId) return
  await removeOtherOrgs()
  const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  if (error) throw new Error(`donors: ${error.message}`)
  await deleteDonors(((data ?? []) as Array<{ id: string }>).map((d) => d.id))
  const labels = await admin.from("org_donation_options").delete().eq("org_id", orgId).ilike("name", `${PREFIX} %`)
  if (labels.error) throw new Error(`org_donation_options: ${labels.error.message}`)
}

interface DonorRecord {
  id: string
  display_name: string
  external_id: string | null
  email: string | null
  phone: string | null
  city: string | null
  state: string | null
  zip: string | null
  billing_address: string | null
  location_lat: number | null
  location_lng: number | null
  total_lifetime_value: number | string | null
  last_donation_date: string | null
}

/** Everyone this suite brought into the sample organisation, by name. */
async function people(): Promise<DonorRecord[]> {
  const { data, error } = await admin
    .from("donors")
    .select("id, display_name, external_id, email, phone, city, state, zip, billing_address, location_lat, location_lng, total_lifetime_value, last_donation_date")
    .eq("org_id", orgId)
    .ilike("display_name", `${PREFIX} %`)
    .order("display_name")
  if (error) throw new Error(`donors: ${error.message}`)
  return (data ?? []) as DonorRecord[]
}

async function person(name: string): Promise<DonorRecord> {
  const found = (await people()).filter((d) => d.display_name === name)
  expect(found, `exactly one "${name}"`).toHaveLength(1)
  return found[0]
}

interface GiftRecord {
  amount: number | string
  date: string
  payment_method: string | null
  memo: string | null
  source: string | null
  fund_id: string | null
}

/** Every gift of one person, oldest first (paged: PostgREST stops a plain read at 1,000 rows). */
async function giftsOf(donorId: string): Promise<GiftRecord[]> {
  const all: GiftRecord[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("donations")
      .select("amount, date, payment_method, memo, source, fund_id")
      .eq("donor_id", donorId)
      .order("date")
      .order("id")
      .range(from, from + 999)
    if (error) throw new Error(`donations: ${error.message}`)
    all.push(...((data ?? []) as GiftRecord[]))
    if ((data ?? []).length < 1000) return all
  }
}

const sumCents = (gifts: Array<{ amount: number | string }>) => gifts.reduce((sum, g) => sum + cents(Number(g.amount)), 0)

/** The other organisation's namesake, exactly as it was made. */
async function expectOtherOrgUntouched() {
  const { data, error } = await admin.from("donors").select("id, display_name, phone, external_id").eq("org_id", otherOrg.id).order("display_name")
  if (error) throw new Error(`donors: ${error.message}`)
  expect(data).toEqual([
    { id: otherOrg.adaId, display_name: ADA.name, phone: "000-0000", external_id: ADA.id },
    expect.objectContaining({ display_name: ELSEWHERE.name, external_id: ELSEWHERE.id }),
  ])
  const gifts = await admin.from("donations").select("id", { count: "exact", head: true }).eq("org_id", otherOrg.id)
  expect(gifts.count).toBe(0)
  const labels = await admin.from("org_donation_options").select("id", { count: "exact", head: true }).eq("org_id", otherOrg.id)
  expect(labels.count).toBe(0)
}

// ── The screen ──────────────────────────────────────────────────────────────

const section = (page: Page) => page.getByRole("region", { name: "Bring in a spreadsheet" })
const summary = (page: Page) => section(page).getByTestId("import-summary")
const warning = (page: Page) => section(page).getByTestId("import-warning")
const resultLines = (page: Page) => section(page).getByTestId("import-result").getByRole("listitem")

async function openSteps(page: Page) {
  // The frame checks QuickBooks once per browser session on its own; nothing to check here.
  await page.addInitScript(() => window.sessionStorage.setItem("qb_auto_sync_done", "1"))
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(PAGE_URL)
  await section(page).getByRole("button", { name: "Choose a file", exact: true }).click()
  await expect(section(page).getByText("Upload CSV", { exact: true })).toBeVisible()
}

/** Chooses a file and goes to the review step. Every column is expected to match itself. */
async function chooseFile(page: Page, name: string, text: string, mode: "donors" | "donations") {
  if (mode === "donations") {
    await section(page).getByRole("button", { name: /^Donations history/ }).click()
  }
  await section(page).locator('input[type="file"]').setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text, "utf8") })
  await expect(section(page).getByText("Match each CSV column", { exact: false })).toBeVisible()
  await section(page).getByRole("button", { name: "Review", exact: true }).click()
  await expect(summary(page)).toBeVisible()
}

/** A review screenshot of the page as it is, in light and then in dark, left in light. */
async function bothThemes(page: Page, name: string) {
  await reviewShot(page, name, true)
  // Colours fade over 150ms; without this the dark picture catches buttons and table text halfway.
  const still = await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important}" })
  const setDark = (dark: boolean) =>
    page.evaluate((on) => {
      document.documentElement.classList.toggle("dark", on)
      document.documentElement.style.colorScheme = on ? "dark" : "light"
    }, dark)
  await setDark(true)
  await reviewShot(page, `${name}-dark`, true)
  await setDark(false)
  await still.evaluate((el) => (el as Element).remove())
}

/** A request that sends a batch of rows (a server action posted from this page). */
const isAction = (route: Route) => route.request().method() === "POST" && Boolean(route.request().headers()["next-action"])

async function downloadedText(page: Page): Promise<string> {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    section(page).getByRole("button", { name: "Download these rows", exact: true }).click(),
  ])
  const path = await file.path()
  return readFileSync(path, "utf8")
}

// ── Tests ───────────────────────────────────────────────────────────────────

test.describe.configure({ mode: "serial" })

test.describe("bringing in a spreadsheet", () => {
  test.beforeAll(async () => {
    test.setTimeout(180_000)
    assertLocalStack()
    orgId = await sampleOrgId()
    ensureReviewDir()

    const { data, error } = await admin.from("org_features").select("enabled").eq("org_id", orgId).eq("feature_key", "experience_v2").maybeSingle()
    if (error) throw new Error(error.message)
    priorV2 = data ? Boolean((data as { enabled: boolean | null }).enabled) : null

    await cleanup()
    await setFeature(orgId, "experience_v2", true)

    // Another organisation with the same person (same name, email and ID) and one of its own.
    const made = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (made.error || !made.data) throw new Error(`organizations: ${made.error?.message}`)
    otherOrg.id = (made.data as { id: string }).id
    const theirs = await admin
      .from("donors")
      .insert([
        { org_id: otherOrg.id, donor_type: "individual", display_name: ADA.name, email: ADA.email, external_id: ADA.id, phone: "000-0000" },
        { org_id: otherOrg.id, donor_type: "individual", display_name: ELSEWHERE.name, external_id: ELSEWHERE.id },
      ])
      .select("id, display_name")
    if (theirs.error || !theirs.data) throw new Error(`donors: ${theirs.error?.message}`)
    otherOrg.adaId = (theirs.data as Array<{ id: string; display_name: string }>).find((d) => d.display_name === ADA.name)?.id ?? ""
  })

  test.afterAll(async () => {
    test.setTimeout(180_000)
    assertLocalStack()
    if (!orgId) return
    try {
      await cleanup()
    } finally {
      if (priorV2 === null) await admin.from("org_features").delete().eq("org_id", orgId).eq("feature_key", "experience_v2")
      // Every other suite starts from v1.
      await setFeature(orgId, "experience_v2", false)
    }
  })

  test.beforeEach(async ({ page }) => {
    test.setTimeout(240_000)
    await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  })

  test("a donors file with $ amounts, US dates and a person on three rows comes in as the review says", async ({ page }) => {
    await openSteps(page)
    await chooseFile(page, "zz23-donors.csv", DONORS_FILE, "donors")

    // The review says what will happen, in the numbers that are then saved.
    await expect(summary(page)).toHaveText("3 people and 3 gifts will be brought in.")
    await expect(warning(page)).toHaveText("2 gifts won't come in (the people still will), and 1 row will be left out.")
    await expect(section(page).getByText('Row 5: "(25.00)" is a refund or a negative amount.')).toBeVisible()
    await expect(section(page).getByText("Row 8: The row has no name.")).toBeVisible()
    await bothThemes(page, "import-review-donors")

    // The file of rows that will not come in: the spreadsheet's own row numbers, and why.
    const file = await downloadedText(page)
    const lines = file.replace(/^﻿/, "").split("\n")
    expect(lines[0]).toBe("Row,What happened,Why,Account Number,Name,Primary Email Address,Primary Phone Number,Primary City,Primary State,Primary ZIP Code,Amount,Date,Method,Note")
    expect(lines).toHaveLength(4)
    expect(lines[1]).toContain("5,\"Gift left out, person kept\"")
    expect(lines[2]).toContain("6,\"Gift left out, person kept\"")
    expect(lines[3].startsWith("8,Row left out,The row has no name.")).toBe(true)

    await section(page).getByRole("button", { name: "Bring in 3 people", exact: true }).click()
    await expect(resultLines(page)).toHaveText(["3 people added", "3 gifts added", "1 row left out", "2 gifts left out"])
    await bothThemes(page, "import-result-donors")

    // One Ada, with what the first row said about her.
    expect((await people()).map((d) => d.display_name)).toEqual([ADA.name, BO.name, CY.name])
    const ada = await person(ADA.name)
    expect(ada).toMatchObject({ external_id: ADA.id, email: ADA.email, phone: "555-0101", city: "Bismarck", state: "ND", zip: "58501" })
    expect(cents(Number(ada.total_lifetime_value))).toBe(cents(1334.56))
    expect(ada.last_donation_date).toBe("2024-05-15")

    // Three gifts: the amounts and days as written, the methods understood, the repeated note numbered.
    expect(await giftsOf(ada.id)).toEqual([
      { amount: 1234.56, date: "2024-03-15", payment_method: "credit_card", memo: "Monthly gift", source: "csv_import", fund_id: null },
      { amount: 50, date: "2024-04-15", payment_method: "credit_card", memo: "Monthly gift (2)", source: "csv_import", fund_id: null },
      { amount: 50, date: "2024-05-15", payment_method: "ach", memo: "Monthly gift (3)", source: "csv_import", fund_id: null },
    ])
    // The refund and the bad date cost only the gift.
    expect(await giftsOf((await person(BO.name)).id)).toEqual([])
    expect(await giftsOf((await person(CY.name)).id)).toEqual([])
    await expectOtherOrgUntouched()
  })

  test("the same file again adds nothing", async ({ page }) => {
    await openSteps(page)
    await chooseFile(page, "zz23-donors.csv", DONORS_FILE, "donors")
    await section(page).getByRole("button", { name: "Bring in 3 people", exact: true }).click()
    await expect(resultLines(page)).toHaveText(["Nothing new to add", "3 gifts were already in Vantage", "1 row left out", "2 gifts left out"])

    expect((await people()).map((d) => d.display_name)).toEqual([ADA.name, BO.name, CY.name])
    const ada = await person(ADA.name)
    expect(await giftsOf(ada.id)).toHaveLength(3)
    expect(cents(Number(ada.total_lifetime_value))).toBe(cents(1334.56))
  })

  test("a file with only a name and a gift never blanks what Vantage already knows", async ({ page }) => {
    await openSteps(page)
    await chooseFile(page, "zz23-narrow.csv", NARROW_FILE, "donors")
    await expect(summary(page)).toHaveText("1 person and 1 gift will be brought in.")
    await expect(warning(page)).toHaveCount(0)
    await section(page).getByRole("button", { name: "Bring in 1 person", exact: true }).click()
    await expect(resultLines(page)).toHaveText(["1 gift added"])

    const ada = await person(ADA.name)
    expect(ada).toMatchObject({ email: ADA.email, phone: "555-0101", city: "Bismarck", state: "ND", zip: "58501" })
    expect(cents(Number(ada.total_lifetime_value))).toBe(cents(1409.56))
    expect(await giftsOf(ada.id)).toHaveLength(4)
  })

  test("a gift history of 1,200 rows goes in over several requests and adds up to the file", async ({ page }) => {
    const { text, gifts } = historyFile()
    await openSteps(page)
    await chooseFile(page, "zz23-history.csv", text, "donations")

    await expect(summary(page)).toHaveText("1,202 gifts will be brought in.")
    await expect(warning(page)).toHaveText("2 rows will be left out.")
    await expect(section(page).getByText(`This file names 1 fund that isn't in Vantage yet. It will be added: ${FUND}.`)).toBeVisible()
    await bothThemes(page, "import-review-history")

    let requests = 0
    await page.route("**/settings**", async (route) => {
      if (isAction(route)) requests++
      await route.continue()
    })
    await section(page).getByRole("button", { name: "Bring in 1,202 gifts", exact: true }).click()
    await expect(section(page).getByText(/Bringing in [\d,]+ of 1,202 rows/)).toBeVisible()
    await expect(section(page).getByRole("button", { name: "Close", exact: true })).toBeDisabled()
    await reviewShot(page, "import-progress", true)

    await expect(resultLines(page)).toHaveText(["1,200 gifts added", "4 rows left out"], { timeout: 180_000 })
    expect(requests).toBe(3) // 500 + 500 + 202
    await expect(section(page).getByText(`Added 1 fund: ${FUND}.`)).toBeVisible()
    await expect(section(page).getByText(`Row 1204: No one in Vantage matches "${PREFIX} Nobody Known".`, { exact: false })).toBeVisible()
    await bothThemes(page, "import-result-history")

    const file = (await downloadedText(page)).replace(/^﻿/, "").split("\n")
    expect(file).toHaveLength(5)
    expect(file.slice(1).map((line) => line.split(",")[0])).toEqual(["1202", "1203", "1204", "1205"])
    expect(file[4]).toContain(`No one in Vantage matches ""${ELSEWHERE.id}""`)

    // Every gift in the file is in Vantage once, on the right person, and the totals add up.
    const fund = await admin.from("org_donation_options").select("id").eq("org_id", orgId).eq("type", "fund").eq("name", FUND)
    expect(fund.data).toHaveLength(1)
    const fundId = (fund.data as Array<{ id: string }>)[0].id

    const earlier = { ada: cents(1409.56), bo: 0, cy: 0 }
    for (const [who, name] of [["ada", ADA.name], ["bo", BO.name], ["cy", CY.name]] as const) {
      const donor = await person(name)
      const inFile = gifts.filter((g) => g.donor === who)
      const stored = (await giftsOf(donor.id)).filter((g) => g.date >= "2019-01-01" && g.date <= "2022-12-31")
      expect(stored, `${name}: gifts from the history file`).toHaveLength(inFile.length)
      expect(sumCents(stored)).toBe(sumCents(inFile))
      expect(stored.every((g) => g.source === "csv_import")).toBe(true)
      expect(stored.map((g) => g.date)).toEqual(inFile.map((g) => g.iso).sort())
      // Half the rows name the fund, and half carry the same note, numbered from the second on.
      expect(stored.filter((g) => g.fund_id === fundId)).toHaveLength(inFile.length / 2)
      expect(new Set(stored.filter((g) => g.memo).map((g) => g.memo)).size).toBe(inFile.length / 2)
      expect(cents(Number(donor.total_lifetime_value))).toBe(earlier[who] + sumCents(inFile))
    }
    await expectOtherOrgUntouched()
  })

  test("an import that stops partway picks up where it left off, with nothing added twice", async ({ page }) => {
    const { text, total } = retryFile()
    const bo = await person(BO.name)
    const before = await giftsOf(bo.id)

    // The screen waits a minute before it sends a lost request again; the test moves the clock.
    await page.clock.install()
    await openSteps(page)
    await chooseFile(page, "zz23-retry.csv", text, "donations")
    await expect(summary(page)).toHaveText("1,100 gifts will be brought in.")
    await page.waitForLoadState("networkidle")

    // The second request reaches the server and is saved, but its answer is lost. The screen's
    // own second try is lost too. That is the worst case: rows saved that the screen never heard about.
    let requests = 0
    await page.route("**/settings**", async (route) => {
      if (!isAction(route)) return route.continue()
      requests++
      if (requests === 2) {
        await route.fetch()
        return route.abort()
      }
      if (requests === 3) return route.abort()
      return route.continue()
    })
    await section(page).getByRole("button", { name: "Bring in 1,100 gifts", exact: true }).click()

    // It does not send again at once: the lost request may still be saving its rows.
    const waiting = section(page).getByText(
      "Lost touch with Vantage for a moment. Waiting a minute before trying again, so nothing is added twice. Keep this page open.",
      { exact: true }
    )
    await expect(waiting).toBeVisible({ timeout: 120_000 })
    await page.waitForTimeout(2_000)
    expect(requests).toBe(2)
    await page.clock.fastForward("01:01")

    const stopped = section(page).getByText("The import stopped after 500 of 1,100 rows.", { exact: false })
    await expect(stopped).toBeVisible({ timeout: 120_000 })
    await expect(stopped).toHaveText(
      "The import stopped after 500 of 1,100 rows. Those rows are saved. Try again to bring in the rest; nothing will be added twice."
    )
    const again = section(page).getByRole("button", { name: "Try again", exact: true })
    await expect(again).toBeFocused()
    await bothThemes(page, "import-stopped")

    await again.click()
    await expect(waiting).toBeVisible()
    await page.waitForTimeout(2_000)
    expect(requests).toBe(3)
    await page.clock.fastForward("01:01")
    // The 500 whose answer was lost are found already there, not added again.
    await expect(resultLines(page)).toHaveText(["600 gifts added", "500 gifts were already in Vantage"], { timeout: 180_000 })
    expect(requests).toBe(5)

    const after = await giftsOf(bo.id)
    expect(after).toHaveLength(before.length + RETRY_GIFTS)
    expect(sumCents(after)).toBe(sumCents(before) + total)
    expect(cents(Number((await person(BO.name)).total_lifetime_value))).toBe(sumCents(after))
    await expectOtherOrgUntouched()
  })

  test("a new street address leaves the old map pin, and nothing else about the person changes", async ({ page }) => {
    const before = await person(ADA.name)
    const pinned = await admin.from("donors").update({ location_lat: 46.8083, location_lng: -100.7837 }).eq("id", before.id)
    if (pinned.error) throw new Error(`donors: ${pinned.error.message}`)

    await openSteps(page)
    await chooseFile(page, "zz23-moved.csv", csv([["Account Number", "Name", "Primary Street"], [ADA.id, ADA.name, `1 ${PREFIX} Nowhere Lane`]]), "donors")
    await section(page).getByRole("button", { name: "Bring in 1 person", exact: true }).click()
    await expect(resultLines(page)).toHaveText(["1 person updated"])

    // The address could not be placed (no map key here), so the pin for the old address is gone
    // rather than left where the person no longer lives.
    const ada = await person(ADA.name)
    expect(ada).toMatchObject({
      billing_address: `1 ${PREFIX} Nowhere Lane`,
      location_lat: null,
      location_lng: null,
      email: ADA.email,
      phone: "555-0101",
      city: "Bismarck",
      state: "ND",
      zip: "58501",
    })
    expect(ada.total_lifetime_value).toBe(before.total_lifetime_value)
  })

  test("the same steps in the v1 Settings page read the file the same way", async ({ page }) => {
    await setFeature(orgId, "experience_v2", false)
    try {
      await page.addInitScript(() => window.sessionStorage.setItem("qb_auto_sync_done", "1"))
      await page.setViewportSize({ width: 1440, height: 1000 })
      await page.goto(PAGE_URL)
      const card = page.locator('[data-slot="card"]').filter({ hasText: "CSV Import" })
      await expect(card.getByText("Upload CSV", { exact: true })).toBeVisible()

      await card.locator('input[type="file"]').setInputFiles({ name: "zz23-donors.csv", mimeType: "text/csv", buffer: Buffer.from(DONORS_FILE, "utf8") })
      await card.getByRole("button", { name: "Review", exact: true }).click()
      await expect(card.getByTestId("import-summary")).toHaveText("3 people and 3 gifts will be brought in.")
      await expect(card.getByTestId("import-warning")).toHaveText("2 gifts won't come in (the people still will), and 1 row will be left out.")
      await bothThemes(page, "import-v1-review")

      // Everything in this file is in Vantage already, so nothing is added.
      await card.getByRole("button", { name: "Bring in 3 people", exact: true }).click()
      await expect(card.getByTestId("import-result").getByRole("listitem")).toHaveText([
        "Nothing new to add",
        "3 gifts were already in Vantage",
        "1 row left out",
        "2 gifts left out",
      ])
      await bothThemes(page, "import-v1-result")
      expect((await people()).map((d) => d.display_name)).toEqual([ADA.name, BO.name, CY.name])
    } finally {
      await setFeature(orgId, "experience_v2", true)
    }
  })
})
