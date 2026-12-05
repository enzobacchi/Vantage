/**
 * v2 Reports: who may see and change a saved report, and how a stored row
 * becomes a list item. Pure. Mirrors GET / PATCH / DELETE in
 * app/api/reports/[id]/route.ts, which the phone app uses, so both agree:
 *
 * - seen by its maker; by everyone when `visibility` is "shared"; for
 *   "specific", by the people with a `report_shares` row; and by everyone when
 *   no maker is on record;
 * - changed by its maker, or by anyone when no maker is on record.
 */

import { classifyStored } from "./criteria"
import type { ReportListItem, StoredReport, Teammate, Visibility } from "./types"

export function canSee(
  report: { createdBy: string | null; visibility: Visibility },
  viewerId: string,
  sharedWith: string[]
): boolean {
  if (report.createdBy === null) return true
  if (report.createdBy === viewerId) return true
  if (report.visibility === "shared") return true
  if (report.visibility === "specific") return sharedWith.includes(viewerId)
  return false
}

export function canManage(report: { createdBy: string | null }, viewerId: string): boolean {
  return report.createdBy === null || report.createdBy === viewerId
}

export function toListItem(
  stored: StoredReport,
  ctx: { viewerId: string; team: Teammate[]; sharedWith: string[] }
): ReportListItem {
  const maker = stored.createdBy
  return {
    id: stored.id,
    title: stored.title,
    createdAt: stored.createdAt,
    madeBy: maker === null ? null : { userId: maker, name: ctx.team.find((t) => t.userId === maker)?.name ?? null },
    mine: maker !== null && maker === ctx.viewerId,
    canManage: canManage(stored, ctx.viewerId),
    visibility: stored.visibility,
    sharedWithCount: stored.visibility === "specific" ? ctx.sharedWith.length : 0,
    sharedWith: [...ctx.sharedWith],
    folderId: stored.folderId,
    kind: classifyStored(stored).kind,
  }
}

/** Newest first; ties by id so the order is stable. */
function newestFirst(a: ReportListItem, b: ReportListItem): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** Saved: the viewer's own and those with no maker. Shared: made by someone else. */
export function splitLists(items: ReportListItem[]): { saved: ReportListItem[]; shared: ReportListItem[] } {
  const saved: ReportListItem[] = []
  const shared: ReportListItem[] = []
  for (const item of items) {
    if (item.mine || item.madeBy === null) saved.push(item)
    else shared.push(item)
  }
  return { saved: saved.sort(newestFirst), shared: shared.sort(newestFirst) }
}
