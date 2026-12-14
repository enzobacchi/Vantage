import { describe, expect, it } from "vitest"

import { MAX_ROWS } from "@/lib/reports/run-filter-query"

import { ENGINE_CAP, mayBeIncomplete, ownerIs, passesLate, type LateFacts } from "./members"
import type { Compiled } from "./types"

const compiled = (over: Partial<Compiled> = {}): Compiled => ({
  filters: [],
  windows: [],
  owner: null,
  monthlyMissed: false,
  narrowsLate: false,
  fields: [],
  ...over,
})

const facts = (over: Partial<LateFacts> = {}): LateFacts => ({
  windowSums: [],
  ownerMatches: () => true,
  monthlyMissedIds: null,
  ...over,
})

describe("ownerIs", () => {
  it("treats NO_OWNER as unassigned", () => {
    expect(ownerIs("none", null)).toBe(true)
    expect(ownerIs("none", "u1")).toBe(false)
    expect(ownerIs("u1", "u1")).toBe(true)
    expect(ownerIs("u1", "u2")).toBe(false)
    expect(ownerIs("u1", null)).toBe(false)
  })
})

describe("passesLate", () => {
  const window = (op: "gte" | "gt") => ({ from: "2026-01-01", to: "2026-12-31", total: { op, amount: 500 } })

  it("compares a window total with gte and gt", () => {
    const f = facts({ windowSums: [new Map([["d1", 500]])] })
    expect(passesLate("d1", compiled({ windows: [window("gte")] }), f)).toBe(true)
    expect(passesLate("d1", compiled({ windows: [window("gt")] }), f)).toBe(false)
  })

  it("counts a missing sum as 0", () => {
    const f = facts({ windowSums: [new Map()] })
    expect(passesLate("d1", compiled({ windows: [window("gte")] }), f)).toBe(false)
  })

  it("ignores a window with no total", () => {
    const c = compiled({ windows: [{ from: "2026-01-01", to: "2026-12-31" }] })
    expect(passesLate("d1", c, facts())).toBe(true)
  })

  it("fails when the owner does not match", () => {
    expect(passesLate("d1", compiled({ owner: "u1" }), facts({ ownerMatches: () => false }))).toBe(false)
    expect(passesLate("d1", compiled({ owner: "u1" }), facts({ ownerMatches: () => true }))).toBe(true)
  })

  it("checks monthly givers, and throws when they are missing", () => {
    const c = compiled({ monthlyMissed: true })
    expect(passesLate("d1", c, facts({ monthlyMissedIds: new Set(["d1"]) }))).toBe(true)
    expect(passesLate("d2", c, facts({ monthlyMissedIds: new Set(["d1"]) }))).toBe(false)
    expect(() => passesLate("d1", c, facts())).toThrow("The monthly givers could not be loaded.")
  })

  it("passes when nothing is late", () => {
    expect(passesLate("d1", compiled(), facts())).toBe(true)
  })
})

describe("mayBeIncomplete", () => {
  it("uses the report engine's own cap", () => {
    expect(ENGINE_CAP).toBe(MAX_ROWS)
  })

  it("matches the engine's 5,000-person cut", () => {
    expect(mayBeIncomplete({ engineNeeded: false, orgCount: 9000, narrowsLate: true, matched: 9000 })).toBe(false)
    expect(mayBeIncomplete({ engineNeeded: true, orgCount: 5001, narrowsLate: true, matched: 3 })).toBe(true)
    expect(mayBeIncomplete({ engineNeeded: true, orgCount: 5001, narrowsLate: false, matched: 5000 })).toBe(true)
    expect(mayBeIncomplete({ engineNeeded: true, orgCount: 5001, narrowsLate: false, matched: 4999 })).toBe(false)
    expect(mayBeIncomplete({ engineNeeded: true, orgCount: 5000, narrowsLate: true, matched: 5000 })).toBe(false)
  })
})
