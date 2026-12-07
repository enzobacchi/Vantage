import { UNNAMED_DONOR } from "@/lib/home/derive"
import { addDays, localDate, startOfLocalDayUtc } from "@/lib/home/week"
import { loadLastTouches } from "@/lib/major-gifts/service"
import { logTouchpoint } from "@/lib/meter/log-touchpoint"
import { canUndoTouchpoint, quickLogKinds } from "@/lib/meter/quick-log"
import type { TouchpointKind } from "@/lib/meter/rules"
import { listMeterFills } from "@/lib/meter/service"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"

import { followUpTimestamp } from "./dates"
import type { CapturePerson, CardWritten, DueCheckIn, IndexPerson, MeterBefore, SaveCard } from "./types"

/**
 * Database reads and writes for Capture (v2). Server-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation:
 * `donors`, `donations` and `interactions` by `org_id` (and, where joined,
 * `donors.org_id`); `donor_notes` has no `org_id`, so it is read through
 * `donors!inner(org_id)` and written only for donors already confirmed in the
 * organisation. `donor_meter_fills` and `donor_last_touchpoints` take the
 * organisation as `p_org_id`. Lists are read whole (`fetchAllRows` /
 * `fetchAllByIds`), and every function throws on a database error rather than
 * returning a partial result. Nothing here creates a meter row, and nothing
 * here logs note text or names.
 */

type Admin = ReturnType<typeof createAdminClient>

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

const LOG = "[capture-v2]"

/** A card could not be saved; `message` is shown to the person. */
export class CaptureCardError extends Error {}

// ── Reads ───────────────────────────────────────────────────────────────────

/** Everyone in the organisation with a name, for the name index: every name field, so each can be hidden. */
export async function loadIndexPeople(admin: Admin, orgId: string): Promise<IndexPerson[]> {
  type Row = {
    id: string
    display_name: string | null
    first_name: string | null
    last_name: string | null
    household_greeting: string | null
  }
  const rows = await fetchAllRows<Row>(
    (from, to) =>
      admin
        .from("donors")
        .select("id, display_name, first_name, last_name, household_greeting")
        .eq("org_id", orgId)
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
  )
  const out: IndexPerson[] = []
  for (const r of rows) {
    const first = r.first_name?.trim() ?? ""
    const last = r.last_name?.trim() ?? ""
    const otherNames = [first, last, first && last ? `${first} ${last}` : "", r.household_greeting?.trim() ?? ""].filter(Boolean)
    const displayName = r.display_name?.trim() ?? ""
    if (!displayName && otherNames.length === 0) continue
    out.push({ id: r.id, displayName: displayName || otherNames[otherNames.length - 1], otherNames })
  }
  return out
}

/** Names of the given donors that are in the organisation (others are absent). */
export async function loadDonorNames(admin: Admin, orgId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (ids.length === 0) return out
  type Row = { id: string; display_name: string | null }
  const rows = await fetchAllByIds<Row>(
    ids,
    (chunk, from, to) =>
      admin
        .from("donors")
        .select("id, display_name")
        .eq("org_id", orgId)
        .in("id", chunk)
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
  )
  for (const r of rows) out.set(r.id, r.display_name?.trim() || UNNAMED_DONOR)
  return out
}

/** The ids among `ids` that are donors of the organisation. */
export async function confirmDonorsInOrg(admin: Admin, orgId: string, ids: readonly string[]): Promise<Set<string>> {
  return new Set((await loadDonorNames(admin, orgId, ids)).keys())
}

/** People as a card shows them. Ids not in the organisation are absent. */
export async function loadCapturePeople(
  admin: Admin,
  orgId: string,
  ids: readonly string[],
  kinds: readonly TouchpointKind[],
  timeZone: string
): Promise<Record<string, CapturePerson>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return {}

  type DonorRow = { id: string; display_name: string | null; city: string | null; state: string | null }
  type GiftRow = { donor_id: string; amount: unknown; date: string | null }

  const [donors, gifts, touches] = await Promise.all([
    fetchAllByIds<DonorRow>(
      unique,
      (chunk, from, to) =>
        admin
          .from("donors")
          .select("id, display_name, city, state")
          .eq("org_id", orgId)
          .in("id", chunk)
          .order("id")
          .range(from, to) as unknown as PageResult<DonorRow>
    ),
    fetchAllByIds<GiftRow>(
      unique,
      (chunk, from, to) =>
        admin
          .from("donations")
          .select("donor_id, amount, date, donors!inner(org_id)")
          .eq("org_id", orgId)
          .eq("donors.org_id", orgId)
          .in("donor_id", chunk)
          .not("date", "is", null)
          .not("amount", "is", null)
          .order("donor_id")
          .order("date", { ascending: false })
          .order("id")
          .range(from, to) as unknown as PageResult<GiftRow>
    ),
    loadLastTouches(admin, orgId, unique, kinds, timeZone),
  ])

  const lastGift = new Map<string, { amount: number; date: string }>()
  for (const g of gifts) {
    if (!g.date) continue
    const amount = Number(g.amount)
    if (!Number.isFinite(amount)) continue
    const seen = lastGift.get(g.donor_id)
    if (!seen || g.date > seen.date) lastGift.set(g.donor_id, { amount, date: g.date.slice(0, 10) })
  }

  const out: Record<string, CapturePerson> = {}
  for (const d of donors) {
    out[d.id] = {
      id: d.id,
      name: d.display_name?.trim() || UNNAMED_DONOR,
      town: d.city?.trim() || d.state?.trim() || null,
      lastGift: lastGift.get(d.id) ?? null,
      // The day of the last personal touchpoint (YYYY-MM-DD, local); enough to order candidates.
      lastTouchpointAt: touches[d.id]?.date ?? null,
    }
  }
  return out
}

/** Open follow-ups (pending tasks) due on or before the end of the user's today, per donor, oldest first. */
export async function loadDueCheckIns(
  admin: Admin,
  orgId: string,
  ids: readonly string[],
  timeZone: string,
  today: string
): Promise<Record<string, DueCheckIn[]>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return {}
  const endOfToday = startOfLocalDayUtc(addDays(today, 1), timeZone).toISOString()
  type Row = { id: string; donor_id: string; date: string; subject: string | null; content: string | null }
  const rows = await fetchAllByIds<Row>(
    unique,
    (chunk, from, to) =>
      admin
        .from("interactions")
        .select("id, donor_id, date, subject, content, donors!inner(org_id)")
        .eq("org_id", orgId)
        .eq("donors.org_id", orgId)
        .in("donor_id", chunk)
        .eq("type", "task")
        .eq("status", "pending")
        .not("date", "is", null)
        .lt("date", endOfToday)
        .order("donor_id")
        .order("date")
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
  )
  const out: Record<string, DueCheckIn[]> = {}
  for (const r of rows) {
    const list = out[r.donor_id] ?? (out[r.donor_id] = [])
    list.push({
      interactionId: r.id,
      subject: r.subject?.trim() || r.content?.trim() || "Follow-up",
      dueDate: localDate(r.date, timeZone),
    })
  }
  return out
}

/** Meter numbers before the note. Reads only (`listMeterFills`); never creates a meter row. */
export async function loadMeters(admin: Admin, orgId: string, ids: readonly string[]): Promise<MeterBefore> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return {}
  const fills = await listMeterFills(admin, orgId, { donorIds: unique })
  const out: MeterBefore = {}
  for (const f of fills) out[f.donorId] = { fill: f.fill, capacity: f.capacity }
  return out
}

// ── Save ────────────────────────────────────────────────────────────────────

export type WriteContext = {
  orgId: string
  userId: string
  timeZone: string
  /** The user's local today, YYYY-MM-DD. */
  today: string
  kinds: readonly TouchpointKind[]
  /** Follow-ups written so far in this save, left out of the check-in's "only one due" re-check. */
  writtenTaskIds: Set<string>
}

const NOON_MS = 12 * 60 * 60 * 1000

function happenedAt(happenedOn: string, today: string, timeZone: string): string {
  if (happenedOn === today) return new Date().toISOString()
  return new Date(startOfLocalDayUtc(happenedOn, timeZone).getTime() + NOON_MS).toISOString()
}

/**
 * The card's check-in, marked done only when it is still a pending task of
 * this donor in this organisation, due by the end of the user's today, and
 * the donor's only one. Returns the id it completed, or null (skipped).
 */
async function completeCheckIn(admin: Admin, ctx: WriteContext, donorId: string, checkInId: string): Promise<string | null> {
  const endOfToday = startOfLocalDayUtc(addDays(ctx.today, 1), ctx.timeZone).toISOString()
  const dueQuery = admin
    .from("interactions")
    .select("id")
    .eq("org_id", ctx.orgId)
    .eq("donor_id", donorId)
    .eq("type", "task")
    .eq("status", "pending")
    .not("date", "is", null)
    .lt("date", endOfToday)
  // A follow-up this save just wrote (due today) is not a second check-in.
  const query = ctx.writtenTaskIds.size > 0 ? dueQuery.not("id", "in", `(${[...ctx.writtenTaskIds].join(",")})`) : dueQuery
  const { data: due, error: dueError } = await query.limit(2)
  if (dueError) {
    console.error(`${LOG} check-in re-check failed`, dueError.message)
    return null
  }
  const rows = (due ?? []) as { id: string }[]
  if (rows.length !== 1 || rows[0].id !== checkInId) return null

  const { data: updated, error } = await admin
    .from("interactions")
    .update({ status: "completed" })
    .eq("id", checkInId)
    .eq("org_id", ctx.orgId)
    .eq("donor_id", donorId)
    .eq("type", "task")
    .eq("status", "pending")
    .select("id")
  if (error) {
    console.error(`${LOG} check-in update failed`, error.message)
    return null
  }
  return (updated ?? []).length > 0 ? checkInId : null
}

/** Takes back what a failed card already wrote. Logs (never throws) when that fails too. */
async function rollBack(admin: Admin, orgId: string, donorId: string, interactionIds: string[], noteId: string | null) {
  if (noteId) {
    const { error } = await admin.from("donor_notes").delete().eq("id", noteId).eq("donor_id", donorId)
    if (error) console.error(`${LOG} roll back note failed`, error.message)
  }
  if (interactionIds.length > 0) {
    const { error } = await admin.from("interactions").delete().eq("org_id", orgId).in("id", interactionIds)
    if (error) console.error(`${LOG} roll back touchpoint failed`, error.message)
  }
}

/**
 * Writes one card: the touchpoint, then the note, the follow-up and the
 * check-in. The card's donor must already be confirmed in the organisation.
 * Throws `CaptureCardError` (with the sentence to show) when the card cannot
 * be saved; anything already written for it is taken back first.
 */
export async function writeCard(admin: Admin, ctx: WriteContext, card: SaveCard): Promise<CardWritten> {
  if (card.planOnly) return writePlan(admin, ctx, card)
  const kind = quickLogKinds(ctx.kinds).find((k) => k.key === card.kindKey)
  if (!kind) throw new CaptureCardError("That kind of touchpoint is not available.")
  if (card.followUp && !ctx.kinds.some((k) => k.key === "task")) {
    throw new CaptureCardError("Follow-ups are switched off for your organisation.")
  }

  const logged = await logTouchpoint(admin, {
    orgId: ctx.orgId,
    userId: ctx.userId,
    donorId: card.personId,
    kind: kind.key,
    subject: kind.label,
    content: card.words,
    date: happenedAt(card.happenedOn, ctx.today, ctx.timeZone),
    kinds: ctx.kinds,
  })
  if (!logged.ok) {
    console.error(`${LOG} touchpoint failed`, logged.reason)
    throw new CaptureCardError("Couldn't save this one.")
  }
  const touchpoint = logged.interaction
  const written: string[] = [touchpoint.id]
  let noteId: string | null = null

  try {
    if (card.remember) {
      const { data, error } = await admin
        .from("donor_notes")
        .insert({ donor_id: card.personId, note: card.remember, created_at: touchpoint.created_at })
        .select("id")
        .single()
      if (error || !data) throw new Error(error?.message ?? "note not saved")
      noteId = data.id as string
    }

    let followUpId: string | null = null
    if (card.followUp) {
      const task = await logTouchpoint(admin, {
        orgId: ctx.orgId,
        userId: ctx.userId,
        donorId: card.personId,
        kind: "task",
        status: "pending",
        subject: card.followUp.what,
        content: "",
        date: followUpTimestamp(card.followUp.date),
        kinds: ctx.kinds,
      })
      if (!task.ok) throw new Error(task.reason)
      followUpId = task.interaction.id
      written.push(followUpId)
      ctx.writtenTaskIds.add(followUpId)
    }

    const checkInId = card.checkInId ? await completeCheckIn(admin, ctx, card.personId, card.checkInId) : null

    return {
      key: card.key,
      touchpointId: touchpoint.id,
      touchpointCreatedAt: touchpoint.created_at,
      noteId,
      followUpId,
      checkInId,
    }
  } catch (e) {
    console.error(`${LOG} card write failed`, e instanceof Error ? e.message : "unknown")
    await rollBack(admin, ctx.orgId, card.personId, written, noteId)
    throw new CaptureCardError("Couldn't save this one.")
  }
}

/** A plan-only card: its follow-up task and nothing else (no touchpoint, points, note or check-in). */
async function writePlan(admin: Admin, ctx: WriteContext, card: SaveCard): Promise<CardWritten> {
  if (!card.followUp) throw new CaptureCardError("Add a follow-up date to this plan.")
  if (!ctx.kinds.some((k) => k.key === "task")) {
    throw new CaptureCardError("Follow-ups are switched off for your organisation.")
  }
  const task = await logTouchpoint(admin, {
    orgId: ctx.orgId,
    userId: ctx.userId,
    donorId: card.personId,
    kind: "task",
    status: "pending",
    subject: card.followUp.what,
    content: "",
    date: followUpTimestamp(card.followUp.date),
    kinds: ctx.kinds,
  })
  if (!task.ok) {
    console.error(`${LOG} plan follow-up failed`, task.reason)
    throw new CaptureCardError("Couldn't save this one.")
  }
  ctx.writtenTaskIds.add(task.interaction.id)
  return {
    key: card.key,
    touchpointId: null,
    touchpointCreatedAt: task.interaction.created_at,
    noteId: null,
    followUpId: task.interaction.id,
    checkInId: null,
  }
}

// ── Undo ────────────────────────────────────────────────────────────────────

export type UndoOutcome = { ok: true } | { ok: false; reason: "too_late" | "not_yours" | "not_found" }

/** Microseconds since the epoch for a Postgres timestamp string, so "…+00:00" and "…Z" compare equal. */
function instantMicros(value: string): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(value.trim())
  if (!m) return null
  let zone = m[4]
  if (zone !== "Z" && zone.length === 3) zone = `${zone}:00`
  const seconds = Date.parse(`${m[1]}T${m[2]}${zone === "Z" ? "Z" : zone}`)
  if (Number.isNaN(seconds)) return null
  return seconds * 1000 + Number((m[3] ?? "").padEnd(6, "0"))
}

function sameInstant(a: string, b: string): boolean {
  if (a === b) return true
  const x = instantMicros(a)
  const y = instantMicros(b)
  return x !== null && x === y
}

/**
 * Takes back what one save wrote. Checks everything first and changes nothing
 * unless every piece is still there, was written by this user in the last ten
 * minutes, and belongs to this organisation.
 */
export async function undoWritten(
  admin: Admin,
  ctx: { orgId: string; userId: string },
  written: readonly CardWritten[],
  now: number
): Promise<UndoOutcome> {
  type InteractionRow = { id: string; donor_id: string; created_by: string | null; created_at: string; type: string; status: string | null }
  type NoteRow = { id: string; donor_id: string; created_at: string }

  const interactionIds = written.flatMap((w) => [w.touchpointId, w.followUpId].filter((id): id is string => id !== null))
  const noteIds = written.flatMap((w) => (w.noteId ? [w.noteId] : []))
  const checkInIds = written.flatMap((w) => (w.checkInId ? [w.checkInId] : []))

  const interactions = await fetchAllByIds<InteractionRow>(
    interactionIds,
    (chunk, from, to) =>
      admin
        .from("interactions")
        .select("id, donor_id, created_by, created_at, type, status")
        .eq("org_id", ctx.orgId)
        .in("id", chunk)
        .order("id")
        .range(from, to) as unknown as PageResult<InteractionRow>
  )
  const byId = new Map(interactions.map((r) => [r.id, r]))

  // Wrong author outranks age: someone else's touchpoint is never "too late", it is not yours.
  // A follow-up, note or check-in that an earlier, interrupted Undo already took back is skipped; the
  // touchpoints are removed last, so while they remain every check below still applies. A plan-only
  // card has no touchpoint: its follow-up is checked the same way (yours, within ten minutes).
  const followUpIdSet = new Set(written.flatMap((w) => (w.followUpId ? [w.followUpId] : [])))
  let tooLate = false
  for (const id of interactionIds) {
    const row = byId.get(id)
    if (!row && followUpIdSet.has(id)) continue
    if (!row) return { ok: false, reason: "not_found" }
    if (row.created_by !== ctx.userId) return { ok: false, reason: "not_yours" }
    if (!canUndoTouchpoint({ createdBy: row.created_by, createdAt: row.created_at }, ctx.userId, now)) tooLate = true
  }
  for (const w of written) {
    if (w.touchpointId === null) {
      const task = w.followUpId ? byId.get(w.followUpId) : undefined
      if (task && task.type !== "task") return { ok: false, reason: "not_found" }
      continue
    }
    const tp = byId.get(w.touchpointId)
    if (!tp || tp.type === "task") return { ok: false, reason: "not_found" }
    if (w.followUpId) {
      const task = byId.get(w.followUpId)
      if (task && (task.type !== "task" || task.donor_id !== tp.donor_id)) return { ok: false, reason: "not_found" }
    }
  }
  if (tooLate) return { ok: false, reason: "too_late" }

  const notes = await fetchAllByIds<NoteRow>(
    noteIds,
    (chunk, from, to) =>
      admin
        .from("donor_notes")
        .select("id, donor_id, created_at, donors!inner(org_id)")
        .eq("donors.org_id", ctx.orgId)
        .in("id", chunk)
        .order("id")
        .range(from, to) as unknown as PageResult<NoteRow>
  )
  const noteById = new Map(notes.map((n) => [n.id, n]))
  for (const w of written) {
    if (!w.noteId) continue
    const note = noteById.get(w.noteId)
    if (!note) continue
    const tp = w.touchpointId ? byId.get(w.touchpointId) : undefined
    if (!tp) return { ok: false, reason: "not_found" }
    // A note carries its touchpoint's exact stamp; anything else is not this save's note.
    if (note.donor_id !== tp.donor_id || !sameInstant(note.created_at, tp.created_at)) {
      return { ok: false, reason: "not_yours" }
    }
  }

  const checkIns = await fetchAllByIds<InteractionRow>(
    checkInIds,
    (chunk, from, to) =>
      admin
        .from("interactions")
        .select("id, donor_id, created_by, created_at, type, status")
        .eq("org_id", ctx.orgId)
        .eq("type", "task")
        .in("id", chunk)
        .order("id")
        .range(from, to) as unknown as PageResult<InteractionRow>
  )
  const checkInById = new Map(checkIns.map((r) => [r.id, r]))
  for (const w of written) {
    if (!w.checkInId) continue
    const row = checkInById.get(w.checkInId)
    const tp = w.touchpointId ? byId.get(w.touchpointId) : undefined
    if (!row || !tp || row.donor_id !== tp.donor_id) return { ok: false, reason: "not_found" }
    // Already pending: put back by an earlier attempt (the update below only touches completed ones).
  }

  // Everything checked: now take it back. The check-ins go first and the touchpoints last, so a step that
  // fails leaves the touchpoints in place and Undo can be tried again (see the tolerant checks above).
  if (checkInIds.length > 0) {
    const { error } = await admin
      .from("interactions")
      .update({ status: "pending" })
      .eq("org_id", ctx.orgId)
      .eq("type", "task")
      .eq("status", "completed")
      .in("id", checkInIds)
    if (error) throw new Error(error.message)
  }
  if (noteIds.length > 0) {
    const donorIds = [...new Set(notes.map((n) => n.donor_id))]
    const { error } = await admin.from("donor_notes").delete().in("id", noteIds).in("donor_id", donorIds)
    if (error) throw new Error(error.message)
  }
  const followUpIds = written.flatMap((w) => (w.followUpId ? [w.followUpId] : []))
  if (followUpIds.length > 0) {
    const { error } = await admin.from("interactions").delete().eq("org_id", ctx.orgId).in("id", followUpIds)
    if (error) throw new Error(error.message)
  }
  const touchpointIds = written.flatMap((w) => (w.touchpointId ? [w.touchpointId] : []))
  if (touchpointIds.length > 0) {
    const { error } = await admin.from("interactions").delete().eq("org_id", ctx.orgId).in("id", touchpointIds)
    if (error) throw new Error(error.message)
  }
  return { ok: true }
}
