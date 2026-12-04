/**
 * Experience v2 donors on a map: the shapes shared by the pure rules, the
 * database reads, the server actions and the screen. The rules these describe
 * are in `design-system/vantage/pages/donor-map.md`. All dates are local
 * "YYYY-MM-DD" strings in the viewer's time zone. Money is in dollars unless a
 * name ends in `Cents`.
 */

import type { OwnerOption, Stand } from "@/lib/donors-list/types"
import type { MeterReading } from "@/lib/home/types"

export type { MeterReading, OwnerOption, Stand }

/** A map position. Always named fields: Mapbox wants longitude first and Google latitude first. */
export interface LatLng {
  lat: number
  lng: number
}

// ── The choices ─────────────────────────────────────────────────────────────

export const WITHIN_CHOICES = [10, 25, 50] as const
/** Miles around the place. */
export type Within = (typeof WITHIN_CHOICES)[number]

export const AT_LEAST_CHOICES = ["anyone", "recent", 500, 1000, 5000] as const
/**
 * "anyone": no giving rule (people with no gift included). "recent": any gift
 * this calendar year or last. A number: this calendar year's total, or last
 * calendar year's, reaches that many dollars.
 */
export type AtLeast = (typeof AT_LEAST_CHOICES)[number]

/** The most stops a trip holds: a Google Maps link carries a start, nine stops and an end. */
export const MAX_STOPS = 10

/** What the trip panel remembers for the browser tab. Never a name or an id. */
export interface TripState {
  where: string
  within: Within
  atLeast: AtLeast
}

// ── The map ─────────────────────────────────────────────────────────────────

/** One placed donor as sent to the browser. No email, phone or street address. */
export interface MapPerson {
  id: string
  /** Display name, never empty. */
  name: string
  city: string | null
  state: string | null
  lat: number
  lng: number
  lastGiftDate: string | null
  lastGiftAmount: number | null
  /** Lifetime giving in dollars (the cached `total_lifetime_value`, as v1's map uses); 0 when none. Colours the dot. */
  lifetimeGiving: number
  /** Null when `touchpoint_meter` is off or nothing has been logged. */
  meter: MeterReading | null
  /** The team member's user id, or null when no one looks after them. */
  assignedTo: string | null
  /** Where they stand, by the donors list's rule; null when that could not be worked out (see `standKnown`). */
  stand: Stand | null
}

/** Donors with no map position, by why. */
export interface NotOnMap {
  /** No address on file to look up. */
  noAddress: number
  /** An address on file that has no position (not placed yet, or could not be). */
  unplaced: number
}

export interface DonorMapData {
  today: string
  timeZone: string
  viewerId: string
  features: { meter: boolean; quickLog: boolean }
  /** Every donor of the organisation, placed or not. */
  total: number
  people: MapPerson[]
  notOnMap: NotOnMap
  /** False when the reads behind "Where they stand" failed: every `stand` is null and that filter is hidden. */
  standKnown: boolean
  /** The team, for "Looks after them" (user id and name only); null when it could not be read. */
  owners: OwnerOption[] | null
}

// ── A trip ──────────────────────────────────────────────────────────────────

/** Someone inside the circle, with what the choosing rule needs. */
export interface TripCandidate {
  id: string
  name: string
  lat: number
  lng: number
  lastGiftDate: string | null
  /** A full meter. Always false when `touchpoint_meter` is off. */
  ready: boolean
  thisYearCents: number
  lastYearCents: number
  /** Straight-line miles from the place. */
  miles: number
}

/** Why someone inside the circle is not a stop. */
export type LeftOffReason = "under" | "no_recent_gift" | "full"

export interface TripStop {
  id: string
  /** 1-based position in the visiting order. */
  order: number
  /** Driving minutes from the place (first stop) or the stop before; null when driving times were unavailable. */
  minutesFromPrevious: number | null
  /** Straight-line miles from the place (first stop) or the stop before. */
  milesFromPrevious: number
  givenThisYear: number
  givenLastYear: number
}

export interface TripPlace {
  /** What the place was understood as: "Winter Park, Florida, United States". */
  label: string
  lat: number
  lng: number
}

export interface TripPlan {
  place: TripPlace
  within: Within
  atLeast: AtLeast
  /** In visiting order; at most `MAX_STOPS`. */
  stops: TripStop[]
  /** How many people inside the circle met the giving rule (stops.length when ten or fewer). */
  matched: number
  /** Total driving minutes from the place through the last stop; null when driving times were unavailable. */
  totalMinutes: number | null
  /** People inside the circle who are not stops. */
  leftOff: Array<{ id: string; reason: LeftOffReason }>
}

export type PlanTripResult =
  | { ok: true; trip: TripPlan }
  | {
      ok: false
      reason: "unauthorized" | "disabled" | "invalid" | "place_not_found" | "limited" | "error"
    }

export type DonorMapResult =
  | { ok: true; data: DonorMapData }
  | { ok: false; reason: "unauthorized" | "disabled" | "error" }
