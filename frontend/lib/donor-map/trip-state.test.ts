import { describe, expect, it } from "vitest"

import {
  DEFAULT_TRIP_STATE,
  TRIP_RETURN_KEY,
  TRIP_STATE_KEY,
  parseTripState,
  serialiseTripState,
  shouldReplan,
} from "./trip-state"
import type { TripState } from "./types"

describe("defaults", () => {
  it("are what the panel opens on", () => {
    expect(TRIP_STATE_KEY).toBe("vantage:v2:donor-map-trip")
    expect(DEFAULT_TRIP_STATE).toEqual({ where: "", within: 25, atLeast: 1000 })
  })
})

describe("parseTripState", () => {
  it("round trips", () => {
    const s: TripState = { where: "Winter Park, FL", within: 50, atLeast: "recent" }
    expect(parseTripState(serialiseTripState(s))).toEqual(s)
    const t: TripState = { where: "28.59, -81.35", within: 10, atLeast: 5000 }
    expect(parseTripState(serialiseTripState(t))).toEqual(t)
  })
  it("gives the default for missing, bad or non-object JSON", () => {
    expect(parseTripState(null)).toEqual(DEFAULT_TRIP_STATE)
    expect(parseTripState("{nope")).toEqual(DEFAULT_TRIP_STATE)
    expect(parseTripState("5")).toEqual(DEFAULT_TRIP_STATE)
    expect(parseTripState("null")).toEqual(DEFAULT_TRIP_STATE)
    expect(parseTripState("[1]")).toEqual(DEFAULT_TRIP_STATE)
  })
  it("falls back per field", () => {
    expect(parseTripState(JSON.stringify({ where: 5, within: 30, atLeast: 750 }))).toEqual(DEFAULT_TRIP_STATE)
    expect(parseTripState(JSON.stringify({ where: "Orlando", within: "25", atLeast: "everyone" }))).toEqual({
      where: "Orlando",
      within: 25,
      atLeast: 1000,
    })
    expect(parseTripState(JSON.stringify({ within: 10 }))).toEqual({ ...DEFAULT_TRIP_STATE, within: 10 })
  })
  it("caps where at 120 characters", () => {
    expect(parseTripState(JSON.stringify({ where: "x".repeat(300) })).where).toHaveLength(120)
  })
  it("returns a fresh object", () => {
    expect(parseTripState(null)).not.toBe(DEFAULT_TRIP_STATE)
  })
})

describe("coming back from a profile", () => {
  const saved: TripState = { where: "Winter Park", within: 25, atLeast: 1000 }

  it("plans the remembered trip again only when Open profile left the flag", () => {
    expect(TRIP_RETURN_KEY).toBe("vantage:v2:donor-map-return")
    expect(shouldReplan("1", saved)).toBe(true)
    expect(shouldReplan(null, saved)).toBe(false)
  })

  it("never plans an empty place", () => {
    expect(shouldReplan("1", { ...saved, where: "  " })).toBe(false)
  })
})
