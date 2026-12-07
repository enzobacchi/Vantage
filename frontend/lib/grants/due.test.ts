import { describe, expect, it } from "vitest"

import { DUE_SOON_CAP, DUE_WINDOW_DAYS, daysPill, dueWords, nextAfterWindow, previousSentLine, selectDueSoon } from "./due"
import type { DueItem, DueSoonItem } from "./types"

const TODAY = "2026-12-06"

function item(over: Partial<DueSoonItem>): DueSoonItem {
  return {
    id: "i",
    grantId: "g1",
    title: "Report",
    fromRepeat: false,
    periodStart: null,
    dueOn: "2026-12-10",
    sentAt: null,
    sentOn: null,
    amountClaimed: null,
    paymentFollowsAmount: null,
    funderName: "Lakeshore County",
    kind: "reimbursement",
    ...over,
  }
}

describe("constants", () => {
  it("are 30 days and six cards", () => {
    expect(DUE_WINDOW_DAYS).toBe(30)
    expect(DUE_SOON_CAP).toBe(6)
  })
})

describe("daysPill", () => {
  it("reads today", () => expect(daysPill(TODAY, TODAY)).toEqual({ text: "Due today", late: false }))
  it("reads one day left", () => expect(daysPill("2026-12-07", TODAY)).toEqual({ text: "1 day left", late: false }))
  it("reads several days left", () => expect(daysPill("2026-12-08", TODAY)).toEqual({ text: "2 days left", late: false }))
  it("reads one day late", () => expect(daysPill("2026-12-05", TODAY)).toEqual({ text: "1 day late", late: true }))
  it("reads several days late", () => expect(daysPill("2026-12-03", TODAY)).toEqual({ text: "3 days late", late: true }))
})

describe("dueWords", () => {
  it("uses the shared due rule", () => {
    expect(dueWords(TODAY, TODAY)).toBe("Due today")
    expect(dueWords("2026-12-15", TODAY)).toBe("Due December 15")
    expect(dueWords("2026-11-04", TODAY)).toBe("Was due November 4")
  })
})

describe("selectDueSoon", () => {
  it("keeps late items, day 30, and drops day 31 and sent ones", () => {
    const items = [
      item({ id: "late", dueOn: "2026-11-01" }),
      item({ id: "d30", dueOn: "2027-01-05" }),
      item({ id: "d31", dueOn: "2027-01-06" }),
      item({ id: "sent", dueOn: "2026-12-07", sentAt: "2026-12-01T00:00:00Z", sentOn: "2026-12-01" }),
    ]
    expect(selectDueSoon(items, TODAY).map((i) => i.id)).toEqual(["late", "d30"])
  })
  it("sorts by due date, then funder, then title", () => {
    const items = [
      item({ id: "c", dueOn: "2026-12-10", funderName: "Zeta", title: "A" }),
      item({ id: "b", dueOn: "2026-12-10", funderName: "Alpha", title: "B" }),
      item({ id: "a", dueOn: "2026-12-10", funderName: "Alpha", title: "A" }),
      item({ id: "first", dueOn: "2026-12-08", funderName: "Zeta", title: "Z" }),
    ]
    expect(selectDueSoon(items, TODAY).map((i) => i.id)).toEqual(["first", "a", "b", "c"])
  })
  it("does not change its input", () => {
    const items = [item({ id: "b", dueOn: "2026-12-12" }), item({ id: "a", dueOn: "2026-12-08" })]
    selectDueSoon(items, TODAY)
    expect(items.map((i) => i.id)).toEqual(["b", "a"])
  })
})

describe("nextAfterWindow", () => {
  it("is the earliest unsent after day 30", () => {
    const items = [
      item({ id: "in", dueOn: "2027-01-05" }),
      item({ id: "later2", dueOn: "2027-03-01" }),
      item({ id: "later1", dueOn: "2027-01-06" }),
      item({ id: "sent", dueOn: "2027-01-10", sentAt: "x", sentOn: "2026-12-01" }),
    ]
    expect(nextAfterWindow(items, TODAY)?.id).toBe("later1")
  })
  it("is null when nothing is later", () => {
    expect(nextAfterWindow([item({ dueOn: "2026-12-10" })], TODAY)).toBeNull()
  })
})

describe("previousSentLine", () => {
  const sent = (over: Partial<DueItem>): DueItem => ({
    ...item({ fromRepeat: true, sentAt: "2026-11-04T10:00:00Z", sentOn: "2026-11-04" }),
    ...over,
  })
  const current = sent({ id: "now", title: "Reimbursement packet for November", dueOn: "2026-12-05", sentAt: null, sentOn: null })
  it("names the latest earlier sent item of the same type", () => {
    const all = [
      sent({ id: "a", title: "Reimbursement packet for September", dueOn: "2026-10-05", sentOn: "2026-10-03" }),
      sent({ id: "b", title: "Reimbursement packet for October", dueOn: "2026-11-05" }),
      current,
    ]
    expect(previousSentLine(current, all, TODAY)).toBe("Reimbursement packet for October went out on November 4.")
  })
  it("ignores unsent, other grants, other types and later ones", () => {
    const all = [
      sent({ id: "u", dueOn: "2026-11-05", sentAt: null, sentOn: null }),
      sent({ id: "o", dueOn: "2026-11-05", grantId: "g2" }),
      sent({ id: "t", dueOn: "2026-11-05", fromRepeat: false }),
      sent({ id: "l", dueOn: "2027-01-05" }),
      current,
    ]
    expect(previousSentLine(current, all, TODAY)).toBeNull()
  })
  it("is null when the sent day is unknown", () => {
    const all = [sent({ dueOn: "2026-11-05", sentOn: null }), current]
    expect(previousSentLine(current, all, TODAY)).toBeNull()
  })
  it("adds the year when not this year", () => {
    const all = [sent({ title: "Report", dueOn: "2025-11-05", sentOn: "2025-11-04" }), current]
    expect(previousSentLine(current, all, TODAY)).toBe("Report went out on November 4, 2025.")
  })
})
