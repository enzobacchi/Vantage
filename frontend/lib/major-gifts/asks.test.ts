import { describe, expect, it } from "vitest"

import {
  ASK_STATUSES,
  OPEN_STAGES,
  STAGE_LABEL,
  STAGE_ORDER,
  closedOnOf,
  declinedLabel,
  fiscalYearWindow,
  inWindow,
  isOpenStatus,
  receivedLabel,
  shouldOfferRecordAsk,
  stageOf,
  stageTotalLine,
  statusChange,
  statusForStage,
  summariseAsks,
} from "./asks"
import type { AskRow, AskStage, AskStatus } from "./types"

const FY = { start: "2026-01-01", end: "2026-12-31", startsInJanuary: true }

function ask(over: Partial<AskRow> = {}): AskRow {
  return {
    id: "a1",
    donorId: "d1",
    donorName: "John Whitaker",
    ownerId: null,
    title: "Year-end gift",
    amount: 1000,
    status: "identified",
    expectedDate: null,
    closedOn: null,
    ...over,
  }
}

describe("stages", () => {
  it("lists the statuses and stages", () => {
    expect(ASK_STATUSES).toEqual(["identified", "qualified", "solicited", "committed", "closed_won", "closed_lost"])
    expect(OPEN_STAGES).toEqual(["planning", "asked", "promised"])
    expect(STAGE_ORDER).toEqual(["planning", "asked", "promised", "received", "declined"])
    expect(STAGE_LABEL).toEqual({
      planning: "Planning",
      asked: "Asked",
      promised: "Promised",
      received: "Received",
      declined: "Declined",
    })
  })

  it("maps every status to its stage", () => {
    const expected: Record<AskStatus, AskStage> = {
      identified: "planning",
      qualified: "planning",
      solicited: "asked",
      committed: "promised",
      closed_won: "received",
      closed_lost: "declined",
    }
    for (const s of ASK_STATUSES) expect(stageOf(s)).toBe(expected[s])
  })

  it("maps every stage back to a status", () => {
    expect(statusForStage("planning")).toBe("identified")
    expect(statusForStage("asked")).toBe("solicited")
    expect(statusForStage("promised")).toBe("committed")
    expect(statusForStage("received")).toBe("closed_won")
    expect(statusForStage("declined")).toBe("closed_lost")
  })

  it("knows which statuses are open", () => {
    expect(ASK_STATUSES.filter(isOpenStatus)).toEqual(["identified", "qualified", "solicited", "committed"])
  })
})

describe("statusChange", () => {
  it("is null when the stage does not change, so a qualified ask stays qualified", () => {
    expect(statusChange("qualified", "planning")).toBeNull()
    expect(statusChange("identified", "planning")).toBeNull()
    expect(statusChange("solicited", "asked")).toBeNull()
    expect(statusChange("committed", "promised")).toBeNull()
    expect(statusChange("closed_won", "received")).toBeNull()
    expect(statusChange("closed_lost", "declined")).toBeNull()
  })

  it("gives the status for a move", () => {
    expect(statusChange("qualified", "asked")).toBe("solicited")
    expect(statusChange("solicited", "planning")).toBe("identified")
    expect(statusChange("identified", "promised")).toBe("committed")
    expect(statusChange("committed", "received")).toBe("closed_won")
    expect(statusChange("solicited", "declined")).toBe("closed_lost")
    expect(statusChange("closed_won", "asked")).toBe("solicited")
  })
})

describe("shouldOfferRecordAsk", () => {
  it("offers only for open to closed", () => {
    expect(shouldOfferRecordAsk("solicited", "closed_won")).toBe(true)
    expect(shouldOfferRecordAsk("identified", "closed_lost")).toBe(true)
    expect(shouldOfferRecordAsk("closed_won", "closed_lost")).toBe(false)
    expect(shouldOfferRecordAsk("closed_lost", "solicited")).toBe(false)
    expect(shouldOfferRecordAsk("identified", "committed")).toBe(false)
  })
})

describe("closedOnOf", () => {
  const base = { closedAt: null, expectedDate: null, createdAt: "2026-03-05T15:00:00Z" }

  it("is null while open", () => {
    expect(closedOnOf({ ...base, status: "solicited", closedAt: "2026-04-01T00:00:00Z" }, "UTC")).toBeNull()
  })

  it("prefers the close date, then the expected date, then created", () => {
    expect(
      closedOnOf({ ...base, status: "closed_won", closedAt: "2026-04-01T12:00:00Z", expectedDate: "2026-02-01" }, "UTC")
    ).toBe("2026-04-01")
    expect(closedOnOf({ ...base, status: "closed_won", expectedDate: "2026-02-01" }, "UTC")).toBe("2026-02-01")
    expect(closedOnOf({ ...base, status: "closed_lost" }, "UTC")).toBe("2026-03-05")
  })

  it("uses the local day, not the UTC day", () => {
    const late = { ...base, status: "closed_won" as const, closedAt: "2026-01-01T03:00:00Z" }
    expect(closedOnOf(late, "UTC")).toBe("2026-01-01")
    expect(closedOnOf(late, "America/New_York")).toBe("2025-12-31")
    expect(closedOnOf({ ...base, status: "closed_won", createdAt: "2026-06-01T23:30:00Z" }, "Asia/Tokyo")).toBe("2026-06-02")
  })
})

describe("fiscalYearWindow", () => {
  it("covers the calendar year for a January start", () => {
    expect(fiscalYearWindow("2026-12-03", 1)).toEqual({ start: "2026-01-01", end: "2026-12-31", startsInJanuary: true })
  })

  it("rolls over on the first day of a July start", () => {
    expect(fiscalYearWindow("2026-06-30", 7)).toEqual({ start: "2025-07-01", end: "2026-06-30", startsInJanuary: false })
    expect(fiscalYearWindow("2026-07-01", 7)).toEqual({ start: "2026-07-01", end: "2027-06-30", startsInJanuary: false })
  })

  it("treats a month outside 1 to 12 as January", () => {
    expect(fiscalYearWindow("2026-12-03", 0).start).toBe("2026-01-01")
    expect(fiscalYearWindow("2026-12-03", 13).startsInJanuary).toBe(true)
  })
})

describe("inWindow", () => {
  it("is inclusive at both edges and false for null", () => {
    expect(inWindow("2026-01-01", FY)).toBe(true)
    expect(inWindow("2026-12-31", FY)).toBe(true)
    expect(inWindow("2025-12-31", FY)).toBe(false)
    expect(inWindow("2027-01-01", FY)).toBe(false)
    expect(inWindow(null, FY)).toBe(false)
  })
})

describe("summariseAsks", () => {
  it("adds in cents", () => {
    const s = summariseAsks([ask({ id: "a", amount: 0.1 }), ask({ id: "b", amount: 0.2 })], FY)
    expect(s.open.planning.total).toBe(0.3)
    expect(s.open.planning.count).toBe(2)
    expect(s.openTotal).toBe(0.3)
    expect(s.openCount).toBe(2)
  })

  it("groups open stages and counts them", () => {
    const s = summariseAsks(
      [
        ask({ id: "a", status: "identified", amount: 100 }),
        ask({ id: "b", status: "qualified", amount: 200 }),
        ask({ id: "c", status: "solicited", amount: 300 }),
        ask({ id: "d", status: "committed", amount: 400 }),
      ],
      FY
    )
    expect(s.open.planning).toMatchObject({ count: 2, total: 300 })
    expect(s.open.asked).toMatchObject({ count: 1, total: 300 })
    expect(s.open.promised).toMatchObject({ count: 1, total: 400 })
    expect(s.openCount).toBe(4)
    expect(s.openTotal).toBe(1000)
    expect(s.received.count).toBe(0)
    expect(s.declined.count).toBe(0)
  })

  it("keeps only closed asks closed in the fiscal year", () => {
    const s = summariseAsks(
      [
        ask({ id: "a", status: "closed_won", amount: 500, closedOn: "2026-05-01" }),
        ask({ id: "b", status: "closed_won", amount: 700, closedOn: "2025-12-31" }),
        ask({ id: "c", status: "closed_lost", amount: 50, closedOn: "2026-12-31" }),
        ask({ id: "d", status: "closed_lost", amount: 60, closedOn: null }),
      ],
      FY
    )
    expect(s.received).toMatchObject({ count: 1, total: 500 })
    expect(s.declined).toMatchObject({ count: 1, total: 50 })
    expect(s.openCount).toBe(0)
  })

  it("orders open rows by expected date, none last, then amount, then name", () => {
    const s = summariseAsks(
      [
        ask({ id: "none-big", amount: 9000, expectedDate: null, donorName: "A" }),
        ask({ id: "late", amount: 1, expectedDate: "2026-09-01" }),
        ask({ id: "soon-small", amount: 10, expectedDate: "2026-03-01", donorName: "B" }),
        ask({ id: "soon-big", amount: 20, expectedDate: "2026-03-01", donorName: "Z" }),
        ask({ id: "soon-tie-a", amount: 10, expectedDate: "2026-03-01", donorName: "A" }),
      ],
      FY
    )
    expect(s.open.planning.rows.map((r) => r.id)).toEqual(["soon-big", "soon-tie-a", "soon-small", "late", "none-big"])
  })

  it("orders received and declined newest first", () => {
    const s = summariseAsks(
      [
        ask({ id: "old", status: "closed_won", closedOn: "2026-02-01" }),
        ask({ id: "new", status: "closed_won", closedOn: "2026-08-01" }),
        ask({ id: "n2", status: "closed_lost", closedOn: "2026-01-01" }),
        ask({ id: "n1", status: "closed_lost", closedOn: "2026-04-01" }),
      ],
      FY
    )
    expect(s.received.rows.map((r) => r.id)).toEqual(["new", "old"])
    expect(s.declined.rows.map((r) => r.id)).toEqual(["n1", "n2"])
  })
})

describe("labels", () => {
  it("writes the stage total line", () => {
    expect(stageTotalLine({ count: 2, total: 250000 })).toBe("2 asks · $250,000")
    expect(stageTotalLine({ count: 1, total: 25000 })).toBe("1 ask · $25,000")
  })

  it("says fiscal year only when it does not start in January", () => {
    expect(receivedLabel(FY)).toBe("Received this year")
    expect(declinedLabel(FY)).toBe("Declined this year")
    const july = { start: "2026-07-01", end: "2027-06-30", startsInJanuary: false }
    expect(receivedLabel(july)).toBe("Received this fiscal year")
    expect(declinedLabel(july)).toBe("Declined this fiscal year")
  })
})
