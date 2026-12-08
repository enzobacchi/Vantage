import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { MapPerson } from "@/lib/donor-map/types"

const m = vi.hoisted(() => ({
  getCurrentUserOrg: vi.fn(),
  getOrgFeatures: vi.fn(),
  createAdminClient: vi.fn(),
  checkRateLimit: vi.fn(),
  loadMapPeople: vi.fn(),
  loadYearTotals: vi.fn(),
  findPlace: vi.fn(),
  drivingTimes: vi.fn(),
  loadFirstGifts: vi.fn(),
  loadMonthlyStopped: vi.fn(),
  listOrgAssignees: vi.fn(),
}))

vi.mock("@/lib/donors-list/service", () => ({
  loadFirstGifts: m.loadFirstGifts,
  loadMonthlyStopped: m.loadMonthlyStopped,
}))
vi.mock("@/lib/org-assignees", () => ({ listOrgAssignees: m.listOrgAssignees }))

// getSessionContext answers the org and its features in one lookup; the two stand-ins below
// still say what each part answers, so the tests read as before.
vi.mock("@/lib/auth", () => ({
  getSessionContext: async () => {
    const org = await m.getCurrentUserOrg()
    if (!org) return null
    return { ...org, role: "owner", orgName: null, orgLogoUrl: null, features: await m.getOrgFeatures(org.orgId) }
  },
}))
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: m.createAdminClient }))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: m.checkRateLimit }))
vi.mock("@/lib/donor-map/service", () => ({ loadMapPeople: m.loadMapPeople, loadYearTotals: m.loadYearTotals }))
vi.mock("@/lib/donor-map/mapbox", () => ({ findPlace: m.findPlace, drivingTimes: m.drivingTimes }))

import { getDonorMapV2, planTripV2 } from "@/app/actions/donor-map"

const ORG = "org-session"
const USER = "user-session"
const CENTRE = { lat: 28.6, lng: -81.35 }
const MILE = 1 / 69.1
const ADMIN = { dummy: true }
const TYPED = "28.6, -81.35"

function person(id: string, milesNorth: number, extra: Partial<MapPerson> = {}): MapPerson {
  return {
    id,
    name: `Name ${id}`,
    city: null,
    state: null,
    lat: CENTRE.lat + milesNorth * MILE,
    lng: CENTRE.lng,
    lastGiftDate: "2026-03-01",
    lastGiftAmount: 100,
    lifetimeGiving: 100,
    meter: null,
    assignedTo: null,
    stand: null,
    ...extra,
  }
}

/** How many miles north of the centre a point was placed by `person()`. */
const milesNorthOf = (p: { lat: number }): number => Math.round((p.lat - CENTRE.lat) / MILE)

function totals(entries: Record<string, [number, number]>): Map<string, { thisYearCents: number; lastYearCents: number }> {
  return new Map(
    Object.entries(entries).map(([id, [thisYearCents, lastYearCents]]) => [id, { thisYearCents, lastYearCents }])
  )
}

function setPeople(people: MapPerson[]) {
  m.loadMapPeople.mockResolvedValue({ total: people.length, people, notOnMap: { noAddress: 0, unplaced: 0 } })
}

function input(over: Record<string, unknown> = {}) {
  return { where: TYPED, within: 25, atLeast: "anyone" as const, timeZone: "UTC", ...over } as {
    where: string
    within: number
    atLeast: number | string
    timeZone?: string
  }
}

function expectNothingAfterFeatures() {
  expect(m.checkRateLimit).not.toHaveBeenCalled()
  expect(m.loadMapPeople).not.toHaveBeenCalled()
  expect(m.loadYearTotals).not.toHaveBeenCalled()
  expect(m.findPlace).not.toHaveBeenCalled()
  expect(m.drivingTimes).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-06-15T12:00:00Z"))
  for (const fn of Object.values(m)) fn.mockReset()
  m.getCurrentUserOrg.mockResolvedValue({ orgId: ORG, userId: USER })
  m.createAdminClient.mockReturnValue(ADMIN)
  m.getOrgFeatures.mockResolvedValue({ experience_v2: true, touchpoint_meter: true, quick_log: true })
  m.checkRateLimit.mockResolvedValue({ limited: false })
  setPeople([])
  m.loadYearTotals.mockResolvedValue(new Map())
  m.findPlace.mockResolvedValue({ ok: false, reason: "not_found" })
  m.drivingTimes.mockResolvedValue(null)
  m.loadFirstGifts.mockResolvedValue({})
  m.loadMonthlyStopped.mockResolvedValue([])
  m.listOrgAssignees.mockResolvedValue([])
})

afterEach(() => {
  vi.useRealTimers()
})

describe("session and switch", () => {
  it("refuses without a session and touches nothing", async () => {
    m.getCurrentUserOrg.mockResolvedValue(null)
    expect(await getDonorMapV2({ timeZone: "UTC" })).toEqual({ ok: false, reason: "unauthorized" })
    expect(await planTripV2(input())).toEqual({ ok: false, reason: "unauthorized" })
    expect(m.getOrgFeatures).not.toHaveBeenCalled()
    expectNothingAfterFeatures()
  })

  it("refuses when experience_v2 is off and touches nothing after the feature read", async () => {
    m.getOrgFeatures.mockResolvedValue({ experience_v2: false, touchpoint_meter: true, quick_log: true })
    expect(await getDonorMapV2({ timeZone: "UTC" })).toEqual({ ok: false, reason: "disabled" })
    expect(await planTripV2(input())).toEqual({ ok: false, reason: "disabled" })
    expect(m.getOrgFeatures).toHaveBeenCalledWith(ORG)
    expectNothingAfterFeatures()
  })
})

describe("planTripV2 input", () => {
  const bad: Array<[string, Record<string, unknown>]> = [
    ["empty where", { where: "" }],
    ["whitespace where", { where: "   " }],
    ["121-character where", { where: "a".repeat(121) }],
    ["within 30", { within: 30 }],
    ["atLeast 750", { atLeast: 750 }],
    ["atLeast everyone", { atLeast: "everyone" }],
    ["within as a string", { within: "25" }],
  ]

  it.each(bad)("rejects %s before any limit, read or Mapbox call", async (_label, over) => {
    expect(await planTripV2(input(over))).toEqual({ ok: false, reason: "invalid" })
    expectNothingAfterFeatures()
  })

  it("accepts a 120-character where", async () => {
    m.findPlace.mockResolvedValue({ ok: false, reason: "not_found" })
    const result = await planTripV2(input({ where: "a".repeat(120) }))
    expect(result).toEqual({ ok: false, reason: "place_not_found" })
  })

  it("rate limits per session user and stops before any read", async () => {
    m.checkRateLimit.mockResolvedValue({ limited: true, retryAfterMs: 1000 })
    expect(await planTripV2(input())).toEqual({ ok: false, reason: "limited" })
    expect(m.checkRateLimit).toHaveBeenCalledTimes(1)
    expect(m.checkRateLimit.mock.calls[0][0]).toBe(`trip:${USER}`)
    expect(m.loadMapPeople).not.toHaveBeenCalled()
    expect(m.loadYearTotals).not.toHaveBeenCalled()
    expect(m.findPlace).not.toHaveBeenCalled()
    expect(m.drivingTimes).not.toHaveBeenCalled()
  })

  it("uses only the session's organisation, ignoring extra input fields", async () => {
    setPeople([person("a", 5)])
    const junk = Object.assign(input(), { orgId: "other", userId: "other-user", org_id: "other" })
    const result = await planTripV2(junk)
    expect(result.ok).toBe(true)
    expect(m.loadMapPeople.mock.calls[0][1]).toBe(ORG)
    expect(m.loadYearTotals.mock.calls[0][1]).toBe(ORG)
    expect(m.checkRateLimit.mock.calls[0][0]).toBe(`trip:${USER}`)
    const map = await getDonorMapV2(Object.assign({ timeZone: "UTC" }, { orgId: "other" }))
    expect(map.ok).toBe(true)
    expect(m.loadMapPeople.mock.calls[1][1]).toBe(ORG)
  })
})

describe("planTripV2 place", () => {
  it("takes a typed position as is without asking Mapbox", async () => {
    const result = await planTripV2(input({ where: " 28.6, -81.35 " }))
    expect(m.findPlace).not.toHaveBeenCalled()
    expect(result.ok && result.trip.place).toEqual({ label: "28.6000, -81.3500", lat: 28.6, lng: -81.35 })
  })

  it("looks a typed town up with the trimmed text and the centre of the placed people", async () => {
    const a = person("a", 0)
    const b = person("b", 20)
    setPeople([a, b])
    const lats = [a.lat, b.lat]
    m.findPlace.mockResolvedValue({ ok: true, place: { label: "Winter Park, Florida", lat: 28.6, lng: -81.35 } })
    const result = await planTripV2(input({ where: "  Winter Park  " }))
    expect(m.findPlace).toHaveBeenCalledTimes(1)
    const [query, bias] = m.findPlace.mock.calls[0]
    expect(query).toBe("Winter Park")
    expect(bias.lat).toBeCloseTo((lats[0] + lats[1]) / 2, 9)
    expect(bias.lng).toBeCloseTo(CENTRE.lng, 9)
    expect(result.ok && result.trip.place.label).toBe("Winter Park, Florida")
  })

  it("maps not_found to place_not_found and unavailable to error", async () => {
    m.findPlace.mockResolvedValue({ ok: false, reason: "not_found" })
    expect(await planTripV2(input({ where: "Nowhere" }))).toEqual({ ok: false, reason: "place_not_found" })
    m.findPlace.mockResolvedValue({ ok: false, reason: "unavailable" })
    expect(await planTripV2(input({ where: "Nowhere" }))).toEqual({ ok: false, reason: "error" })
    expect(m.loadYearTotals).not.toHaveBeenCalled()
    expect(m.drivingTimes).not.toHaveBeenCalled()
  })
})

describe("planTripV2 circle and rule", () => {
  it("keeps the far person out entirely and leaves off an inside person under the bar", async () => {
    setPeople([person("near", 5), person("mid", 20), person("far", 40)])
    m.loadYearTotals.mockResolvedValue(totals({ near: [150000, 0], mid: [99999, 0], far: [900000, 0] }))
    const result = await planTripV2(input({ within: 25, atLeast: 1000 }))
    if (!result.ok) throw new Error("expected a trip")
    const { trip } = result
    expect(trip.stops.map((s) => s.id)).toEqual(["near"])
    expect(trip.leftOff).toEqual([{ id: "mid", reason: "under" }])
    expect(trip.matched).toBe(1)
    expect(JSON.stringify(trip)).not.toContain("far")
    expect(m.loadYearTotals.mock.calls[0][2]).not.toContain("far")
  })

  it("asks for totals for everyone inside the circle, whatever their saved last-gift date says", async () => {
    setPeople([
      person("recent", 3, { lastGiftDate: "2026-05-01" }),
      person("lastyear", 4, { lastGiftDate: "2025-01-01" }),
      person("old", 5, { lastGiftDate: "2024-12-31" }),
      person("never", 6, { lastGiftDate: null }),
      person("outside", 40, { lastGiftDate: "2026-05-01" }),
    ])
    // "never" has a gift this year that the saved date missed (an import that did not recalculate).
    m.loadYearTotals.mockResolvedValue(totals({ recent: [5000, 0], lastyear: [0, 7000], never: [200000, 0] }))
    const result = await planTripV2(input({ within: 25, atLeast: "anyone" }))
    expect(m.loadYearTotals).toHaveBeenCalledTimes(1)
    const [, , ids, today] = m.loadYearTotals.mock.calls[0]
    expect([...ids].sort()).toEqual(["lastyear", "never", "old", "recent"])
    expect(today).toBe("2026-06-15")
    if (!result.ok) throw new Error("expected a trip")
    const byId = new Map(result.trip.stops.map((s) => [s.id, s]))
    expect([...byId.keys()].sort()).toEqual(["lastyear", "never", "old", "recent"])
    expect(byId.get("old")).toMatchObject({ givenThisYear: 0, givenLastYear: 0 })
    expect(byId.get("never")).toMatchObject({ givenThisYear: 2000, givenLastYear: 0 })
    expect(byId.get("recent")).toMatchObject({ givenThisYear: 50, givenLastYear: 0 })
    expect(byId.get("lastyear")).toMatchObject({ givenThisYear: 0, givenLastYear: 70 })
  })

  it("puts nobody on the trip when nobody is inside and never asks for driving times", async () => {
    setPeople([person("far", 40)])
    const result = await planTripV2(input({ within: 10 }))
    expect(result.ok && result.trip).toMatchObject({ stops: [], matched: 0, leftOff: [], totalMinutes: null })
    expect(m.drivingTimes).not.toHaveBeenCalled()
  })

  it("caps a trip at ten stops and leaves the rest off as full", async () => {
    const people = Array.from({ length: 12 }, (_, i) => person(`p${String(i).padStart(2, "0")}`, i + 1))
    setPeople(people)
    m.loadYearTotals.mockResolvedValue(
      totals(Object.fromEntries(people.map((p, i) => [p.id, [(100 - i) * 100000, 0] as [number, number]])))
    )
    const result = await planTripV2(input({ within: 25, atLeast: "anyone" }))
    if (!result.ok) throw new Error("expected a trip")
    expect(result.trip.stops).toHaveLength(10)
    expect(result.trip.matched).toBe(12)
    expect(result.trip.leftOff).toEqual([
      { id: "p10", reason: "full" },
      { id: "p11", reason: "full" },
    ])
    expect(m.drivingTimes.mock.calls[0][0]).toHaveLength(11)
  })
})

describe("planTripV2 order", () => {
  function twoStops() {
    setPeople([person("A", 5), person("B", 10)])
    m.loadYearTotals.mockResolvedValue(totals({ A: [200000, 0], B: [100000, 0] }))
  }

  it("follows the faster road order and reports minutes from seconds", async () => {
    twoStops()
    // 0 = place, 1 = A, 2 = B. Place -> B -> A takes 300 s; place -> A -> B takes 1900 s.
    m.drivingTimes.mockResolvedValue([
      [0, 1000, 100],
      [1000, 0, 900],
      [100, 200, 0],
    ])
    const result = await planTripV2(input())
    if (!result.ok) throw new Error("expected a trip")
    const { stops, totalMinutes } = result.trip
    expect(stops.map((s) => s.id)).toEqual(["B", "A"])
    expect(stops.map((s) => s.order)).toEqual([1, 2])
    expect(stops[0].minutesFromPrevious).toBeCloseTo(100 / 60, 9)
    expect(stops[1].minutesFromPrevious).toBeCloseTo(200 / 60, 9)
    expect(totalMinutes).toBeCloseTo(300 / 60, 9)

    const points = m.drivingTimes.mock.calls[0][0] as Array<{ lat: number; lng: number }>
    expect(points).toHaveLength(3)
    expect(points[0]).toEqual({ lat: 28.6, lng: -81.35 })
    // A is 5 miles north and B 10: the place first, then the chosen stops.
    expect(points.slice(1).map(milesNorthOf)).toEqual([5, 10])
    for (const p of points) {
      // Positions only: no id, name or gift date goes to the request.
      expect(Object.keys(p).sort()).toEqual(["lat", "lng"])
      expect(Number.isFinite(p.lat)).toBe(true)
      expect(Number.isFinite(p.lng)).toBe(true)
    }
  })

  it.each([
    ["no table", null],
    [
      "a table with a missing time",
      [
        [0, 1000, null],
        [1000, 0, 900],
        [100, 200, 0],
      ],
    ],
  ])("falls back to nearest first with no times: %s", async (_label, table) => {
    twoStops()
    m.drivingTimes.mockResolvedValue(table)
    const result = await planTripV2(input())
    if (!result.ok) throw new Error("expected a trip")
    const { stops, totalMinutes } = result.trip
    expect(stops.map((s) => s.id)).toEqual(["A", "B"])
    expect(stops.map((s) => s.order)).toEqual([1, 2])
    expect(totalMinutes).toBeNull()
    for (const s of stops) {
      expect(s.minutesFromPrevious).toBeNull()
      expect(s.milesFromPrevious).toBeGreaterThan(0)
    }
  })
})

describe("planTripV2 meter and privacy", () => {
  function readyAndBig() {
    setPeople([
      person("ready", 5, { meter: { fill: 10, capacity: 10 } }),
      person("big", 8, { meter: { fill: 1, capacity: 10 } }),
    ])
    m.loadYearTotals.mockResolvedValue(totals({ ready: [10000, 0], big: [900000, 0] }))
  }

  /** The chosen stops in ranked order, named by how far north they were placed (ready 5 miles, big 8). */
  function rankedIds(): string[] {
    const points = m.drivingTimes.mock.calls[0][0] as Array<{ lat: number; lng: number }>
    return points.slice(1).map((p) => (milesNorthOf(p) === 5 ? "ready" : milesNorthOf(p) === 8 ? "big" : "?"))
  }

  it("with the meter off, reads people without meters and does not rank a full meter first", async () => {
    m.getOrgFeatures.mockResolvedValue({ experience_v2: true, touchpoint_meter: false, quick_log: false })
    readyAndBig()
    await planTripV2(input())
    expect(m.loadMapPeople.mock.calls[0][2]).toEqual({ meterOn: false })
    expect(rankedIds()).toEqual(["big", "ready"])
  })

  it("with the meter on, ranks a full meter first", async () => {
    readyAndBig()
    await planTripV2(input())
    expect(m.loadMapPeople.mock.calls[0][2]).toEqual({ meterOn: true })
    expect(rankedIds()).toEqual(["ready", "big"])
  })

  it("carries no names in the result", async () => {
    setPeople([
      person("a", 5, { name: "Zephaniah Quillfeather", city: "Quillton" }),
      person("b", 10, { name: "Ottoline Brackenridge" }),
      person("c", 60, { name: "Thaddeus Faraway" }),
    ])
    m.loadYearTotals.mockResolvedValue(totals({ a: [1000, 0], b: [2000, 0], c: [3000, 0] }))
    const result = await planTripV2(input({ atLeast: "recent", within: 25 }))
    expect(result.ok).toBe(true)
    const text = JSON.stringify(result)
    for (const needle of ["Zephaniah", "Quillfeather", "Quillton", "Ottoline", "Brackenridge", "Thaddeus", "Faraway"]) {
      expect(text).not.toContain(needle)
    }
  })
})

describe("errors", () => {
  it("answers error, never throws, when the people read fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    m.loadMapPeople.mockRejectedValue(new Error("db down"))
    expect(await getDonorMapV2({ timeZone: "UTC" })).toEqual({ ok: false, reason: "error" })
    expect(await planTripV2(input())).toEqual({ ok: false, reason: "error" })
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe("getDonorMapV2", () => {
  it("returns the organisation's map with the viewer, features and local today", async () => {
    const people = [person("a", 1), person("b", 2)]
    m.loadMapPeople.mockResolvedValue({ total: 5, people, notOnMap: { noAddress: 2, unplaced: 1 } })
    m.getOrgFeatures.mockResolvedValue({ experience_v2: true, touchpoint_meter: true, quick_log: false })
    // 12:00 UTC on 2026-06-15 is already the 16th in Auckland.
    const result = await getDonorMapV2({ timeZone: "Pacific/Auckland" })
    expect(result).toEqual({
      ok: true,
      data: {
        today: "2026-06-16",
        timeZone: "Pacific/Auckland",
        viewerId: USER,
        features: { meter: true, quickLog: false },
        total: 5,
        people,
        notOnMap: { noAddress: 2, unplaced: 1 },
        standKnown: true,
        // An empty team means the read failed (the signed-in user is always on it): the filter hides.
        owners: null,
      },
    })
    expect(m.loadMapPeople).toHaveBeenCalledWith(ADMIN, ORG, { meterOn: true })
  })

  it("labels where each person stands by the donors list's rule, and lists the team without emails", async () => {
    const people = [
      person("new", 1, { lastGiftDate: "2026-05-01" }),
      person("none", 2, { lastGiftDate: null }),
      person("giving", 3, { lastGiftDate: "2026-04-01" }),
      person("slip", 4, { lastGiftDate: "2025-03-01" }),
      person("monthly", 5, { lastGiftDate: "2026-02-01" }),
      person("quiet", 6, { lastGiftDate: "2023-01-01", assignedTo: "u1" }),
    ]
    setPeople(people)
    m.loadFirstGifts.mockResolvedValue({ new: { date: "2026-05-01", amount: 50 } })
    m.loadMonthlyStopped.mockResolvedValue(["monthly"])
    m.listOrgAssignees.mockResolvedValue([{ user_id: "u1", name: "Dana", email: "dana@example.org" }])
    const result = await getDonorMapV2({ timeZone: "UTC" })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.fromEntries(result.data.people.map((p) => [p.id, p.stand]))).toEqual({
      new: "new",
      none: "none",
      giving: "giving",
      slip: "slipping",
      monthly: "slipping",
      quiet: "quiet",
    })
    expect(result.data.people.find((p) => p.id === "quiet")?.assignedTo).toBe("u1")
    expect(result.data.standKnown).toBe(true)
    expect(result.data.owners).toEqual([{ userId: "u1", name: "Dana" }])
    expect(JSON.stringify(result.data)).not.toContain("dana@example.org")
    // The team is read for the session's organisation, passed in (no second sign-in lookup).
    expect(m.listOrgAssignees).toHaveBeenCalledWith(ORG)
    expect(m.loadFirstGifts).toHaveBeenCalledWith(ADMIN, ORG, "2026-06-15")
    expect(m.loadMonthlyStopped.mock.calls[0][0]).toBe(ADMIN)
    expect(m.loadMonthlyStopped.mock.calls[0][1]).toBe(ORG)
  })

  it("still answers when the standing reads or the team read fail, hiding only those filters", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    setPeople([person("a", 1)])
    m.loadMonthlyStopped.mockRejectedValue(new Error("db down"))
    m.listOrgAssignees.mockRejectedValue(new Error("auth down"))
    const result = await getDonorMapV2({ timeZone: "UTC" })
    expect(result.ok && result.data).toMatchObject({ standKnown: false, owners: null })
    expect(result.ok && result.data.people[0].stand).toBeNull()
    spy.mockRestore()
  })

  it("falls back to UTC for an invalid time zone", async () => {
    const result = await getDonorMapV2({ timeZone: "Not/AZone" })
    expect(result.ok && result.data).toMatchObject({ today: "2026-06-15", timeZone: "UTC" })
  })
})
