import { describe, expect, it } from "vitest"

import {
  defaultLabel, headerLine, historyTitle, isFinished, kindName, periodLine, progressLabel, progressOf, progressWords, stillToComeAfter,
} from "./progress"
import type { DueItem } from "./types"

const TODAY = "2026-12-06"

function item(over: Partial<DueItem>): DueItem {
  return {
    id: "i", grantId: "g", title: "Final report", fromRepeat: false, periodStart: null, dueOn: "2027-03-01",
    sentAt: null, sentOn: null, amountClaimed: null, paymentFollowsAmount: null, ...over,
  }
}

describe("progressOf", () => {
  it("rounds the percent down and works in cents", () => {
    expect(progressOf(120000, 41200)).toMatchObject({ percent: 34, stillToCome: 78800, over: 0 })
    expect(progressOf(120000, 41200).bar).toBeCloseTo(34.33, 1)
    expect(progressOf(0.3, 0.1 + 0.2).stillToCome).toBe(0)
  })
  it("is exact at the amount", () => {
    expect(progressOf(40000, 40000)).toEqual({ percent: 100, bar: 100, stillToCome: 0, over: 0 })
  })
  it("caps the bar and reports the excess when over", () => {
    expect(progressOf(40000, 42000)).toMatchObject({ bar: 100, stillToCome: 0, over: 2000 })
  })
  it("is zero with nothing received", () => {
    expect(progressOf(40000, 0)).toMatchObject({ percent: 0, bar: 0, stillToCome: 40000 })
  })
})

describe("progressWords", () => {
  it("under, for a reimbursement", () => {
    expect(progressWords("reimbursement", 120000, 41200)).toEqual({
      figure: "$41,200", rest: "reimbursed of $120,000", toCome: "$78,800 still to come",
    })
  })
  it("exact, for an award", () => {
    expect(progressWords("award", 40000, 40000)).toEqual({ figure: "$40,000", rest: "received of $40,000", toCome: "Fully received" })
  })
  it("over", () => {
    expect(progressWords("award", 40000, 42000).toCome).toBe("$2,000 more than awarded")
  })
})

describe("labels", () => {
  it("builds the bar's label", () => {
    expect(progressLabel("Lakeshore County", "reimbursement", 120000, 41200)).toBe(
      "Lakeshore County: $41,200 reimbursed of $120,000, 34 percent"
    )
    expect(progressLabel("Hope", "award", 40000, 30000)).toBe("Hope: $30,000 received of $40,000, 75 percent")
  })
  it("names kinds", () => {
    expect(kindName("reimbursement")).toBe("Reimbursement contract")
    expect(kindName("award")).toBe("Award")
    expect(historyTitle("reimbursement")).toBe("Sent so far")
    expect(historyTitle("award")).toBe("So far")
    expect(defaultLabel("reimbursement")).toBe("Reimbursement packet")
    expect(defaultLabel("award")).toBe("Report")
  })
})

describe("periodLine", () => {
  it("shows both ends", () => {
    expect(periodLine({ kind: "reimbursement", startsOn: "2027-01-01", endsOn: "2027-12-31" }, TODAY)).toBe(
      "Reimbursement contract · January 2027 to December 2027"
    )
  })
  it("shows since when open-ended", () => {
    expect(periodLine({ kind: "award", startsOn: "2026-03-01", endsOn: null }, TODAY)).toBe("Award · Since March 1")
    expect(periodLine({ kind: "award", startsOn: "2025-03-01", endsOn: null }, TODAY)).toBe("Award · Since March 1, 2025")
  })
})

describe("isFinished", () => {
  it("needs an end before today and nothing unsent", () => {
    expect(isFinished({ endsOn: "2026-12-05" }, { unsentCount: 0 }, TODAY)).toBe(true)
    expect(isFinished({ endsOn: "2026-12-05" }, { unsentCount: 1 }, TODAY)).toBe(false)
    expect(isFinished({ endsOn: "2026-12-06" }, { unsentCount: 0 }, TODAY)).toBe(false)
    expect(isFinished({ endsOn: null }, { unsentCount: 0 }, TODAY)).toBe(false)
  })
})

describe("headerLine", () => {
  it("is null with none", () => expect(headerLine([])).toBeNull())
  it("says one", () => {
    expect(headerLine([{ awarded: 120000, received: 41200 }])).toBe("One grant · $120,000 awarded · $41,200 received so far")
  })
  it("says two", () => {
    expect(headerLine([{ awarded: 120000, received: 41200 }, { awarded: 40000, received: 30000 }])).toBe(
      "Two grants · $160,000 awarded · $71,200 received so far"
    )
  })
  it("uses digits past ten", () => {
    const many = Array.from({ length: 12 }, () => ({ awarded: 1000, received: 0 }))
    expect(headerLine(many)).toBe("12 grants · $12,000 awarded · $0 received so far")
  })
})

describe("stillToComeAfter", () => {
  it("names the earliest unsent one-off with a payment", () => {
    const items = [
      item({ id: "b", title: "Closing report", dueOn: "2027-06-01", paymentFollowsAmount: 5000 }),
      item({ id: "a", dueOn: "2027-03-01", paymentFollowsAmount: 10000 }),
    ]
    expect(stillToComeAfter(items, 20000, TODAY)).toBe("Still to come: $10,000 after the final report.")
  })
  it("caps the amount at what is still to come", () => {
    expect(stillToComeAfter([item({ paymentFollowsAmount: 10000 })], 4000, TODAY)).toBe("Still to come: $4,000 after the final report.")
  })
  it("is null with nothing to come, or no qualifying item", () => {
    expect(stillToComeAfter([item({ paymentFollowsAmount: 10000 })], 0, TODAY)).toBeNull()
    expect(stillToComeAfter([item({})], 5000, TODAY)).toBeNull()
    expect(stillToComeAfter([item({ paymentFollowsAmount: 1, sentAt: "x", sentOn: "2026-01-01" })], 5000, TODAY)).toBeNull()
    expect(stillToComeAfter([item({ paymentFollowsAmount: 1, fromRepeat: true })], 5000, TODAY)).toBeNull()
  })
})
