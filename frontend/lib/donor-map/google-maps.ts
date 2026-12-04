/** The Google Maps link for a trip. Pure. Only coordinates go in it, latitude first. */

import { MAX_STOPS } from "./types"
import type { LatLng } from "./types"

function point(p: LatLng): string {
  return `${Number(p.lat.toFixed(6))},${Number(p.lng.toFixed(6))}`
}

/** Null with no stops. At most `MAX_STOPS` stops; the last is the destination, the rest are waypoints. */
export function googleMapsHref(start: LatLng, stops: readonly LatLng[]): string | null {
  const used = stops.slice(0, MAX_STOPS)
  if (used.length === 0) return null
  const query = new URLSearchParams()
  query.set("api", "1")
  query.set("travelmode", "driving")
  query.set("origin", point(start))
  query.set("destination", point(used[used.length - 1]))
  if (used.length > 1) query.set("waypoints", used.slice(0, -1).map(point).join("|"))
  return `https://www.google.com/maps/dir/?${query.toString()}`
}
