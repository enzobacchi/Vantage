import { describe, expect, it } from "vitest"

import { DEFAULT_TOUCHPOINT_KINDS } from "@/lib/meter/rules"

import {
  emptyReadyLine,
  lastGiftLine,
  meterToGo,
  peopleCountLine,
  portfolioLine,
  readyCardLine,
  relationshipLine,
  rowMeta,
  summaryLine,
} from "./scout"
import type { GroupKey, PersonMeter, PersonRow, PortfolioRow } from "./types"

const TODAY = "2026-12-03" // a Thursday
const kinds = DEFAULT_TOUCHPOINT_KINDS
const team = [
  { userId: "u1", name: "Dana Reyes" },
  { userId: "u2", name: "Sam Lee" },
]

function meter(fill: number, capacity: number): PersonMeter {
  return { fill, capacity, manual: false, cycleStartedAt: null }
}

function person(name: string, over: Partial<PersonRow> = {}): PersonRow {
  return {
    id: name,
    name,
    shortName: name.split(" ")[0],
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

function groups(over: Partial<Record<GroupKey, PersonRow[]>> = {}): Record<GroupKey, PersonRow[]> {
  return { ready: [], out_of_touch: [], close: [], building: [], in_touch: [], ...over }
}

const NO_ASKS = { count: 0, total: 0 }

function summary(g: Record<GroupKey, PersonRow[]>, over: { meterOn?: boolean; openAsks?: { count: number; total: number } } = {}) {
  return summaryLine({ groups: g, kinds, meterOn: over.meterOn ?? true, openAsks: over.openAsks ?? NO_ASKS })
}

describe("summaryLine", () => {
  it("is null when no one is on the page", () => {
    expect(summary(groups())).toBeNull()
    expect(summary(groups(), { meterOn: false, openAsks: { count: 3, total: 100 } })).toBeNull()
  })

  it("names one or two people who are ready, and counts more", () => {
    const john = person("John Smith", { meter: meter(80, 80) })
    const van = person("Vanessa Cole", { meter: meter(80, 80) })
    const hal = person("Hal Brown", { meter: meter(80, 80) })
    const eve = person("Eve Fox", { meter: meter(80, 80) })
    expect(summary(groups({ ready: [john] }))).toBe("John is ready.")
    expect(summary(groups({ ready: [john, van] }))).toBe("John and Vanessa are ready.")
    expect(summary(groups({ ready: [john, van, hal] }))).toBe("Three people are ready.")
    expect(summary(groups({ ready: [john, van, hal, eve] }))).toBe("Four people are ready.")
  })

  it("names the closest person with one touchpoint kind when one would fill the meter", () => {
    const g = groups({ close: [person("Vanessa Cole", { meter: meter(100, 150) })] })
    expect(summary(g)).toBe("Vanessa is one coffee or meal away.")
  })

  it("falls back to points when no single kind would fill it", () => {
    const g = groups({ close: [person("Vanessa Cole", { meter: meter(240, 300) })] })
    expect(summary(g)).toBe("Vanessa is 60 points away.")
  })

  it("names the first close person only", () => {
    const g = groups({
      close: [person("Vanessa Cole", { meter: meter(100, 150) }), person("Ivy Hart", { meter: meter(120, 150) })],
    })
    expect(summary(g)).toBe("Vanessa is one coffee or meal away.")
  })

  it("names one person out of touch and counts several", () => {
    expect(summary(groups({ out_of_touch: [person("Harold Finch")] }))).toBe(
      "Harold has had no touchpoint in sixty days."
    )
    expect(summary(groups({ out_of_touch: [person("Harold Finch"), person("Ann Lee")] }))).toBe(
      "Two relationships have had no touchpoint in sixty days."
    )
    const twelve = Array.from({ length: 12 }, (_, i) => person(`P${i}`))
    expect(summary(groups({ out_of_touch: twelve }))).toBe("12 relationships have had no touchpoint in sixty days.")
  })

  it("joins the parts in order", () => {
    const g = groups({
      ready: [person("John Smith", { meter: meter(80, 80) })],
      close: [person("Vanessa Cole", { meter: meter(100, 150) })],
      out_of_touch: [person("Harold Finch")],
    })
    expect(summary(g)).toBe(
      "John is ready. Vanessa is one coffee or meal away. Harold has had no touchpoint in sixty days."
    )
  })

  it("says nothing is waiting when no part applies", () => {
    expect(summary(groups({ building: [person("Bea Kim")] }))).toBe("Nothing is waiting on you here.")
  })

  it("uses the asks in motion with the meter off", () => {
    const g = groups({ in_touch: [person("Bea Kim")], out_of_touch: [person("Harold Finch")] })
    expect(summary(g, { meterOn: false, openAsks: { count: 3, total: 285000 } })).toBe(
      "Three asks are in motion, $285,000 in all. Harold has had no touchpoint in sixty days."
    )
    expect(summary(g, { meterOn: false, openAsks: { count: 1, total: 5000 } })).toBe(
      "One ask is in motion, $5,000 in all. Harold has had no touchpoint in sixty days."
    )
  })

  it("leaves the asks out with the meter off and none in motion", () => {
    const g = groups({ in_touch: [person("Bea Kim")], out_of_touch: [person("Harold Finch")] })
    expect(summary(g, { meterOn: false })).toBe("Harold has had no touchpoint in sixty days.")
    expect(summary(groups({ in_touch: [person("Bea Kim")] }), { meterOn: false })).toBe("Nothing is waiting on you here.")
    expect(summary(groups({ in_touch: [person("Bea Kim")] }), { meterOn: false, openAsks: { count: 2, total: 10 } })).toBe(
      "Two asks are in motion, $10 in all."
    )
  })

  it("uses full names for organisations", () => {
    const org = person("First Baptist Church", { shortName: "First Baptist Church", meter: meter(80, 80) })
    expect(summary(groups({ ready: [org] }))).toBe("First Baptist Church is ready.")
  })
})

describe("readyCardLine", () => {
  const base = { filledOn: "2026-11-27", filledKindLabel: "Coffee or meal", touchpointsSince: 8, hadAsk: true }

  it("names the weekday and the kind", () => {
    expect(readyCardLine(base, TODAY)).toBe(
      "The meter filled on Friday with a coffee or meal. Eight touchpoints since the last ask."
    )
  })

  it("reads today and yesterday without 'on'", () => {
    expect(readyCardLine({ ...base, filledOn: "2026-12-03" }, TODAY)).toBe(
      "The meter filled today with a coffee or meal. Eight touchpoints since the last ask."
    )
    expect(readyCardLine({ ...base, filledOn: "2026-12-02", filledKindLabel: "Email" }, TODAY)).toBe(
      "The meter filled yesterday with an email. Eight touchpoints since the last ask."
    )
  })

  it("uses a month and day for an older date", () => {
    expect(readyCardLine({ ...base, filledOn: "2026-11-20" }, TODAY)).toContain("The meter filled on November 20 with")
  })

  it("says 'so far' when no ask has been recorded", () => {
    expect(readyCardLine({ ...base, hadAsk: false }, TODAY)).toBe(
      "The meter filled on Friday with a coffee or meal. Eight touchpoints so far."
    )
  })

  it("uses the singular", () => {
    expect(readyCardLine({ ...base, touchpointsSince: 1 }, TODAY)).toBe(
      "The meter filled on Friday with a coffee or meal. One touchpoint since the last ask."
    )
  })

  it("falls back when the moment cannot be told", () => {
    expect(readyCardLine({ ...base, filledOn: null, filledKindLabel: null }, TODAY)).toBe(
      "The meter is full. Eight touchpoints since the last ask."
    )
  })

  it("leaves the second sentence out with no touchpoints", () => {
    expect(readyCardLine({ ...base, touchpointsSince: 0 }, TODAY)).toBe("The meter filled on Friday with a coffee or meal.")
    expect(readyCardLine({ filledOn: null, filledKindLabel: null, touchpointsSince: 0, hadAsk: true }, TODAY)).toBe(
      "The meter is full."
    )
  })
})

describe("emptyReadyLine", () => {
  const elaine = person("Elaine Brooks", { meter: meter(130, 150) })

  it("names the closest person", () => {
    expect(emptyReadyLine({ closest: elaine, ownerPill: null })).toBe(
      "Nobody is ready yet. Elaine Brooks is closest, 20 points away."
    )
  })

  it("follows a pill", () => {
    expect(emptyReadyLine({ closest: elaine, ownerPill: { name: "Sam", isViewer: false } })).toBe(
      "Nobody in Sam's portfolio is ready yet. Elaine Brooks is closest, 20 points away."
    )
    expect(emptyReadyLine({ closest: elaine, ownerPill: { name: "Dana", isViewer: true } })).toBe(
      "Nobody in your portfolio is ready yet. Elaine Brooks is closest, 20 points away."
    )
  })

  it("stops after the first sentence when no one is close", () => {
    expect(emptyReadyLine({ closest: null, ownerPill: null })).toBe("Nobody is ready yet.")
    expect(emptyReadyLine({ closest: null, ownerPill: { name: "Sam", isViewer: false } })).toBe(
      "Nobody in Sam's portfolio is ready yet."
    )
  })
})

describe("relationshipLine", () => {
  const gift = { amount: 50000, date: "2025-12-10" }

  it("names the owner and the last gift", () => {
    expect(relationshipLine(person("A", { ownerId: "u1", lastGift: gift }), team, "u2")).toBe(
      "Dana's relationship · last gift $50,000 in December 2025"
    )
  })

  it("says 'Your' for the viewer", () => {
    expect(relationshipLine(person("A", { ownerId: "u2", lastGift: gift }), team, "u2")).toBe(
      "Your relationship · last gift $50,000 in December 2025"
    )
  })

  it("leaves out whichever part is unknown", () => {
    expect(relationshipLine(person("A", { ownerId: "u1" }), team, "u2")).toBe("Dana's relationship")
    expect(relationshipLine(person("A", { lastGift: gift }), team, "u2")).toBe("Last gift $50,000 in December 2025")
    expect(relationshipLine(person("A", { ownerId: "gone", lastGift: gift }), team, "u2")).toBe(
      "Last gift $50,000 in December 2025"
    )
  })

  it("is empty when both are unknown", () => {
    expect(relationshipLine(person("A"), team, "u2")).toBe("")
  })

  it("copes with a gift of no amount", () => {
    expect(relationshipLine(person("A", { lastGift: { amount: null, date: "2025-12-10" } }), team, "u2")).toBe(
      "Last gift in December 2025"
    )
  })
})

describe("rowMeta", () => {
  const opts = { outOfTouch: false }

  it("names the owner and the last touchpoint", () => {
    expect(rowMeta(person("A", { ownerId: "u1" }), team, "u2", TODAY, opts)).toBe(
      "Dana looks after this · last: text on Nov 18"
    )
  })

  it("says 'You look after this' for the viewer", () => {
    expect(rowMeta(person("A", { ownerId: "u2" }), team, "u2", TODAY, opts)).toBe(
      "You look after this · last: text on Nov 18"
    )
  })

  it("leaves the owner out when no one looks after it", () => {
    expect(rowMeta(person("A"), team, "u2", TODAY, opts)).toBe("last: text on Nov 18")
    expect(rowMeta(person("A", { ownerId: "gone" }), team, "u2", TODAY, opts)).toBe("last: text on Nov 18")
  })

  it("says so when there is no touchpoint", () => {
    expect(rowMeta(person("A", { ownerId: "u1", lastTouch: null }), team, "u2", TODAY, { outOfTouch: true })).toBe(
      "Dana looks after this · no touchpoint yet"
    )
    expect(rowMeta(person("A", { lastTouch: null }), team, "u2", TODAY, opts)).toBe("no touchpoint yet")
  })

  it("adds the days when out of touch", () => {
    expect(
      rowMeta(person("A", { lastTouch: { label: "Call", date: "2026-09-25" } }), team, "u2", TODAY, { outOfTouch: true })
    ).toBe("last: call on Sep 25, 69 days ago")
  })

  it("shows the year for an earlier year", () => {
    expect(
      rowMeta(person("A", { lastTouch: { label: "Coffee or meal", date: "2025-09-25" } }), team, "u2", TODAY, opts)
    ).toBe("last: coffee or meal on Sep 25, 2025")
  })
})

describe("meterToGo", () => {
  it("shows the points to go", () => {
    expect(meterToGo(meter(100, 150))).toBe("100 of 150 · 50 to go")
  })
  it("says Ready when full", () => {
    expect(meterToGo(meter(80, 80))).toBe("80 of 80 · Ready")
    expect(meterToGo(meter(95, 80))).toBe("80 of 80 · Ready")
  })
})

describe("lastGiftLine", () => {
  it("writes the last gift", () => {
    expect(lastGiftLine(person("A", { lastGift: { amount: 5000, date: "2026-06-12" } }), TODAY)).toBe(
      "Last gift $5,000 · Jun 12"
    )
  })
  it("is null with no gift, and drops an unknown amount", () => {
    expect(lastGiftLine(person("A"), TODAY)).toBeNull()
    expect(lastGiftLine(person("A", { lastGift: { amount: null, date: "2026-06-12" } }), TODAY)).toBe("Last gift · Jun 12")
  })
})

describe("portfolioLine", () => {
  const row = (over: Partial<PortfolioRow> = {}): PortfolioRow => ({
    userId: "u1",
    name: "Dana Reyes",
    people: 14,
    touchpointsThisWeek: 31,
    ready: 1,
    close: 2,
    outOfTouch: 1,
    ...over,
  })

  it("lists the counts", () => {
    expect(portfolioLine(row(), { meterOn: true })).toBe("31 touchpoints this week · 1 ready, 2 close, 1 out of touch")
  })

  it("omits zero parts", () => {
    expect(portfolioLine(row({ ready: 0, outOfTouch: 0 }), { meterOn: true })).toBe("31 touchpoints this week · 2 close")
  })

  it("stops at the first part when nothing follows", () => {
    expect(portfolioLine(row({ ready: 0, close: 0, outOfTouch: 0 }), { meterOn: true })).toBe("31 touchpoints this week")
  })

  it("uses the singular and shows zero", () => {
    expect(portfolioLine(row({ touchpointsThisWeek: 1, ready: 0, close: 0, outOfTouch: 0 }), { meterOn: true })).toBe(
      "1 touchpoint this week"
    )
    expect(portfolioLine(row({ touchpointsThisWeek: 0, ready: 0, close: 0, outOfTouch: 0 }), { meterOn: true })).toBe(
      "0 touchpoints this week"
    )
  })

  it("shows only out of touch with the meter off", () => {
    expect(portfolioLine(row(), { meterOn: false })).toBe("31 touchpoints this week · 1 out of touch")
    expect(portfolioLine(row({ outOfTouch: 0 }), { meterOn: false })).toBe("31 touchpoints this week")
  })
})

describe("peopleCountLine", () => {
  it("counts people", () => {
    expect(peopleCountLine(14)).toBe("14 people")
    expect(peopleCountLine(1)).toBe("1 person")
    expect(peopleCountLine(1204)).toBe("1,204 people")
  })
})
