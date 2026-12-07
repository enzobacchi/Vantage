import { DEFAULT_TOUCHPOINT_KINDS, type TouchpointKind } from "@/lib/meter/rules"

/**
 * "Points per touchpoint": owners and admins change how many points each
 * kind of touchpoint is worth for their organisation. Pure rules and words;
 * the database lives in `points-service.ts`, the actions in
 * `app/actions/frame-extras.ts`.
 *
 * An organisation's choice is stored as an override row in
 * `org_touchpoint_kinds`. Setting a kind back to its default removes the
 * override when the row existed only to change its points, so the table
 * holds only real differences. Changes apply to touchpoints logged from now
 * on: points are written onto each touchpoint when it is logged.
 */

export const POINTS_MIN = 0
export const POINTS_MAX = 100

/** Never shown in the window: tasks are not touchpoints, and mass sends stay at 0 so one send cannot fill every meter. */
export const NOT_LISTED: ReadonlySet<string> = new Set(["task", "bulk_email", "receipt"])

export const INVALID_POINTS = "Use a whole number from 0 to 100."
export const SAVED_TOAST = "Saved. New touchpoints use these points."
export const MEMBER_LINE = "An owner or admin can change this."

export type PointsRow = {
  key: string
  label: string
  points: number
  /** The built-in default; null for a kind of the organisation's own. */
  defaultPoints: number | null
}

export type PointsChange = { key: string; label: string; before: number; after: number }

/** A row of `org_touchpoint_kinds` as stored. */
export type StoredKind = {
  key: string
  label: string
  base_type: string
  points: number
  sort_order: number
  archived: boolean
}

export type WritePlan = {
  upserts: Array<{ key: string; label: string; base_type: string; points: number }>
  deletes: string[]
}

const defaultOf = (key: string): TouchpointKind | undefined =>
  DEFAULT_TOUCHPOINT_KINDS.find((k) => k.key === key)

const listable = (kind: TouchpointKind): boolean => !NOT_LISTED.has(kind.key) && kind.baseType !== "task"

/** The window's rows: default kinds in their built-in order, then the organisation's own in the order given. */
export function listedRows(kinds: readonly TouchpointKind[]): PointsRow[] {
  const byKey = new Map(kinds.map((k) => [k.key, k]))
  const rows: PointsRow[] = []
  for (const d of DEFAULT_TOUCHPOINT_KINDS) {
    const kind = byKey.get(d.key)
    if (!kind || !listable(kind)) continue
    rows.push({ key: kind.key, label: kind.label, points: kind.points, defaultPoints: d.points })
  }
  for (const kind of kinds) {
    if (defaultOf(kind.key) || !listable(kind)) continue
    rows.push({ key: kind.key, label: kind.label, points: kind.points, defaultPoints: null })
  }
  return rows
}

/** A whole number from 0 to 100, as a number or digits only; anything else is null. */
export function parsePoints(raw: unknown): number | null {
  let value: number
  if (typeof raw === "number") {
    value = raw
  } else if (typeof raw === "string") {
    const text = raw.trim()
    if (!/^\d+$/.test(text)) return null
    value = Number(text)
  } else {
    return null
  }
  if (!Number.isInteger(value) || value < POINTS_MIN || value > POINTS_MAX) return null
  return value
}

/** What changed, against rows read on the server; keys not in `rows` are ignored. */
export function changesFrom(rows: readonly PointsRow[], next: Record<string, number>): PointsChange[] {
  const changes: PointsChange[] = []
  for (const row of rows) {
    if (!Object.prototype.hasOwnProperty.call(next, row.key)) continue
    const after = next[row.key]
    if (after === row.points) continue
    changes.push({ key: row.key, label: row.label, before: row.points, after })
  }
  return changes
}

/**
 * The writes for a set of changes. Back to the default with a stored row that
 * matches the default in everything but points → delete it; back to the
 * default with no row → nothing; otherwise upsert, keeping a stored row's
 * label and base type. A kind with no default is never deleted.
 */
export function writePlan(
  changes: readonly PointsChange[],
  stored: readonly StoredKind[],
  kinds: readonly TouchpointKind[]
): WritePlan {
  const plan: WritePlan = { upserts: [], deletes: [] }
  for (const c of changes) {
    const d = defaultOf(c.key)
    const row = stored.find((s) => s.key === c.key)
    if (d && c.after === d.points) {
      if (!row) continue
      const onlyPoints =
        row.label === d.label && row.base_type === d.baseType && !row.archived && row.sort_order === 0
      if (onlyPoints) {
        plan.deletes.push(c.key)
        continue
      }
    }
    if (row) {
      plan.upserts.push({ key: c.key, label: row.label, base_type: row.base_type, points: c.after })
      continue
    }
    const kind = kinds.find((k) => k.key === c.key) ?? d
    if (!kind) continue
    plan.upserts.push({ key: c.key, label: kind.label, base_type: kind.baseType, points: c.after })
  }
  return plan
}

/** One line for the audit log, e.g. "Points changed: Coffee or meal 50 → 40, Call 15 → 20". */
export function auditSummary(changes: readonly PointsChange[]): string {
  return `Points changed: ${changes.map((c) => `${c.label} ${c.before} → ${c.after}`).join(", ")}`
}
