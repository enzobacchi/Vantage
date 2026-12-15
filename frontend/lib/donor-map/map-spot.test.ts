import { describe, expect, it } from "vitest"

import { MAP_SPOT_KEY, MAP_SPOT_MS, parseMapSpot, serialiseMapSpot, type MapSpot } from "./map-spot"

const NOW = 1_800_000_000_000
const SPOT: MapSpot = { lng: -100.78, lat: 46.81, zoom: 11.5, selectedId: "3f1c2b9e-1111-4a2b-8c3d-1234567890ab", at: NOW - 60_000 }

describe("defaults", () => {
  it("are a tab's own key, counted for half an hour", () => {
    expect(MAP_SPOT_KEY).toBe("vantage:v2:donor-map-spot")
    expect(MAP_SPOT_MS).toBe(30 * 60_000)
  })
})

describe("parseMapSpot", () => {
  it("round trips a recent spot", () => {
    expect(parseMapSpot(serialiseMapSpot(SPOT), NOW)).toEqual(SPOT)
  })

  it("keeps a spot with no one selected", () => {
    const spot = { ...SPOT, selectedId: null }
    expect(parseMapSpot(serialiseMapSpot(spot), NOW)).toEqual(spot)
  })

  it("gives nothing for missing, bad or non-object JSON", () => {
    expect(parseMapSpot(null, NOW)).toBeNull()
    expect(parseMapSpot("", NOW)).toBeNull()
    expect(parseMapSpot("{nope", NOW)).toBeNull()
    expect(parseMapSpot("[1,2,3]", NOW)).toBeNull()
    expect(parseMapSpot("42", NOW)).toBeNull()
    expect(parseMapSpot("null", NOW)).toBeNull()
  })

  it("refuses positions that are not on the map", () => {
    const bad = (o: Record<string, unknown>) => parseMapSpot(JSON.stringify({ ...SPOT, ...o }), NOW)
    expect(bad({ lng: 181 })).toBeNull()
    expect(bad({ lng: -181 })).toBeNull()
    expect(bad({ lat: 91 })).toBeNull()
    expect(bad({ lat: -91 })).toBeNull()
    expect(bad({ lng: "1" })).toBeNull()
    expect(bad({ lat: null })).toBeNull()
  })

  it("refuses a zoom outside what Mapbox draws", () => {
    const bad = (zoom: unknown) => parseMapSpot(JSON.stringify({ ...SPOT, zoom }), NOW)
    expect(bad(-1)).toBeNull()
    expect(bad(23)).toBeNull()
    expect(bad("11")).toBeNull()
    expect(bad(null)).toBeNull()
  })

  it("refuses numbers JSON cannot hold (they arrive as null)", () => {
    expect(parseMapSpot(serialiseMapSpot({ ...SPOT, lng: Number.NaN }), NOW)).toBeNull()
    expect(parseMapSpot(serialiseMapSpot({ ...SPOT, zoom: Number.POSITIVE_INFINITY }), NOW)).toBeNull()
  })

  it("drops a selected id that is not a short string, but keeps the place", () => {
    const odd = (selectedId: unknown) => parseMapSpot(JSON.stringify({ ...SPOT, selectedId }), NOW)
    expect(odd(42)).toEqual({ ...SPOT, selectedId: null })
    expect(odd("")).toEqual({ ...SPOT, selectedId: null })
    expect(odd("x".repeat(65))).toEqual({ ...SPOT, selectedId: null })
  })

  it("counts only for half an hour, and never from the future", () => {
    const at = (t: unknown) => parseMapSpot(JSON.stringify({ ...SPOT, at: t }), NOW)
    expect(at(NOW)).not.toBeNull()
    expect(at(NOW - MAP_SPOT_MS)).not.toBeNull()
    expect(at(NOW - MAP_SPOT_MS - 1)).toBeNull()
    expect(at(NOW + 1)).toBeNull()
    expect(at("soon")).toBeNull()
    expect(at(undefined)).toBeNull()
  })
})
