import { describe, expect, it } from "vitest"

import {
  givenCell,
  initialsOf,
  lastGiftCell,
  meterPercent,
  meterText,
  ownerLabel,
  peopleCount,
  showingLine,
  townOf,
} from "./format"

describe("peopleCount", () => {
  it("words the count", () => {
    expect(peopleCount(3012)).toBe("3,012 people and organisations")
    expect(peopleCount(2)).toBe("2 people and organisations")
    expect(peopleCount(1)).toBe("1 person or organisation")
    expect(peopleCount(0)).toBe("No one yet")
  })
})

describe("showingLine", () => {
  it("is empty with nothing to show", () => {
    expect(showingLine({ from: 0, to: 0, total: 0, orgTotal: 10 })).toBe("")
  })
  it("uses an en dash and thousands separators", () => {
    expect(showingLine({ from: 1, to: 50, total: 180, orgTotal: 180 })).toBe("Showing 1–50 of 180")
    expect(showingLine({ from: 1001, to: 1050, total: 3012, orgTotal: 3012 })).toBe("Showing 1,001–1,050 of 3,012")
  })
  it("adds the whole when narrowed", () => {
    expect(showingLine({ from: 1, to: 50, total: 180, orgTotal: 3012 })).toBe("Showing 1–50 of 180 (3,012 in all)")
  })
})

describe("townOf", () => {
  it("joins what exists", () => {
    expect(townOf({ city: "Winter Park", state: "FL" })).toBe("Winter Park, FL")
    expect(townOf({ city: "Winter Park", state: null })).toBe("Winter Park")
    expect(townOf({ city: null, state: "FL" })).toBe("FL")
    expect(townOf({ city: "  ", state: "" })).toBeNull()
    expect(townOf({ city: null, state: null })).toBeNull()
  })
})

describe("lastGiftCell", () => {
  const today = "2026-12-03"
  it("shows amount and day in the current year", () => {
    expect(lastGiftCell(15000, "2026-06-12", today)).toBe("$15,000 · Jun 12")
  })
  it("adds the year in other years", () => {
    expect(lastGiftCell(50000, "2025-12-18", today)).toBe("$50,000 · Dec 18, 2025")
  })
  it("is a dash with no date", () => {
    expect(lastGiftCell(10, null, today)).toBe("—")
    expect(lastGiftCell(null, null, today)).toBe("—")
  })
  it("is the date alone with no amount", () => {
    expect(lastGiftCell(null, "2026-06-12", today)).toBe("Jun 12")
  })
})

describe("givenCell", () => {
  it("is null while loading", () => {
    expect(givenCell(undefined, "giving")).toBeNull()
    expect(givenCell(undefined, "none")).toBeNull()
  })
  it("is a dash for no gifts yet", () => {
    expect(givenCell(0, "none")).toBe("—")
  })
  it("shows money, including $0", () => {
    expect(givenCell(2200, "giving")).toBe("$2,200")
    expect(givenCell(0, "quiet")).toBe("$0")
  })
})

describe("ownerLabel", () => {
  const owners = [
    { userId: "u1", name: "Dana Reyes" },
    { userId: "me", name: "Priya Nair" },
  ]
  it("says no one yet, muted, for nobody or an unknown id", () => {
    expect(ownerLabel(null, owners, "me")).toEqual({ text: "No one yet", muted: true })
    expect(ownerLabel("gone", owners, "me")).toEqual({ text: "No one yet", muted: true })
  })
  it("says You for the viewer", () => {
    expect(ownerLabel("me", owners, "me")).toEqual({ text: "You", muted: false })
  })
  it("uses the first name", () => {
    expect(ownerLabel("u1", owners, "me")).toEqual({ text: "Dana", muted: false })
  })
})

describe("initialsOf", () => {
  it("takes first and last", () => {
    expect(initialsOf("Dana Marie Reyes")).toBe("DR")
    expect(initialsOf("Cher")).toBe("CH")
    expect(initialsOf("")).toBe("?")
  })
})

describe("meterText and meterPercent", () => {
  it("shows fill of capacity", () => {
    expect(meterText({ fill: 100, capacity: 150 })).toBe("100 of 150")
  })
  it("says Ready when full, with the fill capped", () => {
    expect(meterText({ fill: 80, capacity: 80 })).toBe("80 of 80 · Ready")
    expect(meterText({ fill: 95, capacity: 80 })).toBe("80 of 80 · Ready")
  })
  it("rounds to whole numbers", () => {
    expect(meterText({ fill: 12.4, capacity: 50 })).toBe("12 of 50")
  })
  it("gives a percent from 0 to 100", () => {
    expect(meterPercent({ fill: 75, capacity: 150 })).toBe(50)
    expect(meterPercent({ fill: 300, capacity: 150 })).toBe(100)
    expect(meterPercent({ fill: 0, capacity: 150 })).toBe(0)
    expect(meterPercent({ fill: 10, capacity: 0 })).toBe(0)
  })
})
