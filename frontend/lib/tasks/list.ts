/**
 * Arranging open tasks for the Tasks screen. Pure: rows in, rows out.
 */

import { dueLabel, dueState } from "./due"
import { isMine, ownerWording } from "./owners"
import type {
  DoneItem,
  DueState,
  TaskCounts,
  TaskFilter,
  TaskGroup,
  TaskItem,
  TaskKind,
  TaskRow,
} from "./types"

export const GROUP_CAP = 25
export const DONE_LIMIT = 50

export function taskKey(kind: TaskKind, id: string): string {
  return `${kind}:${id}`
}

/** Adds state, wording, the adder's name and whose it is. `people` maps user id → name. */
export function buildTaskRows(
  items: readonly TaskItem[],
  opts: { today: string; people: Record<string, string>; userId: string }
): TaskRow[] {
  return items.map((item) => ({
    ...item,
    state: dueState(item.dueDay, opts.today),
    dueLabel: dueLabel(item.dueDay, opts.today),
    addedByName: item.addedBy === null ? null : (opts.people[item.addedBy] ?? null),
    ownerLabel: ownerWording(item, { userId: opts.userId, people: opts.people }),
  }))
}

/** "mine" keeps rows assigned to the viewer, and rows the viewer added that have no owner. */
export function filterTasks(rows: readonly TaskRow[], filter: TaskFilter, userId: string): TaskRow[] {
  return filter === "mine" ? rows.filter((r) => isMine(r, userId)) : [...rows]
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function name(a: string, b: string): number {
  return a.localeCompare(b, "en")
}

function byDay(a: TaskRow, b: TaskRow): number {
  return cmp(a.dueDay, b.dueDay)
}

/** Follow-ups before to-dos, then donor name. */
function byDonor(a: TaskRow, b: TaskRow): number {
  if (a.donor && !b.donor) return -1
  if (!a.donor && b.donor) return 1
  if (a.donor && b.donor) return name(a.donor.name, b.donor.name)
  return 0
}

function byTextThenKey(a: TaskRow, b: TaskRow): number {
  return name(a.text, b.text) || cmp(a.key, b.key)
}

const COMPARE: Record<DueState, (a: TaskRow, b: TaskRow) => number> = {
  overdue: (a, b) => byDay(a, b) || byTextThenKey(a, b),
  today: (a, b) => byDonor(a, b) || byTextThenKey(a, b),
  upcoming: (a, b) => byDay(a, b) || byDonor(a, b) || byTextThenKey(a, b),
}

const GROUPS: ReadonlyArray<{ state: DueState; title: TaskGroup["title"] }> = [
  { state: "overdue", title: "Overdue" },
  { state: "today", title: "Today" },
  { state: "upcoming", title: "Coming up" },
]

/** Non-empty groups only, in the order Overdue, Today, Coming up. */
export function groupTasks(rows: readonly TaskRow[]): TaskGroup[] {
  const groups: TaskGroup[] = []
  for (const { state, title } of GROUPS) {
    const inGroup = rows.filter((r) => r.state === state).sort(COMPARE[state])
    if (inGroup.length > 0) groups.push({ state, title, rows: inGroup })
  }
  return groups
}

export function countTasks(rows: readonly TaskRow[]): TaskCounts {
  const counts: TaskCounts = { overdue: 0, today: 0, upcoming: 0, nextDueDay: null }
  for (const r of rows) {
    counts[r.state] += 1
    if (r.state === "upcoming" && (counts.nextDueDay === null || r.dueDay < counts.nextDueDay)) {
      counts.nextDueDay = r.dueDay
    }
  }
  return counts
}

/** The rows a group shows: all when expanded, else the first GROUP_CAP. */
export function visibleRows(group: TaskGroup, expanded: boolean): TaskRow[] {
  return expanded ? group.rows : group.rows.slice(0, GROUP_CAP)
}

/** The pills and "Added by" appear only with two or more people on the team. */
export function showTeam(teamSize: number): boolean {
  return teamSize >= 2
}

/** Newest first by (doneDay ?? dueDay), then key; at most `limit`. */
export function mergeDone(items: readonly DoneItem[], limit: number = DONE_LIMIT): DoneItem[] {
  return [...items]
    .sort((a, b) => cmp(b.doneDay ?? b.dueDay, a.doneDay ?? a.dueDay) || cmp(a.key, b.key))
    .slice(0, Math.max(0, limit))
}
