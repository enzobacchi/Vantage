import { toDay, UNNAMED_DONOR } from "@/lib/home/derive"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"
import { isMissingOwnerColumn } from "@/lib/tasks/owners-service"

import type {
  AskInput,
  GiftInput,
  InteractionInput,
  NoteInput,
  OpenAskInput,
  PledgeInput,
  ProfileDonor,
} from "./types"

/**
 * Reads for the Experience v2 donor profile. Server-only, read-only.
 *
 * Callers pass an organisation derived from the signed-in user and a donor id.
 * The admin client bypasses RLS, so every query here filters by BOTH that
 * organisation and that donor. Tables without a usable organisation column
 * (`donor_notes` has none; `interactions.org_id` can be null on old rows) are
 * scoped through the donor with `donors!inner(org_id)` filtered by the
 * organisation. `opportunities` keeps its organisation in `organization_id`.
 * Every function throws on a database error rather than returning a partial
 * result. Whether the feature is on is the caller's check
 * (app/actions/donor-profile.ts).
 */

type Admin = ReturnType<typeof createAdminClient>

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

/** Ids per `.in()` request; keeps request URLs short. */
const ID_CHUNK = 100

const DONOR_TYPES = ["individual", "corporate", "school", "church"] as const
type DonorType = (typeof DONOR_TYPES)[number]

const CLOSED_OPPORTUNITY_STATUSES = ["closed_won", "closed_lost"] as const

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const numOrNull = (v: unknown): number | null => {
  if (v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const isDonorType = (v: unknown): v is DonorType => typeof v === "string" && (DONOR_TYPES as readonly string[]).includes(v)

function customFieldsOf(value: unknown): Record<string, string> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, string>
  return null
}

// ── Donor ───────────────────────────────────────────────────────────────────

export async function loadProfileDonor(admin: Admin, orgId: string, donorId: string): Promise<ProfileDonor | null> {
  type Row = {
    id: string
    external_id: string | null
    display_name: string | null
    first_name: string | null
    last_name: string | null
    email: string | null
    phone: string | null
    billing_address: string | null
    city: string | null
    state: string | null
    zip: string | null
    mailing_address: string | null
    mailing_city: string | null
    mailing_state: string | null
    mailing_zip: string | null
    notes: string | null
    donor_type: string | null
    acquisition_source: string | null
    assigned_to: string | null
    custom_fields: unknown
  }
  const { data, error } = await admin
    .from("donors")
    .select(
      "id, external_id, display_name, first_name, last_name, email, phone, billing_address, city, state, zip, mailing_address, mailing_city, mailing_state, mailing_zip, notes, donor_type, acquisition_source, assigned_to, custom_fields"
    )
    .eq("id", donorId)
    .eq("org_id", orgId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null

  const r = data as unknown as Row
  const donorType: DonorType = isDonorType(r.donor_type) ? r.donor_type : "individual"
  const name = r.display_name?.trim() || UNNAMED_DONOR
  const firstName = r.first_name?.trim() ?? ""
  return {
    id: r.id,
    name,
    shortName: donorType === "individual" && firstName ? firstName : name,
    donorType,
    firstName: r.first_name,
    lastName: r.last_name,
    displayName: r.display_name,
    email: r.email,
    phone: r.phone,
    billingAddress: r.billing_address,
    city: r.city,
    state: r.state,
    zip: r.zip,
    mailingAddress: r.mailing_address,
    mailingCity: r.mailing_city,
    mailingState: r.mailing_state,
    mailingZip: r.mailing_zip,
    externalId: r.external_id,
    acquisitionSource: r.acquisition_source,
    assignedTo: r.assigned_to,
    customFields: customFieldsOf(r.custom_fields),
    recordNotes: r.notes,
  }
}

// ── Gifts ───────────────────────────────────────────────────────────────────

/** Names of the given campaigns/funds in this organisation, by id. */
async function optionNames(admin: Admin, orgId: string, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map()
  const rows = await fetchAllByIds<{ id: string; name: string }>(
    ids,
    (chunk, from, to) =>
      admin
        .from("org_donation_options")
        .select("id, name")
        .eq("org_id", orgId)
        .in("id", chunk)
        .order("id")
        .range(from, to),
    ID_CHUNK
  )
  return new Map(rows.map((r) => [r.id, r.name]))
}

export async function loadGifts(admin: Admin, orgId: string, donorId: string): Promise<GiftInput[]> {
  type Row = {
    id: string
    date: string | null
    amount: unknown
    payment_method: string | null
    source: string | null
    memo: string | null
    campaign_id: string | null
    fund_id: string | null
    acknowledgment_sent_at: string | null
  }
  const rows = await fetchAllRows<Row>((from, to) =>
    admin
      .from("donations")
      .select("id, date, amount, payment_method, source, memo, campaign_id, fund_id, acknowledgment_sent_at")
      .eq("org_id", orgId)
      .eq("donor_id", donorId)
      .order("date", { ascending: false })
      .order("id")
      .range(from, to)
  )

  const optionIds = [
    ...new Set(rows.flatMap((r) => [r.campaign_id, r.fund_id].filter((id): id is string => !!id))),
  ]
  const names = await optionNames(admin, orgId, optionIds)

  return rows.map((r) => ({
    id: r.id,
    date: toDay(r.date),
    amount: num(r.amount),
    paymentMethod: r.payment_method,
    source: r.source,
    memo: r.memo,
    designation:
      (r.campaign_id ? names.get(r.campaign_id) : undefined) ?? (r.fund_id ? names.get(r.fund_id) : undefined) ?? null,
    thankedAt: r.acknowledgment_sent_at,
  }))
}

// ── Interactions ────────────────────────────────────────────────────────────

/** The donors list reads interactions without caring about owners. */
export async function loadInteractions(admin: Admin, orgId: string, donorId: string): Promise<InteractionInput[]> {
  return (await loadInteractionsWithOwners(admin, orgId, donorId)).rows
}

/** `ownersAvailable` is false when the owner column is missing: every `assignedTo` is then null. */
export async function loadInteractionsWithOwners(
  admin: Admin,
  orgId: string,
  donorId: string
): Promise<{ rows: InteractionInput[]; ownersAvailable: boolean }> {
  type Row = {
    id: string
    type: string
    touchpoint_type: string | null
    subject: string | null
    content: string | null
    date: string
    status: string | null
    points: unknown
    created_by: string | null
    assigned_to?: string | null
  }
  // Scoped through the donor: interactions.org_id can be null on older rows.
  const readRows = (withOwner: boolean) =>
    fetchAllRows<Row>(
    (from, to) =>
      admin
        .from("interactions")
        .select(
          withOwner
            ? "id, type, touchpoint_type, subject, content, date, status, points, created_by, assigned_to, donors!inner(org_id)"
            : "id, type, touchpoint_type, subject, content, date, status, points, created_by, donors!inner(org_id)"
        )
        .eq("donor_id", donorId)
        .eq("donors.org_id", orgId)
        .order("date", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
    )
  // Decided once for the whole read: without the owner column every owner is null.
  let rows: Row[]
  let ownersAvailable = true
  try {
    rows = await readRows(true)
  } catch (e) {
    if (!(e instanceof Error) || !isMissingOwnerColumn({ message: e.message })) throw e
    ownersAvailable = false
    rows = await readRows(false)
  }
  const mapped: InteractionInput[] = rows.map((r) => ({
    id: r.id,
    type: r.type,
    touchpointType: r.touchpoint_type,
    subject: r.subject,
    content: r.content,
    date: r.date,
    status: r.status,
    points: num(r.points),
    createdBy: r.created_by,
    assignedTo: r.assigned_to ?? null,
  }))
  return { rows: mapped, ownersAvailable }
}

// ── Asks ────────────────────────────────────────────────────────────────────

export async function loadAsks(admin: Admin, orgId: string, donorId: string): Promise<AskInput[]> {
  type Row = {
    id: string
    asked_at: string
    outcome: string
    amount_asked: unknown
    amount_given: unknown
    fill_before: unknown
    capacity_before: unknown
    fill_after: unknown
    capacity_after: unknown
    note: string | null
    recorded_by: string | null
  }
  // meter_asks is not in types/database.ts, so rows are cast.
  const rows = await fetchAllRows<Row>(
    (from, to) =>
      admin
        .from("meter_asks")
        .select(
          "id, asked_at, outcome, amount_asked, amount_given, fill_before, capacity_before, fill_after, capacity_after, note, recorded_by"
        )
        .eq("org_id", orgId)
        .eq("donor_id", donorId)
        .order("asked_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
  )
  return rows.map((r) => ({
    id: String(r.id),
    askedAt: String(r.asked_at),
    outcome: String(r.outcome),
    amountAsked: numOrNull(r.amount_asked),
    amountGiven: numOrNull(r.amount_given),
    fillBefore: num(r.fill_before),
    capacityBefore: num(r.capacity_before),
    fillAfter: num(r.fill_after),
    capacityAfter: num(r.capacity_after),
    note: r.note ?? null,
    recordedBy: r.recorded_by ?? null,
  }))
}

// ── Notes ───────────────────────────────────────────────────────────────────

export async function loadNotes(admin: Admin, orgId: string, donorId: string): Promise<NoteInput[]> {
  type Row = { id: string; note: string; created_at: string }
  // donor_notes has no organisation column: scoped through the donor.
  const rows = await fetchAllRows<Row>(
    (from, to) =>
      admin
        .from("donor_notes")
        .select("id, note, created_at, donors!inner(org_id)")
        .eq("donor_id", donorId)
        .eq("donors.org_id", orgId)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
  )
  return rows.map((r) => ({ id: r.id, note: r.note, createdAt: r.created_at }))
}

// ── Open asks (opportunities) ───────────────────────────────────────────────

export async function loadOpenAsks(admin: Admin, orgId: string, donorId: string): Promise<OpenAskInput[]> {
  type Row = { id: string; title: string; amount: unknown; expected_date: string | null }
  const rows = await fetchAllRows<Row>((from, to) =>
    admin
      .from("opportunities")
      .select("id, title, amount, expected_date")
      .eq("organization_id", orgId)
      .eq("donor_id", donorId)
      .not("status", "in", `(${CLOSED_OPPORTUNITY_STATUSES.join(",")})`)
      .order("id")
      .range(from, to)
  )
  return rows.map((r) => ({ id: r.id, title: r.title, amount: num(r.amount), expectedDate: r.expected_date }))
}

// ── Pledges ─────────────────────────────────────────────────────────────────

export async function loadPledges(admin: Admin, orgId: string, donorId: string): Promise<PledgeInput[]> {
  type Row = { id: string; amount: unknown; frequency: string; status: string }
  const rows = await fetchAllRows<Row>((from, to) =>
    admin
      .from("pledges")
      .select("id, amount, frequency, status")
      .eq("org_id", orgId)
      .eq("donor_id", donorId)
      .order("id")
      .range(from, to)
  )
  return rows.map((r) => ({ id: r.id, amount: num(r.amount), frequency: r.frequency, status: r.status }))
}
