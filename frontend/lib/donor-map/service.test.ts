import { beforeEach, describe, expect, it, vi } from "vitest"

import { UNNAMED_DONOR } from "@/lib/home/derive"
import type { MeterReading } from "@/lib/home/types"

const m = vi.hoisted(() => ({
  loadMeters: vi.fn(),
  fetchGiftHistory: vi.fn(),
}))

vi.mock("@/lib/donors-list/service", () => ({ loadMeters: m.loadMeters }))
vi.mock("@/lib/home/service", () => ({ fetchGiftHistory: m.fetchGiftHistory }))

import { loadMapPeople, loadYearTotals } from "./service"

type Admin = Parameters<typeof loadMapPeople>[0]

const ORG = "org-session"

interface Row {
  id: string
  display_name: string | null
  city: string | null
  state: string | null
  billing_address: string | null
  zip: string | null
  last_donation_date: string | null
  last_donation_amount: unknown
  total_lifetime_value: unknown
  location_lat: unknown
  location_lng: unknown
  email?: string | null
}

function row(id: string, over: Partial<Row> = {}): Row {
  return {
    id,
    display_name: `Name ${id}`,
    city: null,
    state: null,
    billing_address: null,
    zip: null,
    last_donation_date: null,
    last_donation_amount: null,
    total_lifetime_value: null,
    location_lat: 28.6,
    location_lng: -81.35,
    ...over,
  }
}

interface Fake {
  admin: Admin
  tables: string[]
  selects: string[]
  eqs: Array<[string, unknown]>
  ranges: Array<[number, number]>
}

/** A chainable stand-in for the admin client; `range` resolves one page of `rows`, or the error. */
function fake(rows: Row[], error: { message: string } | null = null): Fake {
  const f: Fake = { admin: null as unknown as Admin, tables: [], selects: [], eqs: [], ranges: [] }
  const builder = {
    select(columns: string) {
      f.selects.push(columns)
      return builder
    },
    eq(column: string, value: unknown) {
      f.eqs.push([column, value])
      return builder
    },
    order() {
      return builder
    },
    range(from: number, to: number) {
      f.ranges.push([from, to])
      return Promise.resolve(error ? { data: null, error } : { data: rows.slice(from, to + 1), error: null })
    },
  }
  f.admin = {
    from(table: string) {
      f.tables.push(table)
      return builder
    },
  } as unknown as Admin
  return f
}

const reading = (n: number): MeterReading => ({ fill: n, capacity: 10 }) as unknown as MeterReading

beforeEach(() => {
  m.loadMeters.mockReset()
  m.fetchGiftHistory.mockReset()
  m.loadMeters.mockResolvedValue({})
  m.fetchGiftHistory.mockResolvedValue([])
})

describe("loadMapPeople: the read", () => {
  it("reads only donors, filtered by the organisation passed in, on every page", async () => {
    const f = fake(Array.from({ length: 2500 }, (_, i) => row(`d${i}`)))
    await loadMapPeople(f.admin, ORG, { meterOn: false })
    expect(new Set(f.tables)).toEqual(new Set(["donors"]))
    expect(f.tables.length).toBe(f.ranges.length)
    expect(f.eqs.length).toBe(f.ranges.length)
    for (const e of f.eqs) expect(e).toEqual(["org_id", ORG])
  })

  it("pages until a short page and counts every row", async () => {
    const f = fake(Array.from({ length: 2500 }, (_, i) => row(`d${i}`)))
    const out = await loadMapPeople(f.admin, ORG, { meterOn: false })
    expect(out.total).toBe(2500)
    expect(out.people).toHaveLength(2500)
    expect(f.ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ])
  })

  it("rejects when the donors read fails", async () => {
    const f = fake([], { message: "boom" })
    await expect(loadMapPeople(f.admin, ORG, { meterOn: false })).rejects.toThrow("boom")
  })
})

describe("loadMapPeople: placed or not", () => {
  it("places valid numbers and numeric strings, and refuses the rest", async () => {
    const f = fake([
      row("num", { location_lat: 10, location_lng: 20 }),
      row("str", { location_lat: "10.5", location_lng: "-20.25" }),
      row("nolat", { location_lat: null }),
      row("nolng", { location_lng: null }),
      row("junk", { location_lat: "abc", location_lng: "x" }),
      row("lat91", { location_lat: 91 }),
      row("lng181", { location_lng: -181 }),
      row("empty", { location_lat: "", location_lng: "" }),
    ])
    const out = await loadMapPeople(f.admin, ORG, { meterOn: false })
    expect(out.total).toBe(8)
    expect(out.people.map((p) => p.id)).toEqual(["num", "str"])
    expect(out.people[1]).toMatchObject({ lat: 10.5, lng: -20.25 })
    expect(out.notOnMap.noAddress + out.notOnMap.unplaced).toBe(6)
  })

  it("splits the unplaced into no address and something to look up", async () => {
    const none = { location_lat: null, location_lng: null }
    const f = fake([
      row("blank", none),
      row("spaces", { ...none, billing_address: "  ", city: " ", state: "", zip: " " }),
      row("street", { ...none, billing_address: "1 Main St" }),
      row("cityState", { ...none, city: "Orlando", state: "FL" }),
      row("zip", { ...none, zip: "32801" }),
      // buildAddressForGeocode needs city and state together, so a city alone is no address
      row("cityOnly", { ...none, city: "Orlando" }),
    ])
    const out = await loadMapPeople(f.admin, ORG, { meterOn: false })
    expect(out.people).toEqual([])
    expect(out.notOnMap).toEqual({ noAddress: 3, unplaced: 3 })
  })
})

describe("loadMapPeople: what leaves", () => {
  it("sends only the MapPerson keys", async () => {
    const f = fake([
      row("a", {
        billing_address: "1 Main St",
        zip: "32801",
        email: "a@example.org",
        city: "Orlando",
        state: "FL",
        last_donation_date: "2026-03-01",
        last_donation_amount: 25,
      }),
    ])
    const out = await loadMapPeople(f.admin, ORG, { meterOn: false })
    expect(Object.keys(out.people[0]).sort()).toEqual(
      [
        "id",
        "name",
        "city",
        "state",
        "lat",
        "lng",
        "lastGiftDate",
        "lastGiftAmount",
        "lifetimeGiving",
        "meter",
        "assignedTo",
        "stand",
      ].sort()
    )
    expect(out.people[0]).toMatchObject({ city: "Orlando", state: "FL" })
  })

  it("falls back for a missing name and normalises gift fields", async () => {
    const f = fake([
      row("n1", { display_name: null }),
      row("n2", { display_name: "   " }),
      row("n3", { display_name: "  Ada  ", last_donation_date: "2026-03-01T14:30:00+00:00", last_donation_amount: "125.50", total_lifetime_value: "5400.25" }),
      row("n4", { last_donation_amount: null, last_donation_date: null }),
    ])
    const { people } = await loadMapPeople(f.admin, ORG, { meterOn: false })
    expect(people[0].name).toBe(UNNAMED_DONOR)
    expect(people[1].name).toBe(UNNAMED_DONOR)
    expect(people[2]).toMatchObject({ name: "Ada", lastGiftDate: "2026-03-01", lastGiftAmount: 125.5, lifetimeGiving: 5400.25 })
    expect(people[3]).toMatchObject({ lastGiftDate: null, lastGiftAmount: null, lifetimeGiving: 0 })
  })
})

describe("loadMapPeople: meters", () => {
  it("attaches readings by donor id when on", async () => {
    const f = fake([row("a"), row("b")])
    m.loadMeters.mockResolvedValue({ a: reading(3), other: reading(9) })
    const { people } = await loadMapPeople(f.admin, ORG, { meterOn: true })
    expect(m.loadMeters).toHaveBeenCalledTimes(1)
    expect(m.loadMeters).toHaveBeenCalledWith(f.admin, ORG)
    expect(people[0].meter).toEqual(reading(3))
    expect(people[1].meter).toBeNull()
  })

  it("does not read meters when off", async () => {
    const f = fake([row("a")])
    m.loadMeters.mockResolvedValue({ a: reading(3) })
    const { people } = await loadMapPeople(f.admin, ORG, { meterOn: false })
    expect(m.loadMeters).not.toHaveBeenCalled()
    expect(people[0].meter).toBeNull()
  })
})

describe("loadYearTotals", () => {
  const admin = { dummy: true } as unknown as Admin
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `d${i}`)

  it("does nothing for no ids", async () => {
    const out = await loadYearTotals(admin, ORG, [], "2026-12-03")
    expect(out.size).toBe(0)
    expect(m.fetchGiftHistory).not.toHaveBeenCalled()
  })

  it("asks with the admin, the organisation and January 1 of last year", async () => {
    await loadYearTotals(admin, ORG, ids(10), "2026-12-03")
    for (const call of m.fetchGiftHistory.mock.calls) {
      expect(call[0]).toBe(admin)
      expect(call[1]).toBe(ORG)
      expect(call[3]).toBe("2025-01-01")
    }
  })

  it("asks for a duplicated id once", async () => {
    await loadYearTotals(admin, ORG, ["a", "a", "a"], "2026-12-03")
    expect(m.fetchGiftHistory).toHaveBeenCalledTimes(1)
    expect(m.fetchGiftHistory.mock.calls[0][2]).toEqual(["a"])
  })

  it("splits 10 ids into at most 4 calls covering each id once", async () => {
    await loadYearTotals(admin, ORG, ids(10), "2026-12-03")
    expect(m.fetchGiftHistory.mock.calls.length).toBeLessThanOrEqual(4)
    const asked = m.fetchGiftHistory.mock.calls.flatMap((c) => c[2] as string[])
    expect(asked.slice().sort()).toEqual(ids(10).sort())
  })

  it("makes one call for one id", async () => {
    await loadYearTotals(admin, ORG, ["a"], "2026-12-03")
    expect(m.fetchGiftHistory).toHaveBeenCalledTimes(1)
  })

  it("returns cents for this calendar year and last", async () => {
    m.fetchGiftHistory.mockImplementation(async (_a: unknown, _o: string, batch: string[]) =>
      batch.includes("a")
        ? [
            { id: "g1", donorId: "a", amount: 10.1, date: "2026-02-01" },
            { id: "g2", donorId: "a", amount: 0.2, date: "2026-06-01" },
            { id: "g3", donorId: "a", amount: 50, date: "2025-05-05" },
            { id: "g4", donorId: "a", amount: 999, date: "2024-05-05" },
          ]
        : [{ id: "g5", donorId: "b", amount: 7, date: "2025-12-31" }]
    )
    const out = await loadYearTotals(admin, ORG, ["a", "b"], "2026-12-03")
    expect(out.get("a")).toEqual({ thisYearCents: 1030, lastYearCents: 5000 })
    expect(out.get("b")).toEqual({ thisYearCents: 0, lastYearCents: 700 })
  })

  it("rejects when a gift read fails", async () => {
    m.fetchGiftHistory.mockRejectedValue(new Error("gifts down"))
    await expect(loadYearTotals(admin, ORG, ids(5), "2026-12-03")).rejects.toThrow("gifts down")
  })
})
