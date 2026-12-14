import { randomBytes } from "node:crypto"

import { expect, test, type Page, type Route } from "@playwright/test"

import { people } from "@/lib/mailings/format"
import { TRIAL_LIMITS } from "@/lib/mailings/caps"
import { statementYears } from "@/lib/statements/rules"
import {
  STATEMENT_WORDS as W,
  confirmTitle,
  giftDate,
  givingHeading,
  money,
  refusalSentence,
  sendLabel,
  sendTitle,
  statementCapSentence,
  statementSubject,
  tickedLine,
  timelineSubject,
  yearLine,
} from "@/lib/statements/words"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

import { REVIEW_DIR, admin, assertLocalStack, ensureReviewDir, loaded, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2, Settings release 3c, part two: Year-end statements on Mailings
 * (`design-system/vantage/pages/settings.md` → "Year-end statements"), against
 * the local stack.
 *
 * ── How to run it ──
 *
 * Migration 20261222000000_statements applied to the local database, and the
 * dev server started as for `mailings-v2.e2e.ts`, with the mail service
 * replaced by a recorder:
 *
 *   MAILINGS_FROM_DOMAIN=mail.example.test MAILINGS_TRANSPORT=capture NEXT_PUBLIC_APP_URL=<address> npx next dev -p <port>
 *
 * Nothing is really sent: every sent row's id starts `captured:`.
 *
 * ── What it writes ──
 *
 * Everything is named "Zz3c ..." and removed afterwards, also after a failure:
 *
 *   six people who gave last year (Ann and Bob share an address; Cara gave only
 *   through a donor-advised fund; Dan unsubscribed from group email; Eve's
 *   address bounced; Finn has no address) and 250 "Zz3c Bulk" people whose one
 *   gift is in a year the seeded organisation has no gifts in, so "Everyone
 *   ready" there ticks only them;
 *   a fund "Zz3c Building"; opt-outs at example.test; the statement sends and
 *   their timeline entries and audit lines; a second organisation "Zz3c Other
 *   Organisation" with a giver and a statement send the signed-in user must
 *   never see.
 *
 * The sample organisation's sending details, tax ID and tax wording, plan and
 * the owner's role are changed for parts of the run and put back at the end.
 * The seeded donors are never sent to: every send ticks only Zz3c people.
 * `experience_v2` is switched on for the run and left off, as every other suite
 * expects.
 */

const PREFIX = "Zz3c"
const TAB_URL = "/dashboard/mailings?tab=statements"
const OTHER_ORG = `${PREFIX} Other Organisation`
const SENDER_NAME = `${PREFIX} Sender Name`
const SENDER_ADDRESS = `1 ${PREFIX} Street\nBismarck, ND 58501`
const TAX_ID = "12-3456789"
const TAX_WORDING = `${PREFIX} Outreach is a 501(c)(3) organisation.`
const FUND = `${PREFIX} Building`
const NOTE = `${PREFIX} Thank you for a wonderful year.`
const MODE_ERROR = "Start the dev server with MAILINGS_FROM_DOMAIN=mail.example.test and MAILINGS_TRANSPORT=capture"
const HOLD_MS = 10_000
const BULK = 250
const AUDIT_ACTIONS = ["statements.queued", "mailing.sent", "mailing.stopped"]

const today = new Date()
const TODAY = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
const YEARS = statementYears(TODAY)
/** Last calendar year: the year the tab opens on. */
const YEAR = YEARS[0]
/** A year the seeded organisation has no gifts in (checked in beforeAll): only the bulk people gave. */
const QUIET_YEAR = YEARS[3]

const ANN = { name: `${PREFIX} Ann Able`, first: "Ann", email: "zz3c.home@example.test" }
const BOB = { name: `${PREFIX} Bob Able`, first: "Bob", email: "ZZ3C.Home@Example.test" }
const CARA = { name: `${PREFIX} Cara Daf`, first: "Cara", email: "zz3c.cara@example.test" }
const DAN = { name: `${PREFIX} Dan Unsub`, first: "Dan", email: "zz3c.dan@example.test" }
const EVE = { name: `${PREFIX} Eve Bounced`, first: "Eve", email: "zz3c.eve@example.test" }
const FINN = { name: `${PREFIX} Finn Noemail`, first: "Finn", email: null }
const OLGA = { name: `${PREFIX} Olga Other`, email: "zz3c.olga@example.test" }
const HOME_KEY = "zz3c.home@example.test"

/** Ann's gifts made directly last year, oldest first, and what they come to. */
const ANN_GIFTS = [
  { date: `${YEAR}-01-01`, amount: 100, fund: FUND },
  { date: `${YEAR}-06-15`, amount: 50.5, fund: null },
  { date: `${YEAR}-12-31`, amount: 16, fund: null },
]
const ANN_TOTAL = 166.5
const ANN_DAF = { date: `${YEAR}-03-03`, amount: 500 }

let orgId = ""
let otherOrgId = ""
let otherMailingId = ""
let ownerId = ""
let ownerEmail = ""
let fundId = ""
let savedSender: Record<string, unknown> | null = null
let savedTax: { tax_id: string | null; legal_501c3_wording: string | null } | null = null
let savedSubscription: Record<string, unknown> | null = null
const ids: Record<string, string> = {}
const bulkIds: string[] = []
/** The first send of last year's statements (Ann, Bob, Cara, Dan). */
let firstSendId = ""

const dbError = (what: string, error: { message: string } | null): void => {
  if (error) throw new Error(`${what}: ${error.message}`)
}

interface RecipientDb {
  email_key: string
  name: string
  status: string
  donor_ids: string[]
  provider_message_id: string | null
  statement: { sections: Array<{ donorId: string; name: string; total: number; gifts: unknown[]; dafGifts: unknown[]; dafTotal: number }> } | null
}

async function statementSends(org = orgId): Promise<Array<{ mailing_id: string; year: number; note: string | null; tax_id: string | null }>> {
  const { data, error } = await admin.from("mailing_statements").select("mailing_id, year, note, tax_id, created_at").eq("org_id", org).order("created_at")
  dbError("mailing_statements", error)
  return (data ?? []) as Array<{ mailing_id: string; year: number; note: string | null; tax_id: string | null }>
}

async function recipients(mailingId: string): Promise<RecipientDb[]> {
  return fetchAllRows<RecipientDb>((from, to) =>
    admin
      .from("mailing_recipients")
      .select("email_key, name, status, donor_ids, provider_message_id, statement")
      .eq("mailing_id", mailingId)
      .order("email_key")
      .range(from, to)
  )
}

async function mailingStatus(id: string): Promise<string> {
  const { data, error } = await admin.from("mailings").select("status").eq("id", id).single()
  dbError("mailings", error)
  return (data as { status: string }).status
}

async function timeline(subject: string, donorIds: string[]) {
  const rows: Array<{ donor_id: string; touchpoint_type: string; points: number }> = []
  for (let i = 0; i < donorIds.length; i += 100) {
    const { data, error } = await admin
      .from("interactions")
      .select("donor_id, touchpoint_type, points")
      .eq("subject", subject)
      .in("donor_id", donorIds.slice(i, i + 100))
    dbError("interactions", error)
    rows.push(...((data ?? []) as typeof rows))
  }
  return rows
}

async function insertDonor(org: string, p: { name: string; first?: string; email: string | null }, extra: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await admin
    .from("donors")
    .insert({ org_id: org, donor_type: "individual", display_name: p.name, first_name: p.first ?? null, email: p.email, ...extra })
    .select("id")
    .single()
  if (error || !data) throw new Error(`donors: ${error?.message}`)
  return (data as { id: string }).id
}

async function insertGift(org: string, donorId: string, amount: number, date: string, method = "check", fund: string | null = null) {
  const { error } = await admin.from("donations").insert({ org_id: org, donor_id: donorId, amount, date, payment_method: method, fund_id: fund })
  dbError("donations", error)
}

async function deleteDonors(org: string) {
  const { data, error } = await admin.from("donors").select("id").eq("org_id", org).ilike("display_name", `${PREFIX} %`)
  dbError("donors", error)
  const found = ((data ?? []) as Array<{ id: string }>).map((d) => d.id)
  for (let i = 0; i < found.length; i += 100) {
    const chunk = found.slice(i, i + 100)
    for (const table of ["interactions", "donations", "donor_meters", "donor_notes", "donor_tags"] as const) {
      const gone = await admin.from(table).delete().in("donor_id", chunk)
      dbError(table, gone.error)
    }
    const gone = await admin.from("donors").delete().in("id", chunk)
    dbError("donors", gone.error)
  }
}

/** Removes everything this file makes, found by name, so a dead earlier run is cleaned up too. */
async function cleanUp() {
  assertLocalStack()
  const { data: others, error } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  dbError("organizations", error)
  for (const row of (others ?? []) as Array<{ id: string }>) {
    for (const table of ["mailing_opt_outs", "mailings", "mailing_sender_settings"] as const) dbError(table, (await admin.from(table).delete().eq("org_id", row.id)).error)
    await deleteDonors(row.id)
    dbError("organizations", (await admin.from("organizations").delete().eq("id", row.id)).error)
  }
  if (!orgId) return
  // Statement sends of this organisation: every one was made by this file (the seed makes none).
  const sends = await statementSends()
  for (let i = 0; i < sends.length; i += 100) {
    const chunk = sends.slice(i, i + 100).map((s) => s.mailing_id)
    dbError("mailings", (await admin.from("mailings").delete().eq("org_id", orgId).in("id", chunk)).error)
  }
  dbError("mailing_opt_outs", (await admin.from("mailing_opt_outs").delete().eq("org_id", orgId).ilike("email_key", "zz3c.%@example.test")).error)
  await deleteDonors(orgId)
  dbError("org_donation_options", (await admin.from("org_donation_options").delete().eq("org_id", orgId).eq("name", FUND)).error)
  dbError(
    "audit_logs",
    (await admin.from("audit_logs").delete().eq("org_id", orgId).in("action", AUDIT_ACTIONS).ilike("summary", "Year-end statements%")).error
  )
  dbError("mailing_sender_settings", (await admin.from("mailing_sender_settings").delete().eq("org_id", orgId).eq("sender_name", SENDER_NAME)).error)
}

async function setRole(role: string) {
  assertLocalStack()
  dbError("organization_members", (await admin.from("organization_members").update({ role }).eq("organization_id", orgId).eq("user_id", ownerId)).error)
}

async function putSender() {
  const { error } = await admin
    .from("mailing_sender_settings")
    .upsert({ org_id: orgId, sender_name: SENDER_NAME, postal_address: SENDER_ADDRESS, slug: "zz3c-statements" }, { onConflict: "org_id" })
  dbError("mailing_sender_settings", error)
}

async function setTax(taxId: string | null, wording: string | null) {
  dbError("organizations", (await admin.from("organizations").update({ tax_id: taxId, legal_501c3_wording: wording }).eq("id", orgId)).error)
}

// ── Page helpers ────────────────────────────────────────────────────────────

const tab = (page: Page) => page.getByTestId("statements-tab")
const frame = (page: Page) => tab(page).getByTestId("preview-frame").locator("iframe")
const row = (page: Page, name: string) => tab(page).getByTestId("statement-person").filter({ hasText: name })
const box = (page: Page, name: string) => row(page, name).getByRole("checkbox")

/** The email's words as a reader sees them: tags out, the few escaped characters put back. */
function wordsOf(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
}

async function previewHtml(page: Page, mustHave: string): Promise<string> {
  await expect.poll(async () => wordsOf((await frame(page).getAttribute("srcdoc")) ?? ""), { timeout: 20_000 }).toContain(mustHave)
  return (await frame(page).getAttribute("srcdoc")) ?? ""
}

/** The statement has been drawn inside the preview frame (a screenshot taken before that shows an empty box). */
async function painted(page: Page) {
  await expect(page.frameLocator(`iframe[title="${W.previewTitle}"]`).getByText(givingHeading(YEAR)).first()).toBeVisible({ timeout: 20_000 })
}

/**
 * A picture of the preview alone, as the screen shows it. A whole-page picture resizes the window,
 * and the browser often takes it before the frame (drawn by another process) has caught up, so
 * the statement can come out blank there.
 */
async function previewShot(page: Page, name: string) {
  await painted(page)
  await page.getByTestId("email-preview").screenshot({ path: `${REVIEW_DIR}/${name}.png` })
}

async function openTab(page: Page, width = 1440, year = YEAR) {
  await page.setViewportSize({ width, height: 900 })
  await loaded(page, TAB_URL)
  await expect(page.getByTestId("mailings-tab-statements")).toHaveAttribute("aria-selected", "true")
  await expect(tab(page)).toBeVisible({ timeout: 30_000 })
  if ((await tab(page).getByText(W.notConfigured, { exact: true }).count()) > 0) throw new Error(MODE_ERROR)
  if (year !== YEAR) {
    await page.getByTestId("statement-year").selectOption(String(year))
    await expect(page.getByTestId("statement-year-line")).toContainText(`gave in ${year}`, { timeout: 30_000 })
  } else {
    await expect(page.getByTestId("statement-year-line")).toContainText(`gave in ${YEAR}`, { timeout: 30_000 })
  }
}

/** Narrows the list to this file's people. */
async function findOurs(page: Page) {
  await page.getByLabel(W.find).fill(PREFIX)
  await expect(tab(page).getByTestId("statement-person").first()).toContainText(PREFIX)
}

/** Presses Send, checks the window, presses Send now and waits out the hold. */
async function sendNow(page: Page, count: number) {
  const button = page.getByTestId("send-button")
  await expect(button).toHaveText(sendLabel(count))
  await expect(button).toBeEnabled()
  await button.click()
  const dialog = page.getByTestId("confirm-send")
  await expect(dialog.getByRole("heading", { name: confirmTitle(count) })).toBeVisible()
  await expect(dialog).toContainText(W.noRecall)
  await dialog.getByTestId("send-now").click()
  await expect(page.getByTestId("send-hold")).toContainText("Sending in")
}

/** Holds every server call from the Mailings pages for `ms`, so there is time to leave mid-send. */
async function slowActions(page: Page, ms: number): Promise<() => Promise<void>> {
  const pattern = "**/dashboard/mailings**"
  const handler = async (route: Route) => {
    const request = route.request()
    if (request.method() === "POST" && request.headers()["next-action"]) await new Promise<void>((resolve) => setTimeout(resolve, ms))
    try {
      await route.continue()
    } catch {
      // The page moved on while the request was held.
    }
  }
  await page.route(pattern, handler)
  return () => page.unroute(pattern, handler)
}

test.describe("Year-end statements v2", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    test.setTimeout(240_000)
    assertLocalStack()
    orgId = await sampleOrgId()
    ensureReviewDir()

    const { data: owners, error: ownerError } = await admin
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", orgId)
      .eq("role", "owner")
      .limit(1)
    if (ownerError || !owners?.length) {
      // A crashed run of this file can leave the owner a member: find them by the login the tests use.
      const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 })
      const found = users?.users.find((u) => u.email?.toLowerCase() === process.env.SEED_OWNER_EMAIL?.toLowerCase())
      if (!found) throw new Error(`No owner on the sample organisation: ${ownerError?.message ?? "none"}`)
      ownerId = found.id
    } else {
      ownerId = (owners[0] as { user_id: string }).user_id
    }
    const { data: user } = await admin.auth.admin.getUserById(ownerId)
    ownerEmail = user?.user?.email?.trim() ?? ""
    if (!ownerEmail) throw new Error("Could not read the sample owner's email")
    await setRole("owner")

    // What is changed for the run and put back after it.
    const sender = await admin.from("mailing_sender_settings").select("*").eq("org_id", orgId).maybeSingle()
    dbError("mailing_sender_settings", sender.error)
    const senderRow = (sender.data as Record<string, unknown> | null) ?? null
    savedSender = senderRow && senderRow.sender_name !== SENDER_NAME ? senderRow : null
    const tax = await admin.from("organizations").select("tax_id, legal_501c3_wording").eq("id", orgId).single()
    dbError("organizations", tax.error)
    const taxRow = tax.data as { tax_id: string | null; legal_501c3_wording: string | null }
    savedTax = taxRow.tax_id === TAX_ID ? { tax_id: null, legal_501c3_wording: null } : taxRow

    await cleanUp()
    dbError("mailing_sender_settings", (await admin.from("mailing_sender_settings").delete().eq("org_id", orgId)).error)
    await setTax(null, null)
    await setFeature(orgId, "experience_v2", true)

    // The quiet year must hold no seeded gifts, or "Everyone ready" there would tick seeded people.
    const seeded = await admin
      .from("donations")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .gte("date", `${QUIET_YEAR}-01-01`)
      .lte("date", `${QUIET_YEAR}-12-31`)
    dbError("donations", seeded.error)
    if ((seeded.count ?? 0) > 0) throw new Error(`The sample organisation has gifts in ${QUIET_YEAR}; this file needs that year empty`)

    const fund = await admin.from("org_donation_options").insert({ org_id: orgId, type: "fund", name: FUND }).select("id").single()
    if (fund.error || !fund.data) throw new Error(`org_donation_options: ${fund.error?.message}`)
    fundId = (fund.data as { id: string }).id

    const home = { billing_address: "1 Elm St", city: "Fargo", state: "ND", zip: "58102" }
    ids.ann = await insertDonor(orgId, ANN, home)
    ids.bob = await insertDonor(orgId, BOB, home)
    ids.cara = await insertDonor(orgId, CARA)
    ids.dan = await insertDonor(orgId, DAN)
    ids.eve = await insertDonor(orgId, EVE)
    ids.finn = await insertDonor(orgId, FINN)
    for (const g of ANN_GIFTS) await insertGift(orgId, ids.ann, g.amount, g.date, "check", g.fund ? fundId : null)
    await insertGift(orgId, ids.ann, ANN_DAF.amount, ANN_DAF.date, "daf")
    await insertGift(orgId, ids.ann, 999, `${YEAR - 1}-12-31`) // the year before: never on last year's statement
    await insertGift(orgId, ids.ann, 888, `${YEAR + 1}-01-01`) // this year: neither
    await insertGift(orgId, ids.bob, 40, `${YEAR}-05-05`)
    await insertGift(orgId, ids.cara, 300, `${YEAR}-04-04`, "daf")
    await insertGift(orgId, ids.dan, 75, `${YEAR}-07-07`)
    await insertGift(orgId, ids.eve, 20, `${YEAR}-08-08`)
    await insertGift(orgId, ids.finn, 10, `${YEAR}-09-09`)
    dbError(
      "mailing_opt_outs",
      (
        await admin.from("mailing_opt_outs").insert([
          { org_id: orgId, email_key: DAN.email, reason: "unsubscribed" },
          { org_id: orgId, email_key: EVE.email, reason: "bounced" },
        ])
      ).error
    )

    // 250 people whose one gift is in the quiet year (three batches, so one is left after leaving mid-send).
    for (let start = 0; start < BULK; start += 125) {
      const rows = Array.from({ length: Math.min(125, BULK - start) }, (_, i) => {
        const n = String(start + i + 1).padStart(3, "0")
        return { org_id: orgId, donor_type: "individual", display_name: `${PREFIX} Bulk ${n}`, first_name: "Bulk", email: `zz3c.bulk.${n}@example.test` }
      })
      const { data, error } = await admin.from("donors").insert(rows).select("id")
      if (error || !data) throw new Error(`donors: ${error?.message}`)
      const added = (data as Array<{ id: string }>).map((d) => d.id)
      bulkIds.push(...added)
      dbError(
        "donations",
        (await admin.from("donations").insert(added.map((id) => ({ org_id: orgId, donor_id: id, amount: 25, date: `${QUIET_YEAR}-06-01`, payment_method: "check" })))).error
      )
    }

    // A second organisation with a giver and a finished statement send of its own.
    const made = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (made.error || !made.data) throw new Error(`organizations: ${made.error?.message}`)
    otherOrgId = (made.data as { id: string }).id
    const olga = await insertDonor(otherOrgId, OLGA)
    await insertGift(otherOrgId, olga, 70, `${YEAR}-02-02`)
    const now = new Date().toISOString()
    const sent = await admin
      .from("mailings")
      .insert({
        org_id: otherOrgId,
        status: "sent",
        subject: `${PREFIX} elsewhere statement`,
        look: "branded",
        from_style: "org",
        blocks: [],
        audience: { group: null, excludedDonorIds: [], extraEmails: [] },
        audience_label: sendTitle(YEAR),
        from_name: "Elsewhere",
        from_email: "zz3c-elsewhere@mail.example.test",
        reply_to: "zz3c.elsewhere.owner@example.test",
        org_snapshot: { name: "Elsewhere", logoUrl: null, postalAddress: "9 Elsewhere Road" },
        recipient_count: 1,
        queued_at: now,
        finished_at: now,
      })
      .select("id")
      .single()
    if (sent.error || !sent.data) throw new Error(`mailings: ${sent.error?.message}`)
    otherMailingId = (sent.data as { id: string }).id
    dbError("mailing_statements", (await admin.from("mailing_statements").insert({ mailing_id: otherMailingId, org_id: otherOrgId, year: YEAR })).error)
    dbError(
      "mailing_recipients",
      (
        await admin.from("mailing_recipients").insert({
          mailing_id: otherMailingId,
          org_id: otherOrgId,
          email: OLGA.email,
          email_key: OLGA.email,
          name: OLGA.name,
          donor_ids: [olga],
          status: "sent",
          sent_at: now,
          provider_message_id: `captured:${PREFIX}-elsewhere`,
          unsubscribe_token: randomBytes(32).toString("base64url"),
        })
      ).error
    )
  })

  test.afterAll(async () => {
    test.setTimeout(180_000)
    assertLocalStack()
    if (!orgId) return
    try {
      await setRole("owner")
      await cleanUp()
      if (savedSender) dbError("mailing_sender_settings", (await admin.from("mailing_sender_settings").upsert(savedSender, { onConflict: "org_id" })).error)
      if (savedTax) await setTax(savedTax.tax_id, savedTax.legal_501c3_wording)
    } finally {
      try {
        if (savedSubscription) dbError("subscriptions", (await admin.from("subscriptions").update(savedSubscription).eq("org_id", orgId)).error)
      } finally {
        await setFeature(orgId, "experience_v2", false)
      }
    }
  })

  test.beforeEach(async ({ page }) => {
    // The script also runs inside the sandboxed preview frame, which has no storage: ignore it there.
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("theme", "light")
      } catch {}
    })
    // A page that is sending warns before it is left; leaving it is the point of one test.
    page.on("dialog", (dialog) => void dialog.accept().catch(() => undefined))
  })

  test("the tab sits between Group emails and Templates; the old Settings address opens it and Settings no longer lists it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/settings?tab=year-end")
    await expect(page.getByTestId("mailings-tab-statements")).toHaveAttribute("aria-selected", "true")
    await expect(tab(page)).toBeVisible({ timeout: 30_000 })
    await expect(page).toHaveURL(/\/dashboard\/mailings$/)
    await expect(page.getByRole("tablist", { name: "Mailings" }).getByRole("tab")).toHaveText(["Group emails", W.tab, "Templates"])

    await loaded(page, "/settings?tab=profile")
    const list = page.getByRole("navigation", { name: "Settings" })
    await expect(list.getByRole("link", { name: "Profile" })).toBeVisible()
    await expect(list.getByRole("link", { name: "Year-end statements" })).toHaveCount(0)
    await expect(list).not.toContainText("Moving soon")
  })

  test("which year and who gets one: the counts are the database's, each person's line says where they stand, and sending waits for the sending details", async ({ page }) => {
    test.setTimeout(120_000)
    await openTab(page)

    // The year line, worked out here from the gifts themselves.
    const gifts = await fetchAllRows<{ donor_id: string | null; amount: number | null }>((from, to) =>
      admin.from("donations").select("donor_id, amount").eq("org_id", orgId).gte("date", `${YEAR}-01-01`).lte("date", `${YEAR}-12-31`).order("id").range(from, to)
    )
    const givers = [...new Set(gifts.filter((g) => g.donor_id && g.amount !== null).map((g) => g.donor_id as string))]
    let withEmail = 0
    for (let i = 0; i < givers.length; i += 200) {
      const { data, error } = await admin.from("donors").select("id, email").eq("org_id", orgId).in("id", givers.slice(i, i + 200))
      dbError("donors", error)
      withEmail += ((data ?? []) as Array<{ email: string | null }>).filter((d) => d.email?.trim()).length
    }
    await expect(page.getByTestId("statement-year-line")).toHaveText(yearLine(givers.length, withEmail, YEAR))
    await expect(page.getByTestId("statement-year").locator("option")).toHaveText(YEARS.map(String))
    await expect(page.getByTestId("statement-subject")).not.toBeEmpty()

    await findOurs(page)
    await expect(tab(page).getByTestId("statement-person")).toHaveCount(6)
    await expect(row(page, ANN.name)).toContainText(`${money(ANN_TOTAL)} · 3 gifts`)
    await expect(row(page, ANN.name)).toContainText(`+ ${money(ANN_DAF.amount)} through a donor-advised fund`)
    await expect(row(page, ANN.name).getByTestId("statement-state")).toHaveText("Ready")
    await expect(row(page, CARA.name)).toContainText(`${money(0)} · No gifts`)
    await expect(row(page, CARA.name)).toContainText(`+ ${money(300)} through a donor-advised fund`)
    await expect(row(page, CARA.name).getByTestId("statement-state")).toHaveText("Ready")
    // Unsubscribed from group email: still gets a statement.
    await expect(row(page, DAN.name).getByTestId("statement-state")).toHaveText("Ready")
    await expect(row(page, DAN.name)).toContainText(W.unsubscribed)
    await expect(box(page, DAN.name)).toBeVisible()
    // A bounced address and no address: no tick.
    await expect(row(page, EVE.name).getByTestId("statement-state")).toHaveText("Can't be emailed")
    await expect(box(page, EVE.name)).toHaveCount(0)
    await expect(row(page, FINN.name).getByTestId("statement-state")).toHaveText("No email address")
    await expect(box(page, FINN.name)).toHaveCount(0)
    await expect(tab(page)).toContainText("no email address. Printing statements comes later.")

    // No sending details yet, and no tax ID: the first stops a send, the second only warns.
    await box(page, CARA.name).check()
    await expect(page.getByTestId("ticked-line")).toHaveText(tickedLine(1, 1))
    await expect(page.getByTestId("send-problems")).toContainText(W.senderNeeded)
    await expect(page.getByTestId("send-button")).toBeDisabled()
    await expect(page.getByTestId("missing-tax-id")).toContainText(W.missingTaxId)
    await tab(page).getByRole("button", { name: W.senderLink }).click()
    await expect(page.getByTestId("mailings-tab-emails")).toHaveAttribute("aria-selected", "true")
  })

  test("the preview is the person's real statement: every gift, the total, donor-advised fund gifts apart, two people at one address together, the note, no Unsubscribe", async ({ page }) => {
    test.setTimeout(120_000)
    await putSender()
    await setTax(TAX_ID, TAX_WORDING)
    await openTab(page)
    await expect(page.getByTestId("missing-tax-id")).toHaveCount(0)
    await expect(page.getByTestId("statement-subject")).toHaveText(statementSubject(YEAR, SENDER_NAME))
    await expect(tab(page).getByText(W.showNone, { exact: true })).toBeVisible()

    await findOurs(page)
    await box(page, ANN.name).check()
    const html = await previewHtml(page, ANN.name)
    const words = wordsOf(html)
    // Nothing in the frame can run.
    await expect(frame(page)).toHaveAttribute("sandbox", "")
    expect(words).toContain(givingHeading(YEAR))
    expect(words).toContain("1 Elm St")
    expect(words).toContain("Fargo, ND 58102")
    for (const g of ANN_GIFTS) {
      expect(words).toContain(giftDate(g.date))
      expect(words).toContain(money(g.amount))
    }
    expect(words).toContain(FUND)
    expect(words).toContain(`${W.total} ${money(ANN_TOTAL)}`)
    // The donor-advised fund gift: under its own heading, after the total, and not in it.
    expect(words).toContain(W.dafHeading)
    expect(words).toContain(W.dafNotInTotal)
    expect(words.indexOf(money(ANN_DAF.amount))).toBeGreaterThan(words.indexOf(`${W.total} ${money(ANN_TOTAL)}`))
    expect(words).not.toContain(money(ANN_TOTAL + ANN_DAF.amount))
    // Other years' gifts are not on it.
    expect(words).not.toContain(money(999))
    expect(words).not.toContain(money(888))
    expect(words).toContain(`${W.taxIdLabel}: ${TAX_ID}`)
    expect(words).toContain(TAX_WORDING)
    expect(words).toContain(W.noGoods)
    expect(words).toContain(SENDER_NAME)
    expect(words).toContain("It's a record for your taxes, so it is sent even if you've unsubscribed from group email.")
    // No link of any kind, so no Unsubscribe link.
    expect(html).not.toContain("<a ")
    expect(html.toLowerCase()).not.toContain("/unsubscribe")
    await expect(tab(page)).toContainText(`This is the real statement for ${ANN.name}`)

    // Bob has the same address: one email between them, a section each.
    await box(page, BOB.name).check()
    await expect(page.getByTestId("ticked-line")).toHaveText(tickedLine(2, 1))
    const both = wordsOf(await previewHtml(page, BOB.name))
    expect(both).toContain(ANN.name)
    expect(both).toContain(`${W.total} ${money(ANN_TOTAL)}`)
    expect(both).toContain(`${W.total} ${money(40)}`)
    await expect(page.getByTestId("statement-show").locator("option")).toHaveText([ANN.name, BOB.name])

    // Cara gave only through a donor-advised fund: she still gets one, and it says so.
    await box(page, CARA.name).check()
    await page.getByTestId("statement-show").selectOption({ label: CARA.name })
    const cara = wordsOf(await previewHtml(page, CARA.name))
    expect(cara).toContain(W.dafOnly)
    expect(cara).toContain(money(300))
    expect(cara).not.toContain(ANN.name)

    // The note goes above the gifts.
    await page.getByTestId("statement-note").fill(NOTE)
    const noted = wordsOf(await previewHtml(page, NOTE))
    expect(noted.indexOf(NOTE)).toBeLessThan(noted.indexOf(givingHeading(YEAR)))
    expect(noted.indexOf(NOTE)).toBeGreaterThan(-1)

    // A test goes only to the person signed in, and writes nothing.
    await page.getByTestId("statement-test").click()
    await expect(tab(page).getByText(`${W.testSent} ${ownerEmail}.`, { exact: true })).toBeVisible({ timeout: 30_000 })
    expect(await statementSends()).toHaveLength(0)
  })

  test("sending: Undo sends nothing; then the hold, the result, and every row it writes, an unsubscribed person included", async ({ page }) => {
    test.setTimeout(180_000)
    await openTab(page)
    await findOurs(page)
    for (const p of [ANN, BOB, CARA, DAN]) await box(page, p.name).check()
    await expect(page.getByTestId("ticked-line")).toHaveText(tickedLine(4, 3))
    await page.getByTestId("statement-note").fill(NOTE)

    // Undo during the ten seconds: nothing is made.
    await sendNow(page, 4)
    await expect(page.getByTestId("confirm-send")).toHaveCount(0)
    await page.getByRole("button", { name: "Undo" }).click()
    await expect(page.getByTestId("send-button")).toBeVisible()
    await page.waitForTimeout(1_500)
    expect(await statementSends()).toHaveLength(0)

    // The window says what will happen.
    await page.getByTestId("send-button").click()
    const dialog = page.getByTestId("confirm-send")
    await expect(dialog).toContainText(`Each person gets their own ${YEAR} giving statement from ${SENDER_NAME}.`)
    await expect(dialog).toContainText("People who unsubscribed from group email get theirs too.")
    await expect(dialog).toContainText("3 emails in all")
    await dialog.getByTestId("send-now").click()
    await expect(page.getByTestId("send-hold")).toContainText("Sending in")
    await page.waitForTimeout(HOLD_MS)
    await expect(page.getByText(`Sent to ${people(3)}.`, { exact: true })).toBeVisible({ timeout: 60_000 })
    // The ones that fail are sent again from this tab, never with "Try those again".
    await expect(page.getByTestId("retry-failed")).toHaveCount(0)

    const sends = await statementSends()
    expect(sends).toHaveLength(1)
    firstSendId = sends[0].mailing_id
    expect(sends[0]).toMatchObject({ year: YEAR, note: NOTE, tax_id: TAX_ID })
    await expect.poll(() => mailingStatus(firstSendId), { timeout: 30_000 }).toBe("sent")
    const mailing = await admin.from("mailings").select("subject, from_name, org_snapshot").eq("id", firstSendId).single()
    dbError("mailings", mailing.error)
    expect(mailing.data).toMatchObject({ subject: statementSubject(YEAR, SENDER_NAME), from_name: SENDER_NAME })

    const rows = await recipients(firstSendId)
    expect(rows.map((r) => r.email_key)).toEqual([CARA.email, DAN.email, HOME_KEY])
    for (const r of rows) {
      expect(r.status).toBe("sent")
      if (!r.provider_message_id?.startsWith("captured:")) throw new Error(`${MODE_ERROR} (got ${String(r.provider_message_id)})`)
    }
    // Each person's statement was frozen from the gifts in the database.
    const home = rows.find((r) => r.email_key === HOME_KEY)
    expect(home?.statement?.sections.map((s) => [s.name, Number(s.total), s.gifts.length, Number(s.dafTotal)])).toEqual([
      [ANN.name, ANN_TOTAL, 3, ANN_DAF.amount],
      [BOB.name, 40, 1, 0],
    ])
    expect(new Set(home?.donor_ids)).toEqual(new Set([ids.ann, ids.bob]))
    const cara = rows.find((r) => r.email_key === CARA.email)
    expect(cara?.statement?.sections.map((s) => [Number(s.total), s.gifts.length, s.dafGifts.length, Number(s.dafTotal)])).toEqual([[0, 0, 1, 300]])

    // The do-not-email list is as it was: nobody added, nobody removed.
    const optOuts = await admin.from("mailing_opt_outs").select("email_key, reason").eq("org_id", orgId).ilike("email_key", "zz3c.%").order("email_key")
    dbError("mailing_opt_outs", optOuts.error)
    expect(optOuts.data).toEqual([
      { email_key: DAN.email, reason: "unsubscribed" },
      { email_key: EVE.email, reason: "bounced" },
    ])

    // One timeline line per person, at 0 points.
    const four = [ids.ann, ids.bob, ids.cara, ids.dan]
    await expect.poll(async () => (await timeline(timelineSubject(YEAR), four)).length, { timeout: 30_000 }).toBe(4)
    for (const t of await timeline(timelineSubject(YEAR), four)) expect(t).toMatchObject({ touchpoint_type: "receipt", points: 0 })
    expect(await timeline(`Group email: ${statementSubject(YEAR, SENDER_NAME)}`, four)).toHaveLength(0)

    // Back on the tab: they read "Sent", unticked, and the send is listed here, not under Group emails.
    await page.getByTestId("statements-back").click()
    await expect(page.getByTestId("statement-year-line")).toBeVisible({ timeout: 30_000 })
    await findOurs(page)
    for (const p of [ANN, BOB, CARA, DAN]) {
      await expect(row(page, p.name).getByTestId("statement-state")).toHaveText(/^Sent /)
      await expect(box(page, p.name)).not.toBeChecked()
    }
    await expect(page.getByTestId("statements-sent-list")).toContainText(`${sendTitle(YEAR)} · ${people(3)}`)
    await page.getByTestId("mailings-tab-emails").click()
    await expect(page.locator("#mailings-panel-emails")).not.toContainText(statementSubject(YEAR, SENDER_NAME))
    await expect(page.locator("#mailings-panel-emails")).not.toContainText(sendTitle(YEAR))
  })

  test("a statement goes once: ticking someone already sent asks about a second copy, and only a yes sends it", async ({ page }) => {
    test.setTimeout(120_000)
    await openTab(page)
    await findOurs(page)

    // "Everyone ready" leaves the people already sent alone.
    await page.getByTestId("tick-ready").click()
    for (const p of [ANN, BOB, CARA, DAN]) await expect(box(page, p.name)).not.toBeChecked()
    await page.getByTestId("tick-clear").click()

    await box(page, ANN.name).click()
    const ask = row(page, ANN.name).getByTestId("second-copy")
    await expect(ask).toContainText(W.secondCopyTitle)
    await expect(ask).toContainText(`${ANN.name} was sent their ${YEAR} statement on`)
    await ask.getByRole("button", { name: W.cancel }).click()
    await expect(box(page, ANN.name)).not.toBeChecked()
    await expect(box(page, ANN.name)).toBeFocused()
    await expect(page.getByTestId("ticked-line")).toHaveText(tickedLine(0, 0))

    await box(page, ANN.name).click()
    await row(page, ANN.name).getByTestId("second-copy-yes").click()
    await expect(box(page, ANN.name)).toBeChecked()
    await previewHtml(page, ANN.name)
    await painted(page)
    await reviewShot(page, "statements-second-copy-light-1440", true)

    await page.getByTestId("send-button").click()
    await expect(page.getByTestId("confirm-send")).toContainText("It is a second copy.")
    await page.getByTestId("send-now").click()
    await page.waitForTimeout(HOLD_MS)
    await expect(page.getByText(`Sent to ${people(1)}.`, { exact: true })).toBeVisible({ timeout: 60_000 })

    const sends = await statementSends()
    expect(sends).toHaveLength(2)
    const second = await recipients(sends[1].mailing_id)
    expect(second.map((r) => [r.email_key, r.status, r.statement?.sections.map((s) => s.name)])).toEqual([[HOME_KEY, "sent", [ANN.name]]])
    // The first send's row for that address is untouched.
    expect((await recipients(firstSendId)).find((r) => r.email_key === HOME_KEY)?.status).toBe("sent")
  })

  test("a sent statement's own page shows it as it was sent, with no Use again; a later gift does not change it", async ({ page }) => {
    test.setTimeout(120_000)
    await insertGift(orgId, ids.ann, 7777, `${YEAR}-10-10`)
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await loaded(page, `/dashboard/mailings/${firstSendId}`)
      const editor = page.locator('[data-testid="mailing-editor"]:not([aria-busy="true"])')
      await expect(editor.getByRole("heading", { level: 1 })).toHaveText(sendTitle(YEAR))
      await expect(editor.getByRole("link", { name: W.tab })).toHaveAttribute("href", TAB_URL)
      await expect(editor.getByRole("button", { name: "Use again" })).toHaveCount(0)
      await expect(editor.getByTestId("sent-line")).toContainText(`Sent to ${people(3)}`)
      await expect(editor.getByTestId("sent-people").getByRole("listitem")).toHaveCount(3)
      const html = (await editor.getByTestId("preview-frame").locator("iframe").getAttribute("srcdoc")) ?? ""
      const words = wordsOf(html)
      expect(words).toContain(NOTE)
      expect(words).toContain(givingHeading(YEAR))
      expect(words).not.toContain(money(7777))
      expect(html).not.toContain("<a ")
      await painted(page)
      await reviewShot(page, "statements-sent-page-light-1440", true)
    } finally {
      dbError("donations", (await admin.from("donations").delete().eq("donor_id", ids.ann).eq("amount", 7777)).error)
    }
  })

  test("a member can look and send themselves a test, but not send", async ({ page }) => {
    test.setTimeout(120_000)
    await setRole("member")
    try {
      await openTab(page)
      await findOurs(page)
      await expect(tab(page).getByText(W.membersLine, { exact: true })).toBeVisible()
      await expect(page.getByTestId("send-button")).toHaveCount(0)
      // Ann was sent hers: a member can still tick her (as a second copy) to look at it.
      await box(page, ANN.name).click()
      await row(page, ANN.name).getByTestId("second-copy-yes").click()
      await previewHtml(page, ANN.name)
      await page.getByTestId("statement-test").click()
      await expect(tab(page).getByText(`${W.testSent} ${ownerEmail}.`, { exact: true })).toBeVisible({ timeout: 30_000 })
      await expect(page.getByTestId("send-hold")).toHaveCount(0)
      expect(await statementSends()).toHaveLength(2)
    } finally {
      await setRole("owner")
    }
  })

  test("another organisation's givers and statement sends never reach this one", async ({ page }) => {
    test.setTimeout(120_000)
    await openTab(page)
    await findOurs(page)
    await expect(tab(page).getByTestId("statement-person")).toHaveCount(6)
    await expect(tab(page)).not.toContainText(OLGA.name)
    // Two sends listed: both this organisation's.
    await expect(page.getByTestId("statements-sent-list").getByRole("listitem")).toHaveCount(2)
    await page.goto(`/dashboard/mailings/${otherMailingId}`)
    await expect(page.getByText("We couldn't find this email.", { exact: true })).toBeVisible()
    expect((await statementSends(otherOrgId)).map((s) => s.mailing_id)).toEqual([otherMailingId])
    expect(await recipients(otherMailingId)).toHaveLength(1)
  })

  test("on the free trial a send is held to 50 addresses, and the words say so", async ({ page }) => {
    test.setTimeout(120_000)
    const before = await admin.from("subscriptions").select("plan_id, trial_tier, status, trial_ends_at").eq("org_id", orgId).single()
    dbError("subscriptions", before.error)
    savedSubscription = before.data as Record<string, unknown>
    expect(savedSubscription.plan_id).not.toBe("trial")
    try {
      const set = await admin
        .from("subscriptions")
        .update({ plan_id: "trial", trial_tier: null, status: "trialing", trial_ends_at: new Date(Date.now() + 10 * 86_400_000).toISOString() })
        .eq("org_id", orgId)
      dbError("subscriptions", set.error)
      await openTab(page, 1440, QUIET_YEAR)
      await expect(page.getByTestId("statement-year-line")).toHaveText(yearLine(BULK, BULK, QUIET_YEAR))
      await page.getByTestId("tick-ready").click()
      await expect(page.getByTestId("ticked-line")).toHaveText(tickedLine(BULK, BULK))
      const sentence = statementCapSentence(BULK, TRIAL_LIMITS) ?? ""
      expect(sentence).toContain("Choose a plan to lift the limit.")
      await expect(page.getByTestId("send-problems")).toContainText(sentence)
      await expect(page.getByTestId("send-button")).toBeDisabled()
      expect(await statementSends()).toHaveLength(2)
    } finally {
      dbError("subscriptions", (await admin.from("subscriptions").update(savedSubscription).eq("org_id", orgId)).error)
      savedSubscription = null
    }
  })

  test("leaving a send half-way pauses it; Continue finishes it and nobody gets two", async ({ page }) => {
    test.setTimeout(240_000)
    await openTab(page, 1440, QUIET_YEAR)
    await page.getByTestId("tick-ready").click()
    await expect(page.getByTestId("ticked-line")).toHaveText(tickedLine(BULK, BULK))

    // Slow each batch so there is time to leave after the first one.
    const unslow = await slowActions(page, 1_500)
    await sendNow(page, BULK)
    await expect(page.getByText(new RegExp(`^Sending\\. [1-9][0-9,]* of ${BULK}\\.$`))).toBeVisible({ timeout: 90_000 })
    await unslow()
    await openTab(page, 1440, QUIET_YEAR)

    const sends = await statementSends()
    expect(sends).toHaveLength(3)
    const id = sends[2].mailing_id
    const active = page.getByTestId("statements-active-list").getByRole("listitem").filter({ hasText: sendTitle(QUIET_YEAR) })
    await expect(active, "the whole send finished before the page was left; the batches were not slow enough").toBeVisible()
    await expect(active.getByText(new RegExp(`^Paused, [0-9,]+ of ${BULK} sent$`))).toBeVisible()
    expect(await mailingStatus(id)).toBe("sending")
    // While it is going, another send for that year cannot start.
    await expect(page.getByTestId("send-problems")).toContainText(refusalSentence("running", QUIET_YEAR))
    // It is not under Group emails.
    await page.getByTestId("mailings-tab-emails").click()
    await expect(page.locator("#mailings-panel-emails")).not.toContainText("Still sending")
    await page.getByTestId("mailings-tab-statements").click()

    await active.getByRole("link", { name: W.open, exact: true }).click()
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(sendTitle(QUIET_YEAR))
    await expect(page.getByText(new RegExp(`^Paused\\. [0-9,]+ of ${BULK} sent\\.$`))).toBeVisible()
    await page.getByTestId("continue-sending").click()
    await expect(page.getByText(`Sent to ${people(BULK)}.`, { exact: true })).toBeVisible({ timeout: 120_000 })

    await expect.poll(() => mailingStatus(id), { timeout: 30_000 }).toBe("sent")
    const rows = await recipients(id)
    expect(rows).toHaveLength(BULK)
    expect(rows.every((r) => r.status === "sent" && r.provider_message_id?.startsWith("captured:"))).toBe(true)
    expect(new Set(rows.map((r) => r.email_key)).size).toBe(BULK)
    expect(new Set(rows.map((r) => r.provider_message_id)).size).toBe(BULK)
    expect(rows.every((r) => r.statement?.sections.length === 1 && Number(r.statement.sections[0].total) === 25)).toBe(true)
    await expect.poll(async () => (await timeline(timelineSubject(QUIET_YEAR), bulkIds)).length, { timeout: 60_000 }).toBe(BULK)
    expect(new Set((await timeline(timelineSubject(QUIET_YEAR), bulkIds)).map((t) => t.donor_id)).size).toBe(BULK)
  })

  for (const scheme of ["light", "dark"] as const) {
    test.describe(`review screenshots, ${scheme}`, () => {
      test.use({ colorScheme: scheme })

      test(`the tab and a sent statement at 1440 and 375, ${scheme}`, async ({ page }) => {
        test.setTimeout(180_000)
        await page.addInitScript((value) => {
          try {
            window.localStorage.setItem("theme", value)
          } catch {}
        }, scheme)
        for (const width of [1440, 375]) {
          await openTab(page, width)
          await findOurs(page)
          // Dan was sent his: ask for a second copy, then show the statement.
          await box(page, DAN.name).click()
          await expect(row(page, DAN.name).getByTestId("second-copy")).toBeVisible()
          await reviewShot(page, `statements-ask-${scheme}-${width}`, true)
          await row(page, DAN.name).getByTestId("second-copy-yes").click()
          await box(page, ANN.name).click()
          await row(page, ANN.name).getByTestId("second-copy-yes").click()
          await page.getByTestId("statement-show").selectOption({ label: ANN.name })
          await previewHtml(page, ANN.name)
          await expect
            .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
              message: `sideways scroll at ${width}`,
            })
            .toBeLessThanOrEqual(0)
          await page.waitForTimeout(300)
          await previewShot(page, `statements-preview-${scheme}-${width}`)
          await reviewShot(page, `statements-tab-${scheme}-${width}`, true)

          await page.getByTestId("send-button").click()
          await expect(page.getByTestId("confirm-send")).toBeVisible()
          await page.waitForTimeout(300)
          await reviewShot(page, `statements-confirm-${scheme}-${width}`)
          await page.getByTestId("confirm-send").getByRole("button", { name: W.goBack }).click()

          await loaded(page, `/dashboard/mailings/${firstSendId}`)
          await expect(page.locator('[data-testid="mailing-editor"]:not([aria-busy="true"])').getByRole("heading", { level: 1 })).toHaveText(sendTitle(YEAR))
          await page.waitForTimeout(300)
          await previewShot(page, `statements-sent-preview-${scheme}-${width}`)
          await reviewShot(page, `statements-sent-${scheme}-${width}`, true)
        }
      })
    })
  }
})
