import { describe, expect, it } from "vitest"

import type { DueItem, RepeatRule } from "./types"
import { MAX_REPEATS, ordinal, planRepeats, repeatsToSave, replaceNote, ruleChanged, schedulePreview, thenLine } from "./schedule"

const TODAY = "2026-12-06"
const monthly = (day: number, label = "Reimbursement packet"): RepeatRule => ({ cadence: "monthly", day, label })
const quarterly = (day: number, label = "Quarterly report"): RepeatRule => ({ cadence: "quarterly", day, label })

function item(over: Partial<DueItem>): DueItem {
  return {
    id: "i1",
    grantId: "g1",
    title: "x",
    fromRepeat: true,
    periodStart: null,
    dueOn: "2027-01-05",
    sentAt: null,
    sentOn: null,
    amountClaimed: null,
    paymentFollowsAmount: null,
    ...over,
  }
}

describe("planRepeats monthly", () => {
  it("runs across a year end, due the next month", () => {
    const out = planRepeats(monthly(5), "2026-11-10", "2027-02-15", TODAY)
    expect(out).toEqual([
      { title: "Reimbursement packet for November", periodStart: "2026-11-01", dueOn: "2026-12-05" },
      { title: "Reimbursement packet for December", periodStart: "2026-12-01", dueOn: "2027-01-05" },
      { title: "Reimbursement packet for January 2027", periodStart: "2027-01-01", dueOn: "2027-02-05" },
      { title: "Reimbursement packet for February 2027", periodStart: "2027-02-01", dueOn: "2027-03-05" },
    ])
  })
  it("clamps day 31 to the end of February in a normal year", () => {
    const out = planRepeats(monthly(31), "2027-01-01", "2027-02-28", TODAY)
    expect(out.map((p) => p.dueOn)).toEqual(["2027-02-28", "2027-03-31"])
  })
  it("clamps day 31 to February 29 in a leap year", () => {
    const out = planRepeats(monthly(31), "2028-01-15", "2028-01-20", TODAY)
    expect(out.map((p) => p.dueOn)).toEqual(["2028-02-29"])
  })
  it("clamps day 30 and 31 to April 30", () => {
    expect(planRepeats(monthly(30), "2027-03-01", "2027-03-31", TODAY)[0].dueOn).toBe("2027-04-30")
    expect(planRepeats(monthly(31), "2027-03-01", "2027-03-31", TODAY)[0].dueOn).toBe("2027-04-30")
  })
  it("makes one period for a start and end in the same month", () => {
    const out = planRepeats(monthly(5), "2027-03-05", "2027-03-20", TODAY)
    expect(out).toHaveLength(1)
    expect(out[0].periodStart).toBe("2027-03-01")
  })
  it("names the month without a year this year and with one otherwise", () => {
    const out = planRepeats(monthly(5), "2026-12-01", "2027-01-01", TODAY)
    expect(out.map((p) => p.title)).toEqual(["Reimbursement packet for December", "Reimbursement packet for January 2027"])
  })
  it("returns nothing when the end is before the start", () => {
    expect(planRepeats(monthly(5), "2027-03-05", "2027-03-04", TODAY)).toEqual([])
  })
  it("may return more than the maximum for validation to refuse", () => {
    expect(planRepeats(monthly(5), "2026-01-01", "2040-01-01", TODAY).length).toBeGreaterThan(MAX_REPEATS)
  })
})

describe("planRepeats quarterly", () => {
  it("makes three-month periods due the month after", () => {
    const out = planRepeats(quarterly(15), "2026-01-10", "2026-06-30", TODAY)
    expect(out).toEqual([
      { title: "Quarterly report for January to March", periodStart: "2026-01-01", dueOn: "2026-04-15" },
      { title: "Quarterly report for April to June", periodStart: "2026-04-01", dueOn: "2026-07-15" },
    ])
  })
  it("includes a period that starts on the end date", () => {
    expect(planRepeats(quarterly(15), "2026-01-10", "2026-04-01", TODAY)).toHaveLength(2)
    expect(planRepeats(quarterly(15), "2026-01-10", "2026-03-31", TODAY)).toHaveLength(1)
  })
  it("names a period spanning two years with both years", () => {
    const out = planRepeats(quarterly(15), "2027-11-20", "2028-04-01", TODAY)
    expect(out[0]).toEqual({
      title: "Quarterly report for November 2027 to January 2028",
      periodStart: "2027-11-01",
      dueOn: "2028-02-15",
    })
    expect(out[1].title).toBe("Quarterly report for February to April 2028")
  })
  it("adds the year once when both months are in one other year", () => {
    const out = planRepeats(quarterly(15), "2028-01-05", "2028-02-01", TODAY)
    expect(out).toHaveLength(1)
    expect(out[0].title).toBe("Quarterly report for January to March 2028")
    expect(out[0].dueOn).toBe("2028-04-15")
  })
  it("clamps day 31 in the due month", () => {
    const out = planRepeats(quarterly(31), "2027-10-01", "2027-10-02", TODAY)
    expect(out[0].dueOn).toBe("2028-01-31")
    const feb = planRepeats(quarterly(31), "2027-11-01", "2027-11-02", TODAY)
    expect(feb[0].dueOn).toBe("2028-02-29")
  })
})

describe("repeatsToSave", () => {
  const planned = planRepeats(monthly(5), "2027-01-01", "2027-03-31", TODAY)
  it("leaves out periods already sent", () => {
    const existing = [item({ periodStart: "2027-01-01", sentAt: "2027-02-04T10:00:00Z" })]
    expect(repeatsToSave(planned, existing).map((p) => p.periodStart)).toEqual(["2027-02-01", "2027-03-01"])
  })
  it("keeps periods whose item is unsent, not repeating, or has no period", () => {
    const existing = [
      item({ periodStart: "2027-01-01" }),
      item({ periodStart: "2027-02-01", fromRepeat: false, sentAt: "2027-03-04T10:00:00Z" }),
    ]
    expect(repeatsToSave(planned, existing)).toHaveLength(3)
  })
})

describe("ruleChanged", () => {
  const base = { repeat: monthly(5), startsOn: "2027-01-01", endsOn: "2027-12-31" as string | null }
  it("is true for a new grant", () => expect(ruleChanged(null, base)).toBe(true))
  it("is false when nothing differs", () => expect(ruleChanged(base, { ...base })).toBe(false))
  it("is true when cadence, day or label differ", () => {
    expect(ruleChanged(base, { ...base, repeat: quarterly(5, "Reimbursement packet") })).toBe(true)
    expect(ruleChanged(base, { ...base, repeat: monthly(6) })).toBe(true)
    expect(ruleChanged(base, { ...base, repeat: monthly(5, "Packet") })).toBe(true)
  })
  it("is true when a rule appears or goes", () => {
    expect(ruleChanged({ ...base, repeat: null }, base)).toBe(true)
    expect(ruleChanged(base, { ...base, repeat: null })).toBe(true)
  })
  it("is true when a repeating grant's dates move", () => {
    expect(ruleChanged(base, { ...base, startsOn: "2027-02-01" })).toBe(true)
    expect(ruleChanged(base, { ...base, endsOn: "2028-01-31" })).toBe(true)
  })
  it("is false when a grant without a rule moves its dates", () => {
    const none = { repeat: null, startsOn: "2027-01-01", endsOn: null }
    expect(ruleChanged(none, { ...none, startsOn: "2027-02-01", endsOn: "2027-09-01" })).toBe(false)
  })
})

describe("schedulePreview", () => {
  it("is null for none", () => expect(schedulePreview([], "monthly", TODAY)).toBeNull())
  it("describes several, with years on dates and none on the period", () => {
    const planned = planRepeats(monthly(5), "2027-01-01", "2027-12-31", TODAY)
    expect(schedulePreview(planned, "monthly", TODAY)).toBe(
      "That makes 12. The first is due February 5, 2027 and covers January; the last is due January 5, 2028."
    )
  })
  it("uses words up to ten", () => {
    const planned = planRepeats(monthly(5), "2027-01-01", "2027-02-01", TODAY)
    expect(schedulePreview(planned, "monthly", TODAY)).toMatch(/^That makes two\. /)
  })
  it("describes one", () => {
    const planned = planRepeats(monthly(5), "2027-01-05", "2027-01-20", TODAY)
    expect(schedulePreview(planned, "monthly", TODAY)).toBe("That makes one, due February 5, 2027, covering January.")
  })
  it("names a quarter without a year", () => {
    const planned = planRepeats(quarterly(15), "2027-01-05", "2027-02-01", TODAY)
    expect(schedulePreview(planned, "quarterly", TODAY)).toBe("That makes one, due April 15, 2027, covering January to March.")
  })
})

describe("replaceNote", () => {
  const unsent = (id: string) => item({ id })
  const sent = (id: string) => item({ id, sentAt: "2027-01-01T00:00:00Z" })
  it("counts unsent and sent", () => {
    const existing = [...Array.from({ length: 9 }, (_, i) => unsent(`u${i}`)), sent("s1"), sent("s2"), sent("s3")]
    expect(replaceNote(existing)).toBe("This replaces the 9 not sent yet. The 3 already sent stay as they are.")
  })
  it("says only the unsent when none were sent", () => {
    expect(replaceNote([unsent("a"), unsent("b")])).toBe("This replaces the 2 not sent yet.")
  })
  it("is null with nothing unsent, and ignores one-offs", () => {
    expect(replaceNote([sent("a")])).toBeNull()
    expect(replaceNote([])).toBeNull()
    expect(replaceNote([item({ fromRepeat: false })])).toBeNull()
  })
})

describe("ordinal", () => {
  it.each([
    [1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"], [10, "10th"], [11, "11th"], [12, "12th"], [13, "13th"],
    [21, "21st"], [22, "22nd"], [23, "23rd"], [24, "24th"], [30, "30th"], [31, "31st"],
  ])("%i is %s", (n, text) => expect(ordinal(n)).toBe(text))
})

describe("thenLine", () => {
  it("monthly", () => {
    expect(thenLine(monthly(5), "2028-01-05", TODAY)).toBe("Reimbursement packet by the 5th of each month, until January 2028")
  })
  it("quarterly", () => {
    expect(thenLine(quarterly(15), "2028-01-15", TODAY)).toBe("Quarterly report by the 15th, every three months, until January 2028")
  })
  it("leaves out the year this year and the end when unknown", () => {
    expect(thenLine(monthly(5), "2026-12-05", TODAY)).toBe("Reimbursement packet by the 5th of each month, until December")
    expect(thenLine(monthly(1), null, TODAY)).toBe("Reimbursement packet by the 1st of each month")
  })
})
