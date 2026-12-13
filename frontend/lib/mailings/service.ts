import { createHash, randomBytes, randomInt } from "node:crypto"

import { loadTagMembers } from "@/lib/donors-list/service"
import { UNNAMED_DONOR } from "@/lib/home/derive"
import { fiscalYearWindow, isOpenStatus } from "@/lib/major-gifts/asks"
import { loadAsks, loadFiscalStartMonth, loadPeople, loadRules } from "@/lib/major-gifts/service"
import { loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { filtersArraySchema, type ValidatedFilterRow } from "@/lib/reports/filter-schema"
import { MAX_ROWS, runFilterQuery } from "@/lib/reports/run-filter-query"
import type { createAdminClient } from "@/lib/supabase/admin"
import type { SubscriptionPlan } from "@/types/database"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"

import type { MailingLimits } from "./caps"
import { isToken } from "./links"
import { slugify } from "./sender"
import type {
  AudienceGroup,
  Candidate,
  LeftOut,
  MailingContent,
  MailingStatus,
  OptOutReason,
  PickOption,
  Recipient,
  RecipientCounts,
  RecipientRow,
  RecipientStatus,
  SenderSettings,
} from "./types"
import { MAILING_STATUSES, OPT_OUT_REASONS, RECIPIENT_STATUSES, ZERO_COUNTS } from "./types"

/**
 * Every database read and write for Experience v2 Mailings ("Email a group").
 * Server-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS (and the mailing tables have no policies at all), so
 * every query here filters by that organisation:
 *   `mailing_sender_settings`, `mailings`, `mailing_recipients`,
 *   `mailing_opt_outs`, `donors`, `donations` by `org_id`;
 *   `organizations` by `id`;
 *   `tags`, `organization_members`, `saved_reports` by `organization_id`
 *   (saved reports also by the Reports list's visibility rule for the viewer);
 *   `report_shares` by the viewer's `user_id` and then only for reports
 *   already confined to the organisation;
 *   `donor_tags` through `loadTagMembers` (by the donor's `org_id`).
 * The five database functions (`claim_mailing_batch`, `queue_mailing`,
 * `mark_mailing_batch`, `mailing_recipient_counts`, `mailing_org_volume`)
 * take the organisation as `p_org_id` and filter by it inside. A mailing id
 * is always matched together with the organisation.
 *
 * The ONE read not scoped by a session organisation is `findByToken`, used by
 * the public unsubscribe route and page: the 43-character random token is the
 * credential, and it returns only the organisation, email and address key.
 *
 * Lists that are counted or sent to are read whole with `fetchAllRows` /
 * `fetchAllByIds`. Every function throws on a database error rather than
 * returning a partial result; a missing table or function throws
 * `MailingsNotSetUp`. Who may do what is the caller's check
 * (app/actions/mailings.ts).
 */

type Admin = ReturnType<typeof createAdminClient>

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

type DbError = { message: string; code?: string | null; details?: string | null }

/** Ids per `.in()` request or database-function call. */
const ID_CHUNK = 200

/** Mailings per `mailing_recipient_counts` call: 9 states each stays under PostgREST's 1000-row cap. */
const COUNTS_CHUNK = 100

const TABLE_MISSING = new Set(["42P01", "PGRST205"])
const FUNCTION_MISSING = new Set(["42883", "PGRST202"])
const UNIQUE_VIOLATION = "23505"

const IMAGE_BUCKET = "mailing-images"

export class MailingsNotSetUp extends Error {
  constructor(message = "Group email is not set up here yet.") {
    super(message)
    this.name = "MailingsNotSetUp"
  }
}

/** Throws `MailingsNotSetUp` for a missing table or function, else a plain Error. */
function fail(error: DbError): never {
  const code = error.code ?? ""
  if (TABLE_MISSING.has(code) || FUNCTION_MISSING.has(code)) throw new MailingsNotSetUp()
  throw new Error(error.message)
}

/** `fetchAllRows`, with a missing table turned into `MailingsNotSetUp`. */
async function readAll<T>(fetchPage: (from: number, to: number) => PageResult<T>): Promise<T[]> {
  let missing = false
  const rows = await fetchAllRows<T>((from, to) =>
    Promise.resolve(fetchPage(from, to)).then((r) => {
      const code = (r.error as DbError | null)?.code ?? ""
      if (r.error && (TABLE_MISSING.has(code) || FUNCTION_MISSING.has(code))) missing = true
      return r
    }),
  ).catch((e: unknown) => {
    if (missing) throw new MailingsNotSetUp()
    throw e
  })
  return rows
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

const nameOf = (displayName: string | null | undefined): string => displayName?.trim() || UNNAMED_DONOR

const isMailingStatus = (v: unknown): v is MailingStatus =>
  typeof v === "string" && (MAILING_STATUSES as readonly string[]).includes(v)
const isRecipientStatus = (v: unknown): v is RecipientStatus =>
  typeof v === "string" && (RECIPIENT_STATUSES as readonly string[]).includes(v)
const isOptOutReason = (v: unknown): v is OptOutReason =>
  typeof v === "string" && (OPT_OUT_REASONS as readonly string[]).includes(v)

// ── Organisation and sending details ────────────────────────────────────────

export async function loadOrg(admin: Admin, orgId: string): Promise<{ name: string; logoUrl: string | null }> {
  const { data, error } = await admin.from("organizations").select("name, logo_url").eq("id", orgId).maybeSingle()
  if (error) throw new Error(error.message)
  const row = data as { name: string | null; logo_url: string | null } | null
  return { name: row?.name?.trim() || "Your organisation", logoUrl: row?.logo_url?.trim() || null }
}

type SenderRow = {
  sender_name: string
  postal_address: string
  giving_url: string | null
  slug: string
  own_domain: string | null
  own_domain_verified_at: string | null
}

const SENDER_COLUMNS = "sender_name, postal_address, giving_url, slug, own_domain, own_domain_verified_at"

function toSender(r: SenderRow): SenderSettings {
  return {
    senderName: r.sender_name,
    postalAddress: r.postal_address,
    givingUrl: r.giving_url,
    slug: r.slug,
    ownDomain: r.own_domain && r.own_domain_verified_at ? r.own_domain : null,
  }
}

export async function loadSenderSettings(admin: Admin, orgId: string): Promise<SenderSettings | null> {
  const { data, error } = await admin.from("mailing_sender_settings").select(SENDER_COLUMNS).eq("org_id", orgId).maybeSingle()
  if (error) fail(error)
  return data ? toSender(data as SenderRow) : null
}

function slugWithSuffix(base: string): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
  let suffix = ""
  for (let i = 0; i < 4; i++) suffix += alphabet[randomInt(alphabet.length)]
  const head = base.slice(0, 35).replace(/-+$/g, "") || "org"
  return `${head}-${suffix}`
}

/**
 * Creates or updates the organisation's sending details. The slug (its
 * Vantage mail address) is made once from the first sender name and never
 * changed afterwards, so the address donors reply to stays stable.
 */
export async function saveSenderSettings(
  admin: Admin,
  orgId: string,
  userId: string,
  input: { senderName: string; postalAddress: string; givingUrl: string | null },
): Promise<SenderSettings> {
  const fields = {
    sender_name: input.senderName,
    postal_address: input.postalAddress,
    giving_url: input.givingUrl,
    updated_by: userId,
    updated_at: new Date().toISOString(),
  }

  const update = async (): Promise<SenderSettings | null> => {
    const { data, error } = await admin
      .from("mailing_sender_settings")
      .update(fields)
      .eq("org_id", orgId)
      .select(SENDER_COLUMNS)
      .maybeSingle()
    if (error) fail(error)
    return data ? toSender(data as SenderRow) : null
  }

  const existing = await update()
  if (existing) return existing

  const base = slugify(input.senderName)
  for (let attempt = 0; attempt < 6; attempt++) {
    const slug = attempt === 0 ? base : slugWithSuffix(base)
    const { data, error } = await admin
      .from("mailing_sender_settings")
      .insert({ org_id: orgId, slug, ...fields })
      .select(SENDER_COLUMNS)
      .single()
    if (!error && data) return toSender(data as SenderRow)
    if (!error) throw new Error("Sending details were not saved.")
    const e = error as DbError
    if (e.code !== UNIQUE_VIOLATION) fail(e)
    const text = `${e.message} ${e.details ?? ""}`
    if (/slug/i.test(text)) continue
    // Another request created this organisation's row first: update it instead.
    const raced = await update()
    if (raced) return raced
    fail(e)
  }
  throw new Error("Could not find a free mail address for this organisation.")
}

// ── Mailings ────────────────────────────────────────────────────────────────

export interface MailingRow {
  id: string
  status: MailingStatus
  subject: string
  look: string
  fromStyle: string
  blocks: unknown
  audience: unknown
  audienceLabel: string
  leftOut: LeftOut | null
  fromName: string | null
  fromEmail: string | null
  replyTo: string | null
  orgSnapshot: { name: string; logoUrl: string | null; postalAddress: string } | null
  recipientCount: number
  createdBy: string | null
  sentBy: string | null
  createdAt: string
  updatedAt: string
  queuedAt: string | null
  finishedAt: string | null
}

const MAILING_COLUMNS =
  "id, status, subject, look, from_style, blocks, audience, audience_label, left_out, from_name, from_email, reply_to, org_snapshot, recipient_count, created_by, sent_by, created_at, updated_at, queued_at, finished_at"

type MailingDbRow = {
  id: string
  status: string
  subject: string
  look: string
  from_style: string
  blocks: unknown
  audience: unknown
  audience_label: string
  left_out: unknown
  from_name: string | null
  from_email: string | null
  reply_to: string | null
  org_snapshot: unknown
  recipient_count: number
  created_by: string | null
  sent_by: string | null
  created_at: string
  updated_at: string
  queued_at: string | null
  finished_at: string | null
}

function toLeftOut(raw: unknown): LeftOut | null {
  if (raw === null || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  const n = (k: string) => (typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : 0)
  return {
    noEmail: n("noEmail"),
    invalidEmail: n("invalidEmail"),
    optedOut: n("optedOut"),
    excluded: n("excluded"),
    sharedAddress: n("sharedAddress"),
    extraInvalid: n("extraInvalid"),
  }
}

function toSnapshot(raw: unknown): MailingRow["orgSnapshot"] {
  if (raw === null || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (typeof r.name !== "string" || typeof r.postalAddress !== "string") return null
  return { name: r.name, logoUrl: typeof r.logoUrl === "string" && r.logoUrl ? r.logoUrl : null, postalAddress: r.postalAddress }
}

function toMailing(r: MailingDbRow): MailingRow {
  if (!isMailingStatus(r.status)) throw new Error(`Unknown mailing status: ${String(r.status)}`)
  return {
    id: r.id,
    status: r.status,
    subject: r.subject,
    look: r.look,
    fromStyle: r.from_style,
    blocks: r.blocks,
    audience: r.audience,
    audienceLabel: r.audience_label,
    leftOut: toLeftOut(r.left_out),
    fromName: r.from_name,
    fromEmail: r.from_email,
    replyTo: r.reply_to,
    orgSnapshot: toSnapshot(r.org_snapshot),
    recipientCount: r.recipient_count,
    createdBy: r.created_by,
    sentBy: r.sent_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    queuedAt: r.queued_at,
    finishedAt: r.finished_at,
  }
}

/** The organisation's newest 200 mailings by last change. */
export async function listMailings(admin: Admin, orgId: string): Promise<MailingRow[]> {
  const { data, error } = await admin
    .from("mailings")
    .select(MAILING_COLUMNS)
    .eq("org_id", orgId)
    .order("updated_at", { ascending: false })
    .order("id")
    .limit(200)
  if (error) fail(error)
  return ((data ?? []) as MailingDbRow[]).map(toMailing)
}

/** One mailing, by id AND organisation; null when it is not this organisation's. */
export async function loadMailing(admin: Admin, orgId: string, id: string): Promise<MailingRow | null> {
  const { data, error } = await admin.from("mailings").select(MAILING_COLUMNS).eq("id", id).eq("org_id", orgId).maybeSingle()
  if (error) fail(error)
  return data ? toMailing(data as MailingDbRow) : null
}

export async function createDraft(admin: Admin, orgId: string, userId: string, from: MailingContent): Promise<string> {
  const { data, error } = await admin
    .from("mailings")
    .insert({
      org_id: orgId,
      status: "draft",
      subject: from.subject,
      look: from.look,
      from_style: from.fromStyle,
      blocks: from.blocks,
      audience: from.audience,
      created_by: userId,
    })
    .select("id")
    .single()
  if (error) fail(error)
  return (data as { id: string }).id
}

/** Saves a draft's content; null when it is not a draft of this organisation. */
export async function updateDraft(
  admin: Admin,
  orgId: string,
  id: string,
  content: MailingContent,
  audienceLabel: string,
): Promise<string | null> {
  const { data, error } = await admin
    .from("mailings")
    .update({
      subject: content.subject,
      look: content.look,
      from_style: content.fromStyle,
      blocks: content.blocks,
      audience: content.audience,
      audience_label: audienceLabel.slice(0, 300),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("org_id", orgId)
    .eq("status", "draft")
    .select("updated_at")
    .maybeSingle()
  if (error) fail(error)
  return data ? (data as { updated_at: string }).updated_at : null
}

/** Deletes a draft of this organisation; false when nothing matched. */
export async function deleteDraft(admin: Admin, orgId: string, id: string): Promise<boolean> {
  const { data, error } = await admin
    .from("mailings")
    .delete()
    .eq("id", id)
    .eq("org_id", orgId)
    .eq("status", "draft")
    .select("id")
  if (error) fail(error)
  return (data ?? []).length > 0
}

// ── Counts ──────────────────────────────────────────────────────────────────

export async function loadCounts(
  admin: Admin,
  orgId: string,
  ids: readonly string[],
): Promise<Record<string, RecipientCounts>> {
  const unique = [...new Set(ids)]
  const out: Record<string, RecipientCounts> = {}
  for (const id of unique) out[id] = { ...ZERO_COUNTS }
  for (const chunk of chunks(unique, COUNTS_CHUNK)) {
    const { data, error } = await admin.rpc("mailing_recipient_counts", { p_org_id: orgId, p_mailing_ids: chunk })
    if (error) fail(error)
    for (const row of (data ?? []) as Array<{ mailing_id: string; status: string; n: number | string }>) {
      const c = out[row.mailing_id]
      if (!c) continue
      const n = Number(row.n) || 0
      c.total += n
      switch (row.status) {
        case "queued":
          c.queued += n
          break
        case "sending":
          c.sending += n
          break
        case "sent":
        case "delivered":
        case "bounced":
        case "complained":
          c.sent += n
          break
        case "failed":
          c.failed += n
          break
        case "unconfirmed":
          c.unconfirmed += n
          break
        case "cancelled":
          c.cancelled += n
          break
      }
    }
  }
  return out
}

export async function loadCountsFor(admin: Admin, orgId: string, id: string): Promise<RecipientCounts> {
  return (await loadCounts(admin, orgId, [id]))[id] ?? { ...ZERO_COUNTS }
}

// ── Do-not-email list ───────────────────────────────────────────────────────

export async function loadOptOuts(admin: Admin, orgId: string): Promise<Set<string>> {
  const rows = await readAll<{ email_key: string }>(
    (from, to) =>
      admin
        .from("mailing_opt_outs")
        .select("email_key")
        .eq("org_id", orgId)
        .order("email_key")
        .range(from, to) as unknown as PageResult<{ email_key: string }>,
  )
  return new Set(rows.map((r) => r.email_key))
}

/** Adds an address to the list; does nothing when it is already there (any reason). */
export async function addOptOut(
  admin: Admin,
  input: { orgId: string; emailKey: string; reason: OptOutReason; mailingId: string | null },
): Promise<void> {
  const { error } = await admin.from("mailing_opt_outs").upsert(
    {
      org_id: input.orgId,
      email_key: input.emailKey.toLowerCase(),
      reason: input.reason,
      mailing_id: input.mailingId,
    },
    { onConflict: "org_id,email_key", ignoreDuplicates: true },
  )
  if (error) fail(error)
}

/** Removes a person's own unsubscribe. A bounce, complaint or manual entry is never cleared here. */
export async function removeOptOut(admin: Admin, orgId: string, emailKey: string): Promise<boolean> {
  const { data, error } = await admin
    .from("mailing_opt_outs")
    .delete()
    .eq("org_id", orgId)
    .eq("email_key", emailKey.toLowerCase())
    .eq("reason", "unsubscribed")
    .select("email_key")
  if (error) fail(error)
  return (data ?? []).length > 0
}

/** Why an address is on the list, or null when it is not. */
export async function optOutReason(admin: Admin, orgId: string, emailKey: string): Promise<OptOutReason | null> {
  const { data, error } = await admin
    .from("mailing_opt_outs")
    .select("reason")
    .eq("org_id", orgId)
    .eq("email_key", emailKey.toLowerCase())
    .maybeSingle()
  if (error) fail(error)
  const reason = (data as { reason?: unknown } | null)?.reason
  return isOptOutReason(reason) ? reason : null
}

// ── Who is in a group ───────────────────────────────────────────────────────

type DonorRow = { id: string; display_name: string | null; first_name: string | null; email: string | null }

const DONOR_COLUMNS = "id, display_name, first_name, email"

function toCandidate(r: DonorRow): Candidate {
  return {
    donorId: r.id,
    name: nameOf(r.display_name),
    firstName: r.first_name?.trim() || null,
    email: r.email?.trim() || null,
  }
}

async function donorsByIds(admin: Admin, orgId: string, ids: readonly string[]): Promise<Candidate[]> {
  if (ids.length === 0) return []
  const rows = await fetchAllByIds<DonorRow>(
    ids,
    (chunk, from, to) =>
      admin
        .from("donors")
        .select(DONOR_COLUMNS)
        .eq("org_id", orgId)
        .in("id", chunk)
        .order("id")
        .range(from, to) as unknown as PageResult<DonorRow>,
    ID_CHUNK,
  )
  return rows.map(toCandidate)
}

/** The calendar year before `today`'s, as inclusive "YYYY-MM-DD" bounds. */
function previousYear(today: string): { from: string; to: string } {
  const year = Number(today.slice(0, 4))
  if (!Number.isInteger(year)) throw new Error("Invalid date")
  const y = String(year - 1).padStart(4, "0")
  return { from: `${y}-01-01`, to: `${y}-12-31` }
}

/** A saved report visible to the viewer in the Reports list (app/api/reports/route.ts). */
type ReportRow = { id: string; title: string | null; filter_criteria: unknown; created_at: string }

async function reportIdsSharedWith(admin: Admin, userId: string): Promise<string[]> {
  const rows = await fetchAllRows<{ report_id: string }>(
    (from, to) =>
      admin
        .from("report_shares")
        .select("report_id")
        .eq("user_id", userId)
        .order("report_id")
        .range(from, to) as unknown as PageResult<{ report_id: string }>,
  )
  return rows.map((r) => r.report_id)
}

function visibleTo(row: { visibility?: string | null; created_by_user_id?: string | null; id: string }, viewerId: string, shared: Set<string>): boolean {
  return (
    row.visibility === "shared" ||
    row.created_by_user_id === viewerId ||
    row.created_by_user_id === null ||
    row.created_by_user_id === undefined ||
    shared.has(row.id)
  )
}

function reportFilters(filterCriteria: unknown): ValidatedFilterRow[] | null {
  if (filterCriteria === null || typeof filterCriteria !== "object") return null
  const raw = (filterCriteria as { filters?: unknown }).filters
  if (!Array.isArray(raw) || raw.length === 0) return null
  const parsed = filtersArraySchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** The report by id AND organisation AND the viewer's visibility; null otherwise. */
export async function loadVisibleReport(
  admin: Admin,
  orgId: string,
  viewerId: string,
  reportId: string,
): Promise<{ id: string; name: string; filters: ValidatedFilterRow[] | null } | null> {
  const { data, error } = await admin
    .from("saved_reports")
    .select("id, title, filter_criteria, created_at, visibility, created_by_user_id")
    .eq("id", reportId)
    .eq("organization_id", orgId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const row = data as ReportRow & { visibility: string | null; created_by_user_id: string | null }
  const shared = new Set(await reportIdsSharedWith(admin, viewerId))
  if (!visibleTo(row, viewerId, shared)) return null
  return { id: row.id, name: row.title?.trim() || "Untitled report", filters: reportFilters(row.filter_criteria) }
}

/** Visible saved reports whose filters can be run again, newest first, at most 200. */
export async function listRunnableReports(admin: Admin, orgId: string, viewerId: string): Promise<PickOption[]> {
  type Row = ReportRow & { visibility: string | null; created_by_user_id: string | null }
  const [rows, sharedIds] = await Promise.all([
    fetchAllRows<Row>(
      (from, to) =>
        admin
          .from("saved_reports")
          .select("id, title, filter_criteria, created_at, visibility, created_by_user_id")
          .eq("organization_id", orgId)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to) as unknown as PageResult<Row>,
    ),
    reportIdsSharedWith(admin, viewerId),
  ])
  const shared = new Set(sharedIds)
  const out: PickOption[] = []
  for (const r of rows) {
    if (out.length >= 200) break
    if (!visibleTo(r, viewerId, shared)) continue
    if (!reportFilters(r.filter_criteria)) continue
    out.push({ id: r.id, name: r.title?.trim() || "Untitled report" })
  }
  return out
}

/** Whether a user is a member of this organisation. */
export async function isOrgMember(admin: Admin, orgId: string, userId: string): Promise<boolean> {
  const { data, error } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .limit(1)
  if (error) throw new Error(error.message)
  return (data ?? []).length > 0
}

/** A tag's name, by id AND organisation; null when it is not this organisation's. */
export async function tagName(admin: Admin, orgId: string, tagId: string): Promise<string | null> {
  const { data, error } = await admin.from("tags").select("name").eq("id", tagId).eq("organization_id", orgId).maybeSingle()
  if (error) throw new Error(error.message)
  const name = (data as { name?: string | null } | null)?.name
  return data ? name?.trim() || "Untitled tag" : null
}

/** The organisation's tags, by name. */
export async function listTags(admin: Admin, orgId: string): Promise<PickOption[]> {
  const rows = await fetchAllRows<{ id: string; name: string | null }>(
    (from, to) =>
      admin
        .from("tags")
        .select("id, name")
        .eq("organization_id", orgId)
        .order("name")
        .order("id")
        .range(from, to) as unknown as PageResult<{ id: string; name: string | null }>,
  )
  return rows.map((r) => ({ id: r.id, name: r.name?.trim() || "Untitled tag" }))
}

export type CandidatesResult = Candidate[] | "not_found" | "report_too_large"

/**
 * The donors in a group, from this organisation only. People with no address
 * are returned too, so the screen can say how many were left out.
 */
export async function loadCandidates(
  admin: Admin,
  orgId: string,
  group: AudienceGroup,
  ctx: { today: string; timeZone: string; viewerId: string; meterOn: boolean },
): Promise<CandidatesResult> {
  switch (group.kind) {
    case "everyone": {
      const rows = await fetchAllRows<DonorRow>(
        (from, to) =>
          admin
            .from("donors")
            .select(DONOR_COLUMNS)
            .eq("org_id", orgId)
            .order("id")
            .range(from, to) as unknown as PageResult<DonorRow>,
      )
      return rows.map(toCandidate)
    }

    case "gave_between": {
      const gifts = await fetchAllRows<{ donor_id: string | null }>(
        (from, to) =>
          admin
            .from("donations")
            .select("donor_id")
            .eq("org_id", orgId)
            .gte("date", group.from)
            .lte("date", group.to)
            .not("donor_id", "is", null)
            .order("id")
            .range(from, to) as unknown as PageResult<{ donor_id: string | null }>,
      )
      const ids = [...new Set(gifts.map((g) => g.donor_id).filter((id): id is string => typeof id === "string"))]
      return donorsByIds(admin, orgId, ids)
    }

    case "tag": {
      const ids = await loadTagMembers(admin, orgId, group.tagId)
      if (ids === null) return "not_found"
      return donorsByIds(admin, orgId, ids)
    }

    case "owner": {
      if (!(await isOrgMember(admin, orgId, group.userId))) return "not_found"
      const rows = await fetchAllRows<DonorRow>(
        (from, to) =>
          admin
            .from("donors")
            .select(DONOR_COLUMNS)
            .eq("org_id", orgId)
            .eq("assigned_to", group.userId)
            .order("id")
            .range(from, to) as unknown as PageResult<DonorRow>,
      )
      return rows.map(toCandidate)
    }

    case "gave_last_year_not_this": {
      // Same rule as `gaveLastYearNotThis` (audience.ts): the last gift falls in the previous calendar year.
      const { from: start, to: end } = previousYear(ctx.today)
      const rows = await fetchAllRows<DonorRow>(
        (from, to) =>
          admin
            .from("donors")
            .select(DONOR_COLUMNS)
            .eq("org_id", orgId)
            .gte("last_donation_date", start)
            .lte("last_donation_date", end)
            .order("id")
            .range(from, to) as unknown as PageResult<DonorRow>,
      )
      return rows.map(toCandidate)
    }

    case "major_gifts": {
      const [rules, kinds, fiscalStart] = await Promise.all([
        loadRules(admin, orgId),
        loadTouchpointKinds(admin, orgId),
        loadFiscalStartMonth(admin, orgId),
      ])
      // As the Major gifts page: a donor with an open ask is on the list ("working").
      const asks = await loadAsks(admin, orgId, {
        fiscalYear: fiscalYearWindow(ctx.today, fiscalStart),
        timeZone: ctx.timeZone,
      })
      const openAskByDonor: Record<string, string> = {}
      for (const a of asks) if (isOpenStatus(a.status) && !(a.donorId in openAskByDonor)) openAskByDonor[a.donorId] = a.id
      const people = await loadPeople(admin, orgId, {
        rules,
        meterOn: ctx.meterOn,
        today: ctx.today,
        timeZone: ctx.timeZone,
        kinds,
        openAskByDonor,
      })
      // Never send to fewer people than the page would list.
      if (people.amountRuleFailed) throw new Error("The Major gifts amount rule could not be read.")
      return donorsByIds(
        admin,
        orgId,
        people.rows.map((p) => p.id),
      )
    }

    case "report": {
      const report = await loadVisibleReport(admin, orgId, ctx.viewerId, group.reportId)
      if (!report || !report.filters) return "not_found"
      const result = await runFilterQuery({ orgId, filters: report.filters, selectedColumns: [], allowEmpty: true })
      if (result.rowCount >= MAX_ROWS) return "report_too_large"
      // The engine cuts the donor fetch at MAX_ROWS BEFORE it applies these two filters,
      // so a short result can still be a cut one. Check the uncut size without them.
      const postFilters = new Set(["gift_count", "first_donation_date"])
      if (report.filters.some((f) => postFilters.has(f.field))) {
        const pre = await runFilterQuery({
          orgId,
          filters: report.filters.filter((f) => !postFilters.has(f.field)),
          selectedColumns: [],
          allowEmpty: true,
        })
        if (pre.rowCount >= MAX_ROWS) return "report_too_large"
      }
      const ids = [
        ...new Set(result.rows.map((r) => r.id).filter((id): id is string => typeof id === "string" && id !== "")),
      ]
      return donorsByIds(admin, orgId, ids)
    }
  }
}

// ── Plan ────────────────────────────────────────────────────────────────────

/**
 * The organisation's plan id, read only. Not `getOrgSubscription`: that one
 * writes a fresh trial when its read comes back empty, and a failed read would
 * then overwrite a paid plan. Here a failed read throws (the caller refuses),
 * and an organisation with no row yet is on the free trial, as the app creates it.
 */
export async function loadPlanId(admin: Admin, orgId: string): Promise<SubscriptionPlan> {
  const { data, error } = await admin.from("subscriptions").select("plan_id").eq("org_id", orgId).maybeSingle()
  if (error) fail(error)
  const plan = (data as { plan_id: string } | null)?.plan_id
  return (plan ?? "trial") as SubscriptionPlan
}

// ── Monthly volume ──────────────────────────────────────────────────────────

export async function orgVolume(admin: Admin, orgId: string, sinceIso: string): Promise<number> {
  const { data, error } = await admin.rpc("mailing_org_volume", { p_org_id: orgId, p_since: sinceIso })
  if (error) fail(error)
  return Number(data) || 0
}

// ── Sending ─────────────────────────────────────────────────────────────────

export interface FrozenMailing {
  audience_label: string
  left_out: LeftOut
  from_name: string
  from_email: string
  reply_to: string
  org_snapshot: { name: string; logoUrl: string | null; postalAddress: string }
}

/** A new unsubscribe token: 32 random bytes, base64url (43 characters). */
export function newToken(): string {
  return randomBytes(32).toString("base64url")
}

/**
 * Turns a draft into a `sending` email with its recipients, all or nothing.
 * Returns the number written; -1 when it is no longer a draft of this
 * organisation; -2 when the draft was saved again after `expectedUpdatedAt`
 * (the caller checked older content, so nothing is queued); 0 when there was
 * nobody (it stays a draft).
 */
export async function queueMailing(
  admin: Admin,
  input: {
    mailingId: string
    orgId: string
    userId: string
    frozen: FrozenMailing
    recipients: Recipient[]
    /** The draft's `updatedAt` exactly as `loadMailing` returned it. */
    expectedUpdatedAt: string
    /** Checked again by the database, one send at a time per organisation. */
    limits: MailingLimits
  },
): Promise<number> {
  const recipients = input.recipients.map((r) => ({
    email: r.email,
    name: r.name.slice(0, 300),
    first_name: r.firstName ? r.firstName.slice(0, 120) : null,
    donor_ids: r.donorIds,
    token: newToken(),
  }))
  const args = {
    p_mailing_id: input.mailingId,
    p_org_id: input.orgId,
    p_user_id: input.userId,
    p_frozen: input.frozen,
    p_recipients: recipients,
    p_expected_updated_at: input.expectedUpdatedAt,
  }
  const within = await admin.rpc("queue_mailing_within", {
    ...args,
    p_per_email: input.limits.perEmail,
    p_per_month: input.limits.perMonth,
  })
  if (!within.error) return Number(within.data)
  // Only the new function itself being missing falls back (not a missing table or
  // a missing function it calls): migration 20261218000000 not applied yet, or the
  // API has not reloaded its schema since. The caller has already checked the
  // limits; only sends started at the same instant can slip, so say so every time.
  const missing =
    FUNCTION_MISSING.has(within.error.code ?? "") && `${within.error.message} ${within.error.details ?? ""}`.includes("queue_mailing_within")
  if (!missing) fail(within.error)
  console.error("[mailings-v2] queue_mailing_within is missing; queued without the database's monthly check", within.error.code)
  const { data, error } = await admin.rpc("queue_mailing", args)
  if (error) fail(error)
  return Number(data)
}

export interface ClaimedRow {
  id: string
  email: string
  email_key: string
  name: string
  first_name: string | null
  donor_ids: string[]
  status: string
  claim_batch: string
  /** The same for every row of a handed-out batch; names the caller that holds it now. */
  attempts: number
  /** This batch goes one by one, on this try and every later one. */
  singles: boolean
  unsubscribe_token: string
  /** Year-end statements only: this person's statement as frozen when the send was queued. Null for a group email. */
  statement: unknown
}

/**
 * The next batch of this email's recipients, handed to this caller only.
 * Anyone who unsubscribed since the email was queued is left out by the
 * database in the same step, and recorded as not sent.
 */
export async function claimBatch(admin: Admin, mailingId: string, orgId: string, limit: number): Promise<ClaimedRow[]> {
  const { data, error } = await admin.rpc("claim_mailing_batch", {
    p_mailing_id: mailingId,
    p_org_id: orgId,
    p_limit: limit,
  })
  if (error) fail(error)
  return ((data ?? []) as Array<ClaimedRow & { org_id: string; mailing_id: string }>)
    .filter((r) => r.org_id === orgId && r.mailing_id === mailingId && typeof r.claim_batch === "string")
    .map((r) => ({
      id: r.id,
      email: r.email,
      email_key: r.email_key,
      name: r.name,
      first_name: r.first_name,
      donor_ids: Array.isArray(r.donor_ids) ? r.donor_ids : [],
      status: r.status,
      claim_batch: r.claim_batch,
      attempts: Number(r.attempts) || 0,
      singles: r.singles === true,
      unsubscribe_token: r.unsubscribe_token,
      statement: (r as { statement?: unknown }).statement ?? null,
    }))
}

/** How many of this email's rows carry this claim_batch, in any state. */
export async function batchTotal(admin: Admin, mailingId: string, orgId: string, claimBatch: string): Promise<number> {
  const { count, error } = await admin
    .from("mailing_recipients")
    .select("id", { count: "exact", head: true })
    .eq("mailing_id", mailingId)
    .eq("org_id", orgId)
    .eq("claim_batch", claimBatch)
  if (error) fail(error)
  return count ?? 0
}

export interface BatchResultRow {
  id: string
  status: "sent" | "failed" | "unconfirmed" | "queued"
  /** The row's `attempts` as this caller was handed it. */
  attempts: number
  provider_message_id?: string | null
  error?: string | null
}

/**
 * Records the outcome of one handed-out batch, all or nothing. Returns rows
 * recorded. A caller that no longer holds the batch (it went stale and was
 * handed out again) can still record what was sent, and nothing else.
 */
export async function markBatch(
  admin: Admin,
  mailingId: string,
  orgId: string,
  claimBatch: string,
  results: BatchResultRow[],
): Promise<number> {
  if (results.length === 0) return 0
  const { data, error } = await admin.rpc("mark_mailing_batch", {
    p_mailing_id: mailingId,
    p_org_id: orgId,
    p_claim_batch: claimBatch,
    p_results: results.map((r) => ({
      id: r.id,
      status: r.status,
      attempts: r.attempts,
      provider_message_id: r.provider_message_id ?? null,
      error: r.error ?? null,
    })),
  })
  if (error) fail(error)
  return Number(data) || 0
}

/**
 * Marks a handed-out batch as "one by one from now on", before the first of
 * its emails goes on its own. True only when every one of the caller's rows
 * was marked; false means the batch has been handed to someone else meanwhile
 * and this caller must send nothing more of it.
 */
export async function markSingles(
  admin: Admin,
  mailingId: string,
  orgId: string,
  claimBatch: string,
  attempts: number,
  expected: number,
): Promise<boolean> {
  const { data, error } = await admin.rpc("mark_mailing_singles", {
    p_mailing_id: mailingId,
    p_org_id: orgId,
    p_claim_batch: claimBatch,
    p_attempts: attempts,
  })
  if (error) fail(error)
  return Number(data) === expected
}

/**
 * Marks these sent rows as having their timeline entry, and returns only the
 * rows THIS call marked (so each gets its touchpoints once, even if two
 * callers race). Marked first, logged after: a missed entry beats a double one.
 */
export async function takeTouchpointRows(
  admin: Admin,
  orgId: string,
  mailingId: string,
  ids: readonly string[],
): Promise<Array<{ id: string; donor_ids: string[] }>> {
  const out: Array<{ id: string; donor_ids: string[] }> = []
  for (const chunk of chunks([...new Set(ids)], ID_CHUNK)) {
    const { data, error } = await admin
      .from("mailing_recipients")
      .update({ touchpoint_logged: true })
      .eq("org_id", orgId)
      .eq("mailing_id", mailingId)
      .eq("status", "sent")
      .eq("touchpoint_logged", false)
      .in("id", chunk)
      .select("id, donor_ids")
    if (error) fail(error)
    for (const r of (data ?? []) as Array<{ id: string; donor_ids: string[] | null }>) {
      out.push({ id: r.id, donor_ids: Array.isArray(r.donor_ids) ? r.donor_ids : [] })
    }
  }
  return out
}

/**
 * Tidies an email after a batch or a Stop, in one database step. A stopped
 * email's still-queued rows become `cancelled`, and its rows handed out more
 * than 3 minutes ago and never recorded become `unconfirmed`. A `sending`
 * email with nothing queued or handed out becomes `sent`; `flipped` is true
 * only for the one call that made that change (so the audit line is written
 * once). `status` is null when the email is not this organisation's.
 */
export async function settleMailing(
  admin: Admin,
  orgId: string,
  mailingId: string,
): Promise<{ status: MailingStatus | null; flipped: boolean }> {
  const { data, error } = await admin.rpc("settle_mailing", { p_mailing_id: mailingId, p_org_id: orgId })
  if (error) fail(error)
  if (data === "flipped") return { status: "sent", flipped: true }
  return { status: isMailingStatus(data) ? data : null, flipped: false }
}

/** `sending` → `stopped`, then settles. False when it was not sending. */
export async function stopMailing(admin: Admin, orgId: string, mailingId: string): Promise<boolean> {
  const now = new Date().toISOString()
  const { data, error } = await admin
    .from("mailings")
    .update({ status: "stopped", finished_at: now, updated_at: now })
    .eq("id", mailingId)
    .eq("org_id", orgId)
    .eq("status", "sending")
    .select("id")
  if (error) fail(error)
  const stopped = (data ?? []).length > 0
  await settleMailing(admin, orgId, mailingId)
  return stopped
}

/**
 * Puts the failed rows back in the queue with a clean slate and the email back
 * to `sending`, in one database step. Only when at least one row was failed.
 * `unconfirmed` rows are never re-queued: they may already have arrived.
 */
export async function requeueFailed(admin: Admin, orgId: string, mailingId: string): Promise<number> {
  const { data, error } = await admin.rpc("requeue_failed_mailing", { p_mailing_id: mailingId, p_org_id: orgId })
  if (error) fail(error)
  return Number(data) || 0
}

/** Everyone a sent email went to, by name. */
export async function listRecipients(admin: Admin, orgId: string, mailingId: string): Promise<RecipientRow[]> {
  type Row = { id: string; email: string; name: string; status: string; error: string | null }
  const rows = await readAll<Row>(
    (from, to) =>
      admin
        .from("mailing_recipients")
        .select("id, email, name, status, error")
        .eq("org_id", orgId)
        .eq("mailing_id", mailingId)
        .order("name")
        .order("email_key")
        .order("id")
        .range(from, to) as unknown as PageResult<Row>,
  )
  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    name: r.name || r.email,
    status: isRecipientStatus(r.status) ? r.status : "failed",
    error: r.error,
  }))
}

// ── Public unsubscribe ──────────────────────────────────────────────────────

/**
 * NOT scoped by a session organisation: the public unsubscribe route and page
 * have no session. The random 43-character token is the credential; this
 * returns only the organisation, the email and the address key, and the
 * caller must never show the address.
 */
export async function findByToken(
  admin: Admin,
  token: string,
): Promise<{ orgId: string; mailingId: string; emailKey: string } | null> {
  if (!isToken(token)) return null
  const { data, error } = await admin
    .from("mailing_recipients")
    .select("org_id, mailing_id, email_key")
    .eq("unsubscribe_token", token)
    .maybeSingle()
  if (error) fail(error)
  if (!data) return null
  const r = data as { org_id: string; mailing_id: string; email_key: string }
  return { orgId: r.org_id, mailingId: r.mailing_id, emailKey: r.email_key }
}

/** The name donors see: the sending details' name, else the organisation's. */
export async function orgDisplayName(admin: Admin, orgId: string): Promise<string> {
  const sender = await loadSenderSettings(admin, orgId).catch((e: unknown) => {
    if (e instanceof MailingsNotSetUp) return null
    throw e
  })
  if (sender?.senderName.trim()) return sender.senderName.trim()
  return (await loadOrg(admin, orgId)).name
}

// ── People ──────────────────────────────────────────────────────────────────

/** A signed-in person's name and login address. */
export async function viewerProfile(admin: Admin, userId: string): Promise<{ name: string; email: string }> {
  const { data, error } = await admin.auth.admin.getUserById(userId)
  if (error) throw new Error(error.message)
  const user = data.user
  const email = user?.email?.trim() ?? ""
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>
  const pick = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)
  const name = pick(meta.full_name) ?? pick(meta.name) ?? (email.includes("@") ? email.slice(0, email.indexOf("@")) : email)
  return { name, email }
}

/** The first word of a person's name. */
export function firstWord(name: string): string | null {
  const w = name.trim().split(/\s+/)[0]
  return w ? w : null
}

// ── Pictures ────────────────────────────────────────────────────────────────

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
}

export type ImageExt = "png" | "jpg" | "gif" | "webp"

/** The prefix every picture of this organisation starts with; ends with "/". */
export function imageBase(orgId: string): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "")
  return `${base}/storage/v1/object/public/${IMAGE_BUCKET}/${orgId}/`
}

/**
 * Stores a picture in the organisation's own folder, named by its content
 * (so the same file is stored once), and returns its public address.
 */
export async function uploadImage(admin: Admin, orgId: string, bytes: Uint8Array, ext: ImageExt): Promise<string> {
  const name = createHash("sha256").update(bytes).digest("hex").slice(0, 32)
  const path = `${orgId}/${name}.${ext}`
  const { error } = await admin.storage
    .from(IMAGE_BUCKET)
    .upload(path, bytes, { upsert: true, contentType: CONTENT_TYPES[ext] })
  if (error) throw new Error(error.message)
  return `${imageBase(orgId)}${name}.${ext}`
}
