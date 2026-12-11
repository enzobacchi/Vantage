/**
 * "Funds and categories" on Giving: the rules and every sentence. Pure.
 *
 * Anyone on the team can use a fund or category and add one on the fly.
 * Renaming, reordering and deleting is for owners and admins (checked on the
 * server). Campaigns are not managed here: they have their own screen.
 */

export type ManagedKind = "fund" | "category"

export const MANAGED_KINDS: readonly ManagedKind[] = ["fund", "category"]

export interface ManagedOption {
  id: string
  name: string
  /** Gifts that use it, all time. Null when the count could not be read. */
  gifts: number | null
}

export interface ManagedOptions {
  funds: ManagedOption[]
  categories: ManagedOption[]
  /** Owners and admins. Members see the lists as text. */
  canManage: boolean
  quickBooksConnected: boolean
}

export const OPTION_NAME_MAX = 100

export const canManageOptions = (role: string | null | undefined): boolean => role === "owner" || role === "admin"

/** The name as it will be stored, or null when there is nothing to store. */
export function cleanOptionName(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const name = raw.replace(/\s+/g, " ").trim()
  return name.length > 0 && name.length <= OPTION_NAME_MAX ? name : null
}

/** True when another label in the list already has this name, without regard to case. */
export function nameTaken(list: readonly { id: string; name: string }[], name: string, exceptId?: string): boolean {
  const key = name.trim().toLowerCase()
  return list.some((o) => o.id !== exceptId && o.name.trim().toLowerCase() === key)
}

/** The ids in their new order after moving one up or down; null when it is already at that end or not in the list. */
export function movedOrder(ids: readonly string[], id: string, direction: "up" | "down"): string[] | null {
  const from = ids.indexOf(id)
  if (from < 0) return null
  const to = direction === "up" ? from - 1 : from + 1
  if (to < 0 || to >= ids.length) return null
  const next = [...ids]
  next[from] = ids[to]
  next[to] = ids[from]
  return next
}

/**
 * What `qb_name` should hold after a rename. The first rename of a fund keeps
 * the name it had, which is the one QuickBooks still sends; later renames never
 * overwrite it. A change of case or spacing alone keeps nothing (the sync
 * already matches without regard to case). Categories never have one.
 */
export function qbNameAfterRename(args: {
  kind: ManagedKind
  qbName: string | null
  oldName: string
  newName: string
}): string | null {
  if (args.kind !== "fund") return null
  if (args.qbName && args.qbName.trim()) return args.qbName
  const before = args.oldName.trim()
  if (!before || before.toLowerCase() === args.newName.trim().toLowerCase()) return null
  return before
}

// ── Words ───────────────────────────────────────────────────────────────────

const WORD: Record<ManagedKind, string> = { fund: "fund", category: "category" }

/** What a gift shows once its label is gone, as the Giving list words it. */
const NONE: Record<ManagedKind, string> = { fund: "No fund yet", category: "No category" }

export const OPTIONS_WORDS = {
  open: "Funds and categories",
  title: "Funds and categories",
  about: "The order here is the order in every fund and category picker.",
  membersLine: "Only owners and admins can change these.",
  funds: "Funds",
  categories: "Categories",
  noFunds: "No funds yet.",
  noCategories: "No categories yet.",
  addFund: "Add a fund",
  addCategory: "Add a category",
  add: "Add",
  rename: "Rename",
  moveUp: "Move up",
  moveDown: "Move down",
  delete: "Delete",
  save: "Save",
  cancel: "Cancel",
  campaignsLine: "Campaigns have their own screen.",
  campaignsLink: "Open Campaigns",
  quickBooksLine: "If QuickBooks still uses this fund, it will come back on the next sync.",
  loadFailed: "Couldn't load your funds and categories.",
  tryAgain: "Try again",
  failed: "Couldn't save that. Try again.",
  notSetUp: "Changing the order isn't set up yet.",
  gone: "That one is no longer here.",
  forbidden: "Only owners and admins can change these.",
  changed: "This list changed while you were looking at it. Here it is now.",
  tooLong: `Keep the name to ${OPTION_NAME_MAX} characters or fewer.`,
  empty: "Type a name first.",
} as const

export const kindWord = (kind: ManagedKind): string => WORD[kind]

/** "41 gifts", "1 gift", "No gifts"; "" when the count is not known. */
export function giftsLine(gifts: number | null): string {
  if (gifts === null) return ""
  if (gifts === 0) return "No gifts"
  return gifts === 1 ? "1 gift" : `${gifts.toLocaleString("en-US")} gifts`
}

/** "There's already a fund called General." */
export const existsLine = (kind: ManagedKind, name: string): string => `There's already a ${WORD[kind]} called ${name}.`

/** The sentence above the red button. */
export function deleteLine(kind: ManagedKind, name: string, gifts: number | null): string {
  if (gifts === null) return `Gifts that use ${name} will show ${NONE[kind]}. This can't be undone.`
  if (gifts === 0) return `No gifts use ${name}. This can't be undone.`
  if (gifts === 1) return `1 gift uses ${name}. It'll show ${NONE[kind]}. This can't be undone.`
  return `${gifts.toLocaleString("en-US")} gifts use ${name}. They'll show ${NONE[kind]}. This can't be undone.`
}

export const deleteButton = (name: string): string => `Delete ${name}`

/** What the activity log keeps. */
export const auditLine = {
  renamed: (kind: ManagedKind, from: string, to: string): string => `Renamed the ${WORD[kind]} ${from} to ${to}`,
  deleted: (kind: ManagedKind, name: string, gifts: number | null): string =>
    gifts && gifts > 0
      ? `Deleted the ${WORD[kind]} ${name} (${gifts.toLocaleString("en-US")} ${gifts === 1 ? "gift" : "gifts"} now have none)`
      : `Deleted the ${WORD[kind]} ${name}`,
  reordered: (kind: ManagedKind): string => `Changed the order of ${kind === "fund" ? "funds" : "categories"}`,
}

// ── Address ─────────────────────────────────────────────────────────────────

/** The word in the address that asks Giving for the sheet; Giving opens it once and removes the word. */
export const FUNDS_PARAM = "funds"
export const FUNDS_HREF = `/dashboard?view=donations&${FUNDS_PARAM}=1`
