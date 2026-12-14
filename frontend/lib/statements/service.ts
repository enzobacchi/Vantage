import { newToken, type FrozenMailing } from "@/lib/mailings/service"
import type { MailingLimits } from "@/lib/mailings/caps"
import type { Recipient } from "@/lib/mailings/types"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"

import { parseSections, type StatementMark, type StatementSection } from "./rules"

/**
 * Every database read and write for year-end statements. Server-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation:
 * `mailing_statements`, `mailing_opt_outs`, `mailing_recipients` and `donors`
 * by `org_id`, `organizations` by `id`. The database functions
 * (`statement_totals`, `statement_sent`, `statement_sections`,
 * `queue_statements`) take the organisation as `p_org_id` and filter by it
 * inside. A mailing id is always matched together with the organisation.
 *
 * Lists are read whole (PostgREST returns at most 1000 rows at a time, from a
 * function too). Every function throws on a database error; a missing table or
 * function (migration 20261222000000 not applied) throws `StatementsNotSetUp`,
 * except the two mark readers, which answer "no statements" so group email
 * keeps working without the migration.
 */

type Admin = ReturnType<typeof createAdminClient>
type DbError = { message: string; code?: string | null }
type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

const MISSING = new Set(["42P01", "PGRST205", "42883", "PGRST202", "42703"])
const ID_CHUNK = 200

export class StatementsNotSetUp extends Error {
  constructor() {
    super("Year-end statements are not set up here yet.")
    this.name = "StatementsNotSetUp"
  }
}

const isMissing = (error: DbError | null | undefined): boolean => MISSING.has(error?.code ?? "")

function fail(error: DbError): never {
  if (isMissing(error)) throw new StatementsNotSetUp()
  throw new Error(error.message)
}

/** `fetchAllRows`, with a missing table or function turned into `StatementsNotSetUp`. */
async function readAll<T>(fetchPage: (from: number, to: number) => PageResult<T>): Promise<T[]> {
  let missing = false
  return fetchAllRows<T>((from, to) =>
    Promise.resolve(fetchPage(from, to)).then((r) => {
      if (r.error && isMissing(r.error as DbError)) missing = true
      return r
    }),
  ).catch((e: unknown) => {
    if (missing) throw new StatementsNotSetUp()
    throw e
  })
}

// ── The mark on a statement send ────────────────────────────────────────────

type MarkRow = { mailing_id: string; year: number; note: string | null; tax_id: string | null; tax_wording: string | null }

const MARK_COLUMNS = "mailing_id, year, note, tax_id, tax_wording"

const toMark = (r: MarkRow): StatementMark => ({ year: Number(r.year), note: r.note, taxId: r.tax_id, taxWording: r.tax_wording })

/** Every statement send of the organisation (mailing id → mark). Empty when the migration is missing. */
export async function loadMarks(admin: Admin, orgId: string): Promise<Map<string, StatementMark>> {
  try {
    const rows = await readAll<MarkRow>(
      (from, to) =>
        admin
          .from("mailing_statements")
          .select(MARK_COLUMNS)
          .eq("org_id", orgId)
          .order("mailing_id")
          .range(from, to) as unknown as PageResult<MarkRow>,
    )
    return new Map(rows.map((r) => [r.mailing_id, toMark(r)]))
  } catch (e) {
    if (e instanceof StatementsNotSetUp) return new Map()
    throw e
  }
}

/** The mark of one email, or null when it is a group email (or the migration is missing). */
export async function loadMark(admin: Admin, orgId: string, mailingId: string): Promise<StatementMark | null> {
  const { data, error } = await admin
    .from("mailing_statements")
    .select(MARK_COLUMNS)
    .eq("org_id", orgId)
    .eq("mailing_id", mailingId)
    .maybeSingle()
  if (error) {
    if (isMissing(error)) return null
    throw new Error(error.message)
  }
  return data ? toMark(data as MarkRow) : null
}

// ── What people gave ────────────────────────────────────────────────────────

export interface YearTotal {
  donorId: string
  total: number
  giftCount: number
  dafTotal: number
  dafCount: number
}

/** Everyone who gave in a calendar year, with direct gifts and donor-advised fund gifts apart. */
export async function loadYearTotals(admin: Admin, orgId: string, year: number): Promise<YearTotal[]> {
  type Row = { donor_id: string; direct_total: number | string; direct_count: number | string; daf_total: number | string; daf_count: number | string }
  const rows = await readAll<Row>(
    (from, to) =>
      admin
        .rpc("statement_totals", { p_org_id: orgId, p_year: year })
        .order("donor_id")
        .range(from, to) as unknown as PageResult<Row>,
  )
  return rows.map((r) => ({
    donorId: r.donor_id,
    total: Number(r.direct_total) || 0,
    giftCount: Number(r.direct_count) || 0,
    dafTotal: Number(r.daf_total) || 0,
    dafCount: Number(r.daf_count) || 0,
  }))
}

/** Who already has the year's statement, or may have (donor id → when, and whether one is unconfirmed). */
export async function loadSent(
  admin: Admin,
  orgId: string,
  year: number,
): Promise<Map<string, { sentAt: string | null; unconfirmed: boolean }>> {
  type Row = { donor_id: string; sent_at: string | null; unconfirmed: boolean | null }
  const rows = await readAll<Row>(
    (from, to) =>
      admin
        .rpc("statement_sent", { p_org_id: orgId, p_year: year })
        .order("donor_id")
        .range(from, to) as unknown as PageResult<Row>,
  )
  return new Map(rows.map((r) => [r.donor_id, { sentAt: r.sent_at, unconfirmed: r.unconfirmed === true }]))
}

/**
 * The statement of these people for the year, one section each, exactly as it
 * would be frozen. Null when the database's answer cannot be read exactly.
 */
export async function loadSections(admin: Admin, orgId: string, year: number, donorIds: string[]): Promise<StatementSection[] | null> {
  const { data, error } = await admin.rpc("statement_sections", { p_org_id: orgId, p_year: year, p_donor_ids: donorIds })
  if (error) fail(error)
  return parseSections(data)
}

// ── People, addresses and the do-not-email list ─────────────────────────────

export interface DonorContact {
  donorId: string
  name: string | null
  firstName: string | null
  email: string | null
}

/** These donors, in this organisation only. Ids that are not the organisation's are simply absent. */
export async function loadContacts(admin: Admin, orgId: string, donorIds: readonly string[]): Promise<DonorContact[]> {
  type Row = { id: string; display_name: string | null; first_name: string | null; email: string | null }
  const rows = await fetchAllByIds<Row>(
    donorIds,
    (ids, from, to) =>
      admin
        .from("donors")
        .select("id, display_name, first_name, email")
        .eq("org_id", orgId)
        .in("id", ids)
        .order("id")
        .range(from, to) as unknown as PageResult<Row>,
    ID_CHUNK,
  )
  return rows.map((r) => ({
    donorId: r.id,
    name: r.display_name?.trim() || null,
    firstName: r.first_name?.trim() || null,
    email: r.email?.trim() || null,
  }))
}

/** The do-not-email list with its reasons (address key → reason). */
export async function loadOptOutReasons(admin: Admin, orgId: string): Promise<Map<string, string>> {
  type Row = { email_key: string; reason: string }
  const rows = await readAll<Row>(
    (from, to) =>
      admin
        .from("mailing_opt_outs")
        .select("email_key, reason")
        .eq("org_id", orgId)
        .order("email_key")
        .range(from, to) as unknown as PageResult<Row>,
  )
  return new Map(rows.map((r) => [r.email_key, r.reason]))
}

/** The organisation's tax ID and tax wording (Settings → Organisation). */
export async function loadTax(admin: Admin, orgId: string): Promise<{ taxId: string | null; taxWording: string | null }> {
  const { data, error } = await admin.from("organizations").select("tax_id, legal_501c3_wording").eq("id", orgId).maybeSingle()
  if (error) throw new Error(error.message)
  const row = data as { tax_id: string | null; legal_501c3_wording: string | null } | null
  return { taxId: row?.tax_id?.trim() || null, taxWording: row?.legal_501c3_wording?.trim() || null }
}

// ── Starting a send ─────────────────────────────────────────────────────────

/**
 * Starts a statement send, all or nothing (`queue_statements`). Returns the
 * new email's id and the number of emails queued, or no id and the database's
 * refusal code (see `statementQueueOutcome`).
 */
export async function queueStatements(
  admin: Admin,
  input: {
    orgId: string
    userId: string
    year: number
    subject: string
    note: string | null
    taxId: string | null
    taxWording: string | null
    frozen: FrozenMailing
    recipients: Recipient[]
    /** People the sender chose to send a second copy to. */
    secondCopyIds: string[]
    limits: MailingLimits
  },
): Promise<{ mailingId: string | null; code: number }> {
  const { data, error } = await admin.rpc("queue_statements", {
    p_org_id: input.orgId,
    p_user_id: input.userId,
    p_year: input.year,
    p_mark: { subject: input.subject, note: input.note ?? "", tax_id: input.taxId ?? "", tax_wording: input.taxWording ?? "" },
    p_frozen: input.frozen,
    p_recipients: input.recipients.map((r) => ({
      email: r.email,
      name: r.name.slice(0, 300),
      first_name: r.firstName ? r.firstName.slice(0, 120) : null,
      donor_ids: r.donorIds,
      token: newToken(),
    })),
    p_second_copy: input.secondCopyIds,
    p_per_email: input.limits.perEmail,
    p_per_month: input.limits.perMonth,
  })
  if (error) fail(error)
  const row = (Array.isArray(data) ? data[0] : data) as { mailing_id: string | null; code: number | string } | null | undefined
  if (!row) throw new Error("queue_statements answered nothing")
  return { mailingId: row.mailing_id ?? null, code: Number(row.code) }
}

/** The first recipient of a statement send by name, with the statement frozen for them (for the "as sent" preview). */
export async function loadFirstFrozen(
  admin: Admin,
  orgId: string,
  mailingId: string,
): Promise<{ name: string; statement: unknown } | null> {
  const { data, error } = await admin
    .from("mailing_recipients")
    .select("name, statement")
    .eq("org_id", orgId)
    .eq("mailing_id", mailingId)
    .order("name")
    .order("email_key")
    .limit(1)
    .maybeSingle()
  if (error) fail(error)
  const row = data as { name: string | null; statement: unknown } | null
  return row ? { name: row.name ?? "", statement: row.statement } : null
}
