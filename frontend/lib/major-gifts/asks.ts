/**
 * Major gifts: asks (v1's opportunities) as the page names them. Pure; dates are
 * local "YYYY-MM-DD" days. Rules: `design-system/vantage/pages/major-gifts.md` → "Asks".
 */

import { money } from "@/lib/donor-profile/format"
import { fiscalYearOf, fiscalYearRange } from "@/lib/fiscal-year"
import { toCents } from "@/lib/home/derive"
import { localDate } from "@/lib/home/week"

import type { AskRow, AskStage, AskStatus, FiscalYearWindow } from "./types"

export const ASK_STATUSES: readonly AskStatus[] = [
  "identified",
  "qualified",
  "solicited",
  "committed",
  "closed_won",
  "closed_lost",
]

export const OPEN_STAGES: readonly ("planning" | "asked" | "promised")[] = ["planning", "asked", "promised"]

export const STAGE_ORDER: readonly AskStage[] = ["planning", "asked", "promised", "received", "declined"]

export const STAGE_LABEL: Record<AskStage, string> = {
  planning: "Planning",
  asked: "Asked",
  promised: "Promised",
  received: "Received",
  declined: "Declined",
}

export function isOpenStatus(status: AskStatus): boolean {
  return status !== "closed_won" && status !== "closed_lost"
}

export function stageOf(status: AskStatus): AskStage {
  switch (status) {
    case "identified":
    case "qualified":
      return "planning"
    case "solicited":
      return "asked"
    case "committed":
      return "promised"
    case "closed_won":
      return "received"
    case "closed_lost":
      return "declined"
  }
}

/** The status a stage is stored as. Planning is stored as To Contact. */
export function statusForStage(stage: AskStage): AskStatus {
  switch (stage) {
    case "planning":
      return "identified"
    case "asked":
      return "solicited"
    case "promised":
      return "committed"
    case "received":
      return "closed_won"
    case "declined":
      return "closed_lost"
  }
}

/** The status to save for a chosen stage; null when the stage is unchanged (a qualified ask stays qualified). */
export function statusChange(current: AskStatus, chosen: AskStage): AskStatus | null {
  return stageOf(current) === chosen ? null : statusForStage(chosen)
}

/** Moving from an open stage to Received or Declined offers the record-ask window. */
export function shouldOfferRecordAsk(from: AskStatus, to: AskStatus): boolean {
  return isOpenStatus(from) && !isOpenStatus(to)
}

/**
 * The day a closed ask counts as closed: the close date, else the expected date, else
 * the day it was created. Null while open. Instants are read in the viewer's time zone.
 */
export function closedOnOf(
  a: { status: AskStatus; closedAt: string | null; expectedDate: string | null; createdAt: string },
  timeZone: string
): string | null {
  if (isOpenStatus(a.status)) return null
  if (a.closedAt) return localDate(a.closedAt, timeZone)
  if (a.expectedDate) return a.expectedDate.slice(0, 10)
  return localDate(a.createdAt, timeZone)
}

// ── Fiscal year ─────────────────────────────────────────────────────────────

/** The organisation's fiscal year that holds `today`, inclusive. A start month outside 1 to 12 counts as January. */
export function fiscalYearWindow(today: string, startMonth: number): FiscalYearWindow {
  const month = Number.isInteger(startMonth) && startMonth >= 1 && startMonth <= 12 ? startMonth : 1
  const year = fiscalYearOf(new Date(`${today}T12:00:00Z`), month)
  const { start, end } = fiscalYearRange(year, month)
  return { start, end, startsInJanuary: month === 1 }
}

export function inWindow(day: string | null, fy: FiscalYearWindow): boolean {
  return day !== null && day >= fy.start && day <= fy.end
}

// ── Summary ─────────────────────────────────────────────────────────────────

export interface StageGroup {
  count: number
  /** Dollars, added in cents. */
  total: number
  rows: AskRow[]
}

const text = (a: string, b: string): number => a.localeCompare(b, "en")

function openOrder(a: AskRow, b: AskRow): number {
  if (a.expectedDate !== b.expectedDate) {
    if (a.expectedDate === null) return 1
    if (b.expectedDate === null) return -1
    return a.expectedDate < b.expectedDate ? -1 : 1
  }
  return b.amount - a.amount || text(a.donorName, b.donorName) || text(a.id, b.id)
}

function closedOrder(a: AskRow, b: AskRow): number {
  const ad = a.closedOn ?? ""
  const bd = b.closedOn ?? ""
  if (ad !== bd) return ad < bd ? 1 : -1
  return b.amount - a.amount || text(a.donorName, b.donorName) || text(a.id, b.id)
}

function group(rows: AskRow[], order: (a: AskRow, b: AskRow) => number): StageGroup {
  const sorted = [...rows].sort(order)
  return { count: sorted.length, total: sorted.reduce((sum, r) => sum + toCents(r.amount), 0) / 100, rows: sorted }
}

export function summariseAsks(
  asks: readonly AskRow[],
  fy: FiscalYearWindow
): {
  open: Record<"planning" | "asked" | "promised", StageGroup>
  received: StageGroup
  declined: StageGroup
  openCount: number
  openTotal: number
} {
  const open = {
    planning: group(asks.filter((a) => stageOf(a.status) === "planning"), openOrder),
    asked: group(asks.filter((a) => stageOf(a.status) === "asked"), openOrder),
    promised: group(asks.filter((a) => stageOf(a.status) === "promised"), openOrder),
  }
  const closedIn = (stage: AskStage): AskRow[] => asks.filter((a) => stageOf(a.status) === stage && inWindow(a.closedOn, fy))
  const openCents = OPEN_STAGES.reduce((sum, s) => sum + Math.round(open[s].total * 100), 0)
  return {
    open,
    received: group(closedIn("received"), closedOrder),
    declined: group(closedIn("declined"), closedOrder),
    openCount: OPEN_STAGES.reduce((sum, s) => sum + open[s].count, 0),
    openTotal: openCents / 100,
  }
}

/** "2 asks · $250,000", "1 ask · $25,000". */
export function stageTotalLine(g: { count: number; total: number }): string {
  return `${g.count.toLocaleString("en-US")} ${g.count === 1 ? "ask" : "asks"} · ${money(g.total)}`
}

export function receivedLabel(fy: FiscalYearWindow): string {
  return fy.startsInJanuary ? "Received this year" : "Received this fiscal year"
}

export function declinedLabel(fy: FiscalYearWindow): string {
  return fy.startsInJanuary ? "Declined this year" : "Declined this fiscal year"
}
