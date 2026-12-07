import { UNNAMED_DONOR } from "@/lib/home/derive"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

import { dueDay } from "./due"
import type { DoneItem, TaskItem } from "./types"

/**
 * Reads for the Experience v2 Tasks screen. Server-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation
 * (follow-ups additionally through the donor join, like Home). Whether the
 * feature is on is the caller's check (app/actions/tasks.ts).
 *
 * Follow-ups are `interactions` rows of type "task" (always about a donor);
 * to-dos are `org_todos` rows (about no one). The `org_todos` table may not
 * exist yet where its migration has not been applied: the to-do reads then
 * report it instead of failing, and the screen works with follow-ups only.
 */

type Admin = ReturnType<typeof createAdminClient>

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

type DbError = { code?: string; message?: string } | null | undefined

const FOLLOW_UP_FALLBACK = "Follow up"

const nameOf = (displayName: string | null | undefined): string => displayName?.trim() || UNNAMED_DONOR

const followUpText = (subject: string | null, content: string | null): string =>
  subject?.trim() || content?.trim() || FOLLOW_UP_FALLBACK

type FollowUpRow = {
  id: string
  donor_id: string
  date: string
  subject: string | null
  content: string | null
  created_by: string | null
  donors: { display_name: string | null } | null
}

type TodoRow = {
  id: string
  title: string
  due_on: string
  done_at: string | null
  created_by: string | null
}

/**
 * True when a Postgres/PostgREST error means "the org_todos table is not
 * there": PostgREST answers PGRST205 ("Could not find the table … in the
 * schema cache"; what the local stack returns), Postgres itself 42P01
 * ("relation … does not exist").
 */
export function isMissingTodosTable(error: DbError): boolean {
  if (!error) return false
  if (error.code === "PGRST205" || error.code === "42P01") return true
  const message = error.message ?? ""
  return /org_todos/.test(message) && /could not find the table|does not exist/i.test(message)
}

function errorOf(error: DbError, what: string): Error {
  return new Error(`${what}: ${error?.message ?? "unknown error"}`)
}

/**
 * Whether `org_todos` exists, by a one-row read filtered by the organisation.
 * Not a `head: true` count: on the local stack a HEAD request against a missing
 * table comes back with no error at all.
 */
async function todosTableExists(admin: Admin, orgId: string): Promise<boolean> {
  const { error } = await admin.from("org_todos").select("id").eq("org_id", orgId).limit(1)
  if (!error) return true
  if (isMissingTodosTable(error)) return false
  throw errorOf(error, "org_todos probe failed")
}

/** Every pending follow-up in the organisation. */
export async function loadOpenFollowUps(admin: Admin, orgId: string, timeZone: string): Promise<TaskItem[]> {
  const rows = await fetchAllRows<FollowUpRow>(
    (from, to) =>
      admin
        .from("interactions")
        .select("id, donor_id, date, subject, content, created_by, donors!inner(display_name, org_id)")
        .eq("org_id", orgId)
        .eq("donors.org_id", orgId)
        .eq("type", "task")
        .eq("status", "pending")
        .not("date", "is", null)
        .order("date")
        .order("id")
        .range(from, to) as unknown as PageResult<FollowUpRow>
  )

  return rows.flatMap((r): TaskItem[] => {
    const day = dueDay(r.date, timeZone)
    if (!day) return []
    return [
      {
        key: `follow_up:${r.id}`,
        kind: "follow_up",
        id: r.id,
        text: followUpText(r.subject, r.content),
        dueDay: day,
        donor: { id: r.donor_id, name: nameOf(r.donors?.display_name) },
        addedBy: r.created_by,
      },
    ]
  })
}

/** Every open to-do. `available` is false when the org_todos table does not exist (migration not applied). */
export async function loadOpenTodos(admin: Admin, orgId: string): Promise<{ available: boolean; items: TaskItem[] }> {
  if (!(await todosTableExists(admin, orgId))) return { available: false, items: [] }

  const rows = await fetchAllRows<TodoRow>((from, to) =>
    admin
      .from("org_todos")
      .select("id, title, due_on, done_at, created_by")
      .eq("org_id", orgId)
      .is("done_at", null)
      .order("due_on")
      .order("id")
      .range(from, to)
  )

  return {
    available: true,
    items: rows.map((r) => ({
      key: `todo:${r.id}`,
      kind: "todo",
      id: r.id,
      text: r.title,
      dueDay: r.due_on,
      donor: null,
      addedBy: r.created_by,
    })),
  }
}

/** The most recent finished tasks of both kinds, and how many there are in all. */
export async function loadDone(
  admin: Admin,
  orgId: string,
  opts: { timeZone: string; limit: number }
): Promise<{ items: DoneItem[]; total: number }> {
  const { timeZone, limit } = opts

  const followUps = await admin
    .from("interactions")
    .select("id, donor_id, date, subject, content, created_by, donors!inner(display_name, org_id)", { count: "exact" })
    .eq("org_id", orgId)
    .eq("donors.org_id", orgId)
    .eq("type", "task")
    .eq("status", "completed")
    .not("date", "is", null)
    .order("date", { ascending: false })
    .order("id")
    .limit(limit)
  if (followUps.error) throw errorOf(followUps.error, "done follow-ups failed")

  const items: DoneItem[] = ((followUps.data ?? []) as unknown as FollowUpRow[]).flatMap((r): DoneItem[] => {
    const day = dueDay(r.date, timeZone)
    if (!day) return []
    return [
      {
        key: `follow_up:${r.id}`,
        kind: "follow_up",
        id: r.id,
        text: followUpText(r.subject, r.content),
        donor: { id: r.donor_id, name: nameOf(r.donors?.display_name) },
        dueDay: day,
        doneDay: null,
      },
    ]
  })
  let total = followUps.count ?? 0

  const todos = await admin
    .from("org_todos")
    .select("id, title, due_on, done_at, created_by", { count: "exact" })
    .eq("org_id", orgId)
    .not("done_at", "is", null)
    .order("done_at", { ascending: false })
    .order("id")
    .limit(limit)
  if (todos.error) {
    if (isMissingTodosTable(todos.error)) return { items, total }
    throw errorOf(todos.error, "done to-dos failed")
  }

  for (const r of (todos.data ?? []) as TodoRow[]) {
    items.push({
      key: `todo:${r.id}`,
      kind: "todo",
      id: r.id,
      text: r.title,
      donor: null,
      dueDay: r.due_on,
      doneDay: dueDay(r.done_at, timeZone),
    })
  }
  total += todos.count ?? 0

  return { items, total }
}

/** How many open to-dos are due today or earlier. 0 when the table does not exist. */
export async function countTodosDue(admin: Admin, orgId: string, today: string): Promise<number> {
  // A GET with a one-row limit, not `head: true`: a HEAD against a missing table reports no error.
  const { count, error } = await admin
    .from("org_todos")
    .select("id", { count: "exact" })
    .eq("org_id", orgId)
    .is("done_at", null)
    .lte("due_on", today)
    .limit(1)
  if (error) {
    if (isMissingTodosTable(error)) return 0
    throw errorOf(error, "to-dos due count failed")
  }
  return count ?? 0
}
