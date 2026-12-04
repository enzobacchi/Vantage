import { describe, expect, it } from "vitest"

import { parseCampaignInput, toCampaignInput } from "./input"
import type { Campaign, CampaignInput } from "./types"

const ok = (over: Partial<CampaignInput> = {}): CampaignInput => ({ name: "Year-end 2026", goal: "", startsOn: "", endsOn: "", ...over })

function values(over: Partial<CampaignInput> = {}) {
  const r = parseCampaignInput(ok(over))
  if (!r.ok) throw new Error(JSON.stringify(r.errors))
  return r.values
}

function errors(over: Partial<CampaignInput> = {}) {
  const r = parseCampaignInput(ok(over))
  if (r.ok) throw new Error("expected errors")
  return r.errors
}

describe("name", () => {
  it("is trimmed and required", () => {
    expect(values({ name: "  Spring appeal  " }).name).toBe("Spring appeal")
    expect(errors({ name: "   " })).toEqual({ name: "Give the campaign a name." })
    expect(errors({ name: "" }).name).toBe("Give the campaign a name.")
  })
  it("allows 80 characters and not 81", () => {
    expect(values({ name: "a".repeat(80) }).name).toHaveLength(80)
    expect(errors({ name: "a".repeat(81) })).toEqual({ name: "Keep the name under 80 characters." })
  })
})

describe("goal", () => {
  it("empty means no goal", () => {
    expect(values({ goal: "" }).goal).toBeNull()
    expect(values({ goal: "   " }).goal).toBeNull()
  })
  it.each([
    ["25000", 25000],
    ["25,000", 25000],
    ["$25,000.50", 25000.5],
    ["$ 25 000", 25000],
    ["25000.5", 25000.5],
    ["0.01", 0.01],
    ["999999999999.99", 999999999999.99],
  ])("accepts %s", (text, expected) => {
    expect(values({ goal: text }).goal).toBe(expected)
  })
  it.each(["0", "0.00", "-5", "abc", "12.345", "1e5", "25000.", ".5", "10%", "25,50", "1$2", "2 50", "1,000 000"])("rejects %s", (text) => {
    expect(errors({ goal: text })).toEqual({ goal: "Enter the goal as an amount above zero, like 25000." })
  })
  it("rejects a goal that is too large", () => {
    expect(errors({ goal: "1,000,000,000,000" })).toEqual({ goal: "That goal is too large." })
    expect(errors({ goal: "99999999999999999999999" })).toEqual({ goal: "That goal is too large." })
  })
})

describe("dates", () => {
  it("empty means not set", () => {
    const v = values()
    expect(v.startsOn).toBeNull()
    expect(v.endsOn).toBeNull()
  })
  it("accepts real dates, including 29 February in a leap year", () => {
    expect(values({ startsOn: "2028-02-29", endsOn: " 2028-03-01 " })).toMatchObject({ startsOn: "2028-02-29", endsOn: "2028-03-01" })
  })
  it.each(["2026-02-30", "2027-02-29", "2026-13-01", "2026-00-10", "2026-1-5", "11/30/2026", "tomorrow", "1899-12-31", "2201-01-01", "2026-11-31"])(
    "rejects %s",
    (text) => {
      expect(errors({ startsOn: text })).toEqual({ startsOn: "Enter a real date." })
      expect(errors({ endsOn: text })).toEqual({ endsOn: "Enter a real date." })
    }
  )
  it("accepts the year limits", () => {
    expect(values({ startsOn: "1900-01-01", endsOn: "2200-12-31" }).startsOn).toBe("1900-01-01")
  })
  it("the end may not be before the start, but may equal it", () => {
    expect(errors({ startsOn: "2026-12-01", endsOn: "2026-11-30" })).toEqual({ endsOn: "The end date is before the start date." })
    expect(values({ startsOn: "2026-12-01", endsOn: "2026-12-01" }).endsOn).toBe("2026-12-01")
  })
  it("reports an invalid date rather than ordering", () => {
    expect(errors({ startsOn: "2026-02-30", endsOn: "2026-01-01" })).toEqual({ startsOn: "Enter a real date." })
  })
})

describe("several errors and bad input", () => {
  it("reports every field at once", () => {
    expect(errors({ name: "", goal: "x", startsOn: "nope", endsOn: "nope" })).toEqual({
      name: "Give the campaign a name.",
      goal: "Enter the goal as an amount above zero, like 25000.",
      startsOn: "Enter a real date.",
      endsOn: "Enter a real date.",
    })
  })
  it("treats non-strings as invalid and never throws", () => {
    const bad = { name: 5, goal: 25000, startsOn: null, endsOn: {} } as unknown as CampaignInput
    expect(parseCampaignInput(bad)).toEqual({
      ok: false,
      errors: {
        name: "Give the campaign a name.",
        goal: "Enter the goal as an amount above zero, like 25000.",
        startsOn: "Enter a real date.",
        endsOn: "Enter a real date.",
      },
    })
    expect(parseCampaignInput(null as unknown as CampaignInput).ok).toBe(false)
    expect(parseCampaignInput(undefined as unknown as CampaignInput).ok).toBe(false)
    expect(parseCampaignInput("x" as unknown as CampaignInput).ok).toBe(false)
  })
  it("returns all values together", () => {
    expect(values({ goal: "$100,000", startsOn: "2026-11-01", endsOn: "2026-12-31" })).toEqual({
      name: "Year-end 2026",
      goal: 100000,
      startsOn: "2026-11-01",
      endsOn: "2026-12-31",
    })
  })
})

describe("toCampaignInput", () => {
  const c: Campaign = {
    id: "1",
    name: "Spring",
    goal: 25000,
    startsOn: "2026-03-01",
    endsOn: null,
    raised: 0,
    gifts: 0,
    people: 0,
    largest: null,
    firstGiftOn: null,
    lastGiftOn: null,
  }
  it("is empty for a new campaign", () => {
    expect(toCampaignInput(null)).toEqual({ name: "", goal: "", startsOn: "", endsOn: "" })
  })
  it("writes the goal as plain digits", () => {
    expect(toCampaignInput(c)).toEqual({ name: "Spring", goal: "25000", startsOn: "2026-03-01", endsOn: "" })
    expect(toCampaignInput({ ...c, goal: 25000.5 }).goal).toBe("25000.50")
    expect(toCampaignInput({ ...c, goal: null }).goal).toBe("")
  })
  it("round-trips through the parser", () => {
    const r = parseCampaignInput(toCampaignInput({ ...c, goal: 25000.5 }))
    expect(r.ok && r.values.goal).toBe(25000.5)
  })
})
