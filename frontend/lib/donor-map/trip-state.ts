/** What the trip panel remembers for the browser tab. Pure: reading and writing storage is the caller's job. */

import { AT_LEAST_CHOICES, WITHIN_CHOICES } from "./types"
import type { TripState } from "./types"

export const TRIP_STATE_KEY = "vantage:v2:donor-map-trip"

export const DEFAULT_TRIP_STATE: TripState = { where: "", within: 25, atLeast: 1000 }

const MAX_WHERE = 120

export function parseTripState(raw: string | null): TripState {
  if (raw === null) return { ...DEFAULT_TRIP_STATE }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return { ...DEFAULT_TRIP_STATE }
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { ...DEFAULT_TRIP_STATE }
  const o = data as Record<string, unknown>
  return {
    where: typeof o.where === "string" ? o.where.slice(0, MAX_WHERE) : DEFAULT_TRIP_STATE.where,
    within: WITHIN_CHOICES.find((w) => w === o.within) ?? DEFAULT_TRIP_STATE.within,
    atLeast: AT_LEAST_CHOICES.find((a) => a === o.atLeast) ?? DEFAULT_TRIP_STATE.atLeast,
  }
}

export function serialiseTripState(s: TripState): string {
  return JSON.stringify(s)
}

/**
 * Set when Open profile is pressed on the map. A fresh visit to the map opens on everyone and only fills the
 * remembered fields in; coming Back from that profile (the next time the map loads) also plans the trip again.
 */
export const TRIP_RETURN_KEY = "vantage:v2:donor-map-return"

/** How long the flag counts: the way Back, not a visit much later. */
export const TRIP_RETURN_MS = 30 * 60_000

/**
 * Whether the map should plan the remembered trip again on this load: only when the flag (the time Open
 * profile was pressed) is there and recent, and there is a place to plan.
 */
export function shouldReplan(returnFlag: string | null, saved: TripState, now: number): boolean {
  if (returnFlag === null || saved.where.trim() === "") return false
  const at = Number(returnFlag)
  return Number.isFinite(at) && at <= now && now - at <= TRIP_RETURN_MS
}
