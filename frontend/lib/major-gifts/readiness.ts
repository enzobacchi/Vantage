/**
 * Major gifts: what a Ready card says about when the meter filled. Pure; the
 * touchpoints are the ones logged in the person's current meter cycle.
 */

import { touchpointLabel } from "@/lib/home/derive"
import { localDate } from "@/lib/home/week"
import type { TouchpointKind } from "@/lib/meter/rules"

import type { CycleTouchpoint, PersonMeter, ReadyDetail } from "./types"

/** Kinds that are not a personal touchpoint, so they are left out of "touchpoints since". */
const NOT_PERSONAL = new Set(["bulk_email", "receipt"])

export function readyDetail(input: {
  meter: PersonMeter
  touchpoints: readonly CycleTouchpoint[]
  kinds: readonly TouchpointKind[]
  timeZone: string
}): ReadyDetail {
  const { meter, touchpoints, kinds, timeZone } = input

  const oldestFirst = [...touchpoints].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  const carried = meter.fill - oldestFirst.reduce((sum, t) => sum + t.points, 0)

  let filledOn: string | null = null
  let filledKindLabel: string | null = null
  if (carried < meter.capacity) {
    let running = carried
    for (const t of oldestFirst) {
      running += t.points
      if (running >= meter.capacity) {
        filledOn = localDate(t.createdAt, timeZone)
        filledKindLabel = touchpointLabel(kinds, t.touchpointType, t.type)
        break
      }
    }
  }

  return {
    filledOn,
    filledKindLabel,
    touchpointsSince: touchpoints.filter(
      (t) => t.type !== "task" && !(t.touchpointType !== null && NOT_PERSONAL.has(t.touchpointType))
    ).length,
    hadAsk: meter.cycleStartedAt !== null,
  }
}
