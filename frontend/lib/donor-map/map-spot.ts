/**
 * Where the map was when Open profile was pressed: the camera and the person whose card was open, kept for
 * the browser tab. Coming back to the map (Back to map, or the browser's Back) within half an hour opens it
 * at the same spot with the same card. Pure: reading and writing storage is the caller's job.
 */

export const MAP_SPOT_KEY = "vantage:v2:donor-map-spot"

/** How long the spot counts: the way back from a profile, not a visit much later. */
export const MAP_SPOT_MS = 30 * 60_000

export interface MapSpot {
  lng: number
  lat: number
  zoom: number
  /** The person whose card was open, if any. */
  selectedId: string | null
  /** When Open profile was pressed. */
  at: number
}

const MAX_ZOOM = 22
const MAX_ID = 64

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v)
}

/** The stored spot, or null when there is none, it is malformed, or it is older than `MAP_SPOT_MS`. */
export function parseMapSpot(raw: string | null, now: number): MapSpot | null {
  if (!raw) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null
  const o = data as Record<string, unknown>
  const { lng, lat, zoom, at } = o
  if (!finite(lng) || lng < -180 || lng > 180) return null
  if (!finite(lat) || lat < -90 || lat > 90) return null
  if (!finite(zoom) || zoom < 0 || zoom > MAX_ZOOM) return null
  if (!finite(at) || at > now || now - at > MAP_SPOT_MS) return null
  const id = o.selectedId
  const selectedId = typeof id === "string" && id !== "" && id.length <= MAX_ID ? id : null
  return { lng, lat, zoom, selectedId, at }
}

export function serialiseMapSpot(spot: MapSpot): string {
  return JSON.stringify(spot)
}
