import type { LatLng, TripPlace } from "./types"

/**
 * Mapbox requests for planning a trip. Server-only. Only the place typed and
 * map positions (never names) are sent. Nothing here throws to the caller:
 * a missing token, an error status, a timeout or an unexpected answer comes
 * back as "unavailable" or null. Mapbox wants longitude first.
 */

const GEOCODE_TIMEOUT_MS = 6000
const MATRIX_TIMEOUT_MS = 8000
/** The Matrix API takes at most 25 points; a trip is the place plus ten stops. */
const MAX_MATRIX_POINTS = 11

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

const lngLat = (p: LatLng): string => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`

function mapboxToken(): string | null {
  // The map in the browser accepts either name; so does the server, or a trip would fail beside a working map.
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN
  return token ? token : null
}

/** The geocoding request for one place, nudged towards `bias` when given. */
export function geocodeUrl(query: string, bias: LatLng | null, token: string): string {
  let url =
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json` +
    `?access_token=${encodeURIComponent(token)}&limit=1`
  if (bias) url += `&proximity=${bias.lng},${bias.lat}`
  return url
}

/** The driving-times table request between every pair of `points`. */
export function matrixUrl(points: readonly LatLng[], token: string): string {
  const coords = points.map(lngLat).join(";")
  return (
    `https://api.mapbox.com/directions-matrix/v1/mapbox/driving/${coords}` +
    `?annotations=duration&access_token=${encodeURIComponent(token)}`
  )
}

/** GET a URL as JSON; null on a network error, timeout, error status or unreadable body. */
async function getJson(url: string, timeoutMs: number): Promise<unknown | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" })
    if (!res.ok) return null
    return (await res.json()) as unknown
  } catch {
    return null
  }
}

export type FindPlaceResult = { ok: true; place: TripPlace } | { ok: false; reason: "not_found" | "unavailable" }

/** What Mapbox understands `query` as: its label and position. */
export async function findPlace(query: string, bias: LatLng | null): Promise<FindPlaceResult> {
  const token = mapboxToken()
  if (!token) return { ok: false, reason: "unavailable" }
  const body = await getJson(geocodeUrl(query, bias, token), GEOCODE_TIMEOUT_MS)
  if (!isRecord(body) || !Array.isArray(body.features)) return { ok: false, reason: "unavailable" }
  const feature: unknown = body.features[0]
  if (feature === undefined) return { ok: false, reason: "not_found" }
  if (!isRecord(feature) || !Array.isArray(feature.center)) return { ok: false, reason: "unavailable" }
  const [lng, lat] = feature.center as unknown[]
  if (!isFiniteNumber(lat) || !isFiniteNumber(lng)) return { ok: false, reason: "unavailable" }
  const label = typeof feature.place_name === "string" && feature.place_name.trim() ? feature.place_name : query
  return { ok: true, place: { label, lat, lng } }
}

/**
 * Driving seconds between every pair of `points` (row = from, column = to),
 * or null when they are unavailable. Entries Mapbox has no route for are null.
 */
export async function drivingTimes(points: readonly LatLng[]): Promise<Array<Array<number | null>> | null> {
  if (points.length < 2 || points.length > MAX_MATRIX_POINTS) return null
  const token = mapboxToken()
  if (!token) return null
  const body = await getJson(matrixUrl(points, token), MATRIX_TIMEOUT_MS)
  if (!isRecord(body) || body.code !== "Ok" || !Array.isArray(body.durations)) return null
  const rows: unknown[] = body.durations
  if (rows.length !== points.length) return null
  const table: Array<Array<number | null>> = []
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== points.length) return null
    table.push((row as unknown[]).map((v) => (isFiniteNumber(v) ? v : null)))
  }
  return table
}
