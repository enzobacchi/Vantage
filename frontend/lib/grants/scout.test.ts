import { describe, expect, it } from "vitest"

import { dayPhrase, itemName, paymentFollowsLine, possessive, summaryLine } from "./scout"
import type { DueItem, DueSoonItem } from "./types"

// A Monday, so "Saturday" is five days ahead.
const TODAY = "2026-12-07"

function due(title: string, dueOn: string, funderName = "Lakeshore County"): DueSoonItem {
  return {
    id: `${funderName}-${title}`, grantId: "g", title, fromRepeat: false, periodStart: null, dueOn, sentAt: null, sentOn: null,
    amountClaimed: null, paymentFollowsAmount: null, funderName, kind: "reimbursement",
  }
}
const nov = (dueOn: string) => due("Reimbursement packet for November", dueOn)
const hope = (dueOn: string) => due("Final report", dueOn, "Hope Family Foundation")

const base = { dueSoon: [] as DueSoonItem[], nextLater: null as DueSoonItem | null, stillToCome: 0, activeCount: 1, unsentCount: 0 }

describe("possessive", () => {
  it("adds 's", () => expect(possessive("Lakeshore County")).toBe("Lakeshore County's"))
  it("adds only an apostrophe after s", () => {
    expect(possessive("Rotary Clubs")).toBe("Rotary Clubs'")
    expect(possessive("ROTARY CLUBS")).toBe("ROTARY CLUBS'")
  })
})

describe("itemName and dayPhrase", () => {
  it("lowers the first letter of the title", () => {
    expect(itemName(nov("2026-12-10"))).toBe("Lakeshore County's reimbursement packet for November")
    expect(itemName(due("Final report", "2026-12-10", "Rotary Clubs"))).toBe("Rotary Clubs' final report")
  })
  it("names days", () => {
    expect(dayPhrase("2026-12-07", TODAY)).toBe("today")
    expect(dayPhrase("2026-12-08", TODAY)).toBe("tomorrow")
    expect(dayPhrase("2026-12-12", TODAY)).toBe("on Saturday")
    expect(dayPhrase("2026-12-13", TODAY)).toBe("on Sunday")
    expect(dayPhrase("2026-12-14", TODAY)).toBe("on December 14")
    expect(dayPhrase("2027-01-05", TODAY)).toBe("on January 5, 2027")
  })
})

describe("summaryLine", () => {
  it("is null with no active grants", () => {
    expect(summaryLine({ ...base, activeCount: 0 }, TODAY)).toBeNull()
  })

  describe("late", () => {
    it("one late", () => {
      expect(summaryLine({ ...base, dueSoon: [nov("2026-12-04")] }, TODAY)).toBe(
        "Lakeshore County's reimbursement packet for November is 3 days late."
      )
    })
    it("one day late", () => {
      expect(summaryLine({ ...base, dueSoon: [nov("2026-12-06")] }, TODAY)).toBe(
        "Lakeshore County's reimbursement packet for November is 1 day late."
      )
    })
    it("several late, naming the oldest", () => {
      expect(summaryLine({ ...base, dueSoon: [nov("2026-12-01"), hope("2026-12-05")] }, TODAY)).toBe(
        "Two things are late, the oldest Lakeshore County's reimbursement packet for November."
      )
    })
    it("late then one also due", () => {
      expect(summaryLine({ ...base, dueSoon: [nov("2026-12-04"), hope("2026-12-12")] }, TODAY)).toBe(
        "Lakeshore County's reimbursement packet for November is 3 days late. Also due: Hope Family Foundation's final report on Saturday."
      )
    })
    it("late then two also due", () => {
      expect(
        summaryLine({ ...base, dueSoon: [nov("2026-12-04"), hope("2026-12-12"), due("Audit", "2026-12-15", "Rotary Clubs")] }, TODAY)
      ).toBe(
        "Lakeshore County's reimbursement packet for November is 3 days late. Also due: Hope Family Foundation's final report on Saturday, and Rotary Clubs' audit on December 15."
      )
    })
    it("late then three also due uses today, tomorrow and a date", () => {
      const items = [nov("2026-12-04"), hope("2026-12-07"), due("Audit", "2026-12-08", "Rotary Clubs"), due("Plan", "2026-12-15", "City")]
      expect(summaryLine({ ...base, dueSoon: items }, TODAY)).toBe(
        "Lakeshore County's reimbursement packet for November is 3 days late. Also due: Hope Family Foundation's final report today, Rotary Clubs' audit tomorrow, and City's plan on December 15."
      )
    })
    it("late then more than three also due", () => {
      const items = [
        nov("2026-12-04"),
        hope("2026-12-12"),
        due("A", "2026-12-20", "A Co"),
        due("B", "2026-12-25", "B Co"),
        due("C", "2027-01-04", "C Co"),
      ]
      expect(summaryLine({ ...base, dueSoon: items }, TODAY)).toBe(
        "Lakeshore County's reimbursement packet for November is 3 days late. Also due: four more in the next 28 days, starting with Hope Family Foundation's final report on Saturday."
      )
    })
  })

  describe("nothing late", () => {
    it("due today only", () => {
      expect(summaryLine({ ...base, dueSoon: [nov("2026-12-07")] }, TODAY)).toBe(
        "Lakeshore County's reimbursement packet for November is due today."
      )
    })
    it("one due", () => {
      expect(summaryLine({ ...base, dueSoon: [hope("2026-12-19")] }, TODAY)).toBe(
        "One thing is due in the next 12 days: Hope Family Foundation's final report on December 19."
      )
    })
    it("one due tomorrow", () => {
      expect(summaryLine({ ...base, dueSoon: [hope("2026-12-08")] }, TODAY)).toBe(
        "Hope Family Foundation's final report is due tomorrow."
      )
    })
    it("two due today leave out the repeated day", () => {
      expect(summaryLine({ ...base, dueSoon: [nov("2026-12-07"), hope("2026-12-07")] }, TODAY)).toBe(
        "Two things are due today: Lakeshore County's reimbursement packet for November, and Hope Family Foundation's final report."
      )
    })
    it("two due tomorrow leave out the repeated day", () => {
      expect(summaryLine({ ...base, dueSoon: [nov("2026-12-08"), hope("2026-12-08")] }, TODAY)).toBe(
        "Two things are due tomorrow: Lakeshore County's reimbursement packet for November, and Hope Family Foundation's final report."
      )
    })
    it("two due", () => {
      expect(summaryLine({ ...base, dueSoon: [nov("2026-12-12"), hope("2026-12-22")] }, TODAY)).toBe(
        "Two things are due in the next 15 days: Lakeshore County's reimbursement packet for November on Saturday, and Hope Family Foundation's final report on December 22."
      )
    })
    it("three due", () => {
      const items = [nov("2026-12-07"), hope("2026-12-08"), due("Audit", "2026-12-15", "Rotary Clubs")]
      expect(summaryLine({ ...base, dueSoon: items }, TODAY)).toBe(
        "Three things are due in the next eight days: Lakeshore County's reimbursement packet for November today, Hope Family Foundation's final report tomorrow, and Rotary Clubs' audit on December 15."
      )
    })
    it("more than three due", () => {
      const items = [
        nov("2026-12-12"),
        hope("2026-12-14"),
        due("A", "2026-12-20", "A Co"),
        due("B", "2026-12-25", "B Co"),
        due("C", "2027-01-04", "C Co"),
      ]
      expect(summaryLine({ ...base, dueSoon: items }, TODAY)).toBe(
        "Five things are due in the next 28 days, starting with Lakeshore County's reimbursement packet for November on Saturday."
      )
    })
    it("uses digits past ten for the count of things", () => {
      const items = Array.from({ length: 12 }, (_, i) => due(`T${i}`, "2026-12-12", `F${i}`))
      expect(summaryLine({ ...base, dueSoon: items }, TODAY)).toMatch(/^12 things are due in the next five days, starting with F0's t0 on Saturday\.$/)
    })
  })

  describe("nothing in the window", () => {
    it("something later", () => {
      expect(
        summaryLine({ ...base, nextLater: due("Reimbursement packet for January", "2027-02-05"), unsentCount: 5 }, TODAY)
      ).toBe(
        "Nothing is due in the next 30 days. The next is Lakeshore County's reimbursement packet for January on February 5, 2027."
      )
    })
    it("everything sent, money to come", () => {
      expect(summaryLine({ ...base, stillToCome: 8000 }, TODAY)).toBe(
        "Everything is sent. $8,000 is still to come across your grants."
      )
    })
    it("everything sent and received", () => {
      expect(summaryLine(base, TODAY)).toBe("Everything is sent and received.")
    })
    it("nothing in the window and unsent left but no later item", () => {
      expect(summaryLine({ ...base, unsentCount: 2 }, TODAY)).toBe("Nothing is due in the next 30 days.")
    })
  })

  it("never says a number that did not come from the input", () => {
    const cases = [
      { ...base, dueSoon: [nov("2026-12-04"), hope("2026-12-12")] },
      { ...base, dueSoon: [hope("2026-12-19")] },
      { ...base, dueSoon: [nov("2026-12-12"), hope("2026-12-22")] },
      { ...base, nextLater: due("Packet", "2027-02-05"), unsentCount: 1 },
      { ...base, stillToCome: 8000 },
    ]
    const allowed = new Set(["3", "12", "15", "22", "19", "28", "5", "2026", "2027", "8,000", "8000", "1", "30"])
    for (const c of cases) {
      const text = summaryLine(c, TODAY) ?? ""
      for (const n of text.match(/\d+(?:,\d{3})*/g) ?? []) expect(allowed.has(n), `${n} in "${text}"`).toBe(true)
    }
    // Day counts are the real gaps: 12 days to Dec 19, 15 to Dec 22, 3 days late for Dec 4.
    expect(summaryLine(cases[1], TODAY)).toContain("12 days")
    expect(summaryLine(cases[2], TODAY)).toContain("15 days")
  })
})

describe("paymentFollowsLine", () => {
  const item = (amount: number | null): DueItem => ({ ...nov("2026-12-10"), paymentFollowsAmount: amount })
  it("is null without a payment", () => expect(paymentFollowsLine(item(null), 5000)).toBeNull())
  it("says the last when it equals what is to come", () => {
    expect(paymentFollowsLine(item(10000), 10000)).toBe("The last $10,000 is paid once this is in.")
    expect(paymentFollowsLine(item(0.1 + 0.2), 0.3)).toBe("The last $0.30 is paid once this is in.")
  })
  it("otherwise just the amount", () => {
    expect(paymentFollowsLine(item(10000), 30000)).toBe("$10,000 is paid once this is in.")
  })
})
