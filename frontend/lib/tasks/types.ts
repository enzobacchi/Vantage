/**
 * Shapes for the Experience v2 Tasks screen. All days are local "YYYY-MM-DD"
 * strings in the viewer's time zone.
 *
 * Two kinds share one list: a follow-up is an `interactions` row of type
 * "task" (always about a donor); a to-do is an `org_todos` row (about no one).
 */

export type TaskKind = "follow_up" | "todo"

/** The one answer to "is it due?" that Home, the donor profile and Tasks share (see due.ts). */
export type DueState = "overdue" | "today" | "upcoming"

/** An open task as read from the database, before any wording is added. */
export interface TaskItem {
  /** `follow_up:<interactions.id>` or `todo:<org_todos.id>`: unique across both kinds. */
  key: string
  kind: TaskKind
  /** The row's own id in its table. */
  id: string
  /** What needs doing. Never empty. */
  text: string
  dueDay: string
  /** The person it is about; null for a to-do. */
  donor: { id: string; name: string } | null
  /** User id of whoever added it; null when unknown. */
  addedBy: string | null
  /** User id of who it is assigned to; null when no one (or when owners are not available). */
  ownerId: string | null
}

/** A task ready to show. */
export interface TaskRow extends TaskItem {
  state: DueState
  /** "Due today", "Due tomorrow", "Due December 12", "Due yesterday", "Was due November 4". */
  dueLabel: string
  /** The adder's name; null when unknown or not on the team any more. */
  addedByName: string | null
  /** "For you", "For Seho", "Added by Sam" or null (see `ownerWording`). */
  ownerLabel: string | null
}

export interface TaskGroup {
  state: DueState
  title: "Overdue" | "Today" | "Coming up"
  /** Every row of the group, in display order. The screen shows the first GROUP_CAP until asked for all. */
  rows: TaskRow[]
}

export interface TaskCounts {
  overdue: number
  today: number
  upcoming: number
  /** The earliest due day among the coming-up rows; null when there are none. */
  nextDueDay: string | null
}

export type TaskFilter = "everyone" | "mine"

/** A finished task in the "Done" list. */
export interface DoneItem {
  key: string
  kind: TaskKind
  id: string
  text: string
  donor: { id: string; name: string } | null
  dueDay: string
  /** The local day it was marked done. To-dos only: nothing records this for a follow-up. */
  doneDay: string | null
}
