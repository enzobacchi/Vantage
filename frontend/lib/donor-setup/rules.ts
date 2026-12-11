/**
 * "Fields and tags" on Donors: the rules and every sentence. Pure.
 *
 * Anyone on the team can use a tag and add one on the fly. Renaming, merging
 * and deleting tags, and everything about fields, is for owners and admins
 * (checked on the server).
 */

export interface ManagedTag {
  id: string
  name: string
  /** People with the tag. Null when the counts could not be read. */
  people: number | null
  /** Saved reports that name it. */
  reports: number
  /** Unsent draft emails whose group is this tag. */
  drafts: number
}

export type FieldType = "text" | "number" | "date" | "select"

export const FIELD_TYPES: readonly FieldType[] = ["text", "number", "date", "select"]

export interface ManagedField {
  id: string
  label: string
  type: FieldType
  options: string[]
}

export interface DonorSetup {
  tags: ManagedTag[]
  fields: ManagedField[]
  /** Owners and admins. Members see the lists as text. */
  canManage: boolean
}

export const TAG_NAME_MAX = 50
export const FIELD_LABEL_MAX = 60
export const FIELD_OPTION_MAX = 60
export const MAX_FIELDS = 20
export const MAX_FIELD_OPTIONS = 30

export const canManageSetup = (role: string | null | undefined): boolean => role === "owner" || role === "admin"

function clean(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null
  const text = raw.replace(/\s+/g, " ").trim()
  return text.length > 0 && text.length <= max ? text : null
}

export const cleanTagName = (raw: unknown): string | null => clean(raw, TAG_NAME_MAX)
export const cleanFieldLabel = (raw: unknown): string | null => clean(raw, FIELD_LABEL_MAX)

/** True when another tag already has this name, without regard to case (the database only catches exact matches). */
export function tagNameTaken(tags: readonly { id: string; name: string }[], name: string, exceptId?: string): boolean {
  const key = name.trim().toLowerCase()
  return tags.some((t) => t.id !== exceptId && t.name.trim().toLowerCase() === key)
}

/** The choices of "A choice of", one per line or separated by commas: trimmed, no repeats (case ignored), in the order typed. */
export function parseChoices(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(/[\n,]/)) {
    const choice = part.replace(/\s+/g, " ").trim()
    const key = choice.toLowerCase()
    if (!choice || seen.has(key)) continue
    seen.add(key)
    out.push(choice)
  }
  return out
}

/** Why these choices cannot be saved, or null. */
export function choicesProblem(choices: readonly string[]): string | null {
  if (choices.length === 0) return SETUP_WORDS.needChoices
  if (choices.length > MAX_FIELD_OPTIONS) return `Keep it to ${MAX_FIELD_OPTIONS} choices or fewer.`
  if (choices.some((c) => c.length > FIELD_OPTION_MAX)) return `Keep each choice to ${FIELD_OPTION_MAX} characters or fewer.`
  return null
}

// ── Words ───────────────────────────────────────────────────────────────────

export const SETUP_WORDS = {
  open: "Fields and tags",
  title: "Fields and tags",
  about: "Tags group people. Fields hold something extra about each person.",
  membersLine: "Only owners and admins can change these.",
  tags: "Tags",
  fields: "Fields",
  noTags: "No tags yet.",
  noFields: "No fields yet.",
  addTag: "Add a tag",
  add: "Add",
  rename: "Rename",
  merge: "Merge into…",
  delete: "Delete",
  edit: "Edit",
  save: "Save",
  cancel: "Cancel",
  empty: "Type a name first.",
  tagTooLong: `Keep the name to ${TAG_NAME_MAX} characters or fewer.`,
  mergeLabel: "Merge into",
  mergePick: "Choose a tag",
  mergeNoOther: "There is no other tag to merge into.",
  addField: "Add a field",
  fieldLabel: "Label",
  fieldType: "Type",
  fieldChoices: "Choices",
  fieldChoicesHelp: "One per line.",
  typeFixed: "The type can't be changed after you save.",
  typeFixedNow: "The type can't be changed.",
  needLabel: "Type a label first.",
  labelTooLong: `Keep the label to ${FIELD_LABEL_MAX} characters or fewer.`,
  needChoices: "Add at least one choice.",
  fieldsFull: `You have ${MAX_FIELDS} fields. Delete one to add another.`,
  fieldDelete: "The field disappears from profiles, imports and exports. What was typed in it stays stored but isn't shown anywhere.",
  loadFailed: "Couldn't load your fields and tags.",
  tryAgain: "Try again",
  failed: "Couldn't save that. Try again.",
  gone: "That one is no longer here.",
  forbidden: "Only owners and admins can change these.",
  notSetUp: "Merging tags isn't set up yet.",
} as const

/** "18 people", "1 person", "No one"; "" when the count is not known. */
export function peopleLine(people: number | null): string {
  if (people === null) return ""
  if (people === 0) return "No one"
  return people === 1 ? "1 person" : `${people.toLocaleString("en-US")} people`
}

export const tagExistsLine = (name: string): string => `There's already a tag called ${name}.`
export const fieldExistsLine = (label: string): string => `There's already a field called ${label}.`

const many = (n: number, one: string, more: string): string => (n === 1 ? `1 ${one}` : `${n.toLocaleString("en-US")} ${more}`)

/** The sentences above "Delete": what happens to people first, then to reports and drafts when any use the tag. */
export function tagDeleteLines(tag: Pick<ManagedTag, "people" | "reports" | "drafts">): string[] {
  const lines: string[] = []
  if (tag.people === null) lines.push("Everyone with this tag loses it. This can't be undone.")
  else if (tag.people === 0) lines.push("No one has this tag. This can't be undone.")
  else if (tag.people === 1) lines.push("1 person loses this tag. This can't be undone.")
  else lines.push(`${tag.people.toLocaleString("en-US")} people lose this tag. This can't be undone.`)
  if (tag.reports > 0) {
    lines.push(
      tag.reports === 1
        ? "1 saved report uses this tag and will come up empty."
        : `${tag.reports.toLocaleString("en-US")} saved reports use this tag and will come up empty.`
    )
  }
  if (tag.drafts > 0) {
    lines.push(
      tag.drafts === 1
        ? "1 draft email will ask for its group again."
        : `${tag.drafts.toLocaleString("en-US")} draft emails will ask for their group again.`
    )
  }
  return lines
}

export const deleteTagButton = (name: string): string => `Delete ${name}`

/** "Move 18 people from Board to Board members, then delete Board?" plus what follows for reports and drafts. */
export function mergeLines(from: Pick<ManagedTag, "name" | "people" | "reports" | "drafts">, intoName: string): string[] {
  const who =
    from.people === null
      ? "everyone"
      : from.people === 0
        ? null
        : many(from.people, "person", "people")
  const lines = [
    who === null
      ? `No one has ${from.name}. Delete it and keep ${intoName}?`
      : `Move ${who} from ${from.name} to ${intoName}, then delete ${from.name}?`,
  ]
  if (from.people !== 0) lines.push("People with both keep one.")
  const follow: string[] = []
  if (from.reports > 0) follow.push(many(from.reports, "saved report", "saved reports"))
  if (from.drafts > 0) follow.push(many(from.drafts, "draft email", "draft emails"))
  if (follow.length > 0) {
    lines.push(`${follow.join(" and ")} will use ${intoName} instead.`)
  }
  return lines
}

export const mergeButton = (intoName: string): string => `Merge into ${intoName}`

/** "Text", "Number", "Date", "A choice of: Yes, No, Maybe". */
export function fieldTypeLine(field: Pick<ManagedField, "type" | "options">): string {
  switch (field.type) {
    case "text":
      return "Text"
    case "number":
      return "Number"
    case "date":
      return "Date"
    case "select":
      return field.options.length > 0 ? `A choice of: ${field.options.join(", ")}` : "A choice"
  }
}

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  select: "A choice of…",
}

export const deleteFieldButton = (label: string): string => `Delete ${label}`

/** What the activity log keeps. */
export const setupAudit = {
  tagRenamed: (from: string, to: string): string => `Renamed the tag ${from} to ${to}`,
  tagMerged: (from: string, into: string, people: number): string =>
    `Merged the tag ${from} into ${into} (${many(people, "person", "people")} moved)`,
  tagDeleted: (name: string, people: number | null): string =>
    people && people > 0 ? `Deleted the tag ${name} (${many(people, "person", "people")} had it)` : `Deleted the tag ${name}`,
  fieldAdded: (label: string): string => `Added the field ${label}`,
  fieldChanged: (label: string): string => `Changed the field ${label}`,
  fieldDeleted: (label: string): string => `Deleted the field ${label}`,
}

// ── Address ─────────────────────────────────────────────────────────────────

/** The word in the address that asks Donors for the sheet; the list opens it once and removes the word. */
export const FIELDS_PARAM = "fields"
export const FIELDS_HREF = `/dashboard?view=donor-crm&${FIELDS_PARAM}=1`
