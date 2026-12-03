/**
 * Where each person stands: the one label the donors list shows, and the
 * meter test the "Ready or close" suggestion uses. Pure; `today` is always
 * passed in. Rules: `design-system/vantage/pages/donors.md` → "Where they stand".
 */

import { addMonths } from "@/lib/home/week"

import type { FirstGift, IndexRow, MeterReading, Stand, StandContext, Standing } from "./types"

export const STAND_LABEL: Record<Stand, string> = {
  new: "New",
  none: "No gifts yet",
  slipping: "Slipping away",
  quiet: "Gone quiet",
  giving: "Giving",
}

export function toStandContext(today: string, standing: Standing): StandContext {
  return {
    today,
    firstGifts: standing.firstGifts,
    monthlyStopped: new Set(standing.monthlyStopped),
    meters: standing.meters,
  }
}

/** The first gift on record for a donor, when the context knows one. */
export function firstGiftOf(ctx: StandContext, donorId: string): FirstGift | null {
  return Object.prototype.hasOwnProperty.call(ctx.firstGifts, donorId) ? ctx.firstGifts[donorId] : null
}

export function standOf(row: IndexRow, ctx: StandContext): Stand {
  const { today } = ctx
  const first = firstGiftOf(ctx, row.id)
  if (first && first.date > addMonths(today, -6) && first.date <= today) return "new"

  const last = row.lastGiftDate
  if (last === null) return "none"

  if (ctx.monthlyStopped.has(row.id)) return "slipping"
  if (last > addMonths(today, -24) && last <= addMonths(today, -12)) return "slipping"
  if (last <= addMonths(today, -24)) return "quiet"
  return "giving"
}

/** Two thirds of full or more, with a real capacity. */
export function isReadyOrClose(m: MeterReading | null | undefined): boolean {
  return !!m && m.capacity > 0 && 3 * m.fill >= 2 * m.capacity
}
