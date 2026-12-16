/** Every word the lists feature puts on screen. Pure: no React, no I/O. */

import type { ReportListItem } from "@/lib/reports-v2/types"

export const LIST_WORDS = {
  button: "Lists",
  newListName: "New list",
  everyone: "Everyone",
  findAList: "Find a list",
  yourLists: "Your lists",
  sharedWithYou: "Shared with you",
  newList: "New list",
  allReports: "All reports",
  pickerError: "Couldn't load your lists.",
  tryAgain: "Try again",
  noListsTitle: "No lists yet.",
  noListsBody: "A list is a group of people you choose, with the columns you want. It shows in Reports too.",
  columns: "Columns",
  columnsHint: "Person is always shown. Pick up to 8.",
  columnsLimit: "That's 8. Untick one to add another.",
  usualColumns: "Put back the usual columns",
  groups: { giving: "Giving", relationship: "Relationship", contact: "Contact" },
  /** In Columns, for owners and admins when the organisation has no fields: the middle is a button to the Fields and tags sheet. */
  noFields: { before: "Your own fields show here. Add one in ", after: "." },
  saveAs: "Save as a list",
  saveChanges: "Save changes",
  saveCopy: "Save a copy",
  undo: "Undo changes",
  more: "More",
  moreLabel: "More for this list",
  showEveryone: "Show everyone",
  changeWho: "Change who is on it",
  rename: "Rename",
  share: "Share",
  exportList: "Export this list",
  /** A list that may be incomplete states no count, here either. */
  exportedNoCount: "Exported this list.",
  exportError: "Couldn't export. Try again.",
  delete: "Delete",
  placeholder: "a name, in this list",
  whoTitle: "Who is on this list",
  whoDescription: "Everyone who matches all of these. Leave it empty for everyone.",
  whoSubmit: "Show these people",
  nameTitle: "Name this list",
  nameLabel: "Name",
  nameInvalid: "Enter a name of 1 to 120 characters.",
  saving: "Saving…",
  /** In "Who is on this list", at the limit; the number is the limit itself. */
  whoAtMost: (max: number) => `That is the most a list can hold (${max}).`,
  save: "Save",
  cancel: "Cancel",
  saved: "Saved.",
  savedShared: "Saved. Everyone who can see this list sees the change.",
  goBack: "Go back",
  gone: "That list is no longer here.",
  loadError: "Couldn't load that list. Try again.",
  saveError: "Couldn't save that. Try again.",
  emptyTitle: "No one is on this list right now.",
  emptyBody: "People join it as they match.",
  noMatchTitle: "No one on this list matches that.",
  showWholeList: "Show the whole list",
  attentionTitle: "This list needs attention.",
  attentionBody: "It uses a tag, teammate or field that is no longer here, so it shows no one until that is fixed.",
  incomplete: "This list may be incomplete: Vantage reads 5,000 people at a time for this kind of question.",
  noGift: "No gift on record",
  noTags: "No tags",
} as const

const num = (n: number) => n.toLocaleString("en-US")

export function countLine(n: number): string {
  return `${num(n)} on this list`
}

export const incompleteLine = LIST_WORDS.incomplete

export function droppedLine(n: number): string {
  return n === 1
    ? "1 column on this list is no longer available and was left out."
    : `${num(n)} columns on this list are no longer available and were left out.`
}

export function savedToast(name: string): string {
  return `Saved “${name}”. Only you can see it until you share it.`
}

export function deletedToast(name: string): string {
  return `Deleted “${name}”.`
}

export function leftToast(name: string): string {
  return `Left “${name}” without saving.`
}

export function exportedToast(n: number): string {
  return n === 1 ? "Exported 1 person" : `Exported ${num(n)} people`
}

export function copyName(name: string): string {
  return `Copy of ${name}`.slice(0, 120)
}

const BUTTON_MAX = 28

export function buttonLabel(name: string | null): string {
  if (name === null) return LIST_WORDS.button
  return name.length > BUTTON_MAX ? `${name.slice(0, BUTTON_MAX - 1)}…` : name
}

export function buttonAccessibleName(name: string | null): string {
  return name === null ? LIST_WORDS.button : `${LIST_WORDS.button}, ${name} chosen`
}

export function barRegionLabel(name: string): string {
  return `List: ${name}`
}

export function sharingLabel(item: Pick<ReportListItem, "visibility" | "sharedWithCount">): string {
  if (item.visibility === "private") return "Only me"
  if (item.visibility === "shared") return "Everyone on the team"
  return `Shared with ${num(item.sharedWithCount)}`
}

/** The maker's first name, or null when it is not known. */
function makerFirstName(item: ReportListItem): string | null {
  const first = item.madeBy?.name?.trim().split(/\s+/)[0]
  return first ? first : null
}

export function pickerLine(item: ReportListItem): string {
  if (item.mine || item.madeBy === null) return sharingLabel(item)
  return `Made by ${makerFirstName(item) ?? "a teammate"}`
}

export function madeLine(item: ReportListItem): string {
  if (item.mine) return `Made by you · ${sharingLabel(item)}`
  if (item.madeBy === null) return sharingLabel(item)
  return `Made by ${makerFirstName(item) ?? "a teammate"} · Shared with you`
}

export function askMakerLine(item: ReportListItem): string {
  const first = makerFirstName(item)
  return first ? `Ask ${first} to fix it.` : "Ask the person who made it to fix it."
}
