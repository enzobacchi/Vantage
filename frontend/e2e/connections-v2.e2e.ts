import { expect, test, type Browser, type BrowserContext, type Page, type Route } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { windowStart } from "@/lib/connections/arrivals"
import { count, day, gifts as giftsText } from "@/lib/connections/format"
import { KNOWN_SOURCES, type KnownSource } from "@/lib/connections/types"
import { localDate } from "@/lib/home/week"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Connections (`/settings?tab=integrations`) against the local stack.
 *
 * The suite inserts its own donor and gifts into the sample organisation (E2E_ORG_NAME),
 * all named or marked "Zz13 ...", a temporary teammate with the `member` role
 * ("zz13-teammate@example.test"), a Gmail sending row for the signed-in owner, and a
 * temporary second organisation ("Zz13 Other Organisation") with its own gifts,
 * QuickBooks row, Gmail row and group-email sending details. All of it is removed
 * afterwards, also after a failure; a crashed earlier run is cleaned up at the start.
 *
 * The QuickBooks states are set up by writing the sample organisation's own row. Every
 * column this file changes is read in `beforeAll` and written back in `afterAll`:
 * qb_realm_id, qb_access_token, qb_refresh_token, last_synced_at, qb_needs_reconnect,
 * qb_last_sync_error, qb_writeback_enabled. The status route only checks that
 * `qb_realm_id` and `qb_refresh_token` are present (it never decrypts), so the tokens
 * are a placeholder string that is not a token.
 *
 * Nothing leaves this machine: `/api/sync`, `/api/quickbooks/auth`, `/api/gmail/auth`,
 * `/api/gmail/disconnect`, `/api/account/export` and `/api/export` are answered by the
 * test itself in every test (a real sync with the placeholder tokens would rewrite the
 * fixture row). `experience_v2` is left off at the end, as every other suite expects.
 *
 * ── Gifts (W0 = local midnight six days before today, the page's window start) ──
 *
 *   manual       now − 2 h (in), exactly W0 (in, first moment), W0 − 1 s (out)
 *   voice        now − 3 h (in)
 *   csv_import   W0 − 3 days (out: the spreadsheet lane says "Last one on …")
 *   quickbooks   now − 1 h (in), now − 5 h (in), W0 − 2 days (out)
 *   zz13_other   now − 4 h (in: not a known source, so "Other")
 *
 * The sample organisation's own gifts are counted first, so the expected numbers are
 * the baseline plus the fixture, worked out here.
 */

const PREFIX = "Zz13"
const PAGE_URL = "/settings?tab=integrations"
const OTHER_ORG = `${PREFIX} Other Organisation`
const WIDTHS = [1440, 1024, 768, 375]
const WINDOW = "in the last 7 days"

/** Fixed company ids, unique in `organizations.qb_realm_id`. */
const REALM = "9341013013"
const OTHER_REALM = "9341013099"
/** Not a token: the status route only checks the column is filled. */
const PLACEHOLDER_TOKEN = "zz13-placeholder-not-a-token"
const REASON = `${PREFIX} QuickBooks refused the refresh token.`

const GMAIL_EMAIL = "zz13-sender@example.test"
const OTHER_GMAIL_EMAIL = "zz13-elsewhere@example.test"
const OTHER_SLUG = "zz13-elsewhere"
const OTHER_ERROR = `${PREFIX} elsewhere error`
const OTHER_SOURCE = "zz13_elsewhere"

const TEAMMATE = { email: "zz13-teammate@example.test", fullName: `${PREFIX} Tessa Teammate` }

const STRIPE_SENTENCE = "Gifts from Stripe or a giving page reach Vantage once they are recorded in QuickBooks."
const LIMIT_MESSAGE = "You have asked three times this hour. Try again later, or download the files one at a time."
const RETURN_PARAMS = ["qb", "realmId", "qb_error", "gmail", "gmail_error"] as const

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const HOUR = 3_600_000
const DAY = 24 * HOUR

const QB_COLUMNS = [
  "qb_realm_id",
  "qb_access_token",
  "qb_refresh_token",
  "last_synced_at",
  "qb_needs_reconnect",
  "qb_last_sync_error",
  "qb_writeback_enabled",
] as const
type QbColumn = (typeof QB_COLUMNS)[number]
type QbRow = Record<QbColumn, unknown>

// ── Module state (filled in beforeAll) ──────────────────────────────────────

let orgId = ""
let ownerId = ""
let ownerEmail = ""
let teammateId = ""
let donorId = ""
let priorV2: boolean | null = null
let qbSnapshot: QbRow | null = null
/** The owner's own Gmail row in the sample organisation before this file ran (put back afterwards). */
let gmailSnapshot: Record<string, unknown> | null = null
const otherOrg = { id: "", donorId: "" }

/** When the window opened, as the page will work it out (this machine's time zone, as the browser's). */
let W0 = new Date(0)

interface GiftFixture {
  source: string
  createdAt: Date
}
let GIFTS: GiftFixture[] = []

interface SourceCount {
  count: number
  last: string | null
}
interface Counts {
  windowTotal: number
  bySource: Record<KnownSource, SourceCount>
}
let baseline: Counts | null = null

// ── What the fixtures should add up to (worked out here, not by the app) ────

const later = (a: string | null, b: string | null): string | null =>
  a === null ? b : b === null ? a : Date.parse(a) >= Date.parse(b) ? a : b

interface Expected {
  qb: SourceCount
  hand: SourceCount
  csv: SourceCount
  other: number
}

function expected(): Expected {
  if (!baseline) throw new Error("Baseline was not read")
  const b = baseline
  const inWindow = (g: GiftFixture) => g.createdAt.getTime() >= W0.getTime()
  const add = (sources: string[], base: SourceCount): SourceCount => {
    let n = base.count
    let last = base.last
    for (const g of GIFTS) {
      if (!sources.includes(g.source)) continue
      if (inWindow(g)) n += 1
      last = later(last, g.createdAt.toISOString())
    }
    return { count: n, last }
  }
  const knownBase = KNOWN_SOURCES.reduce((s, k) => s + b.bySource[k].count, 0)
  const otherFixture = GIFTS.filter((g) => !(KNOWN_SOURCES as readonly string[]).includes(g.source) && inWindow(g)).length
  return {
    qb: add(["quickbooks"], b.bySource.quickbooks),
    hand: add(
      ["manual", "voice"],
      { count: b.bySource.manual.count + b.bySource.voice.count, last: later(b.bySource.manual.last, b.bySource.voice.last) }
    ),
    csv: add(["csv_import"], b.bySource.csv_import),
    other: Math.max(0, b.windowTotal - knownBase) + otherFixture,
  }
}

const now = () => new Date()
const dayOf = (iso: string) => day(iso, now(), TZ)

/** Scout's sentence with nothing connected, from the fixture. */
function offSummary(e: Expected): string {
  const n = e.hand.count + e.csv.count
  if (n === 0) return "Nothing is plugged in yet. Gifts reach Vantage when someone enters them or brings in a spreadsheet."
  return `Nothing is plugged in yet. ${giftsText(n)} ${n === 1 ? "was" : "were"} added by hand or from a spreadsheet ${WINDOW}.`
}

function reconnectSummary(e: Expected): string {
  return e.qb.last
    ? `QuickBooks needs reconnecting. Nothing has arrived from it since ${dayOf(e.qb.last)}.`
    : "QuickBooks needs reconnecting."
}

/** The hidden sentence-per-lane paragraph, for a QuickBooks lane given its own sentence. */
function pictureSentences(e: Expected, qbSentence: string): string {
  const out = [qbSentence]
  if (e.hand.last !== null) {
    out.push(
      e.hand.count > 0
        ? `Entered by hand: ${count(e.hand.count)} ${WINDOW}.`
        : `Entered by hand: last one on ${dayOf(e.hand.last)}.`
    )
  }
  if (e.csv.last !== null) {
    out.push(
      e.csv.count > 0
        ? `From a spreadsheet: ${count(e.csv.count)} ${WINDOW}.`
        : `From a spreadsheet: last one on ${dayOf(e.csv.last)}.`
    )
  }
  if (e.other > 0) out.push(`Other: ${count(e.other)} ${WINDOW}.`)
  return out.join(" ")
}

/* ───────── Database fixtures ───────── */

/** The organisation's gifts added since `since`, counted here with plain queries. */
async function readCounts(org: string, since: Date): Promise<Counts> {
  assertLocalStack()
  const sinceIso = since.toISOString()
  const total = await admin
    .from("donations")
    .select("id", { count: "exact", head: true })
    .eq("org_id", org)
    .gte("created_at", sinceIso)
  if (total.error) throw new Error(`donations: ${total.error.message}`)
  const bySource = {} as Record<KnownSource, SourceCount>
  for (const source of KNOWN_SOURCES) {
    const n = await admin
      .from("donations")
      .select("id", { count: "exact", head: true })
      .eq("org_id", org)
      .eq("source", source)
      .gte("created_at", sinceIso)
    if (n.error) throw new Error(`donations: ${n.error.message}`)
    const newest = await admin
      .from("donations")
      .select("created_at")
      .eq("org_id", org)
      .eq("source", source)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (newest.error) throw new Error(`donations: ${newest.error.message}`)
    bySource[source] = {
      count: n.count ?? 0,
      last: (newest.data as { created_at: string } | null)?.created_at ?? null,
    }
  }
  return { windowTotal: total.count ?? 0, bySource }
}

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

async function removeOtherOrgs() {
  assertLocalStack()
  const { data: orgs, error } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (error) throw new Error(`organizations: ${error.message}`)
  for (const org of (orgs ?? []) as Array<{ id: string }>) {
    const { data: inOrg, error: donorsError } = await admin.from("donors").select("id").eq("org_id", org.id)
    if (donorsError) throw new Error(`donors: ${donorsError.message}`)
    await deleteDonors(((inOrg ?? []) as Array<{ id: string }>).map((d) => d.id))
    const gifts = await admin.from("donations").delete().eq("org_id", org.id)
    if (gifts.error) throw new Error(`donations: ${gifts.error.message}`)
    const gmail = await admin.from("gmail_credentials").delete().eq("org_id", org.id)
    if (gmail.error) throw new Error(`gmail_credentials: ${gmail.error.message}`)
    // Group email's table exists only with the Mailings migration; a missing table is not a leftover.
    await admin.from("mailing_sender_settings").delete().eq("org_id", org.id)
    const removed = await admin.from("organizations").delete().eq("id", org.id)
    if (removed.error) throw new Error(`organizations: ${removed.error.message}`)
  }
  otherOrg.id = ""
  otherOrg.donorId = ""
}

/** Removes everything this file inserts, found by name, so a dead earlier run is cleaned up too. */
async function cleanup() {
  assertLocalStack()
  if (!orgId) return
  await removeOtherOrgs()

  const found = new Set<string>(donorId ? [donorId] : [])
  const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  if (error) throw new Error(`donors: ${error.message}`)
  for (const d of (data ?? []) as Array<{ id: string }>) found.add(d.id)
  await deleteDonors([...found])
  donorId = ""

  const gifts = await admin.from("donations").delete().eq("org_id", orgId).ilike("memo", `${PREFIX} %`)
  if (gifts.error) throw new Error(`donations: ${gifts.error.message}`)

  const gmail = await admin
    .from("gmail_credentials")
    .delete()
    .eq("org_id", orgId)
    .in("google_email", [GMAIL_EMAIL, OTHER_GMAIL_EMAIL])
  if (gmail.error) throw new Error(`gmail_credentials: ${gmail.error.message}`)

  await removeTeammate()
}

async function readQbRow(org: string): Promise<QbRow> {
  const { data, error } = await admin.from("organizations").select(QB_COLUMNS.join(",")).eq("id", org).single()
  if (error || !data) throw new Error(`organizations: ${error?.message ?? "not found"}`)
  return data as unknown as QbRow
}

async function writeQbRow(values: Partial<Record<QbColumn, unknown>>, org = orgId) {
  assertLocalStack()
  const { error } = await admin.from("organizations").update(values).eq("id", org)
  if (error) throw new Error(`organizations: ${error.message}`)
}

type QbFixture = "off" | "on" | "stale" | "flagged" | "dropped"

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

/** Puts the sample organisation's QuickBooks columns in one of the page's states. */
async function setQuickBooks(state: QbFixture) {
  const connected = {
    qb_realm_id: REALM,
    qb_access_token: PLACEHOLDER_TOKEN,
    qb_refresh_token: PLACEHOLDER_TOKEN,
    qb_needs_reconnect: false,
    qb_last_sync_error: null,
    last_synced_at: minutesAgo(8),
    qb_writeback_enabled: false,
  }
  switch (state) {
    case "off":
      return writeQbRow({
        qb_realm_id: null,
        qb_access_token: null,
        qb_refresh_token: null,
        qb_needs_reconnect: false,
        qb_last_sync_error: null,
        last_synced_at: null,
        qb_writeback_enabled: false,
      })
    case "on":
      return writeQbRow(connected)
    case "stale":
      // 73 hours: past the 48-hour line, three whole days.
      return writeQbRow({ ...connected, last_synced_at: minutesAgo(73 * 60) })
    case "flagged":
      return writeQbRow({ ...connected, qb_needs_reconnect: true, qb_last_sync_error: REASON, last_synced_at: minutesAgo(60) })
    case "dropped":
      return writeQbRow({ ...connected, qb_access_token: null, qb_refresh_token: null })
  }
}

async function restoreQuickBooks() {
  assertLocalStack()
  if (!orgId || !qbSnapshot) return
  await writeQbRow(qbSnapshot)
}

async function insertGmailRow(org: string, email: string) {
  assertLocalStack()
  const { error } = await admin.from("gmail_credentials").insert({
    user_id: ownerId,
    org_id: org,
    google_email: email,
    access_token_encrypted: PLACEHOLDER_TOKEN,
    refresh_token_encrypted: PLACEHOLDER_TOKEN,
    scope: "https://www.googleapis.com/auth/gmail.send",
    needs_reauth: false,
  })
  if (error) throw new Error(`gmail_credentials: ${error.message}`)
}

async function ownGmailRows(): Promise<number> {
  const { count: n, error } = await admin
    .from("gmail_credentials")
    .select("id", { count: "exact", head: true })
    .eq("user_id", ownerId)
    .eq("org_id", orgId)
  if (error) throw new Error(`gmail_credentials: ${error.message}`)
  return n ?? 0
}

async function restoreGmail() {
  assertLocalStack()
  if (!orgId || !ownerId) return
  const { error } = await admin.from("gmail_credentials").delete().eq("user_id", ownerId).eq("org_id", orgId)
  if (error) throw new Error(`gmail_credentials: ${error.message}`)
  if (gmailSnapshot) {
    const put = await admin.from("gmail_credentials").insert(gmailSnapshot)
    if (put.error) throw new Error(`gmail_credentials: ${put.error.message}`)
  }
}

async function writebackInDb(): Promise<boolean> {
  return Boolean((await readQbRow(orgId)).qb_writeback_enabled)
}

/* ───────── The network the page must never reach ───────── */

type Kind = "sync" | "qb-auth" | "gmail-auth" | "gmail-disconnect" | "account-export" | "export"
interface Hit {
  kind: Kind
  method: string
  url: URL
}
interface Reply {
  status: number
  json: unknown
}

/** Requests seen and replies queued, per test (the suite is serial, one worker). */
const net = {
  hits: [] as Hit[],
  sync: [] as Reply[],
  accountExport: [] as Reply[],
  reset() {
    this.hits = []
    this.sync = []
    this.accountExport = []
  },
  of(kind: Kind): Hit[] {
    return this.hits.filter((h) => h.kind === kind)
  },
}

function kindOf(url: URL): Kind | null {
  const p = url.pathname
  if (p === "/api/sync") return "sync"
  if (p === "/api/quickbooks/auth") return "qb-auth"
  if (p === "/api/gmail/auth") return "gmail-auth"
  if (p === "/api/gmail/disconnect") return "gmail-disconnect"
  if (p === "/api/account/export") return "account-export"
  if (p === "/api/export") return "export"
  return null
}

async function answer(route: Route) {
  const req = route.request()
  const url = new URL(req.url())
  const kind = kindOf(url)
  if (!kind) return route.continue()
  net.hits.push({ kind, method: req.method(), url })
  switch (kind) {
    case "sync": {
      const r = net.sync.shift() ?? { status: 200, json: { recordsProcessed: 0 } }
      return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.json) })
    }
    case "qb-auth":
    case "gmail-auth":
      // A navigation: answer with a plain page so the browser lands somewhere harmless.
      return route.fulfill({ status: 200, contentType: "text/html", body: `<p>${PREFIX} stubbed ${url.pathname}</p>` })
    case "gmail-disconnect": {
      // The real route would try to revoke the token with Google; do only what it does to the database.
      const { error } = await admin.from("gmail_credentials").delete().eq("user_id", ownerId).eq("org_id", orgId)
      return route.fulfill({
        status: error ? 500 : 200,
        contentType: "application/json",
        body: JSON.stringify(error ? { ok: false, error: error.message } : { ok: true }),
      })
    }
    case "account-export": {
      const r = net.accountExport.shift() ?? { status: 200, json: { ok: true } }
      return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.json) })
    }
    case "export": {
      const type = url.searchParams.get("type") ?? "unknown"
      return route.fulfill({
        status: 200,
        contentType: "text/csv",
        headers: { "Content-Disposition": `attachment; filename="zz13-${type}.csv"` },
        body: "id\n",
      })
    }
  }
}

/** Answers every request that could start an import, an OAuth flow, an email or a download. */
async function stubNetwork(page: Page) {
  await page.route((url) => kindOf(url) !== null, answer)
  // "Ask Scout" would ask a model: answer with an empty stream. Only the POST; history stays real.
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
      : route.continue()
  )
}

/* ───────── Signing the teammate in ───────── */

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

/* ───────── The suite ───────── */

test.describe("Connections v2", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    assertLocalStack()
    orgId = await sampleOrgId()
    ensureReviewDir()

    {
      const { data, error } = await admin
        .from("org_features")
        .select("enabled")
        .eq("org_id", orgId)
        .eq("feature_key", "experience_v2")
        .maybeSingle()
      if (error) throw new Error(error.message)
      priorV2 = data ? Boolean((data as { enabled: boolean | null }).enabled) : null
    }

    const email = process.env.SEED_OWNER_EMAIL
    const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
    if (usersError) throw new Error(usersError.message)
    const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
    if (!owner?.email) throw new Error("Sample owner not found")
    ownerId = owner.id
    ownerEmail = owner.email

    await cleanup()

    // What QuickBooks and Gmail looked like before this file, to be put back in afterAll.
    qbSnapshot = await readQbRow(orgId)
    if (qbSnapshot.qb_realm_id === REALM) {
      // Left behind by a crashed run of this file: the organisation had no QuickBooks of ours before.
      qbSnapshot = {
        qb_realm_id: null,
        qb_access_token: null,
        qb_refresh_token: null,
        last_synced_at: null,
        qb_needs_reconnect: false,
        qb_last_sync_error: null,
        qb_writeback_enabled: false,
      }
    }
    {
      const { data, error } = await admin
        .from("gmail_credentials")
        .select("*")
        .eq("user_id", ownerId)
        .eq("org_id", orgId)
        .maybeSingle()
      if (error) throw new Error(`gmail_credentials: ${error.message}`)
      gmailSnapshot = (data as Record<string, unknown> | null) ?? null
      if (gmailSnapshot) {
        const removed = await admin.from("gmail_credentials").delete().eq("user_id", ownerId).eq("org_id", orgId)
        if (removed.error) throw new Error(`gmail_credentials: ${removed.error.message}`)
      }
    }

    await setFeature(orgId, "experience_v2", true)
    await setQuickBooks("off")

    // The window, then the organisation's own counts before any fixture.
    const today = localDate(new Date(), TZ)
    W0 = windowStart(today, TZ)
    baseline = await readCounts(orgId, W0)

    const t = Date.now()
    GIFTS = [
      { source: "manual", createdAt: new Date(t - 2 * HOUR) },
      { source: "manual", createdAt: new Date(W0.getTime()) },
      { source: "manual", createdAt: new Date(W0.getTime() - 1_000) },
      { source: "voice", createdAt: new Date(t - 3 * HOUR) },
      { source: "csv_import", createdAt: new Date(W0.getTime() - 3 * DAY) },
      { source: "quickbooks", createdAt: new Date(t - 1 * HOUR) },
      { source: "quickbooks", createdAt: new Date(t - 5 * HOUR) },
      { source: "quickbooks", createdAt: new Date(W0.getTime() - 2 * DAY) },
      { source: "zz13_other", createdAt: new Date(t - 4 * HOUR) },
    ]

    {
      const { data, error } = await admin
        .from("donors")
        .insert({ org_id: orgId, donor_type: "individual", display_name: `${PREFIX} Dana Donor`, first_name: "Dana", last_name: "Donor" })
        .select("id")
        .single()
      if (error || !data) throw new Error(`donors: ${error?.message}`)
      donorId = (data as { id: string }).id
    }
    {
      const { error } = await admin.from("donations").insert(
        GIFTS.map((g, i) => ({
          org_id: orgId,
          donor_id: donorId,
          amount: 10 + i,
          date: localDate(g.createdAt, TZ),
          source: g.source,
          created_at: g.createdAt.toISOString(),
          memo: `${PREFIX} fixture ${i}`,
        }))
      )
      if (error) throw new Error(`donations: ${error.message}`)
    }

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
      if (member.error) throw new Error(`organization_members: ${member.error.message}`)
    }
  })

  test.afterAll(async () => {
    test.setTimeout(120_000)
    assertLocalStack()
    if (!orgId) return
    try {
      await cleanup()
    } finally {
      try {
        // Each on its own, so one failing cannot skip the other.
        try {
          await restoreQuickBooks()
        } finally {
          await restoreGmail()
        }
      } finally {
        if (priorV2 === null) await admin.from("org_features").delete().eq("org_id", orgId).eq("feature_key", "experience_v2")
        // Every other suite starts from v1.
        await setFeature(orgId, "experience_v2", false)
      }
    }
  })

  test.beforeEach(async ({ page }) => {
    net.reset()
    await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
    await stubNetwork(page)
  })

  /* ───────── Page helpers ───────── */

  const root = (page: Page) => page.getByTestId("connections-v2")
  const summary = (page: Page) => page.getByTestId("connections-summary")
  const picture = (page: Page) => page.getByTestId("gifts-picture")
  /** The hidden paragraph that says the picture in sentences. */
  const pictureText = (page: Page) => picture(page).locator("p.sr-only")
  const qbRow = (page: Page) => page.getByTestId("connection-quickbooks")
  const gmailRow = (page: Page) => page.getByTestId("connection-gmail")
  const qbPanel = (page: Page) => qbRow(page).getByRole("group", { name: "Manage QuickBooks" })
  const gmailPanel = (page: Page) => gmailRow(page).getByRole("group", { name: "Manage Gmail" })
  const exportSection = (page: Page) => page.getByRole("region", { name: "Your data is yours" })
  const spreadsheet = (page: Page) => page.getByRole("region", { name: "Bring in a spreadsheet" })
  /** Filled (indigo) buttons and links inside the page: the spec allows one at most, and only in the picture. */
  const filled = (page: Page) => root(page).locator('[data-primary="true"]')
  /** One lane of the picture. */
  const lane = (page: Page, kind: "quickbooks" | "hand" | "spreadsheet" | "other") =>
    picture(page).getByTestId(`connections-lane-${kind}`)
  /** The state chip of a row. */
  const stateChip = (page: Page, row: "quickbooks" | "gmail" | "group-email") => page.getByTestId(`connections-state-${row}`)
  const toastText = (page: Page, text: string) => page.getByText(text, { exact: true }).first()

  /** Opens the page and waits until Scout's sentence is there (so QuickBooks' status has loaded). */
  async function openPage(page: Page, query = "", width = 1440) {
    // The frame checks QuickBooks once per browser session on its own (hooks/use-auto-sync.ts).
    // Mark that done, so every sync request counted here is one this page made.
    await page.addInitScript(() => window.sessionStorage.setItem("qb_auto_sync_done", "1"))
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`${PAGE_URL}${query}`)
    await expect(root(page)).toBeVisible()
    await expect(summary(page)).toBeVisible()
  }

  async function openQbPanel(page: Page) {
    const manage = page.getByRole("button", { name: "Manage QuickBooks", exact: true })
    if ((await manage.getAttribute("aria-expanded")) !== "true") await manage.click()
    await expect(qbPanel(page)).toBeVisible()
  }

  async function expectReturnParamsGone(page: Page) {
    await expect
      .poll(() => {
        const u = new URL(page.url())
        return { tab: u.searchParams.get("tab"), left: RETURN_PARAMS.filter((k) => u.searchParams.has(k)) }
      })
      .toEqual({ tab: "integrations", left: [] })
  }

  async function expectNoSidewaysScroll(page: Page, label: string) {
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const el = document.querySelector('[data-slot="page-scroll"]')
            const box = el ? el.scrollWidth - el.clientWidth : 0
            return Math.max(box, document.documentElement.scrollWidth - document.documentElement.clientWidth)
          }),
        { message: `sideways scroll, ${label}` }
      )
      .toBeLessThanOrEqual(0)
  }

  /* ───────── 1. Switch off ───────── */

  test("with experience_v2 off the old Integrations tab is there and the v2 page is not", async ({ page }) => {
    await setFeature(orgId, "experience_v2", false)
    try {
      await setQuickBooks("off")
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(PAGE_URL)
      await expect(page.getByRole("heading", { name: "Integrations", exact: true })).toBeVisible()
      await expect(page.getByTestId("connections-v2")).toHaveCount(0)
      await expect(page.getByTestId("connections-summary")).toHaveCount(0)
    } finally {
      await setFeature(orgId, "experience_v2", true)
    }
  })

  /* ───────── 2. Nothing connected ───────── */

  test("nothing connected: title, Scout's sentence, the dashed QuickBooks box and its one filled Connect QuickBooks", async ({ page }) => {
    await setQuickBooks("off")
    await openPage(page)
    const e = expected()

    await expect(page.locator("h1")).toHaveCount(1)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Connections")
    await expect(summary(page)).toHaveText(offSummary(e))

    await expect(picture(page).getByText("QuickBooks · Not connected", { exact: true })).toBeVisible()
    await expect(picture(page).getByText("Gifts would arrive on their own.", { exact: true })).toBeVisible()
    await expect(stateChip(page, "quickbooks")).toHaveText("Not connected")

    const connect = picture(page).getByRole("link", { name: "Connect QuickBooks", exact: true })
    await expect(connect).toHaveAttribute("href", "/api/quickbooks/auth")
    await expect(filled(page)).toHaveCount(1)
    await expect(filled(page)).toHaveText("Connect QuickBooks")

    await expect(page.getByText(STRIPE_SENTENCE, { exact: true })).toBeVisible()
    // No Settings side menu (desktop list or the phone's select).
    await expect(page.getByRole("button", { name: "API Keys", exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Custom Fields", exact: true })).toHaveCount(0)
    await expect(root(page).getByRole("combobox")).toHaveCount(0)

    await connect.click()
    await expect.poll(() => net.of("qb-auth").length).toBe(1)
    expect(net.of("qb-auth")[0].method).toBe("GET")
    await expect(page).toHaveURL(/\/api\/quickbooks\/auth$/)
    expect(net.of("sync")).toHaveLength(0)
  })

  /* ───────── 3. Counts and the picture ───────── */

  test("the counts: Scout's sentence, each lane, Other, and the last-one dates equal the fixture", async ({ page }) => {
    await setQuickBooks("off")
    await openPage(page)
    const e = expected()

    await expect(summary(page)).toHaveText(offSummary(e))
    await expect(pictureText(page)).toHaveText(
      pictureSentences(e, "QuickBooks is not connected. Gifts would arrive on their own.")
    )

    // Entered by hand: the manual gift on the window's first moment counts, the one a second before does not.
    expect(e.hand.count).toBeGreaterThanOrEqual(3)
    await expect(lane(page, "hand")).toContainText(`${count(e.hand.count)} ${WINDOW}`)

    const sheet = lane(page, "spreadsheet")
    if (e.csv.count > 0) {
      await expect(sheet).toContainText(`${count(e.csv.count)} ${WINDOW}`)
    } else {
      await expect(sheet).toContainText(`Last one on ${dayOf(e.csv.last as string)}`)
    }

    expect(e.other).toBeGreaterThanOrEqual(1)
    await expect(lane(page, "other")).toContainText(`${count(e.other)} ${WINDOW}`)

    await expect(spreadsheet(page)).toContainText(`Last brought in on ${dayOf(e.csv.last as string)}.`)
  })

  /* ───────── 4. QuickBooks states ───────── */

  test("QuickBooks on: the On chip, checked minutes ago, and Scout's flowing sentence", async ({ page }) => {
    await setQuickBooks("on")
    await openPage(page)
    const e = expected()

    await expect(stateChip(page, "quickbooks")).toHaveText("On")
    await expect(qbRow(page)).toContainText(/Checked (8|9) minutes ago/)
    await expect(qbRow(page)).toContainText(`Last gift arrived ${dayOf(e.qb.last as string)}`)
    // Gifts were typed in during the window, so no "nobody typed one in".
    await expect(summary(page)).toHaveText(`Everything is flowing. ${giftsText(e.qb.count)} arrived from QuickBooks ${WINDOW}.`)
    await expect(lane(page, "quickbooks")).toContainText(/On, checked (8|9) minutes ago/)
    await expect(lane(page, "quickbooks")).toContainText(`${giftsText(e.qb.count)} arrived ${WINDOW}`)
    await expect(filled(page)).toHaveCount(0)
    expect(net.of("sync")).toHaveLength(0)
  })

  test("QuickBooks not checked for 3 days: the chip and Scout's stale sentence", async ({ page }) => {
    await setQuickBooks("stale")
    await openPage(page)
    await expect(stateChip(page, "quickbooks")).toHaveText("On, but not checked for 3 days")
    await expect(summary(page)).toHaveText(
      "QuickBooks has not been checked for 3 days. Press Manage, then Check for new gifts now."
    )
    await expect(lane(page, "quickbooks")).toContainText("On, not checked for 3 days")
    await expect(filled(page)).toHaveCount(0)
  })

  test("QuickBooks needs reconnecting: the reason, the panel opens by itself, one filled Reconnect", async ({ page }) => {
    await setQuickBooks("flagged")
    await openPage(page)
    const e = expected()

    await expect(stateChip(page, "quickbooks")).toHaveText("Needs reconnecting")
    await expect(summary(page)).toHaveText(reconnectSummary(e))
    await expect(lane(page, "quickbooks")).toContainText("Needs reconnecting")

    await expect(page.getByRole("button", { name: "Manage QuickBooks", exact: true })).toHaveAttribute("aria-expanded", "true")
    await expect(qbPanel(page)).toBeVisible()
    await expect(qbPanel(page)).toContainText("QuickBooks stopped letting Vantage in.")
    // The reason shows once: in the open panel, not also under the row.
    await expect(qbPanel(page).getByText(REASON, { exact: true })).toBeVisible()
    await expect(qbRow(page).getByText(REASON, { exact: true })).toHaveCount(1)

    // The one filled button is in the picture; the same action in the panel is secondary.
    await expect(filled(page)).toHaveCount(1)
    await expect(filled(page)).toHaveText("Reconnect QuickBooks")
    await expect(picture(page).getByRole("link", { name: "Reconnect QuickBooks", exact: true })).toHaveAttribute("data-primary", "true")
    const panelLink = qbPanel(page).getByRole("link", { name: "Reconnect QuickBooks", exact: true })
    await expect(panelLink).toHaveAttribute("href", "/api/quickbooks/auth")
    await expect(panelLink).not.toHaveAttribute("data-primary", "true")

    // Closing the panel leaves exactly one filled button, still in the picture.
    await page.getByRole("button", { name: "Manage QuickBooks", exact: true }).click()
    await expect(qbPanel(page)).toHaveCount(0)
    await expect(filled(page)).toHaveCount(1)
    await expect(picture(page).getByRole("link", { name: "Reconnect QuickBooks", exact: true })).toHaveAttribute("data-primary", "true")
  })

  test("QuickBooks dropped (company on record, tokens gone) reads Needs reconnecting, not Not connected", async ({ page }) => {
    await setQuickBooks("dropped")
    await openPage(page)
    await expect(stateChip(page, "quickbooks")).toHaveText("Needs reconnecting")
    await expect(summary(page)).toHaveText(reconnectSummary(expected()))
    await expect(qbPanel(page)).toBeVisible()
    await expect(filled(page)).toHaveCount(1)
    await expect(filled(page)).toHaveText("Reconnect QuickBooks")
    await expect(picture(page).getByRole("link", { name: "Reconnect QuickBooks", exact: true })).toHaveAttribute("data-primary", "true")
  })

  /* ───────── 5. Manage actions ───────── */

  test("Manage: check now, bring everything in (asks first), the donor limit and an error, as v1's requests", async ({ page }) => {
    await setQuickBooks("on")
    await openPage(page)
    await openQbPanel(page)
    const panel = qbPanel(page)
    await expect(panel).toContainText(`Company ID ${REALM}`)

    // Check for new gifts now: one GET without full.
    net.sync.push({ status: 200, json: { recordsProcessed: 14 } })
    await panel.getByRole("button", { name: "Check for new gifts now", exact: true }).click()
    await expect(panel.getByText("Checked just now. 14 records looked at.", { exact: true })).toBeVisible()
    await page.waitForLoadState("networkidle")
    expect(net.of("sync")).toHaveLength(1)
    expect(net.of("sync")[0].method).toBe("GET")
    expect(net.of("sync")[0].url.searchParams.get("full")).toBeNull()

    // Bring everything in again: asks in place; Cancel sends nothing.
    await panel.getByRole("button", { name: "Bring everything in again", exact: true }).click()
    await expect(panel.getByRole("group", { name: "Bring everything in again" })).toBeFocused()
    await expect(
      panel.getByText("This re-reads every donor and gift from QuickBooks and can take a few minutes.", { exact: true })
    ).toBeVisible()
    await panel.getByRole("button", { name: "Cancel", exact: true }).click()
    await expect(panel.getByRole("button", { name: "Bring everything in again", exact: true })).toBeFocused()
    await page.waitForLoadState("networkidle")
    expect(net.of("sync")).toHaveLength(1)

    // Confirmed: a full import, stopped by the plan's donor limit.
    net.sync.push({ status: 200, json: { recordsProcessed: 9000, capReached: true, donorsSkippedLimit: 1240, planMaxDonors: 5000 } })
    await panel.getByRole("button", { name: "Bring everything in again", exact: true }).click()
    await panel.getByRole("button", { name: "Bring everything in", exact: true }).click()
    await expect.poll(() => net.of("sync").length).toBe(2)
    const full = net.of("sync")[1]
    expect(full.method).toBe("GET")
    expect(full.url.searchParams.get("full")).toBe("true")
    await expect(panel).toContainText("1,240 donors were not brought in. Your plan holds 5,000 donors.")
    await expect(panel.getByRole("link", { name: "See plans", exact: true })).toHaveAttribute("href", "/settings?tab=billing")

    // A failed check says so in place.
    net.sync.push({ status: 500, json: { error: `${PREFIX} QuickBooks said no.` } })
    await panel.getByRole("button", { name: "Check for new gifts now", exact: true }).click()
    await expect(panel.getByRole("alert")).toHaveText(`${PREFIX} QuickBooks said no.`)
    await page.waitForLoadState("networkidle")
    expect(net.of("sync")).toHaveLength(3)
  })

  /* ───────── 6. Write-back switch ───────── */

  test("an owner's write-back switch is written to the organisation", async ({ page }) => {
    await setQuickBooks("on")
    expect(await writebackInDb()).toBe(false)
    await openPage(page)
    await openQbPanel(page)
    const toggle = qbPanel(page).getByRole("switch", { name: /Also send gifts entered in Vantage to QuickBooks/ })
    await expect(toggle).toHaveAttribute("aria-checked", "false")
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
    await expect.poll(writebackInDb).toBe(true)
    await expect(toggle).toBeEnabled()
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "false")
    await expect.poll(writebackInDb).toBe(false)
    expect(net.of("sync")).toHaveLength(0)
  })

  /* ───────── 7. Return messages ───────── */

  const TOAST_CASES: Array<{ query: string; text: string }> = [
    { query: "&qb=forbidden_role", text: "Only an owner or admin can connect QuickBooks." },
    {
      query: "&qb=realm_conflict_owner_only",
      text: "Only the owner can move a QuickBooks company that is linked to another organisation.",
    },
    { query: "&gmail=connected", text: "Gmail connected." },
  ]

  for (const c of TOAST_CASES) {
    test(`returning with ${c.query.slice(1)} shows its message once and leaves the address clean`, async ({ page }) => {
      await setQuickBooks("off")
      await openPage(page, c.query)
      await expect(toastText(page, c.text)).toBeVisible()
      await expectReturnParamsGone(page)
      expect(net.of("sync")).toHaveLength(0)
    })
  }

  test("returning with qb=realm_conflict offers Connect anyway", async ({ page }) => {
    await setQuickBooks("off")
    await openPage(page, "&qb=realm_conflict")
    await expect(
      toastText(page, "This QuickBooks company is linked to another Vantage organisation. Connecting it here stops it there.")
    ).toBeVisible()
    await expectReturnParamsGone(page)
    await page.getByRole("button", { name: "Connect anyway", exact: true }).click()
    await expect.poll(() => net.of("qb-auth").length).toBe(1)
    expect(net.of("qb-auth")[0].url.searchParams.get("confirmRealmMove")).toBe("1")
    expect(net.of("sync")).toHaveLength(0)
  })

  test("returning with qb_error opens the QuickBooks panel with the reason", async ({ page }) => {
    await setQuickBooks("off")
    await openPage(page, `&qb_error=${encodeURIComponent("Some reason")}`)
    await expect(qbPanel(page)).toBeVisible()
    const alert = qbPanel(page).getByRole("alert")
    await expect(alert).toContainText("QuickBooks could not connect.")
    await expect(alert).toContainText("Some reason")
    await expectReturnParamsGone(page)
    expect(net.of("sync")).toHaveLength(0)
  })

  test("returning with gmail_error shows Gmail could not connect and the reason", async ({ page }) => {
    await setQuickBooks("off")
    const reason = `${PREFIX} access_denied`
    await openPage(page, `&gmail_error=${encodeURIComponent(reason)}`)
    await expect(toastText(page, "Gmail could not connect.")).toBeVisible()
    await expect(toastText(page, reason)).toBeVisible()
    await expectReturnParamsGone(page)
  })

  test("returning with qb=connected starts one full import, opens the panel, and a reload starts none", async ({ page }) => {
    await setQuickBooks("on")
    net.sync.push({ status: 200, json: { recordsProcessed: 3 } })
    await openPage(page, `&qb=connected&realmId=${REALM}`)
    await expect(toastText(page, "QuickBooks connected. Bringing your gifts in now.")).toBeVisible()
    await expect.poll(() => net.of("sync").length).toBe(1)
    expect(net.of("sync")[0].method).toBe("GET")
    expect(net.of("sync")[0].url.searchParams.get("full")).toBe("true")
    await expect(qbPanel(page)).toBeVisible()
    await expectReturnParamsGone(page)
    await page.waitForLoadState("networkidle")
    expect(net.of("sync")).toHaveLength(1)

    await page.reload()
    await expect(root(page)).toBeVisible()
    await expect(summary(page)).toBeVisible()
    await page.waitForLoadState("networkidle")
    expect(net.of("sync")).toHaveLength(1)
  })

  /* ───────── 8. Member ───────── */

  test("a member sees no Connect or Reconnect, the ask-an-owner sentences, and no filled button", async ({ browser }) => {
    const context = await memberContext(browser)
    try {
      const page = await context.newPage()
      await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
      await stubNetwork(page)

      // Nothing connected.
      await setQuickBooks("off")
      await openPage(page)
      await expect(picture(page).getByText("Ask an owner or admin to connect it.", { exact: true })).toBeVisible()
      await openQbPanel(page)
      await expect(qbPanel(page)).toContainText(
        "Ask an owner or admin to connect QuickBooks. Only they can change your organisation's QuickBooks connection."
      )
      await expect(root(page).getByRole("link", { name: /^(Connect|Connect QuickBooks|Reconnect QuickBooks)$/ })).toHaveCount(0)
      await expect(root(page).getByRole("button", { name: /^(Connect|Connect QuickBooks|Reconnect QuickBooks)$/ })).toHaveCount(0)
      await expect(filled(page)).toHaveCount(0)

      // Needs reconnecting.
      await setQuickBooks("flagged")
      await openPage(page)
      await expect(qbPanel(page)).toBeVisible()
      await expect(qbPanel(page)).toContainText(
        "Ask an owner or admin to reconnect QuickBooks. Only they can change your organisation's QuickBooks connection."
      )
      await expect(root(page).getByRole("link", { name: /^(Connect|Connect QuickBooks|Reconnect QuickBooks)$/ })).toHaveCount(0)
      await expect(filled(page)).toHaveCount(0)

      // Connected: a different sentence, still no button.
      await setQuickBooks("on")
      await openPage(page)
      await openQbPanel(page)
      await expect(qbPanel(page)).toContainText("Only an owner or admin can change your organisation's QuickBooks connection.")
      await expect(filled(page)).toHaveCount(0)
      expect(net.of("sync")).toHaveLength(0)
      expect(net.of("qb-auth")).toHaveLength(0)
    } finally {
      await context.close()
    }
  })

  /* ───────── 9. Gmail ───────── */

  test("Gmail: On and Sending as, Disconnect asks first, Cancel sends nothing, confirm disconnects", async ({ page }) => {
    await setQuickBooks("off")
    await insertGmailRow(orgId, GMAIL_EMAIL)
    try {
      await openPage(page)
      await expect(stateChip(page, "gmail")).toHaveText("On")
      await expect(gmailRow(page).getByText(`Sending as ${GMAIL_EMAIL}`, { exact: true })).toBeVisible()

      await page.getByRole("button", { name: "Manage Gmail", exact: true }).click()
      await gmailPanel(page).getByRole("button", { name: "Disconnect", exact: true }).click()
      await expect(
        gmailPanel(page).getByText("Disconnect Gmail? Emails to donors will stop sending from your address.", { exact: true })
      ).toBeVisible()
      await gmailPanel(page).getByRole("button", { name: "Cancel", exact: true }).click()
      await page.waitForLoadState("networkidle")
      expect(net.of("gmail-disconnect")).toHaveLength(0)
      expect(await ownGmailRows()).toBe(1)

      await gmailPanel(page).getByRole("button", { name: "Disconnect", exact: true }).click()
      await gmailPanel(page).getByRole("button", { name: "Disconnect", exact: true }).click()
      await expect.poll(() => net.of("gmail-disconnect").length).toBe(1)
      expect(net.of("gmail-disconnect")[0].method).toBe("POST")
      await expect(stateChip(page, "gmail")).toHaveText("Not connected")
      await expect(gmailRow(page)).not.toContainText(GMAIL_EMAIL)
      expect(await ownGmailRows()).toBe(0)
    } finally {
      await admin.from("gmail_credentials").delete().eq("user_id", ownerId).eq("org_id", orgId).eq("google_email", GMAIL_EMAIL)
    }
  })

  /* ───────── 10. Export ───────── */

  test("Export: emails the files to the owner, says so at the hourly limit, and the three single files", async ({ page }) => {
    await setQuickBooks("off")
    await openPage(page)
    const section = exportSection(page)
    await expect(section).toContainText("No contract. Leave any time, and take your donors, gifts and touchpoints with you.")

    net.accountExport.push({ status: 200, json: { ok: true } })
    await section.getByRole("button", { name: "Export your data", exact: true }).click()
    await expect(section.getByText(`On its way to ${ownerEmail}.`, { exact: true })).toBeVisible()
    expect(net.of("account-export")).toHaveLength(1)
    expect(net.of("account-export")[0].method).toBe("POST")

    net.accountExport.push({ status: 429, json: { error: "Too many requests" } })
    await section.getByRole("button", { name: "Export your data", exact: true }).click()
    await expect(section.getByRole("alert")).toHaveText(LIMIT_MESSAGE)
    expect(net.of("account-export")).toHaveLength(2)

    for (const [label, type] of [
      ["Donors", "donors"],
      ["Gifts", "donations"],
      ["Touchpoints", "interactions"],
    ] as const) {
      const before = net.of("export").length
      const button = section.getByRole("button", { name: label, exact: true })
      await button.click()
      await expect.poll(() => net.of("export").length).toBe(before + 1)
      const hit = net.of("export")[before]
      expect(hit.method).toBe("GET")
      expect(hit.url.searchParams.get("type")).toBe(type)
      await expect(button).toBeEnabled()
    }
  })

  /* ───────── 11. Spreadsheet ───────── */

  test("Choose a file opens the import steps in place and Close puts them away", async ({ page }) => {
    await setQuickBooks("off")
    await openPage(page)
    const section = spreadsheet(page)
    await section.getByRole("button", { name: "Choose a file", exact: true }).click()
    await expect(section.getByText("Upload CSV", { exact: true })).toBeVisible()
    await section.getByRole("button", { name: "Close", exact: true }).click()
    await expect(section.getByText("Upload CSV", { exact: true })).toHaveCount(0)
    await expect(section.getByRole("button", { name: "Choose a file", exact: true })).toBeFocused()
  })

  /* ───────── 12. Another organisation ───────── */

  test("another organisation's gifts, QuickBooks and sending details never reach this page", async ({ page }) => {
    await setQuickBooks("on")
    await openPage(page)
    await openQbPanel(page)
    const before = {
      summary: await summary(page).textContent(),
      picture: await pictureText(page).textContent(),
    }

    // The second organisation, with a different mix of sources in the window.
    {
      const { data, error } = await admin
        .from("organizations")
        .insert({
          name: OTHER_ORG,
          onboarding_completed_at: new Date().toISOString(),
          fiscal_year_start_month: 1,
          qb_realm_id: OTHER_REALM,
          qb_access_token: PLACEHOLDER_TOKEN,
          qb_refresh_token: PLACEHOLDER_TOKEN,
          qb_needs_reconnect: true,
          qb_last_sync_error: OTHER_ERROR,
          last_synced_at: minutesAgo(60 * 24 * 5),
        })
        .select("id")
        .single()
      if (error || !data) throw new Error(`organizations: ${error?.message}`)
      otherOrg.id = (data as { id: string }).id
      const donor = await admin
        .from("donors")
        .insert({ org_id: otherOrg.id, donor_type: "individual", display_name: `${PREFIX} Elsa Elsewhere`, first_name: "Elsa", last_name: "Elsewhere" })
        .select("id")
        .single()
      if (donor.error || !donor.data) throw new Error(`donors: ${donor.error?.message}`)
      otherOrg.donorId = (donor.data as { id: string }).id
      const mix: Array<[string, number]> = [
        ["csv_import", 5],
        ["voice", 4],
        [OTHER_SOURCE, 3],
        ["quickbooks", 2],
      ]
      const rows = mix.flatMap(([source, n]) =>
        Array.from({ length: n }, (_, i) => ({
          org_id: otherOrg.id,
          donor_id: otherOrg.donorId,
          amount: 100 + i,
          date: localDate(new Date(), TZ),
          source,
          created_at: new Date(Date.now() - (i + 1) * HOUR).toISOString(),
          // (donor, memo) is unique in the database.
          memo: `${PREFIX} elsewhere ${source} ${i}`,
        }))
      )
      const gifts = await admin.from("donations").insert(rows)
      if (gifts.error) throw new Error(`donations: ${gifts.error.message}`)
      await insertGmailRow(otherOrg.id, OTHER_GMAIL_EMAIL)
      // Only there when the Mailings migration is applied; group email is read from the session's organisation either way.
      await admin.from("mailing_sender_settings").insert({
        org_id: otherOrg.id,
        sender_name: OTHER_ORG,
        postal_address: `${PREFIX} 1 Elsewhere Road`,
        slug: OTHER_SLUG,
      })
    }

    await page.reload()
    await expect(summary(page)).toBeVisible()
    await page.waitForLoadState("networkidle")
    await openQbPanel(page)
    await expect(summary(page)).toHaveText(before.summary ?? "")
    await expect(pictureText(page)).toHaveText(before.picture ?? "")
    await expect(qbPanel(page)).toContainText(`Company ID ${REALM}`)
    await expect(stateChip(page, "quickbooks")).toHaveText("On")

    const body = page.locator("body")
    for (const leak of [OTHER_REALM, OTHER_GMAIL_EMAIL, OTHER_SLUG, OTHER_ERROR, `${PREFIX} Elsa Elsewhere`]) {
      await expect(body).not.toContainText(leak)
    }
    await expect(gmailRow(page).getByText("Not connected", { exact: true })).toBeVisible()
    expect(net.of("sync")).toHaveLength(0)
  })

  /* ───────── 13. Layout, themes, review shots ───────── */

  test("at 375px nothing scrolls sideways and the page has one h1", async ({ page }) => {
    for (const state of ["off", "flagged", "on"] as const) {
      await setQuickBooks(state)
      await openPage(page, "", 375)
      await page.waitForLoadState("networkidle")
      if (state === "on") await openQbPanel(page)
      await expectNoSidewaysScroll(page, `375px, QuickBooks ${state}`)
      await expect(page.locator("h1")).toHaveCount(1)
    }
  })

  for (const scheme of ["light", "dark"] as const) {
    test.describe(`review screenshots, ${scheme}`, () => {
      test.use({ colorScheme: scheme })

      test.beforeEach(async ({ page }) => {
        await page.addInitScript((value) => window.localStorage.setItem("theme", value), scheme)
      })

      test(`nothing connected and QuickBooks on, four widths, ${scheme}`, async ({ page }) => {
        test.setTimeout(240_000)
        for (const state of ["off", "on"] as const) {
          await setQuickBooks(state)
          for (const width of WIDTHS) {
            await openPage(page, "", width)
            await page.waitForLoadState("networkidle")
            if (state === "on") await openQbPanel(page)
            await expectNoSidewaysScroll(page, `${width}px ${scheme}, QuickBooks ${state}`)
            await reviewShot(page, `connections-${state === "off" ? "nothing" : "qb-on"}-${width}-${scheme}`, true)
          }
        }
        expect(net.of("sync")).toHaveLength(0)
      })
    })
  }
})

