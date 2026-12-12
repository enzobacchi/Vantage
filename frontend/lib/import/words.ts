/** Every sentence the import shows, and the file of rows that did not come in. Pure. */

import { toCsv } from "@/lib/csv"

import type { ImportMode } from "./columns"
import type { LabelType } from "./plan"
import { FIRST_DATA_ROW, type RowProblem } from "./rows"
import type { AmountProblem, DateProblem } from "./values"

export const NO_NAME = "The row has no name."
export const NO_PERSON = "The row has no name, email or ID to find the person by."
export const ALREADY_HERE = "This gift is already in Vantage."
export const UNREADABLE_FILE = "We couldn't read that file. Save it as CSV again, then bring that file in."
export const EMPTY_FILE = "The file needs a header row and at least one row under it."
export const OVER_LIMIT = "Your plan's donor limit was reached before this person."

/** "gift": the cell belongs to a person's gift (donors mode). "row": the cell is the row's (gift history). */
type Where = "gift" | "row"

export function amountProblemText(cell: string, problem: AmountProblem, where: Where): string {
  switch (problem) {
    case "empty":
      return where === "row" ? "The row has no amount." : "The gift has no amount."
    case "negative":
      return `"${cell}" is a refund or a negative amount.`
    case "zero":
      return "The amount is zero."
    case "decimals":
      return `"${cell}" has more than two decimal places.`
    case "too_large":
      return `"${cell}" is larger than Vantage accepts for one gift.`
    case "not_a_number":
      return `"${cell}" isn't an amount.`
  }
}

export function dateProblemText(cell: string, problem: DateProblem, where: Where): string {
  switch (problem) {
    case "empty":
      return where === "row" ? "The row has no date." : "The gift has no date."
    case "out_of_range":
      return `"${cell}" is before 1900 or more than a year from now.`
    case "not_a_date":
      return `"${cell}" isn't a date we can read. Write it like 3/15/2024.`
  }
}

export function noMatchText(identifier: string): string {
  return `No one in Vantage matches "${identifier}". Bring the person in first, or fix the row.`
}

export function sameNameText(name: string): string {
  return `More than one person is named "${name}". Add their email or ID to the row.`
}

export function sameEmailText(email: string): string {
  return `More than one person uses ${email}. Add their name or ID to the row.`
}

export function notSavedText(what: "person" | "gift", reason: string): string {
  return `The ${what} could not be saved: ${reason}`
}

/** Null when the file can be read; otherwise what to do about it. */
export function fileProblem(fileName: string): string | null {
  const name = fileName.toLowerCase()
  if (name.endsWith(".csv")) return null
  if (/\.(xlsx|xlsm|xls|numbers|ods)$/.test(name)) {
    return "That's an Excel file. In Excel choose File, Save As, CSV, then bring that file in."
  }
  return "Choose a CSV file (a spreadsheet saved as .csv)."
}

function count(n: number, one: string, many: string): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`
}

/** How many gifts and whole rows the problems cost. A row counts once however many problems it has. */
export function leftOut(problems: readonly RowProblem[]): { rows: number; gifts: number } {
  const rows = new Set<number>()
  const gifts = new Set<number>()
  for (const p of problems) {
    if (p.kind === "already") continue
    if (p.effect === "row") rows.add(p.row)
    else gifts.add(p.row)
  }
  for (const row of rows) gifts.delete(row)
  return { rows: rows.size, gifts: gifts.size }
}

/** The review step: what will come in, and what will not. */
export function reviewLines(
  mode: ImportMode,
  counts: { rows: number; people?: number; gifts: number },
  problems: readonly RowProblem[]
): { summary: string; warning: string | null } {
  const gifts = count(counts.gifts, "gift", "gifts")
  const summary =
    mode === "donors"
      ? counts.gifts > 0
        ? `${count(counts.people ?? 0, "person", "people")} and ${gifts} will be brought in.`
        : `${count(counts.people ?? 0, "person", "people")} will be brought in.`
      : `${gifts} will be brought in.`

  const out = leftOut(problems)
  const parts: string[] = []
  if (out.gifts > 0) parts.push(`${count(out.gifts, "gift", "gifts")} won't come in (the people still will)`)
  if (out.rows > 0) parts.push(`${count(out.rows, "row", "rows")} will be left out`)
  return { summary, warning: parts.length > 0 ? `${parts.join(", and ")}.` : null }
}

/** The button that starts the import. */
export function startLabel(mode: ImportMode, counts: { rows: number; people?: number; gifts: number }): string {
  return mode === "donors"
    ? `Bring in ${count(counts.people ?? 0, "person", "people")}`
    : `Bring in ${count(counts.gifts, "gift", "gifts")}`
}

export function progressLine(done: number, total: number): string {
  return `Bringing in ${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} rows…`
}

/** Shown while the screen waits before sending a batch again (see `msUntilSafeToResend`). */
export const WAITING_TO_RESEND =
  "Lost touch with Vantage for a moment. Waiting a minute before trying again, so nothing is added twice. Keep this page open."

/** The import stopped partway. `done` rows are saved; the rest are not. */
export function stoppedLine(done: number, total: number): string {
  if (done === 0) return "The import stopped before any rows were saved. Try again; nothing will be added twice."
  return `The import stopped after ${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} rows. Those rows are saved. Try again to bring in the rest; nothing will be added twice.`
}

/** Rows left out because the plan's donor limit was reached. */
export function limitLine(rows: number, planMaxDonors: number): string {
  return `${count(rows, "row was", "rows were")} left out because your plan allows ${planMaxDonors.toLocaleString("en-US")} donors. Choose a larger plan to bring in the rest.`
}

const LABEL_WORDS: Record<LabelType, [one: string, many: string, column: string]> = {
  fund: ["fund", "funds", "Fund"],
  campaign: ["campaign", "campaigns", "Campaign"],
  category: ["category", "categories", "Category"],
}
const NAMED_LABELS = 8

/** Funds, campaigns and categories a file names that Vantage does not have: before the import, or after it. */
export function newLabelsLine(
  labels: ReadonlyArray<{ type: LabelType; name: string }>,
  when: "before" | "after"
): string | null {
  if (labels.length === 0) return null
  const kinds = (["fund", "campaign", "category"] as const)
    .map((type) => [type, labels.filter((l) => l.type === type).length] as const)
    .filter(([, n]) => n > 0)
    .map(([type, n]) => count(n, LABEL_WORDS[type][0], LABEL_WORDS[type][1]))
  const what = kinds.length > 1 ? `${kinds.slice(0, -1).join(", ")} and ${kinds[kinds.length - 1]}` : kinds[0]
  const named = labels.slice(0, NAMED_LABELS).map((l) => l.name).join(", ")
  const names = labels.length > NAMED_LABELS ? `${named} and ${labels.length - NAMED_LABELS} more` : named
  return when === "before"
    ? labels.length === 1
      ? `This file names ${what} that isn't in Vantage yet. It will be added: ${names}.`
      : `This file names ${what} that aren't in Vantage yet. They will be added: ${names}.`
    : `Added ${what}: ${names}.`
}

/** More new names in one column than anyone means: almost always the wrong column. */
export function tooManyLabelsText(type: LabelType, limit: number): string {
  return `This file names more than ${limit} new ${LABEL_WORDS[type][1]}. Check which column is matched to ${LABEL_WORDS[type][2]}.`
}

/** What one whole import did, added up across its batches. */
export interface ImportTotals {
  peopleAdded: number
  peopleUpdated: number
  giftsAdded: number
  giftsAlready: number
  rowsLeftOut: number
  giftsLeftOut: number
}

/** The result, one short line per thing that happened. */
export function resultLines(t: ImportTotals): string[] {
  const lines: string[] = []
  if (t.peopleAdded > 0) lines.push(`${count(t.peopleAdded, "person", "people")} added`)
  if (t.peopleUpdated > 0) lines.push(`${count(t.peopleUpdated, "person", "people")} updated`)
  if (t.giftsAdded > 0) lines.push(`${count(t.giftsAdded, "gift", "gifts")} added`)
  if (lines.length === 0) lines.push("Nothing new to add")
  if (t.giftsAlready > 0) lines.push(`${count(t.giftsAlready, "gift was", "gifts were")} already in Vantage`)
  if (t.rowsLeftOut > 0) lines.push(`${count(t.rowsLeftOut, "row", "rows")} left out`)
  if (t.giftsLeftOut > 0) lines.push(`${count(t.giftsLeftOut, "gift", "gifts")} left out`)
  return lines
}

/** A cell a spreadsheet would run as a formula gets a leading single quote (as the donors export does). */
function guard(cell: string): string {
  return /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell
}

function whatHappened(problems: readonly RowProblem[]): string {
  if (problems.some((p) => p.effect === "row")) return "Row left out"
  if (problems.every((p) => p.kind === "already")) return "Already in Vantage"
  return "Gift left out, person kept"
}

/**
 * The rows that did not come in whole: row number, what happened, why, then the row exactly as
 * it was in the file, so it can be fixed and brought in again. One line per row, in file order.
 */
export function problemsCsv(
  headers: readonly string[],
  cells: readonly (readonly string[])[],
  problems: readonly RowProblem[]
): string {
  const byRow = new Map<number, RowProblem[]>()
  for (const p of problems) byRow.set(p.row, [...(byRow.get(p.row) ?? []), p])

  const lines = [...byRow.entries()]
    .sort(([a], [b]) => a - b)
    .map(([row, list]) => [
      row,
      whatHappened(list),
      guard(list.map((p) => p.message).join(" ")),
      ...headers.map((_, i) => guard(cells[row - FIRST_DATA_ROW]?.[i] ?? "")),
    ])
  return toCsv(["Row", "What happened", "Why", ...headers.map(guard)], lines)
}
