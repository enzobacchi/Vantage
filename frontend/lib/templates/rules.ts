/**
 * "Templates" on Mailings: saved emails for one person or a small group, sent
 * from someone's own Gmail through the Write window. The rules and every
 * sentence. Pure.
 *
 * Anyone on the team can use a template and add one. Editing and deleting is
 * for owners and admins (checked on the server).
 */

import { BLANKS, blankToken, checkBlanks, type BlankName } from "@/lib/email/blanks"
import { mailingDate } from "@/lib/mailings/format"

export interface TemplateRow {
  id: string
  name: string
  subject: string
  body: string
  /** When it was last saved, as stored. */
  updatedAt: string
}

export interface TemplatesData {
  templates: TemplateRow[]
  /** Owners and admins. Members see the list and can add one. */
  canManage: boolean
}

export interface TemplateInput {
  name: string
  subject: string
  body: string
}

export type TemplateField = keyof TemplateInput
export interface TemplateProblem {
  field: TemplateField
  message: string
}

export const TEMPLATE_NAME_MAX = 100
export const TEMPLATE_SUBJECT_MAX = 150
export const TEMPLATE_BODY_MAX = 10_000

export const canManageTemplates = (role: string | null | undefined): boolean => role === "owner" || role === "admin"

// ── Words ───────────────────────────────────────────────────────────────────

export const TEMPLATES_WORDS = {
  tab: "Templates",
  about: "Saved emails for one person or a small group, sent from your own Gmail.",
  membersLine: "Only owners and admins can change these.",
  add: "New template",
  none: "No templates yet.",
  noneHint: "Save an email you write often, then pick it when you write to someone.",
  edit: "Edit",
  delete: "Delete",
  newTitle: "New template",
  editTitle: "Edit template",
  sheetAbout: "Pick it in the Write window on a profile or the donors list.",
  name: "Name",
  nameHint: "Only your team sees this.",
  subject: "Subject",
  body: "Message",
  blanksLabel: "Add a blank. It is filled in when the email is sent.",
  save: "Save template",
  saving: "Saving…",
  cancel: "Cancel",
  needName: "Give the template a name.",
  needSubject: "Add a subject.",
  needBody: "Write the message.",
  nameTooLong: `Keep the name to ${TEMPLATE_NAME_MAX} characters or fewer.`,
  subjectTooLong: `Keep the subject to ${TEMPLATE_SUBJECT_MAX} characters or fewer.`,
  bodyTooLong: `Keep the message to ${TEMPLATE_BODY_MAX.toLocaleString("en-US")} characters or fewer.`,
  loadFailed: "Couldn't load your templates.",
  tryAgain: "Try again",
  failed: "Couldn't save that. Try again.",
  deleteFailed: "Couldn't delete that. Try again.",
  notSetUp: "Adding more templates isn't set up yet.",
  gone: "That template is no longer here.",
  forbidden: "Only owners and admins can change these.",
  saved: "Template saved",
  deleted: "Template deleted",
  loading: "Loading templates",
  listLabel: "Templates",
  unsaved: "You have changes that aren't saved.",
  keepEditing: "Keep editing",
  closeAnyway: "Close without saving",
  manage: "Manage templates",
  filledWhenSent: "Blanks like {{org_name}} are filled in when it's sent.",
} as const

/** What each blank's button says, in the order they are offered. */
export const BLANK_BUTTONS: readonly { name: BlankName; label: string; token: string }[] = BLANKS.map((name) => ({
  name,
  label: { donor_name: "Their name", org_name: "Your organisation", date: "Today's date" }[name],
  token: blankToken(name),
}))

/** "Edited December 4"; the year is added when it is not this one. */
export const editedLine = (updatedAt: string, nowIso: string, timeZone: string): string =>
  `Edited ${mailingDate(updatedAt, nowIso, timeZone)}`

/** "There's already a template called Thank you." */
export const existsLine = (name: string): string => `There's already a template called ${name}.`

/** The sentence above the red button. */
export const deleteLine = (name: string): string =>
  `Delete ${name}? Emails already sent stay as they are. This can't be undone.`

export const deleteButton = (name: string): string => `Delete ${name}`

/** What the activity log keeps. */
export const auditLine = {
  created: (name: string): string => `Added the email template ${name}`,
  changed: (from: string, to: string): string =>
    from === to ? `Changed the email template ${to}` : `Changed the email template ${from}, now called ${to}`,
  deleted: (name: string): string => `Deleted the email template ${name}`,
}

// ── Rules ───────────────────────────────────────────────────────────────────

/** True when another template already has this name, without regard to case. */
export function templateNameTaken(
  list: readonly { id: string; name: string }[],
  name: string,
  exceptId?: string,
): boolean {
  const key = name.trim().toLowerCase()
  return list.some((t) => t.id !== exceptId && t.name.trim().toLowerCase() === key)
}

/**
 * The template as it will be stored, or what is wrong with it, in the order of
 * the form. A blank Vantage does not know is refused here, when the template is
 * saved, so a typo is caught long before it could stop a send.
 */
export function checkTemplate(
  raw: unknown,
): { ok: true; value: TemplateInput } | { ok: false; problems: TemplateProblem[] } {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const text = (v: unknown): string | null => (typeof v === "string" ? v : null)
  const rawName = text(record.name)
  const rawSubject = text(record.subject)
  const rawBody = text(record.body)

  const name = (rawName ?? "").replace(/\s+/g, " ").trim()
  const subject = (rawSubject ?? "").replace(/\s+/g, " ").trim()
  const body = (rawBody ?? "").replace(/\r\n/g, "\n").trim()

  const W = TEMPLATES_WORDS
  const problems: TemplateProblem[] = []

  if (!name) problems.push({ field: "name", message: W.needName })
  else if (name.length > TEMPLATE_NAME_MAX) problems.push({ field: "name", message: W.nameTooLong })

  if (!subject) problems.push({ field: "subject", message: W.needSubject })
  else if (subject.length > TEMPLATE_SUBJECT_MAX) problems.push({ field: "subject", message: W.subjectTooLong })
  else {
    const blanks = checkBlanks(subject, "", "template")
    if (!blanks.ok) problems.push({ field: "subject", message: blanks.sentence })
  }

  if (!body) problems.push({ field: "body", message: W.needBody })
  else if (body.length > TEMPLATE_BODY_MAX) problems.push({ field: "body", message: W.bodyTooLong })
  else {
    const blanks = checkBlanks("", body, "template")
    if (!blanks.ok) problems.push({ field: "body", message: blanks.sentence })
  }

  if (problems.length > 0) return { ok: false, problems }
  return { ok: true, value: { name, subject, body } }
}

/**
 * The text with something put in at the cursor (or over the selection), and where the cursor goes
 * next. A selection of the whole field counts as no cursor and adds to the end: a browser selects
 * a whole one-line field when it is reached with Tab, and a blank button must not wipe the subject.
 */
export function insertAt(
  text: string,
  insert: string,
  selectionStart: number | null,
  selectionEnd: number | null,
): { text: string; cursor: number } {
  const clamp = (n: number) => Math.min(Math.max(n, 0), text.length)
  let start = selectionStart === null ? text.length : clamp(selectionStart)
  let end = selectionEnd === null ? start : Math.max(start, clamp(selectionEnd))
  if (text.length > 0 && start === 0 && end === text.length) start = end = text.length
  return { text: text.slice(0, start) + insert + text.slice(end), cursor: start + insert.length }
}

// ── Address ─────────────────────────────────────────────────────────────────

/** Where "Manage templates" and the old Settings address lead. */
export const TEMPLATES_HREF = "/dashboard/mailings?tab=templates"
