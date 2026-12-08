import type { createAdminClient } from "@/lib/supabase/admin"

import { dueDay } from "./due"
import { nextFollowUpContent, type DeleteTaskInput, type EditTaskInput } from "./edit"
import { isMissingTodosTable } from "./service"

/**
 * Writes for editing, deleting and assigning Experience v2 tasks. Server-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every statement here is pinned to that organisation
 * as well as to the row's id: follow-ups by `org_id`, `type = 'task'` and (for
 * reads) the donor join, to-dos by `org_id`. Whether the feature is on, and
 * whether a new owner is a member of the organisation, are the caller's checks
 * (app/actions/task-owners.ts); this file is only pinned statements.
 *
 * `assigned_to` may not exist yet where its migration has not been applied
 * (20261217000000_task_owners). Reads then fall back to the row without it and
 * report `ownersAvailable: false`, and the owner is left out of every write.
 * `org_todos` may not exist either; a to-do then reads as "not found".
 */

type Admin = ReturnType<typeof createAdminClient>

type DbError = { code?: string; message?: string } | null | undefined

const FOLLOW_UP_FALLBACK = "Follow up"

const followUpText = (subject: string | null, content: string | null): string =>
  subject?.trim() || content?.trim() || FOLLOW_UP_FALLBACK

type FollowUpRow = {
  id: string
  donor_id: string
  date: string | null
  subject: string | null
  content: string | null
  /** Absent when the column does not exist. */
  assigned_to?: string | null
  donors: { display_name: string | null } | null
}

type TodoRow = {
  id: string
  title: string
  due_on: string
  /** Absent when the column does not exist. */
  assigned_to?: string | null
}

/** What `updateTask` and `deleteTask` compare and report, whichever kind of task it is. */
type Current = {
  text: string
  /** Local day; null when a follow-up's stored date cannot be read. */
  due: string | null
  ownerId: string | null
  donorName: string | null
  /** Follow-ups only: the stored subject, content and date, for `nextFollowUpContent` and the pinned write. */
  old: { subject: string | null; content: string | null; date: string | null } | null
}

/** A filter chain that can pin a column to a stored value, null included. */
type Pinnable<Q> = { eq(column: string, value: string): Q; is(column: string, value: null): Q }

/** Pins `column` to exactly the value that was read: `is null` for null, `=` otherwise. */
function pin<Q extends Pinnable<Q>>(query: Q, column: string, value: string | null): Q {
  return value === null ? query.is(column, null) : query.eq(column, value)
}

/**
 * True when a Postgres/PostgREST error means "the assigned_to column is not
 * there": Postgres answers 42703 ("column … does not exist"), PostgREST
 * PGRST204 ("Could not find the … column … in the schema cache"). The code
 * alone is not enough: it must be `assigned_to` that is missing, not some
 * other column.
 */
export function isMissingOwnerColumn(error: DbError): boolean {
  if (!error) return false
  const message = error.message ?? ""
  if (!/assigned_to/.test(message)) return false
  if (error.code === "42703" || error.code === "PGRST204") return true
  return /does not exist|could not find/i.test(message)
}

/**
 * True when the database refused an owner who is not a member of the task's
 * organisation (the `task_owner_not_member` check in the task owners
 * migration). The action checks membership first; this catches someone removed
 * in the moment between that check and the write.
 */
export function isOwnerNotMember(error: DbError): boolean {
  return /task_owner_not_member/.test(error?.message ?? "")
}

function errorOf(error: DbError, what: string): Error {
  return new Error(`${what}: ${error?.message ?? "unknown error"}`)
}

/** Whether the user is a member of the organisation. Throws on a database error. */
export async function isOrgMember(admin: Admin, orgId: string, userId: string): Promise<boolean> {
  const { data, error } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .limit(1)
  if (error) throw errorOf(error, "membership check failed")
  return (data ?? []).length > 0
}

/**
 * Set or clear who a follow-up is for. Any status; never touches anything but
 * `assigned_to`. The caller checks the owner is a member of the organisation.
 */
export async function setFollowUpOwner(
  admin: Admin,
  orgId: string,
  followUpId: string,
  ownerId: string | null
): Promise<"ok" | "not_found" | "unavailable" | "not_member"> {
  const { data, error } = await admin
    .from("interactions")
    .update({ assigned_to: ownerId })
    .eq("id", followUpId)
    .eq("org_id", orgId)
    .eq("type", "task")
    .select("id")
  if (error) {
    if (isMissingOwnerColumn(error)) return "unavailable"
    if (isOwnerNotMember(error)) return "not_member"
    throw errorOf(error, "set follow-up owner failed")
  }
  return (data ?? []).length > 0 ? "ok" : "not_found"
}

// ── Reading the open task before a change ───────────────────────────────────

const FOLLOW_UP_COLUMNS = "id, donor_id, date, subject, content, donors!inner(display_name, org_id)"

/** One open follow-up, pinned to the organisation directly and through its donor. */
async function readOpenFollowUp(
  admin: Admin,
  orgId: string,
  id: string,
  withOwner: boolean
): Promise<{ row: FollowUpRow | null; error: DbError }> {
  const { data, error } = await admin
    .from("interactions")
    .select(withOwner ? `${FOLLOW_UP_COLUMNS}, assigned_to` : FOLLOW_UP_COLUMNS)
    .eq("id", id)
    .eq("org_id", orgId)
    .eq("donors.org_id", orgId)
    .eq("type", "task")
    .eq("status", "pending")
    .maybeSingle()
  return { row: (data ?? null) as unknown as FollowUpRow | null, error }
}

/** One open to-do, pinned to the organisation. */
async function readOpenTodo(
  admin: Admin,
  orgId: string,
  id: string,
  withOwner: boolean
): Promise<{ row: TodoRow | null; error: DbError }> {
  const { data, error } = await admin
    .from("org_todos")
    .select(withOwner ? "id, title, due_on, assigned_to" : "id, title, due_on")
    .eq("id", id)
    .eq("org_id", orgId)
    .is("done_at", null)
    .maybeSingle()
  return { row: (data ?? null) as unknown as TodoRow | null, error }
}

/**
 * The open task as it is now, read with its owner when that column exists and
 * without it otherwise. `null` when there is no such open task in the
 * organisation (or no `org_todos` table).
 */
async function readCurrent(
  admin: Admin,
  orgId: string,
  input: { kind: EditTaskInput["kind"]; id: string },
  timeZone: string
): Promise<{ current: Current | null; ownersAvailable: boolean }> {
  if (input.kind === "follow_up") {
    let ownersAvailable = true
    let read = await readOpenFollowUp(admin, orgId, input.id, true)
    if (read.error && isMissingOwnerColumn(read.error)) {
      ownersAvailable = false
      read = await readOpenFollowUp(admin, orgId, input.id, false)
    }
    if (read.error) throw errorOf(read.error, "read follow-up failed")
    const row = read.row
    if (!row) return { current: null, ownersAvailable }
    return {
      ownersAvailable,
      current: {
        text: followUpText(row.subject, row.content),
        due: dueDay(row.date, timeZone),
        ownerId: row.assigned_to ?? null,
        donorName: row.donors?.display_name?.trim() || null,
        old: { subject: row.subject, content: row.content, date: row.date },
      },
    }
  }

  let ownersAvailable = true
  let read = await readOpenTodo(admin, orgId, input.id, true)
  if (read.error && isMissingOwnerColumn(read.error)) {
    ownersAvailable = false
    read = await readOpenTodo(admin, orgId, input.id, false)
  }
  if (read.error) {
    if (isMissingTodosTable(read.error)) return { current: null, ownersAvailable }
    throw errorOf(read.error, "read to-do failed")
  }
  const row = read.row
  if (!row) return { current: null, ownersAvailable }
  return {
    ownersAvailable,
    current: { text: row.title, due: row.due_on, ownerId: row.assigned_to ?? null, donorName: null, old: null },
  }
}

// ── Edit ────────────────────────────────────────────────────────────────────

export type UpdateTaskResult =
  | {
      status: "ok"
      ownerBefore: string | null
      ownerAfter: string | null
      donorName: string | null
      ownersAvailable: boolean
    }
  | { status: "not_found" | "stale" | "not_member" }

/**
 * Change an open task's text, due day and (when owners are available and the
 * input names one) its owner. Refuses with "stale" when the task no longer
 * matches what the browser showed (`input.was`), or is changed, finished or
 * removed between the read and the write: the write is pinned to the very
 * values that were read, so of two people saving at once only the first gets
 * through. Only the text, the due day and the owner are
 * ever written; the task's kind, points, author, status, donor and
 * organisation are left alone.
 */
export async function updateTask(
  admin: Admin,
  orgId: string,
  input: EditTaskInput & { timeZone: string }
): Promise<UpdateTaskResult> {
  const { current, ownersAvailable } = await readCurrent(admin, orgId, input, input.timeZone)
  if (!current) return { status: "not_found" }

  // What the browser showed must still be what is stored.
  if (current.text !== input.was.text) return { status: "stale" }
  if (current.due !== input.was.due) return { status: "stale" }
  if (ownersAvailable && input.was.ownerId !== undefined && current.ownerId !== input.was.ownerId) {
    return { status: "stale" }
  }

  const changeOwner = ownersAvailable && input.ownerId !== undefined
  const ownerAfter = changeOwner ? (input.ownerId ?? null) : current.ownerId

  let changed: number
  if (input.kind === "follow_up") {
    const old = current.old ?? { subject: null, content: null, date: null }
    const patch: { subject: string; content: string; date?: string; assigned_to?: string | null } = {
      subject: input.text,
      content: nextFollowUpContent(old, input.text),
    }
    // An unchanged day keeps its exact stored instant.
    if (input.due !== current.due) patch.date = `${input.due}T12:00:00.000Z`
    if (changeOwner) patch.assigned_to = input.ownerId ?? null

    // Pinned to what was read, so a change made in between leaves nothing to update.
    let query = admin
      .from("interactions")
      .update(patch)
      .eq("id", input.id)
      .eq("org_id", orgId)
      .eq("type", "task")
      .eq("status", "pending")
    query = pin(query, "subject", old.subject)
    query = pin(query, "content", old.content)
    query = pin(query, "date", old.date)
    if (ownersAvailable) query = pin(query, "assigned_to", current.ownerId)
    const { data, error } = await query.select("id")
    if (error) {
      if (isOwnerNotMember(error)) return { status: "not_member" }
      throw errorOf(error, "update follow-up failed")
    }
    changed = (data ?? []).length
  } else {
    const patch: { title: string; due_on: string; assigned_to?: string | null } = {
      title: input.text,
      due_on: input.due,
    }
    if (changeOwner) patch.assigned_to = input.ownerId ?? null

    let query = admin
      .from("org_todos")
      .update(patch)
      .eq("id", input.id)
      .eq("org_id", orgId)
      .is("done_at", null)
      .eq("title", current.text)
    query = pin(query, "due_on", current.due)
    if (ownersAvailable) query = pin(query, "assigned_to", current.ownerId)
    const { data, error } = await query.select("id")
    if (error) {
      if (isOwnerNotMember(error)) return { status: "not_member" }
      throw errorOf(error, "update to-do failed")
    }
    changed = (data ?? []).length
  }

  // Finished or deleted by someone else between the read and the write.
  if (changed === 0) return { status: "stale" }

  return {
    status: "ok",
    ownerBefore: current.ownerId,
    ownerAfter,
    donorName: current.donorName,
    ownersAvailable,
  }
}

// ── Delete ──────────────────────────────────────────────────────────────────

/**
 * Delete an open task. A finished one is history and is never deleted here.
 * Returns the deleted task's text (and donor for a follow-up) for the audit log.
 */
export async function deleteTask(
  admin: Admin,
  orgId: string,
  input: DeleteTaskInput
): Promise<{ status: "ok"; text: string; donorId: string | null } | { status: "not_found" }> {
  if (input.kind === "follow_up") {
    const { data, error } = await admin
      .from("interactions")
      .delete()
      .eq("id", input.id)
      .eq("org_id", orgId)
      .eq("type", "task")
      .eq("status", "pending")
      .select("id, donor_id, subject, content")
    if (error) throw errorOf(error, "delete follow-up failed")
    const row = ((data ?? []) as Array<Pick<FollowUpRow, "id" | "donor_id" | "subject" | "content">>)[0]
    if (!row) return { status: "not_found" }
    return { status: "ok", text: followUpText(row.subject, row.content), donorId: row.donor_id }
  }

  const { data, error } = await admin
    .from("org_todos")
    .delete()
    .eq("id", input.id)
    .eq("org_id", orgId)
    .is("done_at", null)
    .select("id, title")
  if (error) {
    if (isMissingTodosTable(error)) return { status: "not_found" }
    throw errorOf(error, "delete to-do failed")
  }
  const row = ((data ?? []) as Array<Pick<TodoRow, "id" | "title">>)[0]
  if (!row) return { status: "not_found" }
  return { status: "ok", text: row.title, donorId: null }
}
