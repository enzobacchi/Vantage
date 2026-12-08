import { UNNAMED_DONOR } from "@/lib/home/derive"
import { addDays, localDate } from "@/lib/home/week"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"

import { DUE_WINDOW_DAYS, selectDueSoon } from "./due"
import type { GrantInput } from "./validate"
import type { DueItem, DueSoonItem, Grant, GrantKind, GrantTotals, IsoDate, Payment, PlannedRepeat, RepeatRule } from "./types"

/**
 * Every database read and write for the Experience v2 Grants page. Server-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS (and the grant tables have no policies at all), so every
 * query here filters `grants`, `grant_due_items`, `grant_payments` and
 * `donors` by that `org_id`, and every id is matched together with it. The two
 * database functions (`save_grant`, `grant_totals`) take the organisation as
 * `p_org_id` and filter by it inside. A write that matches no row in the
 * organisation answers "not_found". Whether the feature is on, and who may do
 * what, is the caller's check (app/actions/grants.ts).
 *
 * The tables may be missing where the migration has not been applied: the
 * readers then answer `{ available: false }` and the writes "unavailable".
 * Any other database error is thrown. Nothing here touches gifts, totals or
 * QuickBooks.
 */

type Admin = ReturnType<typeof createAdminClient>

type DbError = { code?: string | null; message?: string | null } | null | undefined

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>

/** What a reader answers: the data, or that the tables are not there yet. */
export type Loaded<T> = { available: false } | { available: true; data: T }

/** What a write answers when it did not change anything. */
export type WriteRefusal = "not_found" | "unavailable" | "duplicate"
export type WriteResult<T> = { ok: true; data: T } | { ok: false; reason: WriteRefusal }

const NAMES = /\b(grants|grant_due_items|grant_payments|save_grant|grant_totals)\b/
const MISSING_WORDS = /could not find|does not exist/i
const MISSING_CODES = new Set(["PGRST205", "42P01", "PGRST202", "42883"])
const UNIQUE_VIOLATION = "23505"

/**
 * True when an error means the grant tables or functions are not there:
 * PostgREST answers PGRST205 (table) or PGRST202 (function) "Could not find …
 * in the schema cache"; Postgres itself 42P01 (relation) or 42883 (function)
 * "… does not exist".
 */
export function isMissingGrants(error: DbError): boolean {
  if (!error) return false
  if (error.code && MISSING_CODES.has(error.code)) return true
  const message = error.message ?? ""
  return NAMES.test(message) && MISSING_WORDS.test(message)
}

class GrantsMissing extends Error {
  constructor() {
    super("Grants are not set up here yet.")
    this.name = "GrantsMissing"
  }
}

function fail(error: NonNullable<DbError>, what: string): never {
  if (isMissingGrants(error)) throw new GrantsMissing()
  throw new Error(`${what}: ${error.message ?? "unknown error"}`)
}

/** `fetchAllRows`, with a missing table or function turned into `GrantsMissing`. */
function readAll<T>(fetchPage: (from: number, to: number) => PageResult<T>): Promise<T[]> {
  return fetchAllRows<T>(async (from, to) => {
    const page = await fetchPage(from, to)
    if (page.error && isMissingGrants(page.error)) throw new GrantsMissing()
    return page
  })
}

/** Runs a read, answering `{ available: false }` when the tables are missing. */
async function loaded<T>(read: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { available: true, data: await read() }
  } catch (e) {
    if (e instanceof GrantsMissing) return { available: false }
    throw e
  }
}

/** Runs a write, answering "unavailable" when the tables are missing. */
async function written<T>(write: () => Promise<WriteResult<T>>): Promise<WriteResult<T>> {
  try {
    return await write()
  } catch (e) {
    if (e instanceof GrantsMissing) return { ok: false, reason: "unavailable" }
    throw e
  }
}

const now = (): string => new Date().toISOString()

const numberOrNull = (v: number | string | null | undefined): number | null =>
  v === null || v === undefined ? null : Number(v)

// ── Rows ────────────────────────────────────────────────────────────────────

type Numeric = number | string

type GrantRow = {
  id: string
  funder_name: string
  donor_id: string | null
  purpose: string | null
  kind: string
  awarded_amount: Numeric
  starts_on: string
  ends_on: string | null
  repeat_cadence: string | null
  repeat_day: number | null
  repeat_label: string | null
  note: string | null
}

type ItemRow = {
  id: string
  grant_id: string
  title: string
  from_repeat: boolean
  period_start: string | null
  due_on: string
  sent_at: string | null
  amount_claimed: Numeric | null
  payment_follows_amount: Numeric | null
}

type PaymentRow = {
  id: string
  grant_id: string
  due_item_id: string | null
  amount: Numeric
  received_on: string
  note: string | null
}

type TotalsRow = {
  grant_id: string
  received: Numeric | null
  claimed: Numeric | null
  payment_count: Numeric | null
  sent_count: Numeric | null
  unsent_count: Numeric | null
  next_due_on: string | null
  last_due_on: string | null
}

const GRANT_COLUMNS =
  "id, funder_name, donor_id, purpose, kind, awarded_amount, starts_on, ends_on, repeat_cadence, repeat_day, repeat_label, note"
const ITEM_COLUMNS =
  "id, grant_id, title, from_repeat, period_start, due_on, sent_at, amount_claimed, payment_follows_amount"
const PAYMENT_COLUMNS = "id, grant_id, due_item_id, amount, received_on, note"

const kindOf = (kind: string): GrantKind => (kind === "reimbursement" ? "reimbursement" : "award")

function repeatOf(r: GrantRow): RepeatRule | null {
  if ((r.repeat_cadence !== "monthly" && r.repeat_cadence !== "quarterly") || r.repeat_day === null || !r.repeat_label) {
    return null
  }
  return { cadence: r.repeat_cadence, day: Number(r.repeat_day), label: r.repeat_label }
}

function toGrant(r: GrantRow, donorName: string | null): Grant {
  return {
    id: r.id,
    funderName: r.funder_name,
    donorId: r.donor_id,
    donorName,
    purpose: r.purpose,
    kind: kindOf(r.kind),
    awardedAmount: Number(r.awarded_amount),
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    repeat: repeatOf(r),
    note: r.note,
  }
}

function toItem(r: ItemRow, timeZone: string): DueItem {
  return {
    id: r.id,
    grantId: r.grant_id,
    title: r.title,
    fromRepeat: r.from_repeat,
    periodStart: r.period_start,
    dueOn: r.due_on,
    sentAt: r.sent_at,
    sentOn: r.sent_at ? localDate(r.sent_at, timeZone) : null,
    amountClaimed: numberOrNull(r.amount_claimed),
    paymentFollowsAmount: numberOrNull(r.payment_follows_amount),
  }
}

function toPayment(r: PaymentRow): Payment {
  return {
    id: r.id,
    grantId: r.grant_id,
    dueItemId: r.due_item_id,
    amount: Number(r.amount),
    receivedOn: r.received_on,
    note: r.note,
  }
}

function toTotals(r: TotalsRow): GrantTotals {
  return {
    received: Number(r.received ?? 0),
    claimed: Number(r.claimed ?? 0),
    paymentCount: Number(r.payment_count ?? 0),
    sentCount: Number(r.sent_count ?? 0),
    unsentCount: Number(r.unsent_count ?? 0),
    nextDueOn: r.next_due_on,
    lastDueOn: r.last_due_on,
  }
}

/**
 * Names of linked donors, read only from the organisation's own donors. A
 * linked id that is not in the organisation gets no name.
 */
async function donorNames(admin: Admin, orgId: string, ids: string[]): Promise<Map<string, string>> {
  const rows = await fetchAllByIds<{ id: string; display_name: string | null }>(
    ids,
    (chunk, from, to) =>
      admin
        .from("donors")
        .select("id, display_name")
        .eq("org_id", orgId)
        .in("id", chunk)
        .order("id")
        .range(from, to) as unknown as PageResult<{ id: string; display_name: string | null }>
  )
  return new Map(rows.map((r) => [r.id, r.display_name?.trim() || UNNAMED_DONOR]))
}

async function grantsWithNames(admin: Admin, orgId: string, rows: GrantRow[]): Promise<Grant[]> {
  const ids = [...new Set(rows.flatMap((r) => (r.donor_id ? [r.donor_id] : [])))]
  const names = ids.length > 0 ? await donorNames(admin, orgId, ids) : new Map<string, string>()
  return rows.map((r) => toGrant(r, r.donor_id ? (names.get(r.donor_id) ?? null) : null))
}

// ── Readers ─────────────────────────────────────────────────────────────────

/** Every grant in the organisation, with linked donor names. */
export function loadGrantRows(admin: Admin, orgId: string): Promise<Loaded<Grant[]>> {
  return loaded(async () => {
    const rows = await readAll<GrantRow>(
      (from, to) =>
        admin
          .from("grants")
          .select(GRANT_COLUMNS)
          .eq("org_id", orgId)
          .order("created_at")
          .order("id")
          .range(from, to) as unknown as PageResult<GrantRow>
    )
    return grantsWithNames(admin, orgId, rows)
  })
}

/** Every deadline in the organisation, sent or not; `sentOn` is the viewer's local day. */
export function loadDueItems(admin: Admin, orgId: string, timeZone: string): Promise<Loaded<DueItem[]>> {
  return loaded(async () => {
    const rows = await readAll<ItemRow>(
      (from, to) =>
        admin
          .from("grant_due_items")
          .select(ITEM_COLUMNS)
          .eq("org_id", orgId)
          .order("due_on")
          .order("id")
          .range(from, to) as unknown as PageResult<ItemRow>
    )
    return rows.map((r) => toItem(r, timeZone))
  })
}

/** Every payment in the organisation. */
export function loadPayments(admin: Admin, orgId: string): Promise<Loaded<Payment[]>> {
  return loaded(async () => {
    const rows = await readAll<PaymentRow>(
      (from, to) =>
        admin
          .from("grant_payments")
          .select(PAYMENT_COLUMNS)
          .eq("org_id", orgId)
          .order("received_on")
          .order("id")
          .range(from, to) as unknown as PageResult<PaymentRow>
    )
    return rows.map(toPayment)
  })
}

/** Per-grant sums, done in the database (`grant_totals`), keyed by grant id. */
export function loadTotals(admin: Admin, orgId: string): Promise<Loaded<Record<string, GrantTotals>>> {
  return loaded(async () => {
    const rows = await readAll<TotalsRow>(
      (from, to) =>
        admin
          .rpc("grant_totals", { p_org_id: orgId })
          .order("grant_id")
          .range(from, to) as unknown as PageResult<TotalsRow>
    )
    return Object.fromEntries(rows.map((r) => [r.grant_id, toTotals(r)]))
  })
}

export interface GrantWithItems {
  grant: Grant
  items: DueItem[]
}

/** One grant and all its deadlines; `data` is null when the grant is not in the organisation. */
export function loadGrant(
  admin: Admin,
  orgId: string,
  grantId: string,
  timeZone: string
): Promise<Loaded<GrantWithItems | null>> {
  return loaded(async () => {
    const { data, error } = await admin
      .from("grants")
      .select(GRANT_COLUMNS)
      .eq("org_id", orgId)
      .eq("id", grantId)
      .maybeSingle()
    if (error) fail(error, "grant read failed")
    if (!data) return null
    const [grant] = await grantsWithNames(admin, orgId, [data as GrantRow])

    const rows = await readAll<ItemRow>(
      (from, to) =>
        admin
          .from("grant_due_items")
          .select(ITEM_COLUMNS)
          .eq("org_id", orgId)
          .eq("grant_id", grantId)
          .order("due_on")
          .order("id")
          .range(from, to) as unknown as PageResult<ItemRow>
    )
    return { grant, items: rows.map((r) => toItem(r, timeZone)) }
  })
}

/** A grant's funder and kind, or null when it is not in the organisation. */
export function findGrant(
  admin: Admin,
  orgId: string,
  grantId: string
): Promise<Loaded<{ id: string; funderName: string; kind: GrantKind } | null>> {
  return loaded(async () => {
    const { data, error } = await admin
      .from("grants")
      .select("id, funder_name, kind")
      .eq("org_id", orgId)
      .eq("id", grantId)
      .maybeSingle()
    if (error) fail(error, "grant read failed")
    if (!data) return null
    const row = data as { id: string; funder_name: string; kind: string }
    return { id: row.id, funderName: row.funder_name, kind: kindOf(row.kind) }
  })
}

/** True when `itemId` is a sent deadline of `grantId` in the organisation. */
export function isSentItemOf(admin: Admin, orgId: string, grantId: string, itemId: string): Promise<Loaded<boolean>> {
  return loaded(async () => {
    const { data, error } = await admin
      .from("grant_due_items")
      .select("id")
      .eq("org_id", orgId)
      .eq("grant_id", grantId)
      .eq("id", itemId)
      .not("sent_at", "is", null)
      .maybeSingle()
    if (error) fail(error, "deadline read failed")
    return data !== null
  })
}

/** One payment, or null when it is not in the organisation. */
export function findPayment(admin: Admin, orgId: string, paymentId: string): Promise<Loaded<Payment | null>> {
  return loaded(async () => {
    const { data, error } = await admin
      .from("grant_payments")
      .select(PAYMENT_COLUMNS)
      .eq("org_id", orgId)
      .eq("id", paymentId)
      .maybeSingle()
    if (error) fail(error, "payment read failed")
    return data ? toPayment(data as PaymentRow) : null
  })
}

/**
 * For the Home screen later: the organisation's unsent deadlines that are late
 * or due within `days` of `today`, with their grant's funder and kind, in the
 * due-soon order. Empty when the tables are missing.
 */
export async function loadGrantsDueSoon(
  admin: Admin,
  orgId: string,
  today: IsoDate,
  days: number = DUE_WINDOW_DAYS
): Promise<DueSoonItem[]> {
  const last = addDays(today, days)
  const result = await loaded(async () => {
    const items = await readAll<ItemRow>(
      (from, to) =>
        admin
          .from("grant_due_items")
          .select(ITEM_COLUMNS)
          .eq("org_id", orgId)
          .is("sent_at", null)
          .lte("due_on", last)
          .order("due_on")
          .order("id")
          .range(from, to) as unknown as PageResult<ItemRow>
    )
    if (items.length === 0) return []

    const grants = await fetchAllByIds<{ id: string; funder_name: string; kind: string }>(
      items.map((i) => i.grant_id),
      (chunk, from, to) =>
        admin
          .from("grants")
          .select("id, funder_name, kind")
          .eq("org_id", orgId)
          .in("id", chunk)
          .order("id")
          .range(from, to) as unknown as PageResult<{ id: string; funder_name: string; kind: string }>
    )
    const byId = new Map(grants.map((g) => [g.id, g]))

    // Unsent rows never have a sent day, so the time zone does not matter here.
    const joined = items.flatMap((r): DueSoonItem[] => {
      const g = byId.get(r.grant_id)
      return g ? [{ ...toItem(r, "UTC"), funderName: g.funder_name, kind: kindOf(g.kind) }] : []
    })
    // `selectDueSoon` keeps what is due up to 30 days after the day it is given; shifting that day
    // makes its window end on `last` while keeping its one order.
    return selectDueSoon(joined, addDays(last, -DUE_WINDOW_DAYS))
  })
  return result.available ? result.data : []
}

// ── Writes ──────────────────────────────────────────────────────────────────

type ItemChanged = { id: string; grantId: string; title: string; sentAt: string | null }

type ChangedRow = { id: string; grant_id: string; title: string; sent_at: string | null }

function firstItem(rows: ChangedRow[] | null): WriteResult<ItemChanged> {
  const row = rows?.[0]
  if (!row) return { ok: false, reason: "not_found" }
  return { ok: true, data: { id: row.id, grantId: row.grant_id, title: row.title, sentAt: row.sent_at } }
}

function itemWriteError(error: NonNullable<DbError>, what: string): WriteResult<ItemChanged> {
  if (error.code === UNIQUE_VIOLATION) return { ok: false, reason: "duplicate" }
  fail(error, what)
}

const CHANGED_COLUMNS = "id, grant_id, title, sent_at"

/** Marks an unsent deadline as sent. `sentAt` in the result is the stored value. */
export function markSent(
  admin: Admin,
  orgId: string,
  itemId: string,
  input: { sentAt: string; amountClaimed: number | null; userId: string }
): Promise<WriteResult<ItemChanged>> {
  return written(async () => {
    const { data, error } = await admin
      .from("grant_due_items")
      .update({ sent_at: input.sentAt, sent_by: input.userId, amount_claimed: input.amountClaimed, updated_at: now() })
      .eq("org_id", orgId)
      .eq("id", itemId)
      .is("sent_at", null)
      .select(CHANGED_COLUMNS)
    if (error) return itemWriteError(error, "mark sent failed")
    return firstItem(data as ChangedRow[] | null)
  })
}

/**
 * Undoes exactly one mark: only while the stored instant equals `at` and the
 * same person marked it. "duplicate" when the period already has another
 * unsent deadline again.
 */
export function undoSent(
  admin: Admin,
  orgId: string,
  itemId: string,
  input: { at: string; userId: string }
): Promise<WriteResult<ItemChanged>> {
  return written(async () => {
    // Compared as timestamptz in Postgres, so "+00:00" and "Z" forms of one instant both match.
    const { data, error } = await admin
      .from("grant_due_items")
      .update({ sent_at: null, sent_by: null, amount_claimed: null, updated_at: now() })
      .eq("org_id", orgId)
      .eq("id", itemId)
      .eq("sent_at", input.at)
      .eq("sent_by", input.userId)
      .select(CHANGED_COLUMNS)
    if (error) return itemWriteError(error, "undo sent failed")
    return firstItem(data as ChangedRow[] | null)
  })
}

/** Puts a sent deadline back to unsent. */
export function markNotSent(admin: Admin, orgId: string, itemId: string): Promise<WriteResult<ItemChanged>> {
  return written(async () => {
    const { data, error } = await admin
      .from("grant_due_items")
      .update({ sent_at: null, sent_by: null, amount_claimed: null, updated_at: now() })
      .eq("org_id", orgId)
      .eq("id", itemId)
      .not("sent_at", "is", null)
      .select(CHANGED_COLUMNS)
    if (error) return itemWriteError(error, "mark not sent failed")
    return firstItem(data as ChangedRow[] | null)
  })
}

/** Changes the sent day or amount claimed of a sent deadline. */
export function changeSent(
  admin: Admin,
  orgId: string,
  itemId: string,
  input: { sentAt: string; amountClaimed: number | null }
): Promise<WriteResult<ItemChanged>> {
  return written(async () => {
    const { data, error } = await admin
      .from("grant_due_items")
      .update({ sent_at: input.sentAt, amount_claimed: input.amountClaimed, updated_at: now() })
      .eq("org_id", orgId)
      .eq("id", itemId)
      .not("sent_at", "is", null)
      .select(CHANGED_COLUMNS)
    if (error) return itemWriteError(error, "change sent failed")
    return firstItem(data as ChangedRow[] | null)
  })
}

/** Moves an unsent deadline to another day. */
export function changeDueDate(admin: Admin, orgId: string, itemId: string, dueOn: IsoDate): Promise<WriteResult<ItemChanged>> {
  return written(async () => {
    const { data, error } = await admin
      .from("grant_due_items")
      .update({ due_on: dueOn, updated_at: now() })
      .eq("org_id", orgId)
      .eq("id", itemId)
      .is("sent_at", null)
      .select(CHANGED_COLUMNS)
    if (error) return itemWriteError(error, "change due date failed")
    return firstItem(data as ChangedRow[] | null)
  })
}

/** Removes an unsent deadline. A payment linked to it keeps its money and loses the link. */
export function removeDueItem(admin: Admin, orgId: string, itemId: string): Promise<WriteResult<ItemChanged>> {
  return written(async () => {
    const { data, error } = await admin
      .from("grant_due_items")
      .delete()
      .eq("org_id", orgId)
      .eq("id", itemId)
      .is("sent_at", null)
      .select(CHANGED_COLUMNS)
    if (error) return itemWriteError(error, "remove deadline failed")
    return firstItem(data as ChangedRow[] | null)
  })
}

export interface PaymentFields {
  amount: number
  receivedOn: IsoDate
  dueItemId: string | null
  note: string | null
}

const FK_VIOLATION = "23503"

function paymentResult(data: unknown, error: DbError, what: string): WriteResult<Payment> {
  if (error) {
    // The composite keys refuse a grant or deadline outside the organisation or grant.
    if (error.code === FK_VIOLATION) return { ok: false, reason: "not_found" }
    fail(error, what)
  }
  const row = (data as PaymentRow[] | null)?.[0]
  return row ? { ok: true, data: toPayment(row) } : { ok: false, reason: "not_found" }
}

/** Records money received on a grant of the organisation. */
export function insertPayment(
  admin: Admin,
  orgId: string,
  input: PaymentFields & { grantId: string; userId: string }
): Promise<WriteResult<Payment>> {
  return written(async () => {
    const { data, error } = await admin
      .from("grant_payments")
      .insert({
        org_id: orgId,
        grant_id: input.grantId,
        due_item_id: input.dueItemId,
        amount: input.amount,
        received_on: input.receivedOn,
        note: input.note,
        created_by: input.userId,
      })
      .select(PAYMENT_COLUMNS)
    return paymentResult(data, error, "record payment failed")
  })
}

export function updatePayment(
  admin: Admin,
  orgId: string,
  paymentId: string,
  input: PaymentFields
): Promise<WriteResult<Payment>> {
  return written(async () => {
    const { data, error } = await admin
      .from("grant_payments")
      .update({
        amount: input.amount,
        received_on: input.receivedOn,
        due_item_id: input.dueItemId,
        note: input.note,
        updated_at: now(),
      })
      .eq("org_id", orgId)
      .eq("id", paymentId)
      .select(PAYMENT_COLUMNS)
    return paymentResult(data, error, "change payment failed")
  })
}

export function deletePayment(admin: Admin, orgId: string, paymentId: string): Promise<WriteResult<Payment>> {
  return written(async () => {
    const { data, error } = await admin
      .from("grant_payments")
      .delete()
      .eq("org_id", orgId)
      .eq("id", paymentId)
      .select(PAYMENT_COLUMNS)
    return paymentResult(data, error, "remove payment failed")
  })
}

/** Deletes a grant; its deadlines and payments go with it. */
export function deleteGrant(
  admin: Admin,
  orgId: string,
  grantId: string
): Promise<WriteResult<{ id: string; funderName: string }>> {
  return written(async () => {
    const { data, error } = await admin
      .from("grants")
      .delete()
      .eq("org_id", orgId)
      .eq("id", grantId)
      .select("id, funder_name")
    if (error) fail(error, "delete grant failed")
    const row = (data as { id: string; funder_name: string }[] | null)?.[0]
    return row ? { ok: true, data: { id: row.id, funderName: row.funder_name } } : { ok: false, reason: "not_found" }
  })
}

export type SaveGrantRefusal = "not_found" | "donor_not_found" | "item_not_found" | "unavailable"

/**
 * Inserts (no `grantId`) or updates a grant and its unsent deadlines in one
 * step (`save_grant`). `repeats` null leaves the repeating deadlines alone; an
 * array replaces every unsent one.
 */
export async function saveGrant(
  admin: Admin,
  orgId: string,
  userId: string,
  input: GrantInput & { grantId?: string | null },
  repeats: PlannedRepeat[] | null
): Promise<{ ok: true; grantId: string } | { ok: false; reason: SaveGrantRefusal }> {
  const { data, error } = await admin.rpc("save_grant", {
    p_org_id: orgId,
    p_user_id: userId,
    p_grant: {
      ...(input.grantId ? { id: input.grantId } : {}),
      funder_name: input.funderName,
      donor_id: input.donorId,
      purpose: input.purpose,
      kind: input.kind,
      awarded_amount: input.awardedAmount,
      starts_on: input.startsOn,
      ends_on: input.endsOn,
      repeat_cadence: input.repeat?.cadence ?? null,
      repeat_day: input.repeat?.day ?? null,
      repeat_label: input.repeat?.label ?? null,
      note: input.note,
    },
    p_one_offs: input.oneOffs.map((o) => ({
      ...(o.id ? { id: o.id } : {}),
      title: o.title,
      due_on: o.dueOn,
      payment_follows_amount: o.paymentFollowsAmount,
    })),
    p_repeats:
      repeats === null ? null : repeats.map((r) => ({ title: r.title, period_start: r.periodStart, due_on: r.dueOn })),
  })
  if (error) {
    if (isMissingGrants(error)) return { ok: false, reason: "unavailable" }
    const message = error.message ?? ""
    if (message.includes("grant_not_found")) return { ok: false, reason: "not_found" }
    if (message.includes("donor_not_found")) return { ok: false, reason: "donor_not_found" }
    if (message.includes("due_item_not_found")) return { ok: false, reason: "item_not_found" }
    throw new Error(`save grant failed: ${message}`)
  }
  return { ok: true, grantId: String(data) }
}
