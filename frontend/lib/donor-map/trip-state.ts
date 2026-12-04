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
 * Set when Open profile is pressed on the map while a trip is on screen or Show me is open. A fresh visit to
 * the map opens on everyone and only fills the remembered fields in; coming Back from that profile (the next
 * time the map loads) also plans the trip again and restores the panel (its open tab and Show me's choices).
 */
export const TRIP_RETURN_KEY = "vantage:v2:donor-map-return"

/** How long the flag counts: the way Back, not a visit much later. */
export const TRIP_RETURN_MS = 30 * 60_000

/** Ends the flag when Open profile was pressed with no trip on screen: Back restores the panel, plans nothing. */
const PANEL_ONLY = ":panel"

/**
 * Whether the map should plan the remembered trip again on this load: only when the flag (the time Open
 * profile was pressed) is there and recent, and there is a place to plan.
 */
export function shouldReplan(returnFlag: string | null, saved: TripState, now: number): boolean {
  return saved.where.trim() !== "" && isRecentReturn(returnFlag, now) && !returnFlag!.endsWith(PANEL_ONLY)
}

/** The flag's value for Open profile pressed at `now`, with or without a trip on screen. */
export function returnFlag(now: number, tripOnScreen: boolean): string {
  return tripOnScreen ? String(now) : `${now}${PANEL_ONLY}`
}

/**
 * Whether this load is the way Back from a profile opened from the map (the flag is there and recent). The
 * panel's open tab and Show me's choices are restored only then; a fresh visit opens on everyone.
 */
export function isRecentReturn(returnFlag: string | null, now: number): boolean {
  if (returnFlag === null) return false
  const at = Number(returnFlag.endsWith(PANEL_ONLY) ? returnFlag.slice(0, -PANEL_ONLY.length) : returnFlag)
  return Number.isFinite(at) && at <= now && now - at <= TRIP_RETURN_MS
}
