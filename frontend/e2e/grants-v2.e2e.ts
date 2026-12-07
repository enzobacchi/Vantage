import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { longDate, lowerFirst, monthNear } from "@/lib/donor-profile/format"
import { nextAfterWindow, selectDueSoon } from "@/lib/grants/due"
import { planRepeats, schedulePreview } from "@/lib/grants/schedule"
import { paymentFollowsLine, possessive, summaryLine } from "@/lib/grants/scout"
import {
  changeDueDate,
  deleteGrant,
  deletePayment,
  insertPayment,
  loadDueItems,
  loadGrantRows,
  loadPayments,
  markSent,
  removeDueItem,
  saveGrant,
  updatePayment,
} from "@/lib/grants/service"
import type { DueItem, DueSoonItem, GrantKind, RepeatRule } from "@/lib/grants/types"
import { addDays, addMonths, localDate } from "@/lib/home/week"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Grants (`/dashboard/grants`) against the LOCAL stack only.
 *
 * Covers: the address with the switch off, the empty state, adding a
 * reimbursement contract with a repeating deadline and an award with a one-off
 * deadline that carries a payment, Due soon and Scout's summary, Mark as sent
 * and Undo (award, at once) and with an amount (reimbursement, through the sent
 * window), recording a payment, moving and removing one deadline and changing
 * the note without regenerating the rule, linking a donor, review screenshots,
 * keyboard reach, a section that fails on its own, another organisation's
 * grants (never shown, never changed, even with its ids sent to the server
 * actions), and who may delete a grant.
 *
 * It runs in the sample organisation named by E2E_ORG_NAME, inserts its own
 * funders and people, all named "Zz10 ...", a temporary teammate
 * (zz10-teammate@example.test) and a temporary second organisation
 * ("Zz10 Other Organisation"), and removes them all afterwards (and at the
 * start, in case an earlier run died). `experience_v2` is switched off at the
 * end, as `global-setup` expects.
 *
 * Dates: the server works out "today" in the browser's time zone, and the
 * browser runs on this machine, so every date here is built from this
 * machine's local date with the app's own pure date helpers. No fake clock.
 *
 * The tests run in order and build on each other (serial): the contract and
 * the award made in tests 3 and 4 are used by every later test.
 */

const P = "Zz10"
const PAGE_URL = "/dashboard/grants"
const OTHER_ORG = `${P} Other Organisation`
const TEAMMATE = { email: "zz10-teammate@example.test", fullName: `${P} Tessa Teammate` }
const WIDTHS = [375, 768, 1024, 1440]

const CONTRACT = `${P} Lakeshore County`
const AWARD = `${P} Hope Family Foundation`
const LINKED_DONOR = `${P} Lakeshore County Health`
const OTHER_FUNDER = `${P} Elsewhere Trust`
const OTHER_DONOR = `${P} Elsa Elsewhere`

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const TODAY = localDate(new Date(), TZ)
const T = (n: number) => addDays(TODAY, n)

/** The contract: the first day of this month to 11 months later, every month on the 5th. */
const CONTRACT_START = `${TODAY.slice(0, 7)}-01`
const CONTRACT_END = addMonths(CONTRACT_START, 11)
const CONTRACT_RULE: RepeatRule = { cadence: "monthly", day: 5, label: "Reimbursement packet" }
const CONTRACT_AMOUNT = 120_000

/** The award: since 30 days ago, no end, one "Final report" in 10 days with $10,000 after it. */
const AWARD_START = T(-30)
const AWARD_AMOUNT = 40_000
const FINAL_REPORT = { title: "Final report", dueOn: T(10), follows: 10_000 }

/** The late repeating deadline test 7 inserts: last month's packet, due 3 days ago. */
const LATE_PERIOD = addMonths(CONTRACT_START, -1)
const LATE_TITLE = `Reimbursement packet for ${monthNear(LATE_PERIOD, TODAY)}`
const CLAIMED = 10_600

// ── Module state ────────────────────────────────────────────────────────────

let orgId = ""
let ownerId = ""
let teammateId = ""
/** Grants in the sample organisation that are not this file's: some assertions are then scoped to ours only. */
let foreignGrants = 0
const ids = { contract: "", award: "", finalReport: "", late: "", donor: "" }
const other = { id: "", grantId: "", itemId: "", paymentId: "", donorId: "" }

// ── Database helpers ────────────────────────────────────────────────────────

function dbError(what: string, error: { message: string } | null) {
  if (error) throw new Error(`${what}: ${error.message}`)
}

async function grantIdOf(funder: string, org = orgId): Promise<string> {
  const { data, error } = await admin.from("grants").select("id").eq("org_id", org).eq("funder_name", funder)
  dbError("grants", error)
  const rows = (data ?? []) as Array<{ id: string }>
  if (rows.length !== 1) throw new Error(`Expected one grant named ${funder}, found ${rows.length}`)
  return rows[0].id
}

interface ItemRow {
  id: string
  grant_id: string
  title: string
  from_repeat: boolean
  period_start: string | null
  due_on: string
  sent_at: string | null
  amount_claimed: number | string | null
  payment_follows_amount: number | string | null
}

const ITEM_COLUMNS = "id, grant_id, title, from_repeat, period_start, due_on, sent_at, amount_claimed, payment_follows_amount"

async function itemsOf(grantId: string): Promise<ItemRow[]> {
  const { data, error } = await admin.from("grant_due_items").select(ITEM_COLUMNS).eq("grant_id", grantId).order("due_on")
  dbError("grant_due_items", error)
  return (data ?? []) as ItemRow[]
}

async function itemById(id: string): Promise<ItemRow | null> {
  const { data, error } = await admin.from("grant_due_items").select(ITEM_COLUMNS).eq("id", id).maybeSingle()
  dbError("grant_due_items", error)
  return (data as ItemRow | null) ?? null
}

async function paymentsOf(grantId: string): Promise<Array<{ id: string; amount: number | string; due_item_id: string | null }>> {
  const { data, error } = await admin.from("grant_payments").select("id, amount, due_item_id").eq("grant_id", grantId)
  dbError("grant_payments", error)
  return (data ?? []) as Array<{ id: string; amount: number | string; due_item_id: string | null }>
}

async function insertItem(row: {
  grantId: string
  title: string
  dueOn: string
  fromRepeat?: boolean
  periodStart?: string | null
  org?: string
  paymentFollows?: number | null
}): Promise<string> {
  const { data, error } = await admin
    .from("grant_due_items")
    .insert({
      org_id: row.org ?? orgId,
      grant_id: row.grantId,
      title: row.title,
      from_repeat: row.fromRepeat ?? false,
      period_start: row.fromRepeat ? row.periodStart : null,
      due_on: row.dueOn,
      payment_follows_amount: row.paymentFollows ?? null,
    })
    .select("id")
    .single()
  if (error || !data) throw new Error(`grant_due_items: ${error?.message ?? "insert failed"}`)
  return (data as { id: string }).id
}

async function insertDonor(name: string, org = orgId): Promise<string> {
  const { data, error } = await admin
    .from("donors")
    .insert({ org_id: org, donor_type: "individual", display_name: name })
    .select("id")
    .single()
  if (error || !data) throw new Error(`donors: ${error?.message ?? "insert failed"}`)
  return (data as { id: string }).id
}

/** Everything another organisation holds in the three grant tables, for a before/after comparison. */
async function otherOrgSnapshot(): Promise<string> {
  const [g, i, p] = await Promise.all([
    admin.from("grants").select("*").eq("org_id", other.id).order("id"),
    admin.from("grant_due_items").select("*").eq("org_id", other.id).order("id"),
    admin.from("grant_payments").select("*").eq("org_id", other.id).order("id"),
  ])
  dbError("grants", g.error)
  dbError("grant_due_items", i.error)
  dbError("grant_payments", p.error)
  return JSON.stringify({ grants: g.data, items: i.data, payments: p.data })
}

/** This file's grants as Due soon sees them, built from the database rows (only valid when no other grants exist). */
async function ourDueSoonInputs(): Promise<{ items: DueSoonItem[]; activeCount: number; unsentCount: number }> {
  const { data: grants, error } = await admin
    .from("grants")
    .select("id, funder_name, kind")
    .eq("org_id", orgId)
    .ilike("funder_name", `${P} %`)
  dbError("grants", error)
  const byId = new Map(((grants ?? []) as Array<{ id: string; funder_name: string; kind: GrantKind }>).map((g) => [g.id, g]))
  const items: DueSoonItem[] = []
  let unsentCount = 0
  for (const id of byId.keys()) {
    for (const r of await itemsOf(id)) {
      if (r.sent_at !== null) continue
      unsentCount++
      const g = byId.get(id)
      if (!g) continue
      items.push({
        id: r.id,
        grantId: r.grant_id,
        title: r.title,
        fromRepeat: r.from_repeat,
        periodStart: r.period_start,
        dueOn: r.due_on,
        sentAt: null,
        sentOn: null,
        amountClaimed: null,
        paymentFollowsAmount: r.payment_follows_amount === null ? null : Number(r.payment_follows_amount),
        funderName: g.funder_name,
        kind: g.kind,
      })
    }
  }
  return { items, activeCount: byId.size, unsentCount }
}

// ── Clean-up ────────────────────────────────────────────────────────────────

async function findTeammate(): Promise<string | null> {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(error.message)
  return data.users.find((u) => u.email?.toLowerCase() === TEAMMATE.email)?.id ?? null
}

async function removeTeammate() {
  assertLocalStack()
  const id = teammateId || (await findTeammate())
  if (!id) return
  const members = await admin.from("organization_members").delete().eq("user_id", id)
  dbError("organization_members", members.error)
  const removed = await admin.auth.admin.deleteUser(id)
  dbError("auth user", removed.error)
  teammateId = ""
}

/** Every "Zz10" grant (with its deadlines and payments, by cascade), person and grant audit line in one organisation. */
async function deleteOrgContents(org: string) {
  const { data: grants, error } = await admin.from("grants").select("id").eq("org_id", org).ilike("funder_name", `${P} %`)
  dbError("grants", error)
  const grantIds = ((grants ?? []) as Array<{ id: string }>).map((g) => g.id)
  if (grantIds.length) {
    const audit = await admin.from("audit_logs").delete().eq("org_id", org).eq("entity_type", "grant").in("entity_id", grantIds)
    dbError("audit_logs", audit.error)
    const removed = await admin.from("grants").delete().eq("org_id", org).in("id", grantIds)
    dbError("grants", removed.error)
  }
  // Audit lines of grants removed earlier (their row is gone, the summary still names the funder).
  const audit = await admin.from("audit_logs").delete().eq("org_id", org).eq("entity_type", "grant").ilike("summary", `%${P} %`)
  dbError("audit_logs", audit.error)

  const donors = await admin.from("donors").delete().eq("org_id", org).ilike("display_name", `${P} %`)
  dbError("donors", donors.error)
}

async function removeOtherOrg() {
  assertLocalStack()
  const { data, error } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  dbError("organizations", error)
  for (const org of (data ?? []) as Array<{ id: string }>) {
    // Its grants first (any name), then its people, then the organisation.
    const grants = await admin.from("grants").delete().eq("org_id", org.id)
    dbError("grants", grants.error)
    await deleteOrgContents(org.id)
    const removed = await admin.from("organizations").delete().eq("id", org.id)
    dbError("organizations", removed.error)
  }
  other.id = ""
}

async function cleanup() {
  await removeTeammate()
  await removeOtherOrg()
  if (orgId) await deleteOrgContents(orgId)
}

// ── Signing the teammate in (as e2e/connections-v2.e2e.ts does) ─────────────

/** A browser signed in as the temporary member, with a one-time link (as `e2e/global-setup.ts` does for the owner). */
async function memberContext(browser: Browser): Promise<BrowserContext> {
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

// ── Page helpers ────────────────────────────────────────────────────────────

const root = (page: Page) => page.getByTestId("grants-page")
const summary = (page: Page) => page.getByTestId("grants-summary")
const dueSoon = (page: Page) => page.getByTestId("grants-due-soon")
const dueCard = (page: Page, itemId: string) => page.locator(`[data-testid="due-card"][data-item-id="${itemId}"]`)
const grantCard = (page: Page, grantId: string) => page.locator(`[data-testid="grant-card"][data-grant-id="${grantId}"]`)
const grantDialog = (page: Page) => page.getByTestId("grant-dialog")
const paymentDialog = (page: Page) => page.getByTestId("payment-dialog")
const sentDialog = (page: Page) => page.getByTestId("sent-dialog")
const dateDialog = (page: Page) => page.getByTestId("date-dialog")
const toast = (page: Page, text: string) => page.getByText(text, { exact: true }).first()
const sectionError = (page: Page, section: "header" | "due" | "grants") =>
  page.locator(`[data-testid="grants-section-error"][data-section="${section}"]`)

/** Opens the page and waits until it has loaded (grants, the empty state or a section error). */
async function openGrants(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(PAGE_URL)
  await expect(root(page)).toBeVisible()
  await expect(
    page
      .getByTestId("grants-list")
      .or(page.getByTestId("grants-empty"))
      .or(page.getByTestId("grants-section-error"))
      .first()
  ).toBeVisible()
  await expect(page.getByTestId("grants-add")).toBeVisible()
}

/** Opens Due soon's "Show all N" when there is one, so every due card is on the page. */
async function showAllDue(page: Page) {
  const more = page.getByTestId("grants-due-show-all")
  if (await more.count()) await more.click()
}

/** Chooses an option in a field that may be a native select or a Radix select. */
async function chooseOption(scope: Locator, label: string, option: RegExp) {
  const field = scope.getByLabel(label, { exact: true })
  const tag = await field.evaluate((el) => el.tagName)
  if (tag === "SELECT") {
    const value = await field.locator("option").evaluateAll(
      (els, source) => {
        const re = new RegExp(source)
        return (els as HTMLOptionElement[]).find((o) => re.test(o.textContent ?? ""))?.value ?? null
      },
      option.source
    )
    if (value === null) throw new Error(`No option matching ${option} in ${label}`)
    await field.selectOption(value)
    return
  }
  await field.click()
  await scope.page().getByRole("option", { name: option }).click()
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * Rewrites the body of every server action the page posts from now on, replacing one id with another,
 * so the action runs with the signed-in session and an id from another organisation. Next sends an
 * action's arguments as the request body (JSON text), so the id appears there verbatim.
 */
async function tamperActions(page: Page, from: string, to: string): Promise<{ count: () => number; stop: () => Promise<void> }> {
  let hits = 0
  const pattern = `**${PAGE_URL}**`
  const handler = async (route: Route) => {
    const request = route.request()
    const body = request.postData()
    if (request.method() !== "POST" || !request.headers()["next-action"] || !body || !body.includes(from)) {
      await route.continue()
      return
    }
    hits++
    await route.continue({ postData: body.split(from).join(to) })
  }
  await page.route(pattern, handler)
  return { count: () => hits, stop: () => page.unroute(pattern, handler) }
}

// ── The suite ───────────────────────────────────────────────────────────────

test.describe("Grants v2", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    assertLocalStack()
    orgId = await sampleOrgId()
    ensureReviewDir()

    const email = process.env.SEED_OWNER_EMAIL
    const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
    if (usersError) throw new Error(usersError.message)
    const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
    if (!owner) throw new Error("Sample owner not found")
    ownerId = owner.id

    await cleanup()
    await setFeature(orgId, "experience_v2", true)

    const { count, error } = await admin
      .from("grants")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .not("funder_name", "ilike", `${P} %`)
    dbError("grants", error)
    foreignGrants = count ?? 0
  })

  test.afterAll(async () => {
    test.setTimeout(120_000)
    assertLocalStack()
    if (!orgId) return
    try {
      await cleanup()
    } finally {
      // Every other suite starts from v1.
      await setFeature(orgId, "experience_v2", false)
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

  /* ───────── 1. Switch off ───────── */

  test("with experience_v2 off the address is not found", async ({ page }) => {
    await setFeature(orgId, "experience_v2", false)
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(PAGE_URL)
      await expect(page.getByRole("heading", { name: "404", exact: true })).toBeVisible()
      await expect(page.getByText("Page not found.", { exact: false })).toBeVisible()
      await expect(root(page)).toHaveCount(0)
    } finally {
      await setFeature(orgId, "experience_v2", true)
    }
  })

  /* ───────── 2. Empty state ───────── */

  test("with no grants the page says so and Add a grant is filled", async ({ page }) => {
    test.skip(foreignGrants > 0, `The sample organisation already has ${foreignGrants} grants of its own`)
    await openGrants(page)
    const empty = page.getByTestId("grants-empty")
    await expect(empty).toBeVisible()
    await expect(empty).toContainText("No grants yet.")
    await expect(page.getByTestId("grants-add")).toHaveAttribute("data-primary", "true")
    await expect(summary(page)).toHaveCount(0)
    await expect(page.getByTestId("grants-setup")).toHaveCount(0)
  })

  /* ───────── 3. A reimbursement contract ───────── */

  test("adding a reimbursement contract makes one deadline a month", async ({ page }) => {
    await openGrants(page)
    await page.getByTestId("grants-add").click()
    const box = grantDialog(page)
    await expect(box).toBeVisible()
    await expect(box.getByRole("heading", { name: "Add a grant" })).toBeVisible()

    await box.getByLabel("Funder", { exact: true }).fill(CONTRACT)
    await box.getByRole("radio", { name: "Reimbursement contract", exact: true }).click()
    await box.getByLabel("Amount awarded", { exact: true }).fill(String(CONTRACT_AMOUNT))
    await box.getByLabel("Starts", { exact: true }).fill(CONTRACT_START)
    await box.getByLabel("Ends", { exact: true }).fill(CONTRACT_END)
    await box.getByRole("radio", { name: "Every month", exact: true }).click()
    await box.getByLabel("Due on day", { exact: true }).fill(String(CONTRACT_RULE.day))
    await box.getByLabel("Called", { exact: true }).fill(CONTRACT_RULE.label)

    const planned = planRepeats(CONTRACT_RULE, CONTRACT_START, CONTRACT_END, TODAY)
    expect(planned).toHaveLength(12)
    const preview = box.getByTestId("grant-schedule-preview")
    await expect(preview).toHaveText(/^That makes 12\. /)
    await expect(preview).toHaveText(schedulePreview(planned, "monthly", TODAY) ?? "")

    await box.getByRole("button", { name: "Add grant", exact: true }).click()
    await expect(toast(page, `Added ${CONTRACT}`)).toBeVisible()
    await expect(box).toBeHidden()

    ids.contract = await grantIdOf(CONTRACT)
    const card = grantCard(page, ids.contract)
    await expect(card).toBeVisible()
    await expect(card.getByRole("heading", { level: 3 })).toHaveText(CONTRACT)
    const progress = card.getByTestId("grant-progress")
    await expect(progress).toContainText("$0")
    await expect(progress).toContainText("reimbursed of $120,000")

    const items = await itemsOf(ids.contract)
    expect(items).toHaveLength(12)
    expect(items.every((i) => i.from_repeat)).toBe(true)
    expect(items.map((i) => [i.title, i.due_on])).toEqual(planned.map((p) => [p.title, p.dueOn]))
    expect(items.every((i) => i.sent_at === null)).toBe(true)
  })

  /* ───────── 4. An award with a one-off deadline ───────── */

  test("adding an award with a one-off deadline that a payment follows", async ({ page }) => {
    await openGrants(page)
    await page.getByTestId("grants-add").click()
    const box = grantDialog(page)
    await expect(box).toBeVisible()

    await box.getByLabel("Funder", { exact: true }).fill(AWARD)
    await box.getByRole("radio", { name: "Award", exact: true }).click()
    await box.getByLabel("Amount awarded", { exact: true }).fill(String(AWARD_AMOUNT))
    await box.getByLabel("Starts", { exact: true }).fill(AWARD_START)
    await box.getByRole("radio", { name: "None", exact: true }).click()
    await box.getByRole("button", { name: "Add a deadline", exact: true }).click()
    await box.getByLabel("Name", { exact: true }).last().fill(FINAL_REPORT.title)
    await box.getByLabel("Due on", { exact: true }).last().fill(FINAL_REPORT.dueOn)
    await box.getByLabel("A payment follows (optional)", { exact: true }).last().fill(String(FINAL_REPORT.follows))

    await box.getByRole("button", { name: "Add grant", exact: true }).click()
    await expect(toast(page, `Added ${AWARD}`)).toBeVisible()
    await expect(box).toBeHidden()

    ids.award = await grantIdOf(AWARD)
    const items = await itemsOf(ids.award)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: FINAL_REPORT.title, due_on: FINAL_REPORT.dueOn, from_repeat: false, sent_at: null })
    expect(Number(items[0].payment_follows_amount)).toBe(FINAL_REPORT.follows)
    ids.finalReport = items[0].id

    // No payment yet, so still to come is the whole $40,000: not "the last".
    const item: DueItem = {
      id: ids.finalReport,
      grantId: ids.award,
      title: FINAL_REPORT.title,
      fromRepeat: false,
      periodStart: null,
      dueOn: FINAL_REPORT.dueOn,
      sentAt: null,
      sentOn: null,
      amountClaimed: null,
      paymentFollowsAmount: FINAL_REPORT.follows,
    }
    const expected = paymentFollowsLine(item, AWARD_AMOUNT)
    expect(expected).toBe("$10,000 is paid once this is in.")

    await showAllDue(page)
    const card = dueCard(page, ids.finalReport)
    await expect(card).toBeVisible()
    await expect(card.getByRole("heading", { level: 3 })).toHaveText(FINAL_REPORT.title)
    await expect(card.getByTestId("due-pill")).toHaveText("10 days left")
    await expect(card.getByTestId("due-payment-line")).toHaveText(expected ?? "")

    const award = grantCard(page, ids.award)
    await expect(award.getByTestId("grant-progress")).toContainText("$0")
    await expect(award.getByTestId("grant-progress")).toContainText("received of $40,000")
    await expect(award.getByTestId("grant-then")).toHaveText("Then Still to come: $10,000 after the final report.")
  })

  /* ───────── 5. Due soon and Scout's summary ───────── */

  test("Due soon fills only its first Mark as sent, and the summary names each deadline with its funder", async ({ page }) => {
    await openGrants(page)
    await showAllDue(page)

    const text = summary(page)
    await expect(text).toBeVisible()
    await expect(text).toContainText(`${possessive(AWARD)} final report`)
    expect(possessive(AWARD)).toBe(`${AWARD}'s`)

    // The contract's first packet is in the window only when the 5th of next month is within 30 days.
    const firstPacket = planRepeats(CONTRACT_RULE, CONTRACT_START, CONTRACT_END, TODAY)[0]
    if (firstPacket.dueOn <= T(30)) {
      await expect(text).toContainText(`${possessive(CONTRACT)} ${lowerFirst(firstPacket.title)}`)
    }

    // With only this file's grants in the organisation, the whole sentence is the app's own rule.
    if (foreignGrants === 0) {
      const { items, activeCount, unsentCount } = await ourDueSoonInputs()
      const expected = summaryLine(
        {
          dueSoon: selectDueSoon(items, TODAY),
          nextLater: nextAfterWindow(items, TODAY),
          stillToCome: CONTRACT_AMOUNT + AWARD_AMOUNT,
          activeCount,
          unsentCount,
        },
        TODAY
      )
      await expect(text).toHaveText(expected ?? "")
    }

    const buttons = dueSoon(page).getByTestId("due-mark-sent")
    const n = await buttons.count()
    expect(n).toBeGreaterThanOrEqual(1)
    await expect(buttons.first()).toHaveAttribute("data-primary", "true")
    for (let i = 1; i < n; i++) await expect(buttons.nth(i)).not.toHaveAttribute("data-primary", "true")
    // The one filled button on the page: Add a grant is not filled once there are grants.
    await expect(page.getByTestId("grants-add")).not.toHaveAttribute("data-primary", "true")
  })

  /* ───────── 6. Mark as sent and Undo ───────── */

  test("an award's deadline is marked as sent at once, Undo clears it, and once sent it moves to the history", async ({ page }) => {
    await openGrants(page)
    await showAllDue(page)
    const card = dueCard(page, ids.finalReport)

    await card.getByTestId("due-mark-sent").click()
    const line = card.getByTestId("due-sent-line")
    await expect(line).toContainText("Marked as sent.")
    await expect(card.getByTestId("due-mark-sent")).toHaveCount(0)
    await expect(sentDialog(page)).toHaveCount(0) // an award has no sent window
    await expect.poll(async () => (await itemById(ids.finalReport))?.sent_at ?? null).not.toBeNull()

    await line.getByRole("button", { name: "Undo", exact: true }).click()
    await expect.poll(async () => (await itemById(ids.finalReport))?.sent_at ?? null).toBeNull()
    await expect(card.getByTestId("due-mark-sent")).toBeVisible()

    await card.getByTestId("due-mark-sent").click()
    await expect(card.getByTestId("due-sent-line")).toContainText("Marked as sent.")
    await expect.poll(async () => (await itemById(ids.finalReport))?.sent_at ?? null).not.toBeNull()

    await openGrants(page)
    await showAllDue(page)
    await expect(dueCard(page, ids.finalReport)).toHaveCount(0)
    const history = grantCard(page, ids.award).getByTestId("grant-history")
    await expect(history.getByRole("heading", { level: 4 })).toHaveText("So far")
    const row = history.locator(`[data-testid="history-row"][data-key="item:${ids.finalReport}"]`)
    await expect(row).toContainText(`${FINAL_REPORT.title} · Sent ${longDate(TODAY, TODAY)}`)
  })

  /* ───────── 7. A late reimbursement packet, sent with an amount ───────── */

  test("a late packet says how late, leads the summary, and is marked sent with the amount claimed", async ({ page }) => {
    ids.late = await insertItem({
      grantId: ids.contract,
      title: LATE_TITLE,
      dueOn: T(-3),
      fromRepeat: true,
      periodStart: LATE_PERIOD,
    })

    await openGrants(page)
    await showAllDue(page)
    const card = dueCard(page, ids.late)
    await expect(card).toBeVisible()
    await expect(card.getByTestId("due-pill")).toHaveText("3 days late")

    if (foreignGrants === 0) {
      const lead = `${possessive(CONTRACT)} ${lowerFirst(LATE_TITLE)} is 3 days late.`
      await expect(summary(page)).toHaveText(new RegExp(`^${escapeRe(lead)}`))
    } else {
      await expect(summary(page)).toContainText(`${possessive(CONTRACT)} ${lowerFirst(LATE_TITLE)}`)
    }
    // The late one comes first, so it carries the filled button.
    if (foreignGrants === 0) await expect(card.getByTestId("due-mark-sent")).toHaveAttribute("data-primary", "true")

    await card.getByTestId("due-mark-sent").click()
    const box = sentDialog(page)
    await expect(box).toBeVisible()
    await expect(box.getByRole("heading", { name: "Mark as sent" })).toBeVisible()
    await box.getByLabel("Amount claimed", { exact: true }).fill(String(CLAIMED))
    await box.getByRole("button", { name: "Mark as sent", exact: true }).click()
    await expect(box).toBeHidden()
    await expect(card.getByTestId("due-sent-line")).toContainText("Marked as sent.")

    await expect.poll(async () => (await itemById(ids.late))?.sent_at ?? null).not.toBeNull()
    expect(Number((await itemById(ids.late))?.amount_claimed)).toBe(CLAIMED)
  })

  /* ───────── 8. Record a payment ───────── */

  test("recording a payment for the sent packet moves the contract's progress and shows in its history", async ({ page }) => {
    await openGrants(page)
    const card = grantCard(page, ids.contract)
    await card.getByTestId("grant-record-payment").click()
    const box = paymentDialog(page)
    await expect(box).toBeVisible()
    await expect(box.getByRole("heading", { name: "Record a payment" })).toBeVisible()
    await box.getByLabel("Amount", { exact: true }).fill(String(CLAIMED))
    await expect(box.getByLabel("Received on", { exact: true })).toHaveValue(TODAY)
    await chooseOption(box, "What it pays for", new RegExp(escapeRe(LATE_TITLE)))
    await box.getByRole("button", { name: "Record payment", exact: true }).click()
    await expect(toast(page, "Payment recorded")).toBeVisible()
    await expect(box).toBeHidden()

    const progress = card.getByTestId("grant-progress")
    await expect(progress).toContainText("$10,600")
    await expect(progress).toContainText("reimbursed of $120,000")
    await expect(card.getByTestId("grant-to-come")).toHaveText("$109,400 still to come")

    const day = longDate(TODAY, TODAY)
    const row = card.locator(`[data-testid="history-row"][data-key="item:${ids.late}"]`)
    await expect(row).toContainText(`${LATE_TITLE} · Sent ${day} · claimed $10,600 · paid ${day} · $10,600`)

    const payments = await paymentsOf(ids.contract)
    expect(payments).toHaveLength(1)
    expect(Number(payments[0].amount)).toBe(CLAIMED)
    expect(payments[0].due_item_id).toBe(ids.late)
  })

  /* ───────── 9. One deadline moved, one removed, the note changed ───────── */

  test("moving and removing single deadlines sticks, and changing the note does not regenerate the rule", async ({ page }) => {
    const before = await itemsOf(ids.contract)
    const unsent = before.filter((i) => i.sent_at === null && i.from_repeat)
    expect(unsent.length).toBeGreaterThanOrEqual(3)
    const moved = unsent[unsent.length - 1]
    const removed = unsent[unsent.length - 2]
    const newDate = addDays(moved.due_on, 3)

    await openGrants(page)
    const card = grantCard(page, ids.contract)
    await card.getByTestId("grant-coming-up-toggle").click()

    // Change the date.
    const movedRow = card.locator(`[data-testid="coming-up-row"][data-item-id="${moved.id}"]`)
    await movedRow.getByRole("button", { name: `More for ${moved.title}`, exact: true }).click()
    await page.getByRole("menuitem", { name: "Change the date", exact: true }).click()
    const dates = dateDialog(page)
    await expect(dates).toBeVisible()
    await dates.getByLabel("Due on", { exact: true }).fill(newDate)
    await dates.getByRole("button", { name: "Save", exact: true }).click()
    await expect(dates).toBeHidden()
    await expect.poll(async () => (await itemById(moved.id))?.due_on).toBe(newDate)

    // Remove another, confirmed in place.
    const removedRow = card.locator(`[data-testid="coming-up-row"][data-item-id="${removed.id}"]`)
    await removedRow.getByRole("button", { name: `More for ${removed.title}`, exact: true }).click()
    await page.getByRole("menuitem", { name: "Remove this one", exact: true }).click()
    const confirm = card.getByTestId("remove-confirm")
    await expect(confirm).toBeVisible()
    await confirm.getByRole("button", { name: "Remove", exact: true }).click()
    await expect(toast(page, "Removed")).toBeVisible()
    await expect.poll(async () => itemById(removed.id)).toBeNull()

    const untouched = (rows: ItemRow[]) =>
      rows.filter((i) => i.id !== moved.id && i.id !== removed.id).map((i) => `${i.id} ${i.due_on} ${i.sent_at ?? ""}`)
    const afterEdits = await itemsOf(ids.contract)
    expect(afterEdits).toHaveLength(before.length - 1)
    expect(untouched(afterEdits)).toEqual(untouched(before))

    // Change only the note through the grant window.
    await openGrants(page)
    await grantCard(page, ids.contract).getByTestId("grant-change").click()
    const box = grantDialog(page)
    await expect(box).toBeVisible()
    await expect(box.getByRole("heading", { name: `Change ${CONTRACT}` })).toBeVisible()
    await expect(box.getByTestId("grant-replace-note")).toHaveCount(0) // the rule is unchanged, so nothing is replaced
    await box.getByLabel("Note", { exact: true }).fill(`${P} invoices go to the county auditor`)
    await box.getByRole("button", { name: "Save", exact: true }).click()
    await expect(toast(page, `Saved ${CONTRACT}`)).toBeVisible()
    await expect(box).toBeHidden()

    const { data: grant, error } = await admin.from("grants").select("note").eq("id", ids.contract).single()
    dbError("grants", error)
    expect((grant as { note: string | null }).note).toBe(`${P} invoices go to the county auditor`)

    // Same rows, same ids: the moved one is still moved, the removed one still gone.
    const afterNote = await itemsOf(ids.contract)
    expect(afterNote.map((i) => `${i.id} ${i.due_on} ${i.sent_at ?? ""}`)).toEqual(
      afterEdits.map((i) => `${i.id} ${i.due_on} ${i.sent_at ?? ""}`)
    )
    expect((await itemById(moved.id))?.due_on).toBe(newDate)
    expect(await itemById(removed.id)).toBeNull()
  })

  /* ───────── 10. Linked to a donor ───────── */

  test("a grant linked to someone in Donors opens their profile", async ({ page }) => {
    ids.donor = await insertDonor(LINKED_DONOR)
    await openGrants(page)
    await grantCard(page, ids.contract).getByTestId("grant-change").click()
    const box = grantDialog(page)
    await expect(box).toBeVisible()
    await box.getByRole("button", { name: "Link to someone in Donors", exact: true }).click()
    await box.getByLabel("Search Donors", { exact: true }).fill(LINKED_DONOR)
    await box.getByRole("button", { name: LINKED_DONOR }).first().click()
    await expect(box).toContainText(`Linked to ${LINKED_DONOR}`)
    await expect(box.getByRole("button", { name: "Remove link", exact: true })).toBeVisible()
    await box.getByRole("button", { name: "Save", exact: true }).click()
    await expect(toast(page, `Saved ${CONTRACT}`)).toBeVisible()

    await expect
      .poll(async () => {
        const { data } = await admin.from("grants").select("donor_id").eq("id", ids.contract).single()
        return (data as { donor_id: string | null } | null)?.donor_id ?? null
      })
      .toBe(ids.donor)

    const link = grantCard(page, ids.contract).getByTestId("grant-open-donor")
    await expect(link).toHaveText("Open in Donors")
    await link.click()
    await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${ids.donor}(\\?|$)`))
  })

  /* ───────── 14. Review screenshots (before anything is deleted) ───────── */

  for (const scheme of ["light", "dark"] as const) {
    test(`review screenshots with both grants, ${scheme}, at 375, 768, 1024 and 1440`, async ({ page }) => {
      test.setTimeout(180_000)
      await page.emulateMedia({ colorScheme: scheme })
      // Registered after beforeEach's "light", so it wins on the next load.
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      for (const width of WIDTHS) {
        await openGrants(page, width)
        await expect(grantCard(page, ids.contract)).toBeVisible()
        await expect(grantCard(page, ids.award)).toBeVisible()
        await page.waitForLoadState("networkidle")
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        )
        expect(sideways, `sideways scroll at ${width}px, ${scheme}`).toBeLessThanOrEqual(0)
        await reviewShot(page, `grants-${scheme}-${width}`, true)
      }
    })
  }

  /* ───────── 15. Keyboard ───────── */

  test("keyboard: Tab reaches Add a grant, the first Mark as sent and Record a payment, each visibly focused", async ({ page }) => {
    // A deadline due soon, so there is a Mark as sent to reach.
    const itemId = await insertItem({ grantId: ids.award, title: "Progress update", dueOn: T(2) })
    try {
      await openGrants(page)
      await expect(dueCard(page, itemId)).toBeVisible()

      const wanted = new Set(["grants-add", "due-mark-sent", "grant-record-payment"])
      const seen = new Map<string, boolean>()
      for (let i = 0; i < 150 && seen.size < wanted.size; i++) {
        await page.keyboard.press("Tab")
        const focused = await page.evaluate(() => {
          const el = document.activeElement
          return { id: el?.getAttribute("data-testid") ?? "", visible: el?.matches(":focus-visible") ?? false }
        })
        if (wanted.has(focused.id) && !seen.has(focused.id)) seen.set(focused.id, focused.visible)
      }
      for (const id of wanted) {
        expect(seen.has(id), `${id} reached with Tab`).toBe(true)
        expect(seen.get(id), `${id} shows its focus`).toBe(true)
      }

      // The first Mark as sent reached is the first card's (the filled one).
      const first = dueSoon(page).getByTestId("due-mark-sent").first()
      let reachedFirst = false
      await page.getByTestId("grants-add").focus()
      for (let i = 0; i < 80 && !reachedFirst; i++) {
        await page.keyboard.press("Tab")
        const id = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "")
        if (id === "due-mark-sent") {
          reachedFirst = await first.evaluate((el) => el === document.activeElement)
          break
        }
      }
      expect(reachedFirst, "the first Mark as sent reached is the first card's").toBe(true)
    } finally {
      await admin.from("grant_due_items").delete().eq("id", itemId)
    }
  })

  /* ───────── 13. One section fails on its own ───────── */

  test("the header numbers can fail on their own, and Try again brings them back", async ({ page }) => {
    // The page loads through one server action that answers each section as { ok, data }. The
    // answer is rewritten on its way to the browser so the header section reads { ok: false }:
    // the other two sections are untouched. Server action answers are React's flight text, in which
    // a plain object's keys keep their JSON form, so `"header":{"ok":true` appears verbatim.
    // If that encoding ever changes, `hits` stays 0 and the test says so rather than passing.
    const HEADER_OK = '"header":{"ok":true'
    let failing = true
    let hits = 0
    const pattern = `**${PAGE_URL}**`
    const handler = async (route: Route) => {
      const request = route.request()
      if (!failing || request.method() !== "POST" || !request.headers()["next-action"]) {
        await route.continue()
        return
      }
      const response = await route.fetch()
      const body = await response.text()
      const headers = { ...response.headers() }
      delete headers["content-length"]
      if (!body.includes(HEADER_OK)) {
        await route.fulfill({ response, headers, body })
        return
      }
      hits++
      await route.fulfill({ response, headers, body: body.replace(HEADER_OK, '"header":{"ok":false') })
    }
    await page.route(pattern, handler)
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(PAGE_URL)
      const error = sectionError(page, "header")
      await expect(error).toBeVisible()
      expect(hits, "the page's loader answer was rewritten").toBeGreaterThan(0)
      await expect(error).toContainText("Couldn't load this.")
      await expect(page.getByTestId("grants-header-line")).toHaveCount(0)
      // The other sections still show.
      await expect(sectionError(page, "due")).toHaveCount(0)
      await expect(sectionError(page, "grants")).toHaveCount(0)
      await expect(grantCard(page, ids.contract)).toBeVisible()

      failing = false
      await error.getByRole("button", { name: "Try again", exact: true }).click()
      await expect(page.getByTestId("grants-header-line")).toBeVisible()
      await expect(sectionError(page, "header")).toHaveCount(0)
    } finally {
      await page.unroute(pattern, handler)
    }
  })

  /* ───────── 11. Another organisation ───────── */

  test("another organisation's grant never shows, and its ids sent to the actions change nothing", async ({ page }) => {
    test.setTimeout(180_000)
    try {
      // A second organisation with a grant, a late deadline (it would be in Due soon) and a payment.
      {
        const { data: org, error } = await admin
          .from("organizations")
          .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
          .select("id")
          .single()
        if (error || !org) throw new Error(`organizations: ${error?.message}`)
        other.id = (org as { id: string }).id
        other.donorId = await insertDonor(OTHER_DONOR, other.id)
        const { data: grant, error: grantError } = await admin
          .from("grants")
          .insert({
            org_id: other.id,
            funder_name: OTHER_FUNDER,
            donor_id: other.donorId,
            kind: "award",
            awarded_amount: 77_777,
            starts_on: T(-60),
          })
          .select("id")
          .single()
        if (grantError || !grant) throw new Error(`grants: ${grantError?.message}`)
        other.grantId = (grant as { id: string }).id
        other.itemId = await insertItem({ grantId: other.grantId, title: `${P} Elsewhere report`, dueOn: T(-1), org: other.id })
        const { data: pay, error: payError } = await admin
          .from("grant_payments")
          .insert({ org_id: other.id, grant_id: other.grantId, amount: 1_234, received_on: T(-5) })
          .select("id")
          .single()
        if (payError || !pay) throw new Error(`grant_payments: ${payError?.message}`)
        other.paymentId = (pay as { id: string }).id
      }
      const snapshot = await otherOrgSnapshot()

      // 1. Never shown: not in Due soon, not as a card, not in the summary.
      await openGrants(page)
      await showAllDue(page)
      await expect(grantCard(page, ids.contract)).toBeVisible()
      await expect(dueCard(page, other.itemId)).toHaveCount(0)
      await expect(grantCard(page, other.grantId)).toHaveCount(0)
      await expect(root(page)).not.toContainText(OTHER_FUNDER)
      await expect(root(page)).not.toContainText(`${P} Elsewhere report`)
      await expect(root(page)).not.toContainText("$77,777")

      // 2. The real server actions, signed in as this organisation's owner, given the other organisation's ids
      //    in place of ours (the request body is rewritten on its way out; see tamperActions).
      const ourItemId = await insertItem({ grantId: ids.contract, title: "Scoping check", dueOn: T(1) })
      const ourItemBefore = await itemById(ourItemId)
      const contractPaymentsBefore = (await paymentsOf(ids.contract)).length

      // Mark as sent (through the sent window) → markSentV2 with the other item's id.
      {
        await openGrants(page)
        await showAllDue(page)
        const t = await tamperActions(page, ourItemId, other.itemId)
        try {
          await dueCard(page, ourItemId).getByTestId("due-mark-sent").click()
          await sentDialog(page).getByRole("button", { name: "Mark as sent", exact: true }).click()
          await expect.poll(t.count).toBeGreaterThan(0)
          await page.waitForLoadState("networkidle")
        } finally {
          await t.stop()
        }
        await page.keyboard.press("Escape")
      }

      // Change the date and Remove this one → changeDueDateV2 / removeDueItemV2 with the other item's id.
      for (const action of ["Change the date", "Remove this one"] as const) {
        await openGrants(page)
        const card = grantCard(page, ids.contract)
        await card.getByTestId("grant-coming-up-toggle").click()
        const t = await tamperActions(page, ourItemId, other.itemId)
        try {
          await card
            .locator(`[data-testid="coming-up-row"][data-item-id="${ourItemId}"]`)
            .getByRole("button", { name: "More for Scoping check", exact: true })
            .click()
          await page.getByRole("menuitem", { name: action, exact: true }).click()
          if (action === "Change the date") {
            await dateDialog(page).getByLabel("Due on", { exact: true }).fill(T(20))
            await dateDialog(page).getByRole("button", { name: "Save", exact: true }).click()
          } else {
            await card.getByTestId("remove-confirm").getByRole("button", { name: "Remove", exact: true }).click()
          }
          await expect.poll(t.count).toBeGreaterThan(0)
          await page.waitForLoadState("networkidle")
        } finally {
          await t.stop()
        }
        await page.keyboard.press("Escape")
      }

      // Record a payment → recordPaymentV2 with the other grant's id.
      {
        await openGrants(page)
        const t = await tamperActions(page, ids.contract, other.grantId)
        try {
          await grantCard(page, ids.contract).getByTestId("grant-record-payment").click()
          await paymentDialog(page).getByLabel("Amount", { exact: true }).fill("5")
          await paymentDialog(page).getByRole("button", { name: "Record payment", exact: true }).click()
          await expect.poll(t.count).toBeGreaterThan(0)
          await page.waitForLoadState("networkidle")
        } finally {
          await t.stop()
        }
        await page.keyboard.press("Escape")
      }

      // Change (save) and Delete this grant → saveGrantV2 / deleteGrantV2 with the other grant's id.
      for (const action of ["save", "delete"] as const) {
        await openGrants(page)
        await grantCard(page, ids.contract).getByTestId("grant-change").click()
        const box = grantDialog(page)
        await expect(box).toBeVisible()
        const t = await tamperActions(page, ids.contract, other.grantId)
        try {
          if (action === "save") {
            await box.getByLabel("Funder", { exact: true }).fill(`${P} Renamed elsewhere`)
            await box.getByRole("button", { name: "Save", exact: true }).click()
          } else {
            await box.getByRole("button", { name: "Delete this grant", exact: true }).click()
            await box.getByRole("button", { name: "Delete grant", exact: true }).click()
          }
          await expect.poll(t.count).toBeGreaterThan(0)
          await page.waitForLoadState("networkidle")
        } finally {
          await t.stop()
        }
        await page.keyboard.press("Escape")
      }

      // Nothing of the other organisation's changed, and nothing of ours either.
      expect(await otherOrgSnapshot()).toBe(snapshot)
      expect(await itemById(ourItemId)).toEqual(ourItemBefore)
      expect((await paymentsOf(ids.contract)).length).toBe(contractPaymentsBefore)
      const { data: contract } = await admin.from("grants").select("funder_name").eq("id", ids.contract).single()
      expect((contract as { funder_name: string } | null)?.funder_name).toBe(CONTRACT)
      await admin.from("grant_due_items").delete().eq("id", ourItemId)

      // 3. The service layer the actions call, with this organisation and the other one's ids: every write
      //    answers "not found" and every read leaves them out. (The database functions `save_grant` and
      //    `grant_totals`, and the composite keys that tie a deadline or payment to its grant's
      //    organisation, are checked directly by supabase/rehearsals/20261208000000_grants.sql.)
      const notFound = { ok: false, reason: "not_found" }
      expect(await markSent(admin, orgId, other.itemId, { sentAt: new Date().toISOString(), amountClaimed: 1, userId: ownerId })).toEqual(notFound)
      expect(await changeDueDate(admin, orgId, other.itemId, T(40))).toEqual(notFound)
      expect(await removeDueItem(admin, orgId, other.itemId)).toEqual(notFound)
      expect(await deleteGrant(admin, orgId, other.grantId)).toEqual(notFound)
      expect(await deletePayment(admin, orgId, other.paymentId)).toEqual(notFound)
      expect(
        await updatePayment(admin, orgId, other.paymentId, { amount: 1, receivedOn: TODAY, dueItemId: null, note: null })
      ).toEqual(notFound)
      // A payment on the other organisation's grant, filed under ours: refused by the composite key.
      expect(
        await insertPayment(admin, orgId, {
          grantId: other.grantId,
          amount: 1,
          receivedOn: TODAY,
          dueItemId: null,
          note: null,
          userId: ownerId,
        })
      ).toEqual(notFound)
      const saved = await saveGrant(
        admin,
        orgId,
        ownerId,
        {
          grantId: other.grantId,
          funderName: `${P} Renamed elsewhere`,
          donorId: null,
          purpose: null,
          kind: "award",
          awardedAmount: 1,
          startsOn: TODAY,
          endsOn: null,
          repeat: null,
          note: null,
          oneOffs: [],
        },
        null
      )
      expect(saved).toEqual(notFound)

      const rows = await loadGrantRows(admin, orgId)
      expect(rows.available && rows.data.some((g) => g.id === other.grantId)).toBe(false)
      const items = await loadDueItems(admin, orgId, TZ)
      expect(items.available && items.data.some((i) => i.id === other.itemId)).toBe(false)
      const payments = await loadPayments(admin, orgId)
      expect(payments.available && payments.data.some((p) => p.id === other.paymentId)).toBe(false)

      expect(await otherOrgSnapshot()).toBe(snapshot)
    } finally {
      await removeOtherOrg()
    }
  })

  /* ───────── 12. Roles, and deleting a grant ───────── */

  test("a member cannot delete a grant; the owner deletes the award with its deadlines and payments", async ({ page, browser }) => {
    test.setTimeout(120_000)
    // A temporary teammate with the member role.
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
      dbError("organization_members", member.error)
    }

    try {
      const context = await memberContext(browser)
      try {
        const mate = await context.newPage()
        await mate.addInitScript(() => window.localStorage.setItem("theme", "light"))
        await openGrants(mate)
        await grantCard(mate, ids.award).getByTestId("grant-change").click()
        const box = grantDialog(mate)
        await expect(box).toBeVisible()
        await expect(box.getByRole("heading", { name: `Change ${AWARD}` })).toBeVisible()
        await expect(box.getByRole("button", { name: "Delete this grant", exact: true })).toHaveCount(0)
        await mate.keyboard.press("Escape")
      } finally {
        await context.close()
      }
    } finally {
      await removeTeammate()
    }

    // A payment on the award, so the delete has one to take with it.
    const pay = await admin
      .from("grant_payments")
      .insert({ org_id: orgId, grant_id: ids.award, amount: 5_000, received_on: T(-1) })
      .select("id")
      .single()
    dbError("grant_payments", pay.error)
    expect((await itemsOf(ids.award)).length).toBeGreaterThan(0)
    expect((await paymentsOf(ids.award)).length).toBeGreaterThan(0)

    await openGrants(page)
    await grantCard(page, ids.award).getByTestId("grant-change").click()
    const box = grantDialog(page)
    await expect(box).toBeVisible()
    await box.getByRole("button", { name: "Delete this grant", exact: true }).click()
    await expect(box).toContainText(`Delete the ${AWARD} grant?`)
    await box.getByRole("button", { name: "Delete grant", exact: true }).click()
    await expect(toast(page, `Deleted ${AWARD}`)).toBeVisible()
    await expect(grantCard(page, ids.award)).toHaveCount(0)

    await expect
      .poll(async () => {
        const { count } = await admin.from("grants").select("id", { count: "exact", head: true }).eq("id", ids.award)
        return count
      })
      .toBe(0)
    expect(await itemsOf(ids.award)).toEqual([])
    expect(await paymentsOf(ids.award)).toEqual([])
    // The contract is untouched.
    expect((await itemsOf(ids.contract)).length).toBeGreaterThan(0)
  })
})
