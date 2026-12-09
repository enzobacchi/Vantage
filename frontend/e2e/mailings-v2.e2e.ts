import { randomBytes, randomUUID } from "node:crypto"
import { deflateSync } from "node:zlib"

import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test"

import { countSentence, leftOutSentence } from "@/lib/mailings/audience"
import { capSentence, monthSentence, monthStartUtc, TRIAL_LIMITS, trialAllowanceSentence } from "@/lib/mailings/caps"
import { mailingDate, people } from "@/lib/mailings/format"
import { normaliseEmail } from "@/lib/mailings/links"
import type { LeftOut } from "@/lib/mailings/types"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Mailings, "Email a group" (`/dashboard/mailings`), against the
 * local stack.
 *
 * ── How to run it ──
 *
 * Start the dev server with the mail service replaced by a recorder:
 *
 *   MAILINGS_FROM_DOMAIN=mail.example.test MAILINGS_TRANSPORT=capture npx next dev -p <port>
 *
 * (and `NEXT_PUBLIC_APP_URL` set, as the unsubscribe links need it). Nothing is
 * really sent: `lib/mailings/transport.ts` hands back ids that start
 * `captured:`; an address whose local part starts `refuse.` is refused by the
 * "service", one starting `flaky.` makes it unreachable, and one starting
 * `busy.` gets "too fast" (the last is not used by a test yet). The first test
 * fails with a clear message when the server is not in that mode, and the first
 * send checks every `provider_message_id` starts `captured:`.
 *
 * Until `frontend/proxy.ts` lists `/unsubscribe` as a public page and
 * `/api/mailings/unsubscribe` as exempt from the origin check and the paywall,
 * the signed-out page redirects to `/login` and the one-click POST (no Origin
 * header, as mail programs send none) is refused. So the three tests that go
 * through them ("unsubscribe by the link in the email", "one-click
 * unsubscribe", and the unsubscribe page in the review shots) are expected to
 * fail before that wiring.
 *
 * ── What it inserts ──
 *
 * Everything is named "Zz11 ...", all in the sample organisation unless said
 * otherwise, and removed afterwards, also after a failure; a crashed earlier
 * run is cleaned up at the start:
 *
 *   tag "Zz11 Board"   seven people: four with distinct addresses, one with no
 *                      address, two who share one (the second in other letter
 *                      case). Group email to it reaches 5 people and leaves 2
 *                      donors out (no address, shared address).
 *   tag "Zz11 Bulk"    250 people with distinct addresses zz11.bulk.N@example.test
 *   "Zz11 Other Organisation"  a second organisation with its own sending
 *                      details, a draft, a sent email (one recipient) that the
 *                      signed-in user must never see; one of its people has
 *                      the same address as one of the sample organisation's.
 *   mailings           every email these tests write or insert has a subject
 *                      starting "Zz11"; their recipients go with them.
 *   opt-outs           only for addresses at example.test.
 *   audit rows         the mailing.* rows whose summary names "Zz11".
 *   pictures           every file added to the sample organisation's folder of
 *                      the mailing-images bucket during the run.
 *
 * The sample organisation's own sending details are saved at the start and put
 * back at the end (deleted if there were none): the first test needs the panel
 * that shows when there are none. If the run is killed before the end the
 * original row is lost (it is only a local sample organisation). The signed-in
 * owner is made a plain member for one test and put back after it. `experience_v2` is
 * switched on for the run and left OFF, as every other suite expects.
 *
 * The seeded donors of the sample organisation are never sent to: every group
 * that is sent selects only Zz11 people or typed addresses. The one test that
 * chooses "Everyone with an email address" only reads the count on screen and
 * compares it with a count worked out from the database.
 *
 * Waits are on text or a database poll. The only timed waits are the ones that
 * wait out the 10 second hold.
 */

const PREFIX = "Zz11"
const LIST_URL = "/dashboard/mailings"
const OTHER_ORG = `${PREFIX} Other Organisation`
const TAG_BOARD = `${PREFIX} Board`
const TAG_BULK = `${PREFIX} Bulk`
const SENDER_NAME = `${PREFIX} Sender Name`
const SENDER_ADDRESS = `1 ${PREFIX} Street\nBismarck, ND 58501`
const SENDER_ADDRESS_LINE = `1 ${PREFIX} Street, Bismarck, ND 58501` // how the email footer writes it
const GIVING_URL = "https://example.test/give"
const MAIL_DOMAIN = "mail.example.test"
const NOT_SET_UP = "Group email is not set up here yet."
const MODE_ERROR =
  "Start the dev server with MAILINGS_FROM_DOMAIN=mail.example.test and MAILINGS_TRANSPORT=capture"
const HOLD_MS = 10_000
const BUCKET = "mailing-images"
const MAILING_ACTIONS = ["mailing.sender_settings_saved", "mailing.queued", "mailing.sent", "mailing.stopped", "mailing.retried"]
const EMPTY_STATE = { cookies: [], origins: [] }
const BULK_COUNT = 250
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone

const SUBJECT_MAIN = `${PREFIX} Board update`
const TEXT_MAIN = `${PREFIX} Thank you for serving on the board this year.`

const ZERO_LEFT_OUT: LeftOut = { noEmail: 0, invalidEmail: 0, optedOut: 0, excluded: 0, sharedAddress: 0, extraInvalid: 0 }

// ── Fixtures ────────────────────────────────────────────────────────────────

interface Person {
  key: string
  name: string
  first: string
  last: string
  email: string | null
}

const person = (key: string, first: string, last: string, email: string | null): Person => ({
  key,
  name: `${PREFIX} ${first} ${last}`,
  first,
  last,
  email,
})

const BOARD: Person[] = [
  person("maria", "Maria", "Alvarez", "zz11.maria@example.test"),
  person("ben", "Ben", "Okafor", "zz11.ben@example.test"),
  person("chen", "Chen", "Wu", "zz11.chen@example.test"),
  person("dara", "Dara", "Patel", "zz11.dara@example.test"),
  person("eli", "Eli", "Noemail", null),
  person("fay", "Fay", "Shared", "zz11.shared@example.test"),
  person("gus", "Gus", "Shared", "ZZ11.Shared@Example.test"),
]
const PEOPLE = Object.fromEntries(BOARD.map((p) => [p.key, p])) as Record<string, Person>
const SHARED_KEY = "zz11.shared@example.test"
const EXTRA_ADDRESS = "zz11.extra@example.test"

const OTHER = {
  sender: `${PREFIX} Other Sender`,
  slug: "zz11-other-organisation",
  draft: `${PREFIX} Elsewhere draft`,
  sent: `${PREFIX} Elsewhere sent`,
  recipientEmail: "zz11.elsewhere@example.test",
}

/** What the group should come to, worked out here from the fixtures (the rules of `resolveAudience`, written again). */
function expectedAudience(
  donors: readonly Person[],
  opts: { excluded?: ReadonlySet<string>; extra?: readonly string[]; optedOut?: ReadonlySet<string> } = {}
): { count: number; leftOut: LeftOut } {
  const leftOut: LeftOut = { ...ZERO_LEFT_OUT }
  const seen = new Set<string>()
  let count = 0
  for (const d of donors) {
    if (d.email === null || d.email.trim() === "") {
      leftOut.noEmail++
      continue
    }
    const n = normaliseEmail(d.email)
    if (!n) {
      leftOut.invalidEmail++
      continue
    }
    if (opts.excluded?.has(d.key)) {
      leftOut.excluded++
      continue
    }
    if (opts.optedOut?.has(n.key)) {
      leftOut.optedOut++
      continue
    }
    if (seen.has(n.key)) {
      leftOut.sharedAddress++
      continue
    }
    seen.add(n.key)
    count++
  }
  const seenExtra = new Set<string>()
  for (const raw of opts.extra ?? []) {
    const n = normaliseEmail(raw)
    if (!n) {
      leftOut.extraInvalid++
      continue
    }
    if (seenExtra.has(n.key)) continue
    seenExtra.add(n.key)
    if (opts.optedOut?.has(n.key)) {
      leftOut.optedOut++
      continue
    }
    if (seen.has(n.key)) continue
    seen.add(n.key)
    count++
  }
  return { count, leftOut }
}

// ── Database row shapes ─────────────────────────────────────────────────────

interface MailingDb {
  id: string
  status: string
  subject: string
  look: string
  from_style: string
  blocks: Array<Record<string, unknown>>
  audience: { group: Record<string, unknown> | null; excludedDonorIds: string[]; extraEmails: string[] }
  audience_label: string
  left_out: LeftOut | null
  from_name: string | null
  from_email: string | null
  reply_to: string | null
  org_snapshot: { name: string; logoUrl: string | null; postalAddress: string } | null
  recipient_count: number
  sent_by: string | null
  created_by: string | null
  queued_at: string | null
  finished_at: string | null
  created_at: string
}
const MAILING_COLUMNS =
  "id, status, subject, look, from_style, blocks, audience, audience_label, left_out, from_name, from_email, reply_to, org_snapshot, recipient_count, sent_by, created_by, queued_at, finished_at, created_at"

interface RecipientDb {
  id: string
  email: string
  email_key: string
  name: string
  status: string
  donor_ids: string[]
  provider_message_id: string | null
  error: string | null
  unsubscribe_token: string
  attempts: number
}
const RECIPIENT_COLUMNS = "id, email, email_key, name, status, donor_ids, provider_message_id, error, unsubscribe_token, attempts"

interface TouchpointDb {
  donor_id: string
  type: string
  touchpoint_type: string
  points: number
  direction: string | null
  subject: string | null
  created_by: string | null
}

// ── Module state (filled in beforeAll and by the tests) ─────────────────────

let orgId = ""
let ownerId = ""
let ownerEmail = ""
let ownerName = ""
let priorRole = ""
let savedSender: Record<string, unknown> | null = null
const donorIds: Record<string, string> = {}
const bulkDonorIds: string[] = []
const tagIds = { board: "", bulk: "" }
const other = { id: "", draftId: "", sentId: "", recipientToken: "" }
const createdDonors = new Set<string>()
const createdMailings = new Set<string>()
const imagesBefore = new Set<string>()
let slug = ""
let mail1Id = ""
/** The sample organisation's plan row while the free-trial test has changed it; put back after. */
let savedSubscription: Record<string, unknown> | null = null

const idOf = (key: string): string => {
  const id = donorIds[key]
  if (!id) throw new Error(`Fixture ${key} was not created`)
  return id
}

// ── Database helpers ────────────────────────────────────────────────────────

const dbError = (table: string, error: { message: string } | null): void => {
  if (error) throw new Error(`${table}: ${error.message}`)
}

async function mailingRow(id: string): Promise<MailingDb> {
  const { data, error } = await admin.from("mailings").select(MAILING_COLUMNS).eq("id", id).single()
  dbError("mailings", error)
  return data as MailingDb
}

async function recipientRows(mailingId: string): Promise<RecipientDb[]> {
  return fetchAllRows<RecipientDb>((from, to) =>
    admin.from("mailing_recipients").select(RECIPIENT_COLUMNS).eq("mailing_id", mailingId).order("id").range(from, to)
  )
}

async function recipientCount(mailingId: string): Promise<number> {
  const { count, error } = await admin
    .from("mailing_recipients")
    .select("id", { count: "exact", head: true })
    .eq("mailing_id", mailingId)
  dbError("mailing_recipients", error)
  return count ?? 0
}

async function touchpointRows(subject: string): Promise<TouchpointDb[]> {
  return fetchAllRows<TouchpointDb>((from, to) =>
    admin
      .from("interactions")
      .select("donor_id, type, touchpoint_type, points, direction, subject, created_by")
      .eq("subject", subject)
      .order("id")
      .range(from, to)
  )
}

async function auditCount(action: string, entityId: string): Promise<number> {
  const { count, error } = await admin
    .from("audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("action", action)
    .eq("entity_id", entityId)
  dbError("audit_logs", error)
  return count ?? 0
}

async function optOutRows(org: string, key: string): Promise<Array<{ reason: string; mailing_id: string | null }>> {
  const { data, error } = await admin.from("mailing_opt_outs").select("reason, mailing_id").eq("org_id", org).eq("email_key", key)
  dbError("mailing_opt_outs", error)
  return (data ?? []) as Array<{ reason: string; mailing_id: string | null }>
}

async function deleteOptOut(org: string, key: string): Promise<void> {
  const { error } = await admin.from("mailing_opt_outs").delete().eq("org_id", org).eq("email_key", key)
  dbError("mailing_opt_outs", error)
}

async function tokenFor(mailingId: string, emailKey: string): Promise<string> {
  const row = (await recipientRows(mailingId)).find((r) => r.email_key === emailKey)
  if (!row) throw new Error(`No recipient ${emailKey} on ${mailingId}`)
  return row.unsubscribe_token
}

async function deleteDonors(ids: string[]): Promise<void> {
  assertLocalStack()
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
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
      dbError(table, error)
    }
    for (const column of ["kept_donor_id", "merged_donor_id"] as const) {
      const { error } = await admin.from("donor_merge_history").delete().in(column, chunk)
      dbError("donor_merge_history", error)
    }
    const { error } = await admin.from("donors").delete().in("id", chunk)
    dbError("donors", error)
  }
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
  if (org === orgId) createdDonors.add(id)
  return id
}

async function insertTag(org: string, name: string): Promise<string> {
  const { data, error } = await admin.from("tags").insert({ organization_id: org, name, color: "gray" }).select("id").single()
  if (error || !data) throw new Error(`tags: ${error?.message}`)
  return (data as { id: string }).id
}

/** A draft written straight into the table (valid content), for tests that are not about writing one. */
async function insertDraft(input: {
  org?: string
  subject: string
  tagId?: string
  createdBy?: string | null
  withButton?: boolean
}): Promise<string> {
  const org = input.org ?? orgId
  const blocks: Array<Record<string, unknown>> = [
    { id: randomUUID(), type: "greeting", salutation: "Hi", fallback: "Friend" },
    { id: randomUUID(), type: "text", text: `${PREFIX} A short note for the people who gave.` },
  ]
  if (input.withButton) blocks.push({ id: randomUUID(), type: "button", label: "Give now", href: GIVING_URL })
  const { data, error } = await admin
    .from("mailings")
    .insert({
      org_id: org,
      status: "draft",
      subject: input.subject,
      look: "branded",
      from_style: "person",
      blocks,
      audience: {
        group: input.tagId ? { kind: "tag", tagId: input.tagId } : null,
        excludedDonorIds: [],
        extraEmails: [],
      },
      audience_label: input.tagId ? `People tagged ${input.tagId === tagIds.bulk ? TAG_BULK : TAG_BOARD}` : "",
      created_by: input.createdBy ?? null,
    })
    .select("id")
    .single()
  if (error || !data) throw new Error(`mailings: ${error?.message}`)
  const id = (data as { id: string }).id
  if (org === orgId) createdMailings.add(id)
  return id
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

async function setRole(role: string): Promise<void> {
  assertLocalStack()
  const { error } = await admin
    .from("organization_members")
    .update({ role })
    .eq("organization_id", orgId)
    .eq("user_id", ownerId)
  dbError("organization_members", error)
}

async function imageNames(org: string): Promise<string[]> {
  const { data, error } = await admin.storage.from(BUCKET).list(org, { limit: 1000 })
  if (error) throw new Error(`storage: ${error.message}`)
  return (data ?? []).map((f) => f.name)
}

/** Removes everything this file inserts, found by name and by id, so a dead earlier run is cleaned up too. */
async function cleanup(): Promise<void> {
  assertLocalStack()
  if (!orgId) return

  // The second organisation.
  const { data: orgs, error: orgsError } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  dbError("organizations", orgsError)
  for (const org of (orgs ?? []) as Array<{ id: string }>) {
    for (const table of ["mailing_opt_outs", "mailings", "mailing_sender_settings"] as const) {
      const { error } = await admin.from(table).delete().eq("org_id", org.id)
      dbError(table, error)
    }
    const { error: tagError } = await admin.from("tags").delete().eq("organization_id", org.id)
    dbError("tags", tagError)
    const { error } = await admin.from("organizations").delete().eq("id", org.id)
    dbError("organizations", error)
  }
  other.id = ""

  // Emails: by subject, by id, by label of a group on a Zz11 tag, and by the example.test addresses they went to.
  const mailingIds = new Set<string>(createdMailings)
  const bySubject = await admin.from("mailings").select("id").eq("org_id", orgId).ilike("subject", `${PREFIX}%`)
  dbError("mailings", bySubject.error)
  for (const r of (bySubject.data ?? []) as Array<{ id: string }>) mailingIds.add(r.id)
  const byLabel = await admin.from("mailings").select("id").eq("org_id", orgId).ilike("audience_label", `People tagged ${PREFIX}%`)
  dbError("mailings", byLabel.error)
  for (const r of (byLabel.data ?? []) as Array<{ id: string }>) mailingIds.add(r.id)
  const byAddress = await admin
    .from("mailing_recipients")
    .select("mailing_id")
    .eq("org_id", orgId)
    .ilike("email", "%@example.test")
    .limit(1000)
  dbError("mailing_recipients", byAddress.error)
  for (const r of (byAddress.data ?? []) as Array<{ mailing_id: string }>) mailingIds.add(r.mailing_id)
  const ids = [...mailingIds]
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    // Recipients go with their email (cascade); the opt-outs that point at it are only unlinked.
    const { error } = await admin.from("mailings").delete().eq("org_id", orgId).in("id", chunk)
    dbError("mailings", error)
  }
  createdMailings.clear()

  const optOuts = await admin.from("mailing_opt_outs").delete().eq("org_id", orgId).ilike("email_key", "%@example.test")
  dbError("mailing_opt_outs", optOuts.error)

  // People and tags.
  const found = new Set<string>(createdDonors)
  const named = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  dbError("donors", named.error)
  for (const d of (named.data ?? []) as Array<{ id: string }>) found.add(d.id)
  await deleteDonors([...found])
  createdDonors.clear()
  const tags = await admin.from("tags").delete().eq("organization_id", orgId).ilike("name", `${PREFIX} %`)
  dbError("tags", tags.error)

  // Audit rows these emails and the sending details caused.
  const audit = await admin
    .from("audit_logs")
    .delete()
    .eq("org_id", orgId)
    .in("action", MAILING_ACTIONS)
    .ilike("summary", `%${PREFIX}%`)
  dbError("audit_logs", audit.error)

  // The sending details (the saved row is put back by the caller).
  const sender = await admin.from("mailing_sender_settings").delete().eq("org_id", orgId)
  dbError("mailing_sender_settings", sender.error)

  // Pictures added since the run began (files already there at the start are not ours).
  const stray = (await imageNames(orgId)).filter((n) => !imagesBefore.has(n))
  if (stray.length > 0) {
    const { error } = await admin.storage.from(BUCKET).remove(stray.map((n) => `${orgId}/${n}`))
    if (error) throw new Error(`storage: ${error.message}`)
  }
}

const SUBSCRIPTION_COLUMNS = "plan_id, trial_tier, status, trial_ends_at"

/** Puts the sample organisation's plan back as it was before the free-trial test. */
async function restoreSubscription(): Promise<void> {
  if (!savedSubscription) return
  const { error } = await admin.from("subscriptions").update(savedSubscription).eq("org_id", orgId)
  dbError("subscriptions", error)
  savedSubscription = null
}

async function restoreSender(): Promise<void> {
  if (!savedSender) return
  const { error } = await admin.from("mailing_sender_settings").upsert(savedSender, { onConflict: "org_id" })
  dbError("mailing_sender_settings", error)
}

// ── A 4x4 PNG made here, so the picture test needs no file ──────────────────

function crc32(buf: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buf) {
    crc ^= byte
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, "ascii"), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function makePng(size: number): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // RGBA
  const row = Buffer.alloc(1 + size * 4)
  for (let x = 0; x < size; x++) row.set([31, 58, 138, 255], 1 + x * 4)
  const raw = Buffer.concat(Array.from({ length: size }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

test.describe("Mailings v2", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    test.setTimeout(240_000)
    assertLocalStack()
    orgId = await sampleOrgId()
    ensureReviewDir()

    const email = process.env.SEED_OWNER_EMAIL
    const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
    if (usersError) throw new Error(usersError.message)
    const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
    if (!owner || !owner.email) throw new Error("Sample owner not found")
    ownerId = owner.id
    ownerEmail = owner.email.trim()
    // The name the app shows for this person (`viewerProfile` in lib/mailings/service.ts).
    const meta = (owner.user_metadata ?? {}) as Record<string, unknown>
    const pick = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)
    ownerName = pick(meta.full_name) ?? pick(meta.name) ?? ownerEmail.slice(0, ownerEmail.indexOf("@"))

    priorRole = await readRole()
    if (priorRole === "member") {
      // The seed makes this user the owner; only a crashed run of this file leaves "member".
      await setRole("owner")
      priorRole = "owner"
    }

    // The sending details as they were (a row left by a crashed run is not the original).
    const sender = await admin.from("mailing_sender_settings").select("*").eq("org_id", orgId).maybeSingle()
    dbError("mailing_sender_settings", sender.error)
    const row = (sender.data as Record<string, unknown> | null) ?? null
    savedSender = row && !String(row.sender_name ?? "").startsWith(PREFIX) ? row : null

    for (const n of await imageNames(orgId)) imagesBefore.add(n)

    await cleanup()
    await setFeature(orgId, "experience_v2", true)

    // The people: the board, and 250 for the bulk tests.
    tagIds.board = await insertTag(orgId, TAG_BOARD)
    tagIds.bulk = await insertTag(orgId, TAG_BULK)
    for (const p of BOARD) {
      donorIds[p.key] = await insertDonor({
        display_name: p.name,
        first_name: p.first,
        last_name: p.last,
        email: p.email,
      })
      const link = await admin.from("donor_tags").insert({ donor_id: idOf(p.key), tag_id: tagIds.board })
      dbError("donor_tags", link.error)
    }
    for (let start = 0; start < BULK_COUNT; start += 100) {
      const rows = Array.from({ length: Math.min(100, BULK_COUNT - start) }, (_, i) => {
        const n = start + i + 1
        return {
          org_id: orgId,
          donor_type: "individual",
          display_name: `${PREFIX} Bulk ${String(n).padStart(3, "0")}`,
          first_name: "Bulk",
          last_name: String(n).padStart(3, "0"),
          email: `zz11.bulk.${n}@example.test`,
        }
      })
      const { data, error } = await admin.from("donors").insert(rows).select("id")
      if (error || !data) throw new Error(`donors: ${error?.message}`)
      const added = (data as Array<{ id: string }>).map((d) => d.id)
      for (const id of added) createdDonors.add(id)
      bulkDonorIds.push(...added)
      const links = await admin.from("donor_tags").insert(added.map((id) => ({ donor_id: id, tag_id: tagIds.bulk })))
      dbError("donor_tags", links.error)
    }

    // The second organisation, with an email it has sent and a draft the owner must never see.
    {
      const { data, error } = await admin
        .from("organizations")
        .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
        .select("id")
        .single()
      if (error || !data) throw new Error(`organizations: ${error?.message}`)
      other.id = (data as { id: string }).id
      const settings = await admin.from("mailing_sender_settings").insert({
        org_id: other.id,
        sender_name: OTHER.sender,
        postal_address: `9 ${PREFIX} Elsewhere Road`,
        slug: OTHER.slug,
      })
      dbError("mailing_sender_settings", settings.error)
      other.draftId = await insertDraft({ org: other.id, subject: OTHER.draft })
      const now = new Date().toISOString()
      const sent = await admin
        .from("mailings")
        .insert({
          org_id: other.id,
          status: "sent",
          subject: OTHER.sent,
          look: "branded",
          from_style: "org",
          blocks: [{ id: randomUUID(), type: "text", text: `${PREFIX} Sent elsewhere.` }],
          audience: { group: null, excludedDonorIds: [], extraEmails: [OTHER.recipientEmail] },
          audience_label: "1 added address",
          left_out: ZERO_LEFT_OUT,
          from_name: OTHER.sender,
          from_email: `${OTHER.slug}@${MAIL_DOMAIN}`,
          reply_to: "zz11.elsewhere.owner@example.test",
          org_snapshot: { name: OTHER.sender, logoUrl: null, postalAddress: `9 ${PREFIX} Elsewhere Road` },
          recipient_count: 1,
          queued_at: now,
          finished_at: now,
        })
        .select("id")
        .single()
      if (sent.error || !sent.data) throw new Error(`mailings: ${sent.error?.message}`)
      other.sentId = (sent.data as { id: string }).id
      other.recipientToken = randomBytes(32).toString("base64url")
      const recipient = await admin.from("mailing_recipients").insert({
        mailing_id: other.sentId,
        org_id: other.id,
        email: OTHER.recipientEmail,
        email_key: OTHER.recipientEmail,
        name: OTHER.recipientEmail,
        status: "sent",
        sent_at: now,
        provider_message_id: `captured:${PREFIX}-elsewhere`,
        unsubscribe_token: other.recipientToken,
      })
      dbError("mailing_recipients", recipient.error)
    }
  })

  test.afterAll(async () => {
    test.setTimeout(180_000)
    assertLocalStack()
    if (!orgId) return
    try {
      if (priorRole && (await readRole()) !== priorRole) await setRole(priorRole)
      await cleanup()
      await restoreSender()
    } finally {
      try {
        await restoreSubscription()
      } finally {
        // Every other suite starts from v1.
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
    // A page that is sending warns before it is left; leaving it is the point of some tests.
    page.on("dialog", (dialog) => void dialog.accept().catch(() => undefined))
  })

  /* ───────── Page helpers ───────── */

  const mailUrl = (id: string) => `${LIST_URL}/${id}`

  function watchProblems(page: Page): string[] {
    const problems: string[] = []
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.split("\n")[0]}`))
    page.on("console", (m) => {
      const text = m.text()
      // The browser's note that the test's own start-up script was not run inside the
      // preview frame, which allows no scripts at all. That is the frame doing its job.
      if (text.startsWith("Blocked script execution in 'about:srcdoc'")) return
      if (m.type() === "error" && !text.startsWith("Failed to load resource")) {
        problems.push(`console.error: ${text.slice(0, 600)}`)
      } else if (/hydrat/i.test(text)) {
        problems.push(`console.${m.type()}: ${text.slice(0, 600)}`)
      }
    })
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname
      // The app's metadata names two favicon files that are not in `public/` (every page, not this one).
      if (r.status() >= 400 && !path.startsWith("/icon")) problems.push(`${r.status()} ${r.request().method()} ${path}`)
    })
    return problems
  }

  /** The list screen, once it has loaded; fails with a clear message when the server cannot send group email. */
  async function openList(page: Page, width = 1440) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(LIST_URL)
    await expect(page.getByRole("heading", { name: "Mailings", level: 1 })).toBeVisible()
    if ((await page.getByText(NOT_SET_UP, { exact: true }).count()) > 0) throw new Error(MODE_ERROR)
  }

  async function openDraft(page: Page, id: string, width = 1440) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(mailUrl(id))
    // The loading placeholder carries the same test id (marked busy), and for a moment there can be two.
    await expect(page.locator('[data-testid="mailing-editor"]:not([aria-busy="true"])')).toBeVisible()
  }

  /** "Write a group email" on the list; returns the new draft's id. */
  async function startDraft(page: Page): Promise<string> {
    await openList(page)
    const write = page.getByTestId("write-mailing")
    await expect(write).toBeVisible()
    await write.click()
    await page.waitForURL(/\/dashboard\/mailings\/[0-9a-f-]{36}$/)
    const id = new URL(page.url()).pathname.split("/").pop() ?? ""
    createdMailings.add(id)
    await expect(page.getByTestId("mailing-editor")).toBeVisible()
    return id
  }

  const audienceRegion = (page: Page) => page.getByTestId("audience-count")
  const saveLine = (page: Page) => page.getByTestId("save-status")
  const pageTitle = (page: Page) => page.getByTestId("mailing-editor").getByRole("heading", { level: 1 })
  const previewFrame = (page: Page) => page.locator('iframe[title="Preview of the email"]')

  async function waitSaved(page: Page) {
    await expect(saveLine(page)).toHaveText("Saved.")
  }

  async function chooseTag(page: Page, name: string) {
    await page.getByRole("radio", { name: "People with a tag" }).check()
    await page.getByLabel("Tag", { exact: true }).selectOption({ label: name })
  }

  async function fillContent(page: Page, subject: string, text: string) {
    await page.getByLabel("Subject", { exact: true }).fill(subject)
    await page.getByLabel("Text", { exact: true }).first().fill(text)
  }

  /** The count sentence and the left-out sentence on screen match what the fixtures add up to. */
  async function expectCount(page: Page, expected: { count: number; leftOut: LeftOut }) {
    const region = audienceRegion(page)
    await expect(region.getByText(countSentence(expected.count), { exact: true })).toBeVisible({ timeout: 20_000 })
    const left = leftOutSentence(expected.leftOut)
    if (left) await expect(region.getByText(left, { exact: true })).toBeVisible()
    else await expect(region).not.toContainText("left out")
  }

  async function previewHtml(page: Page, mustHave?: string): Promise<string> {
    const frame = previewFrame(page)
    await expect(frame).toBeAttached()
    if (mustHave) await expect.poll(async () => (await frame.getAttribute("srcdoc")) ?? "").toContain(mustHave)
    return (await frame.getAttribute("srcdoc")) ?? ""
  }

  /** The branded look names the organisation at the top (in bold, or as the logo's alt text); the plain look has no header. */
  const hasHeader = (html: string) => html.includes("<strong") || html.includes(`alt="${SENDER_NAME}"`)

  /** A draft to the tag, with a subject and a line of text, saved. */
  async function draftForTag(page: Page, tagName: string, subject: string, expectedCount: number): Promise<string> {
    const id = await startDraft(page)
    await chooseTag(page, tagName)
    await fillContent(page, subject, `${PREFIX} A short note for the people on this list.`)
    await expect(audienceRegion(page).getByText(countSentence(expectedCount), { exact: true })).toBeVisible({ timeout: 30_000 })
    await waitSaved(page)
    return id
  }

  /** Slows every server action a page makes, so a send takes long enough to be watched, paused or stopped. */
  async function slowActions(page: Page, ms: number): Promise<() => Promise<void>> {
    const pattern = "**/dashboard/mailings/**"
    const handler = async (route: Route) => {
      const request = route.request()
      if (request.method() === "POST" && request.headers()["next-action"]) {
        await new Promise<void>((resolve) => setTimeout(resolve, ms))
      }
      try {
        await route.continue()
      } catch {
        // The page moved on while the request was held.
      }
    }
    await page.route(pattern, handler)
    return () => page.unroute(pattern, handler)
  }

  /** Presses Send and confirms the window; returns it (still open). */
  async function openConfirm(page: Page, count: number): Promise<Locator> {
    const button = page.getByTestId("send-button")
    await expect(button).toBeEnabled()
    await expect(button).toHaveText(`Send to ${people(count)}`)
    await button.click()
    const dialog = page.getByTestId("confirm-send")
    await expect(dialog.getByRole("heading", { name: `Send this to ${people(count)}?` })).toBeVisible()
    await expect(dialog).toContainText("It comes from")
    await expect(dialog).toContainText("It cannot be called back once it has gone.")
    return dialog
  }

  async function sendNow(page: Page, count: number) {
    const dialog = await openConfirm(page, count)
    await dialog.getByTestId("send-now").click()
    await expect(page.getByTestId("send-hold")).toContainText("Sending in")
  }

  /** A signed-out browser: nothing carried over from the owner's session. */
  async function signedOut(browser: Browser, scheme: "light" | "dark" = "light"): Promise<BrowserContext> {
    return browser.newContext({ baseURL: BASE_URL, storageState: EMPTY_STATE, colorScheme: scheme })
  }

  /** The people a sent email went to, checked against the recorder: every id starts "captured:". */
  function expectCaptured(rows: RecipientDb[]) {
    for (const r of rows) {
      if (r.status !== "sent") continue
      if (!r.provider_message_id?.startsWith("captured:")) throw new Error(`${MODE_ERROR} (got ${String(r.provider_message_id)})`)
    }
  }

  /* ───────── 1. Server mode and the first visit ───────── */

  test("the server records mail instead of sending it, and a first visit asks for the sending details", async ({ page }) => {
    test.setTimeout(120_000)
    const problems = watchProblems(page)
    await openList(page)

    // No sending details yet: the panel shows in place of the lists.
    await expect(page.getByText("Nothing leaves Vantage until you have read it and pressed send.")).toBeVisible()
    await expect(page.getByRole("heading", { name: "Sending details", level: 2 })).toBeVisible()
    await expect(page.getByTestId("sender-details-form")).toBeVisible()
    await expect(page.getByText("The law asks for a postal address at the bottom of every group email.")).toBeVisible()

    // An empty address is refused beside its field.
    await page.getByLabel("The name donors see").fill(SENDER_NAME)
    await page.getByTestId("sender-save").click()
    await expect(page.getByText("Add the postal address.")).toBeVisible()

    await page.getByLabel("The organisation's postal address").fill(SENDER_ADDRESS)
    await page.getByLabel("Link to your giving page").fill(GIVING_URL)
    await page.getByTestId("sender-save").click()

    await expect(page.getByText("Sending details saved")).toBeVisible()
    await expect(page.getByTestId("sender-details-form")).toHaveCount(0)
    await expect(page.getByTestId("write-mailing")).toBeVisible()
    await expect(page.getByTestId("sending-details")).toBeVisible()

    const { data, error } = await admin
      .from("mailing_sender_settings")
      .select("sender_name, postal_address, giving_url, slug")
      .eq("org_id", orgId)
      .single()
    dbError("mailing_sender_settings", error)
    expect(data).toMatchObject({ sender_name: SENDER_NAME, postal_address: SENDER_ADDRESS, giving_url: GIVING_URL })
    slug = (data as { slug: string }).slug
    expect(slug).toMatch(/^zz11-sender-name/)

    await page.waitForLoadState("networkidle")
    expect(problems).toEqual([])
  })

  /* ───────── 2. Write and autosave ───────── */

  test("writing a group email: the tag group's counts, the blocks, and autosave", async ({ page }) => {
    test.setTimeout(120_000)
    const problems = watchProblems(page)
    mail1Id = await startDraft(page)

    await expect(pageTitle(page)).toHaveText("New group email")
    for (const title of ["1. Who it goes to", "2. What it says", "3. Check and send"]) {
      await expect(page.getByRole("heading", { name: title, level: 2 })).toBeVisible()
    }

    // The groups, as a real radio list.
    for (const label of [
      "Everyone with an email address",
      "People who gave between two dates",
      "People with a tag",
      "People a teammate looks after",
      "People who gave last year and not yet this year",
      "The Major gifts list",
      "A saved report",
    ]) {
      await expect(page.getByRole("radio", { name: label })).toBeVisible()
    }

    // Who it is from: the person and the organisation, and the address under them.
    await expect(page.getByRole("radio", { name: `${ownerName}, ${SENDER_NAME}`, exact: true })).toBeVisible()
    await expect(page.getByRole("radio", { name: SENDER_NAME, exact: true })).toBeVisible()
    await expect(page.getByTestId("identity-line")).toHaveText(
      `It comes from ${slug}@${MAIL_DOMAIN}. Replies go to ${ownerEmail}.`
    )
    await expect(page.getByTestId("footer-box")).toContainText(SENDER_NAME)
    await expect(page.getByTestId("footer-box")).toContainText("Always included")

    // The tag group: 5 people; the donor with no address and the one sharing an address are named.
    await chooseTag(page, TAG_BOARD)
    const board = expectedAudience(BOARD)
    expect(board.count).toBe(5)
    expect(board.leftOut).toMatchObject({ noEmail: 1, sharedAddress: 1 })
    await expectCount(page, board)

    // Until there is a subject and something to say, the reasons are listed.
    await expect(page.getByTestId("send-problems")).toContainText("Add a subject.")
    await expect(page.getByTestId("send-problems")).toContainText("Write something in the email.")
    await expect(page.getByTestId("send-button")).toBeDisabled()

    await fillContent(page, SUBJECT_MAIN, TEXT_MAIN)
    await expect(pageTitle(page)).toHaveText(SUBJECT_MAIN)

    // The greeting block shows its example; add a button (it takes the giving link from the sending details).
    await expect(page.getByText("Example: Hi Maria,")).toBeVisible()
    await page.getByTestId("add-block").click()
    await page.getByRole("menuitem", { name: "Button", exact: true }).click()
    await expect(page.getByTestId("block")).toHaveCount(3)

    await waitSaved(page)
    await expect(page.getByTestId("send-problems")).toHaveCount(0)
    await expect(page.getByTestId("send-button")).toBeEnabled()
    await expect(page.getByTestId("send-button")).toHaveText(`Send to ${people(5)}`)

    const row = await mailingRow(mail1Id)
    expect(row.status).toBe("draft")
    expect(row.subject).toBe(SUBJECT_MAIN)
    expect(row.look).toBe("branded")
    expect(row.from_style).toBe("person")
    expect(row.blocks.map((b) => b.type)).toEqual(["greeting", "text", "button"])
    expect(row.blocks[0]).toMatchObject({ salutation: "Hi", fallback: "Friend" })
    expect(row.blocks[1]).toMatchObject({ text: TEXT_MAIN })
    expect(row.blocks[2]).toMatchObject({ label: "Give now", href: GIVING_URL })
    expect(row.audience).toEqual({ group: { kind: "tag", tagId: tagIds.board }, excludedDonorIds: [], extraEmails: [] })
    expect(row.audience_label).toBe(`People tagged ${TAG_BOARD}`)

    // A reload brings back the same draft.
    await openDraft(page, mail1Id)
    await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(SUBJECT_MAIN)
    await expectCount(page, board)

    expect(problems).toEqual([])
  })

  /* ───────── 3. Preview ───────── */

  test("the preview is the real email in a sandboxed frame, with a phone and a computer width", async ({ page }) => {
    await openDraft(page, mail1Id)
    const html = await previewHtml(page, TEXT_MAIN)

    expect(html).toContain(TEXT_MAIN)
    expect(html).toContain("Hi Maria,")
    expect(html).toContain(SENDER_NAME)
    expect(html).toContain(SENDER_ADDRESS_LINE)
    expect(html).toContain("Unsubscribe")
    expect(html).toContain("Give now")
    expect(html).toContain(`<title>${SUBJECT_MAIN}</title>`)
    expect(hasHeader(html)).toBe(true)
    await expect(previewFrame(page)).toHaveAttribute("sandbox", "")

    // The look: plain has no header.
    await page.getByRole("radio", { name: "Plain, like a personal email" }).check()
    await expect.poll(async () => hasHeader((await previewFrame(page).getAttribute("srcdoc")) ?? "")).toBe(false)
    expect((await previewFrame(page).getAttribute("srcdoc")) ?? "").toContain(TEXT_MAIN)
    await page.getByRole("radio", { name: "With your logo" }).check()
    await expect.poll(async () => hasHeader((await previewFrame(page).getAttribute("srcdoc")) ?? "")).toBe(true)
    await waitSaved(page)
    expect((await mailingRow(mail1Id)).look).toBe("branded")

    // Phone and Computer change the frame's width.
    await page.getByRole("radio", { name: "Phone", exact: true }).check()
    await expect(previewFrame(page)).toHaveCSS("width", "375px")
    await page.getByRole("radio", { name: "Computer", exact: true }).check()
    await expect(previewFrame(page)).toHaveCSS("width", "640px")

    // The email is never cut off: when its box is narrower than the email, the whole email is shown smaller.
    const fitsItsBox = async () => {
      const shown = await page.getByTestId("preview-frame").boundingBox()
      const box = await page.getByTestId("email-preview").boundingBox()
      return shown !== null && box !== null && shown.x >= box.x && shown.x + shown.width <= box.x + box.width + 0.5
    }
    await expect.poll(fitsItsBox).toBe(true)
    await expect(page.getByTestId("email-preview")).toContainText("Made smaller here to fit.")

    // On a phone it opens at phone width, and still fits.
    await openDraft(page, mail1Id, 375)
    await expect(page.getByRole("radio", { name: "Phone", exact: true })).toBeChecked()
    await expect(previewFrame(page)).toHaveCSS("width", "375px")
    await expect.poll(fitsItsBox).toBe(true)
    // On a computer it opens at computer width.
    await openDraft(page, mail1Id)
    await expect(page.getByRole("radio", { name: "Computer", exact: true })).toBeChecked()
  })

  /* ───────── 4. See who they are, untick, add addresses ───────── */

  test("see who they are, untick a person, and add typed addresses: the counts follow", async ({ page }) => {
    test.setTimeout(120_000)
    await openDraft(page, mail1Id)
    const board = expectedAudience(BOARD)
    await expectCount(page, board)

    // The sheet lists the five who would get it (the shared address once), each ticked.
    await page.getByTestId("see-who").click()
    const sheet = page.getByTestId("audience-people")
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole("checkbox")).toHaveCount(5)
    for (const p of BOARD.filter((b) => b.email !== null && b.key !== "gus")) {
      await expect(sheet.getByRole("checkbox", { name: new RegExp(escapeRegExp(p.name)) })).toHaveAttribute("aria-checked", "true")
    }
    await expect(sheet.getByText(PEOPLE.gus.name)).toHaveCount(0) // the second sharer is inside the first's row

    // Untick Ben: the count drops by one and the sentence gains the unticked part.
    await sheet.getByRole("checkbox", { name: /Zz11 Ben Okafor/ }).click()
    const afterUntick = expectedAudience(BOARD, { excluded: new Set(["ben"]) })
    expect(afterUntick.count).toBe(board.count - 1)
    expect(afterUntick.leftOut.excluded).toBe(1)
    await expectCount(page, afterUntick)
    // The sheet follows the new answer and shows Ben unticked.
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole("checkbox", { name: /Zz11 Ben Okafor/ })).toHaveAttribute("aria-checked", "false")
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()

    // Add two addresses, one of them not an address: the good one is added, the other stays to be fixed.
    await page.getByTestId("add-addresses").click()
    const dialog = page.getByRole("dialog", { name: "Add addresses" })
    await dialog.getByLabel("Email addresses").fill(`${EXTRA_ADDRESS} not-an-address`)
    await dialog.getByRole("button", { name: "Add", exact: true }).click()
    await expect(dialog.getByRole("alert")).toHaveText("This is not an email address: not-an-address.")
    await expect(dialog.getByLabel("Email addresses")).toHaveValue("not-an-address")
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()

    const withExtra = expectedAudience(BOARD, { excluded: new Set(["ben"]), extra: [EXTRA_ADDRESS] })
    expect(withExtra.count).toBe(5)
    await expectCount(page, withExtra)
    await expect(page.getByRole("list", { name: "Added addresses" })).toContainText(EXTRA_ADDRESS)

    await waitSaved(page)
    const row = await mailingRow(mail1Id)
    expect(row.audience).toEqual({
      group: { kind: "tag", tagId: tagIds.board },
      excludedDonorIds: [idOf("ben")],
      extraEmails: [EXTRA_ADDRESS],
    })
    expect(row.audience_label).toBe(`People tagged ${TAG_BOARD} and 1 added address`)
  })

  /* ───────── 5. Test email ───────── */

  test("a test goes only to the signed-in person and writes no recipients", async ({ page }) => {
    await openDraft(page, mail1Id)
    // The saved choices came back: 5 people, Ben unticked, the extra address.
    await expectCount(page, expectedAudience(BOARD, { excluded: new Set(["ben"]), extra: [EXTRA_ADDRESS] }))
    await expect(page.getByText(`Goes only to ${ownerEmail}`)).toBeVisible()

    await page.getByTestId("send-test").click()
    await expect(page.getByText(`Test sent to ${ownerEmail}.`, { exact: true })).toBeVisible()

    expect(await recipientCount(mail1Id)).toBe(0)
    expect((await mailingRow(mail1Id)).status).toBe("draft")
  })

  /* ───────── 6. Everyone with an email address ───────── */

  test("\"Everyone with an email address\" counts what the database holds (read only, nothing is sent)", async ({ page }) => {
    test.setTimeout(120_000)
    const id = await startDraft(page)
    await page.getByRole("radio", { name: "Everyone with an email address" }).check()

    // Worked out from the donors table and the do-not-email list, not by the app.
    const donors = await fetchAllRows<{ id: string; email: string | null }>((from, to) =>
      admin.from("donors").select("id, email").eq("org_id", orgId).order("id").range(from, to)
    )
    const optedOut = new Set(
      (
        await fetchAllRows<{ email_key: string }>((from, to) =>
          admin.from("mailing_opt_outs").select("email_key").eq("org_id", orgId).order("email_key").range(from, to)
        )
      ).map((r) => r.email_key)
    )
    const everyone = expectedAudience(
      donors.map((d) => ({ key: d.id, name: d.id, first: "", last: "", email: d.email?.trim() || null })),
      { optedOut }
    )
    expect(everyone.count).toBeGreaterThan(BOARD.length) // the seeded people are in it too
    await expectCount(page, everyone)

    // Nothing was sent, nothing queued.
    expect(await recipientCount(id)).toBe(0)
    await page.goto(LIST_URL)
    const { error } = await admin.from("mailings").delete().eq("id", id).eq("org_id", orgId)
    dbError("mailings", error)
    createdMailings.delete(id)
  })

  /* ───────── 7. Undo in the hold ───────── */

  test("Undo during the countdown sends nothing", async ({ page }) => {
    test.setTimeout(120_000)
    await openDraft(page, mail1Id)
    const audience = expectedAudience(BOARD, { excluded: new Set(["ben"]), extra: [EXTRA_ADDRESS] })
    await expectCount(page, audience)

    await sendNow(page, audience.count)
    await expect(page.getByTestId("send-hold")).toContainText("Undo")
    await page.getByRole("button", { name: "Undo", exact: true }).click()
    await expect(page.getByTestId("send-hold")).toHaveCount(0)
    await expect(page.getByTestId("send-button")).toBeVisible()

    // There is no event to wait for when nothing happens: wait out the hold and a little more.
    await page.waitForTimeout(HOLD_MS + 1_500)
    await expect(page.getByTestId("send-progress")).toHaveCount(0)
    const row = await mailingRow(mail1Id)
    expect(row.status).toBe("draft")
    expect(await recipientCount(mail1Id)).toBe(0)
    expect(await auditCount("mailing.queued", mail1Id)).toBe(0)
  })

  /* ───────── 8. Send ───────── */

  test("sending: the hold, the progress, the result, and every row it writes", async ({ page }) => {
    test.setTimeout(150_000)
    await openDraft(page, mail1Id)
    const audience = expectedAudience(BOARD, { excluded: new Set(["ben"]), extra: [EXTRA_ADDRESS] })
    const n = audience.count
    expect(n).toBe(5)
    await expectCount(page, audience)

    await sendNow(page, n)
    await expect(page.getByText(`Sent to ${people(n)}.`, { exact: true })).toBeVisible({ timeout: 90_000 })

    // The email, as stored.
    await expect.poll(async () => (await mailingRow(mail1Id)).status, { timeout: 30_000 }).toBe("sent")
    const row = await mailingRow(mail1Id)
    expect(row.recipient_count).toBe(n)
    expect(row.sent_by).toBe(ownerId)
    expect(row.finished_at).not.toBeNull()
    expect(row.from_name).toBe(`${ownerName}, ${SENDER_NAME}`)
    expect(row.from_email).toBe(`${slug}@${MAIL_DOMAIN}`)
    expect(row.reply_to).toBe(ownerEmail)
    expect(row.left_out).toEqual(audience.leftOut)
    expect(row.org_snapshot).toMatchObject({ name: SENDER_NAME, postalAddress: SENDER_ADDRESS })

    // Its people: one row per address, all sent through the recorder.
    const rows = await recipientRows(mail1Id)
    expect(rows).toHaveLength(n)
    expectCaptured(rows)
    expect(rows.every((r) => r.status === "sent")).toBe(true)
    expect(new Set(rows.map((r) => r.email_key)).size).toBe(n)
    expect(new Set(rows.map((r) => r.provider_message_id)).size).toBe(n)
    expect(rows.map((r) => r.email_key).sort()).toEqual(
      ["zz11.chen@example.test", "zz11.dara@example.test", SHARED_KEY, "zz11.maria@example.test", EXTRA_ADDRESS].sort()
    )
    // The two who share an address got one email between them.
    const shared = rows.find((r) => r.email_key === SHARED_KEY)
    expect([...(shared?.donor_ids ?? [])].sort()).toEqual([idOf("fay"), idOf("gus")].sort())
    expect(rows.find((r) => r.email_key === EXTRA_ADDRESS)?.donor_ids).toEqual([])

    // One audit row for starting and one for finishing.
    expect(await auditCount("mailing.queued", mail1Id)).toBe(1)
    await expect.poll(() => auditCount("mailing.sent", mail1Id)).toBe(1)

    // Each donor reached has one timeline entry: a bulk email, worth no points. Ben, who was unticked, has none.
    const reached = ["chen", "dara", "fay", "gus", "maria"]
    const timelineSubject = `Group email: ${SUBJECT_MAIN}`
    await expect.poll(async () => (await touchpointRows(timelineSubject)).length, { timeout: 30_000 }).toBe(reached.length)
    const touches = await touchpointRows(timelineSubject)
    expect(touches.map((t) => t.donor_id).sort()).toEqual(reached.map(idOf).sort())
    for (const t of touches) {
      expect(t).toMatchObject({
        type: "email",
        touchpoint_type: "bulk_email",
        points: 0,
        direction: "outbound",
        subject: timelineSubject,
        created_by: ownerId,
      })
    }
    expect(touches.some((t) => t.donor_id === idOf("ben") || t.donor_id === idOf("eli"))).toBe(false)

    // The list's Sent section names it, with the number of people.
    await openList(page)
    const sent = page.getByTestId("mailing-sent").getByRole("link", { name: new RegExp(escapeRegExp(SUBJECT_MAIN)) })
    await expect(sent).toBeVisible()
    await expect(sent).toContainText(people(n))
    await expect(sent).toContainText(mailingDate(row.finished_at as string, new Date().toISOString(), TZ))
  })

  /* ───────── 9. The sent view, Use again ───────── */

  test("a sent email shows how it went, who got it and the email as sent; Use again starts a copy", async ({ page }) => {
    test.setTimeout(120_000)
    await openDraft(page, mail1Id)
    const row = await mailingRow(mail1Id)
    const n = row.recipient_count
    const audience = expectedAudience(BOARD, { excluded: new Set(["ben"]), extra: [EXTRA_ADDRESS] })

    const line = page.getByTestId("sent-line")
    await expect(line).toHaveText(
      new RegExp(`^Sent to ${escapeRegExp(people(n))} on ${escapeRegExp(mailingDate(row.finished_at as string, new Date().toISOString(), TZ))}( by .+)?\\.$`)
    )
    await expect(pageTitle(page)).toHaveText(SUBJECT_MAIN)
    await expect(page.getByText(`People tagged ${TAG_BOARD} and 1 added address`, { exact: true })).toBeVisible()
    await expect(page.getByText(leftOutSentence(audience.leftOut) as string, { exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Send to", exact: false })).toHaveCount(0) // a sent email has no send button

    const html = await previewHtml(page, TEXT_MAIN)
    expect(html).toContain(SENDER_NAME)
    expect(html).toContain("Unsubscribe")

    const peopleList = page.getByTestId("sent-people")
    await expect(peopleList.getByRole("listitem")).toHaveCount(n)
    await expect(peopleList.getByRole("listitem").filter({ hasText: "Sent" })).toHaveCount(n)
    await expect(peopleList.getByRole("listitem").filter({ hasText: "zz11.chen@example.test" })).toBeVisible()
    await expect(peopleList.getByRole("listitem").filter({ hasText: EXTRA_ADDRESS })).toBeVisible()

    // Use again: a new draft with the same subject and blocks.
    await page.getByRole("button", { name: "Use again", exact: true }).click()
    await page.waitForURL((url) => /\/dashboard\/mailings\/[0-9a-f-]{36}$/.test(url.pathname) && !url.pathname.endsWith(mail1Id))
    const copyId = new URL(page.url()).pathname.split("/").pop() ?? ""
    createdMailings.add(copyId)
    await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(SUBJECT_MAIN)
    const copy = await mailingRow(copyId)
    expect(copy.status).toBe("draft")
    expect(copy.subject).toBe(SUBJECT_MAIN)
    expect(copy.blocks).toEqual(row.blocks)
    expect(copy.look).toBe(row.look)
    expect(await recipientCount(copyId)).toBe(0)
    // The sent one is untouched.
    expect((await mailingRow(mail1Id)).status).toBe("sent")
  })

  /* ───────── 10. Unsubscribe by the link ───────── */

  test("unsubscribe by the link in the email, subscribe again, and the pages for a test and a bad link", async ({ page, browser }) => {
    test.setTimeout(150_000)
    const chenKey = "zz11.chen@example.test"
    const token = await tokenFor(mail1Id, chenKey)
    const ctx = await signedOut(browser)
    try {
      const out = await ctx.newPage()
      await out.goto(`/unsubscribe/${token}`)
      await expect(out.getByRole("heading", { name: `Stop group emails from ${SENDER_NAME}?` })).toBeVisible()
      await expect(out.getByText("You will still get receipts and personal replies.")).toBeVisible()
      // Nothing about the person.
      const before = await out.locator("body").innerText()
      expect(before).not.toMatch(/chen/i)
      expect(before).not.toContain("example.test")

      await out.getByRole("button", { name: "Unsubscribe", exact: true }).click()
      await expect(out.getByRole("heading", { name: `Done. You will not get group emails from ${SENDER_NAME}.` })).toBeVisible()
      await expect(out.getByRole("button", { name: "Subscribe again" })).toBeVisible()
      const after = await out.locator("body").innerText()
      expect(after).not.toMatch(/chen/i)
      expect(after).not.toContain("example.test")

      await expect.poll(async () => (await optOutRows(orgId, chenKey)).length).toBe(1)
      expect((await optOutRows(orgId, chenKey))[0]).toMatchObject({ reason: "unsubscribed", mailing_id: mail1Id })

      // A new draft to the same tag counts that person as unsubscribed.
      const id = await draftForTag(page, TAG_BOARD, `${PREFIX} Opt-out check`, expectedAudience(BOARD, { optedOut: new Set([chenKey]) }).count)
      const unsubscribed = expectedAudience(BOARD, { optedOut: new Set([chenKey]) })
      expect(unsubscribed.leftOut.optedOut).toBe(1)
      await expectCount(page, unsubscribed)
      await expect(audienceRegion(page)).toContainText("1 has unsubscribed")

      // Subscribe again clears it.
      await out.getByRole("button", { name: "Subscribe again" }).click()
      await expect(out.getByRole("heading", { name: `Stop group emails from ${SENDER_NAME}?` })).toBeVisible()
      await expect.poll(async () => (await optOutRows(orgId, chenKey)).length).toBe(0)
      await openDraft(page, id)
      await expectCount(page, expectedAudience(BOARD))

      // A test email's link and a link that is not one.
      await out.goto("/unsubscribe/test")
      await expect(out.getByText("This was a test. In the real email this link is each person's own.")).toBeVisible()
      await out.goto("/unsubscribe/not-a-real-token")
      await expect(out.getByText("This link is no longer valid.", { exact: true })).toBeVisible()
      await out.goto(`/unsubscribe/${randomBytes(32).toString("base64url")}`)
      await expect(out.getByText("This link is no longer valid.", { exact: true })).toBeVisible()
    } finally {
      await ctx.close()
      await deleteOptOut(orgId, chenKey)
    }
  })

  /* ───────── 11. One-click unsubscribe ───────── */

  test("one-click unsubscribe writes the opt-out and does not give tokens away", async ({ playwright }) => {
    const daraKey = "zz11.dara@example.test"
    const token = await tokenFor(mail1Id, daraKey)
    const api = await playwright.request.newContext({ baseURL: BASE_URL, storageState: EMPTY_STATE })
    try {
      const known = await api.post(`/api/mailings/unsubscribe?t=${token}`, { form: { "List-Unsubscribe": "One-Click" } })
      expect(known.status()).toBe(200)
      expect(await known.json()).toEqual({ ok: true })
      await expect.poll(async () => (await optOutRows(orgId, daraKey)).length).toBe(1)
      expect((await optOutRows(orgId, daraKey))[0]).toMatchObject({ reason: "unsubscribed", mailing_id: mail1Id })

      // A well-formed token nobody holds answers exactly the same way: no testing tokens.
      const unknown = await api.post(`/api/mailings/unsubscribe?t=${randomBytes(32).toString("base64url")}`, {
        form: { "List-Unsubscribe": "One-Click" },
      })
      expect(unknown.status()).toBe(known.status())
      expect(await unknown.text()).toBe(await known.text())
      expect(unknown.headers()["cache-control"]).toBe(known.headers()["cache-control"])

      // A string that cannot be a token is refused, and the test email's link is accepted without writing anything.
      const malformed = await api.post("/api/mailings/unsubscribe?t=nope", { form: { "List-Unsubscribe": "One-Click" } })
      expect(malformed.status()).toBe(400)
      const testLink = await api.post("/api/mailings/unsubscribe?t=test", { form: { "List-Unsubscribe": "One-Click" } })
      expect(testLink.status()).toBe(200)

      // Opening the header link in a browser goes to the page.
      const get = await api.get(`/api/mailings/unsubscribe?t=${token}`, { maxRedirects: 0 })
      expect(get.status()).toBe(303)
      expect(get.headers()["location"]).toContain(`/unsubscribe/${token}`)
    } finally {
      await api.dispose()
      await deleteOptOut(orgId, daraKey)
    }
  })

  /* ───────── 12. Failures and Try again ───────── */

  test("an address the service refuses is listed, marked failed, and tried again on request", async ({ page }) => {
    test.setTimeout(180_000)
    const subject = `${PREFIX} Refusal check`
    const id = await startDraft(page)
    await fillContent(page, subject, `${PREFIX} This goes to three typed addresses.`)
    const addresses = ["zz11.good.one@example.test", "zz11.good.two@example.test", "refuse.zz11@example.test"]
    await page.getByTestId("add-addresses").click()
    const dialog = page.getByRole("dialog", { name: "Add addresses" })
    await dialog.getByLabel("Email addresses").fill(addresses.join(", "))
    await dialog.getByRole("button", { name: "Add", exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(audienceRegion(page).getByText(countSentence(3), { exact: true })).toBeVisible({ timeout: 20_000 })
    await waitSaved(page)

    await sendNow(page, 3)
    await expect(page.getByText("Sent to 2 people. 1 could not be sent.", { exact: true })).toBeVisible({ timeout: 90_000 })

    const failed = page.getByTestId("failed-people")
    await expect(failed).toContainText("refuse.zz11@example.test")
    await expect(failed).toContainText("Failed")
    await expect(failed.getByTestId("retry-failed")).toBeVisible()

    const rows = await recipientRows(id)
    expect(rows).toHaveLength(3)
    expectCaptured(rows)
    expect(rows.find((r) => r.email_key === "refuse.zz11@example.test")).toMatchObject({ status: "failed" })
    expect(rows.find((r) => r.email_key === "refuse.zz11@example.test")?.error).toBeTruthy()
    expect(rows.filter((r) => r.status === "sent").map((r) => r.email_key).sort()).toEqual(addresses.slice(0, 2).sort())

    // Try those again: it is refused again, and said again, and nobody who got it is sent a second one.
    await failed.getByTestId("retry-failed").click()
    await expect.poll(() => auditCount("mailing.retried", id), { timeout: 60_000 }).toBe(1)
    await expect(page.getByText("Sent to 2 people. 1 could not be sent.", { exact: true })).toBeVisible({ timeout: 90_000 })
    await expect.poll(async () => (await mailingRow(id)).status, { timeout: 30_000 }).toBe("sent")
    const after = await recipientRows(id)
    expect(after).toHaveLength(3)
    expect(after.filter((r) => r.status === "sent")).toHaveLength(2)
    expect(after.find((r) => r.email_key === "refuse.zz11@example.test")?.status).toBe("failed")
    // The two that went keep the ids they got the first time.
    for (const r of after.filter((x) => x.status === "sent")) {
      expect(r.provider_message_id).toBe(rows.find((b) => b.id === r.id)?.provider_message_id)
    }
  })

  /* ───────── 13. Paused, Continue, nobody twice ───────── */

  test("leaving a send half-way pauses it; Continue finishes it and nobody is emailed twice", async ({ page }) => {
    test.setTimeout(180_000)
    const subject = `${PREFIX} Bulk pause`
    const id = await draftForTag(page, TAG_BULK, subject, BULK_COUNT)

    // Slow each batch so there is time to leave after the first one.
    const unslow = await slowActions(page, 1_500)
    await sendNow(page, BULK_COUNT)
    await expect(page.getByText(new RegExp(`^Sending\\. [1-9][0-9,]* of ${BULK_COUNT}\\.$`))).toBeVisible({ timeout: 90_000 })
    await unslow()
    await page.goto(LIST_URL)

    // The list says it stopped half-way.
    await expect(
      page.getByRole("heading", { name: "Still sending", level: 2 }),
      "the whole send finished before the page was left; the batches were not slow enough"
    ).toBeVisible()
    const row = page.getByRole("listitem").filter({ hasText: subject })
    await expect(row.getByText(new RegExp(`^Paused, [0-9,]+ of ${BULK_COUNT} sent$`))).toBeVisible()
    await expect(row.getByRole("link", { name: "Continue", exact: true })).toBeVisible()
    expect((await mailingRow(id)).status).toBe("sending")
    expect(await recipientCount(id)).toBe(BULK_COUNT)

    // Open it, press Continue, and it finishes.
    await row.getByRole("link", { name: "Open", exact: true }).click()
    await expect(page.getByText(new RegExp(`^Paused\\. [0-9,]+ of ${BULK_COUNT} sent\\.$`))).toBeVisible()
    await page.getByTestId("continue-sending").click()
    await expect(page.getByText(`Sent to ${people(BULK_COUNT)}.`, { exact: true })).toBeVisible({ timeout: 120_000 })

    await expectSentOnce(id, subject)
  })

  /** Every address once, every row sent, a different id each, and one timeline entry per person. */
  async function expectSentOnce(id: string, subject: string) {
    await expect.poll(async () => (await mailingRow(id)).status, { timeout: 30_000 }).toBe("sent")
    const rows = await recipientRows(id)
    expect(rows).toHaveLength(BULK_COUNT)
    expectCaptured(rows)
    expect(rows.every((r) => r.status === "sent")).toBe(true)
    expect(new Set(rows.map((r) => r.email_key)).size).toBe(BULK_COUNT)
    expect(new Set(rows.map((r) => r.provider_message_id)).size).toBe(BULK_COUNT)
    expect((await mailingRow(id)).recipient_count).toBe(BULK_COUNT)
    const timelineSubject = `Group email: ${subject}`
    await expect.poll(async () => (await touchpointRows(timelineSubject)).length, { timeout: 60_000 }).toBe(BULK_COUNT)
    expect(new Set((await touchpointRows(timelineSubject)).map((t) => t.donor_id)).size).toBe(BULK_COUNT)
  }

  /* ───────── 14. Two senders at once ───────── */

  test("two pages sending the same email at once: both finish, nobody is emailed twice", async ({ page }) => {
    test.setTimeout(180_000)
    const subject = `${PREFIX} Bulk two senders`
    const id = await draftForTag(page, TAG_BULK, subject, BULK_COUNT)

    // Page one is slow on purpose, so page two can join while it is still sending.
    await slowActions(page, 2_500)
    await sendNow(page, BULK_COUNT)
    await expect.poll(async () => (await mailingRow(id)).status, { timeout: 90_000 }).toBe("sending")

    const second = await page.context().newPage()
    second.on("dialog", (dialog) => void dialog.accept().catch(() => undefined))
    try {
      await second.setViewportSize({ width: 1440, height: 900 })
      await second.goto(mailUrl(id))
      await expect(second.getByTestId("mailing-editor")).toBeVisible()
      await expect(
        second.getByTestId("continue-sending"),
        "page two opened after page one had finished, so the two never overlapped"
      ).toBeVisible()
      await second.getByTestId("continue-sending").click()

      await expect(second.getByText(`Sent to ${people(BULK_COUNT)}.`, { exact: true })).toBeVisible({ timeout: 120_000 })
      await expect(page.getByText(`Sent to ${people(BULK_COUNT)}.`, { exact: true })).toBeVisible({ timeout: 120_000 })
    } finally {
      await second.close()
    }

    await expectSentOnce(id, subject)
    // The email was finished once, so its "sent" line was written once.
    expect(await auditCount("mailing.queued", id)).toBe(1)
    expect(await auditCount("mailing.sent", id)).toBe(1)
  })

  /* ───────── 15. Stop ───────── */

  test("Stop sending asks once, then leaves what had gone and cancels the rest", async ({ page }) => {
    test.setTimeout(180_000)
    const subject = `${PREFIX} Bulk stop`
    const id = await draftForTag(page, TAG_BULK, subject, BULK_COUNT)

    await slowActions(page, 1_500)
    await sendNow(page, BULK_COUNT)
    await expect(page.getByText(new RegExp(`^Sending\\. [1-9][0-9,]* of ${BULK_COUNT}\\.$`))).toBeVisible({ timeout: 90_000 })
    await expect(page.getByText("Keep this page open until it finishes.")).toBeVisible()

    await page.getByTestId("stop-sending").click()
    await expect(page.getByRole("heading", { name: "Stop here?" })).toBeVisible()
    await expect(page.getByText(/have gone and cannot be called back\. The other [0-9,]+\s+will not be sent\./)).toBeVisible()
    await page.getByTestId("confirm-stop").click()
    await expect(page.getByText(new RegExp(`^Stopped after [0-9,]+ of ${BULK_COUNT}\\.$`))).toBeVisible({ timeout: 60_000 })

    // Settles to a mix of sent and cancelled; nothing is left waiting or half-handed-out.
    await expect
      .poll(async () => (await recipientRows(id)).filter((r) => r.status !== "sent" && r.status !== "cancelled").length, {
        timeout: 60_000,
      })
      .toBe(0)
    const rows = await recipientRows(id)
    const sent = rows.filter((r) => r.status === "sent").length
    const cancelled = rows.filter((r) => r.status === "cancelled").length
    expect(rows).toHaveLength(BULK_COUNT)
    expect(sent).toBeGreaterThanOrEqual(1)
    expect(cancelled).toBeGreaterThanOrEqual(1)
    expect(sent + cancelled).toBe(BULK_COUNT)
    expectCaptured(rows)
    expect(new Set(rows.filter((r) => r.status === "sent").map((r) => r.provider_message_id)).size).toBe(sent)
    expect((await mailingRow(id)).status).toBe("stopped")
    await expect.poll(() => auditCount("mailing.stopped", id)).toBe(1)

    // The list says how far it got.
    await openList(page)
    const entry = page.getByTestId("mailing-sent").getByRole("link", { name: new RegExp(escapeRegExp(subject)) })
    await expect(entry).toContainText(`Stopped after ${sent.toLocaleString("en-US")} of ${BULK_COUNT}`)
    await entry.click()
    await expect(page.getByTestId("sent-line")).toHaveText(`Stopped after ${sent.toLocaleString("en-US")} of ${BULK_COUNT}.`)
    await expect(page.getByTestId("sent-people").getByText("Left out when stopped").first()).toBeVisible()
  })

  /* ───────── 16. A member cannot send ───────── */

  test("a member can write and send a test, but not send: an owner or admin does that", async ({ page }) => {
    test.setTimeout(120_000)
    const id = await insertDraft({ subject: `${PREFIX} Member view`, tagId: tagIds.board, createdBy: ownerId, withButton: true })
    await setRole("member")
    try {
      await openList(page)
      await expect(page.getByTestId("write-mailing")).toBeVisible()
      await expect(page.getByTestId("sending-details")).toHaveCount(0)

      await openDraft(page, id)
      await expect(
        page.getByText("An owner or admin sends group emails. Ask one of them to open this draft and send it.", { exact: true })
      ).toBeVisible()
      await expect(page.getByTestId("send-button")).toHaveCount(0)
      await expect(page.getByTestId("send-hold")).toHaveCount(0)

      // A test still works.
      await page.getByTestId("send-test").click()
      await expect(page.getByText(`Test sent to ${ownerEmail}.`, { exact: true })).toBeVisible()
      expect(await recipientCount(id)).toBe(0)
      expect((await mailingRow(id)).status).toBe("draft")
    } finally {
      await setRole(priorRole)
    }
  })

  /* ───────── 17. A second organisation ───────── */

  test("another organisation's emails, pictures and opt-outs never reach this one", async ({ page, playwright, browser }) => {
    test.setTimeout(150_000)
    // Its draft and its sent email are not found, whoever knows their ids.
    for (const id of [other.draftId, other.sentId]) {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(mailUrl(id))
      await expect(page.getByText("We couldn't find this email.", { exact: true })).toBeVisible()
      await expect(page.getByRole("link", { name: "All mailings" })).toBeVisible()
      await expect(page.getByText(OTHER.draft)).toHaveCount(0)
      await expect(page.getByText(OTHER.sent)).toHaveCount(0)
    }

    // The list shows only this organisation's.
    await openList(page)
    await expect(page.getByTestId("mailing-sent")).toBeVisible()
    await expect(page.getByText("Elsewhere")).toHaveCount(0)
    await expect(page.getByTestId("mailings-v2")).not.toContainText(OTHER.sender)

    // A picture goes into this organisation's folder, whatever else is sent with it.
    const png = makePng(4)
    const upload = await page.request.post("/api/mailings/image", {
      headers: { origin: BASE_URL },
      multipart: { file: { name: "elsewhere.png", mimeType: "image/png", buffer: png } },
    })
    expect(upload.status()).toBe(200)
    const { url } = (await upload.json()) as { url: string }
    expect(url).toContain(`/${BUCKET}/${orgId}/`)
    expect(url).not.toContain(other.id)

    // One of its people has an address this organisation also holds; its opt-out is its own.
    const mariaKey = "zz11.maria@example.test"
    const insert = await admin.from("mailing_opt_outs").insert({ org_id: other.id, email_key: mariaKey, reason: "unsubscribed" })
    dbError("mailing_opt_outs", insert.error)
    const id = await draftForTag(page, TAG_BOARD, `${PREFIX} Scoping check`, expectedAudience(BOARD).count)
    await expectCount(page, expectedAudience(BOARD)) // Maria is still counted, and nobody "has unsubscribed"
    await expect(audienceRegion(page)).not.toContainText("unsubscribed")
    expect((await optOutRows(orgId, mariaKey)).length).toBe(0)
    expect(await recipientCount(id)).toBe(0)

    // Its unsubscribe link names it, and writes an opt-out for it and nobody else.
    const ctx = await playwright.request.newContext({ baseURL: BASE_URL, storageState: EMPTY_STATE })
    try {
      const out = await signedOut(browser)
      try {
        const anon = await out.newPage()
        await anon.goto(`/unsubscribe/${other.recipientToken}`)
        await expect(anon.getByRole("heading", { name: `Stop group emails from ${OTHER.sender}?` })).toBeVisible()
        await expect(anon.locator("body")).not.toContainText(SENDER_NAME)
      } finally {
        await out.close()
      }
      const res = await ctx.post(`/api/mailings/unsubscribe?t=${other.recipientToken}`, { form: { "List-Unsubscribe": "One-Click" } })
      expect(res.status()).toBe(200)
      await expect.poll(async () => (await optOutRows(other.id, OTHER.recipientEmail)).length).toBe(1)
      expect((await optOutRows(orgId, OTHER.recipientEmail)).length).toBe(0)
    } finally {
      await ctx.dispose()
      await deleteOptOut(other.id, mariaKey)
    }
  })

  /* ───────── 17b. The free trial's allowance ───────── */

  /** The count and its sentences in the middle of the window, for the picture. */
  async function showCount(page: Page) {
    await audienceRegion(page).evaluate((el) => el.scrollIntoView({ block: "center" }))
  }

  test("on the free trial a group email goes to 50 people at most and 100 a month, and the words say what is left", async ({ page }) => {
    test.setTimeout(180_000)
    // The plan as the app reads it (`getOrgSubscription`): only "trial" is held to the allowance.
    const before = await admin.from("subscriptions").select(SUBSCRIPTION_COLUMNS).eq("org_id", orgId).single()
    dbError("subscriptions", before.error)
    const prior = before.data as Record<string, unknown>
    expect(prior.plan_id).not.toBe("trial") // the suite above sent 250 at once on a paid plan
    savedSubscription = prior
    // Sending details, so that only the allowance can stop a send (this test can also run on its own).
    const sender = await admin.from("mailing_sender_settings").select("slug").eq("org_id", orgId).maybeSingle()
    dbError("mailing_sender_settings", sender.error)
    if (!sender.data) {
      const made = await admin.from("mailing_sender_settings").insert({
        org_id: orgId,
        sender_name: SENDER_NAME,
        postal_address: SENDER_ADDRESS,
        slug: "zz11-sender-name-trial",
      })
      dbError("mailing_sender_settings", made.error)
    }
    try {
      const trialEnds = new Date(Date.now() + 10 * 86_400_000).toISOString()
      const set = await admin
        .from("subscriptions")
        .update({ plan_id: "trial", trial_tier: null, status: "trialing", trial_ends_at: trialEnds })
        .eq("org_id", orgId)
      dbError("subscriptions", set.error)

      // Over the per-email limit: 250 people.
      const bulk = await insertDraft({ subject: `${PREFIX} Trial bulk`, tagId: tagIds.bulk, createdBy: ownerId })
      await openDraft(page, bulk)
      await expectCount(page, { count: BULK_COUNT, leftOut: ZERO_LEFT_OUT })
      const tooMany = capSentence({ count: BULK_COUNT, limits: TRIAL_LIMITS }) ?? ""
      expect(tooMany).toContain("Choose a plan to lift the limit.")
      await expect(audienceRegion(page).getByText(tooMany, { exact: true })).toBeVisible()
      await expect(page.getByTestId("send-problems").getByText(tooMany, { exact: true })).toBeVisible()
      await expect(page.getByTestId("send-button")).toBeDisabled()
      await expect(audienceRegion(page)).not.toContainText("group emails left this month")
      const choose = audienceRegion(page).getByRole("link", { name: "Choose a plan" })
      await expect(choose).toHaveAttribute("href", "/settings?tab=billing")
      await showCount(page)
      await reviewShot(page, "mailings-trial-per-email-1440-light")

      // Under the per-email limit: the board. Fill the month to 97 with sent rows of a stand-in email.
      const board = expectedAudience(BOARD)
      const used = Number((await admin.rpc("mailing_org_volume", { p_org_id: orgId, p_since: monthStartUtc(new Date()) })).data) || 0
      const filler = Math.max(0, 97 - used)
      if (filler > 0) {
        const now = new Date().toISOString()
        const made = await admin
          .from("mailings")
          .insert({
            org_id: orgId,
            status: "sent",
            subject: `${PREFIX} Trial month filler`,
            look: "branded",
            from_style: "org",
            blocks: [{ id: randomUUID(), type: "text", text: `${PREFIX} Filler.` }],
            audience: { group: null, excludedDonorIds: [], extraEmails: [] },
            audience_label: "Filler",
            left_out: ZERO_LEFT_OUT,
            from_name: SENDER_NAME,
            from_email: `${slug || "zz11"}@${MAIL_DOMAIN}`,
            reply_to: ownerEmail,
            org_snapshot: { name: SENDER_NAME, logoUrl: null, postalAddress: SENDER_ADDRESS },
            recipient_count: filler,
            queued_at: now,
            finished_at: now,
          })
          .select("id")
          .single()
        if (made.error || !made.data) throw new Error(`mailings: ${made.error?.message}`)
        const fillerId = (made.data as { id: string }).id
        createdMailings.add(fillerId)
        const rows = Array.from({ length: filler }, (_, i) => ({
          mailing_id: fillerId,
          org_id: orgId,
          email: `zz11.filler.${i}@example.test`,
          email_key: `zz11.filler.${i}@example.test`,
          status: "sent",
          sent_at: now,
          provider_message_id: `captured:${PREFIX}-filler-${i}`,
          unsubscribe_token: randomBytes(32).toString("base64url"),
        }))
        const inserted = await admin.from("mailing_recipients").insert(rows)
        dbError("mailing_recipients", inserted.error)
      }
      const usedNow = used + filler
      const month = monthSentence(usedNow, board.count, TRIAL_LIMITS)
      if (!month) throw new Error(`expected the board (${board.count}) not to fit in ${100 - usedNow}`)
      const small = await insertDraft({ subject: `${PREFIX} Trial board`, tagId: tagIds.board, createdBy: ownerId })
      await openDraft(page, small)
      await expectCount(page, board)
      await expect(audienceRegion(page).getByText(month, { exact: true })).toBeVisible()
      await expect(page.getByTestId("send-button")).toBeDisabled()
      await expect(audienceRegion(page).getByRole("link", { name: "Choose a plan" })).toBeVisible()
      await showCount(page)
      await reviewShot(page, "mailings-trial-month-1440-light")

      // The same in dark.
      await page.addInitScript(() => {
        try {
          window.localStorage.setItem("theme", "dark")
        } catch {}
      })
      await page.emulateMedia({ colorScheme: "dark" })
      await openDraft(page, small)
      await expect(audienceRegion(page).getByText(month, { exact: true })).toBeVisible()
      await showCount(page)
      await reviewShot(page, "mailings-trial-month-1440-dark")
      await openDraft(page, bulk)
      await expect(audienceRegion(page).getByText(tooMany, { exact: true })).toBeVisible()
      await showCount(page)
      await reviewShot(page, "mailings-trial-per-email-1440-dark")

      // With room left, the quiet line says what the trial allows and what is left.
      const fillerIds = [...createdMailings]
      const cleared = await admin
        .from("mailings")
        .delete()
        .eq("org_id", orgId)
        .eq("subject", `${PREFIX} Trial month filler`)
        .in("id", fillerIds)
      dbError("mailings", cleared.error)
      const allowance = trialAllowanceSentence(used, TRIAL_LIMITS)
      if (used + board.count <= TRIAL_LIMITS.perMonth && allowance) {
        await page.emulateMedia({ colorScheme: "light" })
        await page.addInitScript(() => {
          try {
            window.localStorage.setItem("theme", "light")
          } catch {}
        })
        await openDraft(page, small)
        await expectCount(page, board)
        await expect(page.getByTestId("mailing-trial-allowance")).toHaveText(allowance)
        await expect(page.getByTestId("send-button")).toBeEnabled()
        await showCount(page)
      await reviewShot(page, "mailings-trial-allowance-1440-light")
      }
    } finally {
      await restoreSubscription()
    }

    // Back on the paid plan: no allowance line and the 250 fit again.
    const bulkAgain = await insertDraft({ subject: `${PREFIX} Trial bulk again`, tagId: tagIds.bulk, createdBy: ownerId })
    await openDraft(page, bulkAgain)
    await expectCount(page, { count: BULK_COUNT, leftOut: ZERO_LEFT_OUT })
    await expect(page.getByTestId("mailing-trial-allowance")).toHaveCount(0)
    await expect(audienceRegion(page).getByRole("link", { name: "Choose a plan" })).toHaveCount(0)
  })

  /* ───────── 17c. Sends started at the same instant ───────── */

  test("five sends started at once cannot go over the month together: the database lets through only what fits", async () => {
    test.setTimeout(120_000)
    const since = monthStartUtc(new Date())
    const volume = async () =>
      Number((await admin.rpc("mailing_org_volume", { p_org_id: orgId, p_since: since })).data) || 0
    const before = await volume()
    // Room for exactly 100 more this month, whatever earlier tests sent.
    const perMonth = before + 100

    const drafts: Array<{ id: string; updatedAt: string }> = []
    for (let i = 0; i < 5; i++) {
      const id = await insertDraft({ subject: `${PREFIX} Race ${i}`, createdBy: ownerId })
      const row = await admin.from("mailings").select("updated_at").eq("id", id).eq("org_id", orgId).single()
      dbError("mailings", row.error)
      drafts.push({ id, updatedAt: (row.data as { updated_at: string }).updated_at })
    }
    const people = (i: number) =>
      Array.from({ length: 40 }, (_, j) => ({
        email: `zz11.race.${i}.${j}@example.test`,
        name: "",
        first_name: null,
        donor_ids: [],
        token: randomBytes(32).toString("base64url"),
      }))

    const answers = await Promise.all(
      drafts.map((d, i) =>
        admin.rpc("queue_mailing_within", {
          p_mailing_id: d.id,
          p_org_id: orgId,
          p_user_id: ownerId,
          p_frozen: { left_out: ZERO_LEFT_OUT },
          p_recipients: people(i),
          p_expected_updated_at: d.updatedAt,
          p_per_email: 50,
          p_per_month: perMonth,
        })
      )
    )
    for (const a of answers) dbError("queue_mailing_within", a.error)
    const codes = answers.map((a) => Number(a.data)).sort((x, y) => y - x)
    // 40 + 40 fit in 100; a third would make 120.
    expect(codes).toEqual([40, 40, -3, -3, -3])
    expect(await volume()).toBe(before + 80)

    // The refused ones are still drafts with nobody on them.
    for (const [i, a] of answers.entries()) {
      if (Number(a.data) !== -3) continue
      const row = await mailingRow(drafts[i].id)
      expect(row.status).toBe("draft")
      expect(await recipientCount(drafts[i].id)).toBe(0)
    }

    // Nothing goes out (sending runs only from an open page): delete the two that were queued.
    for (const [i, a] of answers.entries()) {
      if (Number(a.data) !== 40) continue
      const { error } = await admin.from("mailings").delete().eq("id", drafts[i].id).eq("org_id", orgId)
      dbError("mailings", error)
      createdMailings.delete(drafts[i].id)
    }
    expect(await volume()).toBe(before)
  })

  /* ───────── 18. Pictures ───────── */

  test("a picture is uploaded into the organisation's folder and shows in the preview; other files are refused", async ({ page }) => {
    test.setTimeout(120_000)
    await startDraft(page)
    await fillContent(page, `${PREFIX} Picture check`, `${PREFIX} Text beside a picture.`)

    await page.getByTestId("add-block").click()
    await page.getByRole("menuitem", { name: "Picture", exact: true }).click()
    const block = page.getByTestId("block").last()
    await expect(block).toHaveAttribute("data-block-type", "image")
    const input = block.locator('input[type="file"]')

    // A file that is not a picture is refused with the words the block shows.
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a picture") })
    await expect(block.getByText("Choose a PNG, JPEG, WebP or GIF picture.", { exact: true })).toBeVisible()
    // One that says it is a picture and is not.
    await input.setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a picture either") })
    await expect(block.getByText("That file could not be read as a picture.", { exact: true })).toBeVisible()

    // A real one.
    await input.setInputFiles({ name: "pixel.png", mimeType: "image/png", buffer: makePng(4) })
    await expect(block.getByRole("button", { name: /Replace/ })).toBeVisible({ timeout: 30_000 })
    const alt = `${PREFIX} A small blue square`
    await block.getByLabel("Description, for people who cannot see the picture").fill(alt)

    const base = `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "")}/storage/v1/object/public/${BUCKET}/${orgId}/`
    const html = await previewHtml(page, `alt="${alt}"`)
    const match = new RegExp(`<img src="([^"]+)" alt="${escapeRegExp(alt)}"`).exec(html)
    expect(match, "the preview has no <img> with the description as its alt text").not.toBeNull()
    const src = match?.[1] ?? ""
    expect(src.startsWith(base)).toBe(true)
    expect(src).toMatch(/\/[a-f0-9]{32}\.png$/)
    expect(html).toContain("<img")

    await waitSaved(page)
    const id = new URL(page.url()).pathname.split("/").pop() ?? ""
    const stored = (await mailingRow(id)).blocks.find((b) => b.type === "image")
    expect(stored).toMatchObject({ url: src, alt })

    // The server's own checks: the kind is read from the bytes, and there is a size limit.
    const disguised = await page.request.post("/api/mailings/image", {
      headers: { origin: BASE_URL },
      multipart: { file: { name: "fake.png", mimeType: "image/png", buffer: Buffer.from("plain text pretending") } },
    })
    expect(disguised.status()).toBe(415)
    expect(await disguised.json()).toEqual({ error: "Use a PNG, JPEG, WebP or GIF picture." })
    const huge = await page.request.post("/api/mailings/image", {
      headers: { origin: BASE_URL },
      multipart: { file: { name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(2 * 1024 * 1024 + 1) } },
    })
    expect(huge.status()).toBe(413)
    expect(await huge.json()).toEqual({ error: "That picture is larger than 2 MB." })
  })

  /* ───────── 19. Review screenshots ───────── */

  for (const scheme of ["light", "dark"] as const) {
    test.describe(`review screenshots, ${scheme}`, () => {
      test.use({ colorScheme: scheme })

      test.beforeEach(async ({ page }) => {
        await page.addInitScript((value) => {
          try {
            window.localStorage.setItem("theme", value)
          } catch {}
        }, scheme)
      })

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

      async function expectNoSidewaysScroll(page: Page, label: string) {
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
            message: `sideways scroll, ${label}`,
          })
          .toBeLessThanOrEqual(0)
      }

      /** Windows fade in: wait for that to finish before a screenshot. */
      async function settled(box: Locator) {
        await box.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))))
      }

      test(`list, editor, people, confirm, progress, sent and unsubscribe pages, ${scheme}`, async ({ page, browser }) => {
        test.setTimeout(300_000)

        // The list, with drafts and sent emails.
        await insertDraft({ subject: `${PREFIX} Review draft ${scheme}`, tagId: tagIds.board, createdBy: ownerId, withButton: true })
        await openList(page)
        await expect(page.getByTestId("mailing-drafts")).toBeVisible()
        await expect(page.getByTestId("mailing-sent")).toBeVisible()
        await page.waitForLoadState("networkidle")
        await growToContent(page, 1440)
        await expectNoSidewaysScroll(page, `list ${scheme}`)
        await reviewShot(page, `mailings-list-1440-${scheme}`, true)
        await page.setViewportSize({ width: 375, height: 900 })
        await growToContent(page, 375)
        await expectNoSidewaysScroll(page, `list 375px ${scheme}`)
        await reviewShot(page, `mailings-list-375-${scheme}`, true)

        // The draft editor with its preview, at four widths.
        const review = await insertDraft({
          subject: `${PREFIX} Review editor ${scheme}`,
          tagId: tagIds.board,
          createdBy: ownerId,
          withButton: true,
        })
        for (const width of [1440, 1024, 768, 375]) {
          await openDraft(page, review, width)
          await expectCount(page, expectedAudience(BOARD))
          await previewHtml(page, "Unsubscribe")
          await page.waitForLoadState("networkidle")
          await growToContent(page, width)
          // The frame has drawn the email, not only been handed it.
          await expect(page.frameLocator('iframe[title="Preview of the email"]').getByText("Unsubscribe")).toBeVisible()
          await expectNoSidewaysScroll(page, `editor ${width}px ${scheme}`)
          await reviewShot(page, `mailings-editor-${width}-${scheme}`, true)
        }

        // The people sheet.
        await openDraft(page, review)
        await expectCount(page, expectedAudience(BOARD))
        await page.getByTestId("see-who").click()
        const sheet = page.getByTestId("audience-people")
        await expect(sheet).toBeVisible()
        await expect(sheet.getByRole("checkbox")).toHaveCount(5)
        await settled(sheet)
        await reviewShot(page, `mailings-people-1440-${scheme}`)
        await page.keyboard.press("Escape")
        await expect(sheet).toBeHidden()

        // The confirm window, then the progress of a long send, which is stopped (it is only a picture).
        const bulk = await insertDraft({
          subject: `${PREFIX} Review progress ${scheme}`,
          tagId: tagIds.bulk,
          createdBy: ownerId,
          withButton: true,
        })
        await openDraft(page, bulk)
        await expectCount(page, { count: BULK_COUNT, leftOut: ZERO_LEFT_OUT })
        const dialog = await openConfirm(page, BULK_COUNT)
        await settled(dialog)
        await reviewShot(page, `mailings-confirm-1440-${scheme}`)
        const unslow = await slowActions(page, 1_500)
        await dialog.getByTestId("send-now").click()
        await expect(page.getByTestId("send-hold")).toContainText("Sending in")
        await expect(dialog).toBeHidden()
        await reviewShot(page, `mailings-hold-1440-${scheme}`)
        await expect(page.getByText(new RegExp(`^Sending\\. [1-9][0-9,]* of ${BULK_COUNT}\\.$`))).toBeVisible({ timeout: 90_000 })
        await reviewShot(page, `mailings-progress-1440-${scheme}`)
        await page.getByTestId("stop-sending").click()
        const stop = page.getByRole("dialog", { name: "Stop here?" })
        await expect(stop).toBeVisible()
        await settled(stop)
        await reviewShot(page, `mailings-stop-1440-${scheme}`)
        await page.getByTestId("confirm-stop").click()
        await expect(page.getByText(new RegExp(`^Stopped after [0-9,]+ of ${BULK_COUNT}\\.$`))).toBeVisible({ timeout: 60_000 })
        await unslow()

        // A sent email.
        await openDraft(page, mail1Id)
        await expect(page.getByTestId("sent-people").getByRole("listitem")).toHaveCount(5)
        await previewHtml(page, "Unsubscribe")
        await page.waitForLoadState("networkidle")
        await growToContent(page, 1440)
        await reviewShot(page, `mailings-sent-1440-${scheme}`, true)

        // The public unsubscribe page, signed out, in this scheme.
        const token = await tokenFor(mail1Id, "zz11.maria@example.test")
        const ctx = await signedOut(browser, scheme)
        try {
          const out = await ctx.newPage()
          await out.setViewportSize({ width: 1440, height: 900 })
          await out.goto(`/unsubscribe/${token}`)
          await expect(out.getByRole("heading", { name: `Stop group emails from ${SENDER_NAME}?` })).toBeVisible()
          await reviewShot(out, `mailings-unsubscribe-1440-${scheme}`)
        } finally {
          await ctx.close()
        }
      })
    })
  }
})
