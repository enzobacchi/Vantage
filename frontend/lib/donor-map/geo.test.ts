import { describe, expect, it } from "vitest"

import { boundsOf, centreOf, circleBounds, circleRing, milesBetween, parseLatLng } from "./geo"

const WINTER_PARK = { lat: 28.6, lng: -81.339 }
const SANFORD = { lat: 28.8, lng: -81.27 }

describe("milesBetween", () => {
  it("is zero for the same point and symmetric", () => {
    expect(milesBetween(WINTER_PARK, WINTER_PARK)).toBe(0)
    expect(milesBetween(WINTER_PARK, SANFORD)).toBeCloseTo(milesBetween(SANFORD, WINTER_PARK), 9)
  })
  it("is about 69 miles for one degree of latitude", () => {
    expect(milesBetween({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(69.1, 0)
  })
  it("counts a point exactly on the edge as inside when callers use <=", () => {
    const radius = milesBetween(WINTER_PARK, SANFORD)
    expect(milesBetween(WINTER_PARK, SANFORD) <= radius).toBe(true)
    expect(milesBetween(WINTER_PARK, SANFORD) < radius).toBe(false)
  })
})

describe("parseLatLng", () => {
  it("reads a pair with a comma, with or without spaces", () => {
    expect(parseLatLng("28.59, -81.35")).toEqual({ lat: 28.59, lng: -81.35 })
    expect(parseLatLng("28.59,-81.35")).toEqual({ lat: 28.59, lng: -81.35 })
    expect(parseLatLng("  28.59 ,  -81.35  ")).toEqual({ lat: 28.59, lng: -81.35 })
  })
  it("reads a pair with only a space", () => {
    expect(parseLatLng("28.59 -81.35")).toEqual({ lat: 28.59, lng: -81.35 })
  })
  it("allows whole numbers and signs", () => {
    expect(parseLatLng("28, -81")).toEqual({ lat: 28, lng: -81 })
    expect(parseLatLng("+28.5, +81.5")).toEqual({ lat: 28.5, lng: 81.5 })
    expect(parseLatLng("-33.9, 151.2")).toEqual({ lat: -33.9, lng: 151.2 })
  })
  it("accepts the limits", () => {
    expect(parseLatLng("90, 180")).toEqual({ lat: 90, lng: 180 })
    expect(parseLatLng("-90, -180")).toEqual({ lat: -90, lng: -180 })
  })
  it("refuses out of range values", () => {
    expect(parseLatLng("91, 0")).toBeNull()
    expect(parseLatLng("-90.1, 0")).toBeNull()
    expect(parseLatLng("0, 180.5")).toBeNull()
    expect(parseLatLng("0, -181")).toBeNull()
  })
  it("refuses zip codes, addresses and other text", () => {
    expect(parseLatLng("32789")).toBeNull()
    expect(parseLatLng("32789-1234")).toBeNull()
    expect(parseLatLng("12 Main St")).toBeNull()
    expect(parseLatLng("Winter Park, FL")).toBeNull()
    expect(parseLatLng("")).toBeNull()
    expect(parseLatLng("28.59")).toBeNull()
    expect(parseLatLng("28.59, -81.35, 5")).toBeNull()
    expect(parseLatLng("28.59;-81.35")).toBeNull()
  })
})

describe("centreOf and boundsOf", () => {
  it("are null for no points", () => {
    expect(centreOf([])).toBeNull()
    expect(boundsOf([])).toBeNull()
  })
  it("take the mean", () => {
    expect(centreOf([{ lat: 10, lng: 20 }, { lat: 20, lng: 40 }])).toEqual({ lat: 15, lng: 30 })
    expect(centreOf([{ lat: 1, lng: 2 }])).toEqual({ lat: 1, lng: 2 })
  })
  it("give [[west, south], [east, north]]", () => {
    expect(boundsOf([{ lat: 10, lng: -80 }, { lat: 30, lng: -70 }, { lat: 20, lng: -90 }])).toEqual([
      [-90, 10],
      [-70, 30],
    ])
    expect(boundsOf([{ lat: 5, lng: 6 }])).toEqual([
      [6, 5],
      [6, 5],
    ])
  })
})

describe("circleRing", () => {
  const ring = circleRing(WINTER_PARK, 25)
  it("is closed, with steps + 1 points", () => {
    expect(ring).toHaveLength(65)
    expect(ring[0]).toEqual(ring[ring.length - 1])
    expect(circleRing(WINTER_PARK, 25, 8)).toHaveLength(9)
  })
  it("puts every point at the radius, within half a percent", () => {
    for (const [lng, lat] of ring) {
      const d = milesBetween(WINTER_PARK, { lat, lng })
      expect(Math.abs(d - 25) / 25).toBeLessThan(0.005)
    }
  })
  it("holds near the poles and the date line", () => {
    for (const c of [{ lat: 70, lng: 179.9 }, { lat: -45, lng: -179.9 }]) {
      for (const [lng, lat] of circleRing(c, 50)) {
        expect(Math.abs(milesBetween(c, { lat, lng }) - 50) / 50).toBeLessThan(0.005)
      }
    }
  })
})

describe("circleBounds", () => {
  it("contains the whole ring", () => {
    const [[west, south], [east, north]] = circleBounds(WINTER_PARK, 25)
    expect(west).toBeLessThan(east)
    expect(south).toBeLessThan(north)
    for (const [lng, lat] of circleRing(WINTER_PARK, 25)) {
      expect(lng).toBeGreaterThanOrEqual(west)
      expect(lng).toBeLessThanOrEqual(east)
      expect(lat).toBeGreaterThanOrEqual(south)
      expect(lat).toBeLessThanOrEqual(north)
    }
  })
  it("is centred on the place", () => {
    const [[west, south], [east, north]] = circleBounds(WINTER_PARK, 10)
    expect((west + east) / 2).toBeCloseTo(WINTER_PARK.lng, 6)
    expect((south + north) / 2).toBeCloseTo(WINTER_PARK.lat, 6)
  })
})
