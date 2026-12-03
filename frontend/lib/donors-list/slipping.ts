/** Who is a monthly giver who stopped, for the "Slipping away" label. Pure; Home's rule, applied to everyone. */

import { buildSlippingInputs, slippingWindow, type GiftRow } from "@/lib/home/derive"
import { detectSlipping } from "@/lib/home/needs-you"
import { addMonths } from "@/lib/home/week"

import type { IndexRow } from "./types"

/** Rows whose last gift falls in the only window a monthly streak can end in. */
export function monthlyCandidateIds(rows: readonly IndexRow[], today: string): string[] {
  const { since, before } = slippingWindow(today).monthly
  return rows
    .filter((r) => r.lastGiftDate !== null && r.lastGiftDate >= since && r.lastGiftDate < before)
    .map((r) => r.id)
}

/** The earliest gift date the rule can look at: the first of the month, eight months back. */
export function monthlyHistoryFrom(today: string): string {
  return addMonths(`${today.slice(0, 7)}-01`, -8)
}

export function monthlyStoppedIds(
  donors: ReadonlyArray<{ donorId: string; name: string }>,
  gifts: readonly GiftRow[],
  today: string
): string[] {
  return buildSlippingInputs(donors, gifts).flatMap((input) => {
    const c = detectSlipping(input, today)
    return c !== null && c.kind === "monthly_stopped" ? [c.donorId] : []
  })
}
