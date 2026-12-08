"use server"

import { revalidatePath } from "next/cache"
import { after } from "next/server"

import { logAuditEvent } from "@/lib/audit"
import { getCurrentUserOrg } from "@/lib/auth"
import { safeTimeZone } from "@/lib/home/week"
import { notifyTaskAssigned } from "@/lib/notifications"
import { getOrgFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"
import { deleteTaskSchema, editTaskSchema, type DeleteTaskInput, type EditTaskInput } from "@/lib/tasks/edit"
import { shouldNotifyOwner } from "@/lib/tasks/owners"
import { deleteTask, isOrgMember, updateTask } from "@/lib/tasks/owners-service"

/**
 * Experience v2 Tasks: editing, deleting and assigning a task. The
 * organisation and user always come from the session, never from the browser.
 * The browser chooses only the task (kind and id, validated as a UUID and
 * always filtered by the session's organisation), its new text, due day and
 * owner, what it showed when the window opened (so a task changed meanwhile is
 * never overwritten), and its time zone (validated, else UTC). A new owner must
 * be a member of the session's organisation, checked before anything is
 * written. Every entry point refuses unless `experience_v2` is on for the
 * organisation and never throws to the browser.
 */

const LOG = "[tasks-v2]"

type Admin = ReturnType<typeof createAdminClient>

/** The session's organisation, only when `experience_v2` is on. */
async function v2Context(): Promise<
  { ok: true; orgId: string; userId: string; admin: Admin } | { ok: false; reason: "unauthorized" | "disabled" }
> {
  const org = await getCurrentUserOrg()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, admin }
}

/**
 * Change an open task's text, due day and owner. `ownerId` undefined leaves
 * the owner alone; `ownersAvailable` is false when the owner column does not
 * exist yet, in which case any owner sent was not saved.
 */
export async function updateTaskV2(
  input: EditTaskInput
): Promise<
  | { ok: true; ownersAvailable: boolean }
  | { ok: false; reason: "unauthorized" | "disabled" | "invalid" | "not_found" | "stale" | "not_member" | "error" }
> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx

    const parsed = editTaskSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const edit = parsed.data
    const timeZone = safeTimeZone(edit.timeZone)

    // A task may only be given to someone in this organisation. Checked before any write, whenever the
    // owner is being changed (an owner left as it was is not a new choice, and must not block a new wording).
    const newOwner = typeof edit.ownerId === "string" && edit.ownerId !== edit.was.ownerId ? edit.ownerId : null
    if (newOwner && !(await isOrgMember(admin, orgId, newOwner))) {
      return { ok: false, reason: "not_member" }
    }

    const result = await updateTask(admin, orgId, { ...edit, timeZone })
    if (result.status !== "ok") return { ok: false, reason: result.status }

    const notifyOwner = shouldNotifyOwner({ actorId: userId, before: result.ownerBefore, after: result.ownerAfter })
    // The email goes after the save, is not waited for, and can never make the save fail.
    if (notifyOwner && result.ownersAvailable && result.ownerAfter) {
      const ownerId = result.ownerAfter
      // after(): the server keeps running until the email has gone, without the save waiting for it.
      after(() =>
        notifyTaskAssigned(orgId, {
          actorId: userId,
          ownerId,
          text: edit.text,
          donorName: result.donorName,
          dueDay: edit.due,
        }).catch((e) => console.error(`${LOG} assignment email failed`, e))
      )
    }

    revalidatePath("/dashboard")
    return { ok: true, ownersAvailable: result.ownersAvailable }
  } catch (e) {
    console.error(`${LOG} update task failed`, e)
    return { ok: false, reason: "error" }
  }
}

/** Delete an open task. Finished tasks are history and are not deleted. Written to the audit log. */
export async function deleteTaskV2(
  input: DeleteTaskInput
): Promise<{ ok: true } | { ok: false; reason: "unauthorized" | "disabled" | "invalid" | "not_found" | "error" }> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx

    const parsed = deleteTaskSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const { kind, id } = parsed.data

    const result = await deleteTask(admin, orgId, { kind, id })
    if (result.status !== "ok") return { ok: false, reason: result.status }

    // The task is gone either way; a failed audit write is logged, never reported as a failed delete.
    try {
      await logAuditEvent({
        orgId,
        userId,
        action: "task.deleted",
        entityType: kind === "follow_up" ? "follow_up" : "todo",
        entityId: id,
        summary: `Deleted ${kind === "follow_up" ? "follow-up" : "to-do"} "${result.text}"`,
        details: { kind, text: result.text, donorId: result.donorId },
      })
    } catch (e) {
      console.error(`${LOG} audit of task delete failed`, e)
    }

    revalidatePath("/dashboard")
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} delete task failed`, e)
    return { ok: false, reason: "error" }
  }
}
