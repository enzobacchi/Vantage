import { describe, expect, it } from "vitest"

import { slippingWindow, type GiftRow } from "@/lib/home/derive"
import { addMonths } from "@/lib/home/week"
import { monthlyCandidateIds, monthlyHistoryFrom, monthlyStoppedIds } from "./slipping"
import type { IndexRow } from "./types"

const TODAY = "2026-12-15"

function row(id: string, last: string | null): IndexRow {
  return {
    id,
    name: id,
    donorType: "individual",
    city: null,
    state: null,
    lastGiftDate: last,
    lastGiftAmount: null,
    lifetime: null,
    assignedTo: null,
  }
}

/** One gift on the 5th of each of `count` months, the newest in the month `endOffset` months before today's. */
function monthly(donorId: string, endOffset: number, count: number): GiftRow[] {
  const first = `${TODAY.slice(0, 7)}-05`
  return Array.from({ length: count }, (_, i) => ({
    id: `${donorId}-${i}`,
    donorId,
    amount: 50,
    date: addMonths(first, -(endOffset + i)),
  }))
}

describe("monthlyCandidateIds", () => {
  it("uses the monthly window of slippingWindow: inclusive start, exclusive end", () => {
    expect(slippingWindow(TODAY).monthly).toEqual({ since: "2026-09-01", before: "2026-10-01" })
    const out = monthlyCandidateIds(
      [
        row("day-before", "2026-08-31"),
        row("at-since", "2026-09-01"),
        row("inside", "2026-09-15"),
        row("last-day", "2026-09-30"),
        row("at-before", "2026-10-01"),
        row("none", null),
      ],
      TODAY
    )
    expect(out).toEqual(["at-since", "inside", "last-day"])
  })
  it("follows the window across a year end", () => {
    expect(monthlyCandidateIds([row("a", "2025-11-30"), row("b", "2025-12-01")], "2026-02-10")).toEqual(["a"])
  })
})

describe("monthlyHistoryFrom", () => {
  it("is the first of the month eight months back", () => {
    expect(monthlyHistoryFrom("2026-12-15")).toBe("2026-04-01")
    expect(monthlyHistoryFrom("2026-03-31")).toBe("2025-07-01")
  })
})

describe("monthlyStoppedIds", () => {
  it("finds a monthly giver with nine straight months then two missed", () => {
    // newest gift in month M-3, nine months in a row
    const gifts = monthly("a", 3, 9)
    expect(monthlyStoppedIds([{ donorId: "a", name: "A" }], gifts, TODAY)).toEqual(["a"])
  })
  it("does not find one who gave last month", () => {
    const gifts = monthly("b", 1, 9)
    expect(monthlyStoppedIds([{ donorId: "b", name: "B" }], gifts, TODAY)).toEqual([])
  })
  it("ignores annual lapsers", () => {
    const gifts: GiftRow[] = [
      { id: "1", donorId: "c", amount: 100, date: "2024-10-01" },
      { id: "2", donorId: "c", amount: 100, date: "2025-06-01" },
    ]
    expect(monthlyStoppedIds([{ donorId: "c", name: "C" }], gifts, TODAY)).toEqual([])
  })
  it("gives the same ids from the short history as from 36 months", () => {
    const donors = [
      { donorId: "a", name: "A" },
      { donorId: "b", name: "B" },
      { donorId: "c", name: "C" },
    ]
    const all = [...monthly("a", 3, 36), ...monthly("b", 1, 36), ...monthly("c", 3, 6)]
    const cut = all.filter((g) => g.date >= monthlyHistoryFrom(TODAY))
    const full = monthlyStoppedIds(donors, all, TODAY)
    expect(full).toEqual(["a", "c"])
    expect(monthlyStoppedIds(donors, cut, TODAY)).toEqual(full)
  })
})
