"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { listOrgAssignees } from "@/lib/org-assignees"
import { getCurrentUserOrg } from "@/lib/auth"
import { localDate, safeTimeZone } from "@/lib/home/week"
import { logTouchpoint } from "@/lib/meter/log-touchpoint"
import { getOrgFeatures, type ResolvedFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"
import { DONE_LIMIT, mergeDone } from "@/lib/tasks/list"
import { isMissingTodosTable, loadDone, loadOpenFollowUps, loadOpenTodos } from "@/lib/tasks/service"
import type { DoneItem, TaskItem } from "@/lib/tasks/types"

/**
 * Experience v2 Tasks. The organisation and user always come from the session,
 * never from the browser. The browser chooses only its time zone (validated,
 * else UTC) and, for the writes, a donor or to-do id (validated as a UUID and
 * always filtered by the session's organisation), the task's text (trimmed,
 * 1–500 characters) and its due day (a real calendar day). Every entry point
 * refuses unless `experience_v2` is on for the organisation and never throws
 * to the browser. A follow-up is written only through `logTouchpoint()`, which
 * checks the donor belongs to the organisation; marking one done reuses
 * `setTaskDone` in app/actions/home.ts.
 */

const LOG = "[tasks-v2]"

type Admin = ReturnType<typeof createAdminClient>

export type TasksRefusal = "unauthorized" | "disabled" | "invalid" | "error" | "not_found" | "unavailable"
export type Section<T> = { ok: true; data: T } | { ok: false }

export interface TasksV2Data {
  /** The viewer's local day. */
  today: string
  timeZone: string
  /** The viewer, for "Added by me". */
  userId: string
  /** Organisation members; 1 if the team could not be read. */
  teamSize: number
  /** User id → name. */
  people: Record<string, string>
  /** features.quick_log */
  quickLog: boolean
  todosAvailable: boolean
  followUps: Section<TaskItem[]>
  todos: Section<TaskItem[]>
}

/** The session's organisation and features, only when `experience_v2` is on. */
async function v2Context(): Promise<
  | { ok: true; orgId: string; userId: string; admin: Admin; features: ResolvedFeatures }
  | { ok: false; reason: "unauthorized" | "disabled" }
> {
  const org = await getCurrentUserOrg()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, admin, features }
}

const timeZoneSchema = z.string().max(100).optional()

/** The viewer's local today; an invalid or missing time zone falls back to UTC. */
function todayIn(rawTimeZone: unknown): { timeZone: string; today: string } {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return { timeZone, today: localDate(new Date(), timeZone) }
}

/** "YYYY-MM-DD" that names a real calendar day (no February 30th). */
function isCalendarDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

const addTaskSchema = z.object({
  donorId: z.string().uuid().nullable(),
  text: z.string().trim().min(1).max(500),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDay),
})

const todoDoneSchema = z.object({ todoId: z.string().uuid(), done: z.boolean() })

// ── The list ────────────────────────────────────────────────────────────────

export async function getTasksV2(
  input: { timeZone?: string }
): Promise<{ ok: true; data: TasksV2Data } | { ok: false; reason: TasksRefusal }> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId, features } = ctx
    const { timeZone, today } = todayIn(input?.timeZone)

    // allSettled never rejects, so one failing read cannot take down the others.
    const [followUps, todos, team] = await Promise.allSettled([
      loadOpenFollowUps(admin, orgId, timeZone),
      loadOpenTodos(admin, orgId),
      listOrgAssignees(orgId),
    ])

    if (followUps.status === "rejected") console.error(`${LOG} follow-ups failed`, followUps.reason)
    if (todos.status === "rejected") console.error(`${LOG} to-dos failed`, todos.reason)
    if (team.status === "rejected") console.error(`${LOG} team failed`, team.reason)

    const members = team.status === "fulfilled" ? team.value : []

    return {
      ok: true,
      data: {
        today,
        timeZone,
        userId,
        teamSize: Math.max(1, members.length),
        people: Object.fromEntries(members.map((m) => [m.user_id, m.name])),
        quickLog: features.quick_log,
        todosAvailable: todos.status === "fulfilled" && todos.value.available,
        followUps: followUps.status === "fulfilled" ? { ok: true, data: followUps.value } : { ok: false },
        todos: todos.status === "fulfilled" ? { ok: true, data: todos.value.items } : { ok: false },
      },
    }
  } catch (e) {
    console.error(`${LOG} get tasks failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function getDoneTasksV2(
  input: { timeZone?: string }
): Promise<{ ok: true; items: DoneItem[]; total: number } | { ok: false; reason: TasksRefusal }> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { timeZone } = todayIn(input?.timeZone)
    const done = await loadDone(ctx.admin, ctx.orgId, { timeZone, limit: DONE_LIMIT })
    return { ok: true, items: mergeDone(done.items, DONE_LIMIT), total: done.total }
  } catch (e) {
    console.error(`${LOG} get done failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Writes ──────────────────────────────────────────────────────────────────

/**
 * Add a task. With a donor it is a follow-up, written through `logTouchpoint()`
 * exactly as the donor profile's "Add a follow-up" (type "task", pending, the
 * chosen day at noon UTC); without one it is a to-do in `org_todos`.
 */
export async function addTaskV2(input: {
  donorId: string | null
  text: string
  due: string
}): Promise<{ ok: true; kind: "follow_up" | "todo" } | { ok: false; reason: TasksRefusal }> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx

    const parsed = addTaskSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const { donorId, text, due } = parsed.data

    if (donorId) {
      const result = await logTouchpoint(admin, {
        orgId,
        userId,
        donorId,
        type: "task",
        subject: text,
        content: text,
        status: "pending",
        date: `${due}T12:00:00.000Z`,
      })
      if (!result.ok) {
        if (result.reason === "donor_not_found") return { ok: false, reason: "not_found" }
        console.error(`${LOG} add follow-up failed`, result.reason, result.message)
        return { ok: false, reason: result.reason === "invalid" ? "invalid" : "error" }
      }
      revalidatePath("/dashboard")
      return { ok: true, kind: "follow_up" }
    }

    const { error } = await admin
      .from("org_todos")
      .insert({ org_id: orgId, title: text, due_on: due, created_by: userId })
    if (error) {
      if (isMissingTodosTable(error)) return { ok: false, reason: "unavailable" }
      console.error(`${LOG} add to-do failed`, error.message)
      return { ok: false, reason: "error" }
    }
    revalidatePath("/dashboard")
    return { ok: true, kind: "todo" }
  } catch (e) {
    console.error(`${LOG} add task failed`, e)
    return { ok: false, reason: "error" }
  }
}

/**
 * Set a to-do done or not done. Not a toggle: it changes the to-do only when it
 * is in the opposite state, so a double click or a teammate's change is never
 * flipped back. `changed` says whether a row was updated.
 */
export async function setTodoDone(input: { todoId: string; done: boolean }): Promise<{ ok: boolean; changed: boolean }> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return { ok: false, changed: false }

    const parsed = todoDoneSchema.safeParse(input)
    if (!parsed.success) return { ok: false, changed: false }
    const { todoId, done } = parsed.data

    let query = ctx.admin
      .from("org_todos")
      .update({ done_at: done ? new Date().toISOString() : null })
      .eq("id", todoId)
      .eq("org_id", ctx.orgId)
    query = done ? query.is("done_at", null) : query.not("done_at", "is", null)
    const { data, error } = await query.select("id")
    if (error) {
      if (!isMissingTodosTable(error)) console.error(`${LOG} set to-do done failed`, error.message)
      return { ok: false, changed: false }
    }

    const changed = (data ?? []).length > 0
    if (changed) revalidatePath("/dashboard")
    return { ok: true, changed }
  } catch (e) {
    console.error(`${LOG} set to-do done failed`, e)
    return { ok: false, changed: false }
  }
}
