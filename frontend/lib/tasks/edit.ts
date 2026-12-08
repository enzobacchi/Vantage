/**
 * Input rules for editing and deleting a task, shared by the edit window and
 * the server action so both say the same thing.
 */

import { z } from "zod"

/** "YYYY-MM-DD" that names a real calendar day (no February 30th). */
export function isCalendarDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

export const TASK_TEXT_MAX = 500

export const taskTextSchema = z.string().trim().min(1).max(TASK_TEXT_MAX)
export const taskDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDay)
export const ownerIdSchema = z.string().uuid().nullable()
export const taskKindSchema = z.enum(["follow_up", "todo"])

/**
 * An edit. `ownerId` undefined means "leave the owner alone" (used when owners
 * are not available). `was` is what the browser showed when the window opened;
 * the server refuses to overwrite a task that no longer matches it.
 */
export const editTaskSchema = z.object({
  kind: taskKindSchema,
  id: z.string().uuid(),
  text: taskTextSchema,
  due: taskDaySchema,
  ownerId: ownerIdSchema.optional(),
  was: z.object({
    // What is stored may be longer than a new task is allowed to be (older follow-ups).
    text: z.string().max(20000),
    due: taskDaySchema,
    ownerId: ownerIdSchema.optional(),
  }),
  timeZone: z.string().max(100).optional(),
})
export type EditTaskInput = z.infer<typeof editTaskSchema>

export const deleteTaskSchema = z.object({ kind: taskKindSchema, id: z.string().uuid() })
export type DeleteTaskInput = z.infer<typeof deleteTaskSchema>

/** Field errors for the window, in the user's words. An empty object means fine. */
export function taskFormErrors(input: { text: string; due: string }): { text?: string; due?: string } {
  const errors: { text?: string; due?: string } = {}
  const text = input.text.trim()
  if (text === "") errors.text = "Say what needs doing."
  else if (text.length > TASK_TEXT_MAX) errors.text = `Keep it under ${TASK_TEXT_MAX} characters.`
  if (!taskDaySchema.safeParse(input.due).success) errors.due = "Pick a day."
  return errors
}

type Editable = { text: string; due: string; ownerId: string | null | undefined }

/** True when nothing the person can edit has changed (text compared trimmed), so Save can close without a request. */
export function isUnchanged(now: Editable, was: Editable): boolean {
  return now.text.trim() === was.text.trim() && now.due === was.due && now.ownerId === was.ownerId
}

/**
 * What to store in a follow-up's `content` when its text is edited. Capture
 * writes follow-ups with empty content, and that stays empty. Content that only
 * repeated the shown text (subject, else content) takes the new text. Anything
 * else holds separate notes and is left as it was.
 */
export function nextFollowUpContent(
  old: { subject: string | null; content: string | null },
  text: string
): string {
  const content = old.content ?? ""
  const shown = old.subject?.trim() || old.content?.trim() || ""
  if (content.trim() === "") return ""
  if (content.trim() === shown) return text
  return content
}
