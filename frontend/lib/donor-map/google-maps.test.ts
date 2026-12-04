import { describe, expect, it } from "vitest"

import { googleMapsHref } from "./google-maps"
import type { LatLng } from "./types"

const START: LatLng = { lat: 28.6, lng: -81.35 }
const stop = (i: number): LatLng => ({ lat: 28 + i * 0.123456789, lng: -81 - i * 0.1 })

function params(href: string): URLSearchParams {
  return new URL(href).searchParams
}

describe("googleMapsHref", () => {
  it("is null with no stops", () => {
    expect(googleMapsHref(START, [])).toBeNull()
  })

  it("makes a link with an origin and a destination for one stop", () => {
    const href = googleMapsHref(START, [{ lat: 28.5, lng: -81.2 }]) as string
    expect(href.startsWith("https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=")).toBe(true)
    const p = params(href)
    expect(p.get("api")).toBe("1")
    expect(p.get("travelmode")).toBe("driving")
    expect(p.get("origin")).toBe("28.6,-81.35")
    expect(p.get("destination")).toBe("28.5,-81.2")
    expect(p.has("waypoints")).toBe(false)
  })

  it("puts the earlier stops in waypoints and the last as the destination", () => {
    const stops = [stop(1), stop(2), stop(3)]
    const p = params(googleMapsHref(START, stops) as string)
    expect(p.get("destination")).toBe("28.37037,-81.3")
    expect(p.get("waypoints")).toBe("28.123457,-81.1|28.246914,-81.2")
  })

  it("percent-encodes commas and bars", () => {
    const href = googleMapsHref(START, [stop(1), stop(2)]) as string
    expect(href).toContain("%2C")
    expect(href).not.toContain("|")
    const three = googleMapsHref(START, [stop(1), stop(2), stop(3)]) as string
    expect(three).toContain("%7C")
  })

  it("puts latitude first, to six decimals with trailing zeros trimmed", () => {
    const p = params(googleMapsHref({ lat: 28.5, lng: -81.123456789 }, [{ lat: 28.1, lng: -81 }]) as string)
    expect(p.get("origin")).toBe("28.5,-81.123457")
    expect(p.get("destination")).toBe("28.1,-81")
  })

  it("holds ten stops and drops the rest from the end", () => {
    const ten = Array.from({ length: 10 }, (_, i) => stop(i + 1))
    const twelve = Array.from({ length: 12 }, (_, i) => stop(i + 1))
    const a = googleMapsHref(START, ten) as string
    const b = googleMapsHref(START, twelve) as string
    expect(b).toBe(a)
    const p = params(a)
    expect((p.get("waypoints") as string).split("|")).toHaveLength(9)
    expect(p.get("destination")).toBe(`${Number(stop(10).lat.toFixed(6))},${Number(stop(10).lng.toFixed(6))}`)
  })

  it("stays under 2,048 characters for ten stops", () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ lat: -33.123456 - i, lng: -151.654321 - i }))
    expect((googleMapsHref({ lat: -33.987654, lng: -151.123456 }, ten) as string).length).toBeLessThan(2048)
  })

  it("carries nothing but coordinates", () => {
    const p = params(googleMapsHref(START, [stop(1), stop(2)]) as string)
    expect([...p.keys()].sort()).toEqual(["api", "destination", "origin", "travelmode", "waypoints"])
  })
})
