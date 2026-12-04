import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { drivingTimes, findPlace, geocodeUrl, matrixUrl } from "./mapbox"
import type { LatLng } from "./types"

const WINTER_PARK: LatLng = { lat: 28.6, lng: -81.339 }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

function points(n: number): LatLng[] {
  return Array.from({ length: n }, (_, i) => ({ lat: 28 + i / 100, lng: -81 - i / 100 }))
}

function square(n: number, value: number | null = 60): Array<Array<number | null>> {
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : value)))
}

describe("geocodeUrl", () => {
  it("encodes the query and asks for one answer", () => {
    const url = geocodeUrl("12 Main St/Apt 4, Winter Park", null, "tok")
    expect(url).toBe(
      "https://api.mapbox.com/geocoding/v5/mapbox.places/12%20Main%20St%2FApt%204%2C%20Winter%20Park.json?access_token=tok&limit=1"
    )
    expect(url).not.toContain("proximity")
  })

  it("adds the bias longitude first", () => {
    const url = geocodeUrl("Orlando", WINTER_PARK, "tok")
    expect(url).toContain("&proximity=-81.339,28.6")
  })
})

describe("matrixUrl", () => {
  it("lists two points longitude first with six decimals", () => {
    const url = matrixUrl(
      [
        { lat: 28.6, lng: -81.339 },
        { lat: 28.5383, lng: -81.3792 },
      ],
      "tok"
    )
    expect(url).toBe(
      "https://api.mapbox.com/directions-matrix/v1/mapbox/driving/-81.339000,28.600000;-81.379200,28.538300?annotations=duration&access_token=tok"
    )
  })

  it("lists eleven points separated by semicolons", () => {
    const url = matrixUrl(points(11), "tok")
    const coords = url.split("/driving/")[1].split("?")[0].split(";")
    expect(coords).toHaveLength(11)
    expect(coords[10]).toBe("-81.100000,28.100000")
  })
})

describe("findPlace", () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "tok")
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN", "")
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it("returns the first feature's label and position", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ features: [{ place_name: "Winter Park, Florida, United States", center: [-81.339, 28.6] }] })
    )
    const result = await findPlace("Winter Park", WINTER_PARK)
    expect(result).toEqual({
      ok: true,
      place: { label: "Winter Park, Florida, United States", lat: 28.6, lng: -81.339 },
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain("/Winter%20Park.json?access_token=tok&limit=1&proximity=-81.339,28.6")
    expect(init?.cache).toBe("no-store")
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it("falls back to the query when there is no label", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ features: [{ center: [-81.339, 28.6] }] }))
    const result = await findPlace("32789", null)
    expect(result).toEqual({ ok: true, place: { label: "32789", lat: 28.6, lng: -81.339 } })
  })

  it("is unavailable without a token and makes no request", async () => {
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "")
    expect(await findPlace("Winter Park", null)).toEqual({ ok: false, reason: "unavailable" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("uses the key under its other name when only that one is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "")
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN", "other")
    fetchMock.mockResolvedValue(jsonResponse({ features: [] }))
    expect(await findPlace("Winter Park", null)).toEqual({ ok: false, reason: "not_found" })
    expect(String(fetchMock.mock.calls[0][0])).toContain("access_token=other")
  })

  it("is unavailable on an error status", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: "boom" }, 500))
    expect(await findPlace("Winter Park", null)).toEqual({ ok: false, reason: "unavailable" })
  })

  it("is unavailable when the request throws", async () => {
    fetchMock.mockRejectedValue(new Error("timeout"))
    expect(await findPlace("Winter Park", null)).toEqual({ ok: false, reason: "unavailable" })
  })

  it("is not found when there are no features", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ features: [] }))
    expect(await findPlace("Nowhere at all", null)).toEqual({ ok: false, reason: "not_found" })
  })

  it("is unavailable on an unexpected shape", async () => {
    for (const body of [
      { nothing: true },
      { features: "no" },
      { features: [{ center: "here" }] },
      { features: [{ center: [-81.3, "28.6"] }] },
      { features: [{ center: [] }] },
      null,
    ]) {
      fetchMock.mockResolvedValueOnce(jsonResponse(body))
      expect(await findPlace("Winter Park", null)).toEqual({ ok: false, reason: "unavailable" })
    }
  })

  it("is unavailable when the body is not JSON", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 200 }))
    expect(await findPlace("Winter Park", null)).toEqual({ ok: false, reason: "unavailable" })
  })
})

describe("drivingTimes", () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "tok")
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN", "")
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it("returns the square table", async () => {
    const durations = square(3)
    fetchMock.mockResolvedValue(jsonResponse({ code: "Ok", durations }))
    expect(await drivingTimes(points(3))).toEqual(durations)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain("annotations=duration")
    expect(init?.cache).toBe("no-store")
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it("turns entries without a route into null", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        code: "Ok",
        durations: [
          [0, null],
          [90, "x"],
        ],
      })
    )
    expect(await drivingTimes(points(2))).toEqual([
      [0, null],
      [90, null],
    ])
  })

  it("is null without a token and makes no request", async () => {
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "")
    expect(await drivingTimes(points(3))).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("is null for fewer than two or more than eleven points, with no request", async () => {
    expect(await drivingTimes([])).toBeNull()
    expect(await drivingTimes(points(1))).toBeNull()
    expect(await drivingTimes(points(12))).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("accepts eleven points", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ code: "Ok", durations: square(11) }))
    expect(await drivingTimes(points(11))).toHaveLength(11)
  })

  it("is null on an error status, a thrown request or a code other than Ok", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "Ok", durations: square(2) }, 500))
    expect(await drivingTimes(points(2))).toBeNull()
    fetchMock.mockRejectedValueOnce(new Error("timeout"))
    expect(await drivingTimes(points(2))).toBeNull()
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "NoRoute", durations: square(2) }))
    expect(await drivingTimes(points(2))).toBeNull()
  })

  it("is null when the table is not square or has the wrong number of rows", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "Ok", durations: [[0, 1, 2], [3, 0]] }))
    expect(await drivingTimes(points(2))).toBeNull()
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "Ok", durations: square(2) }))
    expect(await drivingTimes(points(3))).toBeNull()
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "Ok", durations: [[0, 1], "row"] }))
    expect(await drivingTimes(points(2))).toBeNull()
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "Ok" }))
    expect(await drivingTimes(points(2))).toBeNull()
  })
})
