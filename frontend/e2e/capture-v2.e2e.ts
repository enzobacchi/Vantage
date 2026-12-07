import { expect, test, type Locator, type Page } from "@playwright/test"

import { followUpTimestamp } from "@/lib/capture/dates"
import { readerInputContainsNames } from "@/lib/capture/redact"
import { confirmDonorsInOrg, loadCapturePeople, loadDueCheckIns, loadIndexPeople } from "@/lib/capture/service"
import { touchpointLabel } from "@/lib/home/derive"
import { addDays, localDate } from "@/lib/home/week"
import { loadTouchpointKinds, logTouchpoint } from "@/lib/meter/log-touchpoint"
import { pointsForKind } from "@/lib/meter/rules"
import { setMeterCapacity } from "@/lib/meter/service"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Capture (the review window) against the local stack. NOT RUN when it was written:
 * run it from `frontend/` with the local stack up (see CLAUDE.md → Commands).
 *
 * Entry point: Stage B wires `CaptureWindow` into the v2 search window (`components/command-menu.tsx`),
 * so every test opens it the way a person does: Cmd+K, type the note, the "Log this" row, Enter.
 * Until Stage B is in, `openCapture` fails at the "Log this" row.
 *
 * Reader: every request from these pages carries `x-vantage-capture-test: fixed-reader`, so the note
 * is read by the deterministic rules in `lib/capture/reader.ts` (no model, no API key). That reader
 * makes one touchpoint per sentence that names a person, takes the kind from words like "coffee",
 * "called" or "texted", a "remember …" part, and a follow-up from "follow up in two weeks" or
 * "follow up tomorrow". A sentence with no known name gives a "missing" card when a capitalised word
 * follows a contact verb ("Coffee with Quentin"), as the model reports someone not in the list, and is
 * skipped otherwise.
 *
 * People: "Zz14 ..." in the sample organisation, and one in a temporary second organisation. Notes
 * type the full display name ("Zz14 Vanessa Hart"), which the name index matches as one phrase, or
 * "Mabel" alone (two people; the sample data has no Mabel) for the "Which Mabel?" choice, and "Ruth" alone (about a hundred in the sample) for the five-person cap. Everything is removed afterwards, also after
 * a failure. `touchpoint_meter` goes back to what it was; `experience_v2` is left off, as every other
 * suite expects.
 */

const PREFIX = "Zz14"
const OTHER_ORG = `${PREFIX} Other Organisation`
const VANESSA = `${PREFIX} Vanessa Hart`
const MABEL_MILLER = `${PREFIX} Mabel Miller`
const MABEL_BAKER = `${PREFIX} Mabel Baker`
const CARL = `${PREFIX} Carl Check`
const ELSEWHERE = `${PREFIX} Olive Elsewhere`
const CHECK_IN_SUBJECT = "Call about the pledge"
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter"] as const
const FIXED_READER = { "x-vantage-capture-test": "fixed-reader" }
const PLACEHOLDER = "Tell Scout what happened, or ask anything"
const WIDTHS = [375, 768, 1024, 1440]

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)
const TOMORROW = addDays(TODAY, 1)
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

type Key = "vanessa" | "mabelMiller" | "mabelBaker" | "carl"

let orgId = ""
let otherOrgId = ""
let ownerId = ""
let elsewhereId = ""
const ids: Partial<Record<Key, string>> = {}
const created = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()
let coffeePoints = 0
let kinds: Awaited<ReturnType<typeof loadTouchpointKinds>> = []
/** Meter fixture: Vanessa's meter holds one coffee of two. */
let vanessaCapacity = 0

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
    const { error } = await admin.from("organizations").delete().eq("id", org.id)
    if (error) throw new Error(`organizations: ${error.message}`)
  }
  const found = new Set<string>(created)
  const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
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

async function touch(donorId: string, kind: string, iso: string, extra: { status?: "pending" | "completed"; subject?: string } = {}) {
  const result = await logTouchpoint(admin, { orgId, userId: ownerId, donorId, kind, content: `${PREFIX} ${kind}`, date: iso, ...extra })
  if (!result.ok) throw new Error(result.message)
  return result.interaction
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

  await cleanup()
  for (const key of FEATURE_KEYS) await setFeature(orgId, key, true)

  const email = process.env.SEED_OWNER_EMAIL
  const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (usersError) throw new Error(usersError.message)
  const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
  if (!owner) throw new Error("Sample owner not found")
  ownerId = owner.id

  kinds = await loadTouchpointKinds(admin, orgId)
  coffeePoints = pointsForKind(kinds, "coffee")
  if (coffeePoints < 3) throw new Error(`The "coffee" touchpoint is worth ${coffeePoints} points; the meter fixture needs 3 or more`)

  ids.vanessa = await insertDonor({ display_name: VANESSA, city: "Franklin", state: "TN" })
  ids.mabelMiller = await insertDonor({
    display_name: MABEL_MILLER,
    city: "Springfield",
    last_donation_date: `${Number(TODAY.slice(0, 4)) - 1}-10-05`,
    last_donation_amount: 250,
  })
  ids.mabelBaker = await insertDonor({ display_name: MABEL_BAKER, city: "Dayton" })
  ids.carl = await insertDonor({ display_name: CARL, city: "Nashville" })

  // A gift for Mabel Miller, so "last gave $250 in October" has something to read.
  {
    const { error } = await admin
      .from("donations")
      .insert({ org_id: orgId, donor_id: idOf("mabelMiller"), amount: 250, date: `${Number(TODAY.slice(0, 4)) - 1}-10-05` })
    if (error) throw new Error(`donations: ${error.message}`)
  }

  // Vanessa's meter: room for two coffees, one already logged, so the one in the note fills it.
  vanessaCapacity = 2 * coffeePoints
  {
    const cap = await setMeterCapacity(admin, { orgId, donorId: idOf("vanessa"), userId: ownerId, capacity: vanessaCapacity })
    if (!cap.ok) throw new Error(cap.message)
    await touch(idOf("vanessa"), "coffee", daysAgoIso(2))
  }

  // Carl has one open follow-up due today: the card offers to tick it.
  await touch(idOf("carl"), "task", followUpTimestamp(TODAY), { status: "pending", subject: CHECK_IN_SUBJECT })

  // Another organisation with one person and an open follow-up the signed-in user must never see.
  {
    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !org) throw new Error(`organizations: ${error?.message}`)
    otherOrgId = (org as { id: string }).id
    elsewhereId = await insertDonor({ display_name: ELSEWHERE, city: "Elsewhere" }, otherOrgId)
    const task = await logTouchpoint(admin, {
      orgId: otherOrgId,
      userId: null,
      donorId: elsewhereId,
      kind: "task",
      status: "pending",
      subject: "Elsewhere check-in",
      content: "",
      date: followUpTimestamp(TODAY),
    })
    if (!task.ok) throw new Error(`task (other org): ${task.message}`)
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
  await page.setExtraHTTPHeaders(FIXED_READER)
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  // "Ask Scout" would ask a model: answer with an empty stream. Only the POST; history stays real.
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
      : route.continue()
  )
})

test.describe.configure({ mode: "serial" })

/* ───────── Page helpers ───────── */

const win = (page: Page) => page.getByTestId("capture-window")
const cards = (page: Page) => win(page).getByTestId("capture-card")
const cardOf = (page: Page, position: number, total: number) =>
  win(page).getByRole("group", { name: new RegExp(`^Touchpoint ${position} of ${total},`) })
const line = (page: Page) => win(page).getByTestId("capture-line")
const saveButton = (page: Page) => win(page).getByTestId("capture-save")
const searchWindow = (page: Page) => page.getByRole("dialog").filter({ has: page.getByPlaceholder(PLACEHOLDER) })

async function openSearch(page: Page) {
  const search = searchWindow(page)
  await expect(async () => {
    if (!(await search.isVisible())) await page.keyboard.press("ControlOrMeta+k")
    await expect(search).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

/** Cmd+K, the note, the "Log this" row, Enter: how a person gets here (wired in Stage B). */
async function openCapture(page: Page, text: string, width = 1280) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto("/dashboard")
  await page.waitForLoadState("networkidle")
  await openSearch(page)
  await page.getByPlaceholder(PLACEHOLDER).fill(text)
  await expect(searchWindow(page).getByRole("option", { name: /^Log this/ })).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Enter")
  await expect(win(page)).toBeVisible()
}

/** Opens the window with the note and waits for Scout's line (the cards have arrived). */
async function readNote(page: Page, text: string, width = 1280) {
  await openCapture(page, text, width)
  await expect(line(page)).toBeVisible()
}

const NOTE_ONE = `Coffee with ${VANESSA}.`
const NOTE_THREE = `Coffee with ${VANESSA}. Called ${CARL}, remember that his dog is sick. Texted ${MABEL_MILLER}, follow up in two weeks.`
const NOTE_SAVE = `Coffee with ${VANESSA}, remember that she loves hiking. Called ${CARL}, follow up tomorrow.`
const NOTE_MABEL = "Coffee with Mabel."
/** The sample data has about a hundred Ruths: more than "Which Ruth?" lists. */
const NOTE_MANY_RUTHS = "Coffee with Ruth."

async function interactionsOf(donorId: string) {
  const { data, error } = await admin
    .from("interactions")
    .select("id, type, status, content, subject, date, created_at, created_by, points, touchpoint_type")
    .eq("org_id", orgId)
    .eq("donor_id", donorId)
    .order("created_at")
  if (error) throw new Error(error.message)
  return (data ?? []) as Array<{
    id: string
    type: string
    status: string | null
    content: string
    subject: string | null
    date: string
    created_at: string
    created_by: string | null
    points: number
    touchpoint_type: string | null
  }>
}

async function notesOf(donorId: string) {
  const { data, error } = await admin.from("donor_notes").select("id, note, created_at").eq("donor_id", donorId)
  if (error) throw new Error(error.message)
  return (data ?? []) as Array<{ id: string; note: string; created_at: string }>
}

const sameInstant = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime()

async function noSidewaysScroll(page: Page, where: string) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const dialog = document.querySelector('[data-testid="capture-window"]')
          return {
            page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            dialog: dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
          }
        }),
      { message: `sideways scroll ${where}` }
    )
    .toEqual({ page: 0, dialog: 0 })
}

async function chooseKind(card: Locator, label: RegExp) {
  await card.getByTestId("card-kind").click()
  await card.page().getByRole("menuitemradio", { name: label }).first().click()
}

/* ───────── 1. The fixed reader ───────── */

test("the fixed reader is in use, and what it was given holds none of the test people's names", async ({ page }) => {
  // The read's answer carries `readerInput` only for the fixed reader: watch for it on the wire.
  const answered = page.waitForResponse(async (res) => {
    if (res.request().method() !== "POST" || !res.request().headers()["next-action"]) return false
    return (await res.text().catch(() => "")).includes('"readerInput"')
  })
  await readNote(page, NOTE_THREE)
  const body = await (await answered).text()
  const match = /"readerInput":("(?:[^"\\]|\\.)*")/.exec(body)
  expect(match, "the read returned readerInput").not.toBeNull()
  const readerInput = JSON.parse((match as RegExpExecArray)[1]) as string

  expect(readerInput).toContain("[PERSON_1]")
  const people = [VANESSA, CARL, MABEL_MILLER, MABEL_BAKER].map((displayName, i) => ({ id: String(i), displayName }))
  expect(readerInputContainsNames(readerInput, people)).toEqual([])
  for (const word of ["Vanessa", "Hart", "Carl", "Check", "Miller", "Zz14"]) expect(readerInput).not.toContain(word)
})

/* ───────── 2. A note becomes cards ───────── */

test("a three-touchpoint note becomes three cards with the right kinds, in the order written", async ({ page }) => {
  await readNote(page, NOTE_THREE)
  await expect(cards(page)).toHaveCount(3)
  await expect(line(page)).toHaveText("I heard three touchpoints. All three are ready to save.")

  const first = cardOf(page, 1, 3)
  const second = cardOf(page, 2, 3)
  const third = cardOf(page, 3, 3)
  await expect(first).toContainText(VANESSA)
  await expect(second).toContainText(CARL)
  await expect(third).toContainText(MABEL_MILLER)
  await expect(first.getByTestId("card-kind")).toContainText(touchpointLabel(kinds, "coffee", "meeting"))
  await expect(second.getByTestId("card-kind")).toContainText(touchpointLabel(kinds, "call", "call"))
  await expect(third.getByTestId("card-kind")).toContainText(touchpointLabel(kinds, "text", "note"))
  await expect(second.getByTestId("card-remember-text")).toHaveText("his dog is sick")
  await expect(third.getByTestId("card-follow-up-text")).toContainText("Follow up on")

  // Carl's open check-in is offered, ticked.
  await expect(second.getByRole("checkbox")).toBeChecked()
  await expect(second).toContainText(CHECK_IN_SUBJECT)
  // Vanessa's one coffee fills her meter.
  await expect(first.getByTestId("card-meter")).toContainText("Ready to ask")
  await expect(first.getByTestId("card-meter")).toContainText(`of ${vanessaCapacity}, now full`)
  // One filled button: Save.
  await expect(saveButton(page)).toHaveText("Save all three")
  await expect(win(page).getByTestId("capture-read")).toHaveText("Read it again")
})

/* ───────── 3. Which Ruth? ───────── */

test('"Which Mabel?" blocks Save until a choice is made, and "Not the right Mabel" reopens it', async ({ page }) => {
  await readNote(page, NOTE_MABEL)
  await expect(line(page)).toHaveText("I heard one touchpoint. It needs your eye.")
  const card = cardOf(page, 1, 1)
  await expect(card.getByRole("heading", { name: "Which Mabel?" })).toBeVisible()
  await expect(card.getByRole("radio")).toHaveCount(3) // two people and "Someone else"
  await expect(card).toContainText("Springfield")
  await expect(card).toContainText("Dayton")
  await expect(card).toContainText("last gave $250 in October")
  await expect(saveButton(page)).toBeDisabled()
  await expect(win(page).getByTestId("capture-blocked")).toHaveText("Choose which Mabel first.")

  await card.getByText(MABEL_MILLER, { exact: true }).click()
  await expect(card.getByTestId("card-name")).toHaveText(MABEL_MILLER)
  await expect(saveButton(page)).toBeEnabled()
  await expect(line(page)).toHaveText("I heard one touchpoint. It's ready to save.")

  await card.getByRole("button", { name: "Not the right Mabel" }).click()
  await expect(card.getByRole("heading", { name: "Which Mabel?" })).toBeVisible()
  await card.getByText(MABEL_BAKER, { exact: true }).click()
  await expect(card.getByTestId("card-name")).toHaveText(MABEL_BAKER)
})

test('"Which Ruth?" lists five people when a hundred match, and says how to reach the rest', async ({ page }) => {
  await readNote(page, NOTE_MANY_RUTHS)
  const card = cardOf(page, 1, 1)
  await expect(card.getByRole("heading", { name: "Which Ruth?" })).toBeVisible()
  await expect(card.getByRole("radio")).toHaveCount(6) // five people and "Someone else"
  await expect(card.getByTestId("which-more")).toHaveText(
    /^The 5 you were in touch with most recently, of \d+ named Ruth\. For anyone else, choose Someone else and type their full name\.$/,
  )
  await expect(card.getByRole("radiogroup")).toHaveAttribute("aria-describedby", /-more$/)
})

/* ───────── 4. Nothing heard, and the person search ───────── */

test("an unknown name says \"I can't find …\" with search; \"Someone else\" finds a person and matches the card", async ({ page }) => {
  // Someone not in the list: a missing card with the search, and Save blocked until a person is chosen.
  await readNote(page, "Coffee with Quentin today.")
  await expect(cards(page)).toHaveCount(1)
  await expect(win(page).getByText("I can't find Quentin.")).toBeVisible()
  await expect(cardOf(page, 1, 1).getByRole("combobox", { name: "Find a person" })).toBeVisible()
  await expect(saveButton(page)).toBeDisabled()
  await page.keyboard.press("Escape")
  await expect(win(page)).toHaveCount(0)

  // Nothing named at all: nothing heard, with Ask Scout instead.
  await readNote(page, "Admin and reports all day.")
  await expect(line(page)).toHaveText("I didn't hear a touchpoint in that.")
  await expect(cards(page)).toHaveCount(0)
  await expect(win(page).getByRole("button", { name: "Ask Scout instead" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(win(page)).toHaveCount(0)

  // The person search, reached from "Which Mabel?" → "Someone else".
  await readNote(page, NOTE_MABEL)
  const card = cardOf(page, 1, 1)
  await card.getByText("Someone else", { exact: true }).click()
  const find = card.getByRole("combobox", { name: "Find a person" })
  await expect(find).toBeVisible()
  await find.fill("Zz14 Vanessa")
  await expect(card.getByRole("option", { name: VANESSA })).toBeVisible()
  expect(await card.getByRole("option").count()).toBeLessThanOrEqual(8)
  await card.getByRole("option", { name: VANESSA }).click()
  await expect(card.getByTestId("card-name")).toHaveText(VANESSA)
  await expect(saveButton(page)).toBeEnabled()

  // A name that is nobody's.
  await card.getByRole("button", { name: "Not the right Mabel" }).click()
  await card.getByText("Someone else", { exact: true }).click()
  await card.getByRole("combobox", { name: "Find a person" }).fill("Zznobodyatall")
  await expect(card.getByText("No one by that name.")).toBeVisible()
})

/* ───────── 5. Editing a card ───────── */

test("Remove and Put it back; edit the kind, the thing to remember and the follow-up", async ({ page }) => {
  await readNote(page, `${NOTE_ONE} Called ${CARL}.`)
  await expect(cards(page)).toHaveCount(2)

  // Remove, then put it back.
  await cardOf(page, 2, 2).getByTestId("card-remove").click()
  await expect(win(page).getByTestId("card-removed")).toContainText("Card removed")
  await expect(cards(page)).toHaveCount(1)
  await expect(saveButton(page)).toHaveText("Save this one")
  await win(page).getByRole("button", { name: "Put it back" }).click()
  await expect(cards(page)).toHaveCount(2)
  await expect(saveButton(page)).toHaveText("Save both")

  const first = cardOf(page, 1, 2)
  // Kind.
  await chooseKind(first, new RegExp(`^${touchpointLabel(kinds, "call", "call")}`))
  await expect(first.getByTestId("card-kind")).toContainText(touchpointLabel(kinds, "call", "call"))
  // To remember: add, change, remove.
  await expect(first.getByTestId("card-remember-text")).toHaveText("Nothing to remember")
  await first.getByTestId("card-remember").getByRole("button", { name: "Add" }).click()
  await first.getByLabel("To remember").fill("Loves the lake house")
  await first.getByRole("button", { name: "Save", exact: true }).click()
  await expect(first.getByTestId("card-remember-text")).toHaveText("Loves the lake house")
  await first.getByTestId("card-remember").getByRole("button", { name: "Remove" }).click()
  await expect(first.getByTestId("card-remember-text")).toHaveText("Nothing to remember")
  // Follow-up: add with a date and words; the past is refused.
  await first.getByTestId("card-follow-up").getByRole("button", { name: "Add" }).click()
  await first.getByLabel("Follow-up: what").fill("Send the report")
  await first.getByLabel("Follow-up: date").fill(addDays(TODAY, -3))
  await first.getByRole("button", { name: "Save", exact: true }).click()
  await expect(first.getByRole("alert")).toContainText("Choose a date from today on.")
  await first.getByLabel("Follow-up: date").fill(TOMORROW)
  await first.getByRole("button", { name: "Save", exact: true }).click()
  await expect(first.getByTestId("card-follow-up-text")).toContainText("Send the report on")
  await first.getByTestId("card-follow-up").getByRole("button", { name: "Remove" }).click()
  await expect(first.getByTestId("card-follow-up-text")).toHaveText("None")

  // Editing the note marks the result stale.
  await win(page).getByLabel("What happened today").press("End")
  await win(page).getByLabel("What happened today").pressSequentially(" Again.", { delay: 5 })
  await expect(win(page).getByText("You changed the note. Read it again to update the cards.")).toBeVisible()
})

/* ───────── 6 + 7. Save all writes exactly what is shown; Undo takes exactly that back ───────── */

test("Save all writes exactly the rows shown, the profile shows them, and Undo removes exactly those", async ({ page }) => {
  await readNote(page, NOTE_SAVE)
  await expect(cards(page)).toHaveCount(2)
  const vanessa = cardOf(page, 1, 2)
  const carl = cardOf(page, 2, 2)
  await expect(vanessa.getByTestId("card-remember-text")).toHaveText("she loves hiking")
  await expect(carl.getByTestId("card-follow-up-text")).toContainText("Follow up on")
  await expect(carl.getByRole("checkbox")).toBeChecked()
  const vanessaWords = ((await vanessa.getByTestId("card-words").textContent()) ?? "").replace(/[“”]/g, "").trim()
  const carlWords = ((await carl.getByTestId("card-words").textContent()) ?? "").replace(/[“”]/g, "").trim()
  const before = {
    vanessa: (await interactionsOf(idOf("vanessa"))).map((r) => r.id),
    carl: (await interactionsOf(idOf("carl"))).map((r) => r.id),
  }

  await saveButton(page).click()
  const saved = win(page).getByTestId("capture-saved")
  await expect(saved).toBeVisible()
  await expect(saved).toContainText("Saved two touchpoints.")
  await expect(saved).toContainText("Zz14 Vanessa Hart is ready to ask")
  await expect(saved).toContainText("a check-in is set for")
  await expect(saved).toContainText("today's check-in is marked done")

  // Vanessa: one coffee, with its points, the person who saved it, and the words on the card.
  const vRows = (await interactionsOf(idOf("vanessa"))).filter((r) => !before.vanessa.includes(r.id))
  expect(vRows).toHaveLength(1)
  expect(vRows[0]).toMatchObject({ touchpoint_type: "coffee", points: coffeePoints, created_by: ownerId, content: vanessaWords })
  const vNotes = await notesOf(idOf("vanessa"))
  expect(vNotes).toHaveLength(1)
  expect(vNotes[0].note).toBe("she loves hiking")
  expect(sameInstant(vNotes[0].created_at, vRows[0].created_at)).toBe(true)

  // Carl: a call, a follow-up task at noon UTC tomorrow, and the check-in done.
  const cRows = (await interactionsOf(idOf("carl"))).filter((r) => !before.carl.includes(r.id))
  const call = cRows.find((r) => r.type !== "task")
  const task = cRows.find((r) => r.type === "task")
  expect(cRows).toHaveLength(2)
  expect(call).toMatchObject({ touchpoint_type: "call", created_by: ownerId, content: carlWords })
  expect(task?.status).toBe("pending")
  expect(sameInstant(task?.date ?? "", followUpTimestamp(TOMORROW))).toBe(true)
  const checkIn = (await interactionsOf(idOf("carl"))).find((r) => r.subject === CHECK_IN_SUBJECT)
  expect(checkIn?.status).toBe("completed")

  // The profile shows what was saved.
  await page.keyboard.press("Escape")
  await page.goto(`/dashboard/donors/${idOf("vanessa")}`)
  await expect(page.getByTestId("profile-v2")).toContainText("she loves hiking")
  await expect(page.getByTestId("timeline")).toContainText(vanessaWords)
})

test("Undo puts the cards back as they were and removes exactly what was saved, check-in included", async ({ page }) => {
  // Carl's check-in was ticked off by the save above: open it again so this save has one to tick.
  const reopened = await admin
    .from("interactions")
    .update({ status: "pending" })
    .eq("org_id", orgId)
    .eq("donor_id", idOf("carl"))
    .eq("subject", CHECK_IN_SUBJECT)
  if (reopened.error) throw new Error(reopened.error.message)

  await readNote(page, NOTE_SAVE)
  await expect(cards(page)).toHaveCount(2)
  const baseline = {
    vanessa: (await interactionsOf(idOf("vanessa"))).map((r) => r.id).sort(),
    carl: (await interactionsOf(idOf("carl"))).map((r) => r.id).sort(),
    vanessaNotes: (await notesOf(idOf("vanessa"))).length,
  }
  await saveButton(page).click()
  await expect(win(page).getByTestId("capture-saved")).toBeVisible()
  expect((await interactionsOf(idOf("carl"))).find((r) => r.subject === CHECK_IN_SUBJECT)?.status).toBe("completed")

  await win(page).getByTestId("capture-undo").click()
  await expect(win(page).getByTestId("capture-notice")).toHaveText("Undone. Nothing from this note is saved.")
  // The cards are back exactly as they were, and Save is on again.
  await expect(cards(page)).toHaveCount(2)
  await expect(cardOf(page, 2, 2).getByRole("checkbox")).toBeChecked()
  await expect(saveButton(page)).toBeEnabled()

  expect((await interactionsOf(idOf("vanessa"))).map((r) => r.id).sort()).toEqual(baseline.vanessa)
  expect((await interactionsOf(idOf("carl"))).map((r) => r.id).sort()).toEqual(baseline.carl)
  expect((await notesOf(idOf("vanessa"))).length).toBe(baseline.vanessaNotes)
  expect((await interactionsOf(idOf("carl"))).find((r) => r.subject === CHECK_IN_SUBJECT)?.status).toBe("pending")
})

test("a note that is only a plan saves just its follow-up, offers no check-in, and Undo takes it back", async ({ page }) => {
  await readNote(page, `Plan to call ${CARL} tomorrow.`)
  await expect(cards(page)).toHaveCount(1)
  const plan = cards(page).first()
  await expect(line(page)).toHaveText(/I heard a plan for later\. It's ready to save\./)
  await expect(plan.getByTestId("card-plan")).toHaveText("Plan for later · nothing logged")
  await expect(plan.getByTestId("card-kind")).toHaveCount(0)
  await expect(plan.getByTestId("card-meter")).toHaveCount(0)
  await expect(plan.getByTestId("card-remember")).toHaveCount(0)
  // Carl has a check-in due, but a plan is not a contact, so it is not offered.
  await expect(plan.getByRole("checkbox")).toHaveCount(0)
  await expect(plan.getByTestId("card-follow-up-text")).toContainText("Call on")

  const baseline = (await interactionsOf(idOf("carl"))).map((r) => r.id).sort()
  const notesBefore = (await notesOf(idOf("carl"))).length
  const checkInBefore = (await interactionsOf(idOf("carl"))).find((r) => r.subject === CHECK_IN_SUBJECT)?.status

  await saveButton(page).click()
  await expect(win(page).getByTestId("capture-saved")).toContainText("Saved. A check-in is set for")
  const added = (await interactionsOf(idOf("carl"))).filter((r) => !baseline.includes(r.id))
  expect(added).toHaveLength(1)
  expect(added[0]).toMatchObject({ type: "task", status: "pending", subject: "Call", created_by: ownerId })
  expect(sameInstant(added[0].date, followUpTimestamp(TOMORROW))).toBe(true)
  expect((await notesOf(idOf("carl"))).length).toBe(notesBefore)
  expect((await interactionsOf(idOf("carl"))).find((r) => r.subject === CHECK_IN_SUBJECT)?.status).toBe(checkInBefore)

  await win(page).getByTestId("capture-undo").click()
  await expect(win(page).getByTestId("capture-notice")).toHaveText("Undone. Nothing from this note is saved.")
  expect((await interactionsOf(idOf("carl"))).map((r) => r.id).sort()).toEqual(baseline)
})

/* ───────── 8. Discard ───────── */

test("Discard clears the note and the cards; Bring it back restores both", async ({ page }) => {
  await readNote(page, NOTE_THREE)
  await expect(cards(page)).toHaveCount(3)
  await win(page).getByRole("button", { name: "Discard" }).click()
  await expect(win(page).getByTestId("capture-discarded")).toContainText("Nothing was saved.")
  await expect(win(page).getByLabel("What happened today")).toHaveValue("")
  await expect(cards(page)).toHaveCount(0)

  await win(page).getByRole("button", { name: "Bring it back" }).click()
  await expect(win(page).getByLabel("What happened today")).toHaveValue(NOTE_THREE)
  await expect(cards(page)).toHaveCount(3)

  await page.keyboard.press("Escape")
  await expect(win(page)).toHaveCount(0)
})

/* ───────── 9. Meter off ───────── */

test("with touchpoint_meter off, kinds show no points and cards show no meter", async ({ page }) => {
  await setFeature(orgId, "touchpoint_meter", false)
  try {
    await readNote(page, NOTE_ONE)
    const card = cardOf(page, 1, 1)
    await expect(card.getByTestId("card-meter")).toHaveCount(0)
    await expect(card.getByTestId("card-kind")).not.toContainText("+")
    await expect(line(page)).toHaveText("I heard one touchpoint. It's ready to save.")
  } finally {
    await setFeature(orgId, "touchpoint_meter", true)
  }
  // And with it on, the same note shows both.
  await readNote(page, NOTE_ONE)
  const card = cardOf(page, 1, 1)
  await expect(card.getByTestId("card-meter")).toBeVisible()
  await expect(card.getByTestId("card-kind")).toContainText(`+${coffeePoints}`)
})

/* ───────── 10. Keyboard only ───────── */

test("keyboard only: open, type, Enter reads, choose with the arrows, Cmd/Ctrl+Enter saves", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/dashboard")
  await page.waitForLoadState("networkidle")
  await openSearch(page)
  await page.keyboard.type(NOTE_MABEL)
  await expect(searchWindow(page).getByRole("option", { name: /^Log this/ })).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Enter")
  await expect(win(page)).toBeVisible()
  // The note was read at once, and focus is on Scout's line.
  await expect(line(page)).toBeFocused()

  // Tab reaches the list of Mabels; the arrow keys move the choice (and make it).
  await page.keyboard.press("Tab")
  await expect(cardOf(page, 1, 1).getByRole("radio").first()).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(cardOf(page, 1, 1).getByTestId("card-name")).toHaveText(MABEL_MILLER)
  // Focus stays on the card, on the button that reopens the choice.
  await expect(cardOf(page, 1, 1).getByTestId("card-change")).toBeFocused()

  const before = (await interactionsOf(idOf("mabelMiller"))).length
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect(win(page).getByTestId("capture-saved")).toBeVisible()
  expect((await interactionsOf(idOf("mabelMiller"))).length).toBe(before + 1)

  // Focus is on the green line; the next Tab is Undo. Escape closes.
  await expect(win(page).getByTestId("capture-saved")).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(win(page).getByTestId("capture-undo")).toBeFocused()
  await win(page).getByTestId("capture-undo").press("Enter")
  await expect(win(page).getByTestId("capture-notice")).toHaveText("Undone. Nothing from this note is saved.")
  await page.keyboard.press("Escape")
  await expect(win(page)).toHaveCount(0)
})

/* ───────── 11. Widths and themes ───────── */

test("no sideways scroll at 375, 768, 1024 and 1440 in light; screenshots saved", async ({ page }) => {
  for (const width of WIDTHS) {
    await readNote(page, `${NOTE_THREE} ${NOTE_MABEL}`, width)
    await expect(cards(page)).toHaveCount(4)
    await noSidewaysScroll(page, `at ${width}px`)
    const box = await win(page).boundingBox()
    if (width < 768) expect(box?.width).toBe(width) // fills the screen
    else expect(box?.width).toBeLessThanOrEqual(720)
    await reviewShot(page, `capture-${width}-light`)
    await page.keyboard.press("Escape")
  }
})

test.describe("review screenshots, dark", () => {
  test.use({ colorScheme: "dark" })

  test("no sideways scroll at every width in dark; screenshots saved", async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem("theme", "dark"))
    for (const width of WIDTHS) {
      await readNote(page, `${NOTE_THREE} ${NOTE_MABEL}`, width)
      await expect(cards(page)).toHaveCount(4)
      await noSidewaysScroll(page, `at ${width}px (dark)`)
      await reviewShot(page, `capture-${width}-dark`)
      await page.keyboard.press("Escape")
    }
  })
})

/* ───────── 12. Organisation scoping ───────── */

test("another organisation's person never shows: not in a note, not in the search, not to the reads and writes", async ({ page }) => {
  // The reads behind the screen, asked directly for the other organisation's person.
  expect((await confirmDonorsInOrg(admin, orgId, [elsewhereId])).size).toBe(0)
  expect(await loadCapturePeople(admin, orgId, [elsewhereId], kinds, TZ)).toEqual({})
  expect(await loadDueCheckIns(admin, orgId, [elsewhereId], TZ, TODAY)).toEqual({})
  expect((await loadIndexPeople(admin, orgId)).some((p) => p.id === elsewhereId)).toBe(false)
  // And the same reads for their own organisation do find them (so the checks above mean something).
  expect((await confirmDonorsInOrg(admin, otherOrgId, [elsewhereId])).size).toBe(1)
  expect(Object.keys(await loadDueCheckIns(admin, otherOrgId, [elsewhereId], TZ, TODAY))).toEqual([elsewhereId])

  // In a note, typed as a person would (without the "Zz14" test prefix, which every test person here
  // shares and so reads as a first name): nobody in this organisation, so no one is offered.
  await readNote(page, "Coffee with Olive Elsewhere.")
  await expect(cards(page)).toHaveCount(1)
  await expect(win(page).getByText("I can't find Olive.")).toBeVisible()
  await expect(cardOf(page, 1, 1).getByRole("radio")).toHaveCount(0)
  await expect(page.locator("body")).not.toContainText(ELSEWHERE)
  await page.keyboard.press("Escape")

  // In the person search.
  await readNote(page, NOTE_MABEL)
  const card = cardOf(page, 1, 1)
  await card.getByText("Someone else", { exact: true }).click()
  await card.getByRole("combobox", { name: "Find a person" }).fill("Olive Elsewhere")
  await expect(card.getByText("No one by that name.")).toBeVisible()
  await expect(page.locator("body")).not.toContainText(ELSEWHERE)
})

/* ───────── 13. Switch off ───────── */

test("with experience_v2 switched off the capture window is not reachable and the old search window is unchanged", async ({ page }) => {
  await setFeature(orgId, "experience_v2", false)
  try {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto("/dashboard")
    await page.waitForLoadState("networkidle")
    await page.keyboard.press("ControlOrMeta+k")
    const old = page.getByRole("dialog").filter({ has: page.getByPlaceholder("Type a command or search donors...") })
    await expect(old).toBeVisible()
    await page.keyboard.type(NOTE_ONE)
    await expect(old.getByRole("option", { name: /^Log this/ })).toHaveCount(0)
    await expect(win(page)).toHaveCount(0)
    await expect(page.getByText("Tell Scout what happened", { exact: true })).toHaveCount(0)
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }
})
