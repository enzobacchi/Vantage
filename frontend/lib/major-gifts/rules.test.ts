import { describe, expect, it } from "vitest"

import {
  DEFAULT_RULES,
  MAX_AMOUNT,
  buildGroups,
  filterByOwner,
  groupOf,
  isOutOfTouch,
  parseOwnerParam,
  parseRulesRow,
  portfolios,
  reasonsFor,
  showOwnerPills,
} from "./rules"
import type { Candidate, MajorGiftRules, PersonMeter, PersonRow } from "./types"

const TODAY = "2026-12-03"
const ON = { meterOn: true }
const OFF = { meterOn: false }

function meter(fill: number, capacity: number, over: Partial<PersonMeter> = {}): PersonMeter {
  return { fill, capacity, manual: false, cycleStartedAt: null, ...over }
}

function cand(over: Partial<Candidate> = {}): Candidate {
  return { id: "d1", ownerId: null, meter: null, hasOpenAsk: false, meetsAmount: false, ...over }
}

function person(over: Partial<PersonRow> = {}): PersonRow {
  return {
    id: "p1",
    name: "Dana Reyes",
    shortName: "Dana",
    donorType: "individual",
    ownerId: null,
    meter: meter(10, 100),
    lastTouch: { label: "Text", date: "2026-11-18" },
    lastGift: null,
    reasons: ["working"],
    openAskId: null,
    ready: null,
    ...over,
  }
}

const allOn: MajorGiftRules = { ...DEFAULT_RULES, includeAmount: true, amount: 1000 }

describe("reasonsFor", () => {
  it("counts a meter at exactly two thirds and not just under", () => {
    expect(reasonsFor(cand({ meter: meter(100, 150) }), DEFAULT_RULES, ON)).toEqual(["working"])
    expect(reasonsFor(cand({ meter: meter(99, 150) }), DEFAULT_RULES, ON)).toEqual([])
  })

  it("counts a hand-set meter only when the meter is on", () => {
    const c = cand({ meter: meter(0, 100, { manual: true }) })
    expect(reasonsFor(c, DEFAULT_RULES, ON)).toEqual(["working"])
    expect(reasonsFor(c, DEFAULT_RULES, OFF)).toEqual([])
  })

  it("ignores the meter when it is off but counts an open ask", () => {
    expect(reasonsFor(cand({ meter: meter(100, 100) }), DEFAULT_RULES, OFF)).toEqual([])
    expect(reasonsFor(cand({ hasOpenAsk: true }), DEFAULT_RULES, OFF)).toEqual(["working"])
  })

  it("counts an open ask with the meter on and no meter", () => {
    expect(reasonsFor(cand({ hasOpenAsk: true }), DEFAULT_RULES, ON)).toEqual(["working"])
  })

  it("brings in anyone assigned, and the amount rule", () => {
    expect(reasonsFor(cand({ ownerId: "u1" }), DEFAULT_RULES, ON)).toEqual(["assigned"])
    expect(reasonsFor(cand({ meetsAmount: true }), allOn, ON)).toEqual(["amount"])
  })

  it("ignores meetsAmount when the amount rule is off", () => {
    expect(reasonsFor(cand({ meetsAmount: true }), DEFAULT_RULES, ON)).toEqual([])
  })

  it("lists each reason once, in order", () => {
    const c = cand({ ownerId: "u1", hasOpenAsk: true, meetsAmount: true, meter: meter(100, 100) })
    expect(reasonsFor(c, allOn, ON)).toEqual(["working", "assigned", "amount"])
  })

  it("respects each rule switched off", () => {
    const c = cand({ ownerId: "u1", hasOpenAsk: true, meetsAmount: true })
    expect(reasonsFor(c, { ...allOn, includeWorking: false }, ON)).toEqual(["assigned", "amount"])
    expect(reasonsFor(c, { ...allOn, includeAssigned: false }, ON)).toEqual(["working", "amount"])
    expect(reasonsFor(c, { ...allOn, includeAmount: false }, ON)).toEqual(["working", "assigned"])
    expect(reasonsFor(c, { ...allOn, includeWorking: false, includeAssigned: false, includeAmount: false }, ON)).toEqual([])
  })

  it("returns nothing for a person no rule brings in", () => {
    expect(reasonsFor(cand(), allOn, ON)).toEqual([])
  })
})

describe("isOutOfTouch", () => {
  it("is true for no touchpoint", () => {
    expect(isOutOfTouch(null, TODAY)).toBe(true)
  })

  it("is false at 59 days, true at 60 and 61", () => {
    expect(isOutOfTouch("2026-10-05", TODAY)).toBe(false) // 59
    expect(isOutOfTouch("2026-10-04", TODAY)).toBe(true) // 60
    expect(isOutOfTouch("2026-10-03", TODAY)).toBe(true) // 61
  })
})

describe("groupOf", () => {
  it("puts a full meter first, even when silent", () => {
    expect(groupOf(person({ meter: meter(80, 80), lastTouch: null }), TODAY, ON)).toBe("ready")
    expect(groupOf(person({ meter: meter(90, 80) }), TODAY, ON)).toBe("ready")
  })

  it("puts close but silent into out of touch", () => {
    expect(groupOf(person({ meter: meter(100, 150), lastTouch: { label: "Call", date: "2026-09-22" } }), TODAY, ON)).toBe(
      "out_of_touch"
    )
  })

  it("puts never touched into out of touch", () => {
    expect(groupOf(person({ lastTouch: null }), TODAY, ON)).toBe("out_of_touch")
  })

  it("splits the rest at two thirds", () => {
    expect(groupOf(person({ meter: meter(100, 150) }), TODAY, ON)).toBe("close")
    expect(groupOf(person({ meter: meter(99, 150) }), TODAY, ON)).toBe("building")
  })

  it("treats someone without a meter as with the meter off", () => {
    expect(groupOf(person({ meter: null }), TODAY, ON)).toBe("in_touch")
    expect(groupOf(person({ meter: null, lastTouch: null }), TODAY, ON)).toBe("out_of_touch")
  })

  it("has only in touch and out of touch with the meter off", () => {
    expect(groupOf(person({ meter: null }), TODAY, OFF)).toBe("in_touch")
    expect(groupOf(person({ meter: meter(80, 80) }), TODAY, OFF)).toBe("in_touch")
    expect(groupOf(person({ meter: null, lastTouch: null }), TODAY, OFF)).toBe("out_of_touch")
  })
})

describe("buildGroups", () => {
  it("has every key, empty when no one", () => {
    expect(buildGroups([], TODAY, ON)).toEqual({ ready: [], out_of_touch: [], close: [], building: [], in_touch: [] })
  })

  it("orders ready by meter size, largest first, ties by name", () => {
    const g = buildGroups(
      [
        person({ id: "a", name: "Zed", meter: meter(80, 80) }),
        person({ id: "b", name: "Amy", meter: meter(150, 150) }),
        person({ id: "c", name: "Bob", meter: meter(80, 80) }),
      ],
      TODAY,
      ON
    )
    expect(g.ready.map((p) => p.id)).toEqual(["b", "c", "a"])
  })

  it("orders close by points to go, fewest first, ties by name", () => {
    const g = buildGroups(
      [
        person({ id: "a", name: "Zed", meter: meter(100, 150) }),
        person({ id: "b", name: "Amy", meter: meter(140, 150) }),
        person({ id: "c", name: "Bob", meter: meter(100, 150) }),
      ],
      TODAY,
      ON
    )
    expect(g.close.map((p) => p.id)).toEqual(["b", "c", "a"])
  })

  it("orders building by how full, fullest first, ties by name", () => {
    const g = buildGroups(
      [
        person({ id: "a", name: "Zed", meter: meter(10, 100) }),
        person({ id: "b", name: "Amy", meter: meter(50, 100) }),
        person({ id: "c", name: "Bob", meter: meter(10, 100) }),
        person({ id: "d", name: "Dee", meter: meter(25, 50) }),
      ],
      TODAY,
      ON
    )
    expect(g.building.map((p) => p.id)).toEqual(["b", "d", "c", "a"])
  })

  it("orders out of touch by longest silence, then never touched by last gift", () => {
    const g = buildGroups(
      [
        person({ id: "never-small", name: "Ann", lastTouch: null, lastGift: { amount: 100, date: "2026-01-01" } }),
        person({ id: "recent", name: "Bea", lastTouch: { label: "Call", date: "2026-10-01" } }),
        person({ id: "never-big", name: "Cal", lastTouch: null, lastGift: { amount: 5000, date: "2026-01-01" } }),
        person({ id: "never-none", name: "Dot", lastTouch: null, lastGift: null }),
        person({ id: "oldest", name: "Eve", lastTouch: { label: "Call", date: "2026-06-01" } }),
        person({ id: "tie-b", name: "Fay", lastTouch: null, lastGift: { amount: 100, date: "2026-01-01" } }),
      ],
      TODAY,
      ON
    )
    expect(g.out_of_touch.map((p) => p.id)).toEqual(["oldest", "recent", "never-big", "never-small", "tie-b", "never-none"])
  })

  it("orders in touch by newest touchpoint first, ties by name", () => {
    const g = buildGroups(
      [
        person({ id: "a", name: "Zed", meter: null, lastTouch: { label: "Text", date: "2026-11-20" } }),
        person({ id: "b", name: "Amy", meter: null, lastTouch: { label: "Text", date: "2026-11-25" } }),
        person({ id: "c", name: "Bob", meter: null, lastTouch: { label: "Text", date: "2026-11-20" } }),
      ],
      TODAY,
      OFF
    )
    expect(g.in_touch.map((p) => p.id)).toEqual(["b", "c", "a"])
    expect(g.ready).toEqual([])
    expect(g.close).toEqual([])
  })
})

describe("filterByOwner", () => {
  const rows = [{ ownerId: "u1" }, { ownerId: null }, { ownerId: "u2" }]
  it("returns everyone for null", () => {
    expect(filterByOwner(rows, null)).toHaveLength(3)
  })
  it("narrows to one owner", () => {
    expect(filterByOwner(rows, "u1")).toEqual([{ ownerId: "u1" }])
  })
})

describe("owner pills", () => {
  const team = [
    { userId: "u1", name: "Dana Reyes" },
    { userId: "u2", name: "Sam Lee" },
  ]
  it("accepts a current team member's id only", () => {
    expect(parseOwnerParam("u2", team)).toBe("u2")
    expect(parseOwnerParam("stranger", team)).toBeNull()
    expect(parseOwnerParam("", team)).toBeNull()
    expect(parseOwnerParam(null, team)).toBeNull()
    expect(parseOwnerParam(undefined, team)).toBeNull()
  })
  it("shows pills for two or more people", () => {
    expect(showOwnerPills(team.slice(0, 1))).toBe(false)
    expect(showOwnerPills(team)).toBe(true)
    expect(showOwnerPills([])).toBe(false)
  })
})

describe("portfolios", () => {
  const team = [
    { userId: "u1", name: "Dana Reyes" },
    { userId: "u2", name: "Sam Lee" },
    { userId: "u3", name: "Pat Moore" },
  ]
  it("counts by group, in team order, omitting members with no one", () => {
    const rows = [
      person({ id: "a", ownerId: "u2", meter: meter(80, 80) }),
      person({ id: "b", ownerId: "u2", meter: meter(100, 150) }),
      person({ id: "c", ownerId: "u2", lastTouch: null }),
      person({ id: "d", ownerId: "u1" }),
      person({ id: "e", ownerId: null, meter: meter(80, 80) }),
    ]
    const result = portfolios(rows, team, { u2: 31 }, TODAY, ON)
    expect(result).toEqual([
      { userId: "u1", name: "Dana Reyes", people: 1, touchpointsThisWeek: 0, ready: 0, close: 0, outOfTouch: 0 },
      { userId: "u2", name: "Sam Lee", people: 3, touchpointsThisWeek: 31, ready: 1, close: 1, outOfTouch: 1 },
    ])
  })
})

describe("parseRulesRow", () => {
  it("falls back to the defaults for nothing or a non-object", () => {
    expect(parseRulesRow(null)).toEqual(DEFAULT_RULES)
    expect(parseRulesRow(undefined)).toEqual(DEFAULT_RULES)
    expect(parseRulesRow("x")).toEqual(DEFAULT_RULES)
    expect(parseRulesRow({})).toEqual(DEFAULT_RULES)
  })

  it("has the documented defaults", () => {
    expect(DEFAULT_RULES).toEqual({
      includeWorking: true,
      includeAssigned: true,
      includeAmount: false,
      amount: null,
      amountMeasure: "fiscal_year",
    })
  })

  it("reads a full row, with the amount as a string", () => {
    expect(
      parseRulesRow({
        include_working: false,
        include_assigned: false,
        include_amount: true,
        amount: "2500",
        amount_measure: "lifetime",
      })
    ).toEqual({ includeWorking: false, includeAssigned: false, includeAmount: true, amount: 2500, amountMeasure: "lifetime" })
  })

  it("rejects bad amounts", () => {
    for (const amount of [0, -5, Number.NaN, Infinity, MAX_AMOUNT + 1, "abc", "", null, {}]) {
      const r = parseRulesRow({ include_amount: true, amount })
      expect(r.amount).toBeNull()
      expect(r.includeAmount).toBe(false)
    }
  })

  it("accepts the largest amount", () => {
    expect(parseRulesRow({ include_amount: true, amount: MAX_AMOUNT }).amount).toBe(MAX_AMOUNT)
  })

  it("does not switch the amount rule on without the row saying so", () => {
    const r = parseRulesRow({ include_amount: false, amount: 500 })
    expect(r.includeAmount).toBe(false)
    expect(r.amount).toBe(500)
  })

  it("defaults an unknown measure and non-boolean flags", () => {
    const r = parseRulesRow({ amount_measure: "weekly", include_working: "yes", include_assigned: 0 })
    expect(r.amountMeasure).toBe("fiscal_year")
    expect(r.includeWorking).toBe(true)
    expect(r.includeAssigned).toBe(true)
  })
})
