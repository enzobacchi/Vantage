/** The suggestion row on the donors list: labels, which show, and what each one keeps. */

import { yearOf } from "@/lib/donor-profile/format"

import { firstGiftOf, isReadyOrClose, standOf } from "./stand"
import type { ChipKey, IndexRow, StandContext } from "./types"

export const CHIP_LABEL: Record<ChipKey, string> = {
  everyone: "Everyone",
  biggest_givers: "Biggest givers",
  lapsed_this_year: "Gave last year, not yet this year",
  first_this_month: "First gift this month",
  ready_or_close: "Ready or close to an ask",
  slipping: "Slipping away",
}

const ORDER: readonly ChipKey[] = ["everyone", "biggest_givers", "lapsed_this_year", "first_this_month", "ready_or_close", "slipping"]

export function visibleChips(features: { meter: boolean }): ChipKey[] {
  return ORDER.filter((key) => key !== "ready_or_close" || features.meter)
}

export function chipMatches(chip: ChipKey, row: IndexRow, ctx: StandContext): boolean {
  switch (chip) {
    case "everyone":
      return true
    case "biggest_givers":
      // Everyone who has given, listed biggest first (the order is `defaultSortFor`'s).
      return row.lifetime !== null && row.lifetime > 0
    case "lapsed_this_year": {
      const last = row.lastGiftDate
      if (last === null) return false
      const year = yearOf(ctx.today) - 1
      return last >= `${year}-01-01` && last <= `${year}-12-31`
    }
    case "first_this_month": {
      const first = firstGiftOf(ctx, row.id)
      if (!first) return false
      return first.date >= `${ctx.today.slice(0, 7)}-01` && first.date <= ctx.today
    }
    case "ready_or_close":
      return ctx.meters !== null && isReadyOrClose(Object.hasOwn(ctx.meters, row.id) ? ctx.meters[row.id] : undefined)
    case "slipping":
      return standOf(row, ctx) === "slipping"
  }
}
