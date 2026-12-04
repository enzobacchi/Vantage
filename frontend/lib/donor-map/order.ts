/** The visiting order of a trip. Pure. Stop indices are 0-based; table index 0 is the starting place. */

import { milesBetween } from "./geo"
import type { LatLng } from "./types"

type Table = ReadonlyArray<ReadonlyArray<number | null>>

const MAX_EXACT = 10

function usable(value: number | null): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
}

/**
 * The order of the stops that minimises the driving time of the open path start -> ... -> last stop
 * (Held-Karp, exact). Ties go to the lexicographically smaller order. Null when the table is not
 * square, has more than ten stops, or lacks a time the path could need.
 */
export function shortestOrder(durations: Table): number[] | null {
  const size = durations.length
  if (size === 0 || durations.some((row) => row.length !== size)) return null
  const n = size - 1
  if (n > MAX_EXACT) return null
  for (let i = 0; i < size; i++) {
    for (let j = 1; j < size; j++) {
      if (i !== j && !usable(durations[i][j])) return null
    }
  }
  if (n === 0) return []

  const d = (i: number, j: number): number => durations[i][j] as number
  const full = (1 << n) - 1
  // rest[visited][last]: least time still to drive after visiting `visited`, standing at stop `last`.
  const rest: number[][] = Array.from({ length: full + 1 }, () => new Array<number>(n).fill(Infinity))
  for (let visited = full; visited >= 1; visited--) {
    for (let last = 0; last < n; last++) {
      if (!(visited & (1 << last))) continue
      if (visited === full) {
        rest[visited][last] = 0
        continue
      }
      let best = Infinity
      for (let next = 0; next < n; next++) {
        if (visited & (1 << next)) continue
        best = Math.min(best, d(last + 1, next + 1) + rest[visited | (1 << next)][next])
      }
      rest[visited][last] = best
    }
  }

  const order: number[] = []
  let visited = 0
  let at = 0
  while (visited !== full) {
    let bestCost = Infinity
    let bestNext = -1
    for (let next = 0; next < n; next++) {
      if (visited & (1 << next)) continue
      const after = visited | (1 << next)
      const cost = d(at, next + 1) + rest[after][next]
      if (cost < bestCost) {
        bestCost = cost
        bestNext = next
      }
    }
    order.push(bestNext)
    visited |= 1 << bestNext
    at = bestNext + 1
  }
  return order
}

/** The straight-line fallback: always the nearest unvisited stop; ties by lower index. */
export function nearestNeighbourOrder(start: LatLng, stops: readonly LatLng[]): number[] {
  const left = new Set(stops.map((_, i) => i))
  const order: number[] = []
  let at = start
  while (left.size > 0) {
    let best = -1
    let bestMiles = Infinity
    for (const i of [...left].sort((a, b) => a - b)) {
      const miles = milesBetween(at, stops[i])
      if (miles < bestMiles) {
        bestMiles = miles
        best = i
      }
    }
    left.delete(best)
    order.push(best)
    at = stops[best]
  }
  return order
}

/** Driving seconds of each leg along `order`, the first from the start. */
export function legSeconds(durations: Table, order: readonly number[]): number[] {
  let prev = 0
  return order.map((stop) => {
    const seconds = durations[prev][stop + 1] as number
    prev = stop + 1
    return seconds
  })
}

/** Straight-line miles of each leg along `order`, the first from the start. */
export function legMiles(start: LatLng, stops: readonly LatLng[], order: readonly number[]): number[] {
  let prev = start
  return order.map((stop) => {
    const miles = milesBetween(prev, stops[stop])
    prev = stops[stop]
    return miles
  })
}
