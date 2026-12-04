/** Map geometry for the donor map. Pure; `LatLng` is named fields, Mapbox tuples are `[lng, lat]`. */

import { haversineDistanceMiles } from "@/lib/geo-utils"

import type { LatLng } from "./types"

/** Same radius as `haversineDistanceMiles`, so a ring drawn here measures its radius there. */
const EARTH_RADIUS_MILES = 3958.8
const RAD = Math.PI / 180

export type Bounds = [[number, number], [number, number]]

export function milesBetween(a: LatLng, b: LatLng): number {
  return haversineDistanceMiles([a.lng, a.lat], [b.lng, b.lat])
}

const NUMBER = "[+-]?\\d+(?:\\.\\d+)?"
const PAIR = new RegExp(`^(${NUMBER})(?:\\s*,\\s*|\\s+)(${NUMBER})$`)

/** "28.59, -81.35" or "28.59 -81.35" as a position; null for anything else, including a zip code. */
export function parseLatLng(text: string): LatLng | null {
  const m = PAIR.exec(text.trim())
  if (!m) return null
  const lat = Number(m[1])
  const lng = Number(m[2])
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return { lat, lng }
}

export function centreOf(points: readonly LatLng[]): LatLng | null {
  if (points.length === 0) return null
  let lat = 0
  let lng = 0
  for (const p of points) {
    lat += p.lat
    lng += p.lng
  }
  return { lat: lat / points.length, lng: lng / points.length }
}

/** `[[west, south], [east, north]]`, Mapbox order. */
export function boundsOf(points: readonly LatLng[]): Bounds | null {
  if (points.length === 0) return null
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (const p of points) {
    west = Math.min(west, p.lng)
    east = Math.max(east, p.lng)
    south = Math.min(south, p.lat)
    north = Math.max(north, p.lat)
  }
  return [
    [west, south],
    [east, north],
  ]
}

/** A closed ring of `[lng, lat]` points at `radiusMiles` from the centre (first point repeated last). */
export function circleRing(centre: LatLng, radiusMiles: number, steps = 64): Array<[number, number]> {
  const d = radiusMiles / EARTH_RADIUS_MILES
  const lat1 = centre.lat * RAD
  const lng1 = centre.lng * RAD
  const ring: Array<[number, number]> = []
  for (let i = 0; i < steps; i++) {
    const bearing = (2 * Math.PI * i) / steps
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearing))
    const lng2 =
      lng1 +
      Math.atan2(
        Math.sin(bearing) * Math.sin(d) * Math.cos(lat1),
        Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
      )
    ring.push([lng2 / RAD, lat2 / RAD])
  }
  ring.push([ring[0][0], ring[0][1]])
  return ring
}

/** A box that holds the whole circle. */
export function circleBounds(centre: LatLng, radiusMiles: number): Bounds {
  const d = radiusMiles / EARTH_RADIUS_MILES
  const dLat = d / RAD
  const ratio = Math.sin(d) / Math.cos(centre.lat * RAD)
  const dLng = ratio >= 1 || !Number.isFinite(ratio) ? 180 : Math.asin(ratio) / RAD
  // A hair of padding so rounding can never leave a ring point outside the box.
  const pad = 1e-9
  return [
    [centre.lng - dLng - pad, centre.lat - dLat - pad],
    [centre.lng + dLng + pad, centre.lat + dLat + pad],
  ]
}
